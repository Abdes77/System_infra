// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import { writeCursor } from '../src/cursor.ts';
import { findByMarker, getObject, listObjects } from '../src/objects.ts';
import type { WireObject, WireOperation, WireResponse } from '../src/wire.ts';
import { jsonBody, readQuery, unknownNames } from './fields.ts';
import { CONTEXT, expectRequest, fixturesOf, responseOf } from './fixtures.ts';

type ListInput = Parameters<typeof listObjects.build>[1];
type GetInput = Parameters<typeof getObject.build>[1];
type FindInput = Parameters<typeof findByMarker.build>[1];
type Json = Record<string, unknown>;

const MARKER = 'abcdefgh2345';
const OTHER = 'uvwxyz234567';
const HARMLESS = 'SELECT customer.id FROM customer LIMIT 1';

const list = (kind: ListInput['kind'], parentId: string | null = null, cursor = null) =>
  ({ kind, parentId, cursor }) as ListInput;
const find = (kind: FindInput['kind'], parentId: string | null = null, cursor = null) =>
  ({ kind, parentId, marker: MARKER, cursor }) as FindInput;

const answered = (body: unknown): WireResponse => ({
  status: 200,
  headers: {},
  body: new TextEncoder().encode(JSON.stringify(body)),
});
const bodyOf = <I>(operation: WireOperation<I, unknown>, input: I) => {
  const request = operation.build(CONTEXT, input);
  expect(unknownNames(request)).toEqual([]);
  expect(accountOf(request)).toBe(CONTEXT.accountId);
  return jsonBody(request) as { query: string; pageToken?: string };
};
const parse = <I, O>(operation: WireOperation<I, O>, input: I, results: unknown[], more = {}) =>
  operation.parse(CONTEXT, input, answered({ fieldMask: 'customer.id', results, ...more }));
const valueIn = <I, O>(operation: WireOperation<I, O>, input: I, results: unknown[]): O => {
  const answer = parse(operation, input, results);
  if (!answer.ok) throw new Error(answer.error.message);
  return answer.value;
};
const unreadable = (why: string) => ({
  ok: false,
  error: {
    class: 'unknown',
    code: 'unreadable_answer',
    message: `The answer of Google cannot be read${why}.`,
    retryAfterMs: null,
    field: null,
    outcome: 'unknown',
  },
});

// ---------- rows of Google ----------

const campaign = (more: Json = {}): Json => ({
  id: '111',
  campaignBudget: 'customers/1234567890/campaignBudgets/777',
  advertisingChannelType: 'SEARCH',
  status: 'ENABLED',
  ...more,
});
const DAILY = { amountMicros: '50000000', period: 'DAILY', referenceCount: '1' };

/** Per stage a row with the number `id`; `more` goes into the object itself. */
const ROW = {
  campaign: (id: string, more: Json = {}) => ({
    campaign: campaign({ id, name: `Spring [${MARKER}]`, ...more }),
    campaignBudget: DAILY,
  }),
  ad_group: (id: string, more: Json = {}) => ({
    campaign: campaign(),
    adGroup: { id, name: `Roofs [${MARKER}]`, status: 'ENABLED', ...more },
  }),
  asset_group: (id: string, more: Json = {}) => ({
    campaign: campaign({ id: '112', advertisingChannelType: 'PERFORMANCE_MAX' }),
    assetGroup: {
      id,
      name: `Roofs [${MARKER}]`,
      status: 'ENABLED',
      finalUrls: ['https://example.com/offer'],
      finalUrlSuffix: `utm_content=${MARKER}`,
      ...more,
    },
  }),
  ad: (id: string, more: Json = {}) => ({
    campaign: campaign(),
    adGroup: { id: '222', status: 'ENABLED' },
    adGroupAd: {
      status: 'ENABLED',
      ad: {
        id,
        finalUrls: ['https://example.com/offer'],
        finalUrlSuffix: `utm_content=${MARKER}`,
        ...more,
      },
    },
  }),
  keyword: (id: string, more: Json = {}) => ({
    campaign: campaign(),
    adGroup: { id: '222', status: 'ENABLED' },
    adGroupCriterion: {
      criterionId: id,
      keyword: { text: 'roof repair', matchType: 'EXACT' },
      status: 'ENABLED',
      ...more,
    },
  }),
};
const rowsOf = (stage: keyof typeof ROW, count: number, first = 1001) =>
  Array.from({ length: count }, (_, i) => ROW[stage](String(first + i)));

