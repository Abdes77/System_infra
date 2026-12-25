// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { findByMarker, getObject, listObjects } from '../src/objects.ts';
import type { WireContext, WireObjectKind } from '../src/wire.ts';
import { errorOf, expectSturdy, goodOf, queryOf, respond, unreadable } from './answer.ts';
import { defaultContext as ctx } from './conformance/context.ts';

type Kind = Exclude<WireObjectKind, 'keyword'>;
const KINDS: Kind[] = ['campaign', 'ad_group', 'ad'];
const MARKER = 'k3x9m2p7q4wd';
const next = { cursors: { before: 'QQ', after: 'Qg' }, next: 'https://graph.facebook.com/x' };

const object = (more: object = {}) => ({
  id: '9001',
  name: 'Spring',
  campaign_id: '4001',
  adset_id: '5001',
  status: 'ACTIVE',
  effective_status: 'ACTIVE',
  ...more,
});
const parse = (kind: WireObjectKind, more: object, context: WireContext = ctx) =>
  getObject.parse(context, { kind, id: '9001', parentId: null }, respond(object(more)));
function read(kind: Kind, more: object, context?: WireContext) {
  const value = goodOf(parse(kind, more, context));
  if (value === null) throw new Error('read as absent');
  return value;
}

describe('status', () => {
  it.each([
    ['ACTIVE', 'active'],
    ['PAUSED', 'paused'],
    ['ARCHIVED', 'removed'],
    ['DELETED', 'removed'],
    ['SOMETHING_NEW', 'active'],
    ['paused', 'active'],
  ])('objects-status: %s is %s', (status, want) => {
    for (const kind of KINDS) expect(read(kind, { status }).status).toBe(want);
  });

  it('objects-status: a state taken over from the parent changes nothing; none is an error', () => {
    for (const effective_status of ['CAMPAIGN_PAUSED', 'ARCHIVED', 'DELETED']) {
      expect(read('ad', { effective_status }).status).toBe('active');
    }
    expect(errorOf(parse('campaign', { status: undefined }))).toMatchObject(unreadable);
  });
});

describe('review', () => {
  it.each([
    ['DISAPPROVED', 'rejected'],
    ['PENDING_REVIEW', 'pending'],
    ['IN_PROCESS', 'pending'],
    ['WITH_ISSUES', 'limited'],
    ['ACTIVE', 'approved'],
    ['PAUSED', 'approved'],
    ['PREAPPROVED', 'approved'],
    ['CAMPAIGN_PAUSED', 'unknown'],
    ['ADSET_PAUSED', 'unknown'],
    ['PENDING_BILLING_INFO', 'unknown'],
    ['ARCHIVED', 'unknown'],
    ['DELETED', 'unknown'],
    ['SOMETHING_NEW', 'unknown'],
    [undefined, 'unknown'],
  ])('objects-review: %s is %s', (effective_status, want) => {
    for (const kind of KINDS) expect(read(kind, { effective_status }).review).toBe(want);
  });

  it('objects-review: the reasons, with the level of an issue first', () => {
    const more = {
      ad_review_feedback: {
        global: { 'Reason A': 'Text A', 'Reason B': 'Text\nB' },
        placement_specific: { instagram: { 'Reason C': 'Text C' } },
      },
      issues_info: [
        { level: 'CAMPAIGN', error_summary: 'Summary', error_message: 'Message', error_code: 1 },
        { level: 'AD', error_message: 'Only this' },
        {},
        null,
      ],
    };
    expect(read('ad', more).reviewReasons).toEqual([
      'Reason A: Text A',
      'Reason B: Text B',
      'instagram: Reason C: Text C',
      'CAMPAIGN: Summary: Message',
      'AD: Only this',
    ]);
    expect(read('ad', { ad_review_feedback: [], issues_info: 'x' }).reviewReasons).toEqual([]);
  });
});

