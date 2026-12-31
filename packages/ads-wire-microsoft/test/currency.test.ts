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
import {
  BASE_CONTEXT,
  errorShapeProblems,
  type Fixture,
  loadFixtures,
  refusalProblems,
} from './fixtures.ts';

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
/** Of these only a campaign holds an amount. */
const BY_KIND = ['listObjects', 'getObject', 'findByMarker'];
const OTHER_KINDS = ['ad_group', 'ad', 'keyword'];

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
const kindIn = ({ input }: Fixture) => (input as { kind: string }).kind;
/** The files whose input holds an amount, and those of the kinds that hold none. */
const withAmount = (name: string) =>
  goodOf(name).filter((file) => !BY_KIND.includes(name) || kindIn(file) === 'campaign');
const withNone = (name: string) =>
  goodOf(name).filter((file) => BY_KIND.includes(name) && kindIn(file) !== 'campaign');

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
    for (const { file, ctx, input } of withAmount(name)) {
      const run = () => build(wrongIn(ctx, wrong), input as never);
      expect(refusalProblems({ code: 'bad_currency', field: wrong[2] }, run), file).toEqual([]);
    }
  });

  it.each(WRONG)('reads no amount and no success for %j with %j digits', (...wrong) => {
    for (const { file, ctx, input } of withAmount(name)) {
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
    };
    const { input } = withAmount(name)[0] as Fixture;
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

describe.each(BY_KIND)('%s of what holds no amount', (name) => {
  const { build, parse } = operationOf(name);

  it.each(OTHER_KINDS)('%s: every pair builds the same and reads the same', (kind) => {
    const { input } = goodOf(name)[0] as Fixture;
    const asked = { ...(input as object), kind, parentId: '9000000301' };
    const inputs = withNone(name)
      .filter((file) => kindIn(file) === kind)
      .map((file) => file.input);
    const none = respond({ AdGroups: [], Ads: [], Keywords: [], PartialErrors: [] });
    let read = 0;
    for (const good of [asked, ...inputs] as never[]) {
      const request = build(BASE_CONTEXT, good);
      for (const wrong of WRONG) {
        const ctx = wrongIn(BASE_CONTEXT, wrong);
        expect(build(ctx, good)).toEqual(request);
        for (const [what, response] of [...responsesOf(name), ['none', none] as const]) {
          const answer = parse(BASE_CONTEXT, good, response);
          expect(parse(ctx, good, response), what).toEqual(answer);
          if (answer.ok) read += 1;
        }
      }
    }
    expect(read).toBeGreaterThan(0);
  });
});

describe('a campaign that is stopped with a pair that does not fit', () => {
  const ctx = { ...BASE_CONTEXT, currencyDigits: 0 };
  const { setStatus, setEndDay, listObjects, getObject } = wire.operations;
  const CAMPAIGN = { kind: 'campaign', id: '9000000301', parentId: null } as const;
  const DONE = respond({ PartialErrors: [] });

  it('is paused, its ad groups are listed and get their end, and only the campaign is not read', () => {
    const pause = { ...CAMPAIGN, status: 'paused' } as const;
    expect(jsonOf(setStatus.build(ctx, pause)).Campaigns[0].Status).toBe('Paused');
    expect(setStatus.parse(ctx, pause, DONE).ok).toBe(true);

    const groups = { kind: 'ad_group', parentId: CAMPAIGN.id, cursor: null } as const;
    expect(() => listObjects.build(ctx, groups)).not.toThrow();
    const row = { Id: '9000000401', Name: 'One', EndDate: { Day: 5, Month: 1, Year: 2027 } };
    const list = listObjects.parse(ctx, groups, respond({ AdGroups: [row], PartialErrors: [] }));
    expect(list).toMatchObject({ value: { items: [{ id: '9000000401', endDay: '2027-01-05' }] } });

    const end = { campaignId: CAMPAIGN.id, adGroupIds: ['9000000401'], endDay: '2027-01-05' };
    expect(() => setEndDay.build(ctx, end)).not.toThrow();
    expect(setEndDay.parse(ctx, end, DONE).ok).toBe(true);
    expect(() => getObject.build(ctx, CAMPAIGN)).toThrow('bad_currency');
  });

  it.each(['setStatus', 'setEndDay'])('the note of %s says so', (name) => {
    expect(WIRE_NOTES[name]?.note).toMatch(
      /currencyDigits do not fit .* a pause and an end day can be sent .* cannot be read back until/,
    );
  });
});

describe('the notes on the pair', () => {
  it.each(WITH_AMOUNTS)('%s: a pair that fits another account is not seen here', (name) => {
    expect(WIRE_NOTES[name]?.note).toMatch(/JPY for an account in dollars.* from getAccount/);
  });

  it.each(BY_KIND)('%s: only a campaign needs it', (name) => {
    expect(WIRE_NOTES[name]?.note).toContain('Refused too, for a campaign only');
  });

  it.each(WITH_AMOUNTS)('%s: names currencies without digits as examples, not as all', (name) => {
    expect(WIRE_NOTES[name]?.note).toContain('for example HUF, IDR, COP, PKR and IQD');
  });

  it('tell nobody to look for what no operation reads', () => {
    const { sendResults, setBid, setBudget } = WIRE_NOTES;
    for (const note of [sendResults?.note, setBid?.note]) {
      expect(note).not.toMatch(/look before it is sent again|read the object back/);
    }
    expect(setBudget?.note).toContain('look before it is sent again');
    expect(sendResults?.note).toMatch(/No operation reads which results arrived.*only hashes/);
    expect(setBid?.note).toMatch(/No operation reads a bid strategy.*send the same setBid again/);
  });
});

describe('a context that answers otherwise the second time', () => {
  /** Right at the first look at each member, another account, currency and time from then on. */
  function turning(ctx: WireContext): WireContext {
    const later = {
      ...{ accountId: '9000000199', managerId: '9000000299', identityId: null },
      ...{ currency: 'JPY', currencyDigits: 4, timeZone: 'Asia/Tokyo' },
      now: '2020-01-01T00:00:00Z',
    };
    const turned = {} as WireContext;
    for (const [name, second] of Object.entries(later)) {
      let isRead = false;
      Object.defineProperty(turned, name, {
        enumerable: true,
        get() {
          if (isRead) return second;
          isRead = true;
          return ctx[name as keyof WireContext];
        },
      });
    }
    return turned;
  }

  it.each([...WITH_AMOUNTS, 'createConversion'])('%s builds what it checked', (name) => {
    const { build } = operationOf(name);
    for (const { file, ctx, input } of withAmount(name)) {
      const built = build(turning(ctx), input as never);
      expect(built, file).toEqual(build(ctx, input as never));
    }
  });

  it.each([...WITH_AMOUNTS, 'getAccount'])('%s reads with what it checked', (name) => {
    const { parse } = operationOf(name);
    for (const { file, ctx, input } of withAmount(name)) {
      for (const [what, response] of responsesOf(name)) {
        const read = parse(turning(ctx), input as never, response);
        expect(read, `${file}, ${what}`).toEqual(parse(ctx, input as never, response));
      }
    }
  });
});

describe('an answer without a context', () => {
  const throwing = (member: keyof WireContext) =>
    Object.defineProperty({ ...BASE_CONTEXT }, member, {
      enumerable: true,
      get() {
        throw new Error(`no ${member}`);
      },
    });
  const NONE = [
    ...[undefined, null, {}, [], 7, 'USD'],
    ...[throwing('currency'), throwing('accountId'), throwing('now')],
  ] as unknown as WireContext[];
  /** These alone look at the context; the others read the answer as with any other. */
  const LOOKS = [...WITH_AMOUNTS, 'getAccount'];

  it.each(NAMES)('%s never throws and answers in the form of the contract', (name) => {
    const { parse } = operationOf(name);
    for (const fixture of goodOf(name)) {
      const { file, ctx, input } = fixture;
      const isAsked = LOOKS.includes(name) && !withNone(name).includes(fixture);
      for (const [what, response] of responsesOf(name)) {
        const usual = parse(ctx, input as never, response);
        for (const none of NONE) {
          const answer = parse(none, input as never, response);
          if (!isAsked) expect(answer, `${file}, ${what}`).toEqual(usual);
          else if (name === 'getAccount') expect(answer.ok, `${file}, ${what}`).toBe(false);
          else {
            for (const error of errorsOf(name, input, answer)) {
              expect(error, `${file}, ${what}`).toMatchObject({ code: 'bad_currency' });
            }
          }
          expect(errorShapeProblems('answer', answer, undefined)).toEqual([]);
        }
      }
    }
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
