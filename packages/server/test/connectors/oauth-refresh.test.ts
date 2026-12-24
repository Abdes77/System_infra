// The refresh before a call (TOAUS06; autobuild/SPEC.md Q37.64): `callConnector` refreshes a token
// that runs out within 60 seconds through `refreshConnection`, with the fake vendor of
// `oauth-fake.ts` behind the real gate, wrapped to see the secrets the gate is handed and to play a
// vendor's odd answers. One refresh at a time (two calls at once make one `/token` request), a
// refused grant not asked again (code flow until a new connect, client credentials after 15
// minutes, moved back by the migrator, never waited for), a transient failure that marks nothing,
// a lost lease that writes nothing, the feature rule, and the refresh token never handed to the
// gate nor left in an answer.
import type { Actor, TenantDb } from '@erp/db';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import {
  type Egress,
  EgressError,
  type EgressPolicy,
  type EgressRequest,
  type EgressResponse,
} from '@erp/egress';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  boxOwner,
  type ConnectorDef,
  callConnector,
  challengeOf,
  claimRefreshLease,
  createConnection,
  defineConnector,
  getConnector,
  newVerifier,
  OAUTH_TIMEOUT_MS,
  oauthClient,
  openSecrets,
  readConnection,
  readOAuthStatus,
  readTokenAnswer,
  refreshConnection,
  storeTokens,
  tokenRequest,
} from '../../src/connectors/index.ts';
import { type SeededTenant, seedTenant } from '../../src/testing.ts';
import { defineFakeOAuthConnector, type FakeVendor, startFakeVendor } from './oauth-fake.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const VENDOR_HOST = 'id.toaus06.example.test';
const codeDef = defineFakeOAuthConnector({ key: 'toaus06_code', host: VENDOR_HOST, flow: 'code' });
const ccDef = defineFakeOAuthConnector({
  key: 'toaus06_cc',
  host: VENDOR_HOST,
  flow: 'client_credentials',
});
/** A code-flow connector whose own feature is not `connectors.oauth`; the same client as codeDef. */
const ownDef: ConnectorDef =
  getConnector('toaus06_own') ??
  defineConnector({ ...codeDef, key: 'toaus06_own', feature: 'connectors.http' });
const FEATURES = ['connectors.core', 'connectors.oauth'];
const OWN_FEATURES = ['connectors.core', 'connectors.http', 'connectors.oauth'];
/** The features of FEATURES with `connectors.core` off. */
const NO_CORE = ['connectors.oauth'];
/**
 * What the refresh lease must still run when the vendor is called (chain review S1): the call's
 * whole timeout and then 30 seconds for the answer to be stored.
 */
const CALL_BUDGET_SECONDS = OAUTH_TIMEOUT_MS / 1000 + 30;

const tag = () => newId().replaceAll('-', '').slice(-10);
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

let fake: FakeVendor;
let tenant: SeededTenant;
let db: TenantDb;
let actor: Actor;

/** What the gate was handed, for every request of the file. */
const handed: { url: string; secrets: Record<string, string> }[] = [];
/** Every refresh token the file saw; none may reach the gate or an answer. */
const refreshTokens = new Set<string>();
/** Runs before the fake gate; an answer it returns replaces the vendor's. */
let hook: ((req: EgressRequest, policy: EgressPolicy) => Promise<EgressResponse | null>) | null =
  null;

const gate: Egress = {
  check: (url, policy) => fake.gate.check(url, policy),
  async request(req, policy) {
    handed.push({ url: req.url, secrets: { ...(req.secrets ?? {}) } });
    if (hook !== null) {
      const replaced = await hook(req, policy);
      if (replaced !== null) return replaced;
    }
    return fake.gate.request(req, policy);
  },
};

const pathOf = (url: string) => new URL(url).pathname;
const tokenRequests = () => fake.requests.filter((r) => r.path === '/token');
const meRequests = () => fake.requests.filter((r) => r.path === '/api/me');
const clearRequests = () => {
  fake.requests.length = 0;
};

