// @vitest-environment node
// Q41.1021: what the fixtures of the four changes do not show: every word and every input that must
// be refused, and that no answer says "not applied" of a change that may stand.
import { describe, expect, it } from 'vitest';
import { bidFields } from '../src/bids.ts';
import { WIRE_NOTES, wire } from '../src/index.ts';
import type { WireBid, WireContext, WireObjectKind, WireStatus } from '../src/wire.ts';
import { BASE_CONTEXT } from './fixtures.ts';

const { setStatus, setBudget, setBid, setEndDay } = wire.operations;

const ID = '140000001';
const OTHER = '140000002';
const CAMPAIGN = '610000001';
const BID: WireBid = { strategy: 'max_clicks', targetMinor: null, maxClickMinor: 450 };
const STATUS = { kind: 'ad_group', id: ID, parentId: CAMPAIGN, status: 'paused' } as const;
const BUDGET = { kind: 'ad_group', id: ID, dailyMinor: 3000 } as const;
const NEW_BID = { kind: 'ad_group', id: ID, bid: BID } as const;
const ONE = { campaignId: CAMPAIGN, adGroupIds: [ID], endDay: '2027-01-10' };
const TWO = { ...ONE, adGroupIds: [ID, OTHER] };

const patchOf = (request: { body?: string | Uint8Array }) => JSON.parse(String(request.body)).patch;
/** Members of the context, and of the input, wrong ones too. */
type Change = [ctx: Partial<WireContext>, input: object];
const ctxOf = ([ctx]: Change) => ({ ...BASE_CONTEXT, ...ctx });

const WRONG_IDS: [string, Change][] = [
  ['no id', [{}, { id: '' }]],
  ['an id that is a URN', [{}, { id: `urn:li:sponsoredCampaign:${ID}` }]],
  ['an id that leaves the path', [{}, { id: '1/../2' }]],
  ['an account that is no number', [{ accountId: '1/../2' }, {}]],
];

describe('setStatus', () => {
  it.each<[WireObjectKind, string, string]>([
    ['campaign', `adCampaignGroups/${ID}`, 'status'],
    ['ad_group', `adCampaigns/${ID}`, 'status'],
    ['ad', `creatives/urn%3Ali%3AsponsoredCreative%3A${ID}`, 'intendedStatus'],
  ])('of a %s: one member, with each word', (kind, path, field) => {
    const words = { active: 'ACTIVE', paused: 'PAUSED', removed: 'PENDING_DELETION' };
    for (const [status, word] of Object.entries(words) as [WireStatus, string][]) {
      const request = setStatus.build(BASE_CONTEXT, { ...STATUS, kind, status });
      expect(request.url).toBe(`https://api.linkedin.com/rest/adAccounts/510000001/${path}`);
      expect(patchOf(request)).toStrictEqual({ $set: { [field]: word } });
    }
  });

  it.each<[string, Change]>([
    ...WRONG_IDS,
    ['a keyword', [{}, { kind: 'keyword' }]],
    ['a kind nobody knows', [{}, { kind: 'constructor' }]],
    ['a status nobody knows', [{}, { status: 'draft' }]],
  ])('refuses %s', (_, change) => {
    expect(() => setStatus.build(ctxOf(change), { ...STATUS, ...change[1] })).toThrow(TypeError);
  });
});

const ONLY_AD_GROUPS = ['campaign', 'ad', 'keyword'].map((kind): [string, Change] => [
  `the kind ${kind}`,
  [{}, { kind }],
]);

describe('setBudget', () => {
  it.each<[string, Change]>([
    ...WRONG_IDS,
    ...ONLY_AD_GROUPS,
    ...[null, undefined, 0, -1, 0.5, Number.NaN, 2 ** 53, '3000'].map(
      (dailyMinor): [string, Change] => [`the amount ${dailyMinor}`, [{}, { dailyMinor }]],
    ),
  ])('refuses %s', (_, change) => {
    expect(() => setBudget.build(ctxOf(change), { ...BUDGET, ...change[1] })).toThrow(TypeError);
  });
});

