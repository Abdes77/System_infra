// @vitest-environment node
// The speaker of Meta against the wire's fixtures (Q41.1504), and the proof that its check finds faults.
import { readdirSync, readFileSync } from 'node:fs';
import type { WireAnswer, WireObject, WireRequest, WireResponse } from '@erp/ads-wire-meta';
import { describe, expect, it } from 'vitest';
import { type AnyOperation, allOperations } from './fixtures.ts';
import {
  type Heard,
  type Json,
  type Look,
  metaSpeaker,
  refusalOf,
  type Speaker,
} from './speaker.ts';
import { checkSpeaker, dayBegins, lookOf, UNHEARD } from './speaker-check.ts';

const ctx = {
  accountId: '1001',
  managerId: null,
  currency: 'USD',
  currencyDigits: 2,
  timeZone: 'America/New_York',
  identityId: '3001',
  now: '2026-12-22T12:00:00.000Z',
};
const operationOf = (name: string): AnyOperation => {
  const found = allOperations.get(name);
  if (!found) throw new Error(`${name} is no operation`);
  return found;
};
const only = (...names: string[]) => new Map(names.map((name) => [name, operationOf(name)]));
const build = (name: string, input: Record<string, unknown>) => operationOf(name).build(ctx, input);
const hear = (request: WireRequest, look: Look = lookOf(ctx)) =>
  metaSpeaker(look).hear(request, { asPage: null });
const jsonOf = ({ body }: WireResponse) => JSON.parse(new TextDecoder().decode(body));

describe('the speaker of Meta', () => {
  const names = [...allOperations.keys()];

  it('speaks all 37 operations', () => {
    expect(names).toHaveLength(37);
  });
  it.each(names)('%s passes the check', (name) => {
    expect(checkSpeaker(metaSpeaker, only(name))).toEqual([]);
  });
});

/** The speaker, with its good answers changed. */
const saying =
  (change: (body: Record<string, Json>) => Record<string, Json>) =>
  (look: Look): Speaker => {
    const real = metaSpeaker(look);
    return {
      ...real,
      say(heard, result) {
        const response = real.say(heard, result);
        const body = JSON.stringify(result.ok ? change(jsonOf(response)) : jsonOf(response));
        return { ...response, body: new TextEncoder().encode(body) };
      },
    };
  };
const hearing =
  (change: (heard: Heard) => Heard) =>
  (look: Look): Speaker => {
    const real = metaSpeaker(look);
    return { ...real, hear: (request, at) => change(real.hear(request, at)) };
  };

