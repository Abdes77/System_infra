// `connections.oauth.start` and `connections.oauth.status` (TOAUS04; autobuild/SPEC.md Q37.62,
// Q37.65, Q37.66): who may call them (the grant `config.edit.workflows`, the feature
// `connectors.oauth`), every refusal of the start, the authorize URL it answers (PKCE S256 over
// the verifier it stored, the redirect URI on the app host, a 43-character state), the one state
// row it stores (only the state's SHA-256, the verifier sealed for that hash with the starter and
// the request's host), the audit row that holds neither, the two-feature rule of
// `startOAuthFlow` called directly, and the status before and after a token is stored (a row made
// by a refresh lease alone is not connected). The checks of the URL and of S256 are written here
// with their own code, not the flow code's.
import { createHash, randomBytes } from 'node:crypto';
import { type Actor, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type ConnectorDef,
  claimRefreshLease,
  createConnection,
  defineConnector,
  getConnector,
  OAUTH_CALLBACK_PATH,
  oauthRedirectUri,
  openSecrets,
  type SecretBox,
  startOAuthFlow,
  storeTokens,
} from '../../src/connectors/index.ts';
import { testApp } from '../../src/testing.ts';
import { defineFakeOAuthConnector } from '../connectors/oauth-fake.ts';
import { answer, crmWorkspace, type Workspace } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const PROBE_HOST = 'oauth-probe.example.test';
const probe = defineFakeOAuthConnector({ key: 'oauth_probe', host: PROBE_HOST, flow: 'code' });
const cc = defineFakeOAuthConnector({
  key: 'toaus04_cc',
  host: 'id.toaus04-cc.example.test',
  flow: 'client_credentials',
});
/** A code-flow connector whose own feature is `connectors.slack` (off in the workspace). */
const SLACKISH_HOST = 'slackish.toaus04.example.test';
const slackish: ConnectorDef =
  getConnector('toaus04_slackish') ??
  defineConnector({
    key: 'toaus04_slackish',
    feature: 'connectors.slack',
    nameKey: 'connectors:toaus04_slackish.name',
    hosts: { fixed: [SLACKISH_HOST] },
    settings: [],
    secrets: [],
    operations: [
      {
        key: 'me',
        labelKey: 'connectors:toaus04_slackish.me',
        input: [],
        output: [],
        build: () => ({ method: 'GET', url: `https://${SLACKISH_HOST}/api/me` }),
        read: () => ({}),
      },
    ],
    oauth: {
      flow: 'code',
      authorizeUrl: `https://${SLACKISH_HOST}/authorize`,
      tokenUrl: `https://${SLACKISH_HOST}/token`,
      scopes: ['chat.write'],
      clientIdEnv: 'OAUTH_TOAUS04_SLACKISH_CLIENT_ID',
      clientSecretEnv: 'OAUTH_TOAUS04_SLACKISH_CLIENT_SECRET',
    },
  });

const CLIENT_ID = 'toaus04-client-id';
const CLIENT_SECRET = `toaus04-client-secret-${randomBytes(8).toString('hex')}`;
const ENV: Record<string, string> = {
  OAUTH_FAKE_OAUTH_PROBE_CLIENT_ID: CLIENT_ID,
  OAUTH_FAKE_OAUTH_PROBE_CLIENT_SECRET: CLIENT_SECRET,
  OAUTH_FAKE_TOAUS04_CC_CLIENT_ID: CLIENT_ID,
  OAUTH_FAKE_TOAUS04_CC_CLIENT_SECRET: CLIENT_SECRET,
  OAUTH_TOAUS04_SLACKISH_CLIENT_ID: CLIENT_ID,
  OAUTH_TOAUS04_SLACKISH_CLIENT_SECRET: CLIENT_SECRET,
};

interface Issue {
  path: string;
  code: string;
}
interface Status {
  oauth: boolean;
  flow: 'code' | 'client_credentials' | null;
  connected: boolean;
  expiresAt: string | null;
  scopes: string[];
  connectedAt: string | null;
  refreshedAt: string | null;
  refreshFailedAt: string | null;
  refreshFailedCode: string | null;
  unreachableSince: string | null;
}

