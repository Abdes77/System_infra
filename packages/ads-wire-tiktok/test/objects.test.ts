// @vitest-environment node
// What runs at TikTok (Q41.912) beyond the fixtures: every status, every budget, the end day, the
// refusals, and whole lists walked to the end.
import { describe, expect, it } from 'vitest';
import { getObject, listObjects } from '../src/objects.ts';
import words from '../src/vendor/words.json' with { type: 'json' };
import type { WireContext, WireObject, WireObjectKind, WireResponse } from '../src/wire.ts';
import { expectRefusal } from './refusal.ts';
import { bytesOf, loadFixtures } from './support.ts';

const ctx: WireContext = {
  accountId: '7000000000000000001',
  managerId: null,
  currency: 'USD',
  currencyDigits: 2,
  timeZone: 'America/New_York',
  identityId: null,
  now: '2026-12-22T00:00:00Z',
};
const PARENT = '7300000000000000001';

type Kind = Exclude<WireObjectKind, 'keyword'>;
type Stage = 'smart' | 'manual';
type Row = Record<string, unknown>;

const text = (body: string): WireResponse => ({ status: 200, headers: {}, body: bytesOf(body) });
const answer = (list: unknown[], pages = 1): WireResponse =>
  text(JSON.stringify({ code: 0, data: { list, page_info: { total_page: pages } } }));

/** A row of `kind` that says nothing special; `more` replaces or, with undefined, removes. */
function row(kind: Kind, stage: Stage, id: unknown, more: Row = {}): Row {
  const common = { operation_status: 'ENABLE' };
  const type = stage === 'manual' ? { campaign_automation_type: 'MANUAL' } : {};
  const budget = {
    budget: 50,
    budget_mode: 'BUDGET_MODE_DAY',
    ...(stage === 'smart' ? { budget_auto_adjust_strategy: 'UNSET' } : {}),
  };
  if (kind === 'campaign') {
    return { ...common, ...type, ...budget, campaign_id: id, campaign_name: 'A', ...more };
  }
  if (kind === 'ad_group') {
    const own = { adgroup_id: id, adgroup_name: 'A', campaign_id: PARENT };
    return { ...common, ...type, ...budget, ...own, ...more };
  }
  const own = { ad_name: 'A', adgroup_id: PARENT, campaign_id: '1' };
  const key = stage === 'smart' ? 'smart_plus_ad_id' : 'ad_id';
  return { ...common, ...type, ...own, [key]: id, ...more };
}

function read(kind: Kind, stage: Stage, rows: unknown[], context = ctx): WireObject[] {
  const input = { kind, parentId: null, cursor: `${stage}:1` };
  const page = listObjects.parse(context, input, answer(rows));
  if (!page.ok) throw new Error(page.error.message);
  return page.value.items;
}
function readOne(kind: Kind, stage: Stage, more: Row, context = ctx): WireObject {
  const [object] = read(kind, stage, [row(kind, stage, '7', more)], context);
  if (object === undefined) throw new Error('the row was dropped');
  return object;
}

const KINDS: Kind[] = ['campaign', 'ad_group', 'ad'];
const STAGES: Stage[] = ['smart', 'manual'];
const PLACES = KINDS.flatMap((kind) => STAGES.map((stage) => [kind, stage] as const));

// ---------- statuses ----------