// ---------- the fixtures ----------

function followsFixtures<I>(name: string, operation: WireOperation<I, unknown>): void {
  describe(`${name}, the fixtures`, () => {
    const fixtures = fixturesOf(name);

    it('only reads', () => {
      expect(operation.effect).toBe('read');
      expect(new Set(fixtures.map((f) => f.kind))).toEqual(new Set(['build', 'answer', 'error']));
    });

    it.each(fixtures.map((f) => [f.file, f] as const))('%s', (_file, f) => {
      const input = f.input as I;
      const request = operation.build(f.context, input);
      expect(unknownNames(request)).toEqual([]);
      expect(accountOf(request)).toBe(f.context.accountId);
      if (f.kind === 'build') expectRequest(request, f);
      else expect(operation.parse(f.context, input, responseOf(f))).toEqual(f.answer);
    });
  });
}
followsFixtures('listObjects', listObjects);
followsFixtures('getObject', getObject);
followsFixtures('findByMarker', findByMarker);

it('has a fixture for each status and review value of every kind that has them', () => {
  const items = fixturesOf('listObjects', 'answer').flatMap(
    (f) => (f.answer as { value: { items: WireObject[] } }).value.items,
  );
  const seen = (kind: string, member: 'status' | 'review', group: boolean) =>
    [
      ...new Set(
        items
          .filter((item) => item.kind === kind && item.id.startsWith('g') === group)
          .map((item) => item[member]),
      ),
    ].sort();
  const reviews = ['approved', 'limited', 'pending', 'rejected', 'unknown'];
  expect(seen('ad', 'review', false)).toEqual(reviews);
  expect(seen('ad', 'review', true)).toEqual(reviews);
  expect(seen('ad_group', 'review', true)).toEqual(reviews);
  expect(seen('keyword', 'review', false)).toEqual(reviews.filter((one) => one !== 'limited'));
  expect(seen('campaign', 'review', false)).toEqual(['unknown']);
  for (const kind of ['campaign', 'ad_group', 'ad', 'keyword']) {
    expect(seen(kind, 'status', false)).toEqual(['active', 'paused']);
  }
});

// ---------- pages ----------

