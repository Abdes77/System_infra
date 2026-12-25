// @vitest-environment node
// The speaker of Meta for our own business and the operations outside the contract: what it refuses and
// what it says that no fixture shows. And every error of `cases/errors.json`, said and read back.
import type { WireRequest, WireResponse } from '@erp/ads-wire-meta';
import { describe, expect, it } from 'vitest';
import { type ErrorCase, errorCases } from './cases/errors.ts';
import { type AnyOperation, allOperations, type WireFixture, wireFixtures } from './fixtures.ts';
import { type Json, type Look, metaSpeaker } from './speaker.ts';
import { lookOf } from './speaker-check.ts';

const operationOf = (name: string): AnyOperation => {
  const found = allOperations.get(name);
  if (!found) throw new Error(`${name} is no operation`);
  return found;
};
/** The plainest request of an operation: a new account that nobody pays for yet, a first page. */
const PLAIN = ['build.json', 'build-billing-none.json'];
function fixtureOf(name: string): WireFixture {
  const builds = wireFixtures.filter((one) => one.operation === name && one.kind === 'build');
  const found =
    builds.find(({ file }) => PLAIN.includes(file.split('/').at(-1) ?? '')) ?? builds[0];
  if (!found) throw new Error(`${name} has no request`);
  return found;
}
const jsonOf = ({ body }: WireResponse) => JSON.parse(new TextDecoder().decode(body));

/** One call from the wire to the speaker and back, with the context and input of a fixture. */
function call(name: string, { input: more = {}, look = {} as Partial<Look> } = {}) {
  const { ctx, input: own } = fixtureOf(name);
  const input = { ...own, ...more };
  const speaker = metaSpeaker({ ...lookOf(ctx), ...look });
  const operation = operationOf(name);
  const request = operation.build(ctx, input);
  const hear = (changed: WireRequest = request) =>
    speaker.hear(changed, { asPage: ctx.identityId });
  return {
    request,
    hear,
    say(result: Parameters<typeof speaker.say>[1]) {
      const response = speaker.say(hear(), result);
      return { response, read: operation.parse(ctx, input, response) };
    },
  };
}
const good = (name: string, value: Json, more: Parameters<typeof call>[1] = {}) => {
  const { response, read } = call(name, more).say({ ok: true, value });
  return { body: jsonOf(response), read: read.ok ? read.value : read.error };
};
/** Undefined takes a member out of the body. */
const withBody = (request: WireRequest, change: Record<string, unknown>): WireRequest => ({
  ...request,
  body: JSON.stringify({ ...JSON.parse(String(request.body)), ...change }),
});
const withUrl = (request: WireRequest, what: string | RegExp, by: string): WireRequest => {
  const url = request.url.replace(what, by);
  if (url === request.url) throw new Error(`${what} is not in the address`);
  return { ...request, url };
};

/** Refused by our own code before anything is sent: no answer of Meta's has them. */
const OURS = ['dsa_name_missing', 'our_name_missing', 'dsa_name_too_long', 'dsa_unclear'];
const cases = errorCases();
const answered = cases.filter(({ code }) => !OURS.includes(code));

