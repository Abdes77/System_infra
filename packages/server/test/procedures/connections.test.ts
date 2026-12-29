// `connections.*` (docs/design/part-08.md 2.15, 2.16 and 4.2): who may call them, every
// validation code, the conflicts, set, clear and keep of each secret, the rule that a kept secret
// never follows a connection to another host, the test call through the real gate
// (`createTestEgress` with `connect`) and its rate limit, and the paged call records.

import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { createTestEgress, startTestServer, type TestServer } from '@erp/egress/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  type ConnectorDef,
  ConnectorInputError,
  defineConnector,
  getConnector,
  readConnection,
  storeTokens,
} from '../../src/connectors/index.ts';
import { openTokens } from '../../src/connectors/oauth/store.ts';
import { testApp } from '../../src/testing.ts';
import { type GrantWorkspace, grantWorkspace } from '../permissions/support.ts';
import { answer, crmWorkspace, type Workspace } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const API = 'api.example.com';
const MOVED = 'moved.example.com';
const TOKEN = 'tok-planted-a81f3c';
const USERNAME = 'user-planted-5d2e';

interface Issue {
  path: string;
  code: string;
  message?: string;
}
interface ConnectionItem {
  id: string;
  key: string;
  name: string;
  connector: string;
  host: string;
  status: string;
  version: number;
  secrets: { name: string; set: boolean }[];
  lastTest: { at: string; ok: boolean; code: string | null } | null;
  updatedAt: string;
}
interface CallItem {
  id: string;
  at: string;
  source: string;
  method: string;
  path: string;
  status: number | null;
  code: string | null;
  ms: number;
}

const app = testApp();
let ws: Workspace;
/** A tenant without the feature `connectors.core`. */
let plain: Workspace;
let server: TestServer;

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
const tag = () => newId().replaceAll('-', '').slice(-10);

/** A valid `connections.create` input of an `http` connection on `host` with a bearer token. */
const httpInput = (over: Record<string, unknown> = {}, host = API, path = '/v1') => ({
  id: newId(),
  key: `c_${tag()}`,
  name: 'Orders API',
  connector: 'http',
  settings: { baseUrl: `https://${host}${path}`, auth: 'bearer' },
  secrets: { token: TOKEN },
  ...over,
});

async function create(over: Record<string, unknown> = {}, host = API, path = '/v1') {
  const input = httpInput(over, host, path);
  const res = await call<{ id: string; version: number }>('connections.create', input);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return { ...input, ...res.data };
}

async function listed(id: string): Promise<ConnectionItem | undefined> {
  const res = await call<{ items: ConnectionItem[] }>('connections.list');
  expect(res.status).toBe(200);
  return res.data.items.find((c) => c.id === id);
}

/**
 * Valid `http` settings whose JSON, as the server writes it, is exactly `bytes` long. The table
 * measures the `jsonb` text, which is 3 bytes longer for these two members (a space after each
 * `:` and after the `,`). U+0001 is one of the 2,048 characters a URL may have and six bytes of
 * JSON (`\u0001`).
 */
const settingsOf = (bytes: number) => {
  const room =
    bytes - Buffer.byteLength(JSON.stringify({ baseUrl: `https://${API}/`, auth: 'none' }));
  const controls = Math.floor(room / 6);
  const baseUrl = `https://${API}/${'\u0001'.repeat(controls)}${'a'.repeat(room - controls * 6)}`;
  const settings = { baseUrl, auth: 'none' };
  expect(Buffer.byteLength(JSON.stringify(settings))).toBe(bytes);
  return settings;
};

const setNames = (c: ConnectionItem | undefined) =>
  (c?.secrets ?? []).filter((s) => s.set).map((s) => s.name);

/** The audit rows and event topics of one connection, read as erp_admin in the tenant. */
async function trailOf(id: string) {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const audit = await c.query(
      `select action, detail from tenant.audit_log where object_kind = 'connection'
        and object_id = $1 order by at, id`,
      [id],
    );
    const outbox = await c.query(
      `select topic, payload from tenant.outbox where payload->>'connectionId' = $1
        order by id`,
      [id],
    );
    await c.query('commit');
    return { audit, outbox };
  });
}

/** The connection row and its call records as the migrator sees them. */
async function rowsOf(id: string) {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const conn = await c.query(
      'select secret_box, secret_names from tenant.integration_connections where id = $1::uuid',
      [id],
    );
    const calls = await c.query(
      'select count(*)::int as n from tenant.connector_calls where connection_id = $1::uuid',
      [id],
    );
    await c.query('commit');
    return { conn: conn[0], calls: Number(calls[0]?.n ?? 0) };
  });
}

beforeAll(async () => {
  server = await startTestServer((req) => {
    const status = /\/s(\d{3})$/.exec(req.path)?.[1];
    return status
      ? { status: Number(status), body: 'no' }
      : { status: 200, headers: { 'content-type': 'application/json' }, body: '{"ok":true}' };
  });
  const target = { address: '127.0.0.1', port: server.port };
  setEgressForTests(
    createTestEgress({
      resolve: { [API]: ['127.0.0.1'], [MOVED]: ['127.0.0.1'] },
      allowAddresses: ['127.0.0.1'],
      connect: { [API]: target, [MOVED]: target },
    }),
  );
  ws = await crmWorkspace();
  plain = await crmWorkspace();
  // `connectors.slack` stays off: a Slack connection is `connector_off`.
  await grant(ws.tenantId, { 'connectors.core': true, 'connectors.http': true });
}, 120_000);

afterAll(async () => {
  setEgressForTests(null);
  await server?.close();
});

beforeEach(() => {
  server.requests.length = 0;
});

const everyProcedure = (id: string): [string, unknown][] => [
  ['connections.types', undefined],
  ['connections.list', undefined],
  ['connections.create', httpInput()],
  ['connections.update', { id, expectedVersion: 1, name: 'x' }],
  ['connections.remove', { id }],
  ['connections.test', { id }],
  ['connections.calls', { id }],
];

describe('who may use the procedures', () => {
  it('answers NOT_FOUND for every procedure with the feature off, like an unknown path', async () => {
    for (const [path, input] of everyProcedure(newId())) {
      expect((await call(path, input, plain)).status, path).toBe(404);
    }
  });

  it('answers FORBIDDEN to a member without the grant config.edit.workflows', async () => {
    const { id } = await create();
    const viewer = app.as(ws.members.viewer.session, ws.host);
    for (const [path, input] of everyProcedure(id)) {
      expect((await viewer.call(path, input)).status, path).toBe(403);
    }
    expect((await listed(id))?.version).toBe(1);
  });

  it('needs a session', async () => {
    expect((await app.as(null, ws.host).call('connections.list')).status).toBe(401);
  });

  it('answers NOT_FOUND for an id the tenant does not have, in every procedure that takes one', async () => {
    for (const [path, input] of everyProcedure(newId()).slice(3)) {
      expect((await call(path, input)).status, path).toBe(404);
    }
    expect((await call('connections.test', { id: 'not-a-uuid' })).status).toBe(404);
  });
});