describe('a list in pages', () => {
  const cursor = (stage: string, token: string) => writeCursor(stage, token);
  const second = cursor('asset_group', '0');
  /** Kind, parent, cursor, what is read, and where a page that is not full goes on. */
  const pages = [
    ['campaign', null, null, 'campaign', null],
    ['ad_group', null, null, 'ad_group', second],
    ['ad_group', null, second, 'asset_group', null],
    ['ad_group', '111~777~S', null, 'ad_group', null],
    ['ad_group', '111~777~D', null, 'ad_group', null],
    ['ad_group', '111~777~O', null, 'ad_group', null],
    ['ad_group', '112~778~P', null, 'asset_group', null],
    ['ad', null, null, 'ad', second],
    ['ad', null, second, 'asset_group', null],
    ['ad', '222', null, 'ad', null],
  ] as const;

  it.each(pages)('%s under %s from %s reads %s', (kind, parentId, from, stage, after) => {
    for (const operation of [listObjects, findByMarker] as WireOperation<
      FindInput,
      { items: WireObject[]; nextCursor: string | null }
    >[]) {
      const input = { kind, parentId, cursor: from, marker: MARKER };
      const full = valueIn(operation, input, rowsOf(stage, 500));
      expect(full.items).toHaveLength(500);
      expect(new Set(full.items.map(({ id }) => id)).size).toBe(500);
      expect(full.nextCursor).toBe(cursor(stage, '1500'));

      const next = { ...input, cursor: full.nextCursor };
      const { where, limit, orderBy } = readQuery(bodyOf(operation, next).query);
      const [id = ''] = orderBy;
      expect(where.filter(({ field }) => field === id).at(-1)?.text).toBe(`${id} > 1500`);
      expect(limit).toBe('500');

      const short = valueIn(operation, next, rowsOf(stage, 499, 1501));
      expect(short.items).toHaveLength(499);
      expect(short.nextCursor).toBe(after);
      expect(valueIn(operation, next, [])).toEqual({ items: [], nextCursor: after });
    }
  });

  it('counts the rows of Google, also those that do not hold the marker', () => {
    const rows = rowsOf('campaign', 500);
    rows[499] = ROW.campaign('1500', { name: `Spring [${MARKER.toUpperCase()}]` });
    const { items, nextCursor } = valueIn(findByMarker, find('campaign'), rows);
    expect(items).toHaveLength(499);
    expect(nextCursor).toBe(cursor('campaign', '1500'));
  });

  it('is not read when the ids do not rise from the cursor on', () => {
    const wrong = unreadable(': results is out of order');
    const rows = (...ids: string[]) => ids.map((id) => ROW.campaign(id));
    expect(parse(listObjects, list('campaign'), rows('111', '111'))).toEqual(wrong);
    expect(parse(listObjects, list('campaign'), rows('112', '111'))).toEqual(wrong);
    const input = { ...list('campaign'), cursor: cursor('campaign', '111') };
    expect(parse(listObjects, input, rows('111'))).toEqual(wrong);
    // As numbers, not as texts.
    expect(parse(listObjects, list('campaign'), rows('99', '1000')).ok).toBe(true);
  });

  it('of keywords ends with the last page token of Google, not with the number of rows', () => {
    const first = listObjects.parse(
      CONTEXT,
      list('keyword'),
      answered({
        fieldMask: 'customer.id',
        results: rowsOf('keyword', 1),
        nextPageToken: 'ExamplePageToken0002',
      }),
    );
    const nextCursor = cursor('keyword', 'ExamplePageToken0002');
    expect(first).toMatchObject({ ok: true, value: { nextCursor } });
    const next = { ...list('keyword'), cursor: nextCursor };
    expect(bodyOf(listObjects, next)).toEqual({
      ...bodyOf(listObjects, list('keyword')),
      pageToken: 'ExamplePageToken0002',
    });
    const rows = rowsOf('keyword', 501);
    expect(valueIn(listObjects, next, rows).nextCursor).toBeNull();
    expect(parse(listObjects, next, rows, { nextPageToken: '' })).toMatchObject({
      value: { nextCursor: null },
    });
    expect(parse(listObjects, next, rows, { nextPageToken: 'ExamplePageToken0002' })).toEqual(
      unreadable(': nextPageToken is the one that was sent'),
    );
  });

  it('of the keywords of an asset group is empty: it has none', () => {
    expect(bodyOf(listObjects, list('keyword', 'g333')).query).toBe(HARMLESS);
    const other = [{ customer: { id: CONTEXT.accountId } }];
    expect(valueIn(listObjects, list('keyword', 'g333'), other)).toEqual({
      items: [],
      nextCursor: null,
    });
  });
});

// ---------- broken input ----------

describe('an input that breaks the contract', () => {
  const throws = <I>(operation: WireOperation<I, unknown>, input: unknown) => {
    expect(() => operation.build(CONTEXT, input as I)).toThrow(TypeError);
    const answer = operation.parse(CONTEXT, input as I, answered({}));
    expect(answer).toMatchObject({ ok: false, error: { class: 'unknown' } });
  };

  it.each([
    ['campaign', '111~777~S'],
    ['campaign', ''],
    ['ad_group', '111'],
    ['ad_group', '111~777~X'],
    ['ad', '111~777~S'],
    ['ad', '222 OR 1'],
    ['keyword', '222~555'],
    ['asset_group', null],
    ['toString', null],
  ])('%s under %s', (kind, parentId) => {
    throws(listObjects, { kind, parentId, cursor: null });
    throws(findByMarker, { kind, parentId, marker: MARKER, cursor: null });
    throws(getObject, { kind, parentId, id: '111~777~S' });
  });

  it.each([
    ['campaign', null, 'no cursor'],
    ['campaign', null, writeCursor('ad_group', '111')],
    ['campaign', null, writeCursor('campaign', '1 OR 1')],
    ['campaign', null, writeCursor('campaign', '')],
    ['ad_group', '111~777~S', writeCursor('asset_group', '0')],
    ['ad_group', '112~778~P', writeCursor('ad_group', '0')],
    ['ad', 'g333', writeCursor('ad', '0')],
    ['keyword', null, writeCursor('keyword', '')],
    ['keyword', 'g333', writeCursor('keyword', 'ExamplePageToken0002')],
  ])('%s under %s with the cursor %s', (kind, parentId, cursor) => {
    throws(listObjects, { kind, parentId, cursor });
    throws(findByMarker, { kind, parentId, marker: MARKER, cursor });
  });

  it.each([
    ['campaign', '111'],
    ['ad_group', '111~777~S'],
    ['ad', '444'],
    ['ad', 'g333'],
    ['keyword', '555'],
    ['keyword', 'g333~ad'],
  ])('%s with the id %s', (kind, id) => {
    throws(getObject, { kind, id, parentId: null });
  });

  it.each(['', 'abcdefgh234', 'abcdefgh23456', 'ABCDEFGH2345', 'abcdefgh2341', "abcdefgh234'", 7])(
    'the marker %j',
    (marker) => {
      for (const kind of ['campaign', 'ad_group', 'ad']) {
        throws(findByMarker, { kind, parentId: null, marker, cursor: null });
      }
    },
  );

  it('a keyword, which holds no marker', () => throws(findByMarker, find('keyword' as 'ad')));
});

