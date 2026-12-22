// @vitest-environment node
// Q41.1012 and Q41.1013: campaign groups, LinkedIn campaigns and creatives, beyond the fixtures.
import { describe, expect, it } from 'vitest';
import { wire } from '../src/index.ts';
import type { WireAnswer, WireContext, WireObject, WireResponse } from '../src/wire.ts';
import { BASE_CONTEXT } from './fixtures.ts';

const { listObjects, getObject, findByMarker } = wire.operations;
const ctx: WireContext = { ...BASE_CONTEXT };
const answer = (body: unknown, status = 200): WireResponse => {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return { status, headers: {}, body: new TextEncoder().encode(text) };
};
function okValue<T>(parsed: WireAnswer<T>): T {
  if (!parsed.ok) throw new Error(`was not ok: ${parsed.error.message}`);
  return parsed.value;
}
const unknown = { ok: false, error: { class: 'unknown', code: 'unreadable', outcome: 'unknown' } };

type Kind = 'campaign' | 'ad_group' | 'ad';
type Json = Record<string, unknown>;
const KINDS: readonly Kind[] = ['campaign', 'ad_group', 'ad'];
const GROUP = 'urn:li:sponsoredCampaignGroup:61';
const CAMPAIGN = 'urn:li:sponsoredCampaign:14';
const SAMPLES: Record<Kind, Json> = {
  campaign: { id: 61, name: 'Spring [ab12]', status: 'ACTIVE' },
  ad_group: { id: 14, name: 'Roofers [ab12]', campaignGroup: GROUP, status: 'ACTIVE' },
  ad: {
    id: 'urn:li:sponsoredCreative:12',
    name: 'Text 1 [ab12]',
    campaign: CAMPAIGN,
    intendedStatus: 'ACTIVE',
  },
};
/** The bare ids of the samples: `getObject` takes no other object for the one it asked for. */
const IDS: Record<Kind, string> = { campaign: '61', ad_group: '14', ad: '12' };
const FOUND = { id: '1', parentId: null };
const FIRST = { parentId: null, cursor: null };

const listed = (kind: Kind, body: unknown, at = ctx) =>
  listObjects.parse(at, { kind, ...FIRST }, answer(body));
const got = (kind: Kind, body: unknown, at = ctx, id = IDS[kind]) =>
  getObject.parse(at, { kind, id, parentId: null }, answer(body));

/** The object as `getObject` reads it; a list must read it alike. */
function read(kind: Kind, change: Json, at = ctx): WireObject {
  const element = { ...SAMPLES[kind], ...change };
  const object = okValue(got(kind, element, at));
  if (object === null) throw new Error('was not found');
  const { items } = okValue(listed(kind, { elements: [element] }, at));
  expect(items).toEqual([{ ...object, finalUrl: null }]);
  return object;
}

describe('a status', () => {
  it.each<[unknown, string]>([
    ['ACTIVE', 'active'],
    ['COMPLETED', 'active'],
    ['PAUSED', 'paused'],
    ['DRAFT', 'paused'],
    ['ARCHIVED', 'paused'],
    ['CANCELED', 'removed'],
    ['CANCELLED', 'removed'],
    ['REMOVED', 'removed'],
    ['PENDING_DELETION', 'removed'],
    // A doubt may be something that spends.
    ['A_NEW_WORD', 'active'],
    ['paused', 'active'],
    ['constructor', 'active'],
    ['', 'active'],
    [['PAUSED'], 'active'],
    [null, 'active'],
    [undefined, 'active'],
  ])('%j is %s, for every kind', (word, status) => {
    expect(read('campaign', { status: word }).status).toBe(status);
    expect(read('ad_group', { status: word }).status).toBe(status);
    expect(read('ad', { intendedStatus: word }).status).toBe(status);
  });

  it('of an ad is its intendedStatus and nothing else', () => {
    expect(read('ad', { status: 'REMOVED', isServing: false }).status).toBe('active');
  });
});

