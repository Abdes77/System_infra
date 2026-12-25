// @vitest-environment node
// The lead id of Meta in the results of customers (`accounts.ts`, step TADF2S04i). The wire writes it as
// Meta's page shows it, a bare number of 15 to 17 digits, and JavaScript rounds the longer ones. The door
// reads such an id digit for digit at its one place, lets it out only when that very id is vouched
// for, and still does not read a long number anywhere else.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type WireResult, wire } from '../../../../ads-wire-meta/src/index.ts';
import { setEgressForTests } from '../../../src/adapters/egress.ts';
import {
  asksForPageToken,
  checkAccount,
  named,
} from '../../../src/advertising/transport/accounts.ts';
import { sendWire } from '../../../src/advertising/transport/index.ts';
import { setPaceScopeForTests } from '../../../src/advertising/transport/pacing.ts';
import {
  ADS_PLATFORMS,
  type BuiltAdsPlatform,
} from '../../../src/advertising/transport/platforms.ts';
import { staysInAccount } from '../../../src/advertising/transport/reach.ts';
import { onlyReduces } from '../../../src/advertising/transport/reduces.ts';
import { checkRequest } from '../../../src/advertising/transport/request.ts';
import type { WireRequest } from '../../../src/advertising/transport/wire-types.ts';
import {
  type AdsTenant,
  adsTenant,
  alarmsOf,
  inputFor,
  type Platforms,
  READS,
  rowOf,
  signIn,
  startPlatforms,
  stubAds,
} from './support.ts';

const ACCOUNT = READS.meta.externalId;
const DATASET = '7700001';
/** JavaScript reads both as 12345678901234568, so it writes the second back as it was. */
const LONG = '12345678901234567';
const TWIN = '12345678901234568';
const SHORT = '123456789012345';

/** The request the wire builds for these leads, one result each. */
function results(...leads: string[]): WireRequest {
  const build = wire.operations.sendResults?.build;
  if (build === undefined) throw new Error('the wire sends no results');
  const context = {
    accountId: ACCOUNT,
    managerId: null,
    currency: 'USD',
    currencyDigits: 2,
    timeZone: 'America/New_York',
    identityId: null,
    now: '2026-12-22T12:00:00.000Z',
  };
  const list = leads.map(
    (platformLeadId, i): WireResult => ({
      key: `result:${i}`,
      kind: 'qualified',
      at: '2026-12-20T15:30:00.000Z',
      valueMinor: null,
      currency: null,
      clickIds: {},
      platformLeadId,
      email: null,
      phone: null,
      consent: 'granted',
    }),
  );
  return build(context, { conversionId: DATASET, results: list });
}

const withBody = (body: WireRequest['body']): WireRequest => ({
  ...results(LONG),
  ...(body === undefined ? {} : { body }),
});
/** One event, its `user_data` as written; `more` stands before it. */
const event = (user: string, more = ''): string =>
  `{"data":[{"event_name":"qualified",${more}"user_data":${user}}]}`;
const lead = (id: string): string => `{"lead_id":${id}}`;

type Objects = { ids: readonly string[]; owned: boolean };
const own = (...ids: string[]): Objects => ({ ids: [DATASET, ...ids], owned: true });
/** Vouches for whatever a case could name, so that nothing but the reading refuses it. */
const ALL = own(LONG, TWIN, SHORT, '55555');

/** What the two looks say, for a connected and for a managed row: the first is the same for both. */
function looks(request: WireRequest, objects?: Objects, platform: BuiltAdsPlatform = 'meta') {
  const externalId = platform === 'meta' ? ACCOUNT : READS[platform].externalId;
  const [connected, managed] = [null, '99999'].map((parentExternalId) => {
    const answer = checkAccount({
      platform,
      request,
      row: { externalId, parentExternalId },
      accountOf: null,
      ...(objects === undefined ? {} : { objects }),
    });
    return answer.ok ? 'ok' : answer.reason;
  });
  expect(managed).toBe(connected);
  return [connected, staysInAccount(platform, request, objects !== undefined)];
}