/** One statement as the migrator in the tenant. */
async function asMigrator(sql: string, params: unknown[] = []): Promise<Record<string, unknown>[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
    const rows = await c.query(sql, params);
    await c.query('commit');
    return rows as Record<string, unknown>[];
  });
}

const oauthRows = (id: string) =>
  asMigrator('select * from tenant.integration_oauth where connection_id = $1::uuid', [id]);

async function oauthRow(id: string): Promise<Record<string, unknown>> {
  const [row] = await oauthRows(id);
  if (row === undefined) throw new Error('no OAuth row');
  return row;
}

/** The seconds the connection's refresh lease still runs, as the database sees it now. */
async function leaseLeft(id: string): Promise<number> {
  const [row] = await asMigrator(
    `select extract(epoch from refresh_lease_until - now())::float8 as left
       from tenant.integration_oauth where connection_id = $1::uuid`,
    [id],
  );
  return Number(row?.left);
}

/**
 * Runs `change` once, right after the first read of `db` that finds a refresh lease held on the
 * connection: after the claim, before the vendor is called. Gives back the restore function.
 */
function afterClaim(id: string, change: () => Promise<unknown>): () => void {
  let done = false;
  const read = db.read.bind(db);
  const spy = vi.spyOn(db, 'read').mockImplementation(async (fn) => {
    const out = await read(fn);
    if (!done && (await oauthRows(id))[0]?.refresh_lease_id != null) {
      done = true;
      await change();
    }
    return out;
  });
  return () => spy.mockRestore();
}

async function callRecords(id: string): Promise<number> {
  const [row] = await asMigrator(
    'select count(*)::int as n from tenant.connector_calls where connection_id = $1::uuid',
    [id],
  );
  return Number(row?.n);
}

async function connectionOf(def: ConnectorDef = codeDef): Promise<string> {
  const id = newId();
  await createConnection(
    db,
    actor,
    { id, key: `r_${tag()}`, name: 'Fake vendor', connector: def.key, settings: {} },
    { features: def === ownDef ? OWN_FEATURES : FEATURES },
  );
  return id;
}

/** The opened box of a connection. */
async function boxOf(id: string): Promise<Record<string, string>> {
  const row = await readConnection(db, id);
  if (row === null || row.secretBox === null) return {};
  return openSecrets(row.tenantId, boxOwner(row), row.secretBox);
}

/**
 * Signs a code-flow connection in at the fake vendor (the code exchange the finish makes) and
 * stores the tokens with the expiry given; the vendor's request list is cleared after.
 */
async function connect(
  id: string,
  expiresInMs: number,
): Promise<{ access: string; refresh: string }> {
  const verifier = newVerifier();
  const code = fake.issueCode(challengeOf(verifier));
  const client = oauthClient(codeDef);
  if (client === null) throw new Error('no client');
  const { request, secrets, policy } = tokenRequest(codeDef, client, {
    type: 'authorization_code',
    code,
    verifier,
    redirectUri: fake.redirectUri,
  });
  const answer = readTokenAnswer(
    await fake.gate.request({ ...request, secrets }, policy),
    new Date(),
  );
  if (!answer.ok || answer.tokens.refreshToken === undefined) throw new Error('no tokens');
  await storeTokens(db, actor, {
    connectionId: id,
    flow: 'code',
    tokens: { ...answer.tokens, expiresAt: new Date(Date.now() + expiresInMs) },
    kind: 'connect',
  });
  refreshTokens.add(answer.tokens.refreshToken);
  clearRequests();
  return { access: answer.tokens.accessToken, refresh: answer.tokens.refreshToken };
}

const call = (id: string, features: readonly string[] = FEATURES) =>
  callConnector(db, actor, {
    connectionId: id,
    operation: 'me',
    input: {},
    source: 'test',
    features,
  });