describe('the check finds a speaker that', () => {
  it('renames a member', () => {
    const speaker = saying(({ currency, ...body }) => ({ ...body, currency_code: currency ?? '' }));
    const found = checkSpeaker(speaker, only('getAccount')).join('\n');
    expect(found).toContain('says .currency_code, which no recorded answer has');
    expect(found).toContain('leaves out .currency, which every such recorded answer has');
  });
  it('says a number as text, or a text as number', () => {
    const text = saying((body) => ({ ...body, account_status: String(body.account_status) }));
    expect(checkSpeaker(text, only('getAccount')).join('\n')).toContain(
      'says .account_status as string, recorded as number',
    );
    const number = saying((body) => ({ ...body, spend_cap: Number(body.spend_cap) }));
    expect(checkSpeaker(number, only('getAccount')).join('\n')).toContain(
      'says .spend_cap as number, recorded as string',
    );
  });
  it('drops paging.next', () => {
    const speaker = saying((body) => {
      const { next: _next, ...paging } = body.paging as Record<string, Json>;
      return { ...body, paging };
    });
    for (const name of ['listAccounts', 'listIdentities', 'listObjects', 'findByMarker']) {
      expect(checkSpeaker(speaker, only(name)).join('\n')).toMatch(/answer.*: the wire reads/);
    }
  });
  it('says an amount in a wrong unit, or an error in a form of its own', () => {
    const unit = saying((body) => ({ ...body, spend_cap: `${body.spend_cap}00` }));
    expect(checkSpeaker(unit, only('getAccount'))).toHaveLength(2);
    const plain = (look: Look): Speaker => ({
      ...metaSpeaker(look),
      say: (_heard, { ok }) => ({
        status: 400,
        headers: {},
        body: new TextEncoder().encode(ok ? '{}' : '{"error":{"code":"200"}}'),
      }),
    });
    const found = checkSpeaker(plain, only('getAccount')).join('\n');
    expect(found).toContain('error.json: says .error.code as string, recorded as number');
    expect(found).toContain('error.json: leaves out .error.message');
  });
  it('says an error with another status, or a wait in another unit or form', () => {
    const answering =
      (change: (response: WireResponse) => WireResponse) =>
      (look: Look): Speaker => {
        const real = metaSpeaker(look);
        return { ...real, say: (heard, result) => change(real.say(heard, result)) };
      };
    const status = answering((response) => ({ ...response, status: 403 }));
    expect(checkSpeaker(status, only('getAccount')).join('\n')).toContain(
      'error.json: is said with status 403, recorded with 400',
    );
    const usage = (from: string, to: string) =>
      answering(({ headers, ...response }) => {
        const said = headers['x-business-use-case-usage']?.replaceAll(from, to);
        return { ...response, headers: said ? { 'x-business-use-case-usage': said } : headers };
      });
    const seconds = checkSpeaker(usage('access":19', 'access":1140'), only('listObjects'));
    expect(seconds.join('\n')).toContain('the wire reads the retryAfterMs');
    const form = checkSpeaker(usage('"call_count"', '"calls"'), only('listObjects')).join('\n');
    expect(form).toContain('in the header of the wait says [][].calls');
    expect(form).toContain('in the header of the wait leaves out');
  });
  it('hears another business, although its id stands in the input', () => {
    // 3001 is the Page of the customer in `build-billing-none.json`.
    const page = hearing((heard) => ({ ...heard, managerId: '3001' }));
    expect(checkSpeaker(page, only('manager.createAccount')).join('\n')).toContain(
      'the business is heard as 3001, not as 2001',
    );
    const none = hearing((heard) => ({ ...heard, managerId: '1001' }));
    expect(checkSpeaker(none, only('getAccount')).join('\n')).toContain(
      'the business is heard as 1001, not as null',
    );
  });
  it('hears another account or an id that nobody named', () => {
    const account = hearing((heard) => ({ ...heard, accountId: '1002' }));
    expect(checkSpeaker(account, only('getAccount')).join('\n')).toContain(
      'the account is heard as',
    );
    const none = hearing((heard) => ({ ...heard, accountId: null }));
    expect(checkSpeaker(none, only('getAccount')).join('\n')).toContain('the account is heard as');
    const other = hearing((heard) => ({ ...heard, objectIds: ['4999'] }));
    expect(checkSpeaker(other, only('getObject')).join('\n')).toContain('the id 4999 is heard');
  });
});