describe('budget and end', () => {
  it.each([
    ['2000', 2000],
    [2000, 2000],
    ['0', null],
    [undefined, null],
    [null, null],
    ['12.50', null],
    ['much', null],
    ['9'.repeat(20), null],
  ])('objects-budget: %j is %j, daily and lifetime', (amount, want) => {
    for (const kind of ['campaign', 'ad_group'] as const) {
      const daily = read(kind, { daily_budget: amount });
      expect([daily.dailyMinor, daily.lifetimeMinor]).toEqual([want, null]);
      const lifetime = read(kind, { lifetime_budget: amount });
      expect([lifetime.dailyMinor, lifetime.lifetimeMinor]).toEqual([null, want]);
      expect([daily.sharedBudgetId, lifetime.sharedBudgetId]).toEqual([null, null]);
    }
  });

  it.each([
    // The zone's midnight is 05:00 UTC in winter and 04:00 in summer.
    ['2027-02-01T04:59:59+0000', '2027-01-31'],
    ['2027-02-01T05:00:00+0000', '2027-02-01'],
    ['2027-07-01T03:59:59+0000', '2027-06-30'],
    ['2027-01-31T23:59:59-0500', '2027-01-31'],
    [undefined, null],
    [null, null],
    [0, null],
    ['0', null],
    ['1969-12-31T19:00:00-0500', null],
  ])('objects-end: %j is %j in New York', (end, want) => {
    expect(read('campaign', { stop_time: end }).endDay).toBe(want);
    expect(read('ad_group', { end_time: end }).endDay).toBe(want);
    // Each kind has its own member.
    expect(read('campaign', { end_time: end }).endDay).toBeNull();
    expect(read('ad_group', { stop_time: end }).endDay).toBeNull();
  });

  it('objects-end: in the zone of the account; one that cannot be read is an error', () => {
    const tokyo = { ...ctx, timeZone: 'Asia/Tokyo' };
    expect(read('ad_group', { end_time: '2027-01-31T15:00:00+0000' }, tokyo).endDay).toBe(
      '2027-02-01',
    );
    for (const end_time of ['soon', '2027-02-30T00:00:00+0000', 1_800_000_000, {}]) {
      expect(errorOf(parse('ad_group', { end_time }))).toMatchObject(unreadable);
    }
  });
});

describe('requests', () => {
  it('objects-keyword: keyword throws TypeError, and parse gives an error', () => {
    const kind = 'keyword';
    const list = { kind, parentId: null, cursor: null } as const;
    expect(() => listObjects.build(ctx, list)).toThrow(TypeError);
    expect(() => getObject.build(ctx, { kind, id: '1', parentId: null })).toThrow(TypeError);
    expect(() => findByMarker.build(ctx, { ...list, marker: MARKER } as never)).toThrow(TypeError);
    expect(errorOf(parse(kind, {}))).toMatchObject(unreadable);
  });

  it('objects: no filter holds DELETED, creative.link_url is not asked for, and ids are digits', () => {
    for (const kind of KINDS) {
      const input = { kind, parentId: null, cursor: null };
      const list = queryOf(listObjects.build(ctx, input).url);
      const find = queryOf(findByMarker.build(ctx, { ...input, marker: MARKER }).url);
      expect(list).not.toHaveProperty('effective_status');
      expect(JSON.parse(find.effective_status ?? '')).toContain('ARCHIVED');
      expect(find.effective_status).not.toContain('DELETED');
      expect(`${list.fields}${find.fields}`).not.toContain('link_url');
      expect(() => listObjects.build(ctx, { ...input, parentId: '1/2' })).toThrow(TypeError);
      expect(() => getObject.build(ctx, { kind, id: 'x', parentId: null })).toThrow(TypeError);
    }
    const underParent = { kind: 'campaign', parentId: '4001', cursor: null } as const;
    expect(() => listObjects.build(ctx, underParent)).toThrow(TypeError);
  });
});

describe('absent', () => {
  const fail = (code: number, error_subcode?: number, status = 400) =>
    getObject.parse(
      ctx,
      { kind: 'campaign', id: '4999', parentId: null },
      respond({ error: { message: 'm', code, error_subcode } }, status),
    );

  it('objects-absent: 803 gives null', () => {
    for (const status of [200, 400, 404]) {
      expect(fail(803, undefined, status)).toEqual({ ok: true, value: null });
    }
    expect(fail(803, 7)).toEqual({ ok: true, value: null });
  });

  it('objects-absent: 100/33 and everything else is an error', () => {
    expect(errorOf(fail(100, 33))).toMatchObject({ class: 'notFound', code: '100/33' });
    for (const code of [100, 190, 200, 8030, 2]) errorOf(fail(code));
    const input = { kind: 'campaign', id: '4999', parentId: null } as const;
    errorOf(getObject.parse(ctx, input, respond('', 404)));
    errorOf(getObject.parse(ctx, input, respond({})));
  });

  it('objects-absent: in a list 803 is an error', () => {
    const input = { kind: 'ad', parentId: '5001', cursor: null } as const;
    errorOf(listObjects.parse(ctx, input, respond({ error: { code: 803 } }, 400)));
  });
});

