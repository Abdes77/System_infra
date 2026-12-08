// KW2 (docs/design/part-08.md 2.9, 2.14, 2.15): a planted secret never leaves the gate. Unique
// secrets (a bearer token, a key in a named header, a user name and a password) are planted
// through `connections.create` and `connections.update`; then every procedure is driven on its
// success and failure paths: `types`, `list`, `calls`, `test` through the real gate against a
// server that echoes the request headers back, `test` refused by the gate, `test` through the
// file fake, `update` and `create` refused with each validation code, `remove`, and forced 500s
// (an error thrown inside the handler). The secret, its base64, base64url and URL-encoded forms
// and the derived `basic` value are then searched in every sink: each procedure answer (body
// and headers), thrown messages of the store, console output, the payload the error reporter
// would send, every row of the tenant's tables (the connection rows without `secret_box`) and
// the files of the egress fake. Written apart from the procedures (T08AS16), so it tests the
// design rather than the code's own idea of it.
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { format } from 'node:util';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { Egress } from '@erp/egress';
import { createTestEgress, startTestServer, type TestServer } from '@erp/egress/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeEgress, setEgressForTests } from '../../src/adapters/egress.ts';
import {
  createConnection,
  openSecrets,
  readConnection,
  sealSecrets,
  updateConnection,
} from '../../src/connectors/index.ts';
import { envelopeOf } from '../../src/middleware/report.ts';
import { testApp } from '../../src/testing.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';

const API = 'api.example.com';
const PRIVATE = 'private.example.com';
const FAKE_DSN = 'https://kw2public@sentry.example.test/4242';
const run = newId().replaceAll('-', '').slice(-12);

/** The planted values; each holds characters that base64 and URL encoding change. */
const PLANTED = {
  createToken: `kw2-ctok-${run}/+=&?`,
  updateToken: `kw2-utok-${run}/+=&?`,
  headerKey: `kw2-hkey-${run}/+=&?`,
  username: `kw2-user-${run}+/`,
  password: `kw2-pass-${run}/+=&?`,
  updatePassword: `kw2-upass-${run}/+=`,
  refused: `kw2-refused-${run}/+=&?`,
};
const basicOf = (user: string, pass: string) =>
  Buffer.from(`${user}:${pass}`, 'utf8').toString('base64');

interface Needle {
  label: string;
  value: string;
}

/** Every form of every planted value that would count as a leak. */
const NEEDLES: Needle[] = (() => {
  const out: Needle[] = [];
  for (const [name, value] of Object.entries(PLANTED)) {
    out.push({ label: `${name} (plain)`, value });
    // The part before the special characters: a truncated or escaped copy still shows it.
    out.push({ label: `${name} (core)`, value: value.replace(/[/+=&?]+$/, '') });
    out.push({ label: `${name} (base64)`, value: Buffer.from(value).toString('base64') });
    out.push({ label: `${name} (base64url)`, value: Buffer.from(value).toString('base64url') });
    out.push({ label: `${name} (url-encoded)`, value: encodeURIComponent(value) });
  }
  for (const [label, value] of [
    ['basic (create)', basicOf(PLANTED.username, PLANTED.password)],
    ['basic (update)', basicOf(PLANTED.username, PLANTED.updatePassword)],
  ] as const) {
    out.push({ label, value });
    out.push({ label: `${label} (url-encoded)`, value: encodeURIComponent(value) });
  }
  return out;
})();

/** The labels of the needles found in a text (case-insensitive: hex escapes vary in case). */
function found(text: string): string[] {
  const lower = text.toLowerCase();
  return NEEDLES.filter((n) => lower.includes(n.value.toLowerCase())).map((n) => n.label);
}

interface Sink {
  where: string;
  text: string;
}
/** Everything captured so far: answers, thrown messages, reports. */
const sinks: Sink[] = [];
/** Console lines written while the file ran. */
const consoleLines: string[] = [];
/** Envelopes the error reporter was handed, as it would send them to the fake DSN. */
const reports: string[] = [];
/** Errors the broken gates threw inside the handlers, as the reporter would send them. */
const thrownInside: string[] = [];

const leaksIn = (list: Sink[]) =>
  list.flatMap((s) => found(s.text).map((label) => `${s.where}: ${label}`));

const app = testApp({
  reportError: (error, info) => {
    reports.push(envelopeOf(error, info.requestId, FAKE_DSN));
  },
});
let ws: Workspace;
let server: TestServer;
let gate: Egress;
let fakeDir: string;
const actor = () => ({ userId: ws.members.admin.userId, staffId: null, requestId: `kw2-${run}` });

