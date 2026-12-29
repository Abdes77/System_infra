// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import { setBid, setBudget, setEndDay, setStatus } from '../src/change.ts';
import type { JsonObject } from '../src/read.ts';
import type { WireBid, WireOperation, WireResponse } from '../src/wire.ts';
import { jsonBody, unknownNames } from './fields.ts';
import { CONTEXT, currencyWith, expectRequest, fixturesOf, responseOf } from './fixtures.ts';

type InputOf<T> = T extends WireOperation<infer I, infer _O> ? I : never;
type StatusInput = InputOf<typeof setStatus>;
type BudgetInput = InputOf<typeof setBudget>;
type EndDayInput = InputOf<typeof setEndDay>;
type BidInput = InputOf<typeof setBid>;
type AnyOperation = WireOperation<unknown, unknown>;

const FOLDERS: [string, AnyOperation][] = [
  ['setStatus', setStatus as AnyOperation],
  ['setBudget', setBudget as AnyOperation],
  ['setEndDay', setEndDay as AnyOperation],
  ['setBid', setBid as AnyOperation],
];

const answered = (body: unknown, status = 200): WireResponse => ({
  status,
  headers: {},
  body: new TextEncoder().encode(JSON.stringify(body)),
});
const results = (...list: unknown[]): WireResponse => answered({ mutateOperationResponses: list });
const named = (result: string, name: string, account = CONTEXT.accountId): JsonObject => ({
  [result]: { resourceName: `customers/${account}/${name}` },
});
const UNKNOWN = { ok: false, error: { class: 'unknown', outcome: 'unknown' } };

interface Sent {
  update?: JsonObject & { resourceName: string };
  updateMask?: string;
  remove?: string;
}

/** The operations of a request; each one has one kind. */
function sentBy<I>(operation: WireOperation<I, unknown>, input: I, ctx = CONTEXT): Sent[] {
  const request = operation.build(ctx, input);
  expect(unknownNames(request)).toEqual([]);
  expect(accountOf(request)).toBe(ctx.accountId);
  const { mutateOperations } = jsonBody(request) as { mutateOperations: JsonObject[] };
  return mutateOperations.map((one) => {
    expect(Object.keys(one)).toHaveLength(1);
    return Object.values(one)[0] as Sent;
  });
}

/** The members that hold a value, as a mask writes them, without the name of the object. */
const leavesOf = (value: JsonObject, above = ''): string[] =>
  Object.entries(value).flatMap(([name, item]) => {
    if (above === '' && name === 'resourceName') return [];
    return typeof item === 'object' && item !== null
      ? leavesOf(item as JsonObject, `${above}${name}.`)
      : [`${above}${name}`];
  });