describe('setBid', () => {
  const bid = (strategy: string, targetMinor: number | null, maxClickMinor: number | null) =>
    ({ strategy, targetMinor, maxClickMinor }) as WireBid;

  it.each<[WireBid, 'leads' | 'other', string]>([
    [bid('max_clicks', null, null), 'other', 'MAX_CLICK'],
    [bid('max_clicks', null, 450), 'other', 'NONE'],
    [bid('max_conversions', null, null), 'leads', 'MAX_LEAD'],
    [bid('target_cost', 6250, null), 'leads', 'CAP_COST_AND_MAXIMIZE_LEADS'],
  ])('%j takes the column %s: the three fields and no other', (wanted, column, word) => {
    const { $set, ...rest } = patchOf(setBid.build(BASE_CONTEXT, { ...NEW_BID, bid: wanted }));
    expect(rest).toEqual({});
    expect($set).toStrictEqual(bidFields(BASE_CONTEXT, wanted, column));
    expect($set.optimizationTargetType).toBe(word);
    expect(Object.keys($set).sort()).toEqual(['costType', 'optimizationTargetType', 'unitCost']);
  });

  it.each<[string, Change]>([
    ...WRONG_IDS,
    ...ONLY_AD_GROUPS,
    ['a target cost without its target', [{}, { bid: bid('target_cost', null, null) }]],
    ['a target of zero', [{}, { bid: bid('target_cost', 0, null) }]],
    ['a click limit of zero', [{}, { bid: bid('max_clicks', null, 0) }]],
    ['a target with max_clicks', [{}, { bid: bid('max_clicks', 625, null) }]],
    ['a target with max_conversions', [{}, { bid: bid('max_conversions', 625, null) }]],
    ['a click limit with max_conversions', [{}, { bid: bid('max_conversions', null, 450) }]],
    ['a click limit with a target cost', [{}, { bid: bid('target_cost', 625, 450) }]],
    ['a strategy nobody knows', [{}, { bid: bid('lowest_cost', null, null) }]],
  ])('refuses %s', (_, change) => {
    expect(() => setBid.build(ctxOf(change), { ...NEW_BID, ...change[1] })).toThrow(TypeError);
  });
});

describe('setEndDay', () => {
  it.each([
    ['a day to come', '2027-01-10', '2027-01-11T00:00:00.000Z'],
    ['today: it runs in full', '2026-12-21', '2026-12-22T00:00:00.000Z'],
    ['a leap day', '2028-02-28', '2028-02-29T00:00:00.000Z'],
  ])('ends after %s, and never sends a start', (_, endDay, end) => {
    const patch = { runSchedule: { $set: { end: Date.parse(end) } } };
    expect(patchOf(setEndDay.build(BASE_CONTEXT, { ...ONE, endDay }))).toStrictEqual(patch);
    const { entities } = JSON.parse(String(setEndDay.build(BASE_CONTEXT, { ...TWO, endDay }).body));
    expect(entities).toStrictEqual({ [ID]: { patch }, [OTHER]: { patch } });
  });

  it.each<[string, Change]>([
    ['no ad group', [{}, { adGroupIds: [] }]],
    ['the same ad group twice', [{}, { adGroupIds: [ID, ID] }]],
    ['the same ad group twice among others', [{}, { adGroupIds: [ID, OTHER, ID] }]],
    ['a wrong ad group', [{}, { adGroupIds: ['1),x:(2'] }]],
    ['a wrong ad group among others', [{}, { adGroupIds: [ID, '1,2'] }]],
    ['a campaign that is no number', [{}, { campaignId: 'x' }]],
    ['an account that is no number', [{ accountId: '1/../2' }, {}]],
    ['an end that is over', [{}, { endDay: '2026-12-20' }]],
    ['an end at this instant', [{ now: '2027-01-11T00:00:00.000Z' }, {}]],
    ['a day that does not exist', [{}, { endDay: '2027-02-30' }]],
    ['no day', [{}, { endDay: null }]],
    ['a clock without its zone', [{ now: '2026-12-21T10:00:00.000' }, {}]],
  ])('refuses %s', (_, change) => {
    for (const input of [ONE, TWO]) {
      expect(() => setEndDay.build(ctxOf(change), { ...input, ...change[1] })).toThrow(TypeError);
    }
  });

  it('of more ad groups than fit in one address throws before anything is sent', () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `${140000000 + i}`);
    const { url } = setEndDay.build(BASE_CONTEXT, { ...ONE, adGroupIds: ids(390) });
    expect(url).toContain('140000389)');
    expect(() => setEndDay.build(BASE_CONTEXT, { ...ONE, adGroupIds: ids(400) })).toThrow(
      TypeError,
    );
  });
});

