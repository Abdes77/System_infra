// The world of the tests of the advertising transport: one local HTTPS server that stands for all
// platforms behind the real gate, tenants with their own sign-ins, and the alarms noted for them.
// Nothing leaves the machine. Every credential value is made here and marked, so that a test can
// look for it.
//
// A test file that uses `startPlatforms` or `stubAds` undoes them itself: `setEgressForTests(null)`,
// `setPaceScopeForTests(null)`, `vi.unstubAllEnvs()`.
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { type Actor, getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { Egress } from '@erp/egress';
import {
  createTestEgress,
  type RecordedRequest,
  startTestServer,
  type TestEgressOptions,
  type TestHandler,
  type TestReply,
} from '@erp/egress/testing';
import { vi } from 'vitest';
import type {
  AccountRef,
  SendInput,
  sendDiscovery,
} from '../../../src/advertising/transport/index.ts';
import {
  ADS_PLATFORMS,
  type BuiltAdsPlatform,
} from '../../../src/advertising/transport/platforms.ts';
import type { WireRequest } from '../../../src/advertising/transport/wire-types.ts';
import {
  type ConnectorOAuth,
  createConnection,
  getConnector,
  sealSecrets,
  storeTokens,
} from '../../../src/connectors/index.ts';
import { runtimeReader } from '../../../src/middleware/tenant-state.ts';
import { seedTenant } from '../../../src/testing.ts';
import { overrideFeatures } from '../../permissions/support.ts';
import { SAMPLES, type Sample } from './requests.ts';

export const PLATFORMS: BuiltAdsPlatform[] = ['google', 'meta', 'microsoft', 'tiktok', 'linkedin'];

const tag = () => newId().replaceAll('-', '').slice(-10);

/** A part that every marked value of this test file has: one search finds them all. */
export const MARKED = randomBytes(6).toString('hex');

/** A credential value with signs that every encoding writes differently. */
export const mark = (kind: string): string =>
  `${kind}-${MARKED}${randomBytes(9).toString('hex')}+/=~&"é`;

/** What a `basic` header of a token request holds of our app (RFC 6749 2.3.1). */
export const basicOf = (app: { clientId: string; appSecret: string }): string => {
  const form = (text: string) => new URLSearchParams([['', text]]).toString().slice(1);
  return Buffer.from(`${form(app.clientId)}:${form(app.appSecret)}`).toString('base64');
};

export const reply = (status: number, body: unknown = {}, headers = {}): TestReply => ({
  status,
  headers: { 'content-type': 'application/json', ...headers },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});

const oauthOf = (platform: BuiltAdsPlatform): ConnectorOAuth =>
  getConnector(ADS_PLATFORMS[platform].connector)?.oauth as ConnectorOAuth;

/** Every host of the table (`*` as `store`), and those of the token endpoints. */
const HOSTS = PLATFORMS.flatMap((platform) => [
  ...ADS_PLATFORMS[platform].hosts.map((host) => host.replace('*', 'store')),
  new URL(oauthOf(platform).tokenUrl).host,
]);

export interface Platforms {
  port: number;
  /** The requests to a platform's API, without those to a token endpoint, oldest first. */
  api: RecordedRequest[];
  /** The requests to a token endpoint. */
  tokens: RecordedRequest[];
  /** What the API answers; default `200 {}`. */
  onApi: TestHandler;
  /** What a token endpoint answers; default 400 `invalid_grant`. */
  onToken: TestHandler;
  /** A gate whose sockets go to the server, with other settings for one case. */
  gate(change?: Partial<TestEgressOptions>): Egress;
  /** Forgets requests and answers. */
  reset(): void;
  close(): Promise<void>;
}

export async function startPlatforms(): Promise<Platforms> {
  const tokenUrls = new Set(PLATFORMS.map((platform) => oauthOf(platform).tokenUrl));
  const server = await startTestServer((req) => {
    if (tokenUrls.has(`https://${req.headers.host}${req.path}`)) {
      world.tokens.push(req);
      return world.onToken(req);
    }
    world.api.push(req);
    return world.onApi(req);
  });
  const world: Platforms = {
    port: server.port,
    api: [],
    tokens: [],
    onApi: () => reply(200),
    onToken: () => reply(400, { error: 'invalid_grant' }),
    gate: (change = {}) =>
      createTestEgress({
        resolve: Object.fromEntries(HOSTS.map((host) => [host, ['127.0.0.1']])),
        allowAddresses: ['127.0.0.1'],
        connect: Object.fromEntries(
          HOSTS.map((host) => [host, { address: '127.0.0.1', port: server.port }]),
        ),
        ...change,
      }),
    reset() {
      world.api.length = 0;
      world.tokens.length = 0;
      world.onApi = () => reply(200);
      world.onToken = () => reply(400, { error: 'invalid_grant' });
    },
    close: () => server.close(),
  };
  return world;
}

/** Sets every variable of the five platforms; the app secret of all is marked. */
export function stubAds(): { appSecret: string; developerToken: string; clientId: string } {
  const values = { appSecret: mark('app'), developerToken: mark('dev'), clientId: mark('client') };
  for (const platform of PLATFORMS)
    for (const name of ADS_PLATFORMS[platform].env) vi.stubEnv(name, '1234567890');
  for (const platform of PLATFORMS) {
    vi.stubEnv(oauthOf(platform).clientIdEnv, values.clientId);
    vi.stubEnv(oauthOf(platform).clientSecretEnv, values.appSecret);
  }
  vi.stubEnv('ADS_MICROSOFT_DEVELOPER_TOKEN', values.developerToken);
  return values;
}

/** Every feature a connected and a managed account of the five platforms needs. */
export const ALL_ON: Readonly<Record<string, boolean>> = {
  'connectors.core': true,
  'connectors.oauth': true,
  'advertising.core': true,
  'advertising.managed': true,
  ...Object.fromEntries(PLATFORMS.map((platform) => [ADS_PLATFORMS[platform].feature, true])),
};

export interface AdsTenant {
  tenantId: string;
  db: TenantDb;
  actor: Actor;
}

/**
 * A workspace with every feature on but those of `change`. They are set once: the transport keeps
 * what it read of a tenant for 30 seconds.
 */
export async function adsTenant(change: Record<string, boolean> = {}): Promise<AdsTenant> {
  const owner = `owner${tag()}@example.test`;
  const { tenantId, users } = await seedTenant({
    subdomain: `ads${tag()}`,
    plan: `plan${tag()}`,
    users: [owner],
  });
  await overrideFeatures(tenantId, { ...ALL_ON, ...change });
  return {
    tenantId,
    db: getTenantDb(tenantId),
    actor: { userId: users[owner] ?? null, staffId: null, requestId: `req-${tag()}` },
  };
}

// ---------------------------------------------------------------------------------------------
// Workspaces at each billing stage (TADHS16e)
// ---------------------------------------------------------------------------------------------

/** Each with the state that `billing_state` gives it, and whether its features are still there. */
const STAGES = {
  unpaid: { state: 'past_due', isOn: true, overdueDays: 2 },
  'read-only': { state: 'restricted', isOn: false, overdueDays: 20 },
  locked: { state: 'shut', isOn: true, overdueDays: 60 },
  closing: { state: 'closed', isOn: true, overdueDays: null },
  'advertising not in the plan': { state: 'active', isOn: false, overdueDays: null },
} as const;
export type Stage = keyof typeof STAGES;
export const STAGE_NAMES = Object.keys(STAGES) as Stage[];
/** The stages at which the door refuses what is no pause. */
export const WITHOUT_FEATURES = STAGE_NAMES.filter((stage) => !STAGES[stage].isOn);

export interface StagedTenants {
  /** Moves the workspace of the stage there, for good; asked again it does nothing. */
  at(stage: Stage): Promise<AdsTenant>;
  /** The workspace of the stage, for what is made before it gets there. */
  tenants: Readonly<Record<Stage, AdsTenant>>;
  /** Undoes what other tests can see. */
  close(): Promise<void>;
}

/**
 * One workspace per stage with every feature from its plan and none by an override, so that the
 * billing state and the plan alone take features away, as they do outside a test. Read-only keeps
 * the features its billing policy names; this one names `core`.
 */
export async function stagedTenants(): Promise<StagedTenants> {
  const plan = `plan${tag()}`;
  const without = `plan${tag()}`;
  const policy = `ro-${tag()}`;
  const sql = (text: string, values: unknown[]) =>
    withConn('migrator', 'platform', (c) => c.query(text, values));
  const made: [Stage, AdsTenant][] = [];
  for (const stage of STAGE_NAMES) {
    const owner = `owner${tag()}@example.test`;
    const { tenantId, users } = await seedTenant({
      subdomain: `ads${tag()}`,
      plan,
      users: [owner],
    });
    const actor = { userId: users[owner] ?? null, staffId: null, requestId: `req-${tag()}` };
    made.push([stage, { tenantId, db: getTenantDb(tenantId), actor }]);
  }
  for (const key of Object.keys(ALL_ON)) {
    await sql('insert into platform.features (key) values ($1) on conflict do nothing', [key]);
    await sql('insert into platform.plan_features (plan_key, feature_key) values ($1, $2)', [
      plan,
      key,
    ]);
  }
  await sql('insert into platform.plans (key, name) values ($1, $1)', [without]);
  await sql(
    'insert into platform.billing_policy (key, name, readonly_features) values ($1, $1, $2)',
    [policy, ['core']],
  );
  await sql('update platform.plans set billing_policy = $2 where key = $1', [plan, policy]);

  const tenants = Object.fromEntries(made) as Record<Stage, AdsTenant>;
  const moved = new Set<Stage>();
  return {
    tenants,
    async at(stage) {
      const tenant = tenants[stage];
      if (moved.has(stage)) return tenant;
      const { state, isOn, overdueDays } = STAGES[stage];
      const { tenantId } = tenant;
      if (overdueDays !== null)
        await sql(
          `insert into platform.tenant_billing (tenant_id, past_due_since)
           values ($1::uuid, now() - make_interval(days => $2::int))
           on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
          [tenantId, overdueDays],
        );
      else if (stage === 'closing')
        await sql(`update platform.tenants set status = 'closed' where id = $1::uuid`, [tenantId]);
      else await sql('select platform_api.tenant_set_plan($1::uuid, $2)', [tenantId, without]);
      moved.add(stage);
      // Read as the door reads it: a stage that is not the one named would prove nothing.
      const now = await runtimeReader().get(tenantId);
      const isThere = Object.keys(ALL_ON).map((key) => now?.features.includes(key));
      if (now?.billing.state !== state || isThere.some((on) => on !== isOn))
        throw new Error(`the workspace is not at the stage ${stage}`);
      return tenant;
    },
    async close() {
      await sql('update platform.plans set billing_policy = null where key = $1', [plan]);
      await sql('delete from platform.billing_policy where key = $1', [policy]);
    },
  };
}

export interface SignIn {
  connectionId: string;
  access: string;
  refresh: string;
}

/** Stores an access token, and the refresh token when one is given, as a sign-in or refresh does. */
export const putTokens = (
  tenant: AdsTenant,
  connectionId: string,
  tokens: { access: string; refresh?: string; endsInMs: number | null; scopes?: string[] },
  kind: 'connect' | 'refresh' = 'connect',
  leaseId?: string,
): Promise<unknown> =>
  storeTokens(tenant.db, tenant.actor, {
    connectionId,
    flow: 'code',
    tokens: {
      accessToken: tokens.access,
      ...(tokens.refresh === undefined ? {} : { refreshToken: tokens.refresh }),
      expiresAt: tokens.endsInMs === null ? null : new Date(Date.now() + tokens.endsInMs),
      scopes: tokens.scopes ?? [],
    },
    kind,
    ...(leaseId === undefined ? {} : { leaseId }),
  });

/** A connection of the platform's connector, signed in for an hour, or as `endsInMs` says. */
export async function signIn(
  tenant: AdsTenant,
  platform: BuiltAdsPlatform,
  endsInMs: number | null | 'never' = 60 * 60_000,
): Promise<SignIn> {
  const connectionId = newId();
  await createConnection(
    tenant.db,
    tenant.actor,
    {
      id: connectionId,
      key: `ads_${tag()}`,
      name: 'Sign-in',
      connector: ADS_PLATFORMS[platform].connector,
      settings: {},
    },
    { features: Object.keys(ALL_ON) },
  );
  const tokens = { access: mark('access'), refresh: mark('refresh') };
  if (endsInMs !== 'never') await putTokens(tenant, connectionId, { ...tokens, endsInMs });
  return { connectionId, ...tokens };
}

/** What a tenant's own account is asked for at each platform: a read that names it. */
export const READS: Readonly<
  Record<BuiltAdsPlatform, { externalId: string; host: string; request: WireRequest }>
> = {
  google: {
    externalId: '1234567890',
    host: 'googleads.googleapis.com',
    request: {
      method: 'POST',
      url: 'https://googleads.googleapis.com/v26/customers/1234567890/googleAds:search',
      headers: {
        authorization: 'Bearer {{secret:oauthAccessToken}}',
        'content-type': 'application/json',
      },
      body: '{"query":"SELECT customer.id FROM customer LIMIT 1"}',
      secrets: ['oauthAccessToken'],
    },
  },
  meta: {
    externalId: '2345678901',
    host: 'graph.facebook.com',
    request: {
      method: 'GET',
      url: 'https://graph.facebook.com/v27.0/act_2345678901/campaigns?fields=id%2Cname&appsecret_proof={{secret:appSecretProof}}',
      headers: { authorization: 'Bearer {{secret:oauthAccessToken}}' },
      secrets: ['oauthAccessToken', 'appSecretProof'],
    },
  },
  microsoft: {
    externalId: '3456789012',
    host: 'campaign.api.bingads.microsoft.com',
    request: {
      method: 'POST',
      url: 'https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/Campaigns/QueryByAccountId',
      headers: {
        authorization: 'Bearer {{secret:oauthAccessToken}}',
        developertoken: '{{secret:developerToken}}',
        customeraccountid: '3456789012',
        'content-type': 'application/json',
      },
      body: '{"AccountId":"3456789012"}',
      secrets: ['oauthAccessToken', 'developerToken'],
    },
  },
  tiktok: {
    externalId: '4567890123',
    host: 'business-api.tiktok.com',
    request: {
      method: 'GET',
      url: 'https://business-api.tiktok.com/open_api/v1.3/campaign/get/?advertiser_id=4567890123',
      headers: {
        'access-token': '{{secret:oauthAccessToken}}',
        'x-client': '{{secret:clientId}}',
      },
      secrets: ['oauthAccessToken', 'clientId'],
    },
  },
  linkedin: {
    externalId: '567890123',
    host: 'api.linkedin.com',
    request: {
      method: 'GET',
      url: 'https://api.linkedin.com/rest/adAccounts/567890123/adCampaigns?pageSize=100',
      headers: {
        authorization: 'Bearer {{secret:oauthAccessToken}}',
        'linkedin-version': '202611',
        'x-restli-protocol-version': '2.0.0',
      },
      secrets: ['oauthAccessToken'],
    },
  },
};

/** The row of a connected account; `change` is what a case makes wrong. */
export const rowOf = (
  platform: BuiltAdsPlatform,
  connectionId: string | null,
  change: Partial<AccountRef> = {},
): AccountRef => ({
  id: newId(),
  platform,
  origin: 'connected',
  externalId: READS[platform].externalId,
  parentExternalId: null,
  connectionId,
  ...change,
});

/** Everything right for the read of `READS`; `change` is what a case makes wrong. */
export function inputFor(
  tenant: AdsTenant,
  row: AccountRef,
  change: Partial<SendInput> = {},
): SendInput {
  const platform = row.platform as BuiltAdsPlatform;
  return {
    db: tenant.db,
    actor: tenant.actor,
    account: { id: row.id, load: async () => row },
    hosts: ADS_PLATFORMS[platform].hosts,
    request: READS[platform].request,
    accountOf: () => row.externalId,
    ...change,
  };
}

export type DiscoveryInput = Parameters<typeof sendDiscovery>[0];

/** Discovery with a connection, by default `listAccounts`; `change` is what a case makes wrong. */
export const discoveryFor = (
  tenant: AdsTenant,
  platform: BuiltAdsPlatform,
  connectionId: string,
  change: Partial<DiscoveryInput> = {},
): DiscoveryInput => ({
  db: tenant.db,
  actor: tenant.actor,
  connectionId,
  platform,
  hosts: ADS_PLATFORMS[platform].hosts,
  request: discoveryRequest(platform),
  ...change,
});

/** Our Business Center: the account of the manager's samples at TikTok. */
const OUR_CENTER = SAMPLES.tiktok.find((s) => s.kind === 'manager')?.account ?? 'none';

/**
 * Every request the wires make before a row exists (TADS Q41.1120), but TikTok's two lists for our
 * Business Center (TADT Q41.909): a tenant's discovery has no manager, and another test file may
 * hold the row that says which center is ours.
 */
export const DISCOVERY_SAMPLES: readonly Sample[] = PLATFORMS.flatMap((p) => SAMPLES[p]).filter(
  (s) =>
    s.kind !== 'manager' &&
    ['listAccounts', 'listIdentities', 'getAccount'].includes(s.operation) &&
    !s.request.url.includes('/advertiser/balance/get/') &&
    !(s.request.url.includes('/identity/get/') && s.request.url.includes(OUR_CENTER)),
);

/** The first of them at a platform: what `listAccounts` sends. */
export function discoveryRequest(platform: BuiltAdsPlatform): WireRequest {
  const sample = DISCOVERY_SAMPLES.find((s) => s.platform === platform);
  if (sample === undefined) throw new Error(`no sample of discovery at ${platform}`);
  return sample.request;
}

/** How often the alarm `wrong_account` stands for a tenant, per platform. */
export const alarmsOf = (tenantId: string): Promise<Record<string, number>> =>
  withConn('migrator', 'platform', async (c) => {
    const rows = await c.query<{ platform: string; count: number }>(
      `select platform, sum(count)::int as count from platform.ads_alarms
        where tenant_id = $1::uuid and code = 'wrong_account' group by platform`,
      [tenantId],
    );
    return Object.fromEntries(rows.map((row) => [row.platform, row.count]));
  });

/** A sample as its binding hands it in: the row is the caller's, every id is vouched for. */
export const sampleInput = (
  tenant: AdsTenant,
  row: AccountRef,
  sample: Sample,
  change: Partial<SendInput> = {},
): SendInput =>
  inputFor(tenant, row, {
    request: sample.request,
    accountOf: () => (sample.accountOf === 'throws' ? null : sample.accountOf),
    objects: { ids: [...sample.objects, ...sample.identities], owned: async () => true },
    // Many cases in one second: a share of the tenant would hold them up.
    priority: 'safety',
    ...change,
  });

// ---------------------------------------------------------------------------------------------
// Our manager. A file that writes a manager row holds the lock of `withManagerRows` (`@erp/db`).
// ---------------------------------------------------------------------------------------------

/** Our manager's own id at each platform, as the manager samples have it. */
export const MANAGERS = Object.fromEntries(
  PLATFORMS.map((p) => [p, SAMPLES[p].find((s) => s.kind === 'manager')?.account ?? '']),
) as Record<BuiltAdsPlatform, string>;

/** The platforms whose manager credential is a refresh token; Meta and TikTok give one token. */
export const REFRESHABLE: readonly BuiltAdsPlatform[] = ['google', 'microsoft', 'linkedin'];

/** A marked value in the signs a header can hold: the manager credential of Meta and TikTok. */
export const markPlain = (kind: string): string => mark(kind).replace('é', 'e');

const managerKey = Buffer.from(
  JSON.stringify(
    generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' }),
  ),
).toString('base64url');

/** Sets the key without which this side opens no manager credential. */
export const stubManagerKey = (): void => void vi.stubEnv('ADS_MANAGER_PRIVATE_KEY', managerKey);

export interface ManagerRow {
  externalId?: string;
  state?: 'ready' | 'failed';
  /** For the refreshable three: when the access token ends; default in an hour. */
  /** Who pays for the accounts below it; nobody is configured without it. */
  billingId?: string | null;
  endsInMs?: number;
  verified?: boolean;
}

/** Our manager's row as the client side leaves it, replacing the one there; answers its secrets. */
export async function putManager(
  platform: BuiltAdsPlatform,
  {
    externalId,
    billingId = null,
    state = 'ready',
    endsInMs = 60 * 60_000,
    verified = false,
  }: ManagerRow = {},
): Promise<{ access: string; refresh: string }> {
  const access = markPlain('manager');
  const refresh = mark('managerrefresh');
  const renews = REFRESHABLE.includes(platform);
  const values: Record<string, string> = renews
    ? { credential: refresh, accessToken: access }
    : { credential: access };
  const box = sealSecrets('platform', `ads_manager:${platform}`, values);
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.ads_managers
         (platform, external_id, billing_id, box, expires_at, state, last_error, verified_at)
       values ($1, $2, $8, $3::jsonb, $4::timestamptz, $5, $6, $7::timestamptz)
       on conflict (platform) do update
         set external_id = excluded.external_id, billing_id = excluded.billing_id, box = excluded.box,
             expires_at = excluded.expires_at, state = excluded.state,
             last_error = excluded.last_error, verified_at = excluded.verified_at,
             inbox = null, lease_id = null, lease_until = null, check_requested_at = null`,
      [
        platform,
        externalId ?? MANAGERS[platform],
        JSON.stringify(box),
        renews ? new Date(Date.now() + endsInMs).toISOString() : null,
        state,
        state === 'failed' ? 'sign_in_again' : null,
        verified ? new Date().toISOString() : null,
        billingId,
      ],
    ),
  );
  return { access, refresh: renews ? refresh : access };
}

/** The row of an account under our manager. Microsoft's parent is the account's own customer. */
export const managedRow = (
  platform: BuiltAdsPlatform,
  change: Partial<AccountRef> = {},
): AccountRef =>
  rowOf(platform, null, {
    origin: 'managed',
    parentExternalId: ['microsoft', 'linkedin'].includes(platform) ? null : MANAGERS[platform],
    ...change,
  });