describe('every error the wire can answer', () => {
  it('is every case but the refusals of our own', () => {
    const ours = cases.filter((one) => !answered.includes(one));
    expect(new Set(ours.map(({ code }) => code))).toEqual(new Set(OURS));
    expect(new Set(ours.map(({ operation }) => operation))).toEqual(new Set(['setDsaDefaults']));
    expect(answered.length).toBeGreaterThan(150);
  });
  it.each(answered.map((c): [string, ErrorCase] => [`${c.code} ${c.operation} ${c.origin}`, c]))(
    '%s: the class and code of its row',
    (_name, c) => {
      const { response, read } = call(c.operation).say({ ok: false, code: c.code });
      const isOpen = c.leaves === 'in_doubt' || c.leaves === 'read_again';
      const outcome = isOpen ? 'unknown' : 'not_applied';
      expect(read).toMatchObject({ ok: false, error: { class: c.class, code: c.code, outcome } });
      expect(response.headers).not.toHaveProperty('x-business-use-case-usage');
    },
  );

  it.each([
    ['setBudget', '190', 401],
    ['listObjects', '190/492', 401],
    ['setBudget', '200', 403],
    ['createAd', '299/1870034', 403],
    ['createAd', '300', 400],
    ['createAd', '199', 400],
    ['setBudget', '100/200', 400],
    ['setBudget', '2', 500],
    ['readFigures', '2/1504038', 400],
    // As their fixtures have them.
    ['getAccount', '200', 400],
    ['uploadImage', '190', 400],
    ['subscribeLeads', '210', 400],
    ['createAd', 'http_502', 502],
  ])('%s says %s with the status %i', (name, code, status) => {
    expect(call(name).say({ ok: false, code }).response.status).toBe(status);
  });

  it.each([
    ['listObjects', '80004/2446079', 19 * 60_000, '1001', 'ads_management', 19],
    ['readFigures', '80000/2446079', 61_000, '1001', 'ads_insights', 2],
    ['createLeadForm', '80005', 420_000, '3001', 'leadgen', 7],
    ['manager.findAccounts', '80004', 1, '2001', 'ads_management', 1],
  ])('%s: a wait at %s stands in the header, in whole minutes', (...row) => {
    const [name, code, retryAfterMs, id, type, minutes] = row;
    const { response, read } = call(name).say({ ok: false, code, retryAfterMs });
    const usage = JSON.parse(response.headers['x-business-use-case-usage'] ?? '');
    expect(usage[id]).toEqual([
      expect.objectContaining({ type, estimated_time_to_regain_access: minutes }),
    ]);
    // Another object beside it has not reached its limit; the longest wait counts.
    expect(Object.keys(usage)).toHaveLength(2);
    expect(read).toMatchObject({
      error: { class: 'rate', code, retryAfterMs: minutes * 60_000 },
    });
  });
  it.each([
    ['findTargets', '100', 'country_code', { blame_field_specs: [['country_code']] }],
    ['setBudget', '1487901', null, { blame_field_specs: [['daily_budget']] }],
    [
      'createAdGroup',
      '100',
      'targeting_spec.interested_in',
      { blame_field_specs: [['targeting_spec', 'interested_in']] },
    ],
    // Text that holds JSON, as on Meta's page of the ad set.
    ['createAdGroup', '100/3858081', null, '{"blame_field_specs":[["dsa_beneficiary"]]}'],
    ['createAdGroup', '100/3858079', 'dsa_payor', '{"blame_field_specs":[["dsa_payor"]]}'],
  ])('%s: the field that %s blames is said and read', (name, code, field, data) => {
    const { response, read } = call(name).say({ ok: false, code, field });
    expect(jsonOf(response).error.error_data).toEqual(data);
    const blamed = typeof data === 'string' ? JSON.parse(data) : data;
    expect(read).toMatchObject({ error: { code, field: blamed.blame_field_specs[0].join('.') } });
  });
  it('a wait that is none cannot be said', () => {
    const { say } = call('listObjects');
    for (const retryAfterMs of [0, -1, Number.NaN]) {
      expect(() => say({ ok: false, code: '80004', retryAfterMs })).toThrow('no way to say');
    }
  });
  it('a Page without a hidden account answers with nothing, so nothing cannot be unreadable', () => {
    const { say } = call('readPageInstagram');
    expect(() => say({ ok: false, code: 'unreadable' })).toThrow('no way to say');
  });
});

