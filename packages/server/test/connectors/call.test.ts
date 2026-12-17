// callConnector (docs/design/part-08.md 2.17 and 4.2) against a seeded tenant, the real gate
// (`createTestEgress`) and a local HTTPS server: the refusals before any call, the secret
// injected only by the gate, the transient failures, the one call record with no body, query
// or secret, the idempotency key, the platform's own hosts, and no transaction open while the
// gate runs.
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
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  boxOwner,
  type ConnectorCallInput,
  callConnector,
  defineConnector,
  getConnector,
  hostOf,
  readConnection,
  sealSecrets,
} from '../../src/connectors/index.ts';
import { type SeededTenant, seedTenant } from '../../src/testing.ts';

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
 * Takes an ACCESS EXCLUSIVE lock on the connection and call tables from another session. Any
 * open transaction that read a connection (or wrote a call) holds a lock that conflicts, so the
 * attempt then fails with lock_not_available (55P03) after `timeout`.
 */
function lockProbe(timeout: string): Promise<string> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`set local lock_timeout = '${timeout}'`);
      await c.query(
        'lock table tenant.integration_connections, tenant.connector_calls in access exclusive mode',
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

async function reply(path: string, req?: RecordedRequest): Promise<TestReply> {
  if (path === '/hang') return { hang: true };
  if (path === '/v1/echo-basic') return echoBasic(req?.headers.authorization ?? '');
  const retry = /^\/v1\/retry\/(\d{3})$/.exec(path)?.[1];
  if (retry) {
    const after = req?.query.after;
    return { status: Number(retry), headers: after === undefined ? {} : { 'retry-after': after } };
  }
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

  it('reads retry-after of a 429 or 5xx answer (seconds or a date, 1 s to 6 h), never of a 404', async () => {
    const id = await httpConnection(API);
    const retry = (status: number, after?: string) =>
      call(id, {
        input: {
          method: 'GET',
          path: `/retry/${status}`,
          ...(after === undefined ? {} : { query: { after } }),
        },
      });
    expect(await retry(429, '120')).toMatchObject({ code: 'http_429', retryAfterSeconds: 120 });
    expect(await retry(503, '0')).toMatchObject({ code: 'http_503', retryAfterSeconds: 1 });
    expect(await retry(500, '999999')).toMatchObject({ retryAfterSeconds: 6 * 3600 });
    const date = await retry(429, new Date(Date.now() + 60_000).toUTCString());
    expect(date.ok ? null : date.retryAfterSeconds).toBeGreaterThanOrEqual(58);
    expect(date.ok ? null : date.retryAfterSeconds).toBeLessThanOrEqual(61);
    for (const res of [await retry(429), await retry(503, 'soon'), await retry(404, '30')]) {
      expect(res.ok).toBe(false);
      expect(res).not.toHaveProperty('retryAfterSeconds');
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