function expectBroken<I>(operation: WireOperation<I, unknown>, input: I): void {
  let thrown: unknown;
  try {
    operation.build(CONTEXT, input);
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(TypeError);
  // Never a value of the input.
  expect((thrown as TypeError).message).not.toMatch(/\d{3}|secret/);
  expect(operation.parse(CONTEXT, input, results())).toMatchObject(UNKNOWN);
}

describe.each(FOLDERS)('%s, the fixtures', (folder, operation) => {
  const fixtures = fixturesOf(folder);

  it('changes, and has fixtures of each sort', () => {
    expect(operation.effect).toBe('change');
    expect(new Set(fixtures.map((f) => f.kind))).toEqual(new Set(['build', 'answer', 'error']));
  });

  it.each(fixtures.map((f) => [f.file, f] as const))('%s', (_file, f) => {
    const request = operation.build(f.context, f.input);
    expect(unknownNames(request)).toEqual([]);
    expect(accountOf(request)).toBe(f.context.accountId);
    if (f.kind === 'build') expectRequest(request, f);
    else expect(operation.parse(f.context, f.input, responseOf(f))).toEqual(f.answer);
  });

  it('names in each mask exactly the members sent', () => {
    for (const f of fixtures.filter(({ file }) => !/not_supported|amount_too_small/.test(file))) {
      for (const { update, updateMask, remove } of sentBy(operation, f.input, f.context)) {
        if (update === undefined) {
          expect(remove, f.file).toMatch(/^customers\/1234567890\//);
          expect(updateMask, f.file).toBeUndefined();
          continue;
        }
        const leaves = leavesOf(update);
        // Only a bid without an amount names a field it does not send, which clears it.
        const { bid } = f.input as Partial<BidInput>;
        if (bid !== undefined && bid.targetMinor === null && bid.maxClickMinor === null) {
          expect(Object.keys(update), f.file).toEqual(['resourceName']);
          expect(updateMask, f.file).toMatch(/^\w+\.\w+$/);
        } else {
          expect(leaves.length, f.file).toBeGreaterThan(0);
          expect(updateMask, f.file).toBe(leaves.join(','));
        }
      }
    }
  });

  it('is done only when the answer names the changed object of this account', () => {
    for (const f of fixtures.filter(({ kind }) => kind === 'answer')) {
      const { mutateOperationResponses: good } = f.body as {
        mutateOperationResponses: JsonObject[];
      };
      const parse = (list: unknown[], more: JsonObject = {}): unknown =>
        operation.parse(f.context, f.input, answered({ mutateOperationResponses: list, ...more }));
      const text = JSON.stringify(good);
      const wrong: unknown[][] = [
        [],
        good.map(() => ({})),
        good.map(() => null),
        good.slice(0, -1),
        JSON.parse(text.replaceAll('1234567890', '9876543210')),
        JSON.parse(text.replace(/(\d)"/, '$19"')),
        JSON.parse(text.replaceAll('Result', 'LabelResult')),
        ...(good.length > 1 ? [[...good].reverse()] : []),
      ];
      expect(parse(good), f.file).toEqual(f.answer);
      for (const list of wrong) expect(parse(list), f.file).toMatchObject(UNKNOWN);
      expect(parse(good, { partialFailureError: { code: 3 } }), f.file).toMatchObject({
        ok: false,
        error: { outcome: 'unknown' },
      });
      expect(operation.parse(f.context, f.input, answered({}, 500)), f.file).toMatchObject({
        ok: false,
        error: { class: 'transient', outcome: 'unknown' },
      });
    }
  });
});

describe('setStatus', () => {
  const PAUSE: StatusInput = {
    kind: 'campaign',
    id: '111~777~S',
    parentId: null,
    status: 'paused',
  };

  it('does not read the parent', () => {
    for (const kind of ['campaign', 'ad_group', 'ad', 'keyword'] as const) {
      const id = { campaign: '111~777~S', ad_group: '222', ad: '222~444', keyword: '222~555' }[
        kind
      ];
      const input = { ...PAUSE, kind, id };
      expect(sentBy(setStatus, { ...input, parentId: 'anything' })).toEqual(
        sentBy(setStatus, input),
      );
    }
  });

  it('also stops a campaign of a kind we never make, and one without a budget in its id', () => {
    for (const id of ['114~780~O', '114~0~O']) {
      expect(sentBy(setStatus, { ...PAUSE, id })).toEqual([
        {
          update: { resourceName: 'customers/1234567890/campaigns/114', status: 'PAUSED' },
          updateMask: 'status',
        },
      ]);
    }
  });

  it('does not take the answer about one kind for another with the same number', () => {
    const group: StatusInput = { ...PAUSE, kind: 'ad_group', id: '333' };
    const other = results(named('assetGroupResult', 'assetGroups/333'));
    expect(setStatus.parse(CONTEXT, group, other)).toMatchObject(UNKNOWN);
    expect(setStatus.parse(CONTEXT, { ...group, id: 'g333' }, other)).toEqual({
      ok: true,
      value: { id: 'g333' },
    });
  });

  it.each<[string, Partial<StatusInput>]>([
    ['a kind that is not known', { kind: 'secret' as 'ad' }],
    ['a status that is not known', { status: 'REMOVED' as 'removed' }],
    ['a campaign id without its budget', { id: '111' }],
    ['a campaign id for an ad group', { kind: 'ad_group' }],
    ['a group id for an ad', { kind: 'ad', id: 'g333' }],
    ['an ad of an asset group for a keyword', { kind: 'keyword', id: 'g333~ad' }],
    ['another resource in the id', { kind: 'keyword', id: '222~555/../../campaigns/111' }],
  ])('throws for %s', (_name, wrong) => {
    expectBroken(setStatus, { ...PAUSE, ...wrong });
  });
});

describe('setBudget', () => {
  const BUDGET: BudgetInput = { kind: 'campaign', id: '111~777~S', dailyMinor: 6235 };

  it.each([
    [0, 1, '1000000'],
    [0, 6000, '6000000000'],
    [2, 1, '10000'],
    [2, 6235, '62350000'],
    [3, 1, '1000'],
    [3, 12345, '12345000'],
    [2, Number.MAX_SAFE_INTEGER, '90071992547409910000'],
  ])('with %i digits sends %i as %s micros', (currencyDigits, dailyMinor, micros) => {
    const ctx = { ...CONTEXT, ...currencyWith(currencyDigits) };
    const [budget] = sentBy(setBudget, { ...BUDGET, dailyMinor }, ctx);
    expect(budget?.update?.amountMicros).toBe(micros);
  });

  it('changes the budget of the id only, ties the campaign to it, and is all or nothing', () => {
    const request = setBudget.build(CONTEXT, { ...BUDGET, id: '5~6~D' });
    expect(Object.keys(jsonBody(request) as JsonObject)).toEqual(['mutateOperations']);
    expect(sentBy(setBudget, { ...BUDGET, id: '5~6~D' })).toEqual([
      {
        update: {
          resourceName: 'customers/1234567890/campaignBudgets/6',
          amountMicros: '62350000',
        },
        updateMask: 'amountMicros',
      },
      {
        update: {
          resourceName: 'customers/1234567890/campaigns/5',
          campaignBudget: 'customers/1234567890/campaignBudgets/6',
        },
        updateMask: 'campaignBudget',
      },
    ]);
  });

  it('is not done when only one of the two is', () => {
    const budget = named('campaignBudgetResult', 'campaignBudgets/777');
    const campaign = named('campaignResult', 'campaigns/111');
    const other = named('campaignBudgetResult', 'campaignBudgets/778');
    for (const list of [[budget], [budget, {}], [{}, campaign], [campaign], [other, campaign]]) {
      expect(setBudget.parse(CONTEXT, BUDGET, results(...list))).toMatchObject(UNKNOWN);
    }
  });

  it.each<[string, Partial<BudgetInput>]>([
    ['an ad group', { kind: 'ad_group', id: '222' }],
    ['an ad group with the id of a campaign', { kind: 'ad_group' }],
    ['an id without a budget', { id: '111~0~S' }],
    ['an amount of 0', { dailyMinor: 0 }],
    ['an amount below 0', { dailyMinor: -100 }],
    ['a part of the smallest unit', { dailyMinor: 100.5 }],
    ['less than the smallest unit', { dailyMinor: 0.5 }],
    ['no number', { dailyMinor: Number.NaN }],
    ['no end', { dailyMinor: Number.POSITIVE_INFINITY }],
    ['an amount past the safe numbers', { dailyMinor: 2 ** 53 }],
    ['a text', { dailyMinor: '500' as unknown as number }],
    ['nothing', { dailyMinor: null as unknown as number }],
  ])('throws for %s', (_name, wrong) => {
    expectBroken(setBudget, { ...BUDGET, ...wrong });
  });
});

describe('setEndDay', () => {
  const END: EndDayInput = { campaignId: '111~777~S', adGroupIds: [], endDay: '2028-02-29' };

  it('sends the last second of the day and does not read the ad groups', () => {
    const [sent] = sentBy(setEndDay, { ...END, adGroupIds: ['anything'] });
    expect(sent?.update?.endDateTime).toBe('2028-02-29 23:59:59');
    expect([sent]).toEqual(sentBy(setEndDay, END));
  });

  // A mask without a value would let the campaign run without an end.
  it.each([
    '',
    '2027-02-29',
    '2027-2-1',
    '2027-02-01 23:59:59',
    null as unknown as string,
    undefined as unknown as string,
  ])('throws for the day %j', (endDay) => {
    expectBroken(setEndDay, { ...END, endDay });
  });

  it('throws for an id that is no campaign', () => {
    expectBroken(setEndDay, { ...END, campaignId: '222' });
  });
});

describe('setBid', () => {
  const BID: WireBid = { strategy: 'max_clicks', targetMinor: null, maxClickMinor: 180 };
  const CAMPAIGN: BidInput = { kind: 'campaign', id: '111~777~S', bid: BID };

  it.each([
    [0, '180000000'],
    [2, '1800000'],
    [3, '180000'],
  ])('with %i digits sends 180 as %s micros', (currencyDigits, micros) => {
    const ctx = { ...CONTEXT, ...currencyWith(currencyDigits) };
    expect(sentBy(setBid, CAMPAIGN, ctx)[0]?.update?.targetSpend).toEqual({
      cpcBidCeilingMicros: micros,
    });
    const bid: WireBid = { strategy: 'target_cost', targetMinor: 180, maxClickMinor: null };
    expect(sentBy(setBid, { ...CAMPAIGN, bid }, ctx)[0]?.update?.maximizeConversions).toEqual({
      targetCpaMicros: micros,
    });
  });

  it('refuses a limit the strategy does not have instead of dropping it', () => {
    const refused = (bid: WireBid): unknown =>
      setBid.parse(
        CONTEXT,
        { ...CAMPAIGN, bid },
        results(named('campaignResult', 'campaigns/111')),
      );
    for (const [bid, field] of [
      [{ ...BID, strategy: 'max_conversions' }, 'bid.maxClickMinor'],
      [{ ...BID, strategy: 'target_cost', targetMinor: 1 }, 'bid.maxClickMinor'],
      [{ ...BID, targetMinor: 1 }, 'bid.targetMinor'],
    ] as const) {
      expect(refused(bid)).toMatchObject({
        ok: false,
        error: { code: 'bid_not_supported', field, outcome: 'not_applied' },
      });
    }
  });

  it.each<[string, Partial<BidInput>]>([
    ['a kind that is not known', { kind: 'ad' as 'ad_group' }],
    ['a group id for a campaign', { id: '222' }],
    ['a campaign id for an ad group', { kind: 'ad_group' }],
    ['a most for one click of 0', { bid: { ...BID, maxClickMinor: 0 } }],
    ['a part of the smallest unit', { bid: { ...BID, maxClickMinor: 1.5 } }],
    ['a target cost without a target', { bid: { ...BID, strategy: 'target_cost' } }],
    ['a strategy that is not known', { bid: { ...BID, strategy: 'secret' as 'max_clicks' } }],
    [
      'a broken bid for an ad group',
      { kind: 'ad_group', id: '222', bid: { ...BID, maxClickMinor: 0 } },
    ],
  ])('throws for %s', (_name, wrong) => {
    expectBroken(setBid, { ...CAMPAIGN, ...wrong });
  });
});