// Copied from TikTok's pages. The first three lists are the enumeration (doc 1737174886619138),
// "Campaign Status", "Ad group status" and "Ad status - secondary status", with its two misprints:
// a space inside two names (`~` here), and AD_STAUS. The last is what doc 1843317378982914 adds.
const ENUMERATION = `
  CAMPAIGN_STATUS_DELETE CAMPAIGN_STATUS_ADVERT~ISER_AUDIT_DENY CAMPAIGN_STATUS_ADVERT~ISER_AUDIT
  ADVERTISER_CONTRACT_PENDING ADVERTISER_ACCOUNT_PUNISH CAMPAIGN_STATUS_BUDGET_EXCEED
  CAMPAIGN_STATUS_DISABLE CAMPAIGN_STATUS_AWAITING_RELEASE
  CAMPAIGN_STATUS_IDENTITY_USED_BY_GMV_MAX_AD CAMPAIGN_STATUS_ENABLE CAMPAIGN_STATUS_ALL
  CAMPAIGN_STATUS_NOT_DELETE CAMPAIGN_STATUS_TTS_TT_ASSET_UNAVAILABLE
  CAMPAIGN_STATUS_TTS_TT_IDENTITY_UNAVAILABLE CAMPAIGN_STATUS_TIKTOK_SHOP_UNAVAILABLE
  CAMPAIGN_STATUS_REVIEW_DISAPPROVED CAMPAIGN_STATUS_AD_UNAVAILABLE
  CAMPAIGN_STATUS_PRODUCT_UNAVAILABLE CAMPAIGN_STATUS_LIVE_GMV_MAX_AUTHORIZATION_CANCEL
  CAMPAIGN_STATUS_PRODUCT_GMV_MAX_AUTHORIZATION_CANCEL
  CAMPAIGN_STATUS_IDENTITY_USED_BY_LIVE_GMV_MAX CAMPAIGN_STATUS_PRODUCT_USED_BY_PRODUCT_GMV_MAX

  ADGROUP_STATUS_ALL ADGROUP_STATUS_NOT_DELETE ADGROUP_STATUS_DELETE
  ADGROUP_STATUS_CAMPAIGN_DELETE ADGROUP_STATUS_ADVERTISER_AUDIT_DENY
  ADGROUP_STATUS_ADVERTISER_AUDIT ADVERTISER_CONTRACT_PENDING ADVERTISER_ACCOUNT_PUNISH
  ADGROUP_STATUS_CAMPAIGN_EXCEED ADGROUP_STATUS_BUDGET_EXCEED ADGROUP_STATUS_BALANCE_EXCEED
  ADGROUP_STATUS_ADGROUP_PRE_ONLINE ADGROUP_STATUS_AUDIT_DENY ADGROUP_STATUS_REAUDIT
  ADGROUP_STATUS_AUDIT ADGROUP_STATUS_CREATE ADGROUP_STATUS_FROZEN ADGROUP_STATUS_NOT_START
  ADGROUP_STATUS_LIVE_NOT_START ADGROUP_STATUS_CAMPAIGN_DISABLE ADGROUP_STATUS_DISABLE
  ADGROUP_STATUS_SHADOW_ADGROUP_REAUDIT ADGROUP_STATUS_PIXEL_UNBIND
  ADGROUP_STATUS_PARTIAL_AUDIT_NO_DELIVERY ADGROUP_STATUS_PARTIAL_AUDIT_DELIVERY_OK
  ADGROUP_STATUS_INDUSTRY_QUALIFICATION_MISSING ADGROUP_STATUS_INDUSTRY_QUALIFICATION_EXPIRED
  ADGROUP_STATUS_INDUSTRY_QUALIFICATION_DENY ADGROUP_STATUS_ASSET_AUTHORIZATION_LOST
  ADGROUP_STATUS_TRANSCODING_FAIL ADGROUP_STATUS_ADGROUP_QUOTA_LIMIT
  ADGROUP_STATUS_IDENTITY_USED_BY_GMV_MAX_AD ADGROUP_STATUS_SEARCH_KEYWORDS_IN_REVIEW
  ADGROUP_STATUS_SEARCH_KEYWORDS_NOT_AVAILABLE ADGROUP_STATUS_SEARCH_KEYWORDS_PARTIAL_APPROVED
  ADGROUP_STATUS_DELIVERY_OK ADGROUP_STATUS_REVIEW_PARTIALLY_APPROVED ADGROUP_STATUS_TIME_DONE
  ADGROUP_STATUS_RF_DEDUCTION_FAILED ADGROUP_STATUS_RF_NO_VALID_CREATIVE
  ADGROUP_STATUS_RF_CLOSED_OTHERS ADGROUP_STATUS_RF_SHORT_BALANCE ADGROUP_STATUS_RF_BOOKING
  ADGROUP_STATUS_RF_NO_DELIVERY_CREATIVE ADGROUP_STATUS_RF_SCHEDULE ADGROUP_STATUS_RF_TERMINATE
  ADGROUP_STATUS_RF_AD_AUDIT_DENY ADVERTISER_ACCOUNT_INVALID ADGROUP_STATUS_RF_ADGROUP_INVALID
  ADGROUP_STATUS_RF_WITHDRAW_ORDER ADGROUP_STATUS_RF_TIME_DONE
  ADGROUP_STATUS_PROMOTE_AD_NOT_APPROVED ADGROUP_STATUS_PROMOTE_WITHDRAW_ORDER

  AD_STATUS_ALL AD_STATUS_NOT_DELETE AD_STATUS_CAMPAIGN_DELETE AD_STATUS_ADGROUP_DELETE
  AD_STATUS_DELETE AD_STATUS_ADVERTISER_AUDIT_DENY AD_STATUS_ADVERTISER_AUDIT
  ADVERTISER_CONTRACT_PENDING ADVERTISER_ACCOUNT_PUNISH AD_STATUS_BALANCE_EXCEED
  AD_STATUS_CAMPAIGN_EXCEED AD_STATUS_BUDGET_EXCEED AD_STATUS_AD_PRE_ONLINE AD_STATUS_AUDIT
  AD_STATUS_REAUDIT AD_STATUS_AUDIT_DENY AD_STATUS_ADGROUP_AUDIT_DENY
  AD_STATUS_ADGROUP_PARTIAL_AUDIT_NO_DELIVERY AD_STATUS_REVIEW_PARTIALLY_APPROVED
  AD_STATUS_PARTIAL_AUDIT_DELIVERY_OK AD_STATUS_PARTIAL_AUDIT_NO_DELIVERY
  AD_STATUS_ADGROUP_INDUSTRY_QUALIFICATION_MISSING
  AD_STATUS_ADGROUP_INDUSTRY_QUALIFICATION_EXPIRED AD_STATUS_ADGROUP_INDUSTRY_QUALIFICATION_DENY
  AD_STATUS_MUSIC_AUTHORIZATION_MISSING AD_STAUS_PIXEL_UNBIND AD_STATUS_LIVE_OFFLINE
  AD_STATUS_NOT_START AD_STATUS_DONE AD_STATUS_CAMPAIGN_DISABLE AD_STATUS_ADGROUP_DISABLE
  ADGROUP_STATUS_FROZEN AD_STATUS_DISABLE AD_STATUS_DELIVERY_OK AD_STATUS_PROCESS_AUDIO
  AD_STATUS_TRANSCODING_FAIL AD_STATUS_ADGROUP_ASSET_AUTHORIZATION_LOST
  AD_STATUS_ASSET_AUTHORIZATION_LOST AD_STATUS_AD_QUOTA_LIMIT AD_STATUS_PRODUCT_UNAVAILABLE
  AD_STATUS_ANCHOR_UNAVAILABLE AD_STATUS_NO_AUTHORIZATION_OF_SHOWCASE AD_STATUS_RF_ADGROUP_CLOSED
  AD_STATUS_PROMOTE_AD_OFFLINE_AUDIT AD_STATUS_PROMOTE_ADGROUP_CLOSED

  AD_STATUS_DELIVERY_AND_REAUDIT AD_STATUS_DELIVERY_AND_TRANSCODING_FAIL
  AD_STATUS_REVIEW_PARTIALLY_APPROVED AD_STATUS_COLLECTION_TOGGLED_OFF
  AD_STATUS_PRIVACY_POLICY_REJECTED AD_STATUS_PRIVACY_POLICY_AUDIT
`
  .trim()
  .split(/\s+/)
  .map((status) => status.replace('~', ''));

