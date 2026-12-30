// `sendWire` for connected accounts (autobuild/SPEC.md Q41.416 to Q41.423, step TADHS14a): the
// checks in their order, each against a real local server that counts what reaches it, the
// credential and its one refresh, and what the caller is told. The database and the gate are real;
// only the platform is ours. Tests of what reaches the vendor compare the received text, not what
// the code says it sent.
import { createHmac, randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import net from 'node:net';
import type { AdsPaceTake } from '@erp/db';
import { commitChange, platformApi, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { type Egress, EgressError, type EgressErrorCode, type EgressPolicy } from '@erp/egress';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { insertSql } from '../../../../db/test/contract/support.ts';
import { tenantRows } from '../../../../db/test/tenant-rows.ts';
import { setEgressForTests } from '../../../src/adapters/egress.ts';
import { connectionSource } from '../../../src/advertising/transport/connected.ts';
import {
  type AccountRef,
  noteRate,
  platformAvailable,
  registerPlatformStop,
  type SendAnswer,
  type SendInput,
  sendDiscovery,
  sendWire,
  sendWireAsPage,
} from '../../../src/advertising/transport/index.ts';
import { setPaceScopeForTests } from '../../../src/advertising/transport/pacing.ts';
import {
  ADS_PLATFORMS,
  type BuiltAdsPlatform,
} from '../../../src/advertising/transport/platforms.ts';
import { secretForms } from '../../../src/advertising/transport/secrets.ts';
import type { WireRequest } from '../../../src/advertising/transport/wire-types.ts';
import {
  claimRefreshLease,
  getConnector,
  updateConnection,
} from '../../../src/connectors/index.ts';
import { attackCase } from '../attacks/cases.ts';
import { foreignId, RAISING, REDUCING, SAMPLES, type Sample } from './requests.ts';
import {
  type AdsTenant,
  ALL_ON,
  adsTenant,
  alarmsOf,
  basicOf,
  discoveryFor,
  inputFor,
  mark,
  PLATFORMS,
  type Platforms,
  putTokens,
  READS,
  reply,
  rowOf,
  type SignIn,
  STAGE_NAMES,
  type Stage,
  type StagedTenants,
  sampleInput,
  signIn,
  stagedTenants,
  startPlatforms,
  stubAds,
  WITHOUT_FEATURES,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** The database as it is, but for one case an alarm that cannot be noted; what pacing asked it. */
const database = vi.hoisted(() => ({ noteFails: false, takes: [] as AdsPaceTake[] }));
/** Who asked for the routes of a workspace, and whether the database answers. */
const routes = vi.hoisted(() => ({ asked: [] as string[], fails: false }));
vi.mock('@erp/db', async (importActual) => {
  const actual = await importActual<typeof import('@erp/db')>();
  const platformApi: typeof actual.platformApi = (...args) => {
    const api = actual.platformApi(...args);
    return {
      ...api,
      ads_alarm_note: (...note) =>
        database.noteFails ? Promise.reject(new Error('down')) : api.ads_alarm_note(...note),
      ads_routes_of(tenantId) {
        routes.asked.push(tenantId);
        return routes.fails ? Promise.reject(new Error('down')) : api.ads_routes_of(tenantId);
      },
      ads_pace_take(take) {
        database.takes.push(take);
        return api.ads_pace_take(take);
      },
    };
  };
  return { ...actual, platformApi };
});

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
  database.noteFails = false;
  database.takes.length = 0;
  routes.asked.length = 0;
  routes.fails = false;
  app = stubAds();
  setEgressForTests(world.gate());
  // Stops and windows of the account and of our app are of one case only.
  setPaceScopeForTests(`${newId()}:`);
  log = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  registerPlatformStop(null);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

afterAll(async () => {
  setEgressForTests(null);
  setPaceScopeForTests(null);
  vi.unstubAllEnvs();
  await world?.close();
});

const own = (platform: BuiltAdsPlatform, change: Partial<AccountRef> = {}): AccountRef =>
  rowOf(platform, signIns[platform].connectionId, change);
/** The read of `READS` for the tenant's own account. */
const send = (platform: BuiltAdsPlatform, change: Partial<SendInput> = {}): Promise<SendAnswer> =>
  sendWire(inputFor(tenant, own(platform), change));
const refused = (reason: string, retryAfterMs: number | null = null) => ({
  kind: 'not_sent',
  reason,
  retryAfterMs,
});
const nothingSent = () => expect([world.api.length, world.tokens.length]).toEqual([0, 0]);
const textOf = (answer: SendAnswer): string =>
  answer.kind === 'answered' ? Buffer.from(answer.response.body).toString('utf8') : answer.kind;
const bearer = (i: number): string | undefined => world.api[i]?.headers.authorization;
const onTheWire = (value: string): string => `Bearer ${value}`;

// ---------------------------------------------------------------------------------------------
// The two reads that leave without the features (step TADSS07e)
// ---------------------------------------------------------------------------------------------

const PACKAGES = new URL('../../../../', import.meta.url);

/** What the fixtures of each wire name: their account, its parent, one campaign and its reads. */
const WIRES: Readonly<
  Record<
    BuiltAdsPlatform,
    {
      account: string;
      parent: string | null;
      campaign: string;
      /** The campaign as a change names it. */
      objectId: string;
      readBack: string;
      /** What is no read-back: a list, figures, one ad group, a write. */
      others: readonly string[];
    }
  >
> = {
  google: {
    account: '1234567890',
    parent: '9876543210',
    campaign: '111',
    objectId: '111~777~S',
    readBack: 'getObject/build',
    others: [
      'listObjects/build',
      'readFigures/build-campaign',
      'getObject/build-ad_group',
      'setBudget/build',
      'setStatus/build-campaign-active',
    ],
  },
  meta: {
    account: '1001',
    parent: null,
    campaign: '4001',
    objectId: '4001',
    readBack: 'getObject/build-campaign',
    others: [
      'listObjects/build-campaign',
      'readFigures/build-campaign',
      'getObject/build-ad-group',
      'setBudget/build-usd',
      'setStatus/build-active',
    ],
  },
  microsoft: {
    account: '9000000101',
    parent: '9000000201',
    campaign: '9000000301',
    objectId: '9000000301',
    readBack: 'getObject/build-campaign',
    others: [
      'listObjects/build-campaigns',
      'submitReport/build',
      'getObject/build-ad-group',
      'setBudget/build',
      'setStatus/build-campaign-active',
    ],
  },
  tiktok: {
    account: '7000000000000000001',
    parent: null,
    campaign: '7300000000000000001',
    objectId: '7300000000000000001',
    readBack: 'getObject/build-campaign',
    others: [
      'listObjects/build-campaigns',
      'readFigures/build-campaigns',
      'getObject/build-ad-group',
      'setBudget/build-campaign',
      'setStatus/build-ad-group-start',
    ],
  },
  linkedin: {
    account: '510000001',
    parent: null,
    campaign: '610000001',
    objectId: '610000001',
    readBack: 'getObject/build-campaign',
    others: [
      'listObjects/build-campaign',
      'readFigures/build-campaign',
      'getObject/build-ad-group',
      'setBudget/build',
      'createCampaign/build',
    ],
  },
};

/** A request as a wire records it (`packages/ads-wire-*`), for the account of the caller's row. */
function recorded(
  platform: BuiltAdsPlatform,
  file: string,
  account = WIRES[platform].account,
): WireRequest {
  const url = new URL(`ads-wire-${platform}/test/fixtures/${file}.json`, PACKAGES);
  const whole = readFileSync(url, 'utf8').replaceAll(WIRES[platform].account, account);
  const { json, body = json, query = {}, ...rest } = JSON.parse(whole).request;
  const text = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value));
  const members = Object.entries(query).map(([k, v]) => `${k}=${encodeURIComponent(text(v))}`);
  const address = [rest.url, ...(members.length > 0 ? [members.join('&')] : [])].join('?');
  const places = JSON.stringify([address, rest.headers]);
  const secrets = new Set([...places.matchAll(/\{\{secret:(\w+)\}\}/g)].map(([, name]) => name));
  return { ...rest, url: address, secrets: [...secrets], ...(body ? { body: text(body) } : {}) };
}

/** Another id of the same length; those of the fixtures begin with no 8. */
const otherId = (id: string): string => id.replace(/^\d/, '8');

/** Everything right for such a request: every number in it is vouched for. */
const inputOf = (
  at: AdsTenant,
  row: AccountRef,
  request: WireRequest,
  change: Partial<SendInput> = {},
): SendInput =>
  inputFor(at, row, {
    request,
    accountOf: () => null,
    objects: {
      ids: `${decodeURIComponent(request.url)} ${request.body}`.match(/\d+/g) ?? [],
      owned: async () => true,
    },
    // Many cases in one second: a share of the tenant would hold them up.
    priority: 'safety',
    ...change,
  });

/** Writes a row past the code of the journal and of the figures; answers its id. */
async function putRow(
  at: AdsTenant,
  table: 'ads_changes' | 'ads_reads',
  over: Record<string, unknown>,
): Promise<string> {
  const { row } = tenantRows[table]?.(at.tenantId) ?? {};
  const full = { ...row, ...over };
  const { text, params } = insertSql(table, full);
  await commitChange(at.db, {
    actor: at.actor,
    action: 'advertising.test',
    object: { kind: 'advertising.test', id: at.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => tx.query(text, params),
    audit: () => ({}),
    events: () => [{ topic: 'advertising.test.changed', payload: {} }],
  });
  return String((full as { id?: string }).id);
}

const SENT_AT = '2026-12-30T10:00:00.000Z';
/** A pause of the campaign of `WIRES` that is under way, or what `over` makes of it. */
const putPause = (
  at: AdsTenant,
  { id, platform }: AccountRef,
  { action = {}, ...over }: { action?: object; [column: string]: unknown } = {},
): Promise<string> => {
  const { objectId } = WIRES[platform as BuiltAdsPlatform];
  return putRow(at, 'ads_changes', {
    account_id: id,
    action: { kind: 'set_status', objectId, planKey: null, status: 'paused', ...action },
    state: 'sending',
    ...{ attempt: 1, sent_at: SENT_AT, first_sent_at: SENT_AT },
    open_step: { key: 'status', at: SENT_AT },
    ...over,
  });
};

/** The database of a workspace, and the texts of what is read through it. */
function watched(db: TenantDb): { db: TenantDb; texts: string[] } {
  const texts: string[] = [];
  const read: TenantDb['read'] = (fn) =>
    db.read((tx) =>
      fn(
        new Proxy(tx, {
          get: (target, name) =>
            name === 'query'
              ? (text: string, params?: unknown[]) => {
                  texts.push(text);
                  return target.query(text, params as never);
                }
              : Reflect.get(target, name),
        }),
      ),
    );
  return { db: { tenantId: db.tenantId, read }, texts };
}

/** The figures of both levels as each wire asks for them, and what is below them or beside them. */
const FIGURES: Readonly<
  Record<BuiltAdsPlatform, { account: string; campaign: string; others: readonly string[] }>
> = {
  google: {
    account: 'readFigures/build',
    campaign: 'readFigures/build-campaign',
    others: [
      ...['build-ad_group', 'build-ad', 'build-keyword'].map((name) => `readFigures/${name}`),
      ...['readSearchTerms/build', 'listObjects/build', 'getAccount/build', 'findTargets/build'],
      'listAccounts/build-clients',
    ],
  },
  meta: {
    account: 'readFigures/build-account',
    campaign: 'readFigures/build-campaign',
    others: [
      ...['readFigures/build-ad-group', 'readFigures/build-ad', 'listObjects/build-campaign'],
      ...['getAccount/build', 'findTargets/build', 'listAccounts/build'],
    ],
  },
  microsoft: {
    account: 'submitReport/build-account',
    campaign: 'submitReport/build',
    others: [
      ...['build-ad-group', 'build-ad', 'build-keyword'].map((name) => `submitReport/${name}`),
      ...['listObjects/build-campaigns', 'getAccount/build', 'findTargets/build'],
      'listAccounts/build-user',
    ],
  },
  tiktok: {
    account: 'readFigures/build-account',
    campaign: 'readFigures/build-campaigns',
    others: [
      ...['readFigures/build-ad-groups', 'readFigures/build-ads', 'listObjects/build-campaigns'],
      ...['getAccount/build', 'findTargets/build-interest', 'listAccounts/build-centers'],
    ],
  },
  linkedin: {
    account: 'readFigures/build',
    campaign: 'readFigures/build-campaign',
    others: [
      ...['readFigures/build-ad-group', 'readFigures/build-ad', 'listObjects/build-campaign'],
      ...['getAccount/build', 'findTargets/build-facet', 'listAccounts/build'],
    ],
  },
};
const REPORT_ID = '30000000000000901';

/** An account id that no other test uses: the routes are of all workspaces. */
const newAccount = (): string => `2${String(randomInt(1e14)).padStart(14, '0')}`;

/** The second page of a read; LinkedIn has one page and Microsoft one file. */
const nextPages = (platform: BuiltAdsPlatform, account: string): WireRequest[] => {
  const of = (file: string) => recorded(platform, file, account);
  if (platform === 'google') return [of('readFigures/build-campaign-next')];
  const pages = [FIGURES[platform].account, FIGURES[platform].campaign].map(of);
  if (platform === 'meta')
    return pages.map((one) => ({
      ...one,
      url: one.url.replace('&app', '&after=QVFIUg%3D%3D&app'),
    }));
  if (platform === 'tiktok')
    return pages.map((one) => ({ ...one, url: one.url.replace('page=1&', 'page=2&') }));
  return [];
};

const claimRoute = (at: AdsTenant, { platform, externalId, id }: AccountRef, claimId = newId()) =>
  platformApi().ads_route_put(
    platform,
    'account',
    externalId ?? '',
    at.tenantId,
    id,
    claimId,
    new Date().toISOString(),
  );

/** Every form of the read of `own` that names `foreign`, with what `accountOf` answers. */
function namingAnother(
  platform: BuiltAdsPlatform,
  own: string,
  foreign: string,
): { request: WireRequest; accountOf?: () => string }[] {
  const right = [FIGURES[platform].account, FIGURES[platform].campaign];
  return right.flatMap((file) => {
    const request = recorded(platform, file, own);
    const { url, body, headers } = request;
    const forms: Partial<Record<BuiltAdsPlatform, Partial<WireRequest>[]>> = {
      microsoft: [
        { headers: { ...headers, CustomerAccountId: foreign } },
        { body: String(body).replace(own, foreign) },
        { body: String(body).replace(`"${own}"`, `"${own}","${foreign}"`) },
        { body: String(body).replace(`"${own}"`, `"${foreign}","${own}"`) },
      ],
      linkedin: [
        { url: url.replace(own, `${own},urn%3Ali%3AsponsoredAccount%3A${foreign}`) },
        { url: url.replace(own, `${foreign},urn%3Ali%3AsponsoredAccount%3A${own}`) },
      ],
    };
    return [
      // In the path (Google, Meta), in the query (TikTok, LinkedIn), everywhere (Microsoft).
      { request: recorded(platform, file, foreign) },
      ...(forms[platform] ?? []).map((change) => ({ request: { ...request, ...change } })),
      { request, accountOf: () => foreign },
    ];
  });
}

/** What a read of figures becomes with one thing changed that could make it a change. */
function changesLikeReads(platform: BuiltAdsPlatform, account: string): WireRequest[] {
  return [FIGURES[platform].account, FIGURES[platform].campaign].flatMap((file) => {
    const request = recorded(platform, file, account);
    const { url, body, headers } = request;
    const member = (name: string, value: string): Partial<WireRequest> =>
      request.method === 'GET'
        ? { url: `${url}&${name}=${value}` }
        : { body: String(body).replace(/\}$/, `,"${name}":"${value}"}`) };
    const changes: Partial<WireRequest>[] = [
      ...(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const)
        .filter((method) => method !== request.method)
        .map((method) => ({ method })),
      { headers: { ...headers, 'X-HTTP-Method-Override': 'DELETE' } },
      { headers: { ...headers, 'X-RestLi-Method': 'BATCH_DELETE' } },
      member('method', 'post'),
      member('action', 'partialUpdate'),
      member('x', '1'),
      ...(platform === 'google' ? [{ url: url.replace(':search', ':mutate') }] : []),
      ...(platform === 'meta' ? [{ method: 'POST' as const, body: '{}' }] : []),
    ];
    return changes.map((change) => ({ ...request, ...change }));
  });
}

/** A change of one Meta object that is this account's. */
const changeOfObject: Partial<SendInput> = {
  request: {
    method: 'POST',
    url: 'https://graph.facebook.com/v27.0/555000111?appsecret_proof={{secret:appSecretProof}}',
    headers: {
      authorization: 'Bearer {{secret:oauthAccessToken}}',
      'content-type': 'application/json',
    },
    body: '{"status":"PAUSED"}',
    secrets: ['oauthAccessToken', 'appSecretProof'],
  },
  accountOf: () => null,
  objects: { ids: ['555000111'], owned: async () => true },
};

describe('a request of the tenant’s own account', () => {
  it.each(PLATFORMS)('%s: goes out with the token of the connection', async (platform) => {
    world.onApi = () => reply(200, { ok: platform }, { 'x-request-id': 'r1', 'set-cookie': 'a=b' });
    const answer = await send(platform);
    expect(answer).toMatchObject({ kind: 'answered', response: { status: 200 } });
    expect(textOf(answer)).toBe(JSON.stringify({ ok: platform }));
    if (answer.kind !== 'answered') return;
    expect(answer.response.headers['x-request-id']).toBe('r1');
    expect(answer.response.headers).not.toHaveProperty('set-cookie');
    expect(Object.keys(answer.response).sort()).toEqual(['body', 'headers', 'status']);
    expect(world.api).toHaveLength(1);
    expect(world.tokens).toHaveLength(0);
    const sent = world.api[0];
    expect(sent?.headers.host).toBe(READS[platform].host);
    expect(sent?.body).toBe(READS[platform].request.body ?? '');
    const token =
      platform === 'tiktok' ? sent?.headers['access-token'] : sent?.headers.authorization?.slice(7);
    expect(token).toBe(signIns[platform].access);
    if (platform === 'microsoft') expect(sent?.headers.developertoken).toBe(app.developerToken);
    if (platform === 'tiktok') expect(sent?.headers['x-client']).toBe(app.clientId);
    if (platform === 'meta')
      expect(sent?.query.appsecret_proof).toBe(
        createHmac('sha256', app.appSecret).update(signIns.meta.access).digest('hex'),
      );
    expect(log).not.toHaveBeenCalled();
  });

  it('asks accountOf and owned once each, owned with our id and the ids of the request', async () => {
    const row = own('meta');
    const accountOf = vi.fn(() => row.externalId);
    const owned = vi.fn(async () => true);
    const objects = { ids: ['1'], owned };
    const answer = await sendWire(inputFor(tenant, row, { accountOf, objects }));
    expect(answer.kind).toBe('answered');
    expect(accountOf.mock.calls).toEqual([[READS.meta.request]]);
    expect(owned.mock.calls).toEqual([[tenant.db, row.id, ['1']]]);
  });

  it('gives the gate 15 seconds, no redirect and the sizes of the request, and the caller’s hosts', async () => {
    const policies: EgressPolicy[] = [];
    const gate = world.gate();
    setEgressForTests({
      check: gate.check,
      request(req, policy) {
        policies.push(policy);
        // The app secret and the refresh token are never handed over.
        expect(Object.keys(req.secrets ?? {}).sort()).toEqual(
          [...READS.meta.request.secrets].sort(),
        );
        return gate.request(req, policy);
      },
    });
    world.onApi = () => reply(302, {}, { location: 'https://graph.facebook.com/elsewhere' });
    const hosts = ['graph.facebook.com'];
    const request = {
      ...READS.meta.request,
      maxRequestBytes: 6_291_456,
      maxResponseBytes: 8_388_608,
    };
    const answer = await send('meta', { hosts, request });
    expect(answer).toMatchObject({ kind: 'answered', response: { status: 302 } });
    expect(world.api).toHaveLength(1);
    await send('meta', { hosts });
    expect(policies).toEqual([
      {
        hosts,
        maxRedirects: 0,
        timeoutMs: 15_000,
        maxRequestBytes: 6_291_456,
        maxResponseBytes: 8_388_608,
      },
      { hosts, maxRedirects: 0, timeoutMs: 15_000 },
    ]);
  });

  it('exports what the contract names', () => {
    expect(platformAvailable('meta')).toEqual({ ok: true });
    expect(platformAvailable('amazon')).toEqual({ ok: false, reason: 'not_built' });
  });
});

describe('line 1: the account', () => {
  it('no_account: no row, or a row with another id', async () => {
    const row = own('meta');
    for (const loaded of [null, { ...row, id: newId() }]) {
      const load = vi.fn(async () => loaded);
      expect(await sendWire(inputFor(tenant, row, { account: { id: row.id, load } }))).toEqual(
        refused('no_account'),
      );
      expect(load.mock.calls).toEqual([[tenant.db, row.id]]);
    }
    nothingSent();
  });
});

describe('line 2: the features', () => {
  it.each([
    ['advertising.core', 'meta'],
    ['advertising.meta', 'meta'],
    ['connectors.core', 'meta'],
    ['connectors.oauth', 'meta'],
    ['advertising.google', 'google'],
  ] as const)('%s off alone: nothing goes out, safety included', async (key, platform) => {
    expect(ALL_ON[key]).toBe(true);
    const off = await adsTenant({ [key]: false });
    const { connectionId } = await signIn(off, platform);
    for (const priority of ['normal', 'safety'] as const) {
      const input = inputFor(off, rowOf(platform, connectionId), { priority });
      expect(await sendWire(input)).toEqual(refused('feature_off'));
    }
    nothingSent();
    // Another platform's key, and the one of managed accounts, change nothing.
    expect((await send(platform)).kind).toBe('answered');
  });

  it('a connected account does not need advertising.managed, a managed one does', async () => {
    const off = await adsTenant({ 'advertising.managed': false });
    const { connectionId } = await signIn(off, 'meta');
    expect((await sendWire(inputFor(off, rowOf('meta', connectionId)))).kind).toBe('answered');
    const managed = rowOf('meta', null, { origin: 'managed' });
    expect(await sendWire(inputFor(off, managed))).toEqual(refused('feature_off'));
    expect(world.api).toHaveLength(1);
  });
});

describe('line 3: the platform', () => {
  it('not_available: a variable of the platform is missing', async () => {
    vi.stubEnv('ADS_META_CONFIG_ID', ' ');
    expect(await send('meta')).toEqual(refused('not_available'));
    nothingSent();
  });

  it('platform_stopped: neither a change nor a safety pause or read is sent', async () => {
    const check = vi.fn(async (platform: string) => platform === 'meta');
    registerPlatformStop(check);
    const later = refused('platform_stopped', 60_000);
    expect(await send('meta', changeOfObject)).toEqual(later);
    expect(await send('meta', { ...changeOfObject, priority: 'safety' })).toEqual(later);
    expect(await send('meta', { priority: 'safety' })).toEqual(later);
    nothingSent();
    expect((await send('google')).kind).toBe('answered');
    // Asked again right before a request leaves.
    expect(check.mock.calls).toEqual([['meta'], ['meta'], ['meta'], ['google'], ['google']]);
    registerPlatformStop(null);
    expect((await send('meta')).kind).toBe('answered');
  });

  it('a check that answers no false stops, and one that throws sends nothing', async () => {
    registerPlatformStop((async () => undefined) as unknown as () => Promise<boolean>);
    expect(await send('meta')).toEqual(refused('platform_stopped', 60_000));
    registerPlatformStop(() => Promise.reject(new Error('the register is down')));
    await expect(send('meta')).rejects.toThrow('the register is down');
    nothingSent();
  });
});

describe('a workspace that is unpaid or closed', () => {
  it('is no line of the door: a pause must still leave (TADS stops what spends)', async () => {
    const states: [string, string][] = [
      [
        'unpaid for a year',
        `insert into platform.tenant_billing (tenant_id, past_due_since)
         values ($1::uuid, now() - interval '1 year')
         on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
      ],
      ['closed', `update platform.tenants set status = 'closed' where id = $1::uuid`],
    ];
    for (const [what, change] of states) {
      const own2 = await adsTenant();
      const { connectionId } = await signIn(own2, 'meta');
      await withConn('migrator', 'platform', (c) => c.query(change, [own2.tenantId]));
      const input = inputFor(own2, rowOf('meta', connectionId), { priority: 'safety' });
      expect((await sendWire(input)).kind, what).toBe('answered');
    }
  });
});

describe('a pause or a removal at every billing stage', () => {
  let staged: StagedTenants;
  /** The sign-ins of the workspace of a stage, made while it had every feature. */
  const held = {} as Record<Stage, Record<BuiltAdsPlatform, SignIn>>;
  const bare = 'advertising not in the plan';

  beforeAll(async () => {
    staged = await stagedTenants();
    for (const stage of STAGE_NAMES) {
      const made = {} as Record<BuiltAdsPlatform, SignIn>;
      for (const platform of PLATFORMS)
        made[platform] = await signIn(staged.tenants[stage], platform);
      held[stage] = made;
    }
  }, 120_000);
  afterAll(() => staged?.close());

  const rowFor = (stage: Stage, sample: Sample): AccountRef =>
    rowOf(sample.platform, held[stage][sample.platform].connectionId, {
      externalId: sample.account,
      parentExternalId: sample.manager,
    });

  describe.each(STAGE_NAMES)('%s', (stage) => {
    it.each(PLATFORMS)('%s: every plain pause and removal leaves', async (platform) => {
      const at = await staged.at(stage);
      expect(REDUCING[platform].length).toBeGreaterThan(4);
      for (const sample of REDUCING[platform]) {
        // Meta: one change of an object in 30 seconds.
        setPaceScopeForTests(`${newId()}:`);
        world.api.length = 0;
        const answer = await sendWire(sampleInput(at, rowFor(stage, sample), sample));
        expect(answer, String(sample.request.body)).toMatchObject({ kind: 'answered' });
        expect(world.api.map(({ method, body }) => [method, body])).toEqual([
          [sample.request.method, sample.request.body ?? ''],
        ]);
      }
      expect(world.tokens).toHaveLength(0);
      expect(log).not.toHaveBeenCalled();
    });
  });

  it.each(WITHOUT_FEATURES)('%s: a read and a start stay in', async (stage) => {
    const at = await staged.at(stage);
    for (const platform of PLATFORMS) {
      const read = rowOf(platform, held[stage][platform].connectionId);
      expect(await sendWire(inputFor(at, read, { priority: 'safety' }))).toEqual(
        refused('feature_off'),
      );
    }
    nothingSent();
  });

  it.each(PLATFORMS)(
    '%s: whatever is more than a pause stays in, both origins',
    async (platform) => {
      const at = await staged.at(bare);
      const creations = SAMPLES[platform]
        .filter(({ operation, kind }) => /^create/.test(operation) && kind !== 'manager')
        .map((sample) => ({ what: sample.operation, sample }));
      expect(creations.length).toBeGreaterThan(2);
      for (const { what, sample } of [...RAISING[platform], ...creations]) {
        const own = rowFor(bare, sample);
        for (const row of [own, { ...own, origin: 'managed' as const, connectionId: null }])
          expect(await sendWire(sampleInput(at, row, sample)), what).toEqual(
            refused('feature_off'),
          );
      }
      nothingSent();
      expect(await alarmsOf(at.tenantId)).toEqual({});
    },
  );

  it.each(PLATFORMS)('%s: a pause of another tenant’s object or account', async (platform) => {
    // A workspace of its own: its alarms are counted.
    const off = await adsTenant(Object.fromEntries(Object.keys(ALL_ON).map((key) => [key, false])));
    const { connectionId } = await signIn(off, platform);
    let sent = 0;
    for (const sample of REDUCING[platform]) {
      const row = rowOf(platform, connectionId, {
        externalId: sample.account,
        parentExternalId: sample.manager,
      });
      const cases: [AccountRef, Partial<SendInput>][] = [
        [row, { objects: { ids: sample.objects, owned: async () => false } }],
        [row, { objects: { ids: sample.objects.map(foreignId), owned: async () => true } }],
        [row, { accountOf: () => foreignId(sample.account) }],
      ];
      // Meta's request names the object alone.
      if (platform !== 'meta')
        cases.push([{ ...row, externalId: foreignId(sample.account) }, { accountOf: () => null }]);
      for (const [asked, change] of cases) {
        expect(await sendWire(sampleInput(off, asked, sample, change))).toEqual(
          refused('wrong_account'),
        );
        sent += 1;
      }
    }
    nothingSent();
    expect(await alarmsOf(off.tenantId)).toEqual({ [platform]: sent });
  });

  it.each(PLATFORMS)('%s: not while it is stopped or not available', async (platform) => {
    const at = await staged.at(bare);
    const [sample] = REDUCING[platform];
    if (sample === undefined) throw new Error('no sample');
    const pause = () => sendWire(sampleInput(at, rowFor(bare, sample), sample));
    registerPlatformStop(async (stopped) => stopped === platform);
    expect(await pause()).toEqual(refused('platform_stopped', 60_000));
    registerPlatformStop(null);
    vi.stubEnv(ADS_PLATFORMS[platform].env[0] ?? '', '');
    expect(await pause()).toEqual(refused('not_available'));
    nothingSent();
  });

  it('with the token of a Page too, and nothing else of a Page', async () => {
    const at = await staged.at(bare);
    const page = '777000111';
    world.onApi = (req) =>
      reply(
        200,
        req.method === 'GET' ? { id: page, access_token: mark('page').replace('é', 'e') } : {},
      );
    const [sample] = REDUCING.meta;
    if (sample === undefined) throw new Error('no sample');
    const objects = { ids: [...sample.objects, page], owned: async () => true };
    const input = { ...sampleInput(at, rowFor(bare, sample), sample, { objects }), pageId: page };
    expect((await sendWireAsPage(input)).kind).toBe('answered');
    expect(world.api.map(({ method }) => method)).toEqual(['GET', 'POST']);
    world.api.length = 0;
    const body = '{"status":"ACTIVE"}';
    const start = { ...input, request: { ...sample.request, body } };
    expect(await sendWireAsPage(start)).toEqual(refused('feature_off'));
    nothingSent();
  });

  it('not through discovery, which only reads', async () => {
    const at = await staged.at(bare);
    for (const platform of PLATFORMS)
      for (const { request } of REDUCING[platform]) {
        const { connectionId } = held[bare][platform];
        const input = discoveryFor(at, platform, connectionId, { request });
        expect(await sendDiscovery(input)).toEqual(refused('feature_off'));
      }
    nothingSent();
  });

  describe.each(WITHOUT_FEATURES)('%s: the token of the sign-in', (stage) => {
    const [pause] = REDUCING.google;
    if (pause === undefined) throw new Error('no sample');
    const sendWith = async (connectionId: string) => {
      const row = { ...rowFor(stage, pause), connectionId };
      return sendWire(sampleInput(await staged.at(stage), row, pause));
    };
    /** Signs in as if it had been before the stage: `createConnection` itself asks no plan. */
    const signedIn = async (endsInMs: number | null) =>
      signIn(await staged.at(stage), 'google', endsInMs);

    it('is used as long as it lives, also in its last minutes', async () => {
      for (const endsInMs of [4 * MINUTE, null]) {
        const { connectionId, access } = await signedIn(endsInMs);
        world.api.length = 0;
        expect((await sendWith(connectionId)).kind).toBe('answered');
        expect(bearer(0)).toBe(onTheWire(access));
      }
      expect(world.tokens).toHaveLength(0);
    });

    // The features can go between the first check, which reads them from a cache, and this one.
    it('is held for a request that only reduces, and for no other', async () => {
      const { db, actor } = await staged.at(stage);
      const { connectionId, access } = await signedIn(60 * MINUTE);
      const first = (reduces?: boolean) =>
        connectionSource({
          db,
          actor,
          platform: 'google',
          connectionId,
          ...(reduces === undefined ? {} : { reduces }),
        }).first();
      expect(await first()).toEqual(refused('feature_off'));
      expect(await first(false)).toEqual(refused('feature_off'));
      expect(await first(true)).toMatchObject({ value: access });
    });

    // `refreshConnection` (`connectors/oauth/refresh.ts`) renews nothing without the features.
    it('is not renewed once it has run out, or was refused', async () => {
      const over = await signedIn(-1_000);
      expect(await sendWith(over.connectionId)).toEqual(refused('feature_off'));
      nothingSent();
      world.onApi = () => reply(401);
      const dead = await signedIn(60 * MINUTE);
      expect(await sendWith(dead.connectionId)).toEqual(refused('feature_off'));
      expect([world.api.length, world.tokens.length]).toEqual([1, 0]);
    });
  });

  describe('the read-back of a pause under way', () => {
    const rowAt = (stage: Stage, platform: BuiltAdsPlatform): AccountRef =>
      rowOf(platform, held[stage][platform].connectionId, {
        externalId: WIRES[platform].account,
        parentExternalId: WIRES[platform].parent,
      });
    const readOf = (platform: BuiltAdsPlatform) => recorded(platform, WIRES[platform].readBack);

    describe.each(WITHOUT_FEATURES)('%s', (stage) => {
      it.each(PLATFORMS)('%s: leaves, once', async (platform) => {
        const at = await staged.at(stage);
        const row = rowAt(stage, platform);
        const request = readOf(platform);
        for (const over of [{}, { action: { status: 'removed' } }, { state: 'unknown' }]) {
          world.api.length = 0;
          const readBackOf = await putPause(at, row, over);
          expect(
            await sendWire(inputOf(at, row, request, { readBackOf })),
            JSON.stringify(over),
          ).toMatchObject({ kind: 'answered' });
          expect(world.api.map(({ method, body }) => [method, body])).toEqual([
            [request.method, request.body ?? ''],
          ]);
        }
        expect(world.tokens).toHaveLength(0);
        expect(log).not.toHaveBeenCalled();
      });

      it.each(PLATFORMS)('%s: every other read, start and write stays in', async (platform) => {
        const at = await staged.at(stage);
        const row = rowAt(stage, platform);
        const request = readOf(platform);
        const { objectId, others } = WIRES[platform];
        const pause = await putPause(at, row);
        const refusedWith = async (what: string, change: Partial<SendInput>) =>
          expect(await sendWire(inputOf(at, row, request, change)), what).toEqual(
            refused('feature_off'),
          );
        // Another workspace's change, although it names our account and the campaign that is read.
        await refusedWith('of another workspace', { readBackOf: await putPause(tenant, row) });
        await refusedWith('no change', { readBackOf: newId() });
        await refusedWith('no change named', {});
        for (const id of ['', objectId, `${pause} `, pause.toUpperCase()])
          await refusedWith(`no id: ${id}`, { readBackOf: id });
        const unsent = { open_step: null };
        const wrong: Record<string, Parameters<typeof putPause>[2]> = {
          'another campaign': { action: { objectId: otherId(objectId) } },
          'another account': { account_id: newId() },
          ready: { ...unsent, state: 'ready' },
          'sending, and nothing about to leave': unsent,
          applied: { ...unsent, state: 'applied' },
          'a start': { action: { status: 'active' } },
          'a start that says it raises': { action: { status: 'active' }, raising: true },
          'a pause that raises': { raising: true },
          'a budget': { action: { kind: 'set_budget', fromMinor: 2, toMinor: 1 } },
          'an end day': { action: { kind: 'set_end_day', fromDay: null, toDay: '2027-01-01' } },
          'a cap': { action: { kind: 'set_account_cap', moreMinor: 1 } },
        };
        for (const [what, over] of Object.entries(wrong))
          await refusedWith(what, { readBackOf: await putPause(at, row, over) });
        for (const file of others) {
          const other = recorded(platform, file);
          await refusedWith(file, { request: other, readBackOf: pause });
        }
        nothingSent();
        expect(await alarmsOf(at.tenantId)).toEqual({});
        expect(log).not.toHaveBeenCalled();
      });

      it.each(PLATFORMS)(
        '%s: with a token that has run out it stays in, and no token is asked for',
        async (platform) => {
          const at = await staged.at(stage);
          const { connectionId } = await signIn(at, platform, -1_000);
          const row = { ...rowAt(stage, platform), connectionId };
          const readBackOf = await putPause(at, row);
          expect(await sendWire(inputOf(at, row, readOf(platform), { readBackOf }))).toEqual(
            refused('feature_off'),
          );
          nothingSent();
        },
      );
    });

    it.each(PLATFORMS)('%s: not of what is not the account’s own', async (platform) => {
      const off = await adsTenant({ 'advertising.core': false });
      const { connectionId } = await signIn(off, platform);
      const row = { ...rowAt(bare, platform), connectionId };
      const request = readOf(platform);
      const readBackOf = await putPause(off, row);
      const { ids = [] } = inputOf(off, row, request).objects ?? {};
      const foreign = otherId(WIRES[platform].account);
      const cases: Partial<SendInput>[] = [
        { objects: { ids, owned: async () => false } },
        { accountOf: () => foreign },
        // Google's campaign stands in the text of a query, which runs inside the customer.
        ...(platform === 'google'
          ? []
          : [{ objects: { ids: ids.map(otherId), owned: async () => true } }]),
        // Meta's request names the campaign alone.
        ...(platform === 'meta'
          ? []
          : [{ request: recorded(platform, WIRES[platform].readBack, foreign) }]),
      ];
      for (const change of cases)
        expect(await sendWire(inputOf(off, row, request, { readBackOf, ...change }))).toEqual(
          refused('wrong_account'),
        );
      nothingSent();
      expect(await alarmsOf(off.tenantId)).toEqual({ [platform]: cases.length });
    });

    it.each(PLATFORMS)('%s: not while it is stopped or not available', async (platform) => {
      const at = await staged.at(bare);
      const row = rowAt(bare, platform);
      const readBackOf = await putPause(at, row);
      const read = () => sendWire(inputOf(at, row, readOf(platform), { readBackOf }));
      const stopped = refused('platform_stopped', 60_000);
      registerPlatformStop(async (one) => one === platform);
      expect(await read()).toEqual(stopped);
      // The stop comes between the first look and the sending.
      const looks = vi.fn(async () => looks.mock.calls.length > 1);
      registerPlatformStop(looks);
      expect(await read()).toEqual(stopped);
      expect(looks).toHaveBeenCalledTimes(2);
      registerPlatformStop(null);
      vi.stubEnv(ADS_PLATFORMS[platform].env[0] ?? '', '');
      expect(await read()).toEqual(refused('not_available'));
      nothingSent();
    });

    it.each(PLATFORMS)(
      '%s: with the features every read leaves as before, and nobody asks the journal',
      async (platform) => {
        const { account, parent, readBack, others } = WIRES[platform];
        const row = own(platform, { externalId: account, parentExternalId: parent });
        const pause = await putPause(tenant, row);
        const { db, texts } = watched(tenant.db);
        for (const file of [readBack, ...others.slice(0, 3)])
          for (const readBackOf of [undefined, pause, newId()]) {
            // Twelve in a second are more than a platform takes.
            setPaceScopeForTests(`${newId()}:`);
            const change = readBackOf === undefined ? {} : { readBackOf };
            const input = inputOf(tenant, row, recorded(platform, file), change);
            expect((await sendWire({ ...input, db })).kind, file).toBe('answered');
          }
        expect(world.api).toHaveLength(12);
        // The connection is read through it, so the count is of something.
        expect(texts.length).toBeGreaterThan(0);
        expect(texts.filter((text) => text.includes('ads_changes'))).toEqual([]);
      },
    );

    it('a journal that does not answer throws, and nothing was sent', async () => {
      const at = await staged.at(bare);
      const row = rowAt(bare, 'google');
      const db = { tenantId: at.tenantId, read: () => Promise.reject(new Error('down')) };
      const input = inputOf(at, row, readOf('google'), { readBackOf: newId() });
      await expect(sendWire({ ...input, db })).rejects.toThrow('down');
      nothingSent();
    });

    it('neither as a Page nor through discovery', async () => {
      const at = await staged.at(bare);
      const row = rowAt(bare, 'meta');
      const readBackOf = await putPause(at, row);
      const input = inputOf(at, row, readOf('meta'), { readBackOf });
      const page = { ...input, pageId: WIRES.meta.campaign };
      expect(await sendWireAsPage(page)).toEqual(refused('feature_off'));
      const { connectionId } = held[bare].meta;
      const discovery = discoveryFor(at, 'meta', connectionId, { request: input.request });
      expect(await sendDiscovery({ ...discovery, readBackOf } as typeof discovery)).toEqual(
        refused('feature_off'),
      );
      nothingSent();
    });
  });

  describe('the figures of an account the workspace holds', () => {
    /** A new account of the connection that is held, with its claim. */
    async function holding(stage: Stage, platform: BuiltAdsPlatform) {
      const at = await staged.at(stage);
      const row = rowOf(platform, held[stage][platform].connectionId, {
        id: newId(),
        externalId: newAccount(),
        parentExternalId: WIRES[platform].parent,
      });
      const claimId = newId();
      expect(await claimRoute(at, row, claimId)).toBe('new');
      const account = row.externalId as string;
      const ask = (request: WireRequest, change: Partial<SendInput> = {}, of = row) =>
        sendWire(inputOf(at, of, request, { readsFigures: true, ...change }));
      return { at, row, account, claimId, ask };
    }
    const bothLevels = (platform: BuiltAdsPlatform, account: string): WireRequest[] =>
      [FIGURES[platform].account, FIGURES[platform].campaign].map((file) =>
        recorded(platform, file, account),
      );
    /** Microsoft's poll and download, which name the report or nothing. */
    const afterSubmit = (account: string): [poll: WireRequest, download: WireRequest] => {
      const download = recorded('microsoft', 'downloadReport/build', account);
      return [
        recorded('microsoft', 'pollReport/build', account),
        // The store of files whose name the gate of the tests knows.
        { ...download, url: download.url.replace('example0001', 'store') },
      ];
    };

    afterAll(() =>
      withConn('migrator', 'platform', (c) =>
        c.query('delete from platform.ads_routes where tenant_id = any($1::uuid[])', [
          [tenant.tenantId, ...Object.values(staged.tenants).map(({ tenantId }) => tenantId)],
        ]),
      ),
    );

    describe.each(WITHOUT_FEATURES)('%s', (stage) => {
      it.each(PLATFORMS)('%s: leave at both levels, every page', async (platform) => {
        const { account, ask } = await holding(stage, platform);
        const requests = [...bothLevels(platform, account), ...nextPages(platform, account)];
        for (const request of requests)
          expect(await ask(request), String(request.body ?? request.url)).toMatchObject({
            kind: 'answered',
          });
        expect(world.api.map(({ method, body }) => [method, body])).toEqual(
          requests.map(({ method, body }) => [method, body ?? '']),
        );
        expect(world.tokens).toHaveLength(0);
        expect(log).not.toHaveBeenCalled();
      });

      it('microsoft: the three requests of a report leave in turn', async () => {
        const { at, row, account, ask } = await holding(stage, 'microsoft');
        const [poll, download] = afterSubmit(account);
        const [, submit] = bothLevels('microsoft', account) as [WireRequest, WireRequest];
        for (const early of [poll, download])
          expect(await ask(early)).toEqual(refused('feature_off'));
        nothingSent();
        expect(await ask(submit)).toMatchObject({ kind: 'answered' });
        // As the reader of figures writes it down before it asks again.
        await putRow(at, 'ads_reads', { account_id: row.id, kind: 'daily', report_id: REPORT_ID });
        expect(await ask(poll)).toMatchObject({ kind: 'answered' });
        expect(await ask(download)).toMatchObject({ kind: 'answered' });
        expect(world.api.map(({ body }) => body)).toEqual([submit.body, poll.body, '']);
        // The credential goes to no store of files.
        expect(world.api[2]?.headers.authorization).toBeUndefined();
        const other = { ...poll, body: String(poll.body).replace('901', '902') };
        expect(await ask(other)).toEqual(refused('feature_off'));
        expect(world.api).toHaveLength(3);
      });

      it('microsoft: not with the report of another account or without its id', async () => {
        const { at, row, account, ask } = await holding(stage, 'microsoft');
        await putRow(at, 'ads_reads', { account_id: newId(), kind: 'daily', report_id: REPORT_ID });
        await putRow(at, 'ads_reads', { account_id: row.id, kind: 'daily', report_id: null });
        await putRow(tenant, 'ads_reads', { account_id: row.id, report_id: REPORT_ID });
        for (const request of afterSubmit(account))
          expect(await ask(request)).toEqual(refused('feature_off'));
        nothingSent();
      });

      it.each(PLATFORMS)('%s: every other read stays in', async (platform) => {
        const { at, row, account, ask } = await holding(stage, platform);
        const [right] = bothLevels(platform, account) as [WireRequest];
        for (const readsFigures of [undefined, false, 'true', 1])
          expect(await ask(right, { readsFigures } as never)).toEqual(refused('feature_off'));
        for (const file of FIGURES[platform].others)
          expect(await ask(recorded(platform, file, account)), file).toEqual(
            refused('feature_off'),
          );
        // Neither purpose lets out what is the other's.
        const readBackOf = await putPause(at, row);
        const readBack = recorded(platform, WIRES[platform].readBack, account);
        expect(await ask(readBack)).toEqual(refused('feature_off'));
        const crossed = { readsFigures: undefined, readBackOf } as never;
        expect(await ask(right, crossed)).toEqual(refused('feature_off'));
        nothingSent();
        expect(await alarmsOf(at.tenantId)).toEqual({});
      });

      it.each(PLATFORMS)('%s: a change shaped like a read stays in', async (platform) => {
        expect(attackCase('A4-23').title).toBe('A change shaped like a read of figures');
        const { at, account, ask } = await holding(stage, platform);
        const changes = changesLikeReads(platform, account);
        expect(changes.length).toBeGreaterThan(16);
        for (const request of changes)
          expect(await ask(request), JSON.stringify(request)).toEqual(refused('feature_off'));
        nothingSent();
        expect(await alarmsOf(at.tenantId)).toEqual({});
      });

      it.each(PLATFORMS)(
        '%s: with a token that has run out they stay in, and no token is asked for',
        async (platform) => {
          const { at, row, account, ask } = await holding(stage, platform);
          const { connectionId } = await signIn(at, platform, -1_000);
          for (const request of bothLevels(platform, account))
            expect(await ask(request, {}, { ...row, connectionId })).toEqual(
              refused('feature_off'),
            );
          nothingSent();
        },
      );

      it.each(PLATFORMS)('%s: not another workspace’s account', async (platform) => {
        expect(attackCase('A4-25').title).toBe("The figures of another workspace's account");
        const { at, row, ask } = await holding(stage, platform);
        const theirs = { ...own(platform), id: newId(), externalId: newAccount() };
        expect(await claimRoute(tenant, theirs)).toBe('new');
        // The loader of a workspace finds no row of another one.
        const missing = { id: theirs.id, load: async () => null };
        const ofTheirs = { ...row, externalId: theirs.externalId };
        for (const request of bothLevels(platform, theirs.externalId)) {
          expect(await ask(request, { account: missing })).toEqual(refused('no_account'));
          expect(await ask(request, {}, ofTheirs)).toEqual(refused('feature_off'));
          expect(await ask(request, {}, { ...ofTheirs, id: theirs.id })).toEqual(
            refused('feature_off'),
          );
        }
        nothingSent();
        expect(await alarmsOf(at.tenantId)).toEqual({});
      });

      it.each(PLATFORMS)('%s: not an account that was given back', async (platform) => {
        expect(attackCase('A4-26').title).toBe('The figures of an account that was given back');
        const { at, row, account, claimId, ask } = await holding(stage, platform);
        const requests = bothLevels(platform, account);
        if (platform === 'microsoft') {
          await putRow(at, 'ads_reads', { account_id: row.id, report_id: REPORT_ID });
          requests.push(...afterSubmit(account));
        }
        const allStayIn = async (when: string) => {
          for (const request of requests)
            expect(await ask(request), when).toEqual(refused('feature_off'));
        };
        const released = await platformApi().ads_route_remove(
          ...([platform, 'account', account, at.tenantId, claimId, null] as const),
        );
        expect(released).toBe(true);
        await allStayIn('given back');
        // Another workspace may take it two minutes later.
        await withConn('migrator', 'platform', (c) =>
          c.query(
            `update platform.ads_routes
                set claimed_at = claimed_at - interval '1 hour', held_since = held_since - interval '1 hour',
                    released_at = released_at - interval '1 hour', created_at = created_at - interval '1 hour'
              where platform = $1 and kind = 'account' and external_id = $2`,
            [platform, account],
          ),
        );
        expect(await claimRoute(tenant, { ...row, id: newId() })).toBe('new');
        await allStayIn('taken by another');
        nothingSent();
        expect(await alarmsOf(at.tenantId)).toEqual({});
      });
    });

    it.each(PLATFORMS)(
      '%s: a read that names another account is told to staff',
      async (platform) => {
        expect(attackCase('A4-24').title).toBe('Figures of one account that name another one');
        const off = await adsTenant({ 'advertising.core': false });
        const { connectionId } = await signIn(off, platform);
        const account = newAccount();
        const row = {
          ...own(platform, { externalId: account, parentExternalId: WIRES[platform].parent }),
          ...{ id: newId(), connectionId },
        };
        expect(await claimRoute(off, row)).toBe('new');
        const forms = namingAnother(platform, account, newAccount());
        expect(forms.length).toBeGreaterThan(3);
        for (const { request, ...change } of forms) {
          const input = inputOf(off, row, request, { readsFigures: true, ...change });
          expect(await sendWire(input), JSON.stringify(request)).toEqual(refused('wrong_account'));
        }
        nothingSent();
        expect(await alarmsOf(off.tenantId)).toEqual({ [platform]: forms.length });
        await withConn('migrator', 'platform', (c) =>
          c.query('delete from platform.ads_routes where tenant_id = $1::uuid', [off.tenantId]),
        );
      },
    );

    it.each(PLATFORMS)('%s: not while it is stopped or not available', async (platform) => {
      const { account, ask } = await holding(bare, platform);
      const requests = bothLevels(platform, account);
      const stopped = refused('platform_stopped', 60_000);
      registerPlatformStop(async (one) => one === platform);
      for (const request of requests) expect(await ask(request)).toEqual(stopped);
      // The stop comes between the first look and the sending.
      for (const request of requests) {
        const looks = vi.fn(async () => looks.mock.calls.length > 1);
        registerPlatformStop(looks);
        expect(await ask(request)).toEqual(stopped);
        expect(looks).toHaveBeenCalledTimes(2);
      }
      registerPlatformStop(null);
      vi.stubEnv(ADS_PLATFORMS[platform].env[0] ?? '', '');
      for (const request of requests) expect(await ask(request)).toEqual(refused('not_available'));
      nothingSent();
    });

    it.each(PLATFORMS)(
      '%s: with the features they leave as before, and nobody asks for routes or reports',
      async (platform) => {
        const { account, parent } = WIRES[platform];
        // Its route is nobody's.
        const row = own(platform, { externalId: account, parentExternalId: parent });
        const { db, texts } = watched(tenant.db);
        const requests = [
          ...bothLevels(platform, account),
          ...(platform === 'microsoft' ? afterSubmit(account) : []),
          recorded(platform, FIGURES[platform].others[0] as string),
        ];
        for (const request of requests)
          for (const change of [{}, { readsFigures: true as const }]) {
            setPaceScopeForTests(`${newId()}:`);
            const input = { ...inputOf(tenant, row, request, change), db };
            expect((await sendWire(input)).kind, request.url).toBe('answered');
          }
        expect(world.api).toHaveLength(requests.length * 2);
        expect(texts.length).toBeGreaterThan(0);
        expect(texts.filter((text) => /ads_reads|ads_changes/.test(text))).toEqual([]);
        expect(routes.asked).toEqual([]);
      },
    );

    it('a database that does not answer throws, and nothing was sent', async () => {
      const { at, row, account, ask } = await holding(bare, 'microsoft');
      const [poll] = afterSubmit(account);
      const db = { tenantId: at.tenantId, read: () => Promise.reject(new Error('down')) };
      await expect(ask(poll, { db })).rejects.toThrow('down');
      routes.fails = true;
      for (const request of [...bothLevels('microsoft', account), poll])
        await expect(ask(request, {}, row)).rejects.toThrow('down');
      expect(routes.asked).toEqual(Array(4).fill(at.tenantId));
      nothingSent();
    });

    it('neither as a Page nor through discovery', async () => {
      const { at, row, account } = await holding(bare, 'meta');
      const [request] = bothLevels('meta', account) as [WireRequest];
      const input = inputOf(at, row, request, { readsFigures: true });
      expect(await sendWireAsPage({ ...input, pageId: WIRES.meta.campaign })).toEqual(
        refused('feature_off'),
      );
      const discovery = discoveryFor(at, 'meta', held[bare].meta.connectionId, { request });
      expect(await sendDiscovery({ ...discovery, readsFigures: true } as typeof discovery)).toEqual(
        refused('feature_off'),
      );
      nothingSent();
    });
  });
});

describe('line 4: the request and the account', () => {
  let own4: AdsTenant;
  let connection: string;
  /** One alarm, and one line with our ids only. */
  async function onlyAlarm(row: AccountRef, before: number): Promise<void> {
    expect(await alarmsOf(own4.tenantId)).toMatchObject({ [row.platform]: before + 1 });
    expect(log.mock.calls).toEqual([
      ['ads.wrong_account', { tenantId: own4.tenantId, accountId: row.id, platform: row.platform }],
    ]);
    log.mockClear();
    nothingSent();
  }

  beforeAll(async () => {
    own4 = await adsTenant();
    ({ connectionId: connection } = await signIn(own4, 'meta'));
  }, 60_000);

  it.each(PLATFORMS)(
    '%s: every swapped form of the samples sends nothing and raises one alarm',
    async (platform) => {
      const t = await adsTenant();
      const { connectionId } = await signIn(t, platform);
      const forms = SAMPLES[platform].flatMap((sample) =>
        sample.swapped.map((swap) => ({ sample, swap })),
      );
      expect(forms.length).toBeGreaterThan(700);
      let thrown = 0;
      const one = async ({ sample, swap }: (typeof forms)[number]) => {
        const row = rowOf(platform, connectionId, {
          externalId: sample.account,
          parentExternalId: sample.manager,
        });
        const input = inputFor(t, row, {
          request: swap.request,
          accountOf: () => (sample.accountOf === 'throws' ? null : sample.accountOf),
          objects: { ids: [...sample.objects, ...sample.identities], owned: async () => true },
        });
        try {
          expect(await sendWire(input), swap.what).toEqual(refused('wrong_account'));
        } catch (error) {
          // A header written twice or a method override: a mistake of our own code.
          expect((error as Error).message, swap.what).toMatch(
            /^advertising request: (header repeated|method override)$/,
          );
          expect(swap.what).toMatch(/repeated|override/);
          thrown += 1;
        }
      };
      const queue = forms.values();
      await Promise.all(
        Array.from({ length: 8 }, async () => {
          for (const form of queue) await one(form);
        }),
      );
      nothingSent();
      expect(thrown).toBeLessThan(forms.length / 2);
      expect(await alarmsOf(t.tenantId)).toEqual({ [platform]: forms.length });
      expect(log).toHaveBeenCalledTimes(forms.length);
    },
    120_000,
  );

  const throws = () => {
    throw new Error('customer 999 of the other tenant');
  };
  const cases: [string, Partial<SendInput>][] = [
    ['accountOf names another account', { accountOf: () => '999' }],
    ['accountOf throws', { accountOf: throws }],
    ['accountOf answers nothing', { accountOf: (() => undefined) as unknown as () => null }],
    [
      'accountOf answers a promise',
      { accountOf: (async () => READS.meta.externalId) as unknown as () => null },
    ],
    ['owned throws', { objects: { ids: ['1'], owned: throws } }],
    ['owned rejects', { objects: { ids: ['1'], owned: async () => throws() } }],
    ['owned says no', { objects: { ids: ['1'], owned: async () => false } }],
    [
      'owned answers a promise of 1',
      { objects: { ids: ['1'], owned: (async () => 1) as unknown as () => Promise<boolean> } },
    ],
    [
      'the request names an object that is not in the list',
      { ...changeOfObject, objects: { ids: ['555000112'], owned: async () => true } },
    ],
    [
      'owned is missing',
      { objects: { ids: ['1'] } as unknown as NonNullable<SendInput['objects']> },
    ],
    [
      'no account is named and no objects are given',
      { ...changeOfObject, objects: undefined as never },
    ],
  ];
  it.each(cases)('wrong_account: %s', async (_, change) => {
    const row = rowOf('meta', connection);
    const before = (await alarmsOf(own4.tenantId)).meta ?? 0;
    expect(await sendWire(inputFor(own4, row, change))).toEqual(refused('wrong_account'));
    await onlyAlarm(row, before);
  });

  it('wrong_account: a connected row without a connection, and a managed one with one', async () => {
    for (const change of [{ connectionId: null }, { origin: 'managed' as const }]) {
      const row = rowOf('meta', connection, change);
      const before = (await alarmsOf(own4.tenantId)).meta ?? 0;
      expect(await sendWire(inputFor(own4, row))).toEqual(refused('wrong_account'));
      await onlyAlarm(row, before);
    }
  });

  it('wrong_account: the connection is of another platform than the row', async () => {
    const row = rowOf('google', connection);
    expect(await sendWire(inputFor(own4, row))).toEqual(refused('wrong_account'));
    await onlyAlarm(row, 0);
  });

  it('answers the same when the alarm cannot be noted', async () => {
    database.noteFails = true;
    const before = await alarmsOf(tenant.tenantId);
    const row = own('meta');
    const input = inputFor(tenant, row, { accountOf: throws });
    expect(await sendWire(input)).toEqual(refused('wrong_account'));
    expect(await alarmsOf(tenant.tenantId)).toEqual(before);
    // The whole line, and no search for the number in what was thrown: a random id can hold it.
    const { tenantId } = tenant;
    expect(log.mock.calls).toEqual([
      ['ads.wrong_account', { tenantId, accountId: row.id, platform: 'meta' }],
    ]);
    nothingSent();
  });

  it('a request no wire builds is a TypeError without its address', async () => {
    const { request } = READS.meta;
    const bad: Partial<SendInput>[] = [
      { hosts: ['evil.example.test'] },
      { request: { ...request, url: 'https://graph.facebook.com.evil.test/v27.0/act_2345678901' } },
      { request: { ...request, secrets: ['oauthAccessToken'] } },
      { request: { ...request, method: 'POST', body: '{"a":"{{secret:oauthAccessToken}}"}' } },
    ];
    for (const change of bad) {
      const error = await send('meta', change).then(
        () => null,
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(TypeError);
      expect(String((error as Error).stack)).not.toMatch(/act_2345678901|evil/);
    }
    nothingSent();
  });

  it.each([
    ['a field', '555000111?fields=access_token'],
    ['a field beside others', '555000111?fields=id,name,access_token'],
    ['a field percent-encoded', '555000111?fields=id%2Caccess%5Ftoken'],
    ['a field in other letters', '555000111?FIELDS=Access_Token'],
    ['a second list of fields', '555000111?fields=id&fields=access_token'],
    ['the other field with the token', '555000111?fields=id%2Cpage_token'],
    ['a field of a field', '555000111?fields=from%7Bid%2Caccess_token%7D'],
    ['a field of the own account', 'act_2345678901?fields=owner%7Baccess_token%7D'],
    ['Pages as a field, which bring it unasked', 'act_2345678901?fields=promote_pages'],
    ['the list of a user’s Pages as a field', '555000111?fields=accounts%7Bid%7D'],
    ['the list of a user’s Pages', '555000111/accounts'],
    ['the Pages of a business', '555000111/owned_pages'],
    ['the path of a token', '555000111/access_tokens'],
  ])('no request can ask Meta for the token of a Page: %s', async (_, tail) => {
    const joint = tail.includes('?') ? '&' : '?';
    const url = `https://graph.facebook.com/v27.0/${tail}${joint}appsecret_proof={{secret:appSecretProof}}`;
    const request: WireRequest = { ...READS.meta.request, url };
    world.onApi = () => reply(200, { access_token: 'the-token-of-the-page' });
    const objects = { ids: ['555000111'], owned: async () => true };
    const accountOf = () => (tail.startsWith('act_') ? READS.meta.externalId : null);
    const sent = send('meta', { request, accountOf, objects });
    await expect(sent).rejects.toThrow(new TypeError('advertising request: the token of a Page'));
    nothingSent();
  });

  it('nor in the answer to a change; the Page itself can still be read', async () => {
    const { request = READS.meta.request, ...more } = changeOfObject;
    const body = '{"status":"PAUSED","fields":["id","access_token"]}';
    await expect(send('meta', { ...more, request: { ...request, body } })).rejects.toThrow(
      TypeError,
    );
    nothingSent();
    const url = request.url.replace('?', '?fields=id%2Cname&');
    const read = { ...READS.meta.request, url };
    expect((await send('meta', { ...more, request: read })).kind).toBe('answered');
  });

  it('leaves the words of a search alone', async () => {
    const url =
      'https://graph.facebook.com/v27.0/search?type=adinterest&q=yellow%20pages%20accounts%20access_token&appsecret_proof={{secret:appSecretProof}}';
    const search = {
      request: { ...READS.meta.request, url },
      accountOf: () => null,
      objects: { ids: [], owned: async () => true },
    };
    expect((await send('meta', search)).kind).toBe('answered');
  });

  it('refuses none of the samples of Meta for its fields', async () => {
    const samples = SAMPLES.meta.filter(
      (sample) => sample.kind !== 'manager' && !/\/me\/(ad)?accounts\?/.test(sample.request.url),
    );
    expect(samples.length).toBeGreaterThan(20);
    let answered = 0;
    for (const sample of samples) {
      const row = own('meta', { externalId: sample.account, parentExternalId: sample.manager });
      const answer = await sendWire(
        inputFor(tenant, row, {
          request: sample.request,
          accountOf: () => (sample.accountOf === 'throws' ? null : sample.accountOf),
          objects: { ids: [...sample.objects, ...sample.identities], owned: async () => true },
          priority: 'safety',
        }),
      );
      // Two changes of one object within its 30 seconds: that far the request has passed.
      if (answer.kind === 'answered') answered += 1;
      else expect(answer, sample.request.url).toMatchObject({ reason: 'paced' });
    }
    expect(world.api).toHaveLength(answered);
    expect(answered).toBeGreaterThan(samples.length / 2);
    expect(log).not.toHaveBeenCalled();
  }, 30_000);
});

describe('line 5: the credential', () => {
  it('sign_in_again: the connection of another tenant', async () => {
    const other = await adsTenant();
    const { connectionId } = await signIn(other, 'meta');
    expect(await sendWire(inputFor(tenant, rowOf('meta', connectionId)))).toEqual(
      refused('sign_in_again'),
    );
    nothingSent();
    expect((await sendWire(inputFor(other, rowOf('meta', connectionId)))).kind).toBe('answered');
  });

  it('sign_in_again: no connection, or one that was never signed in', async () => {
    const { connectionId } = await signIn(tenant, 'meta', 'never');
    for (const id of [newId(), 'no-id', connectionId])
      expect(await sendWire(inputFor(tenant, rowOf('meta', id)))).toEqual(refused('sign_in_again'));
    nothingSent();
  });

  it('no_account: a disabled connection', async () => {
    const { connectionId } = await signIn(tenant, 'meta');
    await updateConnection(tenant.db, tenant.actor, {
      id: connectionId,
      expectedVersion: 1,
      status: 'disabled',
    });
    expect(await sendWire(inputFor(tenant, rowOf('meta', connectionId)))).toEqual(
      refused('no_account'),
    );
    nothingSent();
  });

  it('not_available: the box cannot be opened here', async () => {
    vi.stubEnv('TENANT_SECRETS_KEYS', '');
    expect(await send('meta')).toEqual(refused('not_available'));
    nothingSent();
  });

  it('refuses a body that holds a credential value, the refresh token and the app secret too', async () => {
    const { request } = changeOfObject;
    for (const value of [signIns.meta.access, signIns.meta.refresh, app.appSecret]) {
      const body = JSON.stringify({ name: Buffer.from(value).toString('base64') });
      const input = { ...changeOfObject, request: { ...(request as WireRequest), body } };
      await expect(send('meta', input)).rejects.toThrow(
        new TypeError('advertising request: a credential in the body'),
      );
    }
    nothingSent();
  });

  it('refreshes a token that ends within 5 minutes, before the call', async () => {
    const held = await signIn(tenant, 'meta', 4 * MINUTE);
    const fresh = mark('access');
    world.onToken = () =>
      reply(200, { access_token: fresh, expires_in: 3600, refresh_token: mark('refresh') });
    const row = rowOf('meta', held.connectionId);
    expect((await sendWire(inputFor(tenant, row))).kind).toBe('answered');
    expect((await sendWire(inputFor(tenant, row))).kind).toBe('answered');
    expect(world.tokens).toHaveLength(1);
    expect(world.api.map((req) => req.headers.authorization)).toEqual(
      [fresh, fresh].map(onTheWire),
    );
  });

  it('uses a token that ends in 6 minutes as it is', async () => {
    const held = await signIn(tenant, 'meta', 6 * MINUTE);
    expect((await sendWire(inputFor(tenant, rowOf('meta', held.connectionId)))).kind).toBe(
      'answered',
    );
    expect(world.tokens).toHaveLength(0);
    expect(bearer(0)).toBe(onTheWire(held.access));
  });

  it.each([
    ['sign_in_again', null, () => reply(400, { error: 'invalid_grant' })],
    ['paced', 60_000, () => reply(503)],
    ['paced', 60_000, () => reply(429)],
  ] as const)('a refresh refused: %s', async (reason, wait, onToken) => {
    const held = await signIn(tenant, 'meta', 4 * MINUTE);
    world.onToken = onToken;
    const row = rowOf('meta', held.connectionId);
    expect(await sendWire(inputFor(tenant, row))).toEqual(refused(reason, wait));
    expect(world.tokens).toHaveLength(1);
    expect(world.api).toHaveLength(0);
  });

  it.each([
    ['dns_failed', 'paced', 60_000],
    ['tls', 'paced', 60_000],
    ['response_too_large', 'paced', 60_000],
    ['timeout', 'paced', 60_000],
    ['host_blocked', 'not_available', null],
    ['self_host', 'not_available', null],
  ] as const)('a refresh the gate ends with %s: %s', async (code, reason, wait) => {
    const held = await signIn(tenant, 'meta', 4 * MINUTE);
    setEgressForTests(failing(code));
    const row = rowOf('meta', held.connectionId);
    expect(await sendWire(inputFor(tenant, row))).toEqual(refused(reason, wait));
  });
});

/** A gate that ends every call with the code, as the gate does: with the call in the error. */
function failing(code: EgressErrorCode): Egress {
  return {
    check: world.gate().check,
    request: async (req) => {
      const { hostname: host, pathname: path } = new URL(req.url);
      throw new EgressError(code, { method: req.method, host, path }, `${code} at ${req.url}`);
    },
  };
}

describe('line 6: holds and pacing', () => {
  it('a 429 stops the account for the time it names, and no other account', async () => {
    world.onApi = () => reply(429, {}, { 'retry-after': '120' });
    expect(await send('meta')).toMatchObject({ kind: 'answered', response: { status: 429 } });
    const held = await send('meta');
    expect(held).toMatchObject({ kind: 'not_sent', reason: 'paced' });
    if (held.kind === 'not_sent') {
      expect(held.retryAfterMs).toBeGreaterThan(110_000);
      expect(held.retryAfterMs).toBeLessThanOrEqual(120_000);
    }
    expect(await send('meta', { priority: 'safety' })).toMatchObject({ reason: 'paced' });
    expect(world.api).toHaveLength(1);
    expect((await send('google')).kind).toBe('answered');
  });

  it('noteRate stops the account by its platform id', async () => {
    await noteRate({
      platform: 'meta',
      accountId: READS.meta.externalId,
      retryAfterMs: 90_000,
    });
    expect(await send('meta')).toMatchObject({ kind: 'not_sent', reason: 'paced' });
    nothingSent();
  });

  it('a stop of Google’s results holds back no pause, and one of the account no results', async () => {
    const sampleOf = (operation: string) => {
      const s = SAMPLES.google.find((one) => one.operation === operation);
      if (s === undefined) throw new Error(`no sample ${operation}`);
      return s;
    };
    const call = (operation: string, change: Partial<SendInput> = {}) => {
      const { account: externalId, manager, objects, request } = sampleOf(operation);
      const row = own('google', { externalId, parentExternalId: manager });
      return sendWire(
        inputFor(tenant, row, {
          request,
          accountOf: () => externalId,
          objects: { ids: objects, owned: async () => true },
          ...change,
        }),
      );
    };
    const results = () => call('sendResults');
    const pause = () => call('setStatus', { priority: 'safety' });
    const stopping = (host: string) => {
      setPaceScopeForTests(`${newId()}:`);
      world.api.length = 0;
      world.onApi = (req) =>
        req.headers.host === host ? reply(429, {}, { 'retry-after': '3600' }) : reply(200);
    };
    const waitsTheHour = (answer: SendAnswer) => {
      expect(answer).toMatchObject({ kind: 'not_sent', reason: 'paced' });
      if (answer.kind === 'not_sent') expect(answer.retryAfterMs).toBeGreaterThan(3_500_000);
    };

    stopping('datamanager.googleapis.com');
    expect(await results()).toMatchObject({ kind: 'answered', response: { status: 429 } });
    expect(await pause()).toMatchObject({ kind: 'answered', response: { status: 200 } });
    waitsTheHour(await results());
    expect(world.api.map((req) => req.headers.host)).toEqual([
      'datamanager.googleapis.com',
      'googleads.googleapis.com',
    ]);

    stopping('googleads.googleapis.com');
    expect(await pause()).toMatchObject({ kind: 'answered', response: { status: 429 } });
    expect(await results()).toMatchObject({ kind: 'answered', response: { status: 200 } });
    waitsTheHour(await pause());
    expect(world.api).toHaveLength(2);
  });

  it('a second change of one Meta object waits for the object, a read of it does not', async () => {
    expect((await send('meta', changeOfObject)).kind).toBe('answered');
    // The window is a fixed one of 30 seconds: near its end the second change may go out.
    const second = await send('meta', changeOfObject);
    if (second.kind !== 'answered') expect(second).toMatchObject({ reason: 'paced' });
    database.takes.length = 0;
    await send('meta', changeOfObject);
    await send('meta', { cost: 3, priority: 'safety' });
    const buckets = database.takes.map((take) => [
      take.bucket.replace(/^.*?:/, ''),
      take.cost,
      take.tenant === null,
    ]);
    expect(buckets).toContainEqual(['object:555000111', 1, true]);
    expect(buckets.at(-1)).toEqual(['app', 3, true]);
  });

  it('a cost that no window holds is a TypeError, and nothing is sent', async () => {
    await expect(send('meta', { cost: 21 })).rejects.toThrow(TypeError);
    nothingSent();
  });
});

describe('line 7: sent or not', () => {
  it('lost: a timeout after the server took the request', async () => {
    const gate = world.gate();
    setEgressForTests({
      check: gate.check,
      request(req, policy) {
        expect(policy.timeoutMs).toBe(15_000);
        return gate.request(req, { ...policy, timeoutMs: 1_000 });
      },
    });
    world.onApi = () => ({ hang: true });
    expect(await send('meta', changeOfObject)).toEqual({ kind: 'lost', code: 'timeout' });
    expect(world.api).toHaveLength(1);
    expect(world.api[0]?.body).toBe('{"status":"PAUSED"}');
  });

  it('lost: an answer larger than the request allows', async () => {
    world.onApi = () => reply(200, 'x'.repeat(200));
    const request = { ...READS.meta.request, maxResponseBytes: 100 };
    expect(await send('meta', { request })).toEqual({ kind: 'lost', code: 'response_too_large' });
    expect(world.api).toHaveLength(1);
  });

  const HOST = READS.meta.host;
  /** A port that speaks no TLS, and one where nobody listens. */
  async function port(speaks: boolean): Promise<{ port: number; close: () => Promise<void> }> {
    const sockets = new Set<net.Socket>();
    const server = net.createServer((socket) => {
      sockets.add(socket);
      socket.on('error', () => {});
      socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port: at } = server.address() as AddressInfo;
    if (!speaks) await new Promise((resolve) => server.close(resolve));
    const close = async () => {
      for (const socket of sockets) socket.destroy();
      if (server.listening) await new Promise((resolve) => server.close(resolve));
    };
    return { port: at, close };
  }
  it.each([
    ['connect_failed', false, { kind: 'lost', code: 'connect_failed' }],
    ['tls', true, refused('paced', 60_000)],
  ] as const)('%s', async (_, speaks, expected) => {
    const at = await port(speaks);
    setEgressForTests(world.gate({ connect: { [HOST]: { address: '127.0.0.1', port: at.port } } }));
    expect(await send('meta')).toEqual(expected);
    await at.close();
    nothingSent();
  });

  it.each([
    ['dns_failed', { resolve: {} }, refused('paced', 60_000)],
    ['address_not_public', { resolve: { [HOST]: ['10.0.0.1'] } }, refused('not_available')],
    ['host_blocked', { blocked: [HOST] }, refused('not_available')],
    ['self_host', { selfDomains: [HOST] }, refused('not_available')],
  ] as const)('%s', async (_, change, expected) => {
    setEgressForTests(world.gate(change as never));
    expect(await send('meta')).toEqual(expected);
    nothingSent();
  });

  const BUGS: EgressErrorCode[] = [
    'scheme',
    'credentials_in_url',
    'ip_literal',
    'port',
    'host_not_allowed',
    'header_not_allowed',
    'secret_unknown',
    'body_too_large',
    'too_many_redirects',
  ];
  it.each(BUGS)('%s is a bug: thrown without the address', async (code) => {
    setEgressForTests(failing(code));
    const error = await send('meta').then(
      () => null,
      (e: unknown) => e as Error,
    );
    expect(error?.message).toBe(`advertising transport: ${code}`);
    expect(error?.cause).toBeUndefined();
    expect(`${error?.stack} ${JSON.stringify(error)}`).not.toMatch(/graph\.facebook|act_/);
  });

  it('an unknown error of the gate is thrown without its text', async () => {
    setEgressForTests({
      check: world.gate().check,
      request: async (req) => {
        throw new Error(`at ${req.url} ${JSON.stringify(req.secrets)}`);
      },
    });
    await expect(send('meta')).rejects.toThrow(/^advertising transport: unexpected$/);
  });

  it.each([400, 403, 404, 500, 503])('a %d is an answer, and is not repeated', async (status) => {
    world.onApi = () => reply(status, { error: status });
    expect(await send('meta')).toMatchObject({ kind: 'answered', response: { status } });
    expect(world.api).toHaveLength(1);
  });
});

describe('line 8: a 401', () => {
  const only = (token: string) => () => (req: { headers: Record<string, string> }) =>
    reply(req.headers.authorization === onTheWire(token) ? 200 : 401);
  const refreshed = (access: string) => () =>
    reply(200, { access_token: access, expires_in: 7200, refresh_token: mark('refresh') });

  it('refreshes by force once, and sends once more', async () => {
    const held = await signIn(tenant, 'meta');
    const fresh = mark('access');
    world.onApi = only(fresh)();
    world.onToken = refreshed(fresh);
    const answer = await sendWire(inputFor(tenant, rowOf('meta', held.connectionId)));
    expect(answer).toMatchObject({ kind: 'answered', response: { status: 200 } });
    expect(world.tokens).toHaveLength(1);
    expect(world.tokens[0]?.body).toContain('grant_type=refresh_token');
    expect(world.api.map((req) => req.headers.authorization)).toEqual(
      [held.access, fresh].map(onTheWire),
    );
    // The proof belongs to the token it goes with.
    expect(new Set(world.api.map((req) => req.query.appsecret_proof)).size).toBe(2);
  });

  it('the repeat of a change of one object is not held by the first try', async () => {
    const held = await signIn(tenant, 'meta');
    const fresh = mark('access');
    world.onApi = only(fresh)();
    world.onToken = refreshed(fresh);
    const answer = await sendWire(
      inputFor(tenant, rowOf('meta', held.connectionId), changeOfObject),
    );
    expect(answer).toMatchObject({ kind: 'answered', response: { status: 200 } });
    expect(world.api).toHaveLength(2);
  });

  it('a second 401 is the answer: two requests, one refresh', async () => {
    const held = await signIn(tenant, 'meta');
    world.onApi = () => reply(401, { error: 'no right' });
    world.onToken = refreshed(mark('access'));
    const answer = await sendWire(inputFor(tenant, rowOf('meta', held.connectionId)));
    expect(answer).toMatchObject({ kind: 'answered', response: { status: 401 } });
    expect(textOf(answer)).toContain('no right');
    expect([world.api.length, world.tokens.length]).toEqual([2, 1]);
  });

  it('for a token without an end the 401 is the answer', async () => {
    const held = await signIn(tenant, 'meta', null);
    world.onApi = () => reply(401);
    const answer = await sendWire(inputFor(tenant, rowOf('meta', held.connectionId)));
    expect(answer).toMatchObject({ kind: 'answered', response: { status: 401 } });
    expect([world.api.length, world.tokens.length]).toEqual([1, 0]);
  });

  it('for a request without a token the 401 is the answer', async () => {
    world.onApi = () => reply(401);
    const url = 'https://store.blob.core.windows.net/reports/one.zip?sig=abc';
    const answer = await send('microsoft', {
      request: { method: 'GET', url, headers: {}, secrets: [] },
      accountOf: () => null,
    });
    expect(answer).toMatchObject({ kind: 'answered', response: { status: 401 } });
    expect([world.api.length, world.tokens.length]).toEqual([1, 0]);
  });

  it('when the refresh brings the refused token again the 401 is the answer', async () => {
    const held = await signIn(tenant, 'meta');
    world.onApi = () => reply(401);
    world.onToken = refreshed(held.access);
    const answer = await sendWire(inputFor(tenant, rowOf('meta', held.connectionId)));
    expect(answer).toMatchObject({ kind: 'answered', response: { status: 401 } });
    expect([world.api.length, world.tokens.length]).toEqual([1, 1]);
  });

  it.each([
    ['sign_in_again', null, () => reply(400, { error: 'invalid_grant' })],
    ['paced', 60_000, () => reply(500)],
  ] as const)('a refresh refused after it: %s', async (reason, wait, onToken) => {
    const held = await signIn(tenant, 'meta');
    world.onApi = () => reply(401);
    world.onToken = onToken;
    const answer = await sendWire(inputFor(tenant, rowOf('meta', held.connectionId)));
    expect(answer).toEqual(refused(reason, wait));
    expect([world.api.length, world.tokens.length]).toEqual([1, 1]);
  });

  it('takes the token another process stored meanwhile, and spends no refresh token', async () => {
    const held = await signIn(tenant, 'meta');
    const fresh = mark('access');
    world.onApi = async (req) => {
      if (req.headers.authorization === onTheWire(fresh)) return reply(200);
      const tokens = { access: fresh, refresh: mark('refresh'), endsInMs: 2 * 60 * MINUTE };
      await putTokens(tenant, held.connectionId, tokens, 'refresh');
      return reply(401);
    };
    const answer = await sendWire(inputFor(tenant, rowOf('meta', held.connectionId)));
    expect(answer).toMatchObject({ kind: 'answered', response: { status: 200 } });
    expect([world.api.length, world.tokens.length]).toEqual([2, 0]);
  });

  it('waits for a refresh that another process has begun, and does not refresh its token', async () => {
    const held = await signIn(tenant, 'meta', 30 * MINUTE);
    const fresh = mark('access');
    const def = getConnector('meta_ads');
    if (def === undefined) throw new Error('no connector');
    let stored: Promise<unknown> | undefined;
    world.onApi = async (req) => {
      if (req.headers.authorization === onTheWire(fresh)) return reply(200);
      const lease = await claimRefreshLease(tenant.db, tenant.actor, held.connectionId, def);
      if (lease === null) throw new Error('no lease');
      const tokens = { access: fresh, refresh: mark('refresh'), endsInMs: 40 * MINUTE };
      stored = new Promise((resolve) => setTimeout(resolve, 600)).then(() =>
        putTokens(tenant, held.connectionId, tokens, 'refresh', lease),
      );
      return reply(401);
    };
    const answer = await sendWire(inputFor(tenant, rowOf('meta', held.connectionId)));
    await stored;
    expect(answer).toMatchObject({ kind: 'answered', response: { status: 200 } });
    expect([world.api.length, world.tokens.length]).toEqual([2, 0]);
  });

  it('checks the body again for the new token', async () => {
    const held = await signIn(tenant, 'meta');
    const fresh = mark('access');
    world.onApi = () => reply(401);
    world.onToken = refreshed(fresh);
    const request = {
      ...(changeOfObject.request as WireRequest),
      body: JSON.stringify({ name: fresh }),
    };
    const input = { ...changeOfObject, request };
    await expect(
      sendWire(inputFor(tenant, rowOf('meta', held.connectionId), input)),
    ).rejects.toThrow(new TypeError('advertising request: a credential in the body'));
    expect(world.api).toHaveLength(1);
  });

  it('a stop that came with the first answer holds the repeat', async () => {
    const held = await signIn(tenant, 'meta');
    world.onApi = async () => {
      await noteRate({ platform: 'meta', accountId: null, retryAfterMs: 90_000 });
      return reply(401);
    };
    world.onToken = refreshed(mark('access'));
    const answer = await sendWire(inputFor(tenant, rowOf('meta', held.connectionId)));
    expect(answer).toMatchObject({ kind: 'not_sent', reason: 'paced' });
    expect(world.api).toHaveLength(1);
  });
});

describe('line 9: the clean answer', () => {
  /** The ways a vendor can write a value back. */
  const written = (value: string) => ({
    plain: value,
    percent: encodeURIComponent(value),
    small: encodeURIComponent(value).replace(/%[0-9A-F]{2}/g, (hex) => hex.toLowerCase()),
    json: JSON.stringify(value),
    slashes: JSON.stringify(value).replaceAll('/', '\\/'),
    base64: Buffer.from(value).toString('base64'),
    base64url: Buffer.from(value).toString('base64url'),
  });

  function expectClean(answer: SendAnswer, values: readonly string[]): void {
    if (answer.kind !== 'answered') throw new Error(`not answered: ${JSON.stringify(answer)}`);
    const { headers, body } = answer.response;
    const text = `${JSON.stringify(headers)}\n${Buffer.from(body).toString('utf8')}`;
    expect(text).toContain('[secret]');
    for (const value of values)
      for (const form of [...Object.values(written(value)), ...secretForms(value)])
        expect(text.includes(form), 'a credential in the answer').toBe(false);
  }

  /** Writes every value in every form into the body, and in the forms of ASCII into a header. */
  const echo = (values: readonly string[], status = 200) =>
    reply(
      status,
      values.flatMap((value) => Object.values(written(value))).join(' | '),
      Object.fromEntries(
        values.flatMap((value, i) => [
          [`x-echo-${i}`, encodeURIComponent(value)],
          [`x-echo64-${i}`, Buffer.from(value).toString('base64')],
        ]),
      ),
    );

  it.each(PLATFORMS)('%s: no value of the call comes back in any form', async (platform) => {
    const { access, refresh } = signIns[platform];
    const values = [access, refresh, app.appSecret, basicOf(app)];
    if (platform === 'meta')
      values.push(createHmac('sha256', app.appSecret).update(access).digest('hex'));
    if (platform === 'microsoft') values.push(app.developerToken);
    if (platform === 'tiktok') values.push(app.clientId);
    world.onApi = () => echo(values, 400);
    expectClean(await send(platform), values);
    expect(JSON.stringify(log.mock.calls)).toBe('[]');
  });

  it('after a refresh the values of both tries are gone', async () => {
    const held = await signIn(tenant, 'meta');
    const [access, refresh] = [mark('access'), mark('refresh')];
    world.onToken = () =>
      reply(200, { access_token: access, expires_in: 7200, refresh_token: refresh });
    const proof = (token: string) =>
      createHmac('sha256', app.appSecret).update(token).digest('hex');
    const values = [
      ...[held.access, held.refresh, access, refresh, app.appSecret],
      ...[proof(held.access), proof(access)],
    ];
    world.onApi = () => echo(values, 401);
    const answer = await sendWire(inputFor(tenant, rowOf('meta', held.connectionId)));
    expect(world.api).toHaveLength(2);
    expectClean(answer, values);
  });

  it('a refresh before the call: the refresh token it was made with is gone too', async () => {
    const held = await signIn(tenant, 'meta', 4 * MINUTE);
    const [access, refresh] = [mark('access'), mark('refresh')];
    world.onToken = () =>
      reply(200, { access_token: access, expires_in: 7200, refresh_token: refresh });
    const values = [held.refresh, access, refresh, app.appSecret];
    world.onApi = () => echo(values);
    const answer = await sendWire(inputFor(tenant, rowOf('meta', held.connectionId)));
    expect([world.api.length, world.tokens.length]).toEqual([1, 1]);
    expectClean(answer, values);
  });

  it('leaves bytes that are no text as they are', async () => {
    const bytes = new Uint8Array(512).map((_, i) => i % 256);
    world.onApi = () => ({ status: 200, body: bytes });
    const answer = await send('meta');
    if (answer.kind !== 'answered') throw new Error('not answered');
    expect(Buffer.from(answer.response.body).equals(Buffer.from(bytes))).toBe(true);
  });
});

it('the platforms of the table are those of the cases', () => {
  expect(Object.keys(ADS_PLATFORMS).sort()).toEqual([...PLATFORMS].sort());
});
