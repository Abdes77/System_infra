// `sendDiscovery` and `signedInAccounts` (autobuild/SPEC.md Q41.415, Q41.419, step TADHS14b): a
// tenant's own connection before an account row exists can be read, and only read. The database,
// the gate and the sockets are real; only the platform is ours, and it counts what reaches it.
import { newId } from '@erp/db/id';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../../src/adapters/egress.ts';
import { asksForPageToken } from '../../../src/advertising/transport/accounts.ts';
import {
  platformAvailable,
  registerPlatformStop,
  type SendAnswer,
  sendDiscovery,
  setFakeWire,
  signedInAccounts,
} from '../../../src/advertising/transport/index.ts';
import { setPaceScopeForTests } from '../../../src/advertising/transport/pacing.ts';
import type { BuiltAdsPlatform } from '../../../src/advertising/transport/platforms.ts';
import type { WireRequest } from '../../../src/advertising/transport/wire-types.ts';
import {
  claimRefreshLease,
  getConnector,
  updateConnection,
} from '../../../src/connectors/index.ts';
import { OVERRIDE_HEADERS, SAMPLES } from './requests.ts';
import {
  type AdsTenant,
  adsTenant,
  alarmsOf,
  DISCOVERY_SAMPLES,
  type DiscoveryInput,
  discoveryFor,
  discoveryRequest,
  mark,
  PLATFORMS,
  type Platforms,
  putTokens,
  reply,
  type SignIn,
  signIn,
  startPlatforms,
  stubAds,
} from './support.ts';

const MINUTE = 60_000;

let world: Platforms;
let tenant: AdsTenant;
let app: ReturnType<typeof stubAds>;
const signIns = {} as Record<BuiltAdsPlatform, SignIn>;
let log: ReturnType<typeof vi.spyOn>;

beforeAll(async () => {
  world = await startPlatforms();
  tenant = await adsTenant();
  for (const platform of PLATFORMS) signIns[platform] = await signIn(tenant, platform);
}, 60_000);