const inBody = (id: string) => ({ role: 'object', id, place: 'body' });
const inPath = { role: 'object', id: DATASET, place: 'path' };

describe('what passes: the very id, vouched for', () => {
  it.each([
    SHORT,
    '1234567890123456',
    LONG,
    TWIN,
    '99999999999999999',
    '9007199254740991',
    '9007199254740992',
    '9007199254740993',
  ])('%s', (id) => {
    const request = results(id);
    expect(request.body).toContain(`"lead_id":${id}}`);
    expect(looks(request, own(id))).toEqual(['ok', true]);
    expect(named('meta', request)).toEqual({
      ids: [inPath, inBody(id)],
      unreadable: false,
      strange: false,
    });
    const bytes = new TextEncoder().encode(String(request.body));
    expect(looks({ ...request, body: bytes }, own(id))).toEqual(['ok', true]);
  });

  it('several leads in one batch, also two that round to the same number', () => {
    const ids = [LONG, SHORT, TWIN, '9007199254740993', '1234567890123456', LONG];
    const request = results(...ids);
    expect(named('meta', request).ids).toEqual([inPath, ...ids.map(inBody)]);
    expect(looks(request, own(...ids))).toEqual(['ok', true]);
  });

  it('500 generated ids: the id named is the id given, digit for digit', () => {
    let seed = 20_261_225n;
    let long = 0;
    for (let i = 0; i < 500; i += 1) {
      seed = (seed * 6_364_136_223_846_793_005n + 1_442_695_040_888_963_407n) % 2n ** 64n;
      const least = 10n ** BigInt(14 + (i % 3));
      const id = String(least + (seed % (9n * least)));
      if (BigInt(id) > BigInt(Number.MAX_SAFE_INTEGER)) long += 1;
      const request = results(id);
      expect(named('meta', request).ids).toEqual([inPath, inBody(id)]);
      expect(looks(request, own(id))).toEqual(['ok', true]);
      const other = id.slice(0, -1) + ((Number(id.at(-1)) + 1) % 10);
      expect(looks(request, own(other))[0], id).toBe('other_object');
    }
    expect(long).toBeGreaterThan(150);
  });
});

describe("another tenant's lead", () => {
  it.each([
    ['differs in the last digit', [LONG], ['12345678901234561']],
    ['rounds to the same number', [LONG], [TWIN]],
    ['rounds to the same number, the other way', [TWIN], [LONG]],
    ['the number JavaScript makes of it', ['9007199254740993'], ['9007199254740992']],
    ['is one of a batch', [SHORT, LONG, TWIN], [SHORT, LONG]],
    ['nothing but the dataset is vouched for', [LONG], []],
  ])('%s', (_, leads, vouched) => {
    expect(looks(results(...leads), own(...vouched))[0]).toBe('other_object');
  });

  it('is refused when nobody says that it is owned, or no objects are given', () => {
    const request = results(LONG);
    expect(looks(request, { ...own(LONG), owned: false })[0]).toBe('other_object');
    expect(looks(request)).toEqual(['no_account', false]);
    expect(looks(request, { ids: [LONG], owned: true })[0], 'the dataset').toBe('other_object');
  });
});