describe('the check finds an entry of unheard.json', () => {
  const look = (unheard: Record<string, string[]>, speaker = metaSpeaker) =>
    checkSpeaker(speaker, only('listObjects'), { unheard }).join('\n');

  it('that stands in the request, for all fixtures or for one', () => {
    const says = '"parentId" of listObjects in unheard.json does stand in the request';
    expect(look({ listObjects: ['parentId'] })).toContain(says);
    expect(look({ 'listObjects/build-parent.json': ['parentId'] })).toContain('does stand in');
  });
  it('that stands in the request, although the speaker keeps quiet about it as well', () => {
    const quiet = hearing((heard) => {
      const { parentId: _parentId, ...input } = heard.input as Record<string, Json>;
      return { ...heard, input };
    });
    const found = look({ listObjects: ['parentId'] }, quiet);
    expect(found).toContain('build-parent.json: "parentId" of listObjects');
    // Where there is no parent, nothing is sent and nothing heard.
    expect(found).not.toContain('build-campaign.json');
  });
  it('that stands in the request as a list', () => {
    const deaf = (): Speaker => ({
      ...metaSpeaker(lookOf(ctx)),
      hear: () => ({
        operation: 'setEndDay',
        accountId: null,
        managerId: null,
        asPage: null,
        objectIds: [],
        input: {},
      }),
    });
    const unheard = { setEndDay: ['adGroupIds'] };
    expect(checkSpeaker(deaf, only('setEndDay'), { unheard }).join('\n')).toContain(
      '"adGroupIds" of setEndDay in unheard.json does stand in the request',
    );
  });
  it('that is missing, or names nothing', () => {
    expect(checkSpeaker(metaSpeaker, only('getObject'), { unheard: {} }).join('\n')).toContain(
      '"parentId" is heard as nothing, not as "4001"',
    );
    expect(look({ listObjects: ['marker'] })).toContain('names "marker" for nothing');
    expect(look({ ...UNHEARD, listObject: ['kind'] })).toContain('listObject: is no operation');
  });
  it('and a line of HEARD_AS that changes nothing', () => {
    const heardAs = {
      getAccount: [{ reason: 'none', heard: (input: Readonly<Record<string, Json>>) => input }],
    };
    expect(checkSpeaker(metaSpeaker, only('getAccount'), { heardAs })).toEqual([
      'getAccount: HEARD_AS changes no fixture of it: none',
    ]);
  });
  it('and a line of HEARD_AS that leaves out what does stand in the request', () => {
    const reason = 'the link is not sent';
    const heard = ({ url: _url, ...input }: Readonly<Record<string, Json>>) => input;
    const heardAs = { uploadVideo: [{ reason, heard }] };
    expect(checkSpeaker(metaSpeaker, only('uploadVideo'), { heardAs }).join('\n')).toContain(
      '"url", which HEARD_AS leaves out, does stand in the request',
    );
  });
});

describe('the check finds a wire that', () => {
  const faulty = (name: string, change: (real: AnyOperation) => Partial<AnyOperation>) => {
    const real = operationOf(name);
    return checkSpeaker(metaSpeaker, new Map([[name, { ...real, ...change(real) }]])).join('\n');
  };

  it('asks for a member of another name', () => {
    const found = faulty('listObjects', ({ build }) => ({
      build(at, input) {
        const request = build(at, input);
        return { ...request, url: request.url.replace('daily_budget', 'day_budget') };
      },
    }));
    expect(found).toContain('build-campaign.json: is not heard');
  });
  it('swaps an id', () => {
    const parent = faulty('getObject', ({ build }) => ({
      build: (at, input) => build(at, { ...input, id: input.parentId ?? input.id }),
    }));
    expect(parent).toContain('"id" is heard as "4001", not as "5001"');
    const account = faulty('getAccount', ({ build }) => ({
      build: (at, input) => build({ ...at, accountId: '1002' }, input),
    }));
    expect(account).toContain('the account is heard as 1002, not as 1001');
  });
  it('reads an amount in a wrong unit, or forgets the next page', () => {
    const unit = faulty('listObjects', ({ parse }) => ({
      parse: (at, input, response) => parse({ ...at, currency: 'USD' }, input, response),
    }));
    expect(unit).toContain('answer-budget-whole-unit.json: the wire reads');
    const page = faulty('listObjects', ({ parse }) => ({
      parse(at, input, response) {
        const answer = parse(at, input, response) as WireAnswer<object>;
        return answer.ok ? { ok: true, value: { ...answer.value, nextCursor: null } } : answer;
      },
    }));
    expect(page).toContain('answer-campaign.json: the wire reads');
  });
});

const list = { kind: 'campaign', parentId: null, cursor: 'Qg' };
const good = build('listObjects', list);
const marked = build('findByMarker', { ...list, marker: 'k3x9m2p7q4wd' });
const one = build('getObject', { kind: 'ad', id: '6001', parentId: '5001' });
const places = build('findTargets', { query: 'Orlando', kind: 'place', country: 'US' });
const at = (from: WireRequest, what: string | RegExp, by: string): WireRequest => {
  const url = from.url.replace(what, by);
  if (url === from.url) throw new Error(`${what} is not in the address`);
  return { ...from, url };
};
const written = (body: string): WireRequest => ({
  ...at(good, /\?.*&appsecret/, '?appsecret'),
  method: 'POST',
  headers: { ...good.headers, 'content-type': 'application/json' },
  body,
});