const app = testApp();
let ws: Workspace;
/** A tenant with `connectors.core` and `connectors.http` but not `connectors.oauth`. */
let plain: Workspace;
let actor: Actor;
const tag = () => newId().replaceAll('-', '').slice(-10);
/** Values to restore after a test changed them. */
const saved = new Map<string, string | undefined>();

function setEnv(name: string, value: string | undefined): void {
  if (!saved.has(name)) saved.set(name, process.env[name]);
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

afterEach(() => {
  for (const [name, value] of saved) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  saved.clear();
});

async function grant(tenantId: string, features: Record<string, boolean>): Promise<void> {
  const json = JSON.stringify(features);
  await withConn('migrator', 'platform', async (c) => {
    for (const key of Object.keys(features)) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
    }
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features) values ($1, $2::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || excluded.features`,
      [tenantId, json],
    );
  });
}

const call = <T = unknown>(procedure: string, input?: unknown, w: Workspace = ws) =>
  answer<T>(app.as(w.members.admin.session, w.host).call(procedure, input));
const issuesOf = (data: unknown): Issue[] =>
  ((data as { data?: { issues?: Issue[] } }).data?.issues ?? []) as Issue[];

/** A connection of the connector, made directly in the tenant (its own feature given on). */
async function connectionOf(def: ConnectorDef, w: Workspace = ws): Promise<string> {
  const id = newId();
  await createConnection(
    w.db,
    actor,
    { id, key: `o_${tag()}`, name: `${def.key} connection`, connector: def.key, settings: {} },
    { features: [def.feature, 'connectors.oauth'] },
  );
  return id;
}

/** An `http` connection made through the API. */
async function httpConnection(): Promise<string> {
  const id = newId();
  const res = await call('connections.create', {
    id,
    key: `h_${tag()}`,
    name: 'Orders API',
    connector: 'http',
    settings: { baseUrl: 'https://api.toaus04.example.com/v1', auth: 'none' },
  });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return id;
}

/** The state rows of a tenant, as the migrator sees them. */
async function statesOf(tenantId: string) {
  return withConn('migrator', 'platform', (c) =>
    c.query<{ state_hash: string; connection_id: string; code_verifier_box: SecretBox }>(
      `select state_hash, connection_id::text, code_verifier_box from platform.oauth_states
        where tenant_id = $1::uuid order by created_at`,
      [tenantId],
    ),
  );
}

async function clearStates(tenantId: string): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.oauth_states where tenant_id = $1::uuid', [tenantId]),
  );
}

/** The audit rows and event payloads of one connection, read as erp_admin in the tenant. */
async function trailOf(id: string) {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const audit = await c.query<{ action: string; detail: unknown }>(
      `select action, detail from tenant.audit_log where object_kind = 'connection'
        and object_id = $1 order by at, id`,
      [id],
    );
    const outbox = await c.query<{ topic: string; payload: unknown }>(
      `select topic, payload from tenant.outbox where payload->>'connectionId' = $1
        order by id`,
      [id],
    );
    await c.query('commit');
    return { audit, outbox };
  });
}

/** Expects a VALIDATION answer with exactly one issue at `connectionId`. */
async function expectRefused(connectionId: string, code: string): Promise<void> {
  const res = await call('connections.oauth.start', { connectionId });
  expect(res.status, JSON.stringify(res.data)).toBe(422);
  expect(issuesOf(res.data)).toEqual([{ path: 'connectionId', code }]);
}

beforeAll(async () => {
  for (const [name, value] of Object.entries(ENV)) process.env[name] = value;
  ws = await crmWorkspace();
  plain = await crmWorkspace();
  // `connectors.slack` stays off: the own feature of `toaus04_slackish`.
  await grant(ws.tenantId, {
    'connectors.core': true,
    'connectors.http': true,
    'connectors.oauth': true,
  });
  await grant(plain.tenantId, { 'connectors.core': true, 'connectors.http': true });
  actor = { userId: ws.members.admin.userId, staffId: null, requestId: `req-${tag()}` };
}, 120_000);

describe('who may call connections.oauth.*', () => {
  it('answers FORBIDDEN to a member without config.edit.workflows, for both procedures', async () => {
    const id = await connectionOf(probe);
    const viewer = app.as(ws.members.viewer.session, ws.host);
    for (const path of ['connections.oauth.start', 'connections.oauth.status']) {
      expect((await viewer.call(path, { connectionId: id })).status, path).toBe(403);
    }
    expect(
      await statesOf(ws.tenantId).then((rows) => rows.filter((r) => r.connection_id === id)),
    ).toEqual([]);
  });

  it('answers NOT_FOUND to a tenant without connectors.oauth, for both procedures (the meta)', async () => {
    const id = await connectionOf(probe, plain);
    for (const path of ['connections.oauth.start', 'connections.oauth.status']) {
      expect((await call(path, { connectionId: id }, plain)).status, path).toBe(404);
    }
    expect(await statesOf(plain.tenantId)).toEqual([]);
  });

  it('needs a session', async () => {
    const res = await app.as(null, ws.host).call('connections.oauth.status', {
      connectionId: newId(),
    });
    expect(res.status).toBe(401);
  });

  it('answers NOT_FOUND for no connection of the tenant, also a malformed id', async () => {
    const other = await connectionOf(probe, plain);
    for (const path of ['connections.oauth.start', 'connections.oauth.status']) {
      for (const connectionId of [newId(), 'not-a-uuid', other]) {
        expect((await call(path, { connectionId })).status, `${path} ${connectionId}`).toBe(404);
      }
    }
  });
});

describe('connections.oauth.start', () => {
  it('answers the vendor URL and stores exactly one state, its verifier sealed for its hash', async () => {
    const id = await connectionOf(probe);
    await clearStates(ws.tenantId);
    const res = await call<{ url: string }>('connections.oauth.start', { connectionId: id });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(Object.keys(res.data)).toEqual(['url']);
    const url = new URL(res.data.url);
    expect(`${url.protocol}//${url.host}${url.pathname}`).toBe(`https://${PROBE_HOST}/authorize`);
    const q = url.searchParams;
    expect(q.get('response_type')).toBe('code');
    expect(q.get('client_id')).toBe(CLIENT_ID);
    const redirect = `https://app.${process.env.APP_DOMAIN}/api/connections/oauth/callback`;
    expect(q.get('redirect_uri')).toBe(redirect);
    expect(oauthRedirectUri()).toBe(redirect);
    expect(OAUTH_CALLBACK_PATH).toBe('/api/connections/oauth/callback');
    expect(q.get('scope')).toBe('me.read');
    const state = q.get('state') ?? '';
    expect(state).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(state, 'base64url')).toHaveLength(32);
    expect(q.get('code_challenge_method')).toBe('S256');
    expect(res.data.url).not.toContain(CLIENT_SECRET);

    // Exactly one row, under the state's SHA-256 (never the state itself).
    const hash = createHash('sha256').update(state, 'utf8').digest('hex');
    const rows = await statesOf(ws.tenantId);
    expect(rows.map((r) => [r.state_hash, r.connection_id])).toEqual([[hash, id]]);
    const box = rows[0]?.code_verifier_box as SecretBox;
    const boxText = JSON.stringify(box);
    expect(boxText).not.toContain(state);

    // The box opens for the tenant and `oauth_state:<hash>` only.
    const opened = openSecrets(ws.tenantId, `oauth_state:${hash}`, box);
    expect(Object.keys(opened).sort()).toEqual(['host', 'userId', 'verifier']);
    expect(opened.userId).toBe(ws.members.admin.userId);
    expect(opened.host).toBe(ws.host);
    const verifier = opened.verifier as string;
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(boxText).not.toContain(verifier);
    expect(q.get('code_challenge')).toBe(
      createHash('sha256').update(verifier, 'ascii').digest('base64url'),
    );
    expect(res.data.url).not.toContain(verifier);
    expect(res.data.url).not.toContain(hash);
    expect(() => openSecrets(ws.tenantId, `oauth_state:${'0'.repeat(64)}`, box)).toThrow();
    expect(() => openSecrets(plain.tenantId, `oauth_state:${hash}`, box)).toThrow();

    // The audit row names the connector only; the event the connection only.
    const { audit, outbox } = await trailOf(id);
    const started = audit.filter((a) => a.action === 'connection.oauth.start');
    expect(started.map((a) => a.detail)).toEqual([{ connector: 'oauth_probe' }]);
    expect(
      outbox.filter((o) => o.topic === 'connection.oauth.started').map((o) => o.payload),
    ).toEqual([{ connectionId: id }]);
    const trail = JSON.stringify({ audit, outbox });
    for (const secret of [state, hash, verifier, res.data.url]) {
      expect(trail).not.toContain(secret);
    }
    await clearStates(ws.tenantId);
  });

  it('answers oauth_off for a connector without oauth', async () => {
    await expectRefused(await httpConnection(), 'oauth_off');
  });

  it('answers oauth_flow for a client_credentials connector', async () => {
    await expectRefused(await connectionOf(cc), 'oauth_flow');
  });

  it("answers connector_off when the connector's own feature is off", async () => {
    await expectRefused(await connectionOf(slackish), 'connector_off');
  });

  it('answers connection_disabled for a disabled connection', async () => {
    const id = await connectionOf(probe);
    const res = await call('connections.update', {
      id,
      expectedVersion: 1,
      status: 'disabled',
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    await expectRefused(id, 'connection_disabled');
  });

  it('answers oauth_not_configured when the client id or secret is empty', async () => {
    const id = await connectionOf(probe);
    setEnv('OAUTH_FAKE_OAUTH_PROBE_CLIENT_ID', '');
    await expectRefused(id, 'oauth_not_configured');
    setEnv('OAUTH_FAKE_OAUTH_PROBE_CLIENT_ID', CLIENT_ID);
    setEnv('OAUTH_FAKE_OAUTH_PROBE_CLIENT_SECRET', undefined);
    await expectRefused(id, 'oauth_not_configured');
    expect(await statesOf(ws.tenantId)).toEqual([]);
  });

  it('answers oauth_not_configured without an app host (startOAuthFlow)', async () => {
    const id = await connectionOf(probe);
    setEnv('APP_DOMAIN', '');
    expect(oauthRedirectUri()).toBeNull();
    await expect(
      startOAuthFlow(ws.db, actor, {
        userId: ws.members.admin.userId,
        connectionId: id,
        host: ws.host,
        features: ['connectors.core', 'connectors.oauth'],
      }),
    ).rejects.toMatchObject({ issues: [{ path: 'connectionId', code: 'oauth_not_configured' }] });
    expect(await statesOf(ws.tenantId)).toEqual([]);
  });

  it('answers secrets_unavailable without TENANT_SECRETS_KEYS', async () => {
    const id = await connectionOf(probe);
    setEnv('TENANT_SECRETS_KEYS', undefined);
    await expectRefused(id, 'secrets_unavailable');
    expect(await statesOf(ws.tenantId)).toEqual([]);
  });

  it('answers oauth_state_limit when the tenant holds 20 live states', async () => {
    const id = await connectionOf(probe);
    await clearStates(ws.tenantId);
    await withConn('migrator', 'platform', async (c) => {
      for (let i = 0; i < 20; i += 1) {
        await c.query(
          `insert into platform.oauth_states (state_hash, tenant_id, connection_id, code_verifier_box)
           values ($1, $2::uuid, $3::uuid, '{}'::jsonb)`,
          [randomBytes(32).toString('hex'), ws.tenantId, id],
        );
      }
    });
    await expectRefused(id, 'oauth_state_limit');
    expect(await statesOf(ws.tenantId)).toHaveLength(20);
    const { audit } = await trailOf(id);
    expect(audit.filter((a) => a.action === 'connection.oauth.start')).toEqual([]);
    await clearStates(ws.tenantId);
  });
});

