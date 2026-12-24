// callConnector (docs/design/part-08.md 2.17 and 4.2) against a seeded tenant, the real gate
// (`createTestEgress`) and a local HTTPS server: the refusals before any call, the secret
// injected only by the gate, the transient failures, the one call record with no body, query
// or secret, the idempotency key, the platform's own hosts, and no transaction open while the
// gate runs. Since TINB2S03: the detail an operation reads of an error answer (`readError`) and
// the bytes of a `raw` operation, both cleaned and neither in the call record.
import { isDeepStrictEqual } from 'node:util';
import type { Json, JsonObject } from '@erp/config';
import { type Actor, commitChange, getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import {
  createTestEgress,
  type RecordedRequest,
  startTestServer,
  type TestReply,
  type TestServer,
} from '@erp/egress/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { egress, setEgressForTests } from '../../src/adapters/egress.ts';
import {
  boxOwner,
  type ConnectorCallInput,
  ConnectorInputError,
  callConnector,
  defineConnector,
  getConnector,
  hostOf,
  readConnection,
  sealSecrets,
} from '../../src/connectors/index.ts';
import { type SeededTenant, seedTenant } from '../../src/testing.ts';

/**
 * What the tests of `a cut mark` watch and turn off: the numbers `callConnector` draws, the texts it
 * searches, and its writes (thousands of calls there would fill the tables other test files read).
 */
const watched = vi.hoisted(() => ({
  /** Numbers to hand out instead of random ones, first to last. */
  planned: [] as number[],
  drawn: 0,
  /** The texts searched, kept while it is a list. */
  searched: null as string[] | null,
  writes: true,
}));

vi.mock('node:crypto', async (original) => {
  const actual = await original<typeof import('node:crypto')>();
  const randomInt = (min: number, max: number): number => {
    watched.drawn++;
    return watched.planned.shift() ?? actual.randomInt(min, max);
  };
  return { ...actual, randomInt };
});

vi.mock('@erp/egress', async (original) => {
  const actual = await original<typeof import('@erp/egress')>();
  const redactSecrets: typeof actual.redactSecrets = (text, secrets) => {
    watched.searched?.push(text);
    return actual.redactSecrets(text, secrets);
  };
  return { ...actual, redactSecrets };
});

vi.mock('@erp/db', async (original) => {
  const actual = await original<typeof import('@erp/db')>();
  const commitChange = (...args: Parameters<typeof actual.commitChange>) =>
    watched.writes ? actual.commitChange(...args) : Promise.resolve('');
  return { ...actual, commitChange };
});

const API = 'api.example.com';
const SLACK = 'hooks.slack.com';
const SLOW = 'slow.example.com';
const DOWN = 'down.example.com';
const PRIVATE = 'private.example.com';
const NOWHERE = 'nowhere.example.com';

const TOKEN = 'tok-planted-4b7e91c2';
const WEBHOOK = '/services/T0PLANT/B0PLANT/hook5ecretplanted';
const QUERY_VALUE = 'query-planted-77ab';
const BODY_VALUE = 'body-planted-3c3c';
const FEATURES = ['connectors.http', 'connectors.slack'];
/** A basic credential whose password holds characters JSON, URLs and Latin-1 write otherwise. */
const BASIC_USER = 'basic-user-planted-5d1e';
const BASIC_PASSWORD = 'pw"Q/7\\é-planted-91f0';
const BASIC_VALUE = Buffer.from(`${BASIC_USER}:${BASIC_PASSWORD}`, 'utf8').toString('base64');

// A connector of this test only: its operation asks the gate for a short timeout.
defineConnector({
  key: 'calltest_slow',
  feature: 'connectors.http',
  nameKey: 'connectors:calltest.name',
  hosts: { fixed: [SLOW] },
  settings: [],
  secrets: [],
  operations: [
    {
      key: 'wait',
      labelKey: 'connectors:calltest.wait',
      input: [],
      output: [],
      build: () => ({ method: 'GET', url: `https://${SLOW}/hang`, policy: { timeoutMs: 300 } }),
      read: () => ({}),
    },
  ],
});

// A connector of this test only: its operation refuses the answer it gets.
defineConnector({
  key: 'calltest_unread',
  feature: 'connectors.http',
  nameKey: 'connectors:calltest.name',
  hosts: { fixed: [API] },
  settings: [],
  secrets: [],
  operations: [
    {
      key: 'get',
      labelKey: 'connectors:calltest.get',
      input: [],
      output: [],
      build: () => ({ method: 'GET', url: `https://${API}/v1/ping` }),
      read: () => {
        throw new ConnectorInputError('invalid_answer', 'body');
      },
    },
  ],
});

/** What the operation of `calltest_output` reads, set by each test. */
let outputRead: Json = {};

// A connector of this test only: its operation reads what the test says.
defineConnector({
  key: 'calltest_output',
  feature: 'connectors.http',
  nameKey: 'connectors:calltest.name',
  hosts: { fixed: [API] },
  settings: [],
  secrets: [{ name: 'token', labelKey: 'connectors:calltest.token' }],
  operations: [
    {
      key: 'get',
      labelKey: 'connectors:calltest.get',
      input: [],
      output: [],
      build: () => ({ method: 'GET', url: `https://${API}/v1/ping` }),
      read: () => outputRead as Record<string, Json>,
    },
  ],
  cleanSecrets: (values) => (values.token ? [values.token] : []),
});

/** Every private-use character, U+E000 to U+F8FF: those the mark of `cleanData` is drawn from. */
const PRIVATE_USE = Array.from({ length: 0xf900 - 0xe000 }, (_, i) =>
  String.fromCharCode(0xe000 + i),
);

// A connector of this test only: it names every private-use character, so the mark is always cut.
defineConnector({
  key: 'calltest_cut',
  feature: 'connectors.http',
  nameKey: 'connectors:calltest.name',
  hosts: { fixed: [API] },
  settings: [],
  secrets: [{ name: 'token', labelKey: 'connectors:calltest.token' }],
  operations: [
    {
      key: 'get',
      labelKey: 'connectors:calltest.get',
      input: [],
      output: [],
      build: () => ({ method: 'GET', url: `https://${API}/v1/ping` }),
      read: () => outputRead as Record<string, Json>,
    },
    {
      key: 'fail',
      labelKey: 'connectors:calltest.fail',
      input: [],
      output: [],
      build: () => ({ method: 'GET', url: `https://${API}/v1/status/400` }),
      read: () => ({}),
      readError: () => outputRead as JsonObject,
    },
  ],
  cleanSecrets: (values) => [...PRIVATE_USE, ...(values.token ? [values.token] : [])],
});

// A connector of this test only: its path holds a secret placeholder and a query.
defineConnector({
  key: 'calltest_hook',
  feature: 'connectors.http',
  nameKey: 'connectors:calltest.name',
  hosts: { fromSetting: 'baseUrl' },
  settings: [{ name: 'baseUrl', type: 'url', labelKey: 'connectors:calltest.baseUrl' }],
  secrets: [{ name: 'tail', labelKey: 'connectors:calltest.tail' }],
  operations: [
    {
      key: 'post',
      labelKey: 'connectors:calltest.post',
      input: [],
      output: [],
      build: (conn) => ({
        method: 'POST',
        url: `https://${conn.host}/hook/{{secret:tail}}?q=${QUERY_VALUE}`,
        body: BODY_VALUE,
      }),
      read: () => ({}),
    },
  ],
});

/** The token as a server can give it back in another form: reversed (named by `cleanSecrets`). */
const reversed = (value: string) => [...value].reverse().join('');
/** Every byte value, so a byte answer is shown to come back unchanged. */
const BYTES = Buffer.from(Array.from({ length: 512 }, (_, i) => i % 256));

// A connector of this test only: an error detail and byte answers, on the API host.
defineConnector({
  key: 'calltest_bytes',
  feature: 'connectors.http',
  nameKey: 'connectors:calltest.name',
  hosts: { fixed: [API] },
  settings: [],
  secrets: [{ name: 'token', labelKey: 'connectors:calltest.token' }],
  operations: [
    {
      key: 'fail',
      labelKey: 'connectors:calltest.fail',
      input: [],
      output: [],
      build: (_conn, input) => ({
        method: 'GET',
        url: `https://${API}/v1/graph-error/${String(input.how ?? 'plain')}`,
        headers: { authorization: 'Bearer {{secret:token}}' },
      }),
      read: () => ({}),
      readError: (res): JsonObject | null => {
        const how = res.call.path.split('/').at(-1);
        if (how === 'throws') throw new Error('unreadable');
        if (how === 'null') return null;
        if (how === 'big') return { pad: 'x'.repeat(5_000) };
        if (how === 'digits') return { code: 190, id: 210503, list: [9921050399, 7] };
        const body = JSON.parse(Buffer.from(res.body).toString('utf8')) as {
          error: Record<string, unknown>;
        };
        return {
          code: body.error.code as number,
          type: body.error.type as string,
          auth: body.error.auth as string,
          turned: body.error.turned as string,
          [String(body.error.turned)]: 'key',
        };
      },
    },
    {
      key: 'bytes',
      labelKey: 'connectors:calltest.bytes',
      input: [],
      output: [],
      raw: true,
      build: (_conn, input) => ({
        method: 'GET',
        url: `https://${API}/v1/bytes/${String(input.size ?? 'small')}`,
        headers: { authorization: 'Bearer {{secret:token}}' },
        policy: { maxResponseBytes: Number(input.max ?? 25 * 1024 * 1024) },
      }),
      read: (res) => ({ size: res.body.byteLength }),
    },
  ],
  cleanSecrets: (values) => (values.token ? [reversed(values.token)] : []),
});

const tag = () => crypto.randomUUID().replaceAll('-', '').slice(0, 12);

let server: TestServer;
let closedPort: number;
let tenant: SeededTenant;
let db: TenantDb;
let actor: Actor;
/** What the server answers on paths that name no status. */
let probeLocks = false;
let lockResult: string | null = null;

/**
 * Takes an ACCESS EXCLUSIVE lock on the call and connection tables from another session. Any
 * open transaction that read a connection (or wrote a call) holds a lock that conflicts, so the
 * attempt then fails with lock_not_available (55P03) after `timeout`. The call table is locked
 * first, in the order `tenant_fn.purge_tenant` deletes (table names in order): a tenant purged
 * meanwhile by another test file (holding the call table, then asking for the connection table)
 * is waited for instead of making a deadlock (40P01).
 */
function lockProbe(timeout: string): Promise<string> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`set local lock_timeout = '${timeout}'`);
      await c.query(
        'lock table tenant.connector_calls, tenant.integration_connections in access exclusive mode',
      );
      return 'free';
    } catch (error) {
      return String((error as { code?: unknown }).code ?? 'error');
    } finally {
      await c.query('rollback');
    }
  });
}