interface Answer {
  status: number;
  data: unknown;
}

/** Calls a procedure as the workspace's administrator and keeps the whole answer as a sink. */
async function rpc(procedure: string, input?: unknown): Promise<Answer> {
  const res = await app.fetch(
    new Request(`https://${ws.host}/api/rpc/${procedure.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${ws.host}`,
        'content-type': 'application/json',
        cookie: ws.members.admin.session.cookie,
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const text = await res.text();
  const headers = [...res.headers].map(([n, v]) => `${n}: ${v}`).join('\n');
  sinks.push({ where: `answer of ${procedure} (${res.status})`, text: `${headers}\n${text}` });
  const body = text ? (JSON.parse(text) as { json?: unknown }) : {};
  return { status: res.status, data: body.json };
}

const issuesOf = (a: Answer) =>
  ((a.data as { data?: { issues?: { path: string; code: string; message?: string }[] } }).data
    ?.issues ?? []) as { path: string; code: string; message?: string }[];
const codeOf = (a: Answer) => (a.data as { code?: string }).code;

/** Runs a store function that must throw and keeps its message, stack and fields as a sink. */
async function thrown(where: string, fn: () => unknown): Promise<unknown> {
  try {
    await fn();
  } catch (error) {
    const e = error as Error;
    sinks.push({
      where: `thrown by ${where}`,
      text: `${String(e)}\n${e.stack ?? ''}\n${JSON.stringify(error)}\n${format('%o', error)}`,
    });
    return error;
  }
  throw new Error(`${where} did not throw`);
}

async function grant(tenantId: string, features: Record<string, boolean>): Promise<void> {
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
      [tenantId, JSON.stringify(features)],
    );
  });
}

/** Every row of every tenant table of the workspace as text; connection rows without the box. */
async function tenantRows(): Promise<(Sink & { table: string; rows: number })[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const tables = await c.query(
      `select c.relname::text as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'tenant' and c.relkind in ('r', 'p') order by 1`,
    );
    const out: (Sink & { table: string; rows: number })[] = [];
    for (const { name } of tables) {
      const table = String(name);
      const expr =
        table === 'integration_connections' ? `(to_jsonb(x) - 'secret_box')::text` : 'x::text';
      const rows = await c.query(
        `select ${expr} as t from tenant."${table}" x where x.tenant_id = $1::uuid`,
        [ws.tenantId],
      );
      out.push({
        table,
        rows: rows.length,
        where: `tenant.${table}`,
        text: rows.map((r) => String(r.t)).join('\n'),
      });
    }
    await c.query('commit');
    return out;
  });
}

/** One column of the workspace's rows of a tenant table, as text. */
async function column(table: string, expr: string): Promise<string[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query(
      `select (${expr})::text as t from tenant."${table}" x where x.tenant_id = $1::uuid`,
      [ws.tenantId],
    );
    await c.query('commit');
    return rows.map((r) => String(r.t));
  });
}

const httpInput = (settings: Record<string, unknown>, secrets: Record<string, string>) => ({
  id: newId(),
  key: `kw2_${newId().replaceAll('-', '').slice(-12)}`,
  name: 'Leak probe',
  connector: 'http',
  settings,
  secrets,
});
const base = (host = API) => `https://${host}/v1`;

async function created(input: ReturnType<typeof httpInput>): Promise<string> {
  const res = await rpc('connections.create', input);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return input.id;
}

async function versionOf(id: string): Promise<number> {
  const row = await readConnection(ws.db, id);
  return row?.version ?? 0;
}

const CONSOLE_METHODS = ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const;

beforeAll(async () => {
  for (const method of CONSOLE_METHODS) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      consoleLines.push(`${method}: ${format(...args)}`);
    });
  }
  // The echo server: every request header comes back in the body and in response headers.
  server = await startTestServer((req) => ({
    status: 200,
    headers: {
      'content-type': 'application/json',
      'x-echo-authorization': req.headers.authorization ?? '',
      'x-echo-key': req.headers['x-api-key'] ?? '',
    },
    body: JSON.stringify({ echoed: req.headers, url: req.url }),
  }));
  gate = createTestEgress({
    resolve: { [API]: ['127.0.0.1'], [PRIVATE]: ['10.0.0.7'] },
    allowAddresses: ['127.0.0.1'],
    connect: {
      [API]: { address: '127.0.0.1', port: server.port },
      [PRIVATE]: { address: '127.0.0.1', port: server.port },
    },
  });
  setEgressForTests(gate);
  fakeDir = await mkdtemp(join(tmpdir(), 'kw2-egress-'));
  ws = await crmWorkspace();
  // `connectors.slack` stays off: a Slack connection is `connector_off`.
  await grant(ws.tenantId, { 'connectors.core': true, 'connectors.http': true });
}, 120_000);

