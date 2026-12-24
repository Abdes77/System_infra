// @vitest-environment node
// The currency of the context and its digits, at every operation: with a pair that does not fit, an
// amount would be wrong by ten times or more and nothing would say so. The table itself is compared
// with `@erp/money` by packages/server/test/advertising/wire-microsoft-currencies.test.ts.
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { microsoftCall, microsoftTargeting, WIRE_NOTES, wire } from '../src/index.ts';
import currencies from '../src/vendor/currencies.json' with { type: 'json' };
import type {
  SendResultsOutput,
  WireContext,
  WireOperation,
  WireRequest,
  WireResponse,
} from '../src/wire.ts';
import { BASE_CONTEXT, type Fixture, loadFixtures, refusalProblems } from './fixtures.ts';

type Operation = WireOperation<never, unknown>;
type Answer = ReturnType<Operation['parse']>;
type Pair = Pick<WireContext, 'currency' | 'currencyDigits'>;

const OPERATIONS = {
  ...wire.operations,
  ...wire.manager,
  ...microsoftTargeting,
  ...microsoftCall,
} as unknown as Record<string, Operation>;
const NAMES = Object.keys(OPERATIONS);
const operationOf = (name: string) => OPERATIONS[name] as Operation;

/** All that send an amount or whose answer is read as one. A new one is written here by hand. */
const SENDING = ['createCampaign', 'setBudget', 'setBid', 'sendResults'];
const READING = ['listObjects', 'getObject', 'findByMarker', 'submitReport', 'downloadReport'];
const WITH_AMOUNTS = [...SENDING, ...READING];
const WITHOUT = NAMES.filter((name) => !WITH_AMOUNTS.includes(name));

/** What does not fit: currency, digits, and the member that the refusal names. */
const WRONG: [unknown, unknown, string][] = [
  ['USD', 0, 'currencyDigits'],
  ['JPY', 2, 'currencyDigits'],
  ['KWD', 2, 'currencyDigits'],
  // Two digits in ISO 4217, none in our own tables.
  ['HUF', 2, 'currencyDigits'],
  ['USD', '2', 'currencyDigits'],
  ['USD', undefined, 'currencyDigits'],
  ['USD', Number.NaN, 'currencyDigits'],
  ['ABC', 2, 'currency'],
  ['usd', 2, 'currency'],
  [' USD', 2, 'currency'],
  ['USD ', 2, 'currency'],
  ['US D', 2, 'currency'],
  ['', 2, 'currency'],
  ['constructor', 2, 'currency'],
  ['constructor', undefined, 'currency'],
  ['__proto__', 2, 'currency'],
  [undefined, undefined, 'currency'],
  [null, 2, 'currency'],
  [['USD'], 2, 'currency'],
];
const wrongIn = (ctx: WireContext, [currency, currencyDigits]: [unknown, unknown, string]) =>
  ({ ...ctx, currency, currencyDigits }) as WireContext;

const FILES = new Map(NAMES.map((name) => [name, loadFixtures(name)]));
const filesOf = (name: string) => FILES.get(name) as Fixture[];
const goodOf = (name: string) => filesOf(name).filter(({ kind }) => kind !== 'throws');

const respond = (value: unknown, status = 200): WireResponse => ({
  status,
  headers: {},
  body: value instanceof Uint8Array ? value : new TextEncoder().encode(JSON.stringify(value)),
});
const jsonOf = (request: WireRequest) => JSON.parse(request.body as string);

/** Answers of every kind: those of the files, and some that fit no operation. */
const responsesOf = (name: string): [string, WireResponse][] => [
  ...filesOf(name).flatMap((fixture): [string, WireResponse][] =>
    fixture.kind === 'answer' || fixture.kind === 'error' ? [[fixture.file, fixture.response]] : [],
  ),
  ['{}', respond({})],
  ['all done', respond({ PartialErrors: [], CampaignIds: ['9000000301'] })],
  ['no text', respond(Uint8Array.from([0xff, 0xfe, 0x00]))],
  ['401', respond({}, 401)],
  ['500', respond({}, 500)],
];

/** The errors of an answer: of `sendResults` one for each input, of all others the one error. */
function errorsOf(name: string, input: unknown, answer: Answer): unknown[] {
  if (name !== 'sendResults') return [answer.ok ? answer : answer.error];
  if (!answer.ok) throw new Error('sendResults always answers ok');
  const { results } = input as { results: { key: string }[] };
  const entries = answer.value as SendResultsOutput;
  expect(entries.map(({ key }) => key)).toEqual(results.map(({ key }) => key));
  return entries.map(({ error }) => error);
}