describe('startOAuthFlow called directly', () => {
  it('answers connector_off when connectors.oauth, connectors.core or the own feature is off', async () => {
    const id = await connectionOf(probe);
    const other = await connectionOf(slackish);
    const run = (connectionId: string, features: string[]) =>
      startOAuthFlow(ws.db, actor, {
        userId: ws.members.admin.userId,
        connectionId,
        host: ws.host,
        features,
      });
    const off = { issues: [{ path: 'connectionId', code: 'connector_off' }] };
    await expect(run(id, ['connectors.core'])).rejects.toMatchObject(off);
    await expect(run(id, ['connectors.oauth'])).rejects.toMatchObject(off);
    await expect(run(other, ['connectors.core', 'connectors.oauth'])).rejects.toMatchObject(off);
    await expect(run(other, ['connectors.core', 'connectors.slack'])).rejects.toMatchObject(off);
    expect(await statesOf(ws.tenantId)).toEqual([]);
    // With every key on, it starts.
    const ok = await run(other, ['connectors.core', 'connectors.oauth', 'connectors.slack']);
    expect(new URL(ok.url).host).toBe(SLACKISH_HOST);
    const [row] = await statesOf(ws.tenantId);
    expect(row?.connection_id).toBe(other);
    await clearStates(ws.tenantId);
  });

  it('answers NOT_FOUND for a connection of another tenant', async () => {
    const other = await connectionOf(probe, plain);
    await expect(
      startOAuthFlow(getTenantDb(ws.tenantId), actor, {
        userId: ws.members.admin.userId,
        connectionId: other,
        features: ['connectors.core', 'connectors.oauth'],
      }),
    ).rejects.toMatchObject({ name: 'ConnectionNotFoundError' });
    expect(await statesOf(plain.tenantId)).toEqual([]);
  });
});