describe('a new account', () => {
  const { request, hear } = call('manager.createAccount');

  it('is heard below our business, with what can never be corrected later', () => {
    expect(hear()).toMatchObject({ managerId: '2001', accountId: null, objectIds: [] });
    for (const timeZone of ['America/Los_Angeles', 'America/Chicago', 'America/New_York']) {
      for (const currency of ['EUR', 'JPY', 'USD']) {
        const other = call('manager.createAccount', { input: { timeZone, currency } });
        expect(other.hear().input).toMatchObject({ timeZone, currency });
      }
    }
  });
  it('tells who pays: nobody, our credit line without a name, or a group', () => {
    const billing = (billingId: string | null) =>
      call('manager.createAccount', { input: { billingId } }).hear().input;
    expect(billing(null)).toHaveProperty('billingId', null);
    expect(billing('credit-line')).not.toHaveProperty('billingId');
    expect(billing('group:8001')).toHaveProperty('billingId', 'group:8001');
  });
  it.each<[string, RegExp, Record<string, unknown>]>([
    ['a Page behind it, which nobody can change again', /end_advertiser/, { end_advertiser: '1' }],
    ['nobody behind it', /end_advertiser/, { end_advertiser: 'NONE' }],
    [
      'nothing said of who is behind it',
      /end_advertiser is missing/,
      { end_advertiser: undefined },
    ],
    ['an agency', /media_agency/, { media_agency: '3001' }],
    ['a partner', /partner/, { partner: 'UNFOUND' }],
    ['a name without its marker', /marker/, { name: 'Example Plumbing' }],
    ['a currency nobody knows', /unit of XXX/, { currency: 'XXX' }],
    ['a zone the speaker does not know', /timezone_id is 999/, { timezone_id: 999 }],
    ['a zone as text', /timezone_id is no number/, { timezone_id: '7' }],
    ['the name of a zone', /timezone_id/, { timezone_id: 'America/New_York' }],
    ['an invoice that is none', /invoice/, { invoice: false }],
    ['a group without an invoice', /invoice/, { invoice_group_id: '8001' }],
    ['a group that is no id', /no id/, { invoice: true, invoice_group_id: 'group:8001' }],
    ['a member Meta does not have', /country is not known/, { country: 'US' }],
  ])('is refused with %s', (_what, why, change) => {
    expect(() => hear(withBody(request, change))).toThrow(why);
  });
  it('is refused below an ad account, and with a key that Meta ignores here', () => {
    expect(() => hear(withUrl(request, '/2001/', '/act_2001/'))).toThrow('nothing is known');
    const headers = { ...request.headers, 'x-client-idempotent-key': 'd1' };
    expect(() => hear({ ...request, headers })).toThrow('x-client-idempotent-key');
  });
});

describe('the accounts of our business', () => {
  const account = {
    ...{ accountId: '1002', managerId: '2001', name: 'Example Roofing [a1b2c3d4e5f6]' },
    ...{ currency: 'USD', timeZone: 'America/New_York', usable: true, payable: null, cap: null },
  };
  it('are all said, and the wire keeps the one with the marker', () => {
    const wanted = { ...account, accountId: '1001', name: 'Example Plumbing [k3x9m2p7q4wd]' };
    const { body, read } = good('manager.findAccounts', {
      ...{ items: [account, wanted], nextCursor: 'Qg' },
    });
    expect(body.data).toHaveLength(2);
    expect(body.paging.next).toContain('/2001/owned_ad_accounts?');
    expect(read).toEqual({ items: [wanted], nextCursor: 'Qg' });
  });
  it('are only those below it', () => {
    const items = [{ ...account, managerId: '2002' }];
    expect(() => good('manager.findAccounts', { items, nextCursor: null })).toThrow(
      '1002 below another business',
    );
  });
  it('are refused with fewer fields or a search whose meaning no page tells', () => {
    const { request, hear } = call('manager.findAccounts');
    expect(() => hear(withUrl(request, '%2Cspend_cap', ''))).toThrow('fields');
    expect(() => hear(withUrl(request, 'limit', 'search_query=x&limit'))).toThrow('search_query');
  });
});