describe('the grant that manages connections (design 2.16)', () => {
  // One published tenant role per grant (permissions/support.ts); the `mover` member holds one.
  let g: GrantWorkspace;
  beforeAll(async () => {
    g = await grantWorkspace({ features: { 'connectors.core': true, 'connectors.http': true } });
  }, 120_000);
  const as = <T = unknown>(procedure: string, input?: unknown) =>
    answer<T>(g.call(g.ws.mover, procedure, input));
  const adminCreate = async () => {
    const res = await answer<{ id: string; version: number }>(
      g.call(g.ws.members.admin, 'connections.create', httpInput()),
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data.id;
  };
  const versionOf = async (id: string) => {
    const res = await answer<{ items: ConnectionItem[] }>(
      g.call(g.ws.members.admin, 'connections.list'),
    );
    expect(res.status).toBe(200);
    return res.data.items.find((c) => c.id === id)?.version;
  };

  it('answers FORBIDDEN to a member with only config.edit.pages, and changes nothing', async () => {
    await g.hold('config.edit.pages');
    const id = await adminCreate();
    for (const [path, input] of everyProcedure(id)) {
      expect((await as(path, input)).status, path).toBe(403);
    }
    expect(await versionOf(id)).toBe(1);
  });

  for (const set of ['config.edit.workflows', 'customize'] as const) {
    it(`lets a member with only ${set} use every procedure`, async () => {
      await g.hold(set);
      expect((await as('connections.types')).status).toBe(200);
      expect((await as('connections.list')).status).toBe(200);
      const input = httpInput();
      const made = await as<{ id: string; version: number }>('connections.create', input);
      expect(made.status, JSON.stringify(made.data)).toBe(200);
      const { id } = made.data;
      const changed = await as('connections.update', { id, expectedVersion: 1, name: 'Renamed' });
      expect(changed.status, JSON.stringify(changed.data)).toBe(200);
      expect(await versionOf(id)).toBe(2);
      const tested = await as<{ ok: boolean }>('connections.test', { id });
      expect(tested.status, JSON.stringify(tested.data)).toBe(200);
      expect(tested.data.ok).toBe(true);
      expect((await as('connections.calls', { id })).status).toBe(200);
      expect((await as('connections.remove', { id })).status).toBe(200);
      expect(await versionOf(id)).toBeUndefined();
    });
  }
});

describe('connections.types', () => {
  it('lists the connectors with catalog keys, hosts, fields and whether each is on', async () => {
    const res = await call<{ types: Record<string, unknown>[] }>('connections.types');
    expect(res.status).toBe(200);
    const http = res.data.types.find((t) => t.key === 'http');
    const slack = res.data.types.find((t) => t.key === 'slack');
    expect(http).toMatchObject({
      nameKey: 'connectors:http.name',
      enabled: true,
      hosts: { fromSetting: 'baseUrl' },
      secrets: [
        { name: 'token', labelKey: 'connectors:http.secrets.token' },
        { name: 'username', labelKey: 'connectors:http.secrets.username' },
        { name: 'password', labelKey: 'connectors:http.secrets.password' },
      ],
    });
    expect(((http?.settings ?? []) as { name: string }[]).map((f) => f.name)).toEqual([
      'baseUrl',
      'auth',
      'authHeader',
    ]);
    expect(http?.operations).toMatchObject([{ key: 'request', output: 'declared' }]);
    expect(slack).toMatchObject({ enabled: false, hosts: { fixed: ['hooks.slack.com'] } });
  });
});

describe('connections.create', () => {
  it('adds a connection, lists its secrets as set or not, and never shows a value', async () => {
    const made = await create({ secrets: { token: TOKEN, username: USERNAME } });
    expect(made.version).toBe(1);
    const item = await listed(made.id);
    expect(item).toMatchObject({
      key: made.key,
      name: 'Orders API',
      connector: 'http',
      host: API,
      status: 'active',
      version: 1,
      lastTest: null,
      secrets: [
        { name: 'token', set: true },
        { name: 'username', set: true },
        { name: 'password', set: false },
      ],
    });
    const trail = await trailOf(made.id);
    expect(trail.audit.map((r) => r.action)).toEqual(['connection.create']);
    expect(trail.audit[0]?.detail).toEqual({
      connector: 'http',
      key: made.key,
      settings: ['auth', 'baseUrl'],
      secrets: ['token', 'username'],
    });
    expect(trail.outbox).toEqual([
      { topic: 'connection.create', payload: { connectionId: made.id } },
    ]);
    const everything = JSON.stringify([item, trail, await call('connections.list')]);
    expect(everything).not.toContain(TOKEN);
    expect(everything).not.toContain(USERNAME);
    // The box is sealed for this tenant and this connection: no value in the row either.
    const { conn } = await rowsOf(made.id);
    expect(JSON.stringify(conn)).not.toContain(TOKEN);
    expect(conn?.secret_names).toEqual(['token', 'username']);
  });

  it('answers CONFLICT to a repeated id and keeps the first connection', async () => {
    const made = await create();
    const again = await call('connections.create', httpInput({ id: made.id, name: 'Other' }));
    expect(again.status).toBe(409);
    expect(again.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'id_taken' } });
    expect((await listed(made.id))?.name).toBe('Orders API');
  });

  const refusals: [string, () => Record<string, unknown>, Issue[]][] = [
    [
      'an unknown connector',
      () => ({ connector: 'nope' }),
      [{ path: 'connector', code: 'unknown_connector' }],
    ],
    [
      'a connector whose feature is off',
      () => ({ connector: 'slack', settings: {}, secrets: { webhookPath: '/services/T/B/x' } }),
      [{ path: 'connector', code: 'connector_off' }],
    ],
    [
      'an unknown auth and an unknown setting',
      () => ({ settings: { baseUrl: `https://${API}/v1`, auth: 'magic', extra: 1 } }),
      [
        { path: 'settings.extra', code: 'invalid_setting' },
        { path: 'settings.auth', code: 'invalid_setting' },
      ],
    ],
    [
      'a missing base URL',
      () => ({ settings: { auth: 'none' } }),
      [{ path: 'settings.baseUrl', code: 'invalid_setting' }],
    ],
    [
      'an IP address as host',
      () => ({ settings: { baseUrl: 'https://127.0.0.1/v1', auth: 'none' } }),
      [{ path: 'settings.baseUrl', code: 'host', message: 'ip_literal' }],
    ],
    [
      'a port other than 443',
      () => ({ settings: { baseUrl: `https://${API}:8443/v1`, auth: 'none' } }),
      [{ path: 'settings.baseUrl', code: 'host', message: 'port' }],
    ],
    [
      "the workspace's own host",
      () => ({ settings: { baseUrl: `https://${ws.host}/api`, auth: 'none' } }),
      [{ path: 'settings.baseUrl', code: 'host', message: 'self_host' }],
    ],
    [
      'an unknown secret name',
      () => ({ secrets: { apiKey: 'x' } }),
      [{ path: 'secrets.apiKey', code: 'unknown_secret' }],
    ],
    [
      'a secret over 4,096 characters',
      () => ({ secrets: { token: 'a'.repeat(4097) } }),
      [{ path: 'secrets.token', code: 'secret_too_long' }],
    ],
    [
      'an empty secret and secrets with a line break',
      () => ({ secrets: { token: '', username: 'a\nb', password: 'a\rb' } }),
      [
        { path: 'secrets.token', code: 'secret_invalid' },
        { path: 'secrets.username', code: 'secret_invalid' },
        { path: 'secrets.password', code: 'secret_invalid' },
      ],
    ],
    [
      'a user name the basic scheme cannot carry',
      () => ({ secrets: { username: 'a:b', password: 'p' } }),
      [{ path: 'secrets.username', code: 'secret_invalid' }],
    ],
    // Text the database does not store as given is an issue of the input, never a failed insert.
    [
      'a NUL character in a setting',
      () => ({ settings: { baseUrl: `https://${API}/a\u0000b`, auth: 'none' }, secrets: {} }),
      [{ path: 'settings.baseUrl', code: 'invalid_setting' }],
    ],
    [
      'half of a surrogate pair in a setting',
      () => ({ settings: { baseUrl: `https://${API}/a\ud83db`, auth: 'none' }, secrets: {} }),
      [{ path: 'settings.baseUrl', code: 'invalid_setting' }],
    ],
    [
      'a NUL character in the name',
      () => ({ name: 'Orders\u0000API' }),
      [{ path: 'name', code: 'invalid' }],
    ],
    // 8,190 bytes of JSON pass the size the server measures; the table's `jsonb` text is 8,193.
    [
      'settings that only the size check of the table refuses',
      () => ({ settings: settingsOf(8190), secrets: {} }),
      [{ path: 'settings', code: 'invalid_setting' }],
    ],
    [
      'settings over the size limit as the server measures them',
      () => ({ settings: settingsOf(8193), secrets: {} }),
      [{ path: 'settings', code: 'invalid_setting' }],
    ],
  ];
  for (const [what, over, issues] of refusals) {
    it(`refuses ${what} and stores nothing`, async () => {
      const input = httpInput(over());
      const res = await call('connections.create', input);
      expect(res.status, JSON.stringify(res.data)).toBe(422);
      expect(issuesOf(res.data)).toEqual(issues);
      expect(await listed(input.id)).toBeUndefined();
    });
  }

  it('takes a secret of exactly 4,096 characters', async () => {
    await create({ secrets: { token: 'b'.repeat(4096) } });
  });

  it('takes the largest settings the table holds (8,192 bytes of jsonb text)', async () => {
    const made = await create({ settings: settingsOf(8189), secrets: {} });
    expect(await listed(made.id)).toMatchObject({ host: API, version: 1 });
  });

  it('answers key_taken, not a repeated id, when another create takes the key at the same moment', async () => {
    const input = httpInput();
    const res = await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      await c.query(
        `insert into tenant.integration_connections (tenant_id, id, key, name, connector, host)
         values ($1::uuid, $2::uuid, $3, 'First', 'http', $4)`,
        [ws.tenantId, newId(), input.key, API],
      );
      const [mine] = await c.query('select pg_current_xact_id()::text as xid');
      // The first create is not committed: the second one's own look-up does not see its row,
      // and its insert waits for this transaction on the unique index of the key.
      const pending = call('connections.create', input);
      let waiting = 0;
      for (let i = 0; i < 500 && waiting === 0; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 10));
        const [row] = await c.query(
          `select count(*)::int as n from pg_locks
            where locktype = 'transactionid' and not granted and transactionid::text = $1`,
          [mine?.xid],
        );
        waiting = Number(row?.n ?? 0);
      }
      expect(waiting, 'the second create waits for the first').toBe(1);
      await c.query('commit');
      return pending;
    });
    expect(res.status, JSON.stringify(res.data)).toBe(422);
    expect(issuesOf(res.data)).toEqual([{ path: 'key', code: 'key_taken' }]);
    expect(await listed(input.id)).toBeUndefined();
  });

  it('refuses a key another connection has with key_taken', async () => {
    const made = await create();
    const res = await call('connections.create', httpInput({ key: made.key }));
    expect(res.status).toBe(422);
    expect(issuesOf(res.data)).toEqual([{ path: 'key', code: 'key_taken' }]);
  });

  it('stores nothing when the secrets cannot be sealed (secrets_unavailable)', async () => {
    const saved = process.env.TENANT_SECRETS_KEYS;
    delete process.env.TENANT_SECRETS_KEYS;
    const input = httpInput();
    let res: Awaited<ReturnType<typeof call>>;
    try {
      res = await call('connections.create', input);
    } finally {
      process.env.TENANT_SECRETS_KEYS = saved;
    }
    expect(res.status).toBe(422);
    expect(issuesOf(res.data)).toEqual([{ path: 'secrets', code: 'secrets_unavailable' }]);
    expect(await listed(input.id)).toBeUndefined();
    expect((await trailOf(input.id)).audit).toEqual([]);
  });
});