/** The decoded basic credential, the password and the header itself, in the body and headers. */
function echoBasic(authorization: string): TestReply {
  const decoded = Buffer.from(authorization.replace(/^Basic /, ''), 'base64').toString('utf8');
  const password = decoded.slice(decoded.indexOf(':') + 1);
  return {
    status: 200,
    headers: {
      'content-type': 'application/json',
      'x-echo-decoded': Buffer.from(decoded, 'utf8').toString('latin1'),
      'x-echo-password': Buffer.from(password, 'utf8').toString('latin1'),
    },
    body: JSON.stringify({ decoded, password, header: authorization, note: `${decoded} ok` }),
  };
}

/** A Graph-like error that echoes the token as sent and reversed; `escaped`: in JSON escapes. */
function graphError(authorization: string, escaped = false): TestReply {
  const token = authorization.replace(/^Bearer /, '');
  const text = (value: string): string =>
    escaped
      ? `"${value.replace(/[\s\S]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)}"`
      : JSON.stringify(value);
  return {
    status: 400,
    headers: { 'content-type': 'application/json' },
    body: `{"error":{"code":190,"type":"OAuthException","message":${text(`bad token ${token}`)},"auth":${text(authorization)},"turned":${text(reversed(token))}}}`,
  };
}

/** Bytes with the token as sent and reversed inside them, or 3 MiB of zeros. */
function bytesReply(path: string, authorization: string): TestReply {
  if (path.endsWith('/large')) return { status: 200, body: new Uint8Array(3 * 1024 * 1024) };
  const token = authorization.replace(/^Bearer /, '');
  const body = Buffer.concat([
    BYTES,
    Buffer.from(` ${authorization} ${reversed(token)} `, 'latin1'),
    BYTES,
  ]);
  return { status: 200, headers: { 'content-type': 'image/png' }, body };
}