describe('the review table', () => {
  const table = words.reviewOfStatus as Record<string, string>;

  it('holds every secondary status of the enumeration, and the six of Smart+ ads', () => {
    expect(ENUMERATION).toHaveLength(126);
    expect(ENUMERATION.filter((status) => !Object.hasOwn(table, status))).toEqual([]);
  });

  it('holds nothing else but the right spelling of the misprinted one', () => {
    const others = Object.keys(table).filter((status) => !ENUMERATION.includes(status));
    expect(others).toEqual(['AD_STATUS_PIXEL_UNBIND']);
  });

  it('has only reviews of the contract', () => {
    const reviews = ['approved', 'limited', 'pending', 'rejected', 'unknown'];
    expect([...new Set(Object.values(table))].sort()).toEqual(reviews);
  });

  it('gives each status its review, and the status as the reason when something is wrong', () => {
    for (const [secondary_status, review] of Object.entries(table)) {
      const object = readOne('ad', 'smart', { secondary_status });
      const reasons = ['limited', 'rejected'].includes(review) ? [secondary_status] : [];
      expect([object.review, object.reviewReasons]).toEqual([review, reasons]);
    }
  });

  it('calls no refusal approved and nothing approved that is not in delivery', () => {
    for (const [status, review] of Object.entries(table)) {
      if (/_(?:DENY|REJECTED|DISAPPROVED|NOT_APPROVED)$/.test(status))
        expect(review).toBe('rejected');
      if (review === 'approved') expect(status).toMatch(/_(?:DELIVERY_OK|STATUS_ENABLE)$/);
      if (/_(?:DISABLE|DELETE)$/.test(status)) expect(review).toBe('unknown');
    }
  });

  it.each(['AD_STATUS_BRAND_NEW', 'constructor', '', null, undefined, 7])(
    'answers unknown for the status %j, and the object runs',
    (secondary_status) => {
      const object = readOne('ad', 'smart', { secondary_status });
      expect(object).toMatchObject({ status: 'active', review: 'unknown', reviewReasons: [] });
    },
  );
});