describe('connections.update', () => {
  const update = (input: Record<string, unknown>) =>
    call<{ version: number }>('connections.update', input);
  /** The authorization header the test server saw on the connection's next test call. */
  const authSeen = async (id: string): Promise<string | undefined> => {
    server.requests.length = 0;
    const res = await call<{ ok: boolean }>('connections.test', { id });
    expect(res.data.ok, JSON.stringify(res.data)).toBe(true);
    return server.requests[0]?.headers.authorization;
  };

  it('raises the version and answers CONFLICT to a stale one', async () => {
    const made = await create();
    const first = await update({ id: made.id, expectedVersion: 1, name: 'Renamed' });
    expect(first).toMatchObject({ status: 200, data: { version: 2 } });
    const stale = await update({ id: made.id, expectedVersion: 1, name: 'Again' });
    expect(stale.status).toBe(409);
    expect(stale.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'version' } });
    expect(await listed(made.id)).toMatchObject({ name: 'Renamed', version: 2 });
  });

  it('keeps, sets and clears each secret, and audits names only', async () => {
    const made = await create({ secrets: { token: TOKEN, username: USERNAME } });
    // Keep: a change without secrets leaves both.
    expect((await update({ id: made.id, expectedVersion: 1, name: 'Kept' })).status).toBe(200);
    expect(setNames(await listed(made.id))).toEqual(['token', 'username']);
    expect(await authSeen(made.id)).toBe(`Bearer ${TOKEN}`);
    // Set: a new token; the user name is kept.
    const NEW_TOKEN = 'tok-planted-second-77';
    const set = await update({ id: made.id, expectedVersion: 2, secrets: { token: NEW_TOKEN } });
    expect(set.status).toBe(200);
    expect(setNames(await listed(made.id))).toEqual(['token', 'username']);
    expect(await authSeen(made.id)).toBe(`Bearer ${NEW_TOKEN}`);
    // Clear: the user name goes, the new token stays.
    const clear = await update({ id: made.id, expectedVersion: 3, secrets: { username: null } });
    expect(clear).toMatchObject({ status: 200, data: { version: 4 } });
    expect(setNames(await listed(made.id))).toEqual(['token']);
    expect(await authSeen(made.id)).toBe(`Bearer ${NEW_TOKEN}`);
    const trail = await trailOf(made.id);
    const updates = trail.audit.filter((r) => r.action === 'connection.update');
    expect(updates.map((r) => r.detail)).toEqual([
      { changed: ['name'], settings: [], secretsSet: [], secretsCleared: [] },
      { changed: [], settings: [], secretsSet: ['token'], secretsCleared: [] },
      { changed: [], settings: [], secretsSet: [], secretsCleared: ['username'] },
    ]);
    expect(trail.outbox.filter((r) => r.topic === 'connection.update')).toHaveLength(3);
    const text = JSON.stringify(trail);
    for (const value of [TOKEN, NEW_TOKEN, USERNAME]) expect(text).not.toContain(value);
  });

  it('keeps the user name when only the password is set (basic)', async () => {
    const made = await create({
      settings: { baseUrl: `https://${API}/v1`, auth: 'basic' },
      secrets: { username: USERNAME, password: 'first-pass' },
    });
    const res = await update({ id: made.id, expectedVersion: 1, secrets: { password: 'pw2' } });
    expect(res.status).toBe(200);
    const basic = Buffer.from(`${USERNAME}:pw2`, 'utf8').toString('base64');
    expect(await authSeen(made.id)).toBe(`Basic ${basic}`);
  });

  it('refuses the validation codes of create on an update', async () => {
    const made = await create();
    const cases: [Record<string, unknown>, Issue[]][] = [
      [
        {
          settings: { baseUrl: 'http://plain.example.com/', auth: 'none' },
          secrets: { token: null },
        },
        [{ path: 'settings.baseUrl', code: 'invalid_setting' }],
      ],
      [
        { settings: { baseUrl: `https://${ws.host}/x`, auth: 'none' }, secrets: { token: null } },
        [{ path: 'settings.baseUrl', code: 'host', message: 'self_host' }],
      ],
      [{ secrets: { nope: 'x' } }, [{ path: 'secrets.nope', code: 'unknown_secret' }]],
      [
        { secrets: { token: 'x'.repeat(4097) } },
        [{ path: 'secrets.token', code: 'secret_too_long' }],
      ],
      [{ secrets: { token: 'a\r\nb' } }, [{ path: 'secrets.token', code: 'secret_invalid' }]],
      [{ name: '' }, [{ path: 'name', code: 'invalid' }]],
      [{ name: 'Re\u0000named' }, [{ path: 'name', code: 'invalid' }]],
      [
        {
          settings: { baseUrl: `https://${API}/v1\u0000`, auth: 'none' },
          secrets: { token: null },
        },
        [{ path: 'settings.baseUrl', code: 'invalid_setting' }],
      ],
      // Under the size the server measures, over the size of the table's `jsonb` text.
      [
        { settings: settingsOf(8190), secrets: { token: null } },
        [{ path: 'settings', code: 'invalid_setting' }],
      ],
    ];
    for (const [over, issues] of cases) {
      const res = await update({ id: made.id, expectedVersion: 1, ...over });
      expect(res.status, JSON.stringify(over)).toBe(422);
      expect(issuesOf(res.data), JSON.stringify(over)).toEqual(issues);
    }
    expect((await listed(made.id))?.version).toBe(1);
    // The largest settings the table holds are taken, and nothing before was half applied.
    const largest = await update({
      id: made.id,
      expectedVersion: 1,
      settings: settingsOf(8189),
      secrets: { token: null },
    });
    expect(largest).toMatchObject({ status: 200, data: { version: 2 } });
    const updates = (await trailOf(made.id)).audit.filter((r) => r.action === 'connection.update');
    expect(updates).toHaveLength(1);
  });

  it('refuses secrets_unavailable when the kept secrets cannot be resealed', async () => {
    const made = await create({ secrets: { token: TOKEN, username: USERNAME } });
    const saved = process.env.TENANT_SECRETS_KEYS;
    delete process.env.TENANT_SECRETS_KEYS;
    let res: Awaited<ReturnType<typeof update>>;
    try {
      res = await update({ id: made.id, expectedVersion: 1, secrets: { username: null } });
    } finally {
      process.env.TENANT_SECRETS_KEYS = saved;
    }
    expect(issuesOf(res.data)).toEqual([{ path: 'secrets', code: 'secrets_unavailable' }]);
    expect(setNames(await listed(made.id))).toEqual(['token', 'username']);
  });

  it('keeps the token when only the path of the base URL changes, sealed again for the new settings', async () => {
    const made = await create({}, API, '/v1');
    const boxOf = async () => JSON.stringify((await rowsOf(made.id)).conn?.secret_box);
    const sealed = await boxOf();
    const path = { baseUrl: `https://${API}/v2`, auth: 'bearer' };
    // Without the key the box cannot be sealed for the new settings: nothing changes.
    const saved = process.env.TENANT_SECRETS_KEYS;
    delete process.env.TENANT_SECRETS_KEYS;
    let noKey: Awaited<ReturnType<typeof update>>;
    try {
      noKey = await update({ id: made.id, expectedVersion: 1, settings: path });
    } finally {
      process.env.TENANT_SECRETS_KEYS = saved;
    }
    expect(issuesOf(noKey.data)).toEqual([{ path: 'secrets', code: 'secrets_unavailable' }]);
    expect(await listed(made.id)).toMatchObject({ version: 1 });
    expect(await boxOf()).toBe(sealed);

    const res = await update({ id: made.id, expectedVersion: 1, settings: path });
    expect(res).toMatchObject({ status: 200, data: { version: 2 } });
    expect(setNames(await listed(made.id))).toEqual(['token']);
    // A box of its own for the row as it is now, and it opens there: the call carries the token.
    expect(await boxOf()).not.toBe(sealed);
    expect(await authSeen(made.id)).toBe(`Bearer ${TOKEN}`);
    expect(server.requests.map((r) => [r.headers.host, r.path])).toEqual([[API, '/v2']]);
    // The settings stated again as they are: the box stays as it is.
    const same = await boxOf();
    const again = await update({ id: made.id, expectedVersion: 2, settings: path });
    expect(again).toMatchObject({ status: 200, data: { version: 3 } });
    expect(await boxOf()).toBe(same);
    const detail = (await trailOf(made.id)).audit.filter((r) => r.action === 'connection.update');
    expect(detail.map((r) => r.detail)).toEqual([
      { changed: [], settings: ['baseUrl'], secretsSet: [], secretsCleared: [] },
      { changed: [], settings: [], secretsSet: [], secretsCleared: [] },
    ]);
  });

  it('never lets a kept token follow the connection to a new host (secrets_required)', async () => {
    const made = await create({}, API, '/v1');
    // A new base URL on another host, with the token kept: refused.
    const moved = { baseUrl: `https://${MOVED}/v2`, auth: 'bearer' };
    const kept = await update({ id: made.id, expectedVersion: 1, settings: moved });
    expect(kept.status).toBe(422);
    expect(issuesOf(kept.data)).toEqual([{ path: 'secrets.token', code: 'secrets_required' }]);
    // Another way of sending it on the same host: refused too.
    const header = { baseUrl: `https://${API}/v1`, auth: 'header', authHeader: 'x-api-key' };
    const sent = await update({ id: made.id, expectedVersion: 1, settings: header });
    expect(issuesOf(sent.data)).toEqual([{ path: 'secrets.token', code: 'secrets_required' }]);
    expect(await listed(made.id)).toMatchObject({ host: API, version: 1 });

    // The token cleared with the new base URL: the test call reaches the new host with no secret.
    const cleared = await update({
      id: made.id,
      expectedVersion: 1,
      settings: { baseUrl: `https://${MOVED}/v2`, auth: 'none' },
      secrets: { token: null },
    });
    expect(cleared).toMatchObject({ status: 200, data: { version: 2 } });
    expect(await listed(made.id)).toMatchObject({
      host: MOVED,
      secrets: [
        { name: 'token', set: false },
        { name: 'username', set: false },
        { name: 'password', set: false },
      ],
    });
    server.requests.length = 0;
    const tested = await call<{ ok: boolean; status: number }>('connections.test', {
      id: made.id,
    });
    expect(tested.data).toMatchObject({ ok: true, status: 200 });
    expect(server.requests).toHaveLength(1);
    const [request] = server.requests;
    expect(request?.headers.host).toBe(MOVED);
    expect(request?.path).toBe('/v2');
    expect(request?.headers.authorization).toBeUndefined();
    expect(JSON.stringify(request)).not.toContain(TOKEN);
    expect((await rowsOf(made.id)).conn?.secret_box).toBeNull();
    const detail = (await trailOf(made.id)).audit.find((r) => r.action === 'connection.update');
    expect(detail?.detail).toEqual({
      changed: [],
      settings: ['auth', 'baseUrl'],
      secretsSet: [],
      secretsCleared: ['token'],
    });
  });

  it('takes the token given again with the new host', async () => {
    const made = await create();
    const res = await update({
      id: made.id,
      expectedVersion: 1,
      settings: { baseUrl: `https://${MOVED}/v2`, auth: 'bearer' },
      secrets: { token: 'tok-for-moved-host' },
    });
    expect(res.status).toBe(200);
    expect(await authSeen(made.id)).toBe('Bearer tok-for-moved-host');
    expect(server.requests[0]?.headers.host).toBe(MOVED);
  });

  it('disables a connection: its test call is refused before any request', async () => {
    const made = await create();
    expect((await update({ id: made.id, expectedVersion: 1, status: 'disabled' })).status).toBe(
      200,
    );
    const res = await call('connections.test', { id: made.id });
    expect(res.data).toMatchObject({ ok: false, code: 'connection_disabled' });
    expect(server.requests).toHaveLength(0);
    expect((await listed(made.id))?.lastTest).toMatchObject({
      ok: false,
      code: 'connection_disabled',
    });
  });
});

