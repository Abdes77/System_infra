// TOAUS07: the schedule `connections.oauth.refresh` (autobuild/SPEC.md Q37.64) and the
// notification kind `connections.oauth.failed`. The job runs through `runJobsUntilIdle` on its
// queued topic, with the fake vendor of `oauth-fake.ts` behind the real gate; times are moved as
// the migrator (no sleep, no real timeout). A row expiring within the hour is refreshed, one that
// expires later is not, a failed code-flow row is not asked again, the connector's own feature
// decides, a refusal tells each administrator once (also when a workflow's call found it) and no
// one else, a client-credentials connection with no token gets one, and more than 20 due rows
// leave `again`. No token or vendor text reaches a notification or an audit row.
import { commitChange, getTenantDb, type Json, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { closeJobsHarness, type RanJob, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  boxOwner,
  type ConnectorDef,
  callConnector,
  challengeOf,
  createConnection,
  defineConnector,
  getConnector,
  newVerifier,
  oauthClient,
  openSecrets,
  readConnection,
  readOAuthStatus,
  readTokenAnswer,
  storeTokens,
  tokenRequest,
} from '../../src/connectors/index.ts';
import { registerServerJobs } from '../../src/index.ts';
import {
  CONNECTIONS_OAUTH_REFRESH_JOB,
  OAUTH_REFRESH_SLICE,
  refreshOAuthConnections,
} from '../../src/jobs/connections-oauth-refresh.ts';
import { CONNECTIONS_OAUTH_FAILED } from '../../src/notifications/kinds.ts';
import { grantFeatures } from '../inbox/support.ts';
import { rowsOf } from '../notifications/support.ts';
import { crmWorkspace, ROLE_IDS, type Workspace } from '../procedures/support.ts';
import { defineFakeOAuthConnector, type FakeVendor, startFakeVendor } from './oauth-fake.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllGlobals();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const VENDOR_HOST = 'id.toaus07.example.test';
const codeDef = defineFakeOAuthConnector({ key: 'toaus07_code', host: VENDOR_HOST, flow: 'code' });
const ccDef = defineFakeOAuthConnector({
  key: 'toaus07_cc',
  host: VENDOR_HOST,
  flow: 'client_credentials',
});
/** A code-flow connector whose own feature is `connectors.http`; the same client as codeDef. */
const ownDef: ConnectorDef =
  getConnector('toaus07_own') ??
  defineConnector({ ...codeDef, key: 'toaus07_own', feature: 'connectors.http' });
const FEATURES = ['connectors.core', 'connectors.oauth'];
const OWN_FEATURES = ['connectors.core', 'connectors.http', 'connectors.oauth'];
const TOPIC = `job.${CONNECTIONS_OAUTH_REFRESH_JOB}`;
const MINUTE = 60_000;

const systemActor = { userId: null, staffId: null, requestId: 'toaus07-test' };
let fake: FakeVendor;
let ws: Workspace;
const actor = () => ({ userId: ws.members.admin.userId, staffId: null, requestId: newId() });
/** Every token the file saw; none may reach a notification or an audit row. */
const secrets = new Set<string>();
const VENDOR_TEXT = 'toaus07-vendor-text-never-kept';

const tokenRequests = () => fake.requests.filter((r) => r.path === '/token');
const grants = () =>
  tokenRequests().map((r) => new URLSearchParams(r.body ?? '').get('grant_type') ?? '');

/** One statement as the migrator in the tenant. */
async function asMigrator(sql: string, params: unknown[] = []): Promise<Record<string, unknown>[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query(sql, params);
    await c.query('commit');
    return rows as Record<string, unknown>[];
  });
}

async function connectionOf(def: ConnectorDef = codeDef): Promise<string> {
  const id = newId();
  await createConnection(
    ws.db,
    actor(),
    {
      id,
      key: `j_${id.replaceAll('-', '').slice(-10)}`,
      name: 'Fake vendor',
      connector: def.key,
      settings: {},
    },
    { features: def === ownDef ? OWN_FEATURES : FEATURES },
  );
  return id;
}