describe('a review', () => {
  const rejectionReasons = ['NONFUNCTIONAL_SITE', 'DISCRIMINATION'];
  it.each<[unknown, string, string[]]>([
    [{ status: 'PENDING', rejectionReasons }, 'pending', []],
    [{ status: 'NEEDS_REVIEW' }, 'pending', []],
    [{ status: 'APPROVED' }, 'approved', []],
    [{ status: 'REJECTED', rejectionReasons }, 'rejected', rejectionReasons],
    [{ status: 'REJECTED' }, 'rejected', []],
    [{ status: 'REJECTED', rejectionReasons: ['OTHER', 7, null] }, 'rejected', ['OTHER']],
    [{ status: 'A_NEW_WORD', rejectionReasons }, 'unknown', []],
    [{}, 'unknown', []],
    [null, 'unknown', []],
    [undefined, 'unknown', []],
  ])('%j of an ad is %s with %j', (review, word, reasons) => {
    expect(read('ad', { review })).toMatchObject({ review: word, reviewReasons: reasons });
  });

  it.each<[unknown, string[]]>([
    [['RUNNABLE'], []],
    [
      ['STOPPED', 'RUNNABLE', 'CAMPAIGN_GROUP_STATUS_HOLD'],
      ['STOPPED', 'CAMPAIGN_GROUP_STATUS_HOLD'],
    ],
    [['A_NEW_WORD'], ['A_NEW_WORD']],
    [undefined, []],
  ])('is unknown above the ads, and %j gives the reasons %j', (servingStatuses, reviewReasons) => {
    for (const kind of ['campaign', 'ad_group'] as const) {
      const object = read(kind, { servingStatuses, review: { status: 'APPROVED' } });
      expect(object).toMatchObject({ review: 'unknown', reviewReasons });
    }
  });
});

describe('a budget', () => {
  const yen: WireContext = { ...ctx, currency: 'JPY', currencyDigits: 0 };
  it.each<[string, unknown, number | null, WireContext?]>([
    ['whole', { amount: '18', currencyCode: 'USD' }, 1800],
    ['one decimal', { amount: '30.0', currencyCode: 'USD' }, 3000],
    ['zeros past the digits', { amount: '12.5000', currencyCode: 'USD' }, 1250],
    ['zero', { amount: '0', currencyCode: 'USD' }, 0],
    ['a currency without decimals', { amount: '1500', currencyCode: 'JPY' }, 1500, yen],
    ['another currency', { amount: '18', currencyCode: 'EUR' }, null],
    ['no currency', { amount: '18' }, null],
    ['too many decimals', { amount: '18.005', currencyCode: 'USD' }, null],
    ['decimals the currency has not', { amount: '1500.5', currencyCode: 'JPY' }, null, yen],
    ['over the safe range', { amount: '90071992547409.92', currencyCode: 'USD' }, null],
    ['negative', { amount: '-1', currencyCode: 'USD' }, null],
    ['no number', { amount: 'much', currencyCode: 'USD' }, null],
    ['no amount', { currencyCode: 'USD' }, null],
    ['only an amount', '18', null],
    ['missing', undefined, null],
  ])('with %s', (_, budget, minor, at = ctx) => {
    for (const kind of ['campaign', 'ad_group'] as const) {
      const daily = read(kind, { dailyBudget: budget }, at);
      expect(daily).toMatchObject({ dailyMinor: minor, lifetimeMinor: null });
      const total = read(kind, { totalBudget: budget }, at);
      expect(total).toMatchObject({ dailyMinor: null, lifetimeMinor: minor, sharedBudgetId: null });
    }
  });
});