describe('the status', () => {
  it.each(PLACES)('of a %s, stage %s', (kind, stage) => {
    const status = (operation_status: unknown) => readOne(kind, stage, { operation_status }).status;
    expect(status('ENABLE')).toBe('active');
    expect(status('DISABLE')).toBe('paused');
    expect(status('FROZEN')).toBe('removed');
    for (const other of ['BRAND_NEW', 'disable', '', null, undefined, 0]) {
      expect(status(other)).toBe('active');
    }
  });

  it.each([
    ['campaign', 'CAMPAIGN_STATUS_DELETE'],
    ['ad_group', 'ADGROUP_STATUS_DELETE'],
    ['ad_group', 'ADGROUP_STATUS_CAMPAIGN_DELETE'],
    ['ad', 'AD_STATUS_DELETE'],
    ['ad', 'AD_STATUS_ADGROUP_DELETE'],
    ['ad', 'AD_STATUS_CAMPAIGN_DELETE'],
  ] as const)(
    'a %s with %s is removed, whatever its operation status',
    (kind, secondary_status) => {
      for (const stage of STAGES) {
        for (const operation_status of ['ENABLE', 'DISABLE']) {
          const object = readOne(kind, stage, { operation_status, secondary_status });
          expect(object.status).toBe('removed');
        }
      }
    },
  );

  it('is not removed for the filter value "not deleted" or a status that only ends alike', () => {
    for (const secondary_status of ['CAMPAIGN_STATUS_NOT_DELETE', 'CAMPAIGN_STATUS_ASSET_DELETE']) {
      expect(readOne('campaign', 'smart', { secondary_status }).status).toBe('active');
    }
  });
});

// ---------- budgets and the end ----------

const budget = (stage: Stage, more: Row, kind: Kind = 'campaign', context = ctx) => {
  const { dailyMinor, lifetimeMinor } = readOne(kind, stage, more, context);
  return [dailyMinor, lifetimeMinor];
};
const NONE = [null, null];