async function reply(path: string, req?: RecordedRequest): Promise<TestReply> {
  if (path === '/hang') return { hang: true };
  if (path.startsWith('/v1/graph-error/'))
    return graphError(req?.headers.authorization ?? '', path.endsWith('/escaped'));
  if (path.startsWith('/v1/bytes/')) return bytesReply(path, req?.headers.authorization ?? '');
  if (path === '/v1/echo-basic') return echoBasic(req?.headers.authorization ?? '');
  const status = /^\/v1\/status\/(\d{3})$/.exec(path)?.[1];
  if (status) return { status: Number(status), body: '{"error":"no"}' };
  if (probeLocks) lockResult = await lockProbe('3s');
  return {
    status: 200,
    headers: { 'content-type': 'application/json' },
    body: '{"id":"o-1"}',
  };
}

beforeAll(async () => {
  server = await startTestServer((req) => reply(req.path, req));
  const spare = await startTestServer(() => ({ status: 200 }));
  closedPort = spare.port;
  await spare.close();
  const target = { address: '127.0.0.1', port: server.port };
  setEgressForTests(
    createTestEgress({
      resolve: {
        [API]: ['127.0.0.1'],
        [SLACK]: ['127.0.0.1'],
        [SLOW]: ['127.0.0.1'],
        [DOWN]: ['127.0.0.1'],
        [PRIVATE]: ['10.0.0.5'],
      },
      allowAddresses: ['127.0.0.1'],
      connect: {
        [API]: target,
        [SLACK]: target,
        [SLOW]: target,
        [DOWN]: { address: '127.0.0.1', port: closedPort },
      },
    }),
  );
  const owner = `owner${tag()}@example.test`;
  tenant = await seedTenant({ subdomain: `call${tag()}`, plan: `plan${tag()}`, users: [owner] });
  db = getTenantDb(tenant.tenantId);
  actor = { userId: tenant.users[owner] ?? null, staffId: null, requestId: `req-${tag()}` };
}, 60_000);

afterAll(async () => {
  setEgressForTests(null);
  await server.close();
});

beforeEach(() => {
  server.requests.length = 0;
  probeLocks = false;
  lockResult = null;
});

interface NewConnection {
  connector: string;
  host: string;
  settings?: Record<string, string>;
  secrets?: Record<string, string>;
  status?: 'active' | 'disabled';
  /** Seal the box for another owner row, so it does not open here. */
  foreignBox?: boolean;
}

/**
 * Inserts a connection through commitChange with a box made by sealSecrets, for the owner the
 * store seals for: the row and the host its calls go to (`boxOwner`).
 */
function addConnection(input: NewConnection): Promise<string> {
  const id = newId();
  const secrets = input.secrets ?? {};
  const names = Object.keys(secrets);
  const settings = input.settings ?? {};
  const def = getConnector(input.connector);
  const owner = boxOwner({
    id: input.foreignBox ? newId() : id,
    connector: input.connector,
    host: def ? hostOf(def, settings) : input.host,
    settings,
  });
  const box = names.length === 0 ? null : sealSecrets(tenant.tenantId, owner, secrets);
  return commitChange(db, {
    actor,
    action: 'connection.create',
    object: { kind: 'connection', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await tx.query(
        `insert into tenant.integration_connections
           (tenant_id, id, key, name, connector, host, settings, secret_box, secret_names, status)
         values ($1::uuid, $2::uuid, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9::text[], $10)`,
        [
          tx.tenantId,
          id,
          `c_${tag()}`,
          'Test connection',
          input.connector,
          input.host,
          JSON.stringify(input.settings ?? {}),
          box === null ? null : JSON.stringify(box),
          names,
          input.status ?? 'active',
        ],
      );
      return id;
    },
    audit: () => ({}),
    events: () => [{ topic: 'connection.create', payload: { connectionId: id } }],
  });
}

const httpConnection = (host: string, extra: Partial<NewConnection> = {}) =>
  addConnection({
    connector: 'http',
    host,
    settings: { baseUrl: `https://${host}/v1`, auth: 'bearer' },
    secrets: { token: TOKEN },
    ...extra,
  });

const call = (connectionId: string, extra: Partial<ConnectorCallInput> = {}) =>
  callConnector(db, actor, {
    connectionId,
    operation: 'request',
    input: { method: 'GET', path: '/ping' },
    source: 'test',
    features: FEATURES,
    ...extra,
  });

type CallRow = Record<string, unknown>;

async function callRows(connectionId: string): Promise<CallRow[]> {
  return db.read((tx) =>
    tx.query(
      `select id::text, connection_id::text, source, run_id::text, step_run_id::text, method,
         host, path, status, error_code, duration_ms, request_bytes, response_bytes
       from tenant.connector_calls where connection_id = $1::uuid order by at`,
      [connectionId],
    ),
  );
}

/** The audit and outbox rows of the calls of a connection, read as erp_admin in the tenant. */
async function trailOf(connectionId: string): Promise<{ audit: CallRow[]; outbox: CallRow[] }> {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
    const audit = await c.query(
      `select action, object_kind, object_id, detail from tenant.audit_log
       where object_id = $1 and action = 'connector.call'`,
      [connectionId],
    );
    const outbox = await c.query(
      `select topic, payload from tenant.outbox
       where topic = 'connector.called' and payload->>'connectionId' = $1`,
      [connectionId],
    );
    await c.query('commit');
    return { audit, outbox };
  });
}

function expectNoPlanted(value: unknown): void {
  const text = JSON.stringify(value);
  for (const planted of [TOKEN, WEBHOOK, WEBHOOK.slice('/services/'.length), QUERY_VALUE]) {
    expect(text).not.toContain(planted);
  }
  expect(text).not.toContain(BODY_VALUE);
  expect(text).not.toContain('?');
}

describe('readConnection', () => {
  it('reads one row in camelCase with the box sealed, and null for a missing id', async () => {
    const id = await httpConnection(API);
    const row = await readConnection(db, id);
    expect(row).toMatchObject({
      tenantId: tenant.tenantId,
      id,
      connector: 'http',
      host: API,
      settings: { baseUrl: `https://${API}/v1`, auth: 'bearer' },
      secretNames: ['token'],
      status: 'active',
      version: 1,
      lastTestAt: null,
    });
    expect(row?.secretBox).toMatchObject({ v: 1 });
    expect(JSON.stringify(row)).not.toContain(TOKEN);
    expect(row?.createdAt).toBeInstanceOf(Date);
    expect(await readConnection(db, newId())).toBeNull();
    expect(await readConnection(db, 'not-an-id')).toBeNull();
  });
});