describe('the operations', () => {
  it('are 31: nine with amounts, the others with none', () => {
    expect(NAMES).toHaveLength(31);
    expect(NAMES).toEqual(expect.arrayContaining(WITH_AMOUNTS));
    expect(WITHOUT).toHaveLength(22);
  });
});

describe.each(WITH_AMOUNTS)('%s with a currency that does not fit', (name) => {
  const { build, parse, effect } = operationOf(name);

  it.each(WRONG)('builds nothing for %j with %j digits', (...wrong) => {
    for (const { file, ctx, input } of goodOf(name)) {
      const run = () => build(wrongIn(ctx, wrong), input as never);
      expect(refusalProblems({ code: 'bad_currency', field: wrong[2] }, run), file).toEqual([]);
    }
  });

  it.each(WRONG)('reads no amount and no success for %j with %j digits', (...wrong) => {
    for (const { file, ctx, input } of goodOf(name)) {
      for (const [what, response] of responsesOf(name)) {
        const answer = parse(wrongIn(ctx, wrong), input as never, response);
        for (const error of errorsOf(name, input, answer)) {
          expect(error, `${file}, ${what}`).toEqual({
            class: 'invalid',
            code: 'bad_currency',
            message: expect.stringMatching(/^.{1,1000}$/),
            retryAfterMs: null,
            field: wrong[2],
            // A read changes nothing. A change may have been made before the context was wrong.
            outcome: effect === 'change' ? 'unknown' : 'not_applied',
          });
        }
      }
    }
  });

  it('refuses whatever the input is, also where this one holds no amount', () => {
    const inputs: Record<string, object[]> = {
      setBid: ['max_clicks', 'max_conversions'].map((strategy) => ({
        bid: { strategy, targetMinor: null, maxClickMinor: null },
      })),
      sendResults: [{ results: [] }],
      listObjects: ['ad_group', 'ad', 'keyword'].map((kind) => ({ kind, parentId: '9000000301' })),
      findByMarker: ['ad_group', 'ad'].map((kind) => ({ kind, parentId: '9000000301' })),
      getObject: ['ad_group', 'ad', 'keyword'].map((kind) => ({ kind, parentId: '9000000301' })),
    };
    const { input } = goodOf(name)[0] as Fixture;
    const [good, bad] = [BASE_CONTEXT, { ...BASE_CONTEXT, currencyDigits: 0 }];
    for (const change of inputs[name] ?? []) {
      const changed = { ...(input as object), ...change } as never;
      expect(() => build(good, changed), JSON.stringify(change)).not.toThrow();
      expect(
        refusalProblems({ code: 'bad_currency', field: 'currencyDigits' }, () =>
          build(bad, changed),
        ),
      ).toEqual([]);
    }
  });

  it('says so in its note', () => {
    expect(WIRE_NOTES[name]?.note).toContain('bad_currency');
    expect(WIRE_NOTES[name]?.note).toContain('currencyDigits');
  });
});

describe('the operations without an amount', () => {
  it.each(WITHOUT)('%s stays as it is, whatever the digits are', (name) => {
    const { build, parse } = operationOf(name);
    for (const fixture of goodOf(name)) {
      const { file, ctx, input } = fixture;
      for (const currencyDigits of [0, 2, 3, Number.NaN]) {
        const other = { ...ctx, currencyDigits };
        expect(build(other, input as never), file).toEqual(build(ctx, input as never));
        for (const [what, response] of responsesOf(name)) {
          expect(parse(other, input as never, response), `${file}, ${what}`).toEqual(
            parse(ctx, input as never, response),
          );
        }
      }
    }
  });
});

// ---------- the right pairs ----------

const PAIRS: Pair[] = Object.entries(currencies).map(([currency, currencyDigits]) => ({
  currency,
  currencyDigits,
}));
const AMOUNTS = [1, 5, 29, 100, 1250, 99_999, 1_234_567_890];

/** The decimal text of an amount, made without the code under test. */
function decimal(minor: number, digits: number): string {
  const text = String(minor).padStart(digits + 1, '0');
  const at = text.length - digits;
  return digits === 0 ? text : `${text.slice(0, at)}.${text.slice(at)}`;
}