/** The connection's refresh token now, remembered. */
async function currentRefresh(id: string): Promise<string | undefined> {
  const value = (await boxOf(id)).oauthRefreshToken;
  if (value !== undefined) refreshTokens.add(value);
  return value;
}

beforeAll(async () => {
  fake = await startFakeVendor({ host: VENDOR_HOST });
  fake.stubClientEnv(codeDef);
  fake.stubClientEnv(ccDef);
  setEgressForTests(gate);
  const owner = `owner${tag()}@example.test`;
  tenant = await seedTenant({ subdomain: `toa6${tag()}`, plan: `plan${tag()}`, users: [owner] });
  db = getTenantDb(tenant.tenantId);
  actor = { userId: tenant.users[owner] ?? null, staffId: null, requestId: `req-${tag()}` };
}, 60_000);

beforeEach(() => {
  fake.reset();
  hook = null;
});

afterAll(async () => {
  setEgressForTests(null);
  vi.unstubAllEnvs();
  await fake?.close();
});

describe('refresh before the call', () => {
  it('refreshes a token that runs out in 30 s; the call carries the new one; the old refresh token is dead', async () => {
    const id = await connectionOf();
    const old = await connect(id, 30_000);
    const result = await call(id);
    expect(result).toMatchObject({ ok: true, status: 200, output: { id: 'fake-user-1' } });

    const tokens = tokenRequests();
    expect(tokens).toHaveLength(1);
    const form = new URLSearchParams(tokens[0]?.body ?? '');
    expect(form.get('grant_type')).toBe('refresh_token');
    expect(form.get('refresh_token')).toBe(old.refresh);

    const box = await boxOf(id);
    expect(box.oauthAccessToken).toBeDefined();
    expect(box.oauthAccessToken).not.toBe(old.access);
    expect(meRequests().map((r) => r.headers.authorization)).toEqual([
      `Bearer ${box.oauthAccessToken}`,
    ]);
    const rotated = await currentRefresh(id);
    expect(rotated).toBeDefined();
    expect(rotated).not.toBe(old.refresh);
    expect(fake.live.refresh.has(old.refresh)).toBe(false);
    expect(fake.live.refresh.has(rotated as string)).toBe(true);

    const status = await readOAuthStatus(db, id);
    expect(status?.refreshedAt).toBeInstanceOf(Date);
    expect(Math.abs((status?.expiresAt?.getTime() ?? 0) - (Date.now() + 3_600_000))).toBeLessThan(
      120_000,
    );
    expect((await oauthRow(id)).refresh_lease_id).toBeNull();
    expect(await callRecords(id)).toBe(1);
  });

  it('does not refresh a token that runs out in 2 minutes', async () => {
    const id = await connectionOf();
    const old = await connect(id, 120_000);
    expect(await call(id)).toMatchObject({ ok: true, status: 200 });
    expect(tokenRequests()).toHaveLength(0);
    expect(meRequests().map((r) => r.headers.authorization)).toEqual([`Bearer ${old.access}`]);
    expect((await oauthRows(id))[0]?.refresh_lease_id).toBeNull();
    expect((await readOAuthStatus(db, id))?.refreshedAt).toBeNull();
  });

  it('makes one /token request for two calls at once, and both succeed with the new token', async () => {
    const id = await connectionOf();
    const old = await connect(id, 30_000);
    // The vendor answers slowly, so the second call finds the lease taken and waits for it.
    hook = async (req) => {
      if (pathOf(req.url) === '/token') await sleep(400);
      return null;
    };
    const both = await Promise.all([call(id), call(id)]);
    for (const result of both) expect(result).toMatchObject({ ok: true, status: 200 });
    expect(tokenRequests()).toHaveLength(1);
    const box = await boxOf(id);
    expect(box.oauthAccessToken).not.toBe(old.access);
    expect(meRequests().map((r) => r.headers.authorization)).toEqual([
      `Bearer ${box.oauthAccessToken}`,
      `Bearer ${box.oauthAccessToken}`,
    ]);
    await currentRefresh(id);
    expect((await oauthRow(id)).refresh_lease_id).toBeNull();
  });

  it("a token another caller stored between the call's read and its refresh check is the one sent", async () => {
    const id = await connectionOf();
    const old = await connect(id, 30_000);
    // Right after the call's first read (its `prepare`), another caller refreshes the connection,
    // so the refresh check of this call finds a fresh token it has not read.
    let raced = false;
    const read = db.read.bind(db);
    const spy = vi.spyOn(db, 'read').mockImplementationOnce(async (fn) => {
      const out = await read(fn);
      raced = true;
      expect(await refreshConnection(db, actor, id, { within: 3_600, features: FEATURES })).toEqual(
        { ok: true, refreshed: true },
      );
      return out;
    });
    let result: Awaited<ReturnType<typeof call>>;
    try {
      result = await call(id);
    } finally {
      spy.mockRestore();
    }
    expect(raced).toBe(true);
    expect(result).toMatchObject({ ok: true, status: 200 });
    expect(tokenRequests()).toHaveLength(1);
    const box = await boxOf(id);
    expect(box.oauthAccessToken).not.toBe(old.access);
    expect(meRequests().map((r) => r.headers.authorization)).toEqual([
      `Bearer ${box.oauthAccessToken}`,
    ]);
    await currentRefresh(id);
  });

  it('a refused refresh marks the connection once; the next call asks nothing; a new connect clears it', async () => {
    const id = await connectionOf();
    const old = await connect(id, 30_000);
    fake.mode.error = { status: 400, error: 'invalid_grant', description: 'toaus06 text' };
    const first = await call(id);
    expect(first).toMatchObject({ ok: false, code: 'oauth_refresh_failed', transient: false });
    expect(JSON.stringify(first)).not.toContain('toaus06');
    expect(tokenRequests()).toHaveLength(1);
    const failed = await readOAuthStatus(db, id);
    expect(failed?.refreshFailedAt).toBeInstanceOf(Date);
    expect(failed?.refreshFailedCode).toBe('oauth_invalid_grant');
    expect((await oauthRow(id)).refresh_lease_id).toBeNull();

    // The vendor would answer now; the connection is not asked again until a new connect.
    fake.mode.error = null;
    const second = await call(id);
    expect(second).toMatchObject({ ok: false, code: 'oauth_refresh_failed', transient: false });
    expect(tokenRequests()).toHaveLength(1);
    expect((await readOAuthStatus(db, id))?.refreshFailedAt).toEqual(failed?.refreshFailedAt);
    // Refusals before the gate leave no call record.
    expect(await callRecords(id)).toBe(0);
    expect((await boxOf(id)).oauthAccessToken).toBe(old.access);

    await connect(id, 3_600_000);
    expect(await readOAuthStatus(db, id)).toMatchObject({
      refreshFailedAt: null,
      refreshFailedCode: null,
    });
    expect(await call(id)).toMatchObject({ ok: true, status: 200 });
    expect(tokenRequests()).toHaveLength(0);
  });

  it('a refused client-credentials connection is tried again only 15 minutes after its last refusal', async () => {
    const id = await connectionOf(ccDef);
    const back16 = () =>
      asMigrator(
        `update tenant.integration_oauth
            set refresh_failed_at = refresh_failed_at - interval '16 minutes'
          where connection_id = $1::uuid`,
        [id],
      );
    fake.mode.error = { status: 400, error: 'unauthorized_client' };
    expect(await call(id)).toMatchObject({ ok: false, code: 'oauth_refresh_failed' });
    expect(tokenRequests()).toHaveLength(1);
    const first = await readOAuthStatus(db, id);
    expect(first).toMatchObject({
      connected: false,
      refreshFailedCode: 'oauth_unauthorized_client',
    });
    expect(await call(id)).toMatchObject({ ok: false, code: 'oauth_refresh_failed' });
    expect(tokenRequests()).toHaveLength(1);

    // 16 minutes later: one new try; the refusal sets the time again.
    await back16();
    const moved = (await readOAuthStatus(db, id))?.refreshFailedAt as Date;
    expect(await call(id)).toMatchObject({ ok: false, code: 'oauth_refresh_failed' });
    expect(tokenRequests()).toHaveLength(2);
    const again = (await readOAuthStatus(db, id))?.refreshFailedAt as Date;
    expect(again.getTime()).toBeGreaterThan(moved.getTime() + 15 * 60_000);
    expect(await call(id)).toMatchObject({ ok: false, code: 'oauth_refresh_failed' });
    expect(tokenRequests()).toHaveLength(2);

    // Only a success clears the failure.
    await back16();
    fake.mode.error = null;
    expect(await call(id)).toMatchObject({ ok: true, status: 200 });
    expect(tokenRequests()).toHaveLength(3);
    expect(new URLSearchParams(tokenRequests()[2]?.body ?? '').get('grant_type')).toBe(
      'client_credentials',
    );
    expect(await readOAuthStatus(db, id)).toMatchObject({
      connected: true,
      refreshFailedAt: null,
      refreshFailedCode: null,
    });
    expect((await oauthRow(id)).connected_by).toBe(actor.userId);
  });

  it('a 503 or a timeout of /token marks nothing, releases the lease and answers transient', async () => {
    const id = await connectionOf();
    const old = await connect(id, 30_000);
    fake.mode.error = { status: 503, error: 'temporarily_unavailable' };
    expect(await call(id)).toMatchObject({ ok: false, code: 'http_503', transient: true });
    expect(tokenRequests()).toHaveLength(1);
    fake.mode.error = null;
    hook = async (req) => {
      if (pathOf(req.url) === '/token') throw new EgressError('timeout');
      return null;
    };
    expect(await call(id)).toMatchObject({ ok: false, code: 'timeout', transient: true });
    expect(await oauthRow(id)).toMatchObject({
      refresh_failed_at: null,
      refresh_failed_code: null,
      refresh_lease_id: null,
      refreshed_at: null,
    });
    expect(await boxOf(id)).toMatchObject({
      oauthAccessToken: old.access,
      oauthRefreshToken: old.refresh,
    });
    expect(await callRecords(id)).toBe(0);
    // The next call refreshes.
    hook = null;
    expect(await call(id)).toMatchObject({ ok: true, status: 200 });
    await currentRefresh(id);
  });

  it('a refresher that lost its lease writes nothing: neither tokens nor a failure', async () => {
    const id = await connectionOf();
    const old = await connect(id, 30_000);
    const stranger = newId();
    // While the vendor answers, another caller holds the lease (the first one's ran out).
    hook = async (req) => {
      if (pathOf(req.url) === '/token') {
        await asMigrator(
          `update tenant.integration_oauth
              set refresh_lease_id = $2::uuid, refresh_lease_until = now() + interval '30 seconds'
            where connection_id = $1::uuid`,
          [id, stranger],
        );
      }
      return null;
    };
    expect(await call(id)).toMatchObject({
      ok: false,
      code: 'oauth_refresh_busy',
      transient: true,
    });
    expect(tokenRequests()).toHaveLength(1);
    expect(await boxOf(id)).toMatchObject({
      oauthAccessToken: old.access,
      oauthRefreshToken: old.refresh,
    });
    expect(await oauthRow(id)).toMatchObject({
      refresh_lease_id: stranger,
      refreshed_at: null,
      refresh_failed_at: null,
    });

    // The same for a refusal: the stale refresher marks nothing.
    await asMigrator(
      `update tenant.integration_oauth set refresh_lease_id = null, refresh_lease_until = null
        where connection_id = $1::uuid`,
      [id],
    );
    fake.mode.error = { status: 400, error: 'invalid_grant' };
    expect(await call(id)).toMatchObject({
      ok: false,
      code: 'oauth_refresh_busy',
      transient: true,
    });
    expect(await oauthRow(id)).toMatchObject({
      refresh_lease_id: stranger,
      refresh_failed_at: null,
      refresh_failed_code: null,
    });
  });

  it('a vendor call that takes its whole timeout and 30 s more still stores the rotated refresh token; no other caller can claim meanwhile', async () => {
    const id = await connectionOf();
    const old = await connect(id, 30_000);
    let second: string | null | undefined;
    // While the vendor answers, the call and the store use up the whole budget (the lease is moved
    // back by it), and another caller (the schedule) tries to claim the lease.
    hook = async (req) => {
      if (pathOf(req.url) === '/token') {
        await asMigrator(
          `update tenant.integration_oauth
              set refresh_lease_until = refresh_lease_until - make_interval(secs => $2::int)
            where connection_id = $1::uuid`,
          [id, CALL_BUDGET_SECONDS],
        );
        second = await claimRefreshLease(db, actor, id, codeDef);
      }
      return null;
    };
    const result = await call(id);
    expect(second).toBeNull();
    expect(result).toMatchObject({ ok: true, status: 200 });
    expect(tokenRequests()).toHaveLength(1);
    const rotated = await currentRefresh(id);
    expect(rotated).not.toBe(old.refresh);
    expect(fake.live.refresh.has(rotated as string)).toBe(true);
    expect(fake.live.refresh.has(old.refresh)).toBe(false);
    expect(await oauthRow(id)).toMatchObject({ refresh_lease_id: null });
  });

  it('a lease that runs short before the vendor call is renewed first: the vendor is called with the whole budget left', async () => {
    const id = await connectionOf();
    const old = await connect(id, 30_000);
    let left = Number.NaN;
    hook = async (req) => {
      if (pathOf(req.url) === '/token') left = await leaseLeft(id);
      return null;
    };
    // After the claim, the time spent before the call leaves the lease 5 seconds.
    const restore = afterClaim(id, () =>
      asMigrator(
        `update tenant.integration_oauth set refresh_lease_until = now() + interval '5 seconds'
          where connection_id = $1::uuid`,
        [id],
      ),
    );
    let result: Awaited<ReturnType<typeof call>>;
    try {
      result = await call(id);
    } finally {
      restore();
    }
    expect(left).toBeGreaterThanOrEqual(CALL_BUDGET_SECONDS);
    expect(result).toMatchObject({ ok: true, status: 200 });
    expect(tokenRequests()).toHaveLength(1);
    expect(await currentRefresh(id)).not.toBe(old.refresh);
    expect(await oauthRow(id)).toMatchObject({ refresh_lease_id: null });
  });

  it('a lease another caller took over before the vendor call spends nothing: no /token request, the refresh token stays alive', async () => {
    const id = await connectionOf();
    const old = await connect(id, 30_000);
    const stranger = newId();
    const restore = afterClaim(id, () =>
      asMigrator(
        `update tenant.integration_oauth
            set refresh_lease_id = $2::uuid, refresh_lease_until = now() + interval '60 seconds'
          where connection_id = $1::uuid`,
        [id, stranger],
      ),
    );
    let result: Awaited<ReturnType<typeof call>>;
    try {
      result = await call(id);
    } finally {
      restore();
    }
    expect(result).toMatchObject({ ok: false, code: 'oauth_refresh_busy', transient: true });
    expect(tokenRequests()).toHaveLength(0);
    expect(fake.live.refresh.has(old.refresh)).toBe(true);
    expect(await boxOf(id)).toMatchObject({
      oauthAccessToken: old.access,
      oauthRefreshToken: old.refresh,
    });
    expect(await oauthRow(id)).toMatchObject({ refresh_lease_id: stranger, refreshed_at: null });
  });

  it('a thrown error after the claim leaves the lease released and nothing marked', async () => {
    const id = await connectionOf();
    await connect(id, 30_000);
    hook = async (req) => {
      if (pathOf(req.url) === '/token') throw new Error('toaus06 thrown');
      return null;
    };
    await expect(call(id)).rejects.toThrow('toaus06 thrown');
    expect(await oauthRow(id)).toMatchObject({ refresh_lease_id: null, refresh_failed_at: null });
    hook = null;
    expect(await call(id)).toMatchObject({ ok: true, status: 200 });
    expect(tokenRequests()).toHaveLength(1);
    await currentRefresh(id);
  });

  it('a box that does not open answers secrets_unavailable and releases the lease', async () => {
    const id = await connectionOf();
    await connect(id, 30_000);
    await asMigrator(
      `update tenant.integration_connections set host = 'moved.toaus06.example.test'
        where id = $1::uuid`,
      [id],
    );
    expect(await call(id)).toMatchObject({
      ok: false,
      code: 'secrets_unavailable',
      transient: false,
    });
    expect(tokenRequests()).toHaveLength(0);
    expect(await oauthRow(id)).toMatchObject({ refresh_lease_id: null, refresh_failed_at: null });
  });
});