describe('callConnector: refusals before any call', () => {
  it('refuses a missing connection without a call or a record', async () => {
    const id = newId();
    const res = await call(id);
    expect(res).toMatchObject({ ok: false, code: 'connection_missing', transient: false });
    expect(server.requests).toHaveLength(0);
    expect(await callRows(id)).toHaveLength(0);
  });

  it('refuses a disabled connection', async () => {
    const id = await httpConnection(API, { status: 'disabled' });
    const res = await call(id);
    expect(res).toMatchObject({ ok: false, code: 'connection_disabled', transient: false });
    expect(server.requests).toHaveLength(0);
    expect(await callRows(id)).toHaveLength(0);
  });

  it('refuses a connector whose feature key is off, or an unknown connector', async () => {
    const id = await httpConnection(API);
    const res = await call(id, { features: ['connectors.slack'] });
    expect(res).toMatchObject({ ok: false, code: 'connector_off', transient: false });
    const unknown = await addConnection({ connector: 'gone', host: API });
    expect(await call(unknown)).toMatchObject({ ok: false, code: 'connector_off' });
    expect(server.requests).toHaveLength(0);
    expect(await callRows(id)).toHaveLength(0);
    expect(await callRows(unknown)).toHaveLength(0);
  });

  it('refuses an unknown operation and an input the connector refuses', async () => {
    const id = await httpConnection(API);
    expect(await call(id, { operation: 'nope' })).toMatchObject({
      ok: false,
      code: 'invalid_input',
      transient: false,
    });
    expect(await call(id, { input: { method: 'TRACE', path: '/x' } })).toMatchObject({
      ok: false,
      code: 'invalid_input',
      transient: false,
    });
    expect(server.requests).toHaveLength(0);
    expect(await callRows(id)).toHaveLength(0);
  });

  it('refuses a box that does not open with secrets_unavailable', async () => {
    const id = await httpConnection(API, { foreignBox: true });
    expect(await call(id)).toMatchObject({
      ok: false,
      code: 'secrets_unavailable',
      transient: false,
    });
    expect(server.requests).toHaveLength(0);
  });
});

describe('callConnector: calls through the gate', () => {
  it('reaches the server with the secret injected and writes one record', async () => {
    const id = await httpConnection(API);
    const runId = newId();
    const stepRunId = newId();
    const res = await call(id, {
      input: {
        method: 'POST',
        path: '/orders',
        query: { q: QUERY_VALUE },
        body: { note: BODY_VALUE },
      },
      declared: [{ name: 'id', pointer: '/id', type: 'text' }],
      source: 'workflow',
      runId,
      stepRunId,
    });
    expect(res).toMatchObject({ ok: true, status: 200, output: { id: 'o-1' } });
    expect(server.requests).toHaveLength(1);
    const got = server.requests[0];
    expect(got?.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(got?.path).toBe('/v1/orders');
    expect(got?.query).toEqual({ q: QUERY_VALUE });
    expect(JSON.parse(got?.body ?? '')).toEqual({ note: BODY_VALUE });

    const rows = await callRows(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      connection_id: id,
      source: 'workflow',
      run_id: runId,
      step_run_id: stepRunId,
      method: 'POST',
      host: API,
      path: '/v1/orders',
      status: 200,
      error_code: null,
      request_bytes: Buffer.byteLength(JSON.stringify({ note: BODY_VALUE })),
      response_bytes: Buffer.byteLength('{"id":"o-1"}'),
    });
    expect(rows[0]?.duration_ms).toEqual(expect.any(Number));
    expectNoPlanted(rows);
  });

  it('keeps the path with its placeholders and no secret in the record (slack)', async () => {
    const id = await addConnection({
      connector: 'slack',
      host: SLACK,
      secrets: { webhookPath: WEBHOOK },
    });
    const res = await call(id, { operation: 'post_message', input: { text: 'Hello' } });
    expect(res).toMatchObject({ ok: true, status: 200 });
    expect(server.requests[0]?.path).toBe(WEBHOOK);
    const rows = await callRows(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      method: 'POST',
      host: SLACK,
      path: '/services/{{secret:webhookTail}}',
      status: 200,
    });
    expectNoPlanted(rows);
  });

  it('marks 429 and 503 transient and 404 not, with their codes and records', async () => {
    const id = await httpConnection(API);
    for (const [status, transient] of [
      [429, true],
      [503, true],
      [404, false],
    ] as const) {
      const res = await call(id, { input: { method: 'GET', path: `/status/${status}` } });
      expect(res).toMatchObject({ ok: false, code: `http_${status}`, status, transient });
    }
    const rows = await callRows(id);
    expect(rows.map((r) => [r.status, r.error_code, r.path])).toEqual([
      [429, 'http_429', '/v1/status/429'],
      [503, 'http_503', '/v1/status/503'],
      [404, 'http_404', '/v1/status/404'],
    ]);
  });

  it('marks a timeout transient (the operation policy is merged)', async () => {
    const id = await addConnection({ connector: 'calltest_slow', host: SLOW });
    const res = await call(id, { operation: 'wait', input: {} });
    expect(res).toMatchObject({ ok: false, code: 'timeout', transient: true });
    expect(res.ms).toBeLessThan(5_000);
    const rows = await callRows(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ method: 'GET', host: SLOW, path: '/hang', status: null });
    expect(rows[0]?.error_code).toBe('timeout');
  });

  it('marks a connect failure and a DNS failure transient, with their records', async () => {
    const down = await httpConnection(DOWN);
    expect(await call(down)).toMatchObject({
      ok: false,
      code: 'connect_failed',
      transient: true,
    });
    const nowhere = await httpConnection(NOWHERE);
    expect(await call(nowhere)).toMatchObject({ ok: false, code: 'dns_failed', transient: true });
    expect(await callRows(down)).toMatchObject([
      { host: DOWN, path: '/v1/ping', status: null, error_code: 'connect_failed' },
    ]);
    expect(await callRows(nowhere)).toMatchObject([
      { host: NOWHERE, path: '/v1/ping', status: null, error_code: 'dns_failed' },
    ]);
  });

  it('writes the record of a call the gate refused (private address) with its code', async () => {
    const id = await httpConnection(PRIVATE);
    const res = await call(id, {
      input: { method: 'GET', path: '/ping', query: { q: QUERY_VALUE } },
    });
    expect(res).toMatchObject({ ok: false, code: 'address_not_public', transient: false });
    expect(server.requests).toHaveLength(0);
    const rows = await callRows(id);
    expect(rows).toMatchObject([
      {
        method: 'GET',
        host: PRIVATE,
        path: '/v1/ping',
        status: null,
        error_code: 'address_not_public',
        request_bytes: 0,
        response_bytes: 0,
      },
    ]);
    expectNoPlanted(rows);
  });

  it("refuses a host of the platform's own tenants with self_host, and records it", async () => {
    const id = await httpConnection(tenant.host);
    const res = await call(id, {
      input: { method: 'GET', path: '/items', query: { q: QUERY_VALUE } },
    });
    expect(res).toMatchObject({ ok: false, code: 'self_host', transient: false });
    expect(server.requests).toHaveLength(0);
    const rows = await callRows(id);
    expect(rows).toMatchObject([
      {
        method: 'GET',
        host: tenant.host,
        path: '/v1/items',
        status: null,
        error_code: 'self_host',
      },
    ]);
    expectNoPlanted(rows);
  });
  it('refuses a stored base URL whose host no policy can name, with the code of the URL check', async () => {
    // `create` and `update` refuse both; a row written another way can hold one. The gate answers
    // a policy with such a host as a programming error, so the call refuses it before the gate.
    const stored = [
      ['[::1]', '[::1]', 'https://[::1]/v1', 'ip_literal'],
      ['-odd.example.com', '-odd.example.com', 'https://-odd.example.com/v1', 'host_not_allowed'],
      // The `host` column names another host than the URL: the record names the one refused.
      [API, '[::1]', 'https://[::1]/v1', 'ip_literal'],
    ] as const;
    for (const [column, host, baseUrl, code] of stored) {
      const id = await httpConnection(column, { settings: { baseUrl, auth: 'bearer' } });
      const res = await call(id);
      expect(res, baseUrl).toMatchObject({ ok: false, code, transient: false });
      expect(server.requests).toHaveLength(0);
      const rows = await callRows(id);
      expect(rows, baseUrl).toMatchObject([
        {
          method: 'GET',
          host,
          path: '/v1/ping',
          status: null,
          error_code: code,
          request_bytes: 0,
          response_bytes: 0,
        },
      ]);
      expectNoPlanted(rows);
    }
  });

  it('keeps the placeholders of the built path in a self_host record, with no query', async () => {
    const id = await addConnection({
      connector: 'calltest_hook',
      host: tenant.host,
      settings: { baseUrl: `https://${tenant.host}` },
      secrets: { tail: TOKEN },
    });
    const res = await call(id, { operation: 'post', input: {} });
    expect(res).toMatchObject({ ok: false, code: 'self_host', transient: false });
    expect(server.requests).toHaveLength(0);
    const rows = await callRows(id);
    expect(rows).toMatchObject([
      {
        method: 'POST',
        host: tenant.host,
        path: '/hook/{{secret:tail}}',
        status: null,
        error_code: 'self_host',
        request_bytes: 0,
      },
    ]);
    expectNoPlanted(rows);
  });
});

