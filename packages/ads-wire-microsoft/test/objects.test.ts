// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import { findByMarker, findTargets, getObject, listObjects, OBJECT_NOTES } from '../src/objects.ts';
import type { WireObject, WireObjectKind } from '../src/wire.ts';
import { BASE_CONTEXT, refusalProblems, runFixtures } from './fixtures.ts';

runFixtures('listObjects', listObjects, accountOf);
runFixtures('getObject', getObject, accountOf);
runFixtures('findByMarker', findByMarker, accountOf);
runFixtures('findTargets', findTargets, accountOf);

const MARKER = 'AB12CD34EF56';
const LISTS = { campaign: 'Campaigns', ad_group: 'AdGroups', ad: 'Ads', keyword: 'Keywords' };
const KINDS = Object.keys(LISTS) as WireObjectKind[];
const parentOf = (kind: WireObjectKind) => (kind === 'campaign' ? null : '9000000401');
const answer = (body: unknown) => ({
  status: 200,
  headers: {},
  body: new TextEncoder().encode(JSON.stringify(body)),
});
const unreadable = (field: string) => ({
  ok: false,
  error: { class: 'unknown', code: 'unreadable', field, outcome: 'unknown' },
});

/** The one object that `listObjects` reads from a row; `getObject` must read the same. */
function read(kind: WireObjectKind, row: Record<string, unknown>): WireObject {
  const response = answer({ [LISTS[kind]]: [{ Id: '9000000501', ...row }], PartialErrors: [] });
  const at = { kind, parentId: parentOf(kind) };
  const listed = listObjects.parse(BASE_CONTEXT, { cursor: null, ...at }, response);
  const one = getObject.parse(BASE_CONTEXT, { id: '9000000501', ...at }, response);
  if (!listed.ok || !one.ok) throw new Error('not read');
  expect(listed.value.items).toEqual([one.value]);
  return one.value as WireObject;
}

describe('requests', () => {
  it('ask for eight types of campaigns with fourteen additional fields', () => {
    const inputs = { kind: 'campaign', parentId: null } as const;
    const bodies = [
      listObjects.build(BASE_CONTEXT, { ...inputs, cursor: null }),
      findByMarker.build(BASE_CONTEXT, { ...inputs, cursor: null, marker: MARKER }),
      getObject.build(BASE_CONTEXT, { ...inputs, id: '9000000301' }),
    ].map(({ body }) => JSON.parse(String(body)));
    for (const { CampaignType, ReturnAdditionalFields } of bodies) {
      expect(new Set(CampaignType.split(', ')).size).toBe(8);
      const fields = ReturnAdditionalFields.split(', ');
      expect(fields).toHaveLength(14);
      expect(new Set(fields).size).toBe(14);
      expect(fields).toEqual(
        expect.arrayContaining(['LifetimeBudgetFields', 'CpvCpmBiddingScheme']),
      );
    }
  });

  it('ask for eight types of ads and never for Image', () => {
    const request = listObjects.build(BASE_CONTEXT, {
      cursor: null,
      kind: 'ad',
      parentId: '9000000401',
    });
    const { AdTypes } = JSON.parse(String(request.body));
    expect(new Set(AdTypes).size).toBe(8);
    expect(AdTypes).not.toContain('Image');
  });

  it('refuse ids that are no ids', () => {
    const build = (id: string, parentId: string) => () =>
      getObject.build(BASE_CONTEXT, { kind: 'ad', id, parentId });
    expect(refusalProblems({ code: 'bad_id', field: 'id' }, build('x', '1'))).toEqual([]);
    expect(refusalProblems({ code: 'bad_id', field: 'parentId' }, build('1', ''))).toEqual([]);
  });
});

describe('statuses', () => {
  const both = { Active: 'active', Paused: 'paused', Deleted: 'removed', Frozen: 'active' };
  const words: Record<WireObjectKind, Record<string, string>> = {
    campaign: {
      ...both,
      BudgetPaused: 'active',
      BudgetAndManualPaused: 'paused',
      Suspended: 'active',
      // A word of ad groups only: unknown here, so careful.
      Expired: 'active',
    },
    ad_group: { ...both, Expired: 'paused', BudgetAndManualPaused: 'active' },
    ad: { ...both, Inactive: 'active', Expired: 'active' },
    keyword: { ...both, Inactive: 'active' },
  };
  for (const kind of KINDS) {
    it.each(Object.entries(words[kind]))(`${kind}: %s is %s`, (Status, status) => {
      expect(read(kind, { Status }).status).toBe(status);
    });
    it(`${kind}: no word at all is active`, () => {
      for (const Status of [null, undefined, 7, 'paused', 'toString']) {
        expect(read(kind, { Status }).status).toBe('active');
      }
    });
  }
});