describe('every currency of the table', () => {
  const { createCampaign, setBudget, setBid, listObjects, getObject, findByMarker } =
    wire.operations;
  const { downloadReport, submitReport, sendResults } = wire.operations;
  const inputOf = (name: string) =>
    (goodOf(name).find(({ kind }) => kind === 'build') as Fixture).input as never;

  it('has fixed digits, by CLDR as our minor units are counted', () => {
    expect(PAIRS.length).toBeGreaterThan(150);
    expect(currencies).toMatchObject({ USD: 2, EUR: 2, JPY: 0, KWD: 3, CLF: 4, HUF: 0, IQD: 0 });
    expect(PAIRS.filter(({ currency }) => !/^[A-Z]{3}$/.test(currency))).toEqual([]);
  });

  it('goes out as the amount it is, and comes back the same', () => {
    for (const pair of PAIRS) {
      const ctx = { ...BASE_CONTEXT, ...pair };
      for (const minor of AMOUNTS) {
        const said = `${pair.currency} ${minor}`;
        const text = decimal(minor, pair.currencyDigits);

        const changed = { kind: 'campaign', id: '9000000301', dailyMinor: minor } as const;
        const [budget] = jsonOf(setBudget.build(ctx, changed)).Campaigns;
        expect(budget.DailyBudget, said).toBe(Number(text));
        const campaign = { ...(inputOf('createCampaign') as object), dailyMinor: minor } as never;
        const [made] = jsonOf(createCampaign.build(ctx, campaign)).Campaigns;
        expect(made.DailyBudget, said).toBe(Number(text));
        const bid = { strategy: 'target_cost', targetMinor: minor, maxClickMinor: null } as const;
        const [cost] = jsonOf(
          setBid.build(ctx, { kind: 'campaign', id: '9000000301', bid }),
        ).Campaigns;
        expect(cost.BiddingScheme.TargetCpa, said).toBe(Number(text));

        const row = {
          Id: '9000000301',
          Name: 'Spring [AB12CD34EF56]',
          Status: 'Active',
          BudgetType: 'DailyBudgetStandard',
          DailyBudget: budget.DailyBudget,
        };
        const answer = respond({ Campaigns: [row], PartialErrors: [] });
        const list = { kind: 'campaign', parentId: null, cursor: null } as const;
        const items = [{ id: '9000000301', dailyMinor: minor }];
        expect(listObjects.parse(ctx, list, answer), said).toMatchObject({ value: { items } });
        expect(
          findByMarker.parse(ctx, { ...list, marker: 'AB12CD34EF56' }, answer),
          said,
        ).toMatchObject({ value: { items } });
        expect(
          getObject.parse(ctx, { kind: 'campaign', id: '9000000301', parentId: null }, answer),
          said,
        ).toMatchObject({ value: { dailyMinor: minor } });
      }
    }
  });

  it('goes out as the value of a result and comes back in a report', () => {
    const [head, day] = [
      'TimePeriod,AccountId,CampaignId,Spend,Impressions,Clicks,ConversionsQualified,Revenue\n',
      '2027-01-04,9000000101',
    ];
    const asked = inputOf('downloadReport') as object;
    const input = { ...asked, level: 'campaign', from: '2027-01-02', to: '2027-01-04' } as never;
    for (const pair of PAIRS) {
      const ctx = { ...BASE_CONTEXT, ...pair };
      const results = AMOUNTS.map((valueMinor, i) => ({
        ...{ key: `result-${i}`, kind: 'won', at: '2027-01-04T14:00:00Z', valueMinor },
        ...{ currency: pair.currency, clickIds: { msclkid: `a${i}` }, platformLeadId: null },
        ...{ email: null, phone: null, consent: 'granted' },
      }));
      const sent = jsonOf(
        sendResults?.build(ctx, { conversionId: 'Won', results } as never) as never,
      );
      const texts = AMOUNTS.map((minor) => decimal(minor, pair.currencyDigits));
      expect(sent.OfflineConversions, pair.currency).toMatchObject(
        texts.map((text) => ({
          ConversionValue: Number(text),
          ConversionCurrencyCode: pair.currency,
        })),
      );

      expect(() => submitReport?.build(ctx, inputOf('submitReport'))).not.toThrow();
      const rows = texts.map((text, i) => `${day},${9_000_000_301 + i},${text},1,1,0,${text}\n`);
      const file = zipSync({ 'report.csv': strToU8(head + rows.join('')) }, { level: 0 });
      expect(downloadReport?.parse(ctx, input, respond(file)), pair.currency).toMatchObject({
        ok: true,
        value: AMOUNTS.map((minor) => ({ spendMinor: minor, valueMinor: minor })),
      });
    }
  });
});