describe('the refresh token stays on the server', () => {
  it('is never handed to the gate: /token gets the client proof only, the API call the access token only', async () => {
    const id = await connectionOf();
    await connect(id, 30_000);
    const from = handed.length;
    expect(await call(id)).toMatchObject({ ok: true });
    await currentRefresh(id);
    const these = handed.slice(from);
    expect(these.map((h) => [pathOf(h.url), Object.keys(h.secrets).sort()])).toEqual([
      ['/token', ['oauthClientBasic']],
      ['/api/me', ['oauthAccessToken']],
    ]);
  });

  it('is cleaned from an API answer that echoes it', async () => {
    const id = await connectionOf();
    await connect(id, 120_000);
    const refresh = (await currentRefresh(id)) as string;
    let echoed = '';
    hook = async (req, policy) => {
      if (pathOf(req.url) !== '/api/me') return null;
      const res = await fake.gate.request(req, policy);
      echoed = JSON.stringify({ id: `echo:${refresh}:${encodeURIComponent(refresh)}` });
      return { ...res, body: new TextEncoder().encode(echoed) };
    };
    const result = await call(id);
    expect(echoed).toContain(refresh);
    expect(result.ok).toBe(true);
    const text = JSON.stringify(result);
    expect(text).toContain('echo:');
    expect(text).not.toContain(refresh);
    expect(text).not.toContain(encodeURIComponent(refresh));
  });
});