describe('reviews', () => {
  const words = {
    Active: 'approved',
    ActiveLimited: 'limited',
    Disapproved: 'rejected',
    Inactive: 'pending',
    Pondering: 'unknown',
  };
  it.each(Object.entries(words))('%s is %s', (EditorialStatus, review) => {
    expect(read('ad', { EditorialStatus }).review).toBe(review);
    expect(read('keyword', { EditorialStatus }).review).toBe(review);
    // Microsoft reviews neither campaigns nor ad groups.
    expect(read('campaign', { EditorialStatus }).review).toBe('unknown');
    expect(read('ad_group', { EditorialStatus }).review).toBe('unknown');
  });

  it('gives refused texts for a responsive search ad only', () => {
    const refused = { EditorialStatus: 'Disapproved' };
    const Headlines = [
      { ...refused, Asset: { Text: 'A' } },
      { ...refused, Asset: null },
      null,
      { EditorialStatus: 'Unknown', Asset: { Text: 'B' } },
    ];
    const reasons = (Type: string) =>
      read('ad', { Type, Headlines, Descriptions: 'none' }).reviewReasons;
    expect(reasons('ResponsiveSearch')).toEqual(['A']);
    expect(reasons('ResponsiveAd')).toEqual([]);
  });
});

describe('budgets', () => {
  const daily = { BudgetType: 'DailyBudgetStandard', DailyBudget: 12.5 };
  const budget = (row: Record<string, unknown>) => {
    const { dailyMinor, lifetimeMinor, sharedBudgetId } = read('campaign', row);
    return [dailyMinor, lifetimeMinor, sharedBudgetId];
  };

  it('reads the two daily types, the lifetime type and nothing else', () => {
    expect(budget(daily)).toEqual([1250, null, null]);
    expect(budget({ ...daily, BudgetType: 'DailyBudgetAccelerated' })).toEqual([1250, null, null]);
    expect(budget({ ...daily, BudgetType: 'LifetimeBudgetStandard' })).toEqual([null, 1250, null]);
    for (const BudgetType of [null, undefined, '', 'WeeklyBudget']) {
      expect(budget({ ...daily, BudgetType })).toEqual([null, null, null]);
    }
  });

  it('is null when the amount cannot be read', () => {
    for (const DailyBudget of [null, undefined, '', 'plenty', -5, '1,200', {}, 1e30]) {
      expect(budget({ ...daily, DailyBudget })).toEqual([null, null, null]);
    }
  });

  it('is shared with an id over 0', () => {
    for (const BudgetId of [null, undefined, '0', 0]) {
      expect(budget({ ...daily, BudgetId })).toEqual([1250, null, null]);
    }
    expect(budget({ ...daily, BudgetId: '9000000801' })).toEqual([1250, null, '9000000801']);
  });

  it('is null when it is shared under an id that cannot be read', () => {
    for (const BudgetId of [2 ** 53, 'x', '', {}, false]) {
      expect(budget({ ...daily, BudgetId })).toEqual([null, null, null]);
    }
  });

  it('is never on an ad group, ad or keyword', () => {
    for (const kind of ['ad_group', 'ad', 'keyword'] as const) {
      const object = read(kind, { ...daily, BudgetId: '9000000801' });
      expect(object).toMatchObject({ dailyMinor: null, lifetimeMinor: null, sharedBudgetId: null });
    }
  });
});

describe('getObject', () => {
  const ask = { kind: 'campaign', id: '9000000301', parentId: null } as const;
  const parse = (body: unknown) => getObject.parse(BASE_CONTEXT, ask, answer(body));
  const partial = (Code: number, ErrorCode: string) => [
    { Index: 0, Code, ErrorCode, Message: 'No.', Type: 'BatchError' },
  ];

  it('does not take another campaign, or two, for the one asked for', () => {
    const other = { Id: '9000000302', Name: 'Other', Status: 'Paused' };
    expect(parse({ Campaigns: [other] })).toMatchObject(unreadable('Campaigns'));
    const two = [null, { ...other, Id: '9000000301' }];
    expect(parse({ Campaigns: two })).toMatchObject(unreadable('Campaigns'));
  });

  it('says "not found" only when the list is there', () => {
    const PartialErrors = partial(1100, 'CampaignServiceInvalidCampaignId');
    expect(parse({ Campaigns: [null], PartialErrors })).toEqual({ ok: true, value: null });
    expect(parse({ Campaigns: [], PartialErrors })).toEqual({ ok: true, value: null });
    expect(parse({ Campaigns: null, PartialErrors })).toMatchObject(unreadable('Campaigns'));
    expect(parse({ PartialErrors })).toMatchObject(unreadable('Campaigns'));
  });

  it('does not say "not found" when another partial error stands beside it', () => {
    const notFound = partial(1100, 'CampaignServiceInvalidCampaignId');
    const otherType = partial(516, 'CampaignServiceIdsNotPassed');
    for (const PartialErrors of [
      [...notFound, ...otherType],
      [...otherType, ...notFound],
      [...notFound, { ...otherType[0], Index: null }],
    ]) {
      const result = parse({ Campaigns: [null], PartialErrors });
      expect(result).toMatchObject({ ok: false, error: { class: 'invalid', code: '516' } });
    }
    expect(parse({ Campaigns: [null], PartialErrors: [...notFound, 'x'] })).toMatchObject({
      ok: false,
      error: { code: 'unreadable' },
    });
  });

  it('keeps an object that is there', () => {
    const PartialErrors = partial(1100, 'CampaignServiceInvalidCampaignId');
    const Campaigns = [{ Id: '9000000301', Name: 'There', Status: 'Active' }];
    expect(parse({ Campaigns, PartialErrors })).toMatchObject({ value: { status: 'active' } });
  });

  it('does not say "not found" for a partial error that cannot be read', () => {
    const error = { class: 'unknown', outcome: 'unknown' };
    expect(parse({ Campaigns: [null], PartialErrors: ['x'] })).toMatchObject({ ok: false, error });
  });
});