describe('the budget', () => {
  it.each(PLACES.filter(([kind]) => kind !== 'ad'))(
    'of a %s, stage %s, by its mode',
    (kind, stage) => {
      const of = (budget_mode: unknown) => budget(stage, { budget_mode }, kind);
      expect(of('BUDGET_MODE_DAY')).toEqual([5000, null]);
      expect(of('BUDGET_MODE_DYNAMIC_DAILY_BUDGET')).toEqual([5000, null]);
      expect(of('BUDGET_MODE_TOTAL')).toEqual([null, 5000]);
      for (const other of ['BUDGET_MODE_INFINITE', 'BUDGET_MODE_WEEK', '', null, undefined, 1]) {
        expect(of(other)).toEqual(NONE);
      }
    },
  );

  it('is unknown when it raises itself, on both paths', () => {
    for (const stage of STAGES) {
      for (const budget_auto_adjust_strategy of [
        'AUTO_BUDGET_INCREASE',
        'SCALE_BUDGET',
        'NEW',
        '',
        1,
      ]) {
        expect(budget(stage, { budget_auto_adjust_strategy, current_budget: 60 })).toEqual(NONE);
        const total = { budget_auto_adjust_strategy, budget_mode: 'BUDGET_MODE_TOTAL' };
        expect(budget(stage, total)).toEqual(NONE);
      }
    }
  });

  it('without a word on raising itself is unknown on the Smart+ path only, and only if daily', () => {
    for (const budget_auto_adjust_strategy of [undefined, null]) {
      expect(budget('smart', { budget_auto_adjust_strategy })).toEqual(NONE);
      expect(budget('manual', { budget_auto_adjust_strategy })).toEqual([5000, null]);
      const total = { budget_auto_adjust_strategy, budget_mode: 'BUDGET_MODE_TOTAL' };
      expect(budget('smart', total)).toEqual([null, 5000]);
    }
  });

  it('is unknown when another one is set for tomorrow', () => {
    const of = (scheduled_budget: unknown) => budget('manual', { scheduled_budget }, 'ad_group');
    for (const none of [0, '0.0', null, undefined]) expect(of(none)).toEqual([5000, null]);
    for (const other of [80, 0.001, '80', 'soon', true]) expect(of(other)).toEqual(NONE);
  });

  it('is rounded up, in the digits of the currency', () => {
    expect(budget('smart', { budget: 50.001 })).toEqual([5001, null]);
    expect(budget('smart', { budget: '49.99' })).toEqual([4999, null]);
    const yen = { ...ctx, currency: 'JPY', currencyDigits: 0 };
    expect(budget('smart', { budget: 5000.2 }, 'campaign', yen)).toEqual([5001, null]);
  });

  it('is never zero, and unknown when it cannot be read', () => {
    for (const amount of [0, '0', -5, 'fifty', '', null, undefined, {}]) {
      expect(budget('smart', { budget: amount })).toEqual(NONE);
    }
  });

  it('of an ad is none', () => {
    const more = {
      budget: 50,
      budget_mode: 'BUDGET_MODE_DAY',
      budget_auto_adjust_strategy: 'UNSET',
    };
    expect(budget('smart', more, 'ad')).toEqual(NONE);
  });
});

describe('the end day', () => {
  const end = { schedule_type: 'SCHEDULE_START_END', schedule_end_time: '2027-02-01 04:59:59' };

  it('is the day in the zone of the account', () => {
    expect(readOne('ad_group', 'smart', end).endDay).toBe('2027-01-31');
    expect(readOne('ad_group', 'manual', end, { ...ctx, timeZone: 'UTC' }).endDay).toBe(
      '2027-02-01',
    );
  });

  it('is null, so without an end, when it does not count or cannot be read', () => {
    for (const schedule_type of ['SCHEDULE_FROM_NOW', 'NEW', null, undefined]) {
      expect(readOne('ad_group', 'smart', { ...end, schedule_type }).endDay).toBeNull();
    }
    expect(readOne('ad_group', 'smart', { ...end, schedule_end_time: 'soon' }).endDay).toBeNull();
    expect(readOne('ad_group', 'smart', end, { ...ctx, timeZone: 'Mars' }).endDay).toBeNull();
  });

  it('is kept by ad groups only', () => {
    expect(readOne('campaign', 'smart', end).endDay).toBeNull();
    expect(readOne('ad', 'smart', end).endDay).toBeNull();
  });
});

// ---------- rows ----------