describe('a request that Meta would refuse', () => {
  it.each<[string, RegExp, WireRequest]>([
    ['another host', /host/, at(good, 'graph.facebook', 'graph-video.facebook')],
    ['a host that only begins alike', /host/, at(good, '.com/', '.com.example.com/')],
    ['no https', /host/, at(good, 'https', 'http')],
    ['a user name in the address', /host/, at(good, '//', '//me@')],
    ['a way back in the address', /host/, at(good, '/act_1001', '/me/../act_1001')],
    ['an address that is none', /cannot be read/, { ...good, url: 'act_1001' }],
    ['another version', /version/, at(good, 'v27.0', 'v26.0')],
    ['no version', /version/, at(good, '/v27.0', '')],
    ['a slash at the end', /path/, at(good, '/campaigns', '/campaigns/')],
    ['another method', /method/, { ...good, method: 'DELETE' }],
    ['a method that changes', /nothing is known/, { ...good, method: 'POST' }],
    ['another edge', /nothing is known/, at(good, '/campaigns', '/adcampaigns')],
    ['an unknown member', /locale is not known/, at(good, 'limit', 'locale=en_US&limit')],
    ['several ids', /ids is not known/, at(good, 'limit', 'ids=4001&limit')],
    ['a member twice', /twice/, at(good, 'limit', 'after=QQ&limit')],
    ['an empty member', /empty/, at(good, 'after=Qg', 'after=')],
    ['a limit that is no number', /limit/, at(good, /limit=\d+/, 'limit=all')],
    ['no fields', /fields is missing/, at(good, /fields=[^&]*&/, '')],
    ['a field left out', /fields/, at(good, '%2Cdaily_budget', '')],
    ['an unknown field', /fields/, at(good, 'fields=', 'fields=access_token%2C')],
    ['a field left out of one object', /nothing is known/, at(one, '%2Cadset_id', '')],
    ['a list on one object', /limit is not known/, at(one, '&', '&limit=5&')],
    ['campaigns below a campaign', /below it/, at(good, 'act_1001', '4001')],
    ['no proof', /missing/, at(good, /&appsecret_proof=.*/, '')],
    ['a proof in clear', /in clear/, at(good, /\{\{.*\}\}/, 'ab'.repeat(32))],
    ['a token in the address', /in clear/, at(good, 'after=Qg', `after=EAAB${'x'.repeat(30)}`)],
    ['a token as a member', /access_token/, at(good, 'after=Qg', 'access_token=x')],
    ['a token in clear', /in clear/, { ...good, headers: { authorization: 'Bearer abc' } }],
    ['no token', /missing/, { ...good, headers: {} }],
    ['a secret in a wrong place', /secret/, at(good, 'after=Qg', 'after={{secret:clientId}}')],
    ['a list of secrets that is wrong', /secrets/, { ...good, secrets: ['oauthAccessToken'] }],
    ['a header nobody knows', /x-other/, { ...good, headers: { ...good.headers, 'X-Other': '1' } }],
    ['a body where it reads', /body/, { ...good, body: '{}' }],
    ['a body that is no JSON', /no JSON/, written('daily_budget=2000')],
    ['a body that is a list', /no JSON object/, written('[]')],
    ['a token in the body', /in clear/, written('{"access_token":"x"}')],
    ['a body without its type', /content type/, { ...written('{}'), headers: good.headers }],
    ['an id with a zero in front', /no id/, at(one, '/6001', '/06001')],
    ['an account with a zero in front', /no id/, at(good, 'act_1001', 'act_01001')],
    ['a parent with a zero in front', /no id/, at(good, 'act_1001/campaigns', '04001/ads')],
    ['deleted ones in the filter', /DELETED/, at(marked, 'ARCHIVED', 'DELETED')],
    ['a filter without archived ones', /DELETED/, at(marked, '%2C%22ARCHIVED%22', '')],
    [
      'a filter that is no list',
      /no JSON/,
      at(marked, /effective_status=[^&]*/, 'effective_status=A'),
    ],
    ['a search for something else', /type/, at(places, 'adgeolocation', 'adlocale')],
    ['fewer kinds of place', /location_types/, at(places, '%2C%22zip%22', '')],
    ['a country in small letters', /country_code/, at(places, '=US', '=us')],
    ['a search without a text', /q is missing/, at(places, 'q=Orlando&', '')],
  ])('%s', (_what, why, request) => {
    expect(() => hear(request)).toThrow(why);
  });

  it('is told from one it takes, in any order of the members', () => {
    const { searchParams } = new URL(good.url);
    const turned = [...searchParams].reverse().map(([name, value]) => `${name}=${value}`);
    const other = { ...good, url: `${good.url.split('?')[0]}?${turned.join('&')}` };
    expect(hear(other)).toEqual(hear(good));
    expect(hear(good)).toEqual({
      operation: 'listObjects',
      accountId: '1001',
      managerId: null,
      asPage: null,
      objectIds: [],
      input: list,
    });
  });
});