describe('findByMarker', () => {
  const find = (kind: 'campaign' | 'ad_group' | 'ad', row: Record<string, unknown>) =>
    findByMarker.parse(
      BASE_CONTEXT,
      { cursor: null, kind, parentId: parentOf(kind), marker: MARKER },
      answer({ [LISTS[kind]]: [{ Id: '9000000501', ...row }] }),
    );

  it('does not say "none" when a name cannot be read', () => {
    for (const Name of [null, undefined, '', 7]) {
      expect(find('campaign', { Name })).toMatchObject(unreadable('Campaigns'));
      expect(find('ad_group', { Name })).toMatchObject(unreadable('AdGroups'));
    }
  });

  it('does not say "none" when a landing address cannot be read', () => {
    for (const FinalUrls of ['https://www.example.com', [null], [''], {}]) {
      expect(find('ad', { FinalUrls })).toMatchObject(unreadable('Ads'));
    }
    for (const FinalUrls of [null, undefined, []]) {
      expect(find('ad', { FinalUrls })).toMatchObject({ ok: true, value: { items: [] } });
    }
  });

  it.each(['', 'AB12CD34EF567', 'AB12CD34EF5\n', 'AB12\tD34EF56'])('refuses "%s"', (marker) => {
    const run = () =>
      findByMarker.build(BASE_CONTEXT, { cursor: null, kind: 'campaign', parentId: null, marker });
    expect(refusalProblems({ code: 'bad_marker', field: 'marker' }, run)).toEqual([]);
  });
});

it('notes say what a caller must know', () => {
  expect(Object.keys(OBJECT_NOTES)).toEqual([
    'listObjects',
    'getObject',
    'findByMarker',
    'findTargets',
  ]);
  expect(OBJECT_NOTES.listObjects?.note).toContain('no paging');
  expect(OBJECT_NOTES.findTargets?.note).toContain('placesFile');
});

it('a kind that every object has as a member makes no address', () => {
  const kind = '__proto__' as 'campaign';
  const run = () =>
    findByMarker.build(BASE_CONTEXT, { cursor: null, kind, parentId: '1', marker: MARKER });
  expect(refusalProblems({ code: 'not_supported', field: 'kind' }, run)).toEqual([]);
});

it('a kind that is no text of the four is refused, and its answer is never read', () => {
  const throwing = {
    toString() {
      throw new Error('no text');
    },
  };
  const texts = ['', 'Campaign', 'campaigns', 'constructor', '__proto__'];
  const likeOne = [['campaign'], [['ad']], new String('campaign'), { toString: () => 'campaign' }];
  const others = [undefined, null, 7, {}, Symbol('campaign'), throwing];
  const responses = [
    answer({ Campaigns: [{ Id: '9000000301', Name: MARKER }], PartialErrors: [] }),
    answer({}),
    { ...answer({}), status: 401 },
  ];
  const operations = { listObjects, getObject, findByMarker };
  for (const kind of [...texts, ...likeOne, ...others]) {
    const input = { kind, parentId: '9000000401', cursor: null, id: '9000000301', marker: MARKER };
    for (const [name, { build, parse }] of Object.entries(operations)) {
      // A pair that does not fit changes nothing: what is no campaign holds no amount.
      for (const ctx of [BASE_CONTEXT, { ...BASE_CONTEXT, currencyDigits: 0 }]) {
        const run = () => build(ctx, input as never);
        expect(refusalProblems({ code: 'not_supported', field: 'kind' }, run), name).toEqual([]);
        for (const response of responses) {
          expect(parse(ctx, input as never, response), name).toEqual({
            ok: false,
            error: {
              class: 'invalid',
              code: 'not_supported',
              message: expect.stringMatching(/^.{1,1000}$/),
              retryAfterMs: null,
              field: 'kind',
              outcome: 'not_applied',
            },
          });
        }
      }
    }
  }
});