describe('a row', () => {
  it.each(PLACES)(
    'of a %s, stage %s, keeps an id of 19 digits written as a number',
    (kind, stage) => {
      const id = '7300000000000000009';
      const body = JSON.stringify({
        code: 0,
        data: { list: [row(kind, stage, '#')], page_info: { total_page: 1 } },
      }).replace('"#"', id);
      const input = { kind, parentId: null, cursor: `${stage}:1` };
      const page = listObjects.parse(ctx, input, text(body));
      expect(page).toMatchObject({ ok: true, value: { items: [{ id }] } });
    },
  );

  it('has its parent, or null where TikTok leaves it out', () => {
    expect(readOne('campaign', 'smart', {}).parentId).toBeNull();
    expect(readOne('ad_group', 'smart', {}).parentId).toBe(PARENT);
    expect(readOne('ad', 'manual', {}).parentId).toBe(PARENT);
    expect(readOne('ad', 'manual', { adgroup_id: null }).parentId).toBeNull();
  });

  it('without its id or name makes the whole page unreadable', () => {
    for (const [kind, stage] of PLACES) {
      const key = { campaign: 'campaign', ad_group: 'adgroup', ad: 'ad' }[kind];
      const id = kind === 'ad' && stage === 'smart' ? 'smart_plus_ad_id' : `${key}_id`;
      for (const field of [id, `${key}_name`]) {
        const rows = [row(kind, stage, '7'), row(kind, stage, '8', { [field]: undefined })];
        const input = { kind, parentId: null, cursor: `${stage}:1` };
        const page = listObjects.parse(ctx, input, answer(rows));
        expect(page).toMatchObject({ ok: false, error: { class: 'unknown', field } });
      }
    }
  });

  it('of an ad has the first landing address that is one', () => {
    const smart = (landing_page_url_list: unknown) =>
      readOne('ad', 'smart', { landing_page_url_list }).finalUrl;
    const url = 'https://example.com/a';
    expect(smart([{ landing_page_url: url }, { landing_page_url: 'https://b' }])).toBe(url);
    expect(smart([null, { landing_page_url: '' }, { landing_page_url: url }])).toBe(url);
    for (const none of [[], null, undefined, url]) expect(smart(none)).toBeNull();
    expect(readOne('ad', 'manual', { landing_page_url: url }).finalUrl).toBe(url);
    expect(readOne('ad', 'manual', { landing_page_url: null }).finalUrl).toBeNull();
    expect(readOne('ad_group', 'manual', { landing_page_url: url }).finalUrl).toBeNull();
  });
});

describe('stage two', () => {
  it.each(KINDS)('drops the rows of %s that stage one has, and no others', (kind) => {
    const types = [
      'UPGRADED_SMART_PLUS',
      'MANUAL',
      'UPGRADED_SMART_PLUS_CREATIVE',
      'SMART_PLUS',
      'NEW',
      null,
    ];
    const rows = types.map((type, i) =>
      row(kind, 'manual', String(i), { campaign_automation_type: type }),
    );
    expect(read(kind, 'manual', rows).map(({ id }) => id)).toEqual(['1', '3', '4', '5']);
  });
});

// ---------- the lists ----------

/** Asks for `kind` page by page, from a TikTok that holds `held` per path, until the end. */
function walk(
  kind: Kind,
  held: Record<Stage, unknown[]>,
): { objects: WireObject[]; asked: string[] } {
  const objects: WireObject[] = [];
  const asked: string[] = [];
  let cursor: string | null = null;
  do {
    const input = { kind, parentId: null, cursor };
    const { pathname, searchParams } = new URL(listObjects.build(ctx, input).url);
    const page = Number(searchParams.get('page'));
    const size = Number(searchParams.get('page_size'));
    const rows = held[pathname.includes('/smart_plus/') ? 'smart' : 'manual'];
    asked.push(`${pathname.replace('/open_api/v1.3', '')} ${page}`);
    const list = rows.slice((page - 1) * size, page * size);
    const read = listObjects.parse(ctx, input, answer(list, Math.ceil(rows.length / size)));
    if (!read.ok) throw new Error(read.error.message);
    objects.push(...read.value.items);
    cursor = read.value.nextCursor;
  } while (cursor !== null && asked.length < 50);
  return { objects, asked };
}
const many = (count: number, from: number, of: (id: string) => Row): Row[] =>
  Array.from({ length: count }, (_, i) => of(String(from + i)));

describe('a whole list', () => {
  it('has a hand-made campaign beside a Smart+ one, each once', () => {
    const ours = row('campaign', 'smart', '1');
    const seen = row('campaign', 'manual', '1', {
      campaign_automation_type: 'UPGRADED_SMART_PLUS',
    });
    const byHand = row('campaign', 'manual', '2', { budget: 30 });
    const { objects, asked } = walk('campaign', { smart: [ours], manual: [byHand, seen] });
    expect(objects.map(({ id, dailyMinor }) => [id, dailyMinor])).toEqual([
      ['1', 5000],
      ['2', 3000],
    ]);
    expect(asked).toEqual(['/smart_plus/campaign/get/ 1', '/campaign/get/ 1']);
  });

  it('takes 200 campaigns or ad groups and 20 ads per page, in both stages', () => {
    for (const [kind, size] of [
      ['campaign', 200],
      ['ad_group', 200],
      ['ad', 20],
    ] as const) {
      const smart = many(size + 1, 1000, (id) => row(kind, 'smart', id));
      const manual = many(size * 2, 5000, (id) => row(kind, 'manual', id));
      const { objects, asked } = walk(kind, { smart, manual });
      expect(asked).toHaveLength(4);
      expect(new Set(objects.map(({ id }) => id)).size).toBe(size * 3 + 1);
      expect(objects).toHaveLength(size * 3 + 1);
    }
  });

  it('of an empty account ends after both stages', () => {
    const { objects, asked } = walk('ad', { smart: [], manual: [] });
    expect(objects).toEqual([]);
    expect(asked).toEqual(['/smart_plus/ad/get/ 1', '/ad/get/ 1']);
  });
});