const responseOf = (status: number, body: unknown = '') => ({
  status,
  headers: {},
  body: new TextEncoder().encode(typeof body === 'string' ? body : JSON.stringify(body)),
});
type Response = ReturnType<typeof responseOf>;

const good = { status: 204 };
const refused = { status: 400, code: 'DATE_IMMUTABLE_WHEN_PASSED', message: 'It has passed' };
const DONE = { results: { [ID]: good, [OTHER]: good }, errors: {} };
const several = (response: Response) => setEndDay.parse(BASE_CONTEXT, TWO, response);
const SINGLE: [string, string, (r: Response) => unknown][] = [
  ['setStatus', ID, (r) => setStatus.parse(BASE_CONTEXT, STATUS, r)],
  ['setBudget', ID, (r) => setBudget.parse(BASE_CONTEXT, BUDGET, r)],
  ['setBid', ID, (r) => setBid.parse(BASE_CONTEXT, NEW_BID, r)],
  ['setEndDay of one', CAMPAIGN, (r) => setEndDay.parse(BASE_CONTEXT, ONE, r)],
];
const UNKNOWN = { ok: false, error: { outcome: 'unknown' } };
const STATUSES = Array.from({ length: 500 }, (_, i) => i + 100);

describe('the answer to one change', () => {
  it.each(SINGLE)('%s: only 204 is ok, with the id of the input', (_, id, parse) => {
    expect(parse(responseOf(204))).toStrictEqual({ ok: true, value: { id } });
    for (const status of STATUSES.filter((s) => s !== 204)) {
      for (const body of ['', DONE]) {
        // Only a refusal says that nothing changed; 408 is a timeout, not a refusal.
        const certain = status >= 400 && status < 500 && status !== 408;
        const outcome = certain ? 'not_applied' : 'unknown';
        expect(parse(responseOf(status, body)), `${status}`).toMatchObject({
          ok: false,
          error: { outcome },
        });
      }
    }
  });

  it.each(SINGLE)('%s: a cut body may be of a change that stands', (_, _id, parse) => {
    for (const status of [200, 400, 408, 500, 503]) {
      expect(parse(responseOf(status, '{"status":400,"mess'))).toMatchObject(UNKNOWN);
    }
  });
});