describe('callConnector: the idempotency key', () => {
  it('sends the caller key, also over a key the input headers set', async () => {
    const id = await httpConnection(API);
    await call(id, {
      input: { method: 'POST', path: '/orders', headers: { 'Idempotency-Key': 'tenant-own' } },
      idempotencyKey: 'run-1:step-2',
    });
    expect(server.requests[0]?.headers['idempotency-key']).toBe('run-1:step-2');
    await call(id, { input: { method: 'POST', path: '/orders' }, idempotencyKey: 'run-1:step-3' });
    expect(server.requests[1]?.headers['idempotency-key']).toBe('run-1:step-3');
  });

  it("never sends the input's own key when the caller gives none", async () => {
    const id = await httpConnection(API);
    await call(id, {
      input: { method: 'POST', path: '/orders', headers: { 'IDEMPOTENCY-KEY': 'tenant-own' } },
    });
    expect(server.requests[0]?.headers['idempotency-key']).toBeUndefined();
  });
});

describe('callConnector: no transaction open during the gate call', () => {
  it('the probe detects an open read transaction', async () => {
    const id = await httpConnection(API);
    const result = await db.read(async (tx) => {
      await tx.query('select id from tenant.integration_connections where id = $1::uuid', [id]);
      return lockProbe('300ms');
    });
    expect(result).toBe('55P03');
  });

  it('takes an exclusive lock on the connection and call tables while the server answers', async () => {
    const id = await httpConnection(API);
    probeLocks = true;
    const res = await call(id);
    expect(res).toMatchObject({ ok: true, status: 200 });
    expect(lockResult).toBe('free');
  });
});

describe('callConnector: audit and outbox', () => {
  it('hold { source, status, code } and { connectionId, callId } and nothing else', async () => {
    const id = await httpConnection(API);
    await call(id);
    await call(id, { input: { method: 'GET', path: '/status/503' }, source: 'workflow' });
    const rows = await callRows(id);
    const { audit, outbox } = await trailOf(id);
    expect(audit).toHaveLength(2);
    expect(audit.map((a) => a.detail)).toEqual(
      expect.arrayContaining([
        { source: 'test', status: 200, code: null },
        { source: 'workflow', status: 503, code: 'http_503' },
      ]),
    );
    for (const a of audit) {
      expect(a).toMatchObject({ object_kind: 'connection', object_id: id });
      expect(Object.keys(a.detail as object).sort()).toEqual(['code', 'source', 'status']);
    }
    expect(outbox).toHaveLength(2);
    expect(outbox.map((o) => o.payload)).toEqual(
      expect.arrayContaining(rows.map((r) => ({ connectionId: id, callId: r.id }))),
    );
    for (const o of outbox) {
      expect(Object.keys(o.payload as object).sort()).toEqual(['callId', 'connectionId']);
    }
    expectNoPlanted({ audit, outbox });
  });
});

describe('callConnector: an answer the operation refuses', () => {
  it('is a failure with a code and no status, recorded once, never an exception', async () => {
    const id = await addConnection({ connector: 'calltest_unread', host: API });
    const res = await call(id, { operation: 'get', input: {} });
    // No `status`: `connections.test` would take the vendor's 200 for a success.
    expect(res).toEqual({
      ok: false,
      code: 'invalid_answer',
      ms: expect.any(Number),
      transient: false,
    });
    expect(server.requests).toHaveLength(1);
    expect(await callRows(id)).toMatchObject([{ status: 200, error_code: null }]);
  });
});