describe('what stays unreadable', () => {
  it('the bodies below differ from one that is read in the one point they name', () => {
    expect(looks(withBody(event(lead(LONG))), ALL)).toEqual(['ok', true]);
    expect(looks(withBody(event(lead(LONG), '"event_time":1797780600,')), ALL)[0]).toBe('ok');
  });

  it.each([
    ['18 digits', lead('123456789012345678')],
    ['18 digits that are written back the same', lead('123456789012345680')],
    ['a sign', lead(`-${LONG}`)],
    ['a plus sign', lead(`+${LONG}`)],
    ['a zero before it', lead(`0${LONG}`)],
    ['a point', lead(`${LONG}.0`)],
    ['a point inside', lead('1234567890123.4567')],
    ['an exponent', lead('1234567890123456e1')],
    ['an exponent and a point', lead('1.2345678901234567e16')],
    ['a short exponent', lead('1e16')],
    ['twice, both long', `{"lead_id":${LONG},"lead_id":${TWIN}}`],
    ['twice, long and short', `{"lead_id":${LONG},"lead_id":${SHORT}}`],
    ['twice, short and long', `{"lead_id":${SHORT},"lead_id":${LONG}}`],
    ['twice the same', `{"lead_id":${LONG},"lead_id":${LONG}}`],
    ['twice, once with an escape', `{"lead\\u005fid":${LONG},"lead_id":${LONG}}`],
    ['an escape in the name', `{"lead\\u005fid":${LONG}}`],
    ['beside it in other letters', `{"lead_id":${LONG},"Lead_ID":${SHORT}}`],
    ['beside it in other letters, as a text', `{"LEAD_ID":"${LONG}","lead_id":${LONG}}`],
    ['beside it in other letters, naming nothing', `{"LEAD_ID":null,"lead_id":${LONG}}`],
    ['beside it with a blank', `{"lead_id":${LONG},"lead_id ":${SHORT}}`],
    ['beside it with a blank inside', `{"lead_id":${LONG},"lead _id":${SHORT}}`],
    ['only in other letters', `{"Lead_Id":${LONG}}`],
    ['only in other letters, written back the same', `{"Lead_Id":${TWIN}}`],
    ['with a blank in its name', `{" lead_id":${LONG}}`],
    ['deeper in user_data', `{"more":{"lead_id":${LONG}}}`],
    ['deeper, written back the same', `{"more":{"lead_id":${TWIN}}}`],
    ['deeper in a user_data of its own', `{"user_data":{"lead_id":${LONG}}}`],
    ['deeper beside a right one', `{"lead_id":${LONG},"more":{"lead_id":${LONG}}}`],
    ['in a list', `{"lead_id":[${LONG}]}`],
    ['in a list, written back the same', `{"lead_id":[${TWIN}]}`],
    ['user_data as a list', `[{"lead_id":${LONG}}]`],
    ['user_data as a text', JSON.stringify(lead(LONG))],
    ['another member of user_data', `{"lead_id":${LONG},"subscription":${LONG}}`],
    ['a blank', `{"lead_id": ${LONG}}`],
  ])('the lead id: %s', (_, user) => {
    expect(looks(withBody(event(user)), ALL)).toEqual(['unreadable', false]);
  });

  const one = `{"user_data":${lead(LONG)}}`;
  it.each([
    ['user_data twice', event(lead(LONG), `"user_data":${lead(LONG)},`)],
    ['User_Data', `{"data":[{"User_Data":${lead(LONG)}}]}`],
    ['event_time', event(lead(LONG), `"event_time":${LONG},`)],
    ['event_time alone', event(lead(SHORT), `"event_time":${LONG},`)],
    ['campaign_id', event(lead(LONG), `"campaign_id":${LONG},`)],
    ['campaign_id, written back the same', event(lead(LONG), `"campaign_id":${TWIN},`)],
    ['custom_data.lead_id', event(lead(LONG), `"custom_data":${lead(LONG)},`)],
    ['custom_data.lead_id, the same', event(lead(LONG), `"custom_data":${lead(TWIN)},`)],
    ['lead_id of the event', event(lead(LONG), `"lead_id":${LONG},`)],
    ['lead_id at the top', `{"lead_id":${LONG},"data":[${one}]}`],
    ['user_data at the top', `{"user_data":${lead(LONG)},"data":[${one}]}`],
    ['data as an object', `{"data":${one}}`],
    ['data in a list of lists', `{"data":[[${one}]]}`],
    ['data twice', `{"data":[${one}],"data":[${one}]}`],
    ['Data', `{"Data":[${one}]}`],
    ['data deeper', `{"more":{"data":[${one}]}}`],
    ['data as a text with JSON', JSON.stringify({ data: `[${one}]` })],
    ['an event as a text with JSON', JSON.stringify({ data: [one] })],
    ['a list at the top', `[${one}]`],
    ['a blank before', ` {"data":[${one}]}`],
    ['a line end behind', `{"data":[${one}]}\n`],
    ['a blank between', `{"data": [${one}]}`],
    ['no end', `{"data":[${one}]`],
  ])('the body: %s', (_, body) => {
    expect(looks(withBody(body), ALL)).toEqual(['unreadable', false]);
  });

  it('a mark before the body, and bytes that are no text', () => {
    const bytes = Buffer.from(event(lead(LONG)));
    for (const body of [
      Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), bytes]),
      Buffer.concat([bytes, Buffer.from([0xff])]),
    ])
      expect(looks(withBody(new Uint8Array(body)), ALL)).toEqual(['unreadable', false]);
  });

  it.each([
    ['of an account', `/v27.0/act_${ACCOUNT}/events`],
    ['of another list', `/v27.0/${DATASET}/leads`],
    ['of the object', `/v27.0/${DATASET}`],
    ['with a slash at its end', `/v27.0/${DATASET}/events/`],
    ['with two slashes', `/v27.0//${DATASET}/events`],
    ['with an encoded sign', `/v27.0/${DATASET}/%65vents`],
    ['with an encoded digit', '/v27.0/770000%31/events'],
    ['in other letters', `/v27.0/${DATASET}/Events`],
    ['of another version', `/v26.0/${DATASET}/events`],
    ['without a version', `/${DATASET}/events`],
    ['with more behind it', `/v27.0/${DATASET}/events/test`],
  ])('the same body at a path %s', (_, path) => {
    const url = `https://graph.facebook.com${path}?appsecret_proof={{secret:appSecretProof}}`;
    expect(looks({ ...results(LONG), url }, ALL)).toEqual(['unreadable', false]);
  });

  it('the same body with another method or at another host', () => {
    const request = results(LONG);
    for (const method of ['GET', 'PUT', 'PATCH', 'DELETE'] as const)
      expect(looks({ ...request, method }, ALL), method).toEqual(['unreadable', false]);
    const url = request.url.replace('graph.', 'graph-video.');
    expect(looks({ ...request, url }, ALL)).toEqual(['unreadable', false]);
  });

  it('in the query', () => {
    const { url } = results(LONG);
    for (const text of [`data=${encodeURIComponent(`[${one}]`)}`, `user_data=${lead(LONG)}`])
      expect(looks({ ...results(LONG), url: `${url}&${text}` }, ALL), text).toEqual([
        'unreadable',
        false,
      ]);
  });
});