// ---------- one object ----------

describe('getObject', () => {
  const get = (kind: GetInput['kind'], id: string): GetInput => ({ kind, id, parentId: null });

  it('finds a campaign by its number when budget and letter are old', () => {
    for (const id of ['111~1~S', '111~0~O', '111~777~P']) {
      expect(bodyOf(getObject, get('campaign', id))).toEqual(
        bodyOf(getObject, get('campaign', '111~777~S')),
      );
      const found = valueIn(getObject, get('campaign', id), [ROW.campaign('111')]);
      expect(found).toMatchObject({ id: '111~777~S', dailyMinor: 5000 });
    }
  });

  it('never takes another object for the asked one', () => {
    const other = unreadable(': results is of another object');
    const ad = ROW.ad('444');
    expect(parse(getObject, get('campaign', '111~777~S'), [ROW.campaign('112')])).toEqual(other);
    expect(parse(getObject, get('ad_group', '222'), [ROW.ad_group('223')])).toEqual(other);
    expect(parse(getObject, get('ad_group', 'g333'), [ROW.asset_group('334')])).toEqual(other);
    expect(parse(getObject, get('ad', '223~444'), [ad])).toEqual(other);
    expect(parse(getObject, get('ad', 'g333~ad'), [ROW.asset_group('334')])).toEqual(other);
    expect(parse(getObject, get('keyword', '223~555'), [ROW.keyword('555')])).toEqual(other);
  });

  it('gives no excluded word as a keyword', () => {
    const rows = [ROW.keyword('555', { negative: true })];
    expect(valueIn(getObject, get('keyword', '222~555'), rows)).toBeNull();
  });

  it('gives removed ones of every kind, by themselves or with a parent', () => {
    const REMOVED = { status: 'REMOVED' };
    const cases: [GetInput, Json][] = [
      [get('campaign', '111~777~S'), ROW.campaign('111', REMOVED)],
      [get('ad_group', '222'), ROW.ad_group('222', REMOVED)],
      [get('ad_group', '222'), { ...ROW.ad_group('222'), campaign: campaign(REMOVED) }],
      [get('ad_group', 'g333'), ROW.asset_group('333', REMOVED)],
      [get('ad', 'g333~ad'), ROW.asset_group('333', REMOVED)],
      [get('ad', '222~444'), { ...ROW.ad('444'), adGroup: { id: '222', ...REMOVED } }],
      [get('ad', '222~444'), { ...ROW.ad('444'), campaign: campaign(REMOVED) }],
      [get('keyword', '222~555'), ROW.keyword('555', REMOVED)],
      [get('keyword', '222~555'), { ...ROW.keyword('555'), campaign: campaign(REMOVED) }],
    ];
    for (const [input, row] of cases) {
      expect(valueIn(getObject, input, [row]), JSON.stringify(row)).toMatchObject({
        id: input.id,
        status: 'removed',
      });
    }
  });
});

// ---------- the marker ----------