describe('callConnector: the values a connector names are cleaned', () => {
  it('a server that echoes the decoded basic credential gives back none of its forms', async () => {
    const id = await addConnection({
      connector: 'http',
      host: API,
      settings: { baseUrl: `https://${API}/v1`, auth: 'basic' },
      secrets: { username: BASIC_USER, password: BASIC_PASSWORD },
    });
    const res = await call(id, {
      input: { method: 'GET', path: '/echo-basic' },
      declared: [
        { name: 'decoded', pointer: '/decoded', type: 'text' },
        { name: 'password', pointer: '/password', type: 'text' },
        { name: 'header', pointer: '/header', type: 'text' },
        { name: 'all', pointer: '', type: 'text' },
      ],
      source: 'workflow',
      runId: newId(),
      stepRunId: newId(),
    });
    // Positive control: the server got the credential, so its answer held every form.
    expect(server.requests.map((r) => r.headers.authorization)).toEqual([`Basic ${BASIC_VALUE}`]);
    expect(res).toMatchObject({
      ok: true,
      status: 200,
      output: { decoded: '[secret]', password: '[secret]', header: 'Basic [secret]' },
    });
    // The rest of the answer is still read: only the named values were replaced.
    expect(res.ok && String(res.output.all)).toContain('ok');
    const rows = await callRows(id);
    expect(rows).toHaveLength(1);
    const trail = await trailOf(id);
    const forms = [BASIC_PASSWORD, `${BASIC_USER}:${BASIC_PASSWORD}`, BASIC_VALUE].flatMap((v) => [
      v,
      JSON.stringify(v).slice(1, -1),
      JSON.stringify(JSON.stringify(v)).slice(1, -1),
      encodeURIComponent(v),
    ]);
    for (const [where, value] of [
      ['result', res],
      ['call record', rows],
      ['audit', trail.audit],
      ['outbox', trail.outbox],
    ] as const) {
      const text = JSON.stringify(value);
      for (const form of forms) expect(text, `${where}: ${form}`).not.toContain(form);
    }
  });

  it('the http connector names the password and user:password, never the user name alone', () => {
    const http = getConnector('http');
    expect(http?.cleanSecrets?.({ username: 'api', password: 'pw' })).toEqual(['pw', 'api:pw']);
    expect(http?.cleanSecrets?.({ password: 'pw' })).toEqual(['pw']);
    expect(http?.cleanSecrets?.({ username: 'api' })).toEqual([]);
    expect(http?.cleanSecrets?.({ token: 't' })).toEqual([]);
  });
});

describe('output cleaned at once', () => {
  const read = async (output: Json, token = TOKEN) => {
    outputRead = output;
    const id = await addConnection({ connector: 'calltest_output', host: API, secrets: { token } });
    return { id, res: await call(id, { operation: 'get', input: {} }) };
  };

  it('a secret is cleaned as a key, a value, nested, in two texts in a row and as a whole text', async () => {
    const { res } = await read({
      [TOKEN]: 'as a key',
      value: `before ${TOKEN} after`,
      nested: { list: [[`${TOKEN} first`], { [`x${TOKEN}`]: `last ${TOKEN}` }] },
      row: [TOKEN, TOKEN, `${TOKEN}${TOKEN}`, 'kept', ''],
    });
    expect(res).toMatchObject({ ok: true });
    expect(res.ok && res.output).toEqual({
      '[secret]': 'as a key',
      value: 'before [secret] after',
      nested: { list: [['[secret] first'], { 'x[secret]': 'last [secret]' }] },
      row: ['[secret]', '[secret]', '[secret][secret]', 'kept', ''],
    });
  });

  it('a secret cut in two by the edge of a text is not made one, and an empty answer stays', async () => {
    const halves = [TOKEN.slice(0, 9), TOKEN.slice(9)];
    expect((await read({ halves })).res).toMatchObject({ ok: true, output: { halves } });
    const { res } = await read({});
    expect(res.ok && res.output).toEqual({});
  });

  it('numbers stay, also one of the digits of the secret beside its text', async () => {
    const { res } = await read(
      { size: 1050, more: [1050, 210503, true, null], text: '1050' },
      '1050',
    );
    expect(res.ok && res.output).toEqual({
      size: 1050,
      more: [1050, 210503, true, null],
      text: '[secret]',
    });
  });

  it('private-use characters in a text stay', async () => {
    const texts = ['\ue000', '\uf8ff'.repeat(20), `\ue123${TOKEN}\uf000`, '\ue000\ue001'];
    const { res } = await read({ texts });
    expect(res.ok && res.output).toEqual({
      texts: [texts[0], texts[1], '\ue123[secret]\uf000', texts[3]],
    });
  });
});