describe('marker', () => {
  const find = (kind: Kind, data: unknown[], marker = MARKER) =>
    findByMarker.parse(
      ctx,
      { kind, parentId: null, marker, cursor: null },
      respond({ data, paging: next }),
    );
  const creative = (link: string) => ({ object_story_spec: { link_data: { link } } });
  const button = (link: string) => ({
    object_story_spec: { video_data: { call_to_action: { value: { link } } } },
  });

  it('marker-exact: only what holds it in name or link, archived ones too', () => {
    const data = [
      object({ id: '1', name: `Spring [${MARKER}]` }),
      object({ id: '2', name: 'Spring [k3x9m2p7q4w]' }),
      object({ id: '3', name: `Spring [${MARKER.toUpperCase()}]` }),
      object({ id: '4', name: `Old [${MARKER}]`, status: 'ARCHIVED' }),
      object({ id: '5', creative: creative(`https://example.com/l/${MARKER}`) }),
      object({ id: '6', creative: button(`https://example.com/?utm_content=${MARKER}`) }),
      object({ id: '7', creative: { link_url: `https://example.com/${MARKER}` } }),
      object({ id: '8', issues_info: [{ error_message: MARKER }] }),
    ];
    const found = goodOf(find('ad', data)).items;
    expect(found.map(({ id }) => id)).toEqual(['1', '4', '5', '6']);
    expect(found[1]?.status).toBe('removed');
  });

  it('marker-exact: a marker that would stand in everything is refused', () => {
    for (const marker of ['', ' ', 'a b']) {
      const input = { kind: 'ad', parentId: null, marker, cursor: null } as const;
      expect(() => findByMarker.build(ctx, input)).toThrow(TypeError);
      expect(errorOf(find('ad', [object()], marker))).toMatchObject(unreadable);
    }
  });

  it('marker-exact: an object whose name cannot be read is an error, never "not there"', () => {
    expect(errorOf(find('campaign', [object({ name: undefined })]))).toMatchObject(unreadable);
  });

  it('marker-empty-page: a page without a hit still returns its cursor', () => {
    expect(goodOf(find('campaign', [object()]))).toEqual({ items: [], nextCursor: 'Qg' });
    expect(goodOf(find('campaign', []))).toEqual({ items: [], nextCursor: 'Qg' });
  });
});

describe('currencies', () => {
  const odd = [
    { ...ctx, currency: 'QQQ' },
    { ...ctx, currency: 'BGN' },
    { ...ctx, currencyDigits: 0 },
  ];
  const page = { parentId: null, cursor: null };
  const lists = (context: WireContext, kind: WireObjectKind, data: unknown[]) => [
    listObjects.parse(context, { kind, ...page }, respond({ data })),
    findByMarker.parse(context, { kind, marker: MARKER, ...page }, respond({ data })),
  ];

  it('objects-currency: a list of campaigns or ad sets is refused, an empty one too', () => {
    for (const context of odd) {
      for (const kind of ['campaign', 'ad_group'] as const) {
        const answers = [[], [object()]].flatMap((data) => lists(context, kind, data));
        for (const answer of [...answers, parse(kind, {}, context)]) {
          expect(errorOf(answer)).toMatchObject({ class: 'invalid', code: 'bad_currency' });
        }
      }
    }
  });

  it('objects-currency: an ad holds no amount: it is read, and a broken one is not the currency', () => {
    for (const context of odd) {
      expect(() => listObjects.build(context, { kind: 'ad', ...page })).not.toThrow();
      expect(read('ad', {}, context).dailyMinor).toBeNull();
      const broken = object({ status: undefined });
      for (const answer of [
        ...lists(context, 'ad', [broken]),
        parse('ad', { status: undefined }, context),
      ]) {
        expect(errorOf(answer)).toMatchObject(unreadable);
      }
    }
  });
});

it('sturdy: 5,000 broken answers never make parse throw', () => {
  const full = object({
    daily_budget: '100',
    stop_time: '2027-01-31T23:59:59-0500',
    end_time: '2027-01-31T23:59:59-0500',
    issues_info: [{ level: 'AD', error_message: 'm' }],
    ad_review_feedback: { global: { a: 'b' } },
    creative: { object_story_spec: { link_data: { link: `https://example.com/${MARKER}` } } },
  });
  const list = [{ data: [full, object()], paging: next }];
  const input = { kind: 'ad', parentId: null, cursor: null } as const;
  expectSturdy(listObjects, input, list);
  expectSturdy(listObjects, { ...input, kind: 'ad_group' }, list);
  expectSturdy(findByMarker, { ...input, marker: MARKER }, list);
  expectSturdy(getObject, { kind: 'campaign', id: '9001', parentId: null }, [full]);
});