describe('findByMarker', () => {
  it('finds the ad of an asset group by the suffix, whatever the name of the group holds', () => {
    const input = { ...find('ad'), cursor: writeCursor('asset_group', '0') };
    const conditions = readQuery(bodyOf(findByMarker, input).query).where.map((one) => one.field);
    expect(conditions).toEqual(['asset_group.final_url_suffix', 'asset_group.id']);
    const rows = [
      ROW.asset_group('333', { name: `Roofs [${OTHER}]` }),
      // The group's own marker is not one of its ad.
      ROW.asset_group('334', { finalUrlSuffix: `utm_content=${OTHER}` }),
      ROW.asset_group('335', { finalUrlSuffix: undefined }),
      // Without an address the suffix still counts.
      ROW.asset_group('336', { finalUrls: undefined }),
    ];
    const { items } = valueIn(findByMarker, input, rows);
    expect(items.map(({ id }) => id)).toEqual(['g333~ad', 'g336~ad']);
    const asGroups = valueIn(findByMarker, { ...input, kind: 'ad_group' }, rows);
    expect(asGroups.items.map(({ id }) => id)).toEqual(['g334', 'g335', 'g336']);
  });

  it('gives removed objects too, and never asks for a status', () => {
    const second = writeCursor('asset_group', '0');
    const cases = [
      [find('campaign'), 'campaign'],
      [find('ad_group'), 'ad_group'],
      [find('ad'), 'ad'],
      [{ ...find('ad_group'), cursor: second }, 'asset_group'],
      [{ ...find('ad'), cursor: second }, 'asset_group'],
    ] as const;
    for (const [input, stage] of cases) {
      const { where } = readQuery(bodyOf(findByMarker, input).query);
      expect(where.filter(({ field }) => field.endsWith('status'))).toEqual([]);
      const row: Json = ROW[stage]('444', { status: 'REMOVED' });
      if (stage === 'ad') row.adGroupAd = { ...(row.adGroupAd as Json), status: 'REMOVED' };
      const { items } = valueIn(findByMarker, input, [row]);
      expect(items.map(({ status }) => status)).toEqual(['removed']);
    }
  });

  it('wants the marker in its brackets in a name', () => {
    const rows = [ROW.campaign('111', { name: `Spring ${MARKER}` }), ROW.campaign('112')];
    const { items } = valueIn(findByMarker, find('campaign'), rows);
    expect(items.map(({ id }) => id)).toEqual(['112~777~S']);
  });
});

// ---------- careful readings ----------