/**
 * Signs a code-flow connection in at the fake vendor and stores the tokens, expiring in
 * `expiresInMs`; the token was stored 10 minutes ago (the run leaves a token stored in the last
 * 5 minutes alone). The vendor's request list is cleared after.
 */
async function connect(
  id: string,
  expiresInMs: number,
  def: ConnectorDef = codeDef,
): Promise<{ access: string; refresh: string }> {
  const verifier = newVerifier();
  const code = fake.issueCode(challengeOf(verifier));
  const client = oauthClient(def);
  if (client === null) throw new Error('no client');
  const {
    request,
    secrets: handed,
    policy,
  } = tokenRequest(def, client, {
    type: 'authorization_code',
    code,
    verifier,
    redirectUri: fake.redirectUri,
  });
  const answer = readTokenAnswer(
    await fake.gate.request({ ...request, secrets: handed }, policy),
    new Date(),
  );
  if (!answer.ok || answer.tokens.refreshToken === undefined) throw new Error('no tokens');
  await storeTokens(ws.db, actor(), {
    connectionId: id,
    flow: 'code',
    tokens: { ...answer.tokens, expiresAt: new Date(Date.now() + expiresInMs) },
    kind: 'connect',
  });
  secrets.add(answer.tokens.accessToken);
  secrets.add(answer.tokens.refreshToken);
  await age(id);
  fake.requests.length = 0;
  return { access: answer.tokens.accessToken, refresh: answer.tokens.refreshToken };
}

/** Moves the time the token was stored back by `minutes`. */
const age = (id: string, minutes = 10) =>
  asMigrator(
    `update tenant.integration_oauth
        set connected_at = case when connected_at is not null
                                then now() - make_interval(mins => $2::int) end,
            refreshed_at = case when refreshed_at is not null
                                then now() - make_interval(mins => $2::int) end
      where connection_id = $1::uuid`,
    [id, minutes],
  );

const oauthRow = async (id: string) =>
  (
    await asMigrator('select * from tenant.integration_oauth where connection_id = $1::uuid', [id])
  )[0];