describe('connections.test', () => {
  it('counts any status below 500 as success for http and records the result', async () => {
    const ok = await create({}, API, '/s404');
    const res = await call('connections.test', { id: ok.id });
    expect(res).toMatchObject({ status: 200, data: { ok: true, status: 404 } });
    expect((await listed(ok.id))?.lastTest).toMatchObject({ ok: true, code: null });

    const down = await create({}, API, '/s503');
    const failed = await call('connections.test', { id: down.id });
    expect(failed.data).toMatchObject({ ok: false, status: 503, code: 'http_503' });
    expect((await listed(down.id))?.lastTest).toMatchObject({ ok: false, code: 'http_503' });
    const trail = await trailOf(down.id);
    expect(trail.audit.map((r) => r.action)).toContain('connection.test');
    expect(trail.audit.find((r) => r.action === 'connection.test')?.detail).toEqual({
      ok: false,
      status: 503,
      code: 'http_503',
    });
    expect(trail.outbox.map((r) => r.topic)).toContain('connection.test');
  });

  // GraphQL and chat vendors refuse a token inside an answer of status 200. The operation reads that
  // and throws; `callConnector` then names no status, so a connector's `ok` is never asked.
  it.each([
    ['its own range', (status: number) => status >= 200 && status < 300],
    ['any status below 500', (status: number) => status < 500],
    ['no rule', undefined],
  ])('is not ok for a refusal inside a 200, with %s of good statuses', async (_name, ok) => {
    const key = `conntest_inside_${tag()}`;
    defineConnector({
      key,
      feature: 'connectors.http',
      nameKey: 'connectors:conntest.name',
      hosts: { fixed: [API] },
      settings: [],
      secrets: [{ name: 'token', labelKey: 'connectors:conntest.token' }],
      operations: [
        {
          key: 'me',
          labelKey: 'connectors:conntest.me',
          input: [],
          output: [],
          build: () => ({ method: 'GET', url: `https://${API}/me` }),
          read: () => {
            throw new ConnectorInputError('invalid_answer', 'body');
          },
        },
      ],
      test: { operation: 'me', input: {}, ...(ok === undefined ? {} : { ok }) },
    });
    const made = await create({ connector: key, settings: {} });
    server.requests.length = 0;
    const res = await call('connections.test', { id: made.id });
    expect(res).toMatchObject({ status: 200, data: { ok: false, code: 'invalid_answer' } });
    expect(server.requests).toHaveLength(1);
    expect((await listed(made.id))?.lastTest).toMatchObject({ ok: false, code: 'invalid_answer' });
  });

  it('refuses the 11th test of a connection in an hour with rate_limited', async () => {
    const made = await create();
    for (let i = 0; i < 10; i += 1) {
      const res = await call('connections.test', { id: made.id });
      expect(res.status, `test ${i + 1}`).toBe(200);
    }
    const eleventh = await call('connections.test', { id: made.id });
    expect(eleventh.status).toBe(422);
    expect(issuesOf(eleventh.data)).toEqual([{ path: 'id', code: 'rate_limited' }]);
    expect(server.requests).toHaveLength(10);
  });

  it('refuses a custom domain of a workspace with self_host, at create and at call (T08AS13)', async () => {
    const custom = `custom-${tag()}.example.com`;
    const target = { address: '127.0.0.1', port: server.port };
    setEgressForTests(
      createTestEgress({
        resolve: { [API]: ['127.0.0.1'], [MOVED]: ['127.0.0.1'], [custom]: ['127.0.0.1'] },
        allowAddresses: ['127.0.0.1'],
        connect: { [API]: target, [MOVED]: target, [custom]: target },
      }),
    );
    try {
      // Before the domain belongs to a workspace: an ordinary host, and the call reaches it.
      const made = await create({}, custom, '/v1');
      const before = await call('connections.test', { id: made.id });
      expect(before.data).toMatchObject({ ok: true, status: 200 });
      expect(server.requests).toHaveLength(1);
      server.requests.length = 0;

      // Another workspace verifies it as its custom domain.
      await withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
           values ($1, $2::uuid, 'custom', 'active', now())`,
          [custom, plain.tenantId],
        ),
      );
      const refused = await call('connections.create', httpInput({}, custom.toUpperCase(), '/v1'));
      expect(refused.status).toBe(422);
      expect(issuesOf(refused.data)).toEqual([
        { path: 'settings.baseUrl', code: 'host', message: 'self_host' },
      ]);
      const after = await call('connections.test', { id: made.id });
      expect(after.data).toMatchObject({ ok: false, code: 'self_host' });
      expect(server.requests).toHaveLength(0);
    } finally {
      await withConn('migrator', 'platform', (c) =>
        c.query('delete from platform.tenant_domains where hostname = $1', [custom]),
      );
      setEgressForTests(
        createTestEgress({
          resolve: { [API]: ['127.0.0.1'], [MOVED]: ['127.0.0.1'] },
          allowAddresses: ['127.0.0.1'],
          connect: { [API]: target, [MOVED]: target },
        }),
      );
    }
  });

  it('tests of one connection sent at the same moment pass the hourly limit no more than 10 times (T08AS13)', async () => {
    const made = await create();
    const answers = await Promise.all(
      Array.from({ length: 15 }, () => call('connections.test', { id: made.id })),
    );
    const passed = answers.filter((a) => a.status === 200);
    const limited = answers.filter((a) => a.status === 422);
    expect(passed).toHaveLength(10);
    expect(limited).toHaveLength(5);
    for (const a of limited)
      expect(issuesOf(a.data)).toEqual([{ path: 'id', code: 'rate_limited' }]);
    expect(server.requests).toHaveLength(10);
    const calls = await call<{ items: CallItem[] }>('connections.calls', {
      id: made.id,
      limit: 50,
    });
    expect(calls.data.items).toHaveLength(10);
  });
});

describe('connections.calls and connections.remove', () => {
  it('pages the calls newest first over (at, id), 20 by default', async () => {
    const made = await create();
    for (let i = 0; i < 7; i += 1) await call('connections.test', { id: made.id });
    const all = await call<{ items: CallItem[]; nextCursor: string | null }>('connections.calls', {
      id: made.id,
    });
    expect(all.data.items).toHaveLength(7);
    expect(all.data.nextCursor).toBeNull();
    const sorted = [...all.data.items].sort((a, b) =>
      a.at === b.at ? b.id.localeCompare(a.id) : b.at.localeCompare(a.at),
    );
    expect(all.data.items.map((c) => c.id)).toEqual(sorted.map((c) => c.id));
    expect(all.data.items[0]).toMatchObject({
      source: 'test',
      method: 'GET',
      path: '/v1',
      status: 200,
      code: null,
    });

    const seen: string[] = [];
    let cursor: string | undefined;
    const sizes: number[] = [];
    do {
      const page = await call<{ items: CallItem[]; nextCursor: string | null }>(
        'connections.calls',
        { id: made.id, limit: 3, ...(cursor ? { cursor } : {}) },
      );
      expect(page.status).toBe(200);
      sizes.push(page.data.items.length);
      seen.push(...page.data.items.map((c) => c.id));
      cursor = page.data.nextCursor ?? undefined;
    } while (cursor);
    expect(sizes).toEqual([3, 3, 1]);
    expect(seen).toEqual(all.data.items.map((c) => c.id));

    const bad = await call('connections.calls', { id: made.id, cursor: 'nonsense' });
    expect(issuesOf(bad.data)).toEqual([{ path: 'cursor', code: 'invalid_cursor' }]);
    // A cursor is text of the client: a time in the right form that is no moment is refused as
    // a cursor, never handed to the database (which fails on it).
    const last = all.data.items[all.data.items.length - 1]?.id ?? '';
    for (const at of [
      '2026-13-01T00:00:00.000000Z',
      '2026-02-30T00:00:00.000000Z',
      '2026-01-01T25:00:00.000000Z',
      '0000-01-01T00:00:00.000000Z',
    ]) {
      const cursor = Buffer.from(`${at}|${last}`, 'utf8').toString('base64url');
      const res = await call('connections.calls', { id: made.id, cursor });
      expect(res.status, at).toBe(422);
      expect(issuesOf(res.data), at).toEqual([{ path: 'cursor', code: 'invalid_cursor' }]);
    }
    // The same form with a real moment is a cursor: everything is older than the year 9999.
    const far = Buffer.from(`9999-12-31T23:59:59.999999Z|${last}`, 'utf8').toString('base64url');
    const older = await call<{ items: CallItem[] }>('connections.calls', {
      id: made.id,
      cursor: far,
    });
    expect(older.data.items.map((c) => c.id)).toEqual(all.data.items.map((c) => c.id));
    expect((await call('connections.calls', { id: made.id, limit: 51 })).status).toBe(400);
  });

  it('removes a connection, keeps its call records and answers NOT_FOUND afterwards', async () => {
    const made = await create();
    await call('connections.test', { id: made.id });
    const res = await call('connections.remove', { id: made.id });
    expect(res).toMatchObject({ status: 200, data: { ok: true } });
    expect(await listed(made.id)).toBeUndefined();
    expect((await rowsOf(made.id)).calls).toBe(1);
    for (const [path, input] of everyProcedure(made.id).slice(3)) {
      expect((await call(path, input)).status, path).toBe(404);
    }
    const trail = await trailOf(made.id);
    expect(trail.audit.map((r) => r.action)).toContain('connection.remove');
    expect(trail.outbox.map((r) => r.topic)).toContain('connection.remove');
  });

  it('names a removed connection by its stored id in the audit row and the event, however the id was written', async () => {
    const made = await create();
    const upper = made.id.toUpperCase();
    expect(upper).not.toBe(made.id);
    const res = await call('connections.remove', { id: upper });
    expect(res).toMatchObject({ status: 200, data: { ok: true } });
    expect(await listed(made.id)).toBeUndefined();
    // The trail of the connection, read by the id every other row has, holds the removal.
    const trail = await trailOf(made.id);
    expect(trail.audit.map((r) => r.action)).toEqual(['connection.create', 'connection.remove']);
    expect(trail.outbox).toEqual([
      { topic: 'connection.create', payload: { connectionId: made.id } },
      { topic: 'connection.remove', payload: { connectionId: made.id } },
    ]);
    expect((await trailOf(upper)).audit).toEqual([]);
  });
});

describe('one connection id in two workspaces', () => {
  it('gives each workspace its own connection: the id is made by the client and says nothing of another tenant', async () => {
    const other = await crmWorkspace();
    await grant(other.tenantId, { 'connectors.core': true, 'connectors.http': true });
    const theirs = <T = unknown>(procedure: string, input?: unknown) =>
      call<T>(procedure, input, other);
    const OTHER_TOKEN = 'tok-of-the-other-workspace-4c1d';
    const mine = await create();

    // No CONFLICT: a create with an id another tenant uses does not say that the id exists.
    const made = await theirs<{ id: string; version: number }>(
      'connections.create',
      httpInput({ id: mine.id, name: 'Theirs', secrets: { token: OTHER_TOKEN } }, MOVED, '/v2'),
    );
    expect(made).toMatchObject({ status: 200, data: { id: mine.id, version: 1 } });
    const renamed = await theirs('connections.update', {
      id: mine.id,
      expectedVersion: 1,
      name: 'Theirs, renamed',
    });
    expect(renamed).toMatchObject({ status: 200, data: { version: 2 } });
    expect(await listed(mine.id)).toMatchObject({ name: 'Orders API', host: API, version: 1 });

    // Each test call goes to its own host with its own secret, and each sees its own call record.
    server.requests.length = 0;
    expect((await call('connections.test', { id: mine.id })).data).toMatchObject({ ok: true });
    expect((await theirs('connections.test', { id: mine.id })).data).toMatchObject({ ok: true });
    expect(server.requests.map((r) => [r.headers.host, r.headers.authorization])).toEqual([
      [API, `Bearer ${TOKEN}`],
      [MOVED, `Bearer ${OTHER_TOKEN}`],
    ]);
    const myCalls = await call<{ items: CallItem[] }>('connections.calls', { id: mine.id });
    const theirCalls = await theirs<{ items: CallItem[] }>('connections.calls', { id: mine.id });
    expect(myCalls.data.items.map((c) => c.path)).toEqual(['/v1']);
    expect(theirCalls.data.items.map((c) => c.path)).toEqual(['/v2']);
    expect(theirCalls.data.items[0]?.id).not.toBe(myCalls.data.items[0]?.id);

    // Removing theirs leaves this workspace's connection, its secret and its trail as they were.
    expect((await theirs('connections.remove', { id: mine.id })).status).toBe(200);
    expect((await theirs('connections.test', { id: mine.id })).status).toBe(404);
    expect(await listed(mine.id)).toMatchObject({ name: 'Orders API', version: 1 });
    expect(setNames(await listed(mine.id))).toEqual(['token']);
    const trail = await trailOf(mine.id);
    expect(trail.audit.map((r) => r.action)).toEqual([
      'connection.create',
      'connector.call',
      'connection.test',
    ]);
    expect(JSON.stringify(trail)).not.toContain(OTHER_TOKEN);
  });
});

describe('OAuth tokens on a connection (TOAUS03)', () => {
  // A connector of this test only: OAuth on the fixed host API, a secret of the administrator's
  // and the settings `auth` and `authHeader`, whose change moves the connection.
  const oauthDef: ConnectorDef =
    getConnector('conntest_oauth') ??
    defineConnector({
      key: 'conntest_oauth',
      feature: 'connectors.http',
      nameKey: 'connectors:conntest.name',
      hosts: { fixed: [API] },
      settings: [
        {
          name: 'auth',
          type: 'choice',
          options: ['bearer', 'header'],
          labelKey: 'connectors:conntest.auth',
        },
        { name: 'authHeader', type: 'text', labelKey: 'connectors:conntest.authHeader' },
      ],
      secrets: [{ name: 'token', labelKey: 'connectors:conntest.token' }],
      operations: [
        {
          key: 'me',
          labelKey: 'connectors:conntest.me',
          input: [],
          output: [],
          build: () => ({ method: 'GET', url: `https://${API}/me` }),
          read: () => ({}),
        },
      ],
      oauth: {
        flow: 'code',
        authorizeUrl: `https://${API}/authorize`,
        tokenUrl: `https://${API}/token`,
        scopes: ['me.read'],
        clientIdEnv: 'OAUTH_CONNTEST_CLIENT_ID',
        clientSecretEnv: 'OAUTH_CONNTEST_CLIENT_SECRET',
      },
    });
  const ACCESS = 'oauth-access-planted-0c9e1f';
  const REFRESH = 'oauth-refresh-planted-7a2d44';
  const RESERVED = [
    'oauthAccessToken',
    'oauthRefreshToken',
    'oauthClientBasic',
    'oauthClientSecret',
  ];

  /** An OAuth connection made through `connections.create`, signed in by the token store. */
  async function signedIn(secrets: Record<string, string> = {}) {
    const input = {
      id: newId(),
      key: `o_${tag()}`,
      name: 'OAuth vendor',
      connector: oauthDef.key,
      settings: { auth: 'bearer' },
      secrets,
    };
    const res = await call<{ id: string; version: number }>('connections.create', input);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    await storeTokens(
      ws.db,
      { userId: ws.members.admin.userId, staffId: null, requestId: `req-${tag()}` },
      {
        connectionId: input.id,
        flow: 'code',
        tokens: {
          accessToken: ACCESS,
          refreshToken: REFRESH,
          expiresAt: new Date(Date.now() + 3_600_000),
          scopes: ['me.read'],
        },
        kind: 'connect',
      },
    );
    return input.id;
  }

  /** The OAuth rows of a connection as the migrator sees them. */
  async function oauthRowsOf(id: string) {
    return withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      const rows = await c.query(
        'select connection_id from tenant.integration_oauth where connection_id = $1::uuid',
        [id],
      );
      await c.query('commit');
      return rows;
    });
  }

  const tokensOf = async (id: string) => {
    const row = await readConnection(ws.db, id);
    if (row === null) throw new Error('no such connection');
    return { names: row.secretNames, tokens: openTokens(row, oauthDef) };
  };

  it('removes the OAuth row with the connection', async () => {
    const id = await signedIn();
    expect(await oauthRowsOf(id)).toHaveLength(1);
    expect((await call('connections.remove', { id })).status).toBe(200);
    expect(await oauthRowsOf(id)).toEqual([]);
    expect((await rowsOf(id)).conn).toBeUndefined();
  });

  it('keeps the tokens across an update that does not move the connection', async () => {
    const id = await signedIn({ token: TOKEN });
    // The token write left the version alone: the administrator's version 1 is still right.
    const res = await call<{ version: number }>('connections.update', {
      id,
      expectedVersion: 1,
      name: 'Renamed',
      secrets: { token: 'tok-planted-replaced-31' },
    });
    expect(res).toMatchObject({ status: 200, data: { version: 2 } });
    expect(await tokensOf(id)).toEqual({
      names: ['oauthAccessToken', 'oauthRefreshToken', 'token'],
      tokens: { accessToken: ACCESS, refreshToken: REFRESH },
    });
    expect(await oauthRowsOf(id)).toHaveLength(1);
    const detail = (await trailOf(id)).audit.filter((r) => r.action === 'connection.update');
    expect(detail.map((r) => r.detail)).toEqual([
      { changed: ['name'], settings: [], secretsSet: ['token'], secretsCleared: [] },
    ]);
  });

  it('drops the tokens and the OAuth row on an update that moves the connection', async () => {
    const id = await signedIn({ token: TOKEN });
    const header = { auth: 'header', authHeader: 'x-api-key' };
    // The administrator's own secret must still be given again; the tokens are not asked for.
    const kept = await call('connections.update', { id, expectedVersion: 1, settings: header });
    expect(kept.status).toBe(422);
    expect(issuesOf(kept.data)).toEqual([{ path: 'secrets.token', code: 'secrets_required' }]);
    const res = await call<{ version: number }>('connections.update', {
      id,
      expectedVersion: 1,
      settings: header,
      secrets: { token: null },
    });
    expect(res).toMatchObject({ status: 200, data: { version: 2 } });
    expect((await rowsOf(id)).conn).toMatchObject({ secret_box: null, secret_names: [] });
    expect(await oauthRowsOf(id)).toEqual([]);
    const detail = (await trailOf(id)).audit.filter((r) => r.action === 'connection.update');
    expect(detail.map((r) => r.detail)).toEqual([
      {
        changed: [],
        settings: ['auth', 'authHeader'],
        secretsSet: [],
        secretsCleared: ['token'],
        oauthCleared: true,
      },
    ]);
    // A connection with only tokens moves with no secret given at all.
    const only = await signedIn();
    const moved = await call('connections.update', {
      id: only,
      expectedVersion: 1,
      settings: header,
    });
    expect(moved).toMatchObject({ status: 200, data: { version: 2 } });
    expect(await tokensOf(only)).toEqual({ names: [], tokens: {} });
    expect(await oauthRowsOf(only)).toEqual([]);
  });

  it('answers unknown_secret to a reserved name in create and update', async () => {
    const id = await signedIn();
    for (const name of RESERVED) {
      const created = await call('connections.create', {
        ...httpInput(),
        secrets: { token: TOKEN, [name]: 'tok-planted-reserved-9e' },
      });
      expect(created.status, name).toBe(422);
      expect(issuesOf(created.data), name).toEqual([
        { path: `secrets.${name}`, code: 'unknown_secret' },
      ]);
      for (const value of ['tok-planted-reserved-9e', null]) {
        const updated = await call('connections.update', {
          id,
          expectedVersion: 1,
          secrets: { [name]: value },
        });
        expect(issuesOf(updated.data), name).toEqual([
          { path: `secrets.${name}`, code: 'unknown_secret' },
        ]);
      }
    }
    expect((await tokensOf(id)).tokens).toEqual({ accessToken: ACCESS, refreshToken: REFRESH });
  });

  it('lists no reserved name, also for a connection of an unknown connector', async () => {
    const id = await signedIn({ token: TOKEN });
    expect((await listed(id))?.secrets).toEqual([{ name: 'token', set: true }]);
    // A row of a connector this build does not know, written by the migrator.
    const unknown = newId();
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      await c.query(
        `insert into tenant.integration_connections
           (tenant_id, id, key, name, connector, host, settings, secret_names)
         values ($1::uuid, $2::uuid, $3, 'Gone', 'conntest_gone', $4, '{}'::jsonb, $5::text[])`,
        [ws.tenantId, unknown, `g_${tag()}`, API, ['token', ...RESERVED]],
      );
      await c.query('commit');
    });
    expect((await listed(unknown))?.secrets).toEqual([{ name: 'token', set: true }]);
    const list = await call('connections.list');
    for (const value of [ACCESS, REFRESH, 'oauthAccessToken', 'oauthRefreshToken']) {
      expect(JSON.stringify(list.data)).not.toContain(value);
    }
  });
});