afterAll(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  setEgressForTests(null);
  await server?.close();
  if (fakeDir) await rm(fakeDir, { recursive: true, force: true });
});

describe('KW2 secret leakage', () => {
  const ids = { bearer: '', basic: '', header: '', refused: '' };

  it('plants the secrets through create and update, and the gate sends them', async () => {
    ids.bearer = await created(
      httpInput({ baseUrl: base(), auth: 'bearer' }, { token: PLANTED.createToken }),
    );
    ids.basic = await created(
      httpInput(
        { baseUrl: base(), auth: 'basic' },
        { username: PLANTED.username, password: PLANTED.password },
      ),
    );
    ids.header = await created(
      httpInput(
        { baseUrl: base(), auth: 'header', authHeader: 'X-Api-Key' },
        { token: PLANTED.headerKey },
      ),
    );
    ids.refused = await created(
      httpInput({ baseUrl: base(PRIVATE), auth: 'bearer' }, { token: PLANTED.refused }),
    );

    // Tested once with the created values, then updated and tested again.
    server.requests.length = 0;
    for (const id of [ids.bearer, ids.basic, ids.header]) {
      const res = await rpc('connections.test', { id });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(res.data).toMatchObject({ ok: true, status: 200 });
    }
    const updated = await rpc('connections.update', {
      id: ids.bearer,
      expectedVersion: await versionOf(ids.bearer),
      secrets: { token: PLANTED.updateToken },
    });
    expect(updated.status, JSON.stringify(updated.data)).toBe(200);
    const updatedBasic = await rpc('connections.update', {
      id: ids.basic,
      expectedVersion: await versionOf(ids.basic),
      name: 'Leak probe, basic',
      secrets: { password: PLANTED.updatePassword },
    });
    expect(updatedBasic.status, JSON.stringify(updatedBasic.data)).toBe(200);
    for (const id of [ids.bearer, ids.basic]) {
      const res = await rpc('connections.test', { id });
      expect(res.data).toMatchObject({ ok: true, status: 200 });
    }

    // Positive control: the values were planted and reached the outside system, which echoed
    // them back; so the searches below look for values that really were in flight.
    const auth = server.requests.map((r) => r.headers.authorization);
    expect(auth).toEqual([
      `Bearer ${PLANTED.createToken}`,
      `Basic ${basicOf(PLANTED.username, PLANTED.password)}`,
      undefined,
      `Bearer ${PLANTED.updateToken}`,
      `Basic ${basicOf(PLANTED.username, PLANTED.updatePassword)}`,
    ]);
    expect(server.requests[2]?.headers['x-api-key']).toBe(PLANTED.headerKey);
  });

  it('the gate refuses a test of a host with a private address', async () => {
    const before = server.connections;
    const res = await rpc('connections.test', { id: ids.refused });
    expect(res.status).toBe(200);
    expect(res.data).toMatchObject({ ok: false, code: 'address_not_public' });
    // The hourly limit of tests: each refusal is a call record, so the tenth more is refused.
    for (let i = 1; i < 10; i += 1) {
      const again = await rpc('connections.test', { id: ids.refused });
      expect(again.data).toMatchObject({ ok: false, code: 'address_not_public' });
    }
    const limited = await rpc('connections.test', { id: ids.refused });
    expect(codeOf(limited)).toBe('VALIDATION');
    expect(issuesOf(limited)).toEqual([{ path: 'id', code: 'rate_limited' }]);
    expect(server.connections).toBe(before);
  });

  it('a test through the file fake writes the request with placeholders only', async () => {
    setEgressForTests(null);
    vi.stubEnv('FAKE_EGRESS_DIR', fakeDir);
    try {
      for (const id of [ids.bearer, ids.basic, ids.header]) {
        const res = await rpc('connections.test', { id });
        expect(res.data).toMatchObject({ ok: true, status: 200 });
      }
    } finally {
      vi.unstubAllEnvs();
      setEgressForTests(gate);
    }
    const calls = await readFakeEgress(fakeDir);
    expect(calls.map((c) => c.request.headers.authorization)).toEqual([
      'Bearer {{secret:token}}',
      'Basic {{secret:basic}}',
      undefined,
    ]);
    expect(calls[2]?.request.headers['x-api-key']).toBe('{{secret:token}}');
  });

  it('reads answer no secret: types, list and calls', async () => {
    expect((await rpc('connections.types')).status).toBe(200);
    const list = await rpc('connections.list');
    expect(list.status).toBe(200);
    const items = (list.data as { items: { id: string; secrets: unknown }[] }).items;
    expect(items.find((c) => c.id === ids.basic)?.secrets).toEqual([
      { name: 'token', set: false },
      { name: 'username', set: true },
      { name: 'password', set: true },
    ]);
    for (const id of Object.values(ids)) {
      const calls = await rpc('connections.calls', { id });
      expect(calls.status).toBe(200);
      expect((calls.data as { items: unknown[] }).items.length).toBeGreaterThan(0);
    }
    // A second page through the cursor of the first.
    const first = await rpc('connections.calls', { id: ids.bearer, limit: 1 });
    const cursor = (first.data as { nextCursor: string | null }).nextCursor;
    expect(cursor).toEqual(expect.any(String));
    const second = await rpc('connections.calls', { id: ids.bearer, limit: 1, cursor });
    expect((second.data as { items: unknown[] }).items).toHaveLength(1);
    const badCursor = await rpc('connections.calls', { id: ids.bearer, cursor: 'zz' });
    expect(issuesOf(badCursor)).toEqual([{ path: 'cursor', code: 'invalid_cursor' }]);
    expect((await rpc('connections.calls', { id: newId() })).status).toBe(404);
  });

  it('update refused with each validation code holds no secret', async () => {
    const id = ids.bearer;
    const v = await versionOf(id);
    const refusals: [string, Record<string, unknown>, unknown][] = [
      ['invalid', { name: '', secrets: { token: PLANTED.updateToken } }, [{ path: 'name' }]],
      [
        'invalid_setting',
        { settings: { baseUrl: 'ftp://api.example.com/v1', auth: 'bearer' } },
        [{ path: 'settings.baseUrl', code: 'invalid_setting' }],
      ],
      [
        'host',
        { settings: { baseUrl: 'https://10.0.0.1/v1', auth: 'bearer' } },
        [{ path: 'settings.baseUrl', code: 'host', message: 'ip_literal' }],
      ],
      [
        'unknown_secret',
        { secrets: { apiKey: PLANTED.updateToken } },
        [{ path: 'secrets.apiKey', code: 'unknown_secret' }],
      ],
      [
        'secret_invalid',
        { secrets: { token: `${PLANTED.updateToken}\nx` } },
        [{ path: 'secrets.token', code: 'secret_invalid' }],
      ],
      [
        'secret_too_long',
        { secrets: { token: `${PLANTED.updateToken}${'x'.repeat(4096)}` } },
        [{ path: 'secrets.token', code: 'secret_too_long' }],
      ],
      [
        'secrets_required',
        {
          settings: { baseUrl: 'https://moved.example.com/v1', auth: 'bearer' },
          secrets: { password: PLANTED.updatePassword },
        },
        [{ path: 'secrets.token', code: 'secrets_required' }],
      ],
    ];
    for (const [code, change, issues] of refusals) {
      const withSecret = {
        ...change,
        // Every refusal carries a planted value in its input, so an echo would show it.
        secrets: (change.secrets as object | undefined) ?? { token: PLANTED.updateToken },
      };
      const res = await rpc('connections.update', { id, expectedVersion: v, ...withSecret });
      expect(res.status, code).toBe(422);
      expect(codeOf(res), code).toBe('VALIDATION');
      expect(issuesOf(res), code).toMatchObject(issues as object[]);
    }
    // The user name a basic header cannot carry: refused by the connector's derivation.
    const colon = await rpc('connections.update', {
      id: ids.basic,
      expectedVersion: await versionOf(ids.basic),
      secrets: { username: `${PLANTED.username}:x` },
    });
    expect(issuesOf(colon)).toEqual([{ path: 'secrets.username', code: 'secret_invalid' }]);
    // Without the master keys nothing can be sealed: `secrets_unavailable`.
    vi.stubEnv('TENANT_SECRETS_KEYS', '');
    try {
      const res = await rpc('connections.update', {
        id,
        expectedVersion: v,
        secrets: { token: PLANTED.updateToken },
      });
      expect(issuesOf(res)).toEqual([{ path: 'secrets', code: 'secrets_unavailable' }]);
      const test = await rpc('connections.test', { id });
      expect(test.data).toMatchObject({ ok: false, code: 'secrets_unavailable' });
    } finally {
      vi.unstubAllEnvs();
    }
    // A stale version, an unknown id and an input the contract refuses.
    const stale = await rpc('connections.update', {
      id,
      expectedVersion: v - 1,
      secrets: { token: PLANTED.updateToken },
    });
    expect(codeOf(stale)).toBe('CONFLICT');
    const missing = await rpc('connections.update', {
      id: newId(),
      expectedVersion: 1,
      secrets: { token: PLANTED.updateToken },
    });
    expect(missing.status).toBe(404);
    const malformed = await rpc('connections.update', {
      id,
      expectedVersion: 'one',
      secrets: { token: PLANTED.updateToken },
    });
    expect(malformed.status).toBe(400);
    expect(await versionOf(id)).toBe(v);
  });

  it('create refused with each validation code holds no secret', async () => {
    const taken = await readConnection(ws.db, ids.bearer);
    const secrets = { token: PLANTED.createToken };
    const refusals: [Record<string, unknown>, string, unknown][] = [
      [{ connector: 'nope' }, 'VALIDATION', [{ path: 'connector', code: 'unknown_connector' }]],
      [
        { connector: 'slack', settings: {}, secrets: { webhookPath: PLANTED.createToken } },
        'VALIDATION',
        [{ path: 'connector', code: 'connector_off' }],
      ],
      [{ key: taken?.key }, 'VALIDATION', [{ path: 'key', code: 'key_taken' }]],
      [{ id: ids.bearer }, 'CONFLICT', undefined],
      [
        { settings: { baseUrl: 'https://169.254.169.254/', auth: 'bearer' } },
        'VALIDATION',
        [{ path: 'settings.baseUrl', code: 'host', message: 'ip_literal' }],
      ],
      [
        { secrets: { token: `${PLANTED.createToken}\r` } },
        'VALIDATION',
        [{ path: 'secrets.token', code: 'secret_invalid' }],
      ],
    ];
    for (const [over, code, issues] of refusals) {
      const input = { ...httpInput({ baseUrl: base(), auth: 'bearer' }, secrets), ...over };
      const res = await rpc('connections.create', input);
      expect(codeOf(res), JSON.stringify(over)).toBe(code);
      if (issues !== undefined) expect(issuesOf(res)).toMatchObject(issues as object[]);
    }
  });

  it('the store throws no secret in its messages', async () => {
    const input = httpInput({ baseUrl: base(), auth: 'bearer' }, {});
    await thrown('createConnection (secret_too_long)', () =>
      createConnection(
        ws.db,
        actor(),
        { ...input, secrets: { token: `${PLANTED.createToken}${'y'.repeat(4100)}` } },
        { features: ['connectors.http'] },
      ),
    );
    await thrown('createConnection (unknown_secret)', () =>
      createConnection(
        ws.db,
        actor(),
        { ...input, secrets: { bogus: PLANTED.createToken } },
        { features: ['connectors.http'] },
      ),
    );
    await thrown('updateConnection (secret_invalid)', async () =>
      updateConnection(ws.db, actor(), {
        id: ids.basic,
        expectedVersion: await versionOf(ids.basic),
        secrets: { username: `${PLANTED.username}:${PLANTED.password}` },
      }),
    );
    const row = await readConnection(ws.db, ids.bearer);
    if (!row?.secretBox) throw new Error('the bearer connection has no box');
    const box = row.secretBox;
    await thrown('openSecrets (another owner)', () => openSecrets(ws.tenantId, newId(), box));
    await thrown('openSecrets (another tenant)', () => openSecrets(newId(), ids.bearer, box));
    vi.stubEnv('TENANT_SECRETS_KEYS', '');
    try {
      await thrown('sealSecrets (no key)', () =>
        sealSecrets(ws.tenantId, ids.bearer, { token: PLANTED.createToken }),
      );
      await thrown('openSecrets (no key)', () => openSecrets(ws.tenantId, ids.bearer, box));
    } finally {
      vi.unstubAllEnvs();
    }
    // Positive control: the box does open for its own tenant and row.
    expect(openSecrets(ws.tenantId, ids.bearer, box)).toEqual({ token: PLANTED.updateToken });
  });

  it('a 500 thrown inside the handlers answers, logs and reports no secret', async () => {
    const broken = (where: 'check' | 'request'): Egress => ({
      check: (url, policy) => {
        if (where === 'check') {
          const error = new TypeError('forced failure inside the gate check');
          thrownInside.push(envelopeOf(error, 'kw2', FAKE_DSN));
          throw error;
        }
        return gate.check(url, policy);
      },
      request: async (req, policy) => {
        if (where === 'request') {
          const error = new TypeError('forced failure inside the gate request');
          thrownInside.push(envelopeOf(error, 'kw2', FAKE_DSN));
          throw error;
        }
        return gate.request(req, policy);
      },
    });
    const reportedBefore = reports.length;
    try {
      setEgressForTests(broken('request'));
      const test = await rpc('connections.test', { id: ids.basic });
      expect(test.status).toBe(500);
      setEgressForTests(broken('check'));
      const create = await rpc(
        'connections.create',
        httpInput({ baseUrl: base(), auth: 'bearer' }, { token: PLANTED.createToken }),
      );
      expect(create.status).toBe(500);
      const update = await rpc('connections.update', {
        id: ids.bearer,
        expectedVersion: await versionOf(ids.bearer),
        settings: { baseUrl: base(), auth: 'bearer' },
        secrets: { token: PLANTED.updateToken },
      });
      expect(update.status).toBe(500);
    } finally {
      setEgressForTests(gate);
    }
    expect(thrownInside.length).toBe(3);
    // Each 500 reached the app's error reporter (T08AS13), so its real payload is searched.
    expect(reports.length - reportedBefore).toBe(3);
  });

  it('remove answers no secret, and a removed connection is gone', async () => {
    const res = await rpc('connections.remove', { id: ids.header });
    expect(res.status).toBe(200);
    expect((await rpc('connections.remove', { id: ids.header })).status).toBe(404);
    expect((await rpc('connections.test', { id: ids.header })).status).toBe(404);
  });

  it('0 occurrences in every sink, each encoded form included', async () => {
    // Procedure answers (body and headers), VALIDATION data, thrown messages.
    expect(sinks.some((s) => s.where.startsWith('answer of connections.'))).toBe(true);
    expect(sinks.filter((s) => s.where.startsWith('thrown by')).length).toBe(7);
    expect(leaksIn(sinks), 'answers and thrown messages').toEqual([]);

    // Console output.
    expect(leaksIn(consoleLines.map((text) => ({ where: 'console', text }))), 'console').toEqual(
      [],
    );

    // The payload the error reporter sends: the envelopes of what the app handed it (each 500
    // of a procedure, since T08AS13), and of the errors thrown inside the handlers as built at
    // the throw.
    expect(thrownInside.length).toBeGreaterThan(0);
    expect(reports.length).toBeGreaterThanOrEqual(3);
    const payloads = [...reports, ...thrownInside].map((text) => ({ where: 'reporter', text }));
    expect(leaksIn(payloads), 'error reporter payload').toEqual([]);

    // The tenant's rows: audit details, outbox payloads, call records, connections (no box).
    const rows = await tenantRows();
    const count = (table: string) => rows.find((r) => r.table === table)?.rows ?? 0;
    expect(count('audit_log')).toBeGreaterThan(0);
    expect(count('outbox')).toBeGreaterThan(0);
    expect(count('connector_calls')).toBeGreaterThan(0);
    expect(count('integration_connections')).toBeGreaterThan(0);
    expect(leaksIn(rows), 'tenant rows').toEqual([]);
    const named = [
      ...(await column('audit_log', 'x.detail')).map((text) => ({ where: 'audit_log', text })),
      ...(await column('outbox', 'x.payload')).map((text) => ({ where: 'outbox', text })),
    ];
    expect(named.length).toBeGreaterThan(0);
    expect(leaksIn(named), 'audit_log.detail and outbox.payload').toEqual([]);

    // The files of the egress fake: every file of the folder, as written.
    const names = await readdir(fakeDir);
    expect(names.length).toBeGreaterThan(0);
    const files = await Promise.all(
      names.map(async (n) => ({
        where: `fake ${n}`,
        text: await readFile(join(fakeDir, n), 'utf8'),
      })),
    );
    expect(leaksIn(files), 'egress fake files').toEqual([]);

    // The searches themselves find what they look for (a search that never matches proves nothing).
    expect(found(`x${encodeURIComponent(PLANTED.updateToken)}x`)).toContain(
      'updateToken (url-encoded)',
    );
    expect(found(Buffer.from(PLANTED.password).toString('base64'))).toContain('password (base64)');
    expect(found(basicOf(PLANTED.username, PLANTED.updatePassword))).toContain('basic (update)');
  });
});