beforeEach(() => {
  world.reset();
  app = stubAds();
  setEgressForTests(world.gate());
  setPaceScopeForTests(`${newId()}:`);
  log = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  registerPlatformStop(null);
  setFakeWire(null);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

afterAll(async () => {
  setEgressForTests(null);
  setPaceScopeForTests(null);
  vi.unstubAllEnvs();
  await world?.close();
});

const discover = (
  platform: BuiltAdsPlatform,
  change: Partial<DiscoveryInput> = {},
): Promise<SendAnswer> =>
  sendDiscovery(discoveryFor(tenant, platform, signIns[platform].connectionId, change));
const refused = (reason: string, retryAfterMs: number | null = null) => ({
  kind: 'not_sent',
  reason,
  retryAfterMs,
});
const nothingSent = () => expect([world.api.length, world.tokens.length]).toEqual([0, 0]);

/** A `TypeError` of ours with a fixed text, and nothing at the platform or its token endpoint. */
async function mustThrow(
  platform: BuiltAdsPlatform,
  request: WireRequest,
  what: string,
): Promise<void> {
  const error = await discover(platform, { request }).then(
    (answer) => answer,
    (e: unknown) => e,
  );
  expect(error, what).toBeInstanceOf(TypeError);
  expect((error as Error).message, what).toMatch(/^advertising request: [a-z _()]+$/i);
}

const graph = (tail: string): WireRequest => ({
  ...discoveryRequest('meta'),
  url: `https://graph.facebook.com/v27.0/${tail}${tail.includes('?') ? '&' : '?'}appsecret_proof={{secret:appSecretProof}}`,
});

describe('a tenant’s own connection is read', () => {
  // One case each: a tenant's share of most platforms is one request a second.
  it.each(
    DISCOVERY_SAMPLES.map((s) => [`${s.platform} ${s.operation}`, s.request.url, s] as const),
  )('%s goes out with its token: %s', async (_, __, { platform, request }) => {
    world.onApi = () => reply(200, { ok: platform }, { 'set-cookie': 'a=b' });
    const answer = await discover(platform, { request });
    expect(answer).toMatchObject({ kind: 'answered', response: { status: 200 } });
    if (answer.kind !== 'answered') return;
    expect(Buffer.from(answer.response.body).toString()).toBe(JSON.stringify({ ok: platform }));
    expect(answer.response.headers).not.toHaveProperty('set-cookie');
    const url = new URL(request.url);
    const [sent] = world.api;
    expect(world.api).toHaveLength(1);
    expect([sent?.method, sent?.headers.host, sent?.path]).toEqual([
      request.method,
      url.host,
      url.pathname,
    ]);
    expect(sent?.body).toBe(request.body ?? '');
    const { 'access-token': tiktok, authorization } = sent?.headers ?? {};
    expect(platform === 'tiktok' ? tiktok : authorization?.slice(7)).toBe(signIns[platform].access);
    expect(world.tokens).toHaveLength(0);
    expect(log).not.toHaveBeenCalled();
  });

  it('there is a request of discovery at each platform', () => {
    expect(new Set(DISCOVERY_SAMPLES.map((s) => s.platform))).toEqual(new Set(PLATFORMS));
  });

  it('cleans the answer of every value of the call', async () => {
    const { access, refresh } = signIns.meta;
    world.onApi = () =>
      reply(400, [access, refresh, app.appSecret].map(encodeURIComponent).join(' '), {
        'x-echo': Buffer.from(access).toString('base64'),
      });
    const answer = await discover('meta');
    if (answer.kind !== 'answered') throw new Error(answer.kind);
    expect(Buffer.from(answer.response.body).toString()).toBe('[secret] [secret] [secret]');
    expect(answer.response.headers['x-echo']).toBe('[secret]');
  });

  it('a 401 refreshes the token once and asks once more', async () => {
    const held = await signIn(tenant, 'meta');
    const fresh = mark('access');
    world.onApi = (req) => reply(req.headers.authorization === `Bearer ${fresh}` ? 200 : 401);
    world.onToken = () =>
      reply(200, { access_token: fresh, expires_in: 7200, refresh_token: mark('refresh') });
    const answer = await sendDiscovery(discoveryFor(tenant, 'meta', held.connectionId));
    expect(answer).toMatchObject({ kind: 'answered', response: { status: 200 } });
    expect([world.api.length, world.tokens.length]).toEqual([2, 1]);
  });

  it('a 429 holds this connection, in either spelling of its id, and no other', async () => {
    world.onApi = () => reply(429, {}, { 'retry-after': '120' });
    expect(await discover('meta')).toMatchObject({ kind: 'answered', response: { status: 429 } });
    const { connectionId } = signIns.meta;
    for (const id of [connectionId, connectionId.toUpperCase()])
      expect(await discover('meta', { connectionId: id })).toMatchObject({ reason: 'paced' });
    expect(world.api).toHaveLength(1);
    world.onApi = () => reply(200);
    const other = await signIn(tenant, 'meta');
    expect((await discover('meta', { connectionId: other.connectionId })).kind).toBe('answered');
  });

  it('an answer that is too large is lost', async () => {
    world.onApi = () => reply(200, 'x'.repeat(200));
    const request = { ...discoveryRequest('meta'), maxResponseBytes: 100 };
    expect(await discover('meta', { request })).toEqual({
      kind: 'lost',
      code: 'response_too_large',
    });
  });
});

describe('whose connection', () => {
  it('sign_in_again: another tenant’s connection', async () => {
    const other = await adsTenant();
    const { connectionId } = await signIn(other, 'meta');
    expect(await discover('meta', { connectionId })).toEqual(refused('sign_in_again'));
    nothingSent();
    const theirs = await sendDiscovery(discoveryFor(other, 'meta', connectionId));
    expect(theirs.kind).toBe('answered');
  });

  it('sign_in_again: no connection, or one without a sign-in', async () => {
    const { connectionId } = await signIn(tenant, 'meta', 'never');
    for (const id of [newId(), 'no-id', '', connectionId])
      expect(await discover('meta', { connectionId: id })).toEqual(refused('sign_in_again'));
    nothingSent();
  });

  it('wrong_account: a connection of another connector, whichever way', async () => {
    for (const platform of PLATFORMS)
      for (const other of PLATFORMS.filter((p) => p !== platform)) {
        const { connectionId } = signIns[other];
        expect(await discover(platform, { connectionId })).toEqual(refused('wrong_account'));
      }
    nothingSent();
    // Nobody's account was named: staff are not called for a wrong choice of connection.
    expect(await alarmsOf(tenant.tenantId)).toEqual({});
  });

  it('no_account: a disabled connection', async () => {
    const { connectionId } = await signIn(tenant, 'meta');
    await updateConnection(tenant.db, tenant.actor, {
      id: connectionId,
      expectedVersion: 1,
      status: 'disabled',
    });
    expect(await discover('meta', { connectionId })).toEqual(refused('no_account'));
    nothingSent();
  });

  it('not_available: the box cannot be opened here', async () => {
    vi.stubEnv('TENANT_SECRETS_KEYS', '');
    expect(await discover('meta')).toEqual(refused('not_available'));
    nothingSent();
  });

  it.each([
    ['sign_in_again', null, () => reply(400, { error: 'invalid_grant' })],
    ['paced', 60_000, () => reply(503)],
  ] as const)('a refresh refused before the call: %s', async (reason, wait, onToken) => {
    const held = await signIn(tenant, 'meta', 4 * MINUTE);
    world.onToken = onToken;
    const { connectionId } = held;
    expect(await discover('meta', { connectionId })).toEqual(refused(reason, wait));
    expect([world.api.length, world.tokens.length]).toEqual([0, 1]);
  });

  it('paced: another process holds the refresh of a token that has ended', async () => {
    const { connectionId } = await signIn(tenant, 'meta', -MINUTE);
    const def = getConnector('meta_ads');
    if (def === undefined) throw new Error('no connector');
    expect(await claimRefreshLease(tenant.db, tenant.actor, connectionId, def)).not.toBeNull();
    expect(await discover('meta', { connectionId })).toEqual(refused('paced', 60_000));
    nothingSent();
  }, 60_000);
});

describe('the features, the platform and its stop', () => {
  it.each([
    ['advertising.core', 'meta'],
    ['connectors.core', 'meta'],
    ['connectors.oauth', 'meta'],
    ...PLATFORMS.map((platform) => [`advertising.${platform}`, platform] as const),
  ] as const)('%s off alone: feature_off', async (key, platform) => {
    const off = await adsTenant({ [key]: false });
    const { connectionId } = await signIn(off, platform);
    expect(await sendDiscovery(discoveryFor(off, platform, connectionId))).toEqual(
      refused('feature_off'),
    );
    nothingSent();
  });

  it('needs no advertising.managed; a platform that is not built has no feature', async () => {
    const off = await adsTenant({ 'advertising.managed': false });
    const { connectionId } = await signIn(off, 'meta');
    expect((await sendDiscovery(discoveryFor(off, 'meta', connectionId))).kind).toBe('answered');
    expect(await discover('meta', { platform: 'amazon' })).toEqual(refused('feature_off'));
    expect(world.api).toHaveLength(1);
  });

  it('not_available: a variable of the platform is missing', async () => {
    vi.stubEnv('ADS_META_CONFIG_ID', '');
    expect(platformAvailable('meta')).toEqual({ ok: false, reason: 'ADS_META_CONFIG_ID' });
    expect(await discover('meta')).toEqual(refused('not_available'));
    nothingSent();
  });

  it('platform_stopped: a read waits as well', async () => {
    registerPlatformStop(async (platform) => platform === 'meta');
    expect(await discover('meta')).toEqual(refused('platform_stopped', 60_000));
    nothingSent();
    expect((await discover('linkedin')).kind).toBe('answered');
  });
});

describe('it can only read', () => {
  it.each(PLATFORMS)('%s: no changing method, whatever it is sent to', async (platform) => {
    for (const { request } of DISCOVERY_SAMPLES.filter((s) => s.platform === platform))
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) {
        if (method === request.method) continue;
        for (const body of [undefined, '{}']) {
          const { body: _, ...rest } = request;
          const changed = { ...rest, method, ...(body === undefined ? {} : { body }) };
          await mustThrow(platform, changed, `${method} ${request.url}`);
        }
      }
    nothingSent();
  });

  it.each(PLATFORMS)('%s: no request of a wire that changes something', async (platform) => {
    const reads =
      /\/googleAds:search$|\/CustomerManagement\/v13\/(User\/Query|Accounts\/Search|Account\/Query)$/;
    const changes = SAMPLES[platform].filter(
      ({ request }) =>
        request.method !== 'GET' && !(request.method === 'POST' && reads.test(request.url)),
    );
    expect(changes.length).toBeGreaterThan(5);
    for (const { request } of changes)
      await mustThrow(platform, request, `${request.method} ${request.url}`);
    nothingSent();
  });

  it('no POST beside the list, in no spelling of a path on it', async () => {
    const posts = DISCOVERY_SAMPLES.filter((s) => s.request.method === 'POST');
    expect(new Set(posts.map((s) => s.platform))).toEqual(new Set(['google', 'microsoft']));
    for (const { platform, request } of posts) {
      const { url } = request;
      const last = url.lastIndexOf('/');
      for (const changed of [
        `${url}/`,
        `${url}//`,
        `${url}%2F`,
        `${url}%2Fx`,
        `${url}/x`,
        `${url}?`,
        `${url}?path=/v26/customers/1/campaigns:mutate`,
        `${url}?x=1`,
        `${url.slice(0, last)}%2F${url.slice(last + 1)}`,
        `${url.slice(0, last)}//${url.slice(last + 1)}`,
        `${url.slice(0, last)}/${url.slice(last + 1).toUpperCase()}`,
      ])
        await mustThrow(platform, { ...request, url: changed }, changed);
    }
    const [google] = posts;
    if (google === undefined) throw new Error('no sample');
    for (const action of ['googleAds:mutate', 'googleAds:searchStream', 'campaigns:mutate']) {
      const url = google.request.url.replace('googleAds:search', action);
      await mustThrow('google', { ...google.request, url }, action);
    }
    nothingSent();
  });

  it('no query that names a second path', async () => {
    for (const tail of [
      '?ids=4222222222222222&fields=id',
      'me?IDS=4222222222222222&fields=id',
      'me?fields=id&%69ds=4222222222222222',
      // The path form of this one is our manager's (`GET /<number>`), and refused.
      '?id=4222222222222222&fields=owned_ad_accounts',
      '?id=me%2Faccounts&fields=id',
      'me?%49D=4222222222222222&fields=id',
      'me?batch=%5B%5D',
      'me?method=delete',
    ])
      await mustThrow('meta', graph(tail), tail);
    nothingSent();
  });

  it('no override of the method', async () => {
    for (const platform of PLATFORMS) {
      const request = discoveryRequest(platform);
      for (const name of [...OVERRIDE_HEADERS, 'X-RestLi-Method']) {
        const headers = { ...request.headers, [name]: 'DELETE' };
        await mustThrow(platform, { ...request, headers }, name);
      }
    }
    nothingSent();
  });

  it('no call of our manager but the reads discovery needs at the same address', async () => {
    const passed: string[] = [];
    // Behind the checks a fake answers: nothing waits for a slot.
    setFakeWire(async () => ({ kind: 'lost', code: 'passed' }));
    for (const platform of PLATFORMS)
      for (const s of SAMPLES[platform].filter((x) => x.kind === 'manager')) {
        // Passes when no center is ours; `managed.test.ts` asks with a row of our manager, which
        // another file may hold now.
        if (s.operation === 'listLinkedIdentities') continue;
        const answer = await discover(platform, { request: s.request }).catch((e: unknown) => e);
        if (answer instanceof TypeError) continue;
        expect(answer).toEqual({ kind: 'lost', code: 'passed' });
        passed.push(`${platform} ${s.operation} ${s.request.method}`);
      }
    expect([...new Set(passed)]).toEqual([
      'google findAccounts POST',
      'google closeAccount POST',
      'linkedin findAccounts GET',
      'linkedin identityState GET',
    ]);
  });

  it('no other host, and no credential in a body', async () => {
    const meta = discoveryRequest('meta');
    await mustThrow('meta', { ...meta, url: 'https://graph.facebook.com.evil.test/v27.0/me' }, '');
    const [google] = DISCOVERY_SAMPLES.filter((s) => s.request.method === 'POST');
    if (google === undefined) throw new Error('no sample');
    for (const value of [signIns.google.access, signIns.google.refresh, app.appSecret]) {
      const body = JSON.stringify({ query: value });
      await mustThrow('google', { ...google.request, body }, 'a credential');
    }
    await expect(discover('meta', { hosts: ['evil.example.test'] })).rejects.toThrow(TypeError);
    nothingSent();
  });

  it('checks the features before the request, and the request before the credential', async () => {
    const request = { ...discoveryRequest('meta'), method: 'DELETE' as const };
    expect(await discover('meta', { platform: 'amazon', request })).toMatchObject({
      reason: 'feature_off',
    });
    await expect(discover('meta', { connectionId: newId(), request })).rejects.toThrow(TypeError);
  });
});

describe('the token of a Page', () => {
  it.each([
    'me/accounts',
    'me/accounts?limit=100',
    'me/accounts?fields',
    'me/accounts?fields=',
    'me/accounts?fields=%20',
    'me/accounts?fields=%2C',
    // Meta may overlook a member in other letters, and may take the last of two.
    'me/accounts?FIELDS=id',
    'me/accounts?%66ields=id',
    'me/accounts?fields=id&fields=',
    'me/accounts?fields=id&Fields=name',
    'me/accounts?fields=id%2Caccess_token',
    'me/accounts?fields=id%2Cpage_token',
    'me/accounts?fields=id%2CPage%5Ftoken',
    'me/accounts?fields=id%2Cowner%7Bowned_pages%7D',
    'me/accounts/?fields=id',
    'me//accounts?fields=id',
    'ME/accounts?fields=id',
    'me/%61ccounts?fields=id',
    '122100000000000/accounts?fields=id',
    'me?fields=id%2Caccess_token',
    'me?fields=page_token',
    'me?fields=id&fields=page_token',
    'me?fields=accounts',
    'me?fields=accounts.limit(5)%7Bid%7D',
    'me?fields=businesses%7Bowned_pages%7D',
    'me/assigned_pages?fields=id',
    'me/adaccounts?fields=promote_pages',
    'act_2345678901/promote_pages?fields=id',
    'act_2345678901?fields=promote_pages%7Bid%7D',
    '4222222222222222/owned_pages?fields=id',
    '4222222222222222/client_pages?fields=id',
    'oauth/access_token?grant_type=fb_exchange_token',
    'me/adaccounts?fields=id&then=access_token',
  ])('is never asked for: %s', async (tail) => {
    world.onApi = () => reply(200, { data: [{ access_token: 'the-token-of-the-page' }] });
    await mustThrow('meta', graph(tail), tail);
    nothingSent();
  });

  it('the list a person chooses a Page from is read with its fields named', async () => {
    for (const tail of [
      'me/accounts?fields=id,name,tasks&limit=100',
      'me/accounts?fields=id%2Cname%2Ctasks&limit=100&after=QVFI',
    ]) {
      expect((await discover('meta', { request: graph(tail) })).kind, tail).toBe('answered');
    }
    expect(world.api.map((req) => req.query.fields)).toEqual(['id,name,tasks', 'id,name,tasks']);
  });

  it('is one rule for both doors: only discovery may leave out the path it names', () => {
    const list = graph('me/accounts?fields=id');
    expect(asksForPageToken(list)).toBe(true);
    expect(asksForPageToken(list, '/v27.0/me/accounts')).toBe(false);
    const field = graph('me/accounts?fields=page_token');
    expect(asksForPageToken(field, '/v27.0/me/accounts')).toBe(true);
  });
});

describe('signedInAccounts', () => {
  const scopes = ['4', 'advertiser:7000000000000000012', 'advertiser:7000000000000000003'];
  const ids = ['7000000000000000012', '7000000000000000003'];
  const signed = async (
    of: AdsTenant,
    platform: BuiltAdsPlatform,
    given: string[],
  ): Promise<string> => {
    const { connectionId } = await signIn(of, platform, 'never');
    await putTokens(of, connectionId, { access: mark('access'), endsInMs: null, scopes: given });
    return connectionId;
  };

  it('gives the ids of the sign-in in their order, and sends nothing', async () => {
    const connectionId = await signed(tenant, 'tiktok', scopes);
    expect(await signedInAccounts({ db: tenant.db, connectionId })).toEqual(ids);
    nothingSent();
  });

  it('takes digits only', async () => {
    const odd = ['', '12a', '-1', ' 1', '1 ', '1.0', '٣', '1,2', 'advertiser:1'].map(
      (id) => `advertiser:${id}`,
    );
    const given = [...odd, 'Advertiser:1', 'xadvertiser:1', '99', 'advertiser:5'];
    const connectionId = await signed(tenant, 'tiktok', given);
    expect(await signedInAccounts({ db: tenant.db, connectionId })).toEqual(['5']);
  });

  it('is empty for another platform, another tenant, no connection and no sign-in', async () => {
    const { db } = tenant;
    for (const platform of PLATFORMS.filter((p) => p !== 'tiktok')) {
      const connectionId = await signed(tenant, platform, scopes);
      expect(await signedInAccounts({ db, connectionId }), platform).toEqual([]);
    }
    const other = await adsTenant();
    const theirs = await signed(other, 'tiktok', scopes);
    expect(await signedInAccounts({ db, connectionId: theirs })).toEqual([]);
    expect(await signedInAccounts({ db: other.db, connectionId: theirs })).toEqual(ids);
    const { connectionId: never } = await signIn(tenant, 'tiktok', 'never');
    for (const connectionId of [newId(), 'no-id', never, signIns.tiktok.connectionId])
      expect(await signedInAccounts({ db, connectionId })).toEqual([]);
  });
});