describe('what the spending guard counts', () => {
  const read = (more: Json, budget: unknown = DAILY) =>
    parse(listObjects, list('campaign'), [
      { ...ROW.campaign('111', { name: 'Spring', ...more }), campaignBudget: budget },
    ]);
  const one = (more: Json, budget: unknown = DAILY): WireObject => {
    const answer = read(more, budget);
    if (!answer.ok) throw new Error(answer.error.message);
    return answer.value.items[0] as WireObject;
  };

  it('asks for every kind of campaign, paused ones too', () => {
    const { where } = readQuery(bodyOf(listObjects, list('campaign')).query);
    expect(where.map(({ text }) => text)).toEqual([
      "campaign.status != 'REMOVED'",
      'campaign.id > 0',
    ]);
  });

  it.each([undefined, null, 'UNKNOWN', 'UNSPECIFIED', 'SOMETHING_NEW', 'paused'])(
    'the status %j is active',
    (status) => {
      expect(one({ status }).status).toBe('active');
      for (const stage of ['ad_group', 'keyword'] as const) {
        const { items } = valueIn(listObjects, list(stage), [ROW[stage]('555', { status })]);
        expect(items[0]?.status).toBe('active');
      }
    },
  );

  it('a paused parent does not make an object paused, a removed one makes it removed', () => {
    const statusUnder = (status: string) =>
      valueIn(listObjects, list('ad_group'), [
        { ...ROW.ad_group('222'), campaign: campaign({ status }) },
      ]).items[0]?.status;
    expect(statusUnder('PAUSED')).toBe('active');
    expect(statusUnder('REMOVED')).toBe('removed');
  });

  it.each([undefined, null, '', '0', 0, '-5', 'much', '1.5', 1.5, true, {}, '9'.repeat(30)])(
    'the amount %j is null, never 0',
    (amount) => {
      expect(one({}, { ...DAILY, amountMicros: amount }).dailyMinor).toBeNull();
      const whole = { period: 'CUSTOM_PERIOD', totalAmountMicros: amount };
      expect(one({}, whole)).toMatchObject({ dailyMinor: null, lifetimeMinor: null });
    },
  );

  it('an amount without a known period is no daily one', () => {
    for (const period of [undefined, 'CUSTOM_PERIOD', 'UNKNOWN', 'WEEKLY']) {
      expect(one({}, { ...DAILY, period }).dailyMinor).toBeNull();
    }
  });

  it('a campaign without budget or kind is still in the list', () => {
    const bare = { campaignBudget: undefined, advertisingChannelType: undefined };
    for (const budget of [null, {}, { explicitlyShared: true }]) {
      expect(one(bare, budget)).toEqual({
        kind: 'campaign',
        id: '111~0~O',
        parentId: null,
        name: 'Spring',
        status: 'active',
        review: 'unknown',
        reviewReasons: [],
        dailyMinor: null,
        lifetimeMinor: null,
        sharedBudgetId: null,
        endDay: null,
        finalUrl: null,
      });
    }
  });

  it.each([
    ['campaignBudget is not an id', { campaignBudget: 'customers/1234567890/campaignBudgets/x' }],
    ['campaignBudget is not a text', { campaignBudget: 777 }],
    ['id is missing', { id: undefined }],
    ['name is missing', { name: undefined }],
    ['status is not a text', { status: 3 }],
    ['endDateTime does not start with a day', { endDateTime: 'soon' }],
    ['endDateTime does not start with a day', { endDateTime: '2027-02-30 23:59:59' }],
  ])('one row that cannot be read makes the page an error: %s', (why, more) => {
    expect(read(more)).toEqual(unreadable(`: ${why}`));
  });

  it.each([
    ['adGroup is missing', {}],
    ['adGroup is missing', null],
    ['adGroupAd is missing', { campaign: campaign(), adGroup: { id: '222' } }],
    ['campaign is missing', { ...ROW.ad('444'), campaign: undefined }],
    ['campaign is not an object', { ...ROW.ad('444'), campaign: [] }],
    ['topic is missing', withPolicy({ policyTopicEntries: [{}] })],
    ['finalUrls holds more than texts', ROW.ad('444', { finalUrls: [7] })],
  ])('the same for ads: %s', (why, row) => {
    expect(parse(listObjects, list('ad'), [ROW.ad('443'), row])).toEqual(unreadable(`: ${why}`));
  });

  it('results that is no list is an error', () => {
    const answer = listObjects.parse(
      CONTEXT,
      list('campaign'),
      answered({ fieldMask: 'customer.id', results: {} }),
    );
    expect(answer).toEqual(unreadable(': results is not a list'));
  });

  it('only a review we know is given', () => {
    const adWith = (policySummary: Json) =>
      valueIn(listObjects, list('ad'), [withPolicy(policySummary)]).items[0]?.review;
    expect(adWith({ approvalStatus: 'SOMETHING_NEW', reviewStatus: 'REVIEWED' })).toBe('unknown');
    expect(adWith({ approvalStatus: 'DISAPPROVED', reviewStatus: 'REVIEW_IN_PROGRESS' })).toBe(
      'rejected',
    );
    const groupWith = (primaryStatus: string, primaryStatusReasons: string[] = []) => {
      const row = ROW.asset_group('333', { primaryStatus, primaryStatusReasons });
      return valueIn(listObjects, list('ad', 'g333'), [row]).items[0]?.review;
    };
    expect(groupWith('ELIGIBLE')).toBe('approved');
    expect(groupWith('SOMETHING_NEW')).toBe('unknown');
    expect(groupWith('NOT_ELIGIBLE', ['CAMPAIGN_ENDED'])).toBe('unknown');
    expect(groupWith('LIMITED', ['ASSET_GROUP_LIMITED', 'ASSET_GROUP_DISAPPROVED'])).toBe(
      'rejected',
    );
  });
});

function withPolicy(policySummary: Json): Json {
  const row = ROW.ad('444');
  return { ...row, adGroupAd: { ...row.adGroupAd, policySummary } };
}