describe('connections.oauth.status', () => {
  const status = async (connectionId: string) => {
    const res = await call<Status>('connections.oauth.status', { connectionId });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data;
  };

  it('answers oauth false for a connector without oauth', async () => {
    expect(await status(await httpConnection())).toEqual({
      oauth: false,
      flow: null,
      connected: false,
      expiresAt: null,
      scopes: [],
      connectedAt: null,
      refreshedAt: null,
      refreshFailedAt: null,
      refreshFailedCode: null,
      unreachableSince: null,
    });
  });

  it('says since when the vendor cannot be reached, from a day on, of an active one only', async () => {
    const id = await connectionOf(probe);
    await claimRefreshLease(ws.db, actor, id, probe);
    const set = (what: string) =>
      withConn('migrator', 'tenant', async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
        await c.query(what, [id]);
        await c.query('commit');
      });
    const row = 'update tenant.integration_oauth set updated_at = now(),';
    await set(`${row} refresh_away_since = now() - interval '23 hours' where connection_id = $1`);
    expect((await status(id)).unreachableSince).toBeNull();
    await set(`${row} refresh_away_since = now() - interval '25 hours' where connection_id = $1`);
    const since = (await status(id)).unreachableSince ?? '';
    expect(Math.abs(Date.now() - new Date(since).getTime() - 25 * 3_600_000)).toBeLessThan(60_000);
    await set(`update tenant.integration_connections set status = 'disabled' where id = $1`);
    expect((await status(id)).unreachableSince).toBeNull();
  });

  it('answers not connected before a token, also for a lease-only row, then connected', async () => {
    const id = await connectionOf(probe);
    const empty: Status = {
      oauth: true,
      flow: 'code',
      connected: false,
      expiresAt: null,
      scopes: [],
      connectedAt: null,
      refreshedAt: null,
      refreshFailedAt: null,
      refreshFailedCode: null,
      unreachableSince: null,
    };
    expect(await status(id)).toEqual(empty);

    // A refresh lease makes the OAuth row without a token: still not connected.
    expect(await claimRefreshLease(ws.db, actor, id, probe)).not.toBeNull();
    expect(await status(id)).toEqual(empty);

    const access = `at-toaus04-${tag()}`;
    const refresh = `rt-toaus04-${tag()}`;
    const expiresAt = new Date(Date.now() + 3_600_000);
    await storeTokens(ws.db, actor, {
      connectionId: id,
      flow: 'code',
      kind: 'connect',
      tokens: { accessToken: access, refreshToken: refresh, expiresAt, scopes: ['me.read'] },
    });
    const after = await status(id);
    expect(after).toMatchObject({
      oauth: true,
      flow: 'code',
      connected: true,
      expiresAt: expiresAt.toISOString(),
      scopes: ['me.read'],
      refreshedAt: null,
      refreshFailedAt: null,
      refreshFailedCode: null,
      unreachableSince: null,
    });
    expect(Date.parse(after.connectedAt ?? '')).not.toBeNaN();
    const text = JSON.stringify(after);
    expect(text).not.toContain(access);
    expect(text).not.toContain(refresh);
  });

  it('answers the flow client_credentials for such a connector', async () => {
    const res = await status(await connectionOf(cc));
    expect(res).toMatchObject({ oauth: true, flow: 'client_credentials', connected: false });
  });
});