describe('the Page of a customer', () => {
  const ids = (count: number) => Array.from({ length: count }, (_, n) => String(880_000 + n));
  const state = (granted: string[], asked: string[]) =>
    // The word `none` is not looked at: the request does not say which Page is meant.
    good(
      'manager.identityState',
      { state: 'none' },
      { look: { clientPages: () => ({ granted, asked }) } },
    );

  it.each<[string, string[], string[], object]>([
    ['neither had nor asked for', [], [], { state: 'none' }],
    ['not among others', ids(3), ids(3), { state: 'none' }],
    ['the last of 100', [...ids(99), '3001'], [], { state: 'granted' }],
    ['asked for, the last of 100', ids(100), [...ids(99), '3001'], { state: 'pending' }],
    ['both had and asked for', ['3001'], ['3001'], { state: 'granted' }],
    ['not among exactly 100', ids(100), ids(100), { state: 'none' }],
    ['number 101', [...ids(100), '3001'], [], { code: 'list_truncated' }],
    ['asked for, number 101', [], [...ids(100), '3001'], { code: 'list_truncated' }],
    ['asked for, behind a list that goes on', ids(101), ['3001'], { state: 'pending' }],
  ])('%s', (_what, granted, asked, wanted) => {
    const { body, read } = state(granted, asked);
    expect(read).toMatchObject(wanted);
    expect(body.client_pages?.data ?? []).toHaveLength(Math.min(100, granted.length));
    expect(body.pending_client_pages.data).toHaveLength(Math.min(100, asked.length));
    const goesOn = [body.client_pages, body.pending_client_pages].map((one) => !!one?.paging?.next);
    expect(goesOn).toEqual([granted.length > 100, asked.length > 100]);
  });
  it('a request that waits has an id of its own beside the Page', () => {
    const [entry] = state([], ['3001']).body.pending_client_pages.data;
    expect(entry.page.id).toBe('3001');
    expect(entry.id).not.toBe('3001');
  });
  it('cannot be said when nobody knows the Pages', () => {
    const look = { clientPages: () => null };
    expect(() => good('manager.identityState', { state: 'none' }, { look })).toThrow('the Pages');
  });
  it('the state is asked with both lists, each with its limit', () => {
    const { request, hear } = call('manager.identityState');
    expect(hear()).toMatchObject({ managerId: '2001', accountId: null, objectIds: [], input: {} });
    for (const [what, by] of [
      [/%2Cpending.*?\)/, ''],
      ['limit(100)', 'limit(25)'],
      ['%7Bid%7D', ''],
    ] as const) {
      expect(() => hear(withUrl(request, what, by))).toThrow('nothing is known');
    }
  });
  it('is asked for: at once when we have it, else its owner must agree', () => {
    const status = (granted: string[]) =>
      good(
        'manager.requestIdentity',
        { ok: true },
        { look: { clientPages: () => ({ granted, asked: [] }) } },
      ).body.access_status;
    expect(status(['3001'])).toBe('CONFIRMED');
    expect(status(['3002'])).toBe('PENDING');
  });
  it.each<[string, RegExp, Record<string, unknown>]>([
    ['fewer tasks', /permitted_tasks/, { permitted_tasks: ['ADVERTISE'] }],
    ['more tasks', /permitted_tasks/, { permitted_tasks: ['ADVERTISE', 'ANALYZE', 'MANAGE'] }],
    ['no tasks', /permitted_tasks/, { permitted_tasks: [] }],
    ['an id that is none', /no id/, { page_id: '03001' }],
    ['a number as id', /no text/, { page_id: 3001 }],
  ])('is not asked for with %s', (_what, why, change) => {
    const { request, hear } = call('manager.requestIdentity');
    expect(() => hear(withBody(request, change))).toThrow(why);
  });
});

describe('the two names on ads in Europe', () => {
  const [payor, beneficiary] = ['default_dsa_payor', 'default_dsa_beneficiary'];
  it.each<[string, RegExp, Record<string, unknown>]>([
    ['one name alone', /beneficiary is missing/, { [beneficiary]: undefined }],
    ['the other alone', /payor is missing/, { [payor]: undefined }],
    ['two empty names, which would delete both', /no text/, { [payor]: '', [beneficiary]: '' }],
    ['one empty name', /beneficiary is no text/, { [beneficiary]: '' }],
    ['a name of spaces', /payor is no text/, { [payor]: '  ' }],
    ['a name that is null', /payor is no text/, { [payor]: null }],
    ['a name too long', /513 characters/, { [payor]: 'x'.repeat(513) }],
    ['a limit beside them', /not known/, { spend_cap: '10.00' }],
  ])('are refused with %s', (_what, why, change) => {
    const { request, hear } = call('setDsaDefaults');
    expect(() => hear(withBody(request, change))).toThrow(why);
  });
  it('are read with both fields, and the id is always there', () => {
    const { request, hear } = call('readDsaDefaults');
    expect(() => hear(withUrl(request, '%2Cdefault_dsa_beneficiary', ''))).toThrow('nothing is');
    const none = { payor: null, beneficiary: null };
    expect(good('readDsaDefaults', none)).toEqual({ body: { id: 'act_1001' }, read: none });
  });
});