describe('the answer to a batch', () => {
  it('is ok only as a 200 with a success for every ad group', () => {
    const { results } = DONE;
    for (const body of [DONE, { results }]) {
      const answer = several(responseOf(200, body));
      expect(answer).toStrictEqual({ ok: true, value: { id: CAMPAIGN } });
    }
    for (const status of STATUSES.filter((s) => s !== 200)) {
      expect(several(responseOf(status, DONE)), `${status}`).toMatchObject(UNKNOWN);
    }
  });

  it('that names no ad group: a refusal of the whole changed nothing, all else is unknown', () => {
    for (const status of STATUSES) {
      const certain = status >= 400 && status < 500 && status !== 408;
      const outcome = certain ? 'not_applied' : 'unknown';
      for (const body of ['', {}, { message: 'No', status }]) {
        const answer = several(responseOf(status, body));
        expect(answer, `${status}`).toMatchObject({ ok: false, error: { outcome } });
      }
    }
  });

  const error = { class: 'invalid', code: refused.code, message: refused.message };
  const unread = { class: 'unknown', code: 'unreadable' };
  const all = { [ID]: good, [OTHER]: good };
  it.each<[string, object, object]>([
    [
      'one refused',
      { results: { [ID]: good }, errors: { [OTHER]: refused } },
      { ...error, field: OTHER },
    ],
    [
      'all refused',
      { results: {}, errors: { [ID]: refused, [OTHER]: refused } },
      { ...error, field: ID },
    ],
    ['one in both', { results: all, errors: { [ID]: refused } }, { ...error, field: ID }],
    [
      'one refused among the results',
      { results: { ...all, [ID]: refused } },
      { ...error, field: ID },
    ],
    [
      'one with too many calls',
      { results: { [ID]: good }, errors: { [OTHER]: { status: 429, message: 'Throttle limit' } } },
      { class: 'rate', code: '429', field: OTHER },
    ],
    ['one missing', { results: { [ID]: good }, errors: {} }, { ...unread, field: OTHER }],
    ['no results', { errors: {} }, { ...unread, field: ID }],
    [
      'one with another success',
      { results: { ...all, [OTHER]: { status: 200 } } },
      { ...unread, field: OTHER },
    ],
    ['one without a status', { results: { ...all, [OTHER]: {} } }, { ...unread, field: OTHER }],
    [
      'one with its status as text',
      { results: { ...all, [OTHER]: { status: '204' } } },
      { ...unread, field: OTHER },
    ],
    [
      'one that is only a number',
      { results: { ...all, [OTHER]: 204 } },
      { ...unread, field: OTHER },
    ],
    [
      'one with an error that is empty',
      { results: all, errors: { [OTHER]: {} } },
      { ...unread, field: OTHER },
    ],
    [
      'an error of an ad group not asked for',
      { results: all, errors: { 7: refused } },
      { ...unread, field: null },
    ],
    [
      'a result of an ad group not asked for',
      { results: { ...all, 7: good } },
      { ...unread, field: null },
    ],
    [
      'a refusal among the results of an ad group not asked for',
      { results: { ...all, 7: refused } },
      { ...unread, field: null },
    ],
    ['results that are a list', { results: [good, good] }, { ...unread, field: null }],
    ['errors that are null', { results: all, errors: null }, { ...unread, field: null }],
    ['errors that are a text', { results: all, errors: 'none' }, { ...unread, field: null }],
  ])('with %s is an error, and the others may stand', (_, body, wanted) => {
    // With a refusal's own status too: what it names decides, not the status.
    for (const status of [200, 207, 400, 500]) {
      const answer = several(responseOf(status, body));
      expect(answer).toMatchObject({ ok: false, error: { ...wanted, outcome: 'unknown' } });
    }
  });

  it('that is cut is unknown, wherever the cut is', () => {
    const whole = JSON.stringify(DONE);
    for (let length = 0; length < whole.length; length += 1) {
      expect(several(responseOf(200, whole.slice(0, length)))).toMatchObject(UNKNOWN);
    }
    expect(several(responseOf(400, '{"status":400,"mess'))).toMatchObject(UNKNOWN);
  });

  it('is an error, not an exception, also when there is none', () => {
    for (const none of [null, undefined, {}]) {
      const answer = setEndDay.parse(BASE_CONTEXT, TWO, none as never);
      expect(answer).toMatchObject(UNKNOWN);
    }
  });

  it('without an ad group in the input is never ok', () => {
    const answer = setEndDay.parse(BASE_CONTEXT, { ...ONE, adGroupIds: [] }, responseOf(200, DONE));
    expect(answer).toMatchObject(UNKNOWN);
  });
});

describe('the notes', () => {
  it.each([
    ['setStatus', true, 'removed on a draft'],
    ['setStatus', true, 'paused or active on an ad group inside a draft campaign: 400'],
    ['setStatus', true, 'paused on an ad that LinkedIn still reviews: 400'],
    ['setStatus', true, 'for the campaign, then for its ad groups, then for the ads'],
    ['setBid', false, 'The goal is guessed'],
    [
      'setBid',
      false,
      'A wrong guess is a 400 (INVALID_CAMPAIGN_CONFIGURATION) with nothing changed',
    ],
    ['setEndDay', false, 'the nested patch'],
    ['setEndDay', false, 'About 400 ad groups or more do not fit in one address and throw'],
    ['setEndDay', false, 'No page shows that a new end alone starts a COMPLETED ad group again'],
  ])('of %s (confirmed %s) say: %s', (name, confirmed, text) => {
    expect(WIRE_NOTES[name]?.confirmed).toBe(confirmed);
    expect(WIRE_NOTES[name]?.note).toContain(text);
  });
});