describe('the end', () => {
  const DAY = Date.parse('2027-01-11T00:00:00.000Z');
  it.each<[string, unknown, string | null]>([
    ['midnight is the day before', DAY, '2027-01-10'],
    ['a millisecond later is that day', DAY + 1, '2027-01-11'],
    ['the last instant there is', Date.parse('9999-12-31T23:59:59.999Z') + 1, '9999-12-31'],
    ['one after the year 9999', Date.parse('9999-12-31T23:59:59.999Z') + 2, null],
    ['the greatest safe integer', Number.MAX_SAFE_INTEGER, null],
    ['a text', '2027-01-11', null],
    ['none', undefined, null],
    ['null', null, null],
  ])('%s', (_, end, endDay) => {
    for (const kind of ['campaign', 'ad_group'] as const) {
      expect(read(kind, { runSchedule: { start: 1, end } }).endDay).toBe(endDay);
    }
  });

  it('is null without a schedule, and with one over the safe range', () => {
    expect(read('ad_group', {}).endDay).toBeNull();
    const text = `{"id":14,"status":"ACTIVE","runSchedule":{"end":9223372036854775807}}`;
    expect(okValue(got('ad_group', text))).toMatchObject({ endDay: null, status: 'active' });
  });
});

describe('the rest of an object', () => {
  it('names its parent by the bare id, and null when it names none', () => {
    expect(read('campaign', { campaignGroup: GROUP }).parentId).toBeNull();
    expect(read('ad_group', {}).parentId).toBe('61');
    expect(read('ad', {}).parentId).toBe('14');
    expect(read('ad_group', { campaignGroup: undefined }).parentId).toBeNull();
    expect(read('ad', { campaign: GROUP }).parentId).toBeNull();
  });

  it.each(KINDS)('without a name is still shown, %s', (kind) => {
    expect(read(kind, { name: undefined }).name).toBe('');
    expect(read(kind, { name: null }).name).toBe('');
  });

  it('keeps every digit of a long id', () => {
    const text = '{"id":6755260984438374401,"status":"ACTIVE"}';
    expect(okValue(got('campaign', text, ctx, '6755260984438374401'))?.id).toBe(
      '6755260984438374401',
    );
  });

  it.each(KINDS)('is unknown when it is another one than was asked for, %s', (kind) => {
    for (const id of ['1', `${IDS[kind]}0`, `0${IDS[kind]}`]) {
      expect(got(kind, SAMPLES[kind], ctx, id)).toMatchObject(unknown);
    }
  });

  it('has the landing address only from the read of one ad', () => {
    const landing = (landingPage: unknown) => read('ad', { metadata: { landingPage } }).finalUrl;
    expect(landing('https://example.com/r?erp=ab12')).toBe('https://example.com/r?erp=ab12');
    expect(landing('')).toBeNull();
    expect(landing(7)).toBeNull();
    expect(read('ad', {}).finalUrl).toBeNull();
    const metadata = { landingPage: 'https://example.com/' };
    expect(read('ad_group', { metadata }).finalUrl).toBeNull();
  });

  it.each<[string, unknown]>([
    ['no id', { name: 'a', status: 'PAUSED' }],
    ['an id that is no number', { id: 'abc' }],
    ['a negative id', { id: -1 }],
    ['the id of something else', { id: 'urn:li:organization:1' }],
    ['null', null],
    ['a list', [SAMPLES.campaign]],
  ])('with %s makes the answer unknown, also beside a good one', (_, element) => {
    for (const kind of KINDS) {
      expect(got(kind, element)).toMatchObject(unknown);
      const body = { elements: [SAMPLES[kind], element] };
      expect(listed(kind, body)).toMatchObject(unknown);
      const input = { kind, ...FIRST, marker: 'zz99' };
      expect(findByMarker.parse(ctx, input, answer(body))).toMatchObject(unknown);
    }
  });

  it.each(['', '<html>', '{}', '{"elements":{}}'])('is unknown in the answer %j', (body) => {
    expect(got('campaign', body)).toMatchObject(unknown);
    expect(listed('campaign', body)).toMatchObject(unknown);
  });
});