describe('a cut mark', () => {
  const P = '\ue123';
  const real = { one: 'text', two: 'texts' };

  beforeEach(() => {
    watched.planned = [];
    watched.drawn = 0;
    watched.searched = [];
  });
  afterEach(() => {
    watched.planned = [];
    watched.searched = null;
    watched.writes = true;
  });

  const cutConnection = () =>
    addConnection({ connector: 'calltest_cut', host: API, secrets: { token: TOKEN } });

  /**
   * Calls of a connection that names `value`, all of `callConnector` run but nothing written and
   * nothing sent: the row is read once, the gate answers at once and no call is recorded.
   */
  async function quietCalls(value: string, run: (get: () => ReturnType<typeof call>) => unknown) {
    const id = await addConnection({
      connector: 'calltest_output',
      host: API,
      secrets: { token: value },
    });
    const row = await readConnection(db, id);
    const quiet: TenantDb = { tenantId: db.tenantId, read: async () => row as never };
    const gate = egress();
    setEgressForTests({
      check: (url, policy) => gate.check(url, policy),
      request: async () => ({
        status: 200,
        headers: {},
        body: new Uint8Array(),
        address: '127.0.0.1',
        ms: 1,
        call: { method: 'GET', host: API, path: '/v1/ping' },
      }),
    });
    watched.writes = false;
    try {
      await run(() =>
        callConnector(quiet, actor, {
          connectionId: id,
          operation: 'get',
          input: {},
          source: 'test',
          features: FEATURES,
        }),
      );
    } finally {
      watched.writes = true;
      setEgressForTests(gate);
    }
    // None of the calls was recorded.
    expect(await callRows(id)).toEqual([]);
  }

  /** What is read, what the cleaning text by text makes of it, and a mark the value reaches into. */
  const cases: {
    name: string;
    value: string;
    read: JsonObject;
    cleaned: JsonObject;
    mark: number[];
  }[] = [
    {
      name: 'is one private-use character',
      value: P,
      read: { first: `a${P}b`, list: [P, 'plain', `${P}${P}`, ''], [`k${P}`]: 7 },
      cleaned: {
        first: 'a[secret]b',
        list: ['[secret]', 'plain', '[secret][secret]', ''],
        'k[secret]': 7,
      },
      // The character anywhere in the mark.
      mark: [0xe001, 0xe002, 0xe003, 0xe123, 0xe004, 0xe005, 0xe006, 0xe007],
    },
    {
      name: 'ends with one',
      value: `k${P}`,
      read: { first: 'tick', list: [`k${P} k`, 'k', 'plain', `${P}k`], [`back${P}`]: 7 },
      cleaned: { first: 'tick', list: ['[secret] k', 'k', 'plain', `${P}k`], 'bac[secret]': 7 },
      // The character at the start of the mark, after a text that ends with `k`.
      mark: [0xe123, 0xe001, 0xe002, 0xe003, 0xe004, 0xe005, 0xe006, 0xe007],
    },
    {
      name: 'starts with one',
      value: `${P}k`,
      read: { first: 'kit', list: [`k ${P}k`, 'k', 'plain'], [`${P}key`]: 7 },
      cleaned: { first: 'kit', list: ['k [secret]', 'k', 'plain'], '[secret]ey': 7 },
      mark: [0xe001, 0xe002, 0xe003, 0xe004, 0xe005, 0xe006, 0xe007, 0xe123],
    },
  ];

  /** A mark that no value of `cases` reaches into. */
  const FITS = [0xe010, 0xe011, 0xe012, 0xe013, 0xe014, 0xe015, 0xe016, 0xe017];
  /** How often the text `plain`, which every case has once, was searched with others and alone. */
  const passes = () => {
    const held = (watched.searched ?? []).filter((text) => text.includes('plain'));
    const alone = held.filter((text) => text === 'plain').length;
    return { joined: held.length - alone, alone };
  };

  it.each(cases)(
    'a named value that $name: three marks it reaches into give the cleaning text by text',
    async ({ value, read, cleaned, mark }) => {
      outputRead = read;
      await quietCalls(value, async (get) => {
        watched.planned = [...mark, ...mark, ...mark];
        const res = await get();
        expect(res.ok && res.output).toEqual(cleaned);
        // Positive control: the planned mark was used and cut three times, so each text was searched
        // alone.
        expect(watched.planned).toEqual([]);
        expect(watched.drawn).toBe(24);
        expect(passes()).toEqual({ joined: 3, alone: 1 });
      });
    },
  );

  // Text by text would give the same output: that it was not reached shows in what was searched.
  it.each(cases.flatMap((one) => [1, 2].map((cuts) => ({ ...one, cuts }))))(
    'a named value that $name: after $cuts cut mark(s) the next one that fits is one pass',
    async ({ value, read, cleaned, mark, cuts }) => {
      outputRead = read;
      await quietCalls(value, async (get) => {
        watched.planned = [...Array.from({ length: cuts }, () => mark).flat(), ...FITS];
        const res = await get();
        expect(res.ok && res.output).toEqual(cleaned);
        expect(watched.planned).toEqual([]);
        expect(watched.drawn).toBe(8 * (cuts + 1));
        expect(passes()).toEqual({ joined: cuts + 1, alone: 0 });
      });
    },
  );

  it.each(cases.slice(0, 2))(
    'a named value that $name: none of 5,000 calls rejects, each gives the cleaning text by text',
    async ({ value, read, cleaned }) => {
      outputRead = read;
      const wrong: unknown[] = [];
      let calls = 0;
      await quietCalls(value, async (get) => {
        for (; calls < 5_000; calls++) {
          watched.searched = null;
          watched.drawn = 0;
          const res = await get().catch((error: unknown) => ({ ok: false as const, error }));
          if (!res.ok || !isDeepStrictEqual(res.output, cleaned)) wrong.push(res);
          // Each call drew a mark of its own, and up to two more when it was cut.
          if (![8, 16, 24].includes(watched.drawn)) wrong.push(watched.drawn);
        }
      });
      expect(wrong).toEqual([]);
      expect(calls).toBe(5_000);
    },
    120_000,
  );

  it('a mark that is always cut: the texts come back unchanged, a secret beside them is cleaned', async () => {
    const id = await cutConnection();
    const get = async (read: Json) => {
      outputRead = read;
      const res = await call(id, { operation: 'get', input: {} });
      return res.ok ? res.output : res;
    };
    expect(await get(real)).toEqual(real);
    expect(await get({})).toEqual({});
    expect(await get({ ...real, [TOKEN]: `x ${TOKEN}`, list: [TOKEN, 1050, '\ue000'] })).toEqual({
      ...real,
      '[secret]': 'x [secret]',
      list: ['[secret]', 1050, '[secret]'],
    });
  });

  it('the detail of an error and the data of a body are cleaned text by text too', async () => {
    const id = await cutConnection();
    const read = { ...real, code: 190, note: `x ${TOKEN}` };
    const cleaned = { ...real, code: 190, note: 'x [secret]' };
    outputRead = read;
    const failed = await call(id, { operation: 'fail', input: {} });
    expect(failed).toMatchObject({ ok: false, code: 'http_400', detail: cleaned });
    outputRead = {};
    const body = { maxBytes: 1024, read: () => read };
    const res = await call(id, { operation: 'get', input: {}, body });
    expect(res).toMatchObject({ ok: true, data: cleaned });
  });

  it('the mark is another one for each call, drawn after the texts are known', async () => {
    const id = await addConnection({
      connector: 'calltest_output',
      host: API,
      secrets: { token: TOKEN },
    });
    const marks: string[] = [];
    for (let run = 0; run < 2; run++) {
      watched.searched = [];
      watched.drawn = 0;
      let drawnAtRead: number | undefined;
      outputRead = {
        one: 'text',
        get two() {
          drawnAtRead ??= watched.drawn;
          return 'texts';
        },
      };
      expect(await call(id, { operation: 'get', input: {} })).toMatchObject({ output: real });
      expect(drawnAtRead).toBe(0);
      expect(watched.drawn).toBe(8);
      const found = watched.searched.flatMap(
        (text) => /^one([\ue000-\uf8ff]{8})text\1two\1texts$/.exec(text)?.[1] ?? [],
      );
      expect(found).toHaveLength(1);
      marks.push(...found);
    }
    expect(marks[0]).not.toBe(marks[1]);
  });
});