describe('the feature rule and the states that ask nothing', () => {
  it('answers connector_off when either feature is off, with no /token request', async () => {
    const code = await connectionOf();
    await connect(code, 30_000);
    expect(await call(code, [])).toMatchObject({ ok: false, code: 'connector_off' });
    expect(
      await refreshConnection(db, actor, code, { within: 60, features: ['connectors.http'] }),
    ).toEqual({ ok: false, code: 'connector_off', transient: false });

    const own = await connectionOf(ownDef);
    await connect(own, 30_000);
    expect(await call(own, ['connectors.http'])).toMatchObject({
      ok: false,
      code: 'connector_off',
    });
    expect(await call(own, ['connectors.oauth'])).toMatchObject({
      ok: false,
      code: 'connector_off',
    });
    expect(tokenRequests()).toHaveLength(0);
    expect(meRequests()).toHaveLength(0);
    expect(await oauthRow(own)).toMatchObject({ refresh_lease_id: null, refreshed_at: null });
    // Both on: refreshed and called.
    expect(await call(own, OWN_FEATURES)).toMatchObject({ ok: true, status: 200 });
    expect(tokenRequests()).toHaveLength(1);
    await currentRefresh(own);
  });

  it('refreshes nothing while connectors.core is off: connector_off, no /token request', async () => {
    const id = await connectionOf();
    const old = await connect(id, 30_000);
    expect(await call(id, NO_CORE)).toMatchObject({ ok: false, code: 'connector_off' });
    expect(await refreshConnection(db, actor, id, { within: 60, features: NO_CORE })).toEqual({
      ok: false,
      code: 'connector_off',
      transient: false,
    });
    const own = await connectionOf(ownDef);
    await connect(own, 30_000);
    expect(await call(own, ['connectors.http', 'connectors.oauth'])).toMatchObject({
      ok: false,
      code: 'connector_off',
    });
    expect(tokenRequests()).toHaveLength(0);
    expect(meRequests()).toHaveLength(0);
    expect(fake.live.refresh.has(old.refresh)).toBe(true);
    expect((await oauthRows(id))[0]).toMatchObject({ refresh_lease_id: null, refreshed_at: null });
    // With connectors.core on again: refreshed and called.
    expect(await call(id)).toMatchObject({ ok: true, status: 200 });
    expect(tokenRequests()).toHaveLength(1);
    await currentRefresh(id);
  });

  it('a token that needs no refresh is not sent either while connectors.core is off', async () => {
    const id = await connectionOf();
    await connect(id, 600_000);
    const records = await callRecords(id);
    expect(await call(id, NO_CORE)).toMatchObject({
      ok: false,
      code: 'connector_off',
      transient: false,
    });
    expect(tokenRequests()).toHaveLength(0);
    expect(meRequests()).toHaveLength(0);
    expect(await callRecords(id)).toBe(records);
    // With connectors.core on: called with the stored token, no refresh.
    expect(await call(id)).toMatchObject({ ok: true, status: 200 });
    expect(tokenRequests()).toHaveLength(0);
    expect(meRequests()).toHaveLength(1);
  });

  it('a failed connection whose token is valid 10 more minutes calls with no /token request', async () => {
    const id = await connectionOf();
    const old = await connect(id, 600_000);
    await asMigrator(
      `update tenant.integration_oauth
          set refresh_failed_at = now(), refresh_failed_code = 'oauth_invalid_grant'
        where connection_id = $1::uuid`,
      [id],
    );
    expect(await call(id)).toMatchObject({ ok: true, status: 200 });
    expect(tokenRequests()).toHaveLength(0);
    expect(meRequests().map((r) => r.headers.authorization)).toEqual([`Bearer ${old.access}`]);
  });

  it('a never-connected code-flow connection answers oauth_not_connected and leaves no lease', async () => {
    const id = await connectionOf();
    expect(await call(id)).toMatchObject({
      ok: false,
      code: 'oauth_not_connected',
      transient: false,
    });
    expect(await oauthRows(id)).toHaveLength(0);
    expect(tokenRequests()).toHaveLength(0);
    expect(await callRecords(id)).toBe(0);
  });

  it('a connector without OAuth is left alone', async () => {
    const id = newId();
    await createConnection(
      db,
      actor,
      {
        id,
        key: `h_${tag()}`,
        name: 'Plain',
        connector: 'http',
        settings: { baseUrl: 'https://plain.toaus06.example.test', auth: 'none' },
      },
      { features: ['connectors.http'] },
    );
    expect(
      await refreshConnection(db, actor, id, { within: 60, features: ['connectors.http'] }),
    ).toEqual({ ok: true, refreshed: false });
    expect(await oauthRows(id)).toHaveLength(0);
  });
});

describe('all of the file', () => {
  it('handed no refresh token to the gate and none of the platform’s other OAuth names', () => {
    expect(handed.length).toBeGreaterThan(10);
    expect(refreshTokens.size).toBeGreaterThan(5);
    for (const h of handed) {
      expect(
        Object.keys(h.secrets).every((n) => ['oauthAccessToken', 'oauthClientBasic'].includes(n)),
      ).toBe(true);
      for (const value of Object.values(h.secrets)) {
        for (const token of refreshTokens) expect(value.includes(token)).toBe(false);
      }
    }
  });
});