describe('as before', () => {
  it('a long number that JavaScript writes back the same names nothing under a name without an id', () => {
    const request = withBody(event(lead(LONG), `"event_time":${TWIN},`));
    expect(named('meta', request).ids).toEqual([inPath, inBody(LONG)]);
    expect(looks(request, own(LONG))).toEqual(['ok', true]);
  });

  it('an object in the place of the id names nothing and never passes for one', () => {
    for (const user of [`{"rawJSON":"${LONG}"}`, `{"$int":"${LONG}"}`]) {
      const request = withBody(event(lead(user)));
      expect(named('meta', request).ids, user).toEqual([inPath]);
      // Beside a real one it stands for nothing either.
      const both = withBody(`{"data":[{"user_data":${lead(user)}},{"user_data":${lead(TWIN)}}]}`);
      expect(named('meta', both).ids, user).toEqual([inPath, inBody(TWIN)]);
      expect(looks(both, own(LONG))[0], user).toBe('other_object');
    }
  });

  it('a short id beside one in other letters: both are named, and both must be vouched for', () => {
    const request = withBody(event(`{"lead_id":${SHORT},"Lead_Id":55555}`));
    expect(looks(request, own(SHORT, '55555'))).toEqual(['ok', true]);
    expect(looks(request, own(SHORT))[0]).toBe('other_object');
  });

  it.each<[BuiltAdsPlatform, string, string]>([
    ['tiktok', 'business-api.tiktok.com/open_api/v1.3/event/track/', lead(LONG)],
    ['tiktok', 'business-api.tiktok.com/open_api/v1.3/event/track/', event(lead(LONG))],
    ['tiktok', `graph.facebook.com/v27.0/${DATASET}/events`, event(lead(LONG))],
    ['google', 'datamanager.googleapis.com/v1/events:ingest', `{"accountId":${LONG}}`],
    ['google', `graph.facebook.com/v27.0/${DATASET}/events`, event(lead(LONG))],
  ])('%s does not read a long number at %s', (platform, address, body) => {
    const headers = { 'content-type': 'application/json' };
    const url = `https://${address}`;
    const request: WireRequest = { method: 'POST', url, headers, body, secrets: [] };
    expect(looks(request, ALL, platform)).toEqual(['unreadable', false]);
  });
});