describe('callConnector: the detail of an error answer (readError)', () => {
  const bytesConnection = () =>
    addConnection({ connector: 'calltest_bytes', host: API, secrets: { token: TOKEN } });
  const forms = [TOKEN, reversed(TOKEN), `Bearer ${TOKEN}`];

  it('returns the detail cleaned of the injected and the named values; the record holds no body', async () => {
    const id = await bytesConnection();
    const res = await call(id, { operation: 'fail', input: {}, source: 'inbox' });
    // Positive control: the server got the token, so its answer held it in both forms.
    expect(server.requests.map((r) => r.headers.authorization)).toEqual([`Bearer ${TOKEN}`]);
    expect(res).toEqual({
      ok: false,
      code: 'http_400',
      status: 400,
      ms: expect.any(Number),
      transient: false,
      detail: {
        code: 190,
        type: 'OAuthException',
        auth: 'Bearer [secret]',
        turned: '[secret]',
        '[secret]': 'key',
      },
    });
    const rows = await callRows(id);
    expect(rows).toMatchObject([
      {
        source: 'inbox',
        method: 'GET',
        host: API,
        path: '/v1/graph-error/plain',
        status: 400,
        error_code: 'http_400',
      },
    ]);
    const trail = await trailOf(id);
    for (const [where, value] of [
      ['result', res],
      ['call record', rows],
      ['audit', trail.audit],
      ['outbox', trail.outbox],
    ] as const) {
      const text = JSON.stringify(value);
      for (const form of forms) expect(text, `${where}: ${form}`).not.toContain(form);
    }
    // The record keeps no part of the answer.
    expect(JSON.stringify(rows)).not.toContain('OAuthException');
    expect(JSON.stringify(trail)).not.toContain('OAuthException');
  });

  // Review F5 of the second bundle: the JSON escapes show the secret only once `readError` parsed them.
  it('cleans a secret the answer wrote in JSON escapes, also as a member name', async () => {
    const id = await bytesConnection();
    const res = await call(id, { operation: 'fail', input: { how: 'escaped' } });
    expect(server.requests.map((r) => r.headers.authorization)).toEqual([`Bearer ${TOKEN}`]);
    expect(res).toMatchObject({
      ok: false,
      code: 'http_400',
      detail: {
        code: 190,
        type: 'OAuthException',
        auth: 'Bearer [secret]',
        turned: '[secret]',
        '[secret]': 'key',
      },
    });
    for (const form of forms) expect(JSON.stringify(res)).not.toContain(form);
  });

  it('a number of the detail that holds a secret of digits is null, any other stays', async () => {
    const secrets = { token: '210503' };
    const id = await addConnection({ connector: 'calltest_bytes', host: API, secrets });
    const res = await call(id, { operation: 'fail', input: { how: 'digits' } });
    expect(res).toMatchObject({ ok: false, detail: { code: 190, id: null, list: [null, 7] } });
  });

  it('gives no detail for a readError that throws, reads null or reads too much', async () => {
    const id = await bytesConnection();
    for (const how of ['throws', 'null', 'big']) {
      const res = await call(id, { operation: 'fail', input: { how } });
      expect(res, how).toMatchObject({ ok: false, code: 'http_400', status: 400 });
      expect('detail' in res, how).toBe(false);
    }
    expect(await callRows(id)).toHaveLength(3);
  });

  it('gives no detail for an operation without readError (http, unchanged)', async () => {
    const id = await httpConnection(API);
    const res = await call(id, { input: { method: 'GET', path: '/status/404' } });
    expect(res).toEqual({
      ok: false,
      code: 'http_404',
      status: 404,
      ms: expect.any(Number),
      transient: false,
    });
  });
});

describe('callConnector: byte answers (raw)', () => {
  const bytesConnection = () =>
    addConnection({ connector: 'calltest_bytes', host: API, secrets: { token: TOKEN } });

  it('answers the bytes and content type, cleaned of the injected and the named values', async () => {
    const id = await bytesConnection();
    const res = await call(id, { operation: 'bytes', input: {}, source: 'inbox' });
    expect(server.requests.map((r) => r.headers.authorization)).toEqual([`Bearer ${TOKEN}`]);
    if (!res.ok) throw new Error(`call failed: ${res.code}`);
    expect(res.contentType).toBe('image/png');
    const body = Buffer.from(res.body ?? new Uint8Array());
    // Every byte value around the cleaned stretch comes back unchanged.
    expect(body.subarray(0, BYTES.length).equals(BYTES)).toBe(true);
    expect(body.subarray(body.length - BYTES.length).equals(BYTES)).toBe(true);
    const middle = body.subarray(BYTES.length, body.length - BYTES.length).toString('latin1');
    expect(middle).toBe(' Bearer [secret] [secret] ');
    expect(res.output).toEqual({ size: body.length });
    const rows = await callRows(id);
    expect(rows).toMatchObject([
      { method: 'GET', host: API, path: '/v1/bytes/small', status: 200, error_code: null },
    ]);
    // The record counts the bytes of the gate's answer (the injected value already replaced)
    // and holds none of them.
    expect(rows[0]?.response_bytes).toBe(
      2 * BYTES.length + Buffer.byteLength(` Bearer [secret] ${reversed(TOKEN)} `),
    );
    const text = JSON.stringify(rows);
    for (const form of [TOKEN, reversed(TOKEN), 'image/png']) expect(text).not.toContain(form);
  });

  it('reads past the default 1 MiB up to its own limit, and a larger answer is response_too_large', async () => {
    const id = await bytesConnection();
    const large = await call(id, { operation: 'bytes', input: { size: 'large' } });
    expect(large).toMatchObject({ ok: true, status: 200, contentType: 'application/octet-stream' });
    expect(large.ok && large.body?.byteLength).toBe(3 * 1024 * 1024);
    const refused = await call(id, {
      operation: 'bytes',
      input: { size: 'large', max: 1024 * 1024 },
    });
    expect(refused).toMatchObject({ ok: false, code: 'response_too_large', transient: false });
    expect('body' in refused).toBe(false);
    const rows = await callRows(id);
    expect(rows.map((r) => [r.status, r.error_code, r.response_bytes])).toEqual([
      [200, null, 3 * 1024 * 1024],
      [null, 'response_too_large', 0],
    ]);
  });

  it('gives no bytes to an operation that is not raw', async () => {
    const id = await httpConnection(API);
    const res = await call(id);
    expect(res).toMatchObject({ ok: true, status: 200, output: {} });
    expect('body' in res).toBe(false);
    expect('contentType' in res).toBe(false);
  });
});