describe('the requests', () => {
  const search = (kind: Kind, parentId: string | null) =>
    new URL(listObjects.build(ctx, { kind, parentId, cursor: null }).url).searchParams;

  it('ask for every status of the kind but REMOVED', () => {
    const most = ['ACTIVE', 'ARCHIVED', 'CANCELED', 'DRAFT', 'PAUSED', 'PENDING_DELETION'];
    const asked = (text: string | null) => text?.match(/[A-Z_]{5,}/g)?.sort();
    expect(asked(search('campaign', null).get('search'))).toEqual(most);
    expect(asked(search('ad_group', null).get('search'))).toEqual([...most, 'COMPLETED'].sort());
    expect(asked(search('ad', null).get('intendedStatuses'))).toEqual(most);
  });

  it('name the parent when there is one, and never that of a campaign', () => {
    expect(search('ad_group', '61').get('search')).toContain(
      `(campaignGroup:(values:List(${GROUP}`,
    );
    expect(search('ad_group', null).get('search')).toMatch(/^\(status:/);
    expect(search('ad', '14').get('campaigns')).toBe(`List(${CAMPAIGN})`);
    expect(search('ad', null).has('campaigns')).toBe(false);
    expect(search('campaign', '61').toString()).toBe(search('campaign', null).toString());
  });

  it.each(KINDS)('of a search by marker are those of the list, newest first: %s', (kind) => {
    for (const [parentId, cursor] of [
      [null, null],
      ['14', 'a&b=(c)/+'],
    ] as const) {
      const listing = listObjects.build(ctx, { kind, parentId, cursor });
      const finding = findByMarker.build(ctx, { kind, parentId, cursor, marker: 'ab12' });
      const url = finding.url.replace('&sortOrder=DESCENDING', '');
      expect({ ...finding, url }).toEqual(listing);
      expect(finding.url).toContain('&pageSize=100&sortOrder=DESCENDING');
      expect(finding.url).not.toContain('ab12');
      expect(listing.url.endsWith('&pageToken=a%26b%3D%28c%29%2F%2B')).toBe(cursor !== null);
    }
  });

  it('refuse an empty cursor, which would ask for the first page again', () => {
    const input = { kind: 'ad' as const, parentId: null, cursor: '' };
    expect(() => listObjects.build(ctx, input)).toThrow(TypeError);
    expect(() => findByMarker.build(ctx, { ...input, marker: 'ab12' })).toThrow(TypeError);
  });

  it.each(KINDS)('ask the gate for the largest answer it takes: %s', (kind) => {
    const list = { kind, ...FIRST };
    for (const request of [
      listObjects.build(ctx, list),
      findByMarker.build(ctx, { ...list, marker: 'ab12' }),
      getObject.build(ctx, { kind, id: '1', parentId: null }),
    ]) {
      expect(request.maxResponseBytes).toBe(8_388_608);
    }
  });

  it.each(['', '1/2', '..', 'urn:li:sponsoredCampaign:1'])('refuse the id %j', (id) => {
    for (const kind of KINDS) {
      expect(() => getObject.build(ctx, { kind, id, parentId: null })).toThrow(TypeError);
      if (kind === 'campaign') continue;
      const input = { kind, parentId: id, cursor: null };
      expect(() => listObjects.build(ctx, input)).toThrow(TypeError);
    }
    const other = { ...ctx, accountId: id };
    expect(() => listObjects.build(other, { kind: 'ad', ...FIRST })).toThrow(TypeError);
  });
});

describe('a keyword', () => {
  const kind = 'keyword';
  // The contract has no keyword here, but its caller may be plain JavaScript.
  const search = { kind: kind as 'ad', ...FIRST, marker: 'ab12' };
  it('throws in all three requests, and no answer is read as one', () => {
    expect(() => listObjects.build(ctx, { kind, ...FIRST })).toThrow(TypeError);
    expect(() => getObject.build(ctx, { kind, ...FOUND })).toThrow(TypeError);
    expect(() => findByMarker.build(ctx, search)).toThrow(TypeError);
    const list = answer({ elements: [] });
    expect(listObjects.parse(ctx, { kind, ...FIRST }, list)).toMatchObject(unknown);
    expect(findByMarker.parse(ctx, search, list)).toMatchObject(unknown);
    expect(getObject.parse(ctx, { kind, ...FOUND }, answer('', 404))).toMatchObject(unknown);
  });
});

describe('one object that is not there', () => {
  it.each(KINDS)('is null, whatever the body: %s', (kind) => {
    for (const body of ['', '<html>', { message: 'Not Found.', status: 404 }]) {
      expect(getObject.parse(ctx, { kind, ...FOUND }, answer(body, 404))).toEqual({
        ok: true,
        value: null,
      });
    }
  });

  it('is not the answer to a list: there a 404 is an error', () => {
    const parsed = listObjects.parse(ctx, { kind: 'ad', ...FIRST }, answer('', 404));
    expect(parsed).toMatchObject({ ok: false, error: { class: 'notFound' } });
  });
});

describe('a search by marker', () => {
  const find = (elements: Json[], marker = 'ab12', metadata: unknown = {}) => {
    const input = { kind: 'ad' as const, ...FIRST, marker };
    return findByMarker.parse(ctx, input, answer({ elements, metadata }));
  };
  const named = (name: unknown) => ({ ...SAMPLES.ad, name });

  it.each<[unknown, boolean]>([
    ['Text 1 [ab12]', true],
    [' [ab12]', true],
    ['Text 1 [ab12] copy', false],
    ['Text 1 [xab12]', false],
    ['Text 1[ab12]', false],
    ['Text 1 [AB12]', false],
    ['ab12', false],
    [undefined, false],
  ])('the name %j: %s', (name, kept) => {
    expect(okValue(find([named(name)])).items).toHaveLength(kept ? 1 : 0);
  });

  it('keeps an ad by its landing address too, should an answer have one', () => {
    const at = (landingPage: string) => ({ ...named('Text 1'), metadata: { landingPage } });
    const { items } = okValue(find([at('https://example.com/?erp=ab12')]));
    expect(items).toMatchObject([{ id: '12', finalUrl: null }]);
    expect(okValue(find([at('https://example.com/?erp=cd34')])).items).toEqual([]);
  });

  it('keeps every match in its order, and goes on when nothing matched', () => {
    const ids = [3, 2, 1].map((n) => ({ ...SAMPLES.ad, id: `urn:li:sponsoredCreative:${n}` }));
    const next = { nextPageToken: 'x' };
    const all = okValue(find([...ids, named('Other')], 'ab12', next));
    expect(all.items.map((item) => item.id)).toEqual(['3', '2', '1']);
    expect(all.nextCursor).toBe('x');
    expect(okValue(find(ids, 'zz99', next))).toEqual({ items: [], nextCursor: 'x' });
  });

  it('is unknown when the next page is the page that was asked for: it would never end', () => {
    const body = answer({ elements: [], metadata: { nextPageToken: 'x' } });
    const page = { kind: 'ad' as const, parentId: null, cursor: 'x' };
    expect(listObjects.parse(ctx, page, body)).toMatchObject(unknown);
    expect(findByMarker.parse(ctx, { ...page, marker: 'ab12' }, body)).toMatchObject(unknown);
    expect(okValue(listObjects.parse(ctx, { ...page, cursor: 'w' }, body)).nextCursor).toBe('x');
  });

  it('refuses an empty marker, which every landing address holds', () => {
    const input = { kind: 'ad' as const, ...FIRST, marker: '' };
    expect(() => findByMarker.build(ctx, input)).toThrow(TypeError);
    const metadata = { landingPage: 'https://example.com/' };
    expect(find([{ ...SAMPLES.ad, metadata }], '')).toMatchObject(unknown);
  });
});