describe('what is heard and said besides the fixtures', () => {
  const nobody: Look = { account: () => null, owner: () => null, pageOf: () => null };

  it('whose object it is comes from the look alone, and whose token from the fake', () => {
    expect(hear(one)).toMatchObject({ accountId: '1001', objectIds: ['6001'] });
    expect(hear(one, nobody)).toMatchObject({ accountId: null, objectIds: ['6001'] });
    const heard = metaSpeaker(nobody).hear(one, { asPage: '3001' });
    expect(heard.asPage).toBe('3001');
    expect(refusalOf(heard, nobody)).toBeNull();
  });

  /** Says an error for the campaign 4999 and gives the wire's reading of it. */
  const failed = (code: string) => {
    const input = { kind: 'campaign', id: '4999', parentId: null };
    const heard = hear(build('getObject', input));
    const response = metaSpeaker(lookOf(ctx)).say(heard, { ok: false, code });
    return { response, answer: operationOf('getObject').parse(ctx, input, response) };
  };
  it.each([
    ['100/33', 400, [100, 33]],
    ['803', 400, [803, undefined]],
    ['190', 401, [190, undefined]],
    ['190/492', 401, [190, 492]],
    ['account_limit', 400, [3979, undefined]],
    ['1487901', 400, [1487901, undefined]],
  ])('the code %s is said with status %i, as Meta writes it', (code, status, numbers) => {
    const { response, answer } = failed(code);
    expect(response.status).toBe(status);
    const { error } = jsonOf(response);
    expect([error.code, error.error_subcode]).toEqual(numbers);
    if (code === '803') expect(answer).toEqual({ ok: true, value: null });
    else expect(answer).toMatchObject({ ok: false, error: { code } });
  });
  it('http_500 has no error of Meta in it, and a word that is no code is not said', () => {
    const { response, answer } = failed('http_500');
    expect(response).toMatchObject({ status: 500, body: new Uint8Array() });
    expect(answer).toMatchObject({ ok: false, error: { code: 'http_500', outcome: 'unknown' } });
    // `unreadable` is a word of the wire too, but it can be said: a success without its proof.
    for (const word of ['list_truncated', 'dsa_unclear', '']) {
      expect(() => failed(word)).toThrow('no way to say');
    }
  });
  it('unreadable is a success that does not say what it should', () => {
    const { response, answer } = failed('unreadable');
    expect(response.status).toBe(200);
    expect(jsonOf(response)).toEqual({});
    expect(answer).toMatchObject({ ok: false, error: { code: 'unreadable', outcome: 'unknown' } });
  });
  it.each([
    ['Pacific/Auckland', '2027-04-04', '2027-04-03T11:00:00.000Z'],
    ['Pacific/Auckland', '2027-04-05', '2027-04-04T12:00:00.000Z'],
    ['Pacific/Auckland', '2027-09-26', '2027-09-25T12:00:00.000Z'],
    ['America/New_York', '2027-03-14', '2027-03-14T05:00:00.000Z'],
    // The clock goes from midnight to one, so the day begins then; in spring it goes back at midnight.
    ['America/Santiago', '2027-09-05', '2027-09-05T04:00:00.000Z'],
    ['America/Santiago', '2027-04-04', '2027-04-04T04:00:00.000Z'],
  ])('the leads of a day in %s, %s, begin at %s, for the check as for the wire', (...row) => {
    const [timeZone, from, begins] = row;
    expect(new Date(dayBegins(from, timeZone)).toISOString()).toBe(begins);
    const input = { formId: '9001', from, cursor: null };
    const { build: buildLeads } = operationOf('listLeads');
    expect(hear(buildLeads({ ...ctx, timeZone }, input)).input).toMatchObject({ from: begins });
  });

  const object: WireObject = {
    kind: 'ad_group',
    id: '5001',
    parentId: '4001',
    name: 'Spring',
    status: 'active',
    review: 'unknown',
    reviewReasons: [],
    dailyMinor: null,
    lifetimeMinor: null,
    sharedBudgetId: null,
    endDay: null,
    finalUrl: null,
  };
  /** Says one page of objects in a list and gives Meta's words and the wire's reading. */
  const listed = (
    items: WireObject[],
    more: { operation?: string; currency?: string; digits?: number; timeZone?: string } = {},
  ) => {
    const { operation = 'listObjects', currency = 'USD', digits = 2, timeZone = 'UTC' } = more;
    const where = { ...ctx, currency, currencyDigits: digits, timeZone };
    const input = { kind: items[0]?.kind ?? 'ad', parentId: null, cursor: null, marker: 'Spring' };
    const speaker = metaSpeaker(lookOf(where));
    const heard = speaker.hear(operationOf(operation).build(where, input), { asPage: null });
    const value = { items, nextCursor: null } as unknown as Json;
    const response = speaker.say(heard, { ok: true, value });
    const answer = operationOf(operation).parse(where, input, response);
    return { body: jsonOf(response), read: answer.ok ? answer.value : answer.error };
  };

  it.each([
    ['USD', 2, 150_050, '150050'],
    ['JPY', 0, 1_500, '1500'],
    ['TWD', 2, 150_050, '1500'],
    ['BHD', 3, 1_505, '150'],
  ])(
    'an amount in %s goes out in the unit of Meta, rounded down',
    (currency, digits, minor, said) => {
      const { body } = listed([{ ...object, dailyMinor: minor }], { currency, digits });
      expect(body.data[0].daily_budget).toBe(said);
    },
  );
  it.each([
    ['America/New_York', '2027-01-31', '2027-01-31T23:59:59-0500'],
    ['America/New_York', '2027-03-14', '2027-03-14T23:59:59-0400'],
    ['Europe/Berlin', '2027-10-31', '2027-10-31T23:59:59+0100'],
    // The clock goes back at midnight, so this second comes twice.
    ['America/Santiago', '2027-04-03', '2027-04-03T23:59:59-0400'],
    ['Asia/Kolkata', '2027-02-28', '2027-02-28T23:59:59+0530'],
    ['UTC', '2027-02-28', '2027-02-28T23:59:59+0000'],
  ])('an end in %s on %s is %s, and the wire reads the same day', (timeZone, endDay, said) => {
    const { body, read } = listed([{ ...object, endDay }], { timeZone });
    expect(body.data[0].end_time).toBe(said);
    expect(read).toMatchObject({ items: [{ endDay }] });
  });
  it.each(['campaign', 'ad_group', 'ad'] as const)('each review of a %s reads the same', (kind) => {
    const parentId = kind === 'campaign' ? null : '4001';
    const reasons: Record<string, string[]> = { limited: ['AD: The summary: The text.'] };
    if (kind === 'ad') reasons.rejected = ['Reason: The text.'];
    for (const review of ['approved', 'pending', 'unknown', ...Object.keys(reasons)]) {
      const reviewReasons = reasons[review] ?? [];
      const item = { ...object, kind, parentId, review, reviewReasons } as WireObject;
      expect(listed([item]).read, review).toEqual({ items: [item], nextCursor: null });
    }
  });
  it('a list leaves out what is gone, a search by marker shows it as archived', () => {
    const gone = { ...object, status: 'removed' as const };
    expect(listed([gone])).toEqual({ body: { data: [] }, read: { items: [], nextCursor: null } });
    const { body, read } = listed([gone], { operation: 'findByMarker' });
    expect(body.data[0]).toMatchObject({ status: 'ARCHIVED', effective_status: 'ARCHIVED' });
    expect(read).toEqual({ items: [gone], nextCursor: null });
  });
  it.each<[string, Partial<WireObject>]>([
    ['a shared budget', { sharedBudgetId: '1' }],
    ['a link of an ad set', { finalUrl: 'https://example.com/' }],
    ['an ad set without a campaign', { parentId: null }],
    ['an ad set rejected in review', { review: 'rejected' }],
    ['an id with a zero in front', { id: '05001' }],
    ['less than nothing', { dailyMinor: -1 }],
    ['a day that no month has', { endDay: '2027-02-30' }],
  ])('%s cannot be said', (_what, change) => {
    expect(() => listed([{ ...object, ...change }])).toThrow('no way to say');
  });
});