describe('the requests', () => {
  it('ask for removed objects in every build fixture of the three operations', () => {
    const urls = ['listObjects', 'getObject', 'findByMarker'].flatMap((name) =>
      loadFixtures(name).flatMap((fixture) =>
        fixture.kind === 'build' ? [fixture.request.url] : [],
      ),
    );
    expect(urls.length).toBeGreaterThanOrEqual(12);
    for (const url of urls) {
      const filtering = JSON.parse(new URL(url).searchParams.get('filtering') ?? '{}');
      expect(filtering.primary_status).toBe('STATUS_ALL');
    }
  });

  it('refuse a kind TikTok does not have', () => {
    const page = { parentId: null, cursor: null };
    for (const kind of ['keyword', 'constructor'] as unknown as WireObjectKind[]) {
      expectRefusal(() => listObjects.build(ctx, { ...page, kind }), 'not_supported', 'kind');
      const one = { kind, id: '1', parentId: null };
      expectRefusal(() => getObject.build(ctx, one), 'not_supported', 'kind');
      expect(listObjects.parse(ctx, { ...page, kind }, answer([])).ok).toBe(false);
    }
  });

  it('refuse a parent that is none, or that a campaign cannot have', () => {
    const build = (kind: Kind, parentId: string) => () =>
      listObjects.build(ctx, { kind, parentId, cursor: null });
    expectRefusal(build('ad_group', ''), 'id_invalid', 'parentId');
    expectRefusal(build('ad', '7x'), 'id_invalid', 'parentId');
    expectRefusal(build('campaign', PARENT), 'not_supported', 'parentId');
    const id = { kind: 'ad' as const, id: 'x', parentId: null };
    expectRefusal(() => getObject.build(ctx, id), 'id_invalid', 'id');
  });

  it('refuse a cursor of another list', () => {
    for (const cursor of [
      '',
      'smart',
      'smart:0',
      'manual:x',
      'found:1',
      'managed:2',
      'smart:1:1',
    ]) {
      const input = { kind: 'campaign' as const, parentId: null, cursor };
      expectRefusal(() => listObjects.build(ctx, input), 'cursor', 'cursor');
    }
  });
});

describe('getObject', () => {
  const ask = (response: WireResponse, kind: Kind = 'campaign') =>
    getObject.parse(ctx, { kind, id: '7', parentId: null }, response);

  it('says "not there" only for a plain empty list', () => {
    expect(ask(answer([], 0))).toEqual({ ok: true, value: null });
    expect(ask(answer([], 1))).toEqual({ ok: true, value: null });
    expect(ask(answer([], 2)).ok).toBe(false);
    for (const body of [
      '',
      '{}',
      '{"code":0}',
      '{"code":0,"data":{}}',
      '{"code":0,"data":{"list":[]}}',
    ]) {
      expect(ask(text(body)).ok).toBe(false);
    }
  });

  it.each(KINDS)('is an error for another %s, or more than one', (kind) => {
    expect(ask(answer([row(kind, 'smart', '7')]), kind)).toMatchObject({
      ok: true,
      value: { id: '7' },
    });
    expect(ask(answer([row(kind, 'smart', '8')]), kind).ok).toBe(false);
    const two = [row(kind, 'smart', '7'), row(kind, 'smart', '7')];
    expect(ask(answer(two), kind).ok).toBe(false);
  });

  it('does not take a creative for its ad', () => {
    const creative = row('ad', 'smart', undefined, { ad_id: '7' });
    expect(ask(answer([creative]), 'ad').ok).toBe(false);
  });
});