describe('Instagram', () => {
  it('a hidden account is read by its id alone and made without a member', () => {
    const read = call('readPageInstagram');
    expect(read.hear()).toMatchObject({ accountId: null, objectIds: ['3001'] });
    expect(() => read.hear(withUrl(read.request, 'fields=id', 'fields=username'))).toThrow('field');
    const make = call('createPageInstagram');
    expect(() => make.hear(withBody(make.request, { name: 'x' }))).toThrow('name is not known');
    expect(() => make.hear(withUrl(make.request, '/3001/', '/act_1001/'))).toThrow('no id');
  });

  const { request, hear } = call('createAdOnInstagram');
  const body = JSON.parse(String(request.body));
  const { instagram_user_id: _account, ...story } = body.creative.object_story_spec;
  const creative = (change: object, spec: object = body.creative.object_story_spec) =>
    withBody(request, { creative: { ...body.creative, object_story_spec: spec, ...change } });

  it('an ad without the member is any ad, heard the same but for the account', () => {
    const plain = hear(creative({}, story));
    const { instagramUserId, ...input } = hear().input as Record<string, Json>;
    expect(plain).toEqual({ ...hear(), operation: 'createAd', input });
    expect(instagramUserId).toBe('17841400000000001');
  });
  it.each<[string, RegExp, () => WireRequest]>([
    [
      'an account that is no id',
      /no id/,
      () => creative({}, { ...story, instagram_user_id: 'me' }),
    ],
    [
      'an account that is null',
      /no text/,
      () => creative({}, { ...story, instagram_user_id: null }),
    ],
    ['the old name', /not known/, () => creative({}, { ...story, instagram_actor_id: '1784' })],
    ['no Page', /page_id/, () => creative({}, { ...body.creative.object_story_spec, page_id: '' })],
    ['the shop left on', /destination_spec/, () => creative({ destination_spec: undefined })],
    [
      'no key',
      /key is malformed/,
      () => ({
        ...request,
        headers: { ...request.headers, 'x-client-idempotent-key': '' },
      }),
    ],
    ['another edge', /outside an ad/, () => withUrl(request, '/ads?', '/adcreatives?')],
  ])('an ad with %s is refused, as without the account', (_what, why, changed) => {
    expect(() => hear(changed())).toThrow(why);
  });
});

describe('spending by country', () => {
  const { request, hear } = call('readSpendByCountry');
  it.each<[string, RegExp, string | RegExp, string]>([
    ['another breakdown', /breakdowns is region/, 'breakdowns=country', 'breakdowns=region'],
    ['two breakdowns', /breakdowns is age,country/, 'breakdowns=', 'breakdowns=age%2C'],
    ['another level', /level is campaign/, 'level=account', 'level=campaign'],
    ['days put together', /not one day/, 'time_increment=1', 'time_increment=7'],
    ['one field less', /fields/, 'account_id%2C', ''],
    ['one field more', /fields/, '%2Cspend', '%2Cspend%2Creach'],
    ['a filter', /filtering is not known/, 'limit', 'filtering=%5B%5D&limit'],
    ['a preset beside the days', /date_preset is not known/, 'limit', 'date_preset=today&limit'],
    ['the days turned round', /since is after until/, '2026-12-01', '2026-12-09'],
    ['a day that no month has', /no day/, '2026-12-07', '2026-12-32'],
    ['a campaign in the place of the account', /figures of 4001/, 'act_1001', '4001'],
  ])('is refused with %s', (_what, why, what, by) => {
    expect(() => hear(withUrl(request, what, by))).toThrow(why);
  });
  it('without a breakdown is no request for figures either', () => {
    expect(() => hear(withUrl(request, 'breakdowns=country&', ''))).toThrow('is missing');
  });

  const row = { country: 'US', day: '2026-12-01', spendMinor: 1234, known: false };
  const said = (...items: object[]) =>
    good('readSpendByCountry', { items: items as Json[], nextCursor: null });
  it('a row whose country nobody knows has no such member', () => {
    const { body, read } = said(row, { ...row, country: null, spendMinor: 7 });
    expect(body.data[0]).toEqual({
      ...{ account_id: '1001', spend: '12.34', country: 'US' },
      ...{ date_start: '2026-12-01', date_stop: '2026-12-01' },
    });
    expect(body.data[1]).not.toHaveProperty('country');
    expect(read).toMatchObject({ items: [row, { country: null, spendMinor: 7 }] });
  });
  it.each([
    ['a day that was not asked for', { day: '2026-12-08' }],
    ['a country in small letters', { country: 'us' }],
    ['less than nothing', { spendMinor: -1 }],
  ])('cannot say %s', (_what, change) => {
    expect(() => said({ ...row, ...change })).toThrow('no way to say');
  });
});