describe('the speaker shares no code with the wire', () => {
  const STATEMENT = /^\s*(?:import|export)\b(?:[^'";]*?\bfrom)?\s*['"]([^'"]+)['"]/gm;
  /** What lies beside a part, and what `speaker.ts` may take: `fixtures.ts` beside it holds the wire. */
  const BESIDE = /^\.\/[\w-]+\.ts$/;
  const PARTS = /^\.\/speaker\/[\w-]+\.ts$/;
  /** The modules a source takes values from that are not parts of the speaker. */
  const strangers = (text: string, own = BESIDE) => [
    ...[...text.matchAll(STATEMENT)]
      .filter(([, from = '']) => !own.test(from))
      .filter(([all]) => !/^\s*(?:import|export)\s+type\b/.test(all) || !/ads-wire-meta/.test(all))
      .map(([, from]) => from),
    ...[...text.matchAll(/\b(?:import|require)\s*\(\s*(.)/g)].map(() => 'a call'),
  ];

  it('its files take types from it, and nothing else from outside', () => {
    const files = readdirSync(new URL('./speaker/', import.meta.url)).map(
      (name) => `speaker/${name}`,
    );
    expect(files).toEqual(expect.arrayContaining(['speaker/reads.ts', 'speaker/request.ts']));
    let named = 0;
    for (const file of ['speaker.ts', ...files]) {
      const text = readFileSync(new URL(`./${file}`, import.meta.url), 'utf8');
      expect(strangers(text, file === 'speaker.ts' ? PARTS : BESIDE), file).toEqual([]);
      if (text.includes("from '@erp/ads-wire-meta'")) named += 1;
    }
    expect(named).toBeGreaterThan(0);
  });
  it.each([
    "import { wire } from '@erp/ads-wire-meta';",
    "import { type WireObject, wire } from '@erp/ads-wire-meta';",
    "import '@erp/ads-wire-meta';",
    "export { wire } from '@erp/ads-wire-meta';",
    "import {\n  toMeta,\n} from '../../../../../ads-wire-meta/src/money.ts';",
    "import { z } from 'zod';",
    "const { wire } = await import('@erp/ads-wire-meta');",
    "const { wire } = require('@erp/ads-wire-meta');",
  ])('would see %s', (text) => {
    expect(strangers(text)).toHaveLength(1);
  });
  it('would see the wire behind a file beside speaker.ts', () => {
    expect(strangers("import { allOperations } from './fixtures.ts';", PARTS)).toHaveLength(1);
  });
  it('lets a type through', () => {
    expect(strangers("import type { WireObject } from '@erp/ads-wire-meta';")).toEqual([]);
  });
});