describe('the other readers of the same body', () => {
  const { hosts } = ADS_PLATFORMS.meta;
  const atTop = (member: string): WireRequest =>
    withBody(`{${member},"data":[{"user_data":${lead(LONG)}}]}`);

  it('let the request of the wire through, and it is no pause', () => {
    const request = results(LONG, TWIN);
    expect(() => checkRequest('meta', hosts, request)).not.toThrow();
    expect(asksForPageToken(request)).toBe(false);
    expect(onlyReduces('meta', request)).toBe(false);
    expect(onlyReduces('meta', atTop('"status":"PAUSED"'))).toBe(false);
    expect(wire.accountOf(request)).toBeNull();
  });

  it('see the members at the top beside a long id', () => {
    for (const name of ['method', 'batch', 'access_token'])
      expect(() => checkRequest('meta', hosts, atTop(`"${name}":"x"`)), name).toThrow(TypeError);
    expect(asksForPageToken(atTop('"fields":"access_token"'))).toBe(true);
    expect(staysInAccount('meta', atTop('"fields":"id,name"'), true)).toBe(true);
    expect(staysInAccount('meta', atTop('"fields":"business{owned_ad_accounts}"'), true)).toBe(
      false,
    );
  });
});

describe('sendWire', () => {
  let world: Platforms;
  let tenant: AdsTenant;
  let connectionId: string;
  let log: ReturnType<typeof vi.spyOn>;

  beforeAll(async () => {
    world = await startPlatforms();
    tenant = await adsTenant();
    ({ connectionId } = await signIn(tenant, 'meta'));
  }, 60_000);
  beforeEach(() => {
    world.reset();
    stubAds();
    setEgressForTests(world.gate());
    setPaceScopeForTests(`${tenant.tenantId}:`);
    log = vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });
  afterAll(async () => {
    setEgressForTests(null);
    setPaceScopeForTests(null);
    await world?.close();
  });

  const send = (request: WireRequest, ids: string[]) =>
    sendWire(
      inputFor(tenant, rowOf('meta', connectionId), {
        request,
        accountOf: wire.accountOf,
        objects: { ids: [DATASET, ...ids], owned: async () => true },
      }),
    );

  it('the body that arrives is the one that was built, byte for byte', async () => {
    const ids = [LONG, SHORT, TWIN];
    const request = results(...ids);
    expect(await send(request, ids)).toMatchObject({ kind: 'answered' });
    expect(world.api.length).toBe(1);
    expect(Buffer.from(world.api[0]?.body ?? '').toString('utf8')).toBe(request.body);
    expect(await alarmsOf(tenant.tenantId)).toEqual({});
    expect(log).not.toHaveBeenCalled();
  });

  it('a batch with the lead of somebody else never arrives and raises the alarm', async () => {
    const answer = await send(results(LONG, TWIN), [LONG]);
    expect(answer).toEqual({ kind: 'not_sent', reason: 'wrong_account', retryAfterMs: null });
    expect([world.api.length, world.tokens.length]).toEqual([0, 0]);
    expect(await alarmsOf(tenant.tenantId)).toEqual({ meta: 1 });
    expect(log.mock.calls.map((call: unknown[]) => call[0])).toEqual(['ads.wrong_account']);
  });
});