/** Turns one feature of the tenant on or off through its override. */
const setFeature = (key: string, on: boolean) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenant_overrides
          set features = features || jsonb_build_object($2::text, $3::boolean)
        where tenant_id = $1::uuid`,
      [ws.tenantId, key, on],
    ),
  );

/** The run's event: what a schedule's tick queues. */
const queueRun = () =>
  commitChange(getTenantDb(ws.tenantId), {
    actor: systemActor,
    action: 'oauthjobtest.write',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => writeEvent(tx, { topic: TOPIC, payload: {} as { [key: string]: Json } }),
    audit: () => ({}),
    events: () => [{ topic: 'oauthjobtest.noise', payload: {} }],
  });

/** Queues one run and drains the queue; what the refresh job's runs were. */
async function run(): Promise<RanJob[]> {
  await queueRun();
  const ran = await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
  return ran.filter((r) => r.job === CONNECTIONS_OAUTH_REFRESH_JOB);
}

const failedNotifications = () =>
  rowsOf<{ user_id: string; subject: Record<string, unknown> }>(
    ws.tenantId,
    `select user_id::text, subject from tenant.notifications where kind = $1 order by created_at`,
    [CONNECTIONS_OAUTH_FAILED.key],
  );

/** No known token and no vendor text in the tenant's notifications and audit rows. */
async function expectNoLeak(): Promise<void> {
  const notifications = await rowsOf(ws.tenantId, 'select * from tenant.notifications');
  const audit = await asMigrator('select detail from tenant.audit_log');
  const text = JSON.stringify([notifications, audit]);
  expect(text).not.toContain(VENDOR_TEXT);
  for (const secret of [...secrets, ...fake.live.access, ...fake.live.refresh]) {
    expect(text).not.toContain(secret);
  }
}

beforeAll(async () => {
  fake = await startFakeVendor({ host: VENDOR_HOST });
  for (const def of [codeDef, ccDef, ownDef]) fake.stubClientEnv(def);
  setEgressForTests(fake.gate);
  registerServerJobs();
  ws = await crmWorkspace();
  await grantFeatures(ws.tenantId, ['connectors.core', 'connectors.oauth', 'notifications.inbox']);
  // Two administrators (the admin role holds `manageMembers`); the sales member is none.
  await setUserRoles(ws.db, systemActor, ws.mover.userId, [ROLE_IDS.admin]);
}, 120_000);

beforeEach(async () => {
  fake.reset();
  // A clean slate: no OAuth row, no connection that could be due, no notification.
  await asMigrator('delete from tenant.integration_oauth');
  await asMigrator(`update tenant.integration_connections set status = 'disabled'`);
  await asMigrator('delete from tenant.notifications');
});

afterAll(async () => {
  setEgressForTests(null);
  vi.unstubAllEnvs();
  await closeJobsHarness();
  resetJobs();
  await fake?.close();
});

describe('which rows are refreshed', () => {
  it('refreshes a row that expires in 40 minutes with its refresh token, not one that expires in 2 hours', async () => {
    const soon = await connectionOf();
    const later = await connectionOf();
    const old = await connect(soon, 40 * MINUTE);
    await connect(later, 120 * MINUTE);

    const ran = await run();
    expect(ran.map((r) => r.outcome)).toEqual(['done']);
    expect(tokenRequests()).toHaveLength(1);
    const form = new URLSearchParams(tokenRequests()[0]?.body ?? '');
    expect(form.get('grant_type')).toBe('refresh_token');
    expect(form.get('refresh_token')).toBe(old.refresh);

    const status = await readOAuthStatus(ws.db, soon);
    expect(status?.refreshedAt).toBeInstanceOf(Date);
    expect(Math.abs((status?.expiresAt?.getTime() ?? 0) - (Date.now() + 60 * MINUTE))).toBeLessThan(
      2 * MINUTE,
    );
    expect((await readOAuthStatus(ws.db, later))?.refreshedAt).toBeNull();
    const box = await readConnection(ws.db, soon);
    const opened = openSecrets(
      ws.tenantId,
      boxOwner(box as NonNullable<typeof box>),
      box?.secretBox as never,
    );
    expect(opened.oauthAccessToken).not.toBe(old.access);

    // The token was stored just now: the next run leaves it alone.
    fake.requests.length = 0;
    await run();
    expect(tokenRequests()).toHaveLength(0);
    await expectNoLeak();
  });

  it('skips a code-flow row that failed: no /token request', async () => {
    const id = await connectionOf();
    await connect(id, 40 * MINUTE);
    await asMigrator(
      `update tenant.integration_oauth
          set refresh_failed_at = now() - interval '1 hour', refresh_failed_code = 'oauth_invalid_grant'
        where connection_id = $1::uuid`,
      [id],
    );
    expect((await run()).map((r) => r.outcome)).toEqual(['done']);
    expect(tokenRequests()).toHaveLength(0);
  });

  it("does not refresh when the connector's own feature is off, and does when it is on", async () => {
    const id = await connectionOf(ownDef);
    await connect(id, 40 * MINUTE, ownDef);
    await run();
    expect(tokenRequests()).toHaveLength(0);

    await grantFeatures(ws.tenantId, ['connectors.http']);
    await run();
    expect(grants()).toEqual(['refresh_token']);
  });

  it('refreshes nothing while connectors.core is off, and does once it is on', async () => {
    const id = await connectionOf();
    const old = await connect(id, 40 * MINUTE);
    await connectionOf(ccDef);
    await setFeature('connectors.core', false);
    try {
      expect((await run()).map((r) => r.outcome)).toEqual(['done']);
      expect(tokenRequests()).toHaveLength(0);
      expect(fake.live.refresh.has(old.refresh)).toBe(true);
      expect(await oauthRow(id)).toMatchObject({ refresh_lease_id: null, refreshed_at: null });
      // The job's own rule, not only the refresh's: no connector is usable, so the run reads no
      // due row and opens no connection at all.
      const reads = vi.fn();
      const db = new Proxy(ws.db, {
        get(target, key, receiver) {
          if (key === 'read') {
            return (...args: Parameters<typeof target.read>) => {
              reads();
              return target.read(...args);
            };
          }
          const value = Reflect.get(target, key, receiver);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
      const ctx = {
        job: CONNECTIONS_OAUTH_REFRESH_JOB,
        tenantId: ws.tenantId,
        attempt: 1,
        lastAttempt: false,
        signal: new AbortController().signal,
        remainingMs: () => 20_000,
        db,
        actor: systemActor,
        idempotencyKey: `${CONNECTIONS_OAUTH_REFRESH_JOB}:${ws.tenantId}:core-off`,
        commit: () => {
          throw new Error('not used');
        },
      } as unknown as JobContext;
      expect(await refreshOAuthConnections(ctx)).toBeUndefined();
      expect(reads).not.toHaveBeenCalled();
      expect(tokenRequests()).toHaveLength(0);
    } finally {
      await setFeature('connectors.core', true);
    }
    await run();
    expect(grants().sort()).toEqual(['client_credentials', 'refresh_token']);
  });

  it('gets a client-credentials connection with no token its first one, once', async () => {
    const id = await connectionOf(ccDef);
    expect(await oauthRow(id)).toBeUndefined();
    expect((await run()).map((r) => r.outcome)).toEqual(['done']);
    expect(grants()).toEqual(['client_credentials']);
    const row = await readConnection(ws.db, id);
    const opened = openSecrets(
      ws.tenantId,
      boxOwner(row as NonNullable<typeof row>),
      row?.secretBox as never,
    );
    expect(typeof opened.oauthAccessToken).toBe('string');
    expect((await readOAuthStatus(ws.db, id))?.connected).toBe(true);
    // The token was just stored: the next run does not ask again.
    fake.requests.length = 0;
    await run();
    expect(tokenRequests()).toHaveLength(0);
  });

  it('leaves `again` when more than 20 rows are due, and refreshes 20 of them', async () => {
    const ids: string[] = [];
    for (let i = 0; i < OAUTH_REFRESH_SLICE + 1; i += 1) {
      const id = await connectionOf();
      await connect(id, (30 + i) * MINUTE);
      ids.push(id);
    }
    const ran = await run();
    expect(ran.map((r) => r.outcome)).toEqual(['again']);
    expect(tokenRequests()).toHaveLength(OAUTH_REFRESH_SLICE);
    // Oldest expiry first: the one that expires last is the one left.
    const refreshed = await Promise.all(ids.map((id) => readOAuthStatus(ws.db, id)));
    expect(refreshed.map((s) => s?.refreshedAt !== null)).toEqual([
      ...Array(OAUTH_REFRESH_SLICE).fill(true),
      false,
    ]);
  }, 120_000);

  it('asks for another vendor in the same run, however many connections one that is away has', async () => {
    await grantFeatures(ws.tenantId, ['connectors.http']);
    try {
      for (let i = 0; i < OAUTH_REFRESH_SLICE + 1; i += 1) {
        await connect(await connectionOf(), (10 + i) * MINUTE);
      }
      // In the first run nobody was asked yet, in the second most were in vain.
      for (const minutes of [50, 55]) {
        fake.mode.error = null;
        const healthy = await connectionOf(ownDef);
        await connect(healthy, minutes * MINUTE, ownDef);
        fake.mode.error = { status: 503, error: 'temporarily_unavailable' };
        await run();
        const { refresh_away_since } = (await oauthRow(healthy)) ?? {};
        // It was asked (the fake stands for both vendors, so it is away too).
        expect(refresh_away_since).not.toBeNull();
      }
    } finally {
      await setFeature('connectors.http', false);
    }
  }, 120_000);

  it('gives no `again` when every refresh of a full slice failed for a passing reason', async () => {
    for (let i = 0; i < OAUTH_REFRESH_SLICE + 1; i += 1) {
      await connect(await connectionOf(), (30 + i) * MINUTE);
    }
    // The vendor is down: each refresh answers http_503 (transient) and its row stays due.
    fake.mode.error = { status: 503, error: 'temporarily_unavailable' };
    const ran = await run();
    expect(ran.map((r) => r.outcome)).toEqual(['done']);
    expect(tokenRequests()).toHaveLength(OAUTH_REFRESH_SLICE);
    expect(await failedNotifications()).toHaveLength(0);
  }, 120_000);
});

describe('a refused refresh', () => {
  it('tells each administrator once and no one else; a second run adds nothing', async () => {
    const id = await connectionOf();
    await connect(id, 40 * MINUTE);
    fake.mode.error = { status: 400, error: 'invalid_grant', description: VENDOR_TEXT };

    await run();
    expect(tokenRequests()).toHaveLength(1);
    const told = await failedNotifications();
    expect(told.map((n) => n.user_id).sort()).toEqual(
      [ws.members.admin.userId, ws.mover.userId].sort(),
    );
    for (const n of told) {
      expect(Object.keys(n.subject).sort()).toEqual(['code', 'connectionId']);
      expect(n.subject.connectionId).toBe(id);
    }
    expect(told.map((n) => n.user_id)).not.toContain(ws.members.sales.userId);
    expect((await readOAuthStatus(ws.db, id))?.refreshFailedAt).toBeInstanceOf(Date);

    // A second run: the row is failed, the vendor is not asked, no notification is added.
    fake.requests.length = 0;
    await run();
    expect(tokenRequests()).toHaveLength(0);
    expect(await failedNotifications()).toHaveLength(2);
    await expectNoLeak();
  });

  it("tells the administrators also when a workflow's call found the refusal, once", async () => {
    const id = await connectionOf();
    await connect(id, 30_000);
    fake.mode.error = { status: 400, error: 'invalid_grant', description: VENDOR_TEXT };
    const call = () =>
      callConnector(ws.db, actor(), {
        connectionId: id,
        operation: 'me',
        input: {},
        source: 'test',
        features: FEATURES,
      });
    const first = await call();
    expect(first.ok).toBe(false);
    const told = await failedNotifications();
    expect(told.map((n) => n.user_id).sort()).toEqual(
      [ws.members.admin.userId, ws.mover.userId].sort(),
    );
    expect(told.every((n) => n.subject.connectionId === id)).toBe(true);
    // The schedule finds the row failed already: nothing more, the call again: nothing more.
    await run();
    await call();
    expect(await failedNotifications()).toHaveLength(2);
    await expectNoLeak();
  });

  it('our own refused client marks no connection and tells no customer; the run waits for the pause', async () => {
    const id = await connectionOf();
    await connect(id, 40 * MINUTE);
    await connectionOf(ccDef);
    fake.mode.error = { status: 401, error: 'invalid_client', description: VENDOR_TEXT };
    await run();
    expect(tokenRequests()).toHaveLength(2);
    expect(await failedNotifications()).toHaveLength(0);
    expect(await oauthRow(id)).toMatchObject({ refresh_failed_at: null, refresh_tries: 1 });

    // Within the pause: not asked, though the client would be good again.
    fake.mode.error = null;
    fake.requests.length = 0;
    await run();
    expect(tokenRequests()).toHaveLength(0);
    await asMigrator('update tenant.integration_oauth set refresh_retry_at = now()');
    await run();
    expect(grants().sort()).toEqual(['client_credentials', 'refresh_token']);
    expect(await oauthRow(id)).toMatchObject({ refresh_retry_at: null, refresh_tries: 0 });
    await expectNoLeak();
  });

  it('paused connections take no place in a run from one that is due', async () => {
    for (let i = 0; i <= OAUTH_REFRESH_SLICE; i += 1) {
      await connect(await connectionOf(), 10 * MINUTE);
    }
    await asMigrator(
      `update tenant.integration_oauth
          set refresh_retry_at = now() + interval '20 minutes', refresh_tries = 5`,
    );
    const due = await connectionOf();
    await connect(due, 40 * MINUTE);
    await run();
    expect(tokenRequests()).toHaveLength(1);
    expect((await oauthRow(due))?.refreshed_at).not.toBeNull();
  });

  it('tells the administrators once when a day of refusals nobody listed ends a connection', async () => {
    const id = await connectionOf();
    await connect(id, 40 * MINUTE);
    await asMigrator(
      `update tenant.integration_oauth
          set refresh_tries = 30, refresh_refused_since = now() - interval '25 hours',
              refresh_refused_code = 'oauth_admin_policy_enforced'
        where connection_id = $1::uuid`,
      [id],
    );
    fake.mode.error = { status: 400, error: 'admin_policy_enforced', description: VENDOR_TEXT };
    await run();
    await run();
    expect(tokenRequests()).toHaveLength(1);
    const told = (await failedNotifications()).map((n) => n.user_id);
    expect(told.length).toBeGreaterThan(0);
    expect(new Set(told).size).toBe(told.length);
    expect(await oauthRow(id)).toMatchObject({ refresh_failed_code: 'oauth_refresh_refused' });
    await expectNoLeak();
  });

  it('asks a connection marked after such a day again when its six hours are over', async () => {
    const id = await connectionOf();
    await connect(id, 40 * MINUTE);
    const mark = (retry: string) =>
      asMigrator(
        `update tenant.integration_oauth
            set refresh_failed_code = 'oauth_refresh_refused', refresh_refused_code = 'http_403',
                refresh_retry_at = ${retry}
          where connection_id = $1::uuid`,
        [id],
      );
    await mark(`now() + interval '5 hours', refresh_failed_at = now()`);
    await run();
    expect(tokenRequests()).toHaveLength(0);
    await mark(`now(), refresh_failed_at = now() - interval '61 days'`);
    await run();
    expect(tokenRequests()).toHaveLength(0);
    await mark('now(), refresh_failed_at = now()');
    await run();
    expect(grants()).toEqual(['refresh_token']);
    expect(await oauthRow(id)).toMatchObject({
      refresh_failed_at: null,
      refresh_failed_code: null,
    });
  });

  it('leaves out connections marked more than 60 days ago: they take no place of the 20', async () => {
    for (let n = 0; n < 21; n += 1) await connect(await connectionOf(), 40 * MINUTE);
    await asMigrator(
      `update tenant.integration_oauth
          set refresh_failed_code = 'oauth_refresh_refused', refresh_refused_code = 'http_403',
              refresh_retry_at = now(), refresh_failed_at = now() - interval '61 days'`,
    );
    await connect(await connectionOf(), 40 * MINUTE);
    // `again` would say that due rows were left behind.
    expect((await run()).map((r) => r.outcome)).toEqual(['done']);
    expect(tokenRequests()).toHaveLength(1);
  });

  it('asks again for a row an earlier version marked for a fault of ours', async () => {
    const id = await connectionOf();
    await connect(id, 40 * MINUTE);
    await asMigrator(
      `update tenant.integration_oauth
          set refresh_failed_at = now() - interval '1 hour',
              refresh_failed_code = 'oauth_invalid_client'
        where connection_id = $1::uuid`,
      [id],
    );
    await run();
    expect(grants()).toEqual(['refresh_token']);
    expect(await oauthRow(id)).toMatchObject({ refresh_failed_at: null });
  });

  it('asks a refused client-credentials connection again after 15 minutes, and tells once', async () => {
    fake.mode.error = { status: 400, error: 'invalid_grant', description: VENDOR_TEXT };
    const id = await connectionOf(ccDef);
    await run();
    expect(tokenRequests()).toHaveLength(1);
    expect(await failedNotifications()).toHaveLength(2);

    // Within 15 minutes: not asked.
    fake.requests.length = 0;
    await run();
    expect(tokenRequests()).toHaveLength(0);

    // After 15 minutes (moved back by the migrator): asked, refused again, not told again.
    await asMigrator(
      `update tenant.integration_oauth set refresh_failed_at = now() - interval '20 minutes'
        where connection_id = $1::uuid`,
      [id],
    );
    await run();
    expect(tokenRequests()).toHaveLength(1);
    expect(await failedNotifications()).toHaveLength(2);
    await expectNoLeak();
  });
});
