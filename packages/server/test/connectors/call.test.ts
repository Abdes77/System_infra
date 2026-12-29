// callConnector (docs/design/part-08.md 2.17 and 4.2) against a seeded tenant, the real gate
// (`createTestEgress`) and a local HTTPS server: the refusals before any call, the secret
// injected only by the gate, the transient failures, the one call record with no body, query
// or secret, the idempotency key, the platform's own hosts, and no transaction open while the
// gate runs. Since TINB2S03: the detail an operation reads of an error answer (`readError`) and
// the bytes of a `raw` operation, both cleaned and neither in the call record. Since TIMPVGS10c:
// every kind of secret is cleaned in every place, and no placeholder is ever cleaned itself.
import type { Json, JsonObject } from '@erp/config';
import { type Actor, commitChange, getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import {
  createTestEgress,
  type RecordedRequest,
  startTestServer,
  type TestReply,
  type TestServer,
} from '@erp/egress/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { egress, setEgressForTests } from '../../src/adapters/egress.ts';
import {
  boxOwner,
  type ConnectorCallInput,
  ConnectorInputError,
  type ConnectorOperation,
  callConnector,
  defineConnector,
  getConnector,
  hostOf,
  readConnection,
  sealSecrets,
  storeTokens,
} from '../../src/connectors/index.ts';
import { type SeededTenant, seedTenant } from '../../src/testing.ts';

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

/**
 * What the tests of `one search for a call` and `the time of a cleaning` watch and turn off: the
 * searches `callConnector` builds, and its writes.
 */
const watched = vi.hoisted(() => ({ searches: 0, writes: true }));

vi.mock('@erp/egress', async (original) => {
  const actual = await original<typeof import('@erp/egress')>();
  // Whichever way the package offers to build one, it counts.
  const counted = <A extends unknown[], R>(build: (...args: A) => R) => {
    return (...args: A): R => {
      watched.searches++;
      return build(...args);
    };
  };
  return {
    ...actual,
    secretRedactor: counted(actual.secretRedactor),
    redactSecrets: counted(actual.redactSecrets),
  };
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

/** Every private-use character, U+E000 to U+F8FF. */
const PRIVATE_USE = Array.from({ length: 0xf900 - 0xe000 }, (_, i) =>
  String.fromCharCode(0xe000 + i),
);

// A connector of this test only: it names every private-use character beside its token.
defineConnector({
  key: 'calltest_private',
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

/** What the server answers on `/v1/said/…` and `/hook/…`, set by each test. */
let said: TestReply = { status: 500 };
/** An answer read whole, as the output and as the detail of an error. */
const readAll = (res: { body: Uint8Array }): JsonObject =>
  JSON.parse(Buffer.from(res.body).toString('utf8')) as JsonObject;

/** An operation that sends the secret `name` in a header, reads the whole answer, declares `note`. */
const sayOperation = (name: string): ConnectorOperation => ({
  key: 'say',
  labelKey: 'connectors:calltest.say',
  input: [],
  output: [{ name: 'note', type: 'text', labelKey: 'connectors:calltest.note' }],
  build: (_conn, input) => ({
    method: 'GET',
    url: `https://${API}/v1/said/${encodeURIComponent(String(input.part ?? 'x'))}`,
    headers: { authorization: `Bearer {{secret:${name}}}` },
  }),
  read: readAll,
  readError: readAll,
});

// Two connectors of this test only: one with a token it sends and a value it names, one with OAuth.
defineConnector({
  key: 'calltest_said',
  feature: 'connectors.http',
  nameKey: 'connectors:calltest.name',
  hosts: { fixed: [API] },
  settings: [],
  secrets: [
    { name: 'token', labelKey: 'connectors:calltest.token' },
    { name: 'named', labelKey: 'connectors:calltest.named' },
  ],
  operations: [sayOperation('token')],
  cleanSecrets: (values) => (values.named ? [values.named] : []),
});
defineConnector({
  key: 'calltest_oauth',
  feature: 'connectors.oauth',
  nameKey: 'connectors:calltest.name',
  hosts: { fixed: [API] },
  settings: [],
  secrets: [],
  operations: [sayOperation('oauthAccessToken')],
  oauth: {
    flow: 'code',
    authorizeUrl: `https://${API}/authorize`,
    tokenUrl: `https://${API}/token`,
    scopes: ['me.read'],
    clientIdEnv: 'OAUTH_FAKE_CALLTEST_CLIENT_ID',
    clientSecretEnv: 'OAUTH_FAKE_CALLTEST_CLIENT_SECRET',
  },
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
      read: readAll,
      readError: readAll,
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
/** The `Retry-After` of the paths that name a status. */
let retryAfter: string | null = null;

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

/** The ways an answer can write a text in JSON escapes, by the end of the path that asks for each. */
const ESCAPED: Record<string, (value: string) => string> = {
  all: (value) => value.replace(/[\s\S]/g, unicodeEscape),
  first: (value) => unicodeEscape(value.slice(0, 1)) + value.slice(1),
  upper: (value) =>
    value.replace(/[\s\S]/g, (c) => `\\u${unicodeEscape(c).slice(2).toUpperCase()}`),
};
function unicodeEscape(c: string): string {
  return `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`;
}

/** A good answer that holds the token in JSON escapes, as a value, inside one and as a name. */
function escapedReply(path: string, authorization: string): TestReply {
  const token = ESCAPED[path.split('/').at(-1) ?? '']?.(authorization.replace(/^Bearer /, ''));
  return {
    status: 200,
    headers: { 'content-type': 'application/json' },
    body: `{"label":"${token}","inside":{"note":"an ${token} b","${token}":"as a name"}}`,
  };
}

/** Bytes with the token as sent and reversed inside them or in the content type, or 3 MiB of zeros. */
function bytesReply(path: string, authorization: string): TestReply {
  if (path.endsWith('/large')) return { status: 200, body: new Uint8Array(3 * 1024 * 1024) };
  const token = authorization.replace(/^Bearer /, '');
  if (path.endsWith('/typed')) {
    const type = `image/png; sent=${token}; turned=${reversed(token)}`;
    return { status: 200, headers: { 'content-type': type }, body: BYTES };
  }
  const body = Buffer.concat([
    BYTES,
    Buffer.from(` ${authorization} ${reversed(token)} `, 'latin1'),
    BYTES,
  ]);
  return { status: 200, headers: { 'content-type': 'image/png' }, body };
}

async function reply(path: string, req?: RecordedRequest): Promise<TestReply> {
  if (path === '/hang') return { hang: true };
  if (path.startsWith('/v1/said/') || path.startsWith('/hook/')) return said;
  if (path.startsWith('/v1/graph-error/'))
    return graphError(req?.headers.authorization ?? '', path.endsWith('/escaped'));
  if (path.startsWith('/v1/escaped/')) return escapedReply(path, req?.headers.authorization ?? '');
  if (path.startsWith('/v1/bytes/')) return bytesReply(path, req?.headers.authorization ?? '');
  if (path === '/v1/echo-basic') return echoBasic(req?.headers.authorization ?? '');
  const status = /^\/v1\/status\/(\d{3})$/.exec(path)?.[1];
  if (status) {
    const headers = retryAfter === null ? {} : { 'retry-after': retryAfter };
    return { status: Number(status), headers, body: '{"error":"no"}' };
  }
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
  said = { status: 500 };
  retryAfter = null;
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

  it.each([
    [429, '120', 120],
    [503, ' 7 ', 7],
    [429, '0.2', 1],
    [429, '9999999', 86_400],
    [429, 'soon', undefined],
    [429, '-5', undefined],
    [429, '0', undefined],
    [429, '1e3', undefined],
    [429, '2030', 2030],
    // A text the language would read as a date is none.
    [429, 'Try 2030', undefined],
    [429, 'May 2027', undefined],
    [429, 'Mon, 1 Jan 2035', undefined],
    [429, 'Mon, 01 Jan 2035 00:00:00 +0200', undefined],
    [404, '120', undefined],
  ])('gives the wait of a %i with Retry-After %j as seconds', async (status, value, seconds) => {
    retryAfter = value;
    const id = await httpConnection(API);
    const result = await call(id, { input: { method: 'GET', path: `/status/${status}` } });
    expect(result).toMatchObject({ ok: false, code: `http_${status}` });
    expect((result as { retryAfterSeconds?: number }).retryAfterSeconds).toBe(seconds);
  });

  it('reads a Retry-After that is a date as the time to it, a past one as none', async () => {
    const id = await httpConnection(API);
    const after = async (ms: number) => {
      retryAfter = new Date(Date.now() + ms).toUTCString();
      return call(id, { input: { method: 'GET', path: '/status/429' } });
    };
    const ahead = (await after(600_000)) as { retryAfterSeconds?: number };
    expect(ahead.retryAfterSeconds).toBeGreaterThan(480);
    expect(ahead.retryAfterSeconds).toBeLessThanOrEqual(600);
    expect(await after(-600_000)).not.toHaveProperty('retryAfterSeconds');
  });

  it('reads the two older forms of a date too, in UTC whatever the zone of the server', async () => {
    const id = await httpConnection(API);
    // Friday, 25 Dec 2026 12:34:56 GMT, as `toUTCString` writes its parts.
    const [, day, month, year, time] = new Date(Date.now() + 600_000).toUTCString().split(' ');
    const { TZ } = process.env;
    for (const zone of ['UTC', 'Asia/Tokyo']) {
      process.env.TZ = zone;
      try {
        for (const value of [
          `Fri ${month} ${day} ${time} ${year}`,
          `Friday, ${day}-${month}-${year?.slice(2)} ${time} GMT`,
        ]) {
          retryAfter = value;
          const result = await call(id, { input: { method: 'GET', path: '/status/429' } });
          const { retryAfterSeconds } = result as { retryAfterSeconds?: number };
          expect(retryAfterSeconds, `${value} in ${zone}`).toBeGreaterThan(480);
          expect(retryAfterSeconds, `${value} in ${zone}`).toBeLessThanOrEqual(600);
        }
      } finally {
        if (TZ === undefined) delete process.env.TZ;
        else process.env.TZ = TZ;
      }
    }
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

  // Numbers stayed here before the join with main, whose promise is the stronger one: a secret of
  // digits that the operation made a number is none in the output (clean-output.test.ts).
  it('a number that holds a secret of digits is null, any other stays', async () => {
    const { res } = await read(
      { size: 1050, more: [1050, 210503, 1051, -7.5, true, null], text: '1050' },
      '1050',
    );
    expect(res.ok && res.output).toEqual({
      size: null,
      more: [null, null, 1051, -7.5, true, null],
      text: '[secret]',
    });
  });

  it('names that become equal lose nothing', async () => {
    const other = `other-${tag()}`;
    outputRead = {
      [`a ${TOKEN}`]: 1,
      [`a ${other}`]: 2,
      'a [secret] (2)': 3,
      'a [secret]': { [TOKEN]: 4, '[secret]': 5, [other]: 6 },
      __proto__x: 7,
    };
    const id = await addConnection({
      connector: 'calltest_output',
      host: API,
      secrets: { token: TOKEN },
    });
    const res = await call(id, { operation: 'get', input: {}, clean: [other] });
    expect(res.ok && res.output).toEqual({
      'a [secret]': 1,
      'a [secret] (3)': 2,
      'a [secret] (2)': 3,
      'a [secret] (4)': { '[secret]': 4, '[secret] (2)': 5, '[secret] (3)': 6 },
      __proto__x: 7,
    });
  });

  // A limit (docs/THREAT_MODEL.md): in the bytes the names are cleaned before a parser sees them, and a
  // parser keeps the last of two equal ones. In escapes they come here as two.
  it('names made equal in the bytes of an answer are one to its parser, the last', async () => {
    const id = await saidConnection(TOKEN, 'named-1');
    const names = [TOKEN, 'named-1', '__proto__'];
    const answered = async (write: (name: string) => string) => {
      said = { status: 200, body: `{${names.map((n, i) => `"${write(n)}":${i}`).join(',')}}` };
      const res = await call(id, { operation: 'say', input: {} });
      return Object.entries(res.ok ? res.output : {});
    };
    expect(await answered((name) => name)).toEqual([
      ['[secret]', 1],
      ['__proto__', 2],
    ]);
    expect(await answered(ESCAPED.all as (name: string) => string)).toEqual([
      ['[secret]', 0],
      ['[secret] (2)', 1],
      ['__proto__', 2],
    ]);
  });

  // The gate cleans the bytes, where these are other letters: the token shows only once they are read.
  it.each(Object.keys(ESCAPED))(
    'the token a request carried is cleaned when the answer wrote it in JSON escapes (%s)',
    async (how) => {
      const id = await httpConnection(API);
      const res = await call(id, {
        input: { method: 'GET', path: `/escaped/${how}` },
        declared: [
          { name: 'label', pointer: '/label', type: 'text' },
          { name: 'note', pointer: '/inside/note', type: 'text' },
          { name: 'inside', pointer: '/inside', type: 'text' },
        ],
      });
      expect(server.requests.map((r) => r.headers.authorization)).toEqual([`Bearer ${TOKEN}`]);
      expect(res.ok && res.output).toMatchObject({ label: '[secret]', note: 'an [secret] b' });
      expect(res.ok && res.output.inside).toContain('"[secret]":"as a name"');
      expect(JSON.stringify(res)).not.toContain(TOKEN);
    },
  );

  it('private-use characters in a text stay', async () => {
    const texts = ['\ue000', '\uf8ff'.repeat(20), `\ue123${TOKEN}\uf000`, '\ue000\ue001'];
    const { res } = await read({ texts });
    expect(res.ok && res.output).toEqual({
      texts: [texts[0], texts[1], '\ue123[secret]\uf000', texts[3]],
    });
  });
});

/** What a call read of the answer `text`, in each place: the output, `body.read` and the detail. */
async function readInEachPlace(id: string, text: string, extra: Partial<ConnectorCallInput>) {
  const input: Partial<ConnectorCallInput> = { operation: 'say', input: {}, ...extra };
  const body = { maxBytes: 65_536, read: (bytes: Uint8Array) => readAll({ body: bytes }) };
  said = { status: 200, body: text };
  const alone = await call(id, input);
  const both = await call(id, { ...input, body });
  said = { status: 400, body: text };
  const failed = await call(id, input);
  if (!alone.ok || !both.ok || failed.ok) throw new Error('the calls did not end as they should');
  return {
    output: alone.output,
    'output beside body.read': both.output,
    'body.read': both.data,
    'error detail': failed.detail,
  };
}

const saidConnection = (token: string, named = '') =>
  addConnection({ connector: 'calltest_said', host: API, secrets: { token, named } });

describe('every kind of secret is cleaned in every place', () => {
  const OAUTH = { features: [...FEATURES, 'connectors.core', 'connectors.oauth'] };
  async function oauthConnection(tokens: { accessToken: string; refreshToken: string }) {
    const id = await addConnection({ connector: 'calltest_oauth', host: API });
    const expiresAt = new Date(Date.now() + 3_600_000);
    await storeTokens(db, actor, {
      connectionId: id,
      flow: 'code',
      kind: 'connect',
      tokens: { ...tokens, expiresAt, scopes: [] },
    });
    return id;
  }

  interface Kind {
    name: string;
    /** Whether the request carries it, so the server learns it there. */
    sent: boolean;
    add: (secret: string) => Promise<string>;
    extra?: (secret: string) => Partial<ConnectorCallInput>;
  }
  const KINDS: Kind[] = [
    { name: 'sent in a header', sent: true, add: (secret) => saidConnection(secret) },
    {
      name: 'sent in the URL',
      sent: true,
      add: (tail) =>
        addConnection({
          connector: 'calltest_hook',
          host: API,
          settings: { baseUrl: `https://${API}` },
          secrets: { tail },
        }),
      extra: () => ({ operation: 'post' }),
    },
    {
      name: 'an OAuth access token',
      sent: true,
      add: (accessToken) => oauthConnection({ accessToken, refreshToken: `rt-${tag()}` }),
      extra: () => OAUTH,
    },
    {
      name: 'an OAuth refresh token',
      sent: false,
      add: (refreshToken) => oauthConnection({ accessToken: `at-${tag()}`, refreshToken }),
      extra: () => OAUTH,
    },
    { name: 'named by the connector', sent: false, add: (secret) => saidConnection(TOKEN, secret) },
    {
      name: "one of the caller's `clean` values",
      sent: false,
      add: () => saidConnection(TOKEN),
      extra: (secret) => ({ clean: [secret] }),
    },
  ];

  it.each(KINDS)('$name: what was read, as sent and in JSON escapes', async (kind) => {
    const secret = `planted-${tag()}`;
    const id = await kind.add(secret);
    for (const form of [secret, ...Object.values(ESCAPED).map((write) => write(secret))]) {
      const text = `{"note":"an ${form} b","list":[["${form}"]],"${form}":"as a name"}`;
      // Positive control: whoever parses the answer has the secret.
      expect(JSON.parse(text)).toMatchObject({ note: `an ${secret} b` });
      const places = await readInEachPlace(id, text, kind.extra?.(secret) ?? {});
      for (const [place, value] of Object.entries(places)) {
        expect(value, `${place}: ${form}`).toEqual({
          note: 'an [secret] b',
          list: [['[secret]']],
          '[secret]': 'as a name',
        });
      }
    }
    const asked = server.requests.map((r) => `${r.path} ${r.headers.authorization}`);
    expect(asked).toHaveLength(12);
    expect(asked.every((one) => one.includes(secret) === kind.sent)).toBe(true);
  });

  it.each(KINDS)('$name: the bytes and the content type of an answer', async (kind) => {
    const secret = `planted-${tag()}`;
    const id = await kind.add(secret);
    said = {
      status: 200,
      headers: { 'content-type': `text/plain; echo=${secret}` },
      body: `{"note":"an ${secret} b"}`,
    };
    const res = await call(id, {
      operation: 'say',
      input: {},
      ...kind.extra?.(secret),
      body: { maxBytes: 4096 },
    });
    if (!res.ok) throw new Error(res.code);
    expect(Buffer.from(res.body ?? []).toString()).toBe('{"note":"an [secret] b"}');
    expect(res.contentType).toBe('text/plain; echo=[secret]');
  });

  // A secret the request carries stands in the record as its `{{secret:<name>}}` ("slack" above).
  it.each(KINDS.filter((kind) => !kind.sent))('$name: the call record', async (kind) => {
    const secret = `planted-${tag()}`;
    const id = await kind.add(secret);
    said = { status: 200, body: '{}' };
    const extra = { operation: 'say', input: { part: `a ${secret}` }, ...kind.extra?.(secret) };
    expect(await call(id, extra)).toMatchObject({ ok: true });
    // A call that got no answer has a record too.
    const gate = egress();
    setEgressForTests({
      check: (url, policy) => gate.check(url, policy),
      request: (req, policy) => gate.request(req, { ...policy, hosts: [DOWN] }),
    });
    try {
      expect(await call(id, extra)).toMatchObject({ ok: false, code: 'host_not_allowed' });
    } finally {
      setEgressForTests(gate);
    }
    expect(server.requests.map((r) => r.path)).toEqual([`/v1/said/a%20${secret}`]);
    const rows = await callRows(id);
    expect(rows.map((r) => [r.path, r.error_code])).toEqual([
      ['/v1/said/a%20[secret]', null],
      ['/v1/said/a%20[secret]', 'host_not_allowed'],
    ]);
    expect(JSON.stringify(await trailOf(id))).not.toContain(secret);
  });
});

describe('a cleaning never cleans a placeholder', () => {
  // The gate cleans the bytes, and what was read of them is cleaned again: with a secret made of
  // letters of `[secret]` the second cleaning took the first one's placeholders apart.
  it.each(['e', 'secret', 't', ']'])(
    'the token %s gives what one cleaning gives, and no text grows by the second',
    async (token) => {
      const text = `[secret] be ${token.repeat(3)} the [test]] of a secret, x${token}`;
      const once = text.replaceAll(token, '[secret]');
      expect(once).toContain('[secret][secret][secret]');
      const id = await saidConnection(token);
      // With the token among the caller's values too, the bytes are cleaned twice as well.
      for (const extra of [{}, { clean: [token] }]) {
        const places = await readInEachPlace(id, JSON.stringify({ n: text, [text]: 7 }), extra);
        for (const [place, value] of Object.entries(places)) {
          expect(value, place).toEqual({ n: once, [once]: 7 });
          const { n } = value as { n: string };
          expect(n.length, place).toBeLessThanOrEqual(text.length * '[secret]'.length);
        }
      }
      const body = JSON.stringify({ n: text });
      said = { status: 200, headers: { 'content-type': `x/y; ${text}` }, body };
      const extra = { operation: 'say', input: {}, clean: [token], body: { maxBytes: 4096 } };
      const res = await call(id, extra);
      if (!res.ok) throw new Error(res.code);
      expect(Buffer.from(res.body ?? []).toString()).toBe(JSON.stringify({ n: once }));
      expect(res.contentType).toBe(`x/y; ${once}`);
    },
  );

  it.each(['e', 't', 'note', 'status'])(
    'the token %s renames no declared output, and is cleaned from a name of the answer',
    async (token) => {
      const id = await httpConnection(API, { secrets: { token } });
      said = { status: 200, body: JSON.stringify({ n: `a ${token} b` }) };
      const input = { method: 'GET', path: '/said/x' };
      const declared = [{ name: 'note', pointer: '/n', type: 'text' as const }];
      const res = await call(id, { input, declared });
      expect(res).toMatchObject({ ok: true, output: { status: 200, note: 'a [secret] b' } });
      // A value the caller names is cleaned from a declared name too, as it always was.
      const named = await call(id, { input, declared, clean: ['not'] });
      expect(named).toMatchObject({ ok: true, output: { '[secret]e': 'a [secret] b' } });
      const other = await saidConnection(token);
      const escaped = (name: string) => ESCAPED.upper?.(name);
      said = { status: 200, body: `{"${escaped('note')}":1,"${escaped(`x${token}`)}":2}` };
      const read = await call(other, { operation: 'say', input: {} });
      expect(read.ok && read.output).toEqual({ note: 1, 'x[secret]': 2 });
      // Below the outermost names all are the vendor's words.
      said = { status: 200, body: `{"${escaped('note')}":{"${escaped(`note ${token}`)}":1}}` };
      const deep = await call(other, { operation: 'say', input: {} });
      const inner = `note ${token}`.replaceAll(token, '[secret]');
      expect(deep.ok && deep.output).toEqual({ note: { [inner]: 1 } });
      said = { status: 200, body: `{"${escaped('note')}":{"${escaped('note')}":1}}` };
      const same = await call(other, { operation: 'say', input: {} });
      expect(same.ok && same.output).toEqual({
        note: { ['note'.replaceAll(token, '[secret]')]: 1 },
      });
    },
  );

  it.each([
    { secrets: [']x'], text: 'a [secret]x b', cleaned: 'a [secret] b' },
    { secrets: ['t]x'], text: 'a [secret]x b', cleaned: 'a [secret] b' },
    { secrets: ['x[s'], text: 'a x[secret] b', cleaned: 'a [secret] b' },
    { secrets: ['x[secret]y'], text: 'a x[secret]y b', cleaned: 'a [secret] b' },
    { secrets: ['[secret]'], text: 'a [secret] b', cleaned: 'a [secret] b' },
    { secrets: [']['], text: '[secret][secret] ][', cleaned: '[secret] [secret]' },
    { secrets: ['[', ']'], text: '[[secret]]', cleaned: '[secret][secret][secret]' },
    { secrets: ['e', 't]x', 'x[s'], text: 'be x[secret]x', cleaned: 'b[secret] [secret]' },
    { secrets: ['secret', 'x'], text: '[secret]x secret', cleaned: '[secret][secret] [secret]' },
  ])(
    'the secrets $secrets beside or across a placeholder: $text',
    async ({ secrets, text, cleaned }) => {
      outputRead = { n: text, [text]: 7 };
      const id = await outputConnection(secrets[0] as string);
      const res = await call(id, { operation: 'get', input: {}, clean: secrets });
      expect(res).toMatchObject({ ok: true, output: { n: cleaned, [cleaned]: 7 } });
      const other = await saidConnection(TOKEN);
      const places = await readInEachPlace(other, JSON.stringify({ n: text }), { clean: secrets });
      for (const value of Object.values(places)) expect(value).toEqual({ n: cleaned });
    },
  );
});

// Three secrets at once, of letters that JSON, URLs, regular expressions, UTF-16 and the placeholder
// use, in texts made of them, of parts of them and of placeholders, whole and cut.
it('no secret of any letters is left standing beside others and placeholders', async () => {
  const PLAIN = [...'a[]set2(.*\\"/%+1u0'];
  const ANY = [...PLAIN, ' ', '\0', '\ue000', '\uf8ff', '\ud83d', '\ude00', 'é', '{', '}', '\n'];
  let seed = 20_261_229;
  const pick = <T>(from: readonly T[]): T => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return from[Math.floor((seed / 2_147_483_648) * from.length)] as T;
  };
  const word = (from: readonly string[], most: number) =>
    Array.from({ length: pick(Array.from({ length: most }, (_, i) => i + 1)) }, () =>
      pick(from),
    ).join('');
  /** Every text of a value but its placeholders and the numbers of equal names. */
  const left = (value: Json): string[] => {
    if (typeof value === 'string') return [value.replaceAll('[secret]', '\uffff')];
    if (Array.isArray(value)) return value.flatMap(left);
    return Object.entries(value ?? {}).flatMap(([name, item]) => [
      ...(name === 'note' ? [] : left(name.replace(/( \(\d+\))+$/, ''))),
      ...left(item as Json),
    ]);
  };
  const escaped = (text: string) =>
    `"${Array.from({ length: text.length }, (_, i) => unicodeEscape(text.charAt(i))).join('')}"`;
  let read = 0;
  for (let round = 0; round < 60; round++) {
    const secrets = [word(PLAIN, 5), word(ANY, 5), word(ANY, 3)] as [string, string, string];
    const parts = [
      ...secrets,
      '[secret]',
      '[sec',
      'ret]',
      ...secrets.map((s) => s.slice(1)),
      ...ANY,
    ];
    const texts = Array.from({ length: 12 }, () =>
      Array.from({ length: 6 }, () => pick(parts)).join(''),
    );
    const names = [...new Set(texts.slice(6))].map((name) => `${escaped(name)}:1`);
    const answer = `{${escaped('note')}:[${texts.map(escaped).join(',')}],${names.join(',')}}`;
    const id = await saidConnection(secrets[0], secrets[1]);
    let places: Record<string, unknown>;
    try {
      places = await readInEachPlace(id, answer, { clean: [secrets[2]] });
    } catch (error) {
      // A sent secret that stands in the escapes themselves (`u`, `0`): the gate cut the JSON.
      if (!(error instanceof SyntaxError)) throw error;
      continue;
    }
    read += 1;
    for (const [place, value] of Object.entries(places)) {
      const texts = left((value ?? {}) as Json);
      for (const secret of secrets) {
        const standing = texts.filter((text) => text.includes(secret));
        expect(standing, `${place} of ${JSON.stringify(secrets)}`).toEqual([]);
      }
    }
  }
  expect(read).toBeGreaterThan(15);
}, 60_000);

/** A connection whose operation reads what the test says and which names `token`. */
const outputConnection = (token: string) =>
  addConnection({ connector: 'calltest_output', host: API, secrets: { token } });

describe('one search for a call', () => {
  const get = (id: string) => call(id, { operation: 'get', input: {} });
  const outputOf = (res: Awaited<ReturnType<typeof call>>) => (res.ok ? res.output : res);

  /** Runs `calls` with the gate holding every answer back until all of them have asked. */
  async function overlapping<T>(calls: (() => Promise<T>)[]): Promise<T[]> {
    const gate = egress();
    let asked = 0;
    let open: () => void = () => {};
    const all = new Promise<void>((resolve) => {
      open = resolve;
    });
    setEgressForTests({
      check: (url, policy) => gate.check(url, policy),
      request: async (req, policy) => {
        const res = await gate.request(req, policy);
        if (++asked === calls.length) open();
        await all;
        return res;
      },
    });
    try {
      return await Promise.all(calls.map((run) => run()));
    } finally {
      setEgressForTests(gate);
    }
  }

  it('is built as often for thousands of texts as for one', async () => {
    const id = await outputConnection(TOKEN);
    const searchesFor = async (texts: number) => {
      outputRead = { list: Array.from({ length: texts }, (_, i) => `${i} ${TOKEN}`) };
      watched.searches = 0;
      const output = outputOf(await get(id));
      expect(output).toEqual({ list: Array.from({ length: texts }, (_, i) => `${i} [secret]`) });
      return watched.searches;
    };
    // One for the answer, made before the request is sent, and one for what is read of it.
    expect(await searchesFor(1)).toBe(2);
    expect(await searchesFor(5_000)).toBe(2);
  });

  it('is the same one for the output and `body.read`, and one for the detail of an error', async () => {
    const id = await saidConnection(TOKEN, reversed(TOKEN));
    const text = `{"note":"${TOKEN}"}`;
    const body = { maxBytes: 4096, read: (bytes: Uint8Array) => readAll({ body: bytes }) };
    for (const [status, extra] of [
      [200, {}],
      [200, { body }],
      [400, {}],
    ] as const) {
      said = { status, body: text };
      watched.searches = 0;
      const res = await call(id, { operation: 'say', input: {}, ...extra });
      expect(res.ok).toBe(status === 200);
      expect(watched.searches).toBe(2);
    }
  });

  it('a text of a million characters is cleaned at its start, inside it and at its end', async () => {
    const id = await outputConnection(TOKEN);
    const half = 'token- '.repeat(75_000);
    outputRead = { long: [TOKEN, half, TOKEN, half, TOKEN].join('') };
    const { long } = outputOf(await get(id)) as { long: string };
    // Compared as a whole: a difference is not printed, since the texts are too long to read.
    expect(long === ['[secret]', half, '[secret]', half, '[secret]'].join('')).toBe(true);
  });

  it('two calls that overlap give what each gives alone, for many texts in a row', async () => {
    const id = await outputConnection(TOKEN);
    // Texts that end inside a secret, so a search that went on from the last text would show.
    const list = Array.from({ length: 200 }, (_, i) => [
      TOKEN.slice(0, i % TOKEN.length),
      TOKEN.slice(i % TOKEN.length),
      `${i}${TOKEN}`,
    ]).flat();
    outputRead = { list };
    const cleaned = { list: list.map((text) => text.replaceAll(TOKEN, '[secret]')) };
    expect(outputOf(await get(id))).toEqual(cleaned);
    const both = await overlapping([() => get(id), () => get(id)]);
    expect(both.map(outputOf)).toEqual([cleaned, cleaned]);
  });

  it('two connections with other secrets in calls that overlap each lose their own only', async () => {
    const tokens = [`first-${tag()}`, `other-${tag()}`] as const;
    const [first, other] = [await outputConnection(tokens[0]), await outputConnection(tokens[1])];
    outputRead = { both: `${tokens[0]} ${tokens[1]}`, [tokens[0]]: 1, [tokens[1]]: 2 };
    const ofFirst = { both: `[secret] ${tokens[1]}`, '[secret]': 1, [tokens[1]]: 2 };
    const ofOther = { both: `${tokens[0]} [secret]`, [tokens[0]]: 1, '[secret]': 2 };
    const run = [first, other, first].map((id) => () => get(id));
    expect((await overlapping(run)).map(outputOf)).toEqual([ofFirst, ofOther, ofFirst]);
  });

  // The answer itself is cleaned with the search made before the request was sent.
  it('so do the bytes and the content type of answers that overlap', async () => {
    const tokens = [`first-${tag()}`, `other-${tag()}`];
    const add = (token: string) =>
      addConnection({ connector: 'calltest_bytes', host: API, secrets: { token } });
    const ids = [await add(tokens[0] as string), await add(tokens[1] as string)];
    const run = ids.flatMap((id) =>
      ['small', 'typed'].map(
        (size) => () => call(id, { operation: 'bytes', input: { size }, source: 'test' }),
      ),
    );
    const cleaned = {
      text: ' Bearer [secret] [secret] ',
      type: 'image/png; sent=[secret]; turned=[secret]',
    };
    const [a, b, c, d] = await overlapping(run);
    const textOf = (res: typeof a) =>
      res?.ok &&
      Buffer.from(res.body ?? [])
        .subarray(BYTES.length, -BYTES.length)
        .toString();
    expect([textOf(a), textOf(c)]).toEqual([cleaned.text, cleaned.text]);
    expect([b, d]).toMatchObject([{ contentType: cleaned.type }, { contentType: cleaned.type }]);
  });

  it('after a secret changed the next call cleans the new one', async () => {
    const [before, after] = [`before-${tag()}`, `after-${tag()}`];
    const id = await outputConnection(before);
    outputRead = { note: `${before} ${after}` };
    expect(outputOf(await get(id))).toEqual({ note: `[secret] ${after}` });
    // Only the box is written, as a refreshed token is: the version of the row stays.
    const owner = boxOwner({ id, connector: 'calltest_output', host: API, settings: {} });
    const box = sealSecrets(tenant.tenantId, owner, { token: after });
    await commitChange(db, {
      actor,
      action: 'connection.update',
      object: { kind: 'connection', id },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        await tx.query(
          'update tenant.integration_connections set secret_box = $3::jsonb where tenant_id = $1::uuid and id = $2::uuid',
          [tx.tenantId, id, JSON.stringify(box)],
        );
      },
      audit: () => ({}),
      events: () => [{ topic: 'connection.update', payload: { connectionId: id } }],
    });
    expect(outputOf(await get(id))).toEqual({ note: `${before} [secret]` });
  });

  // What the marks that once joined the texts could be cut by (TIMPVG-F2): such a value is one like
  // any other.
  const P = '\ue123';
  it.each<{ name: string; value: string; read: JsonObject; cleaned: JsonObject }>([
    {
      name: 'is one private-use character',
      value: P,
      read: { first: `a${P}b`, list: [P, 'plain', `${P}${P}`, ''], [`k${P}`]: 7 },
      cleaned: {
        first: 'a[secret]b',
        list: ['[secret]', 'plain', '[secret][secret]', ''],
        'k[secret]': 7,
      },
    },
    {
      name: 'ends with one',
      value: `k${P}`,
      read: { first: 'tick', list: [`k${P} k`, 'k', 'plain', `${P}k`], [`back${P}`]: 7 },
      cleaned: { first: 'tick', list: ['[secret] k', 'k', 'plain', `${P}k`], 'bac[secret]': 7 },
    },
    {
      name: 'starts with one',
      value: `${P}k`,
      read: { first: 'kit', list: [`k ${P}k`, 'k', 'plain'], [`${P}key`]: 7 },
      cleaned: { first: 'kit', list: ['k [secret]', 'k', 'plain'], '[secret]ey': 7 },
    },
  ])('a named value that $name is cleaned, and no other text', async ({ value, read, cleaned }) => {
    outputRead = read;
    expect(outputOf(await get(await outputConnection(value)))).toEqual(cleaned);
  });

  const real = { one: 'text', two: 'texts' };
  const privateConnection = () =>
    addConnection({ connector: 'calltest_private', host: API, secrets: { token: TOKEN } });

  it('with every private-use character named, other texts stay and a secret beside them is cleaned', async () => {
    const id = await privateConnection();
    const cleanedOf = async (read: Json) => {
      outputRead = read;
      return outputOf(await get(id));
    };
    expect(await cleanedOf(real)).toEqual(real);
    expect(await cleanedOf({})).toEqual({});
    expect(
      await cleanedOf({ ...real, [TOKEN]: `x ${TOKEN}`, list: [TOKEN, 1050, '\ue000'] }),
    ).toEqual({ ...real, '[secret]': 'x [secret]', list: ['[secret]', 1050, '[secret]'] });
  });

  it('the detail of an error and the data of a body are cleaned so too', async () => {
    const id = await privateConnection();
    const read = { ...real, code: 190, note: `x ${TOKEN}`, mark: P };
    const cleaned = { ...real, code: 190, note: 'x [secret]', mark: '[secret]' };
    outputRead = read;
    const failed = await call(id, { operation: 'fail', input: {} });
    expect(failed).toMatchObject({ ok: false, code: 'http_400', detail: cleaned });
    outputRead = {};
    const body = { maxBytes: 1024, read: () => read };
    const res = await call(id, { operation: 'get', input: {}, body });
    expect(res).toMatchObject({ ok: true, data: cleaned });
  });
});

describe('the time of a cleaning', () => {
  const EMPTY_TEXTS = 1_700_000;
  /**
   * Seconds of CPU for the whole of `callConnector`. Measured: 0.1 on a quiet machine; a search
   * built for each text took 9.5 with the one secret and 81 with the three (the best of three).
   */
  const LIMIT = 3;

  /** A call run whole, but for the network and the writes: the gate answers at once. */
  async function quietly<T>(id: string, run: (db: TenantDb) => Promise<T>): Promise<T> {
    const row = await readConnection(db, id);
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
      return await run({ tenantId: db.tenantId, read: async () => row as never });
    } finally {
      watched.writes = true;
      setEgressForTests(gate);
    }
  }

  it.each([
    { name: 'one secret of one character', token: 'k', others: [] },
    {
      name: 'three secrets of about 200 characters together',
      token: 'k',
      others: ['Ab9-'.repeat(25), 'zY_7x'.repeat(20)],
    },
  ])(
    'grows with the answer only: 1.7 million empty texts and $name',
    async ({ token, others }) => {
      const id = await outputConnection(token);
      outputRead = { note: `a ${token}`, list: Array.from({ length: EMPTY_TEXTS }, () => '') };
      const seconds: number[] = [];
      await quietly(id, async (quiet) => {
        // The best of three: a run under the limit settles it.
        while (seconds.length < 3 && !seconds.some((one) => one < LIMIT)) {
          const from = process.cpuUsage();
          const res = await callConnector(quiet, actor, {
            connectionId: id,
            operation: 'get',
            input: {},
            source: 'test',
            features: FEATURES,
            clean: others,
          });
          const { user, system } = process.cpuUsage(from);
          seconds.push((user + system) / 1e6);
          if (!res.ok) throw new Error(res.code);
          // Positive control: the texts were cleaned, and none was left out.
          expect(res.output.note).toBe('a [secret]');
          expect(res.output.list).toHaveLength(EMPTY_TEXTS);
        }
      });
      expect(Math.min(...seconds)).toBeLessThan(LIMIT);
    },
    600_000,
  );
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

  it('a named secret echoed in the content type is cleaned in the one handed on', async () => {
    const id = await bytesConnection();
    const input = { size: 'typed' };
    const cleaned = 'image/png; sent=[secret]; turned=[secret]';
    const raw = await call(id, { operation: 'bytes', input });
    expect(server.requests.map((r) => r.headers.authorization)).toEqual([`Bearer ${TOKEN}`]);
    expect(raw).toMatchObject({ ok: true, contentType: cleaned });
    const asked = await call(id, { operation: 'bytes', input, body: { maxBytes: 4096 } });
    expect(asked).toMatchObject({ ok: true, contentType: cleaned });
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
