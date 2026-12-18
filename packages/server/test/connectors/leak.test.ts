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
//
// Second look (T08AS16, owed review): a Slack connection plants a secret that goes into the URL
// path (its derived tail and each of its segments are searched too); the outside system also
// answers 500, 401, a redirect that repeats the header and more than the gate reads, and a host
// refuses the socket, so the gate fails with the secrets in flight; `callConnector` is called as
// a workflow would and what it returns is a sink. The forms searched now include hex and the
// base64 of any longer text that holds a value. The sinks now include everything written to
// stdout and stderr, every table of every other schema of the database, and the sealed boxes
// themselves (ciphertext shows no form of a value). Each sink is shown to be live by a value
// that must be found in it.
//
// TINB2S03: the two Meta connectors (`whatsapp_cloud`, `meta_messaging`) plant their tokens the
// same way; every operation is called as the inbox would, a Graph error answer echoes the token
// into the detail `callConnector` returns, and the byte answers of the media downloads are sinks.
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { type AddressInfo, createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { format } from 'node:util';
import type { JsonObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { unsafeDbEnv, withConn } from '@erp/db/testing';
import type { Egress } from '@erp/egress';
import { createTestEgress, startTestServer, type TestServer } from '@erp/egress/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeEgress, setEgressForTests } from '../../src/adapters/egress.ts';
import {
  boxOwner,
  callConnector,
  createConnection,
  openSecrets,
  readConnection,
  sealSecrets,
  updateConnection,
} from '../../src/connectors/index.ts';
import { envelopeOf } from '../../src/middleware/report.ts';
import { testApp } from '../../src/testing.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';
import { formsOf, foundIn, type Needle, rootsOf } from './needles.ts';

const API = 'api.example.com';
const PRIVATE = 'private.example.com';
/** Its socket goes to a server that closes every connection at once. */
const DOWN = 'down.example.com';
const SLACK = 'hooks.slack.com';
const GRAPH = 'graph.facebook.com';
const LOOKASIDE = 'lookaside.fbsbx.com';
const CDN = 'scontent.xx.fbcdn.net';
const FAKE_DSN = 'https://kw2public@sentry.example.test/4242';
const run = newId().replaceAll('-', '').slice(-12);
/** A second unique part, so no planted Slack segment is part of another planted value. */
const run2 = newId().replaceAll('-', '').slice(-12);
const slackPath = (tag: string) => `/services/T${tag}${run2}/B${tag}${run2}/kw2hook${tag}${run2}`;

/** The planted values; each holds characters that base64 and URL encoding change. */
const PLANTED = {
  createToken: `kw2-ctok-${run}/+=&?`,
  updateToken: `kw2-utok-${run}/+=&?`,
  headerKey: `kw2-hkey-${run}/+=&?`,
  username: `kw2-user-${run}+/`,
  password: `kw2-pass-${run}/+=&?`,
  updatePassword: `kw2-upass-${run}/+=`,
  refused: `kw2-refused-${run}/+=&?`,
  // Sent to an outside system that answers an error, a redirect, too much, or not at all.
  flightToken: `kw2-flight-${run}/+=&?`,
  // Never accepted: only ever part of an input the contract or the store refuses.
  malformed: `kw2-malformed-${run}/+=&?`,
  // A Slack webhook path: a secret that goes into the URL, not into a header.
  slackPath: slackPath('KWC'),
  slackUpdatePath: slackPath('KWU'),
  slackRefused: slackPath('KWR'),
  // The Meta connectors' tokens: sent only in an `authorization` header.
  waToken: `kw2-watok-${run}/+=&?`,
  pageToken: `kw2-pgtok-${run}/+=&?`,
};
/** The planted Slack paths, whose parts are secrets as well. */
const SLACK_PATHS = ['slackPath', 'slackUpdatePath', 'slackRefused'] as const;
const basicOf = (user: string, pass: string) =>
  Buffer.from(`${user}:${pass}`, 'utf8').toString('base64');

/** Every form of every planted value that would count as a leak. */
const NEEDLES: Needle[] = (() => {
  const out: Needle[] = [];
  for (const [name, value] of Object.entries(PLANTED)) {
    out.push(...formsOf(name, value));
    // The part before the special characters: a truncated or escaped copy still shows it.
    out.push({ label: `${name} (core)`, value: value.replace(/[/+=&?]+$/, '') });
  }
  for (const name of SLACK_PATHS) {
    // What the connector derives and the gate injects, and each segment on its own.
    const tail = PLANTED[name].slice('/services/'.length);
    out.push(...formsOf(`${name} (derived tail)`, tail));
    tail.split('/').forEach((segment, i) => {
      out.push(...formsOf(`${name} (segment ${i + 1})`, segment));
    });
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

/** The labels of the needles found in a text. */
const found = (text: string): string[] => foundIn(text, NEEDLES);

interface Sink {
  where: string;
  text: string;
}
/** Everything captured so far: answers, thrown messages, reports. */
const sinks: Sink[] = [];
/** Console lines written while the file ran. */
const consoleLines: string[] = [];
/** What was written straight to stdout and stderr while the file ran (a logger of its own). */
const streamWrites: string[] = [];
/** Envelopes the error reporter was handed, as it would send them to the fake DSN. */
const reports: string[] = [];
/** Errors the broken gates threw inside the handlers, as the reporter would send them. */
const thrownInside: string[] = [];

const leaksIn = (list: Sink[]) =>
  list.flatMap((s) => found(s.text).map((label) => `${s.where}: ${label}`));

const newApp = () =>
  testApp({
    reportError: (error, info) => {
      reports.push(envelopeOf(error, info.requestId, FAKE_DSN));
    },
  });
/** Replaced once, when Slack is turned on: an app keeps a tenant's feature keys for a while. */
let app = newApp();
let ws: Workspace;
let server: TestServer;
let resetServer: Server;
let gate: Egress;
let fakeDir: string;
const actor = () => ({ userId: ws.members.admin.userId, staffId: null, requestId: `kw2-${run}` });

interface Answer {
  status: number;
  data: unknown;
}

/** Calls a procedure as the workspace's administrator and keeps the whole answer as a sink. */
async function rpc(procedure: string, input?: unknown, rawBody?: string): Promise<Answer> {
  const res = await app.fetch(
    new Request(`https://${ws.host}/api/rpc/${procedure.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${ws.host}`,
        'content-type': 'application/json',
        cookie: ws.members.admin.session.cookie,
      },
      body: rawBody ?? JSON.stringify({ json: input }),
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

interface ScannedTable {
  table: string;
  rows: number;
  /** The rows (lower case) that hold one of the roots: the only ones a needle can be in. */
  suspects: string[];
  control: number;
}

/** SQLSTATEs of a relation, or its schema, dropped by another file after it was listed. */
const GONE = new Set(['42P01', '3F000']);

/**
 * Every table of every schema but `tenant` (the platform's, sign-in's, the staff's), all rows:
 * how many rows each holds, the text of the rows that hold one of `roots`, and how many hold
 * one of `control` (both in lower case).
 *
 * Read as the local superuser (TFX1S05): other files of the run plant tables that the migrator
 * may not read (the isolation probe's `tenant_selftest.owned`, owned by a scratch role), and the
 * superuser reads every row of every table, whoever owns it and whatever its policy. A table
 * another file drops between the listing and its read is no longer there to hold anything; it
 * is passed over only once the catalog no longer has its oid.
 */
async function otherSchemas(roots: string[], control: string[]): Promise<ScannedTable[]> {
  const scanned = new Set<string>();
  // `withConn('client', ...)` connects with the CLIENT_* URLs, here the superuser's.
  for (const [name, value] of Object.entries(unsafeDbEnv('superuser'))) vi.stubEnv(name, value);
  const scan = (target: 'platform' | 'tenant') =>
    withConn('client', target, async (c) => {
      const [db] = await c.query('select current_database()::text as name');
      // One database holds both, unless the test environment is the split one.
      if (scanned.has(String(db?.name))) return [];
      scanned.add(String(db?.name));
      const [who] = await c.query('select current_setting($1)::text as superuser', [
        'is_superuser',
      ]);
      expect(who?.superuser, 'the scan reads as the superuser').toBe('on');
      const tables = await c.query(
        `select n.nspname::text as schema, c.relname::text as name, c.oid::int8::text as oid
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where c.relkind in ('r', 'p') and n.nspname <> 'tenant'
            and n.nspname !~ '^pg_' and n.nspname <> 'information_schema'
          order by 1, 2`,
      );
      const out: ScannedTable[] = [];
      for (const t of tables) {
        const read = c.query(
          `select count(*)::int as rows,
                  coalesce(array_agg(y.s) filter (where exists (
                    select 1 from unnest($1::text[]) as n where strpos(y.s, n) > 0)), '{}') as suspects,
                  count(*) filter (where exists (
                    select 1 from unnest($2::text[]) as n where strpos(y.s, n) > 0))::int as control
             from "${String(t.schema)}"."${String(t.name)}" x
            cross join lateral (select lower(x::text) as s offset 0) y`,
          [roots, control],
        );
        const [row] = await read.catch(async (error: { code?: string }) => {
          if (!GONE.has(error?.code ?? '')) throw error;
          const [still] = await c.query(
            'select exists (select 1 from pg_class where oid = $1::oid) as there',
            [t.oid],
          );
          if (still?.there !== false) throw error;
          return [];
        });
        if (!row) continue;
        out.push({
          table: `${String(db?.name)}: ${String(t.schema)}.${String(t.name)}`,
          rows: Number(row?.rows),
          suspects: (row?.suspects ?? []) as string[],
          control: Number(row?.control),
        });
      }
      return out;
    });
  try {
    return [...(await scan('platform')), ...(await scan('tenant'))];
  } finally {
    vi.unstubAllEnvs();
  }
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
/** A line that is written to each log sink at the end: found there, the capture is live. */
const CANARY = `kw2-canary-${run}`;
const FEATURES = ['connectors.core', 'connectors.http', 'connectors.slack'];
/** The gate with the Slack host at a private address. */
let slackPrivateGate: Egress;

beforeAll(async () => {
  for (const method of CONSOLE_METHODS) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      consoleLines.push(`${method}: ${format(...args)}`);
    });
  }
  for (const stream of [process.stdout, process.stderr]) {
    const write = stream.write.bind(stream) as (...args: unknown[]) => boolean;
    vi.spyOn(stream, 'write').mockImplementation(((chunk: unknown, ...rest: unknown[]) => {
      const text = typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString();
      streamWrites.push(text);
      // The canary is kept out of the run's own output.
      return text.includes(CANARY) ? true : write(chunk, ...rest);
    }) as never);
  }
  // The echo server: every request header comes back in the body and in response headers. The
  // last segment of the path chooses an answer that makes the gate or the call fail or stop.
  server = await startTestServer((req) => {
    const authorization = req.headers.authorization ?? '';
    const headers = {
      'content-type': 'application/json',
      'x-echo-authorization': authorization,
      'x-echo-key': req.headers['x-api-key'] ?? '',
      'x-echo-url': req.url,
    };
    const body = JSON.stringify({ echoed: req.headers, url: req.url });
    switch (req.path.split('/').at(-1)) {
      case 'fail500':
        return { status: 500, headers, body };
      case 'graph400':
        // A Graph error that repeats the header in each field the detail reads.
        return {
          status: 400,
          headers: { ...headers, 'x-business-use-case-usage': authorization },
          body: JSON.stringify({
            error: {
              code: 190,
              error_subcode: 460,
              type: `OAuthException ${authorization}`,
              message: authorization,
              fbtrace_id: authorization,
            },
          }),
        };
      case 'unauthorized':
        return {
          status: 401,
          headers: { ...headers, 'www-authenticate': `Bearer error="${authorization}"` },
          body,
        };
      case 'redirect':
        return {
          status: 302,
          headers: {
            ...headers,
            location: `/v1/next/${encodeURIComponent(authorization)}?authorization=${encodeURIComponent(authorization)}`,
          },
          body,
        };
      case 'big':
        // More than the gate reads (1 MB), every line of it the echo.
        return {
          status: 200,
          headers,
          body: `${body}\n`.repeat(Math.ceil(1_200_000 / body.length)),
        };
      default:
        return { status: 200, headers, body };
    }
  });
  // A server that closes every connection as it arrives: the call fails while connecting.
  resetServer = createServer((socket) => socket.destroy());
  await new Promise<void>((resolve) => resetServer.listen(0, '127.0.0.1', resolve));
  const resetPort = (resetServer.address() as AddressInfo).port;
  const toServer = { address: '127.0.0.1', port: server.port };
  gate = createTestEgress({
    resolve: {
      [API]: ['127.0.0.1'],
      [PRIVATE]: ['10.0.0.7'],
      [DOWN]: ['127.0.0.1'],
      [SLACK]: ['127.0.0.1'],
      [GRAPH]: ['127.0.0.1'],
      [LOOKASIDE]: ['127.0.0.1'],
      [CDN]: ['127.0.0.1'],
    },
    allowAddresses: ['127.0.0.1'],
    connect: {
      [API]: toServer,
      [PRIVATE]: toServer,
      [DOWN]: { address: '127.0.0.1', port: resetPort },
      [SLACK]: toServer,
      [GRAPH]: toServer,
      [LOOKASIDE]: toServer,
      [CDN]: toServer,
    },
  });
  slackPrivateGate = createTestEgress({
    resolve: { [SLACK]: ['10.0.0.8'] },
    connect: { [SLACK]: toServer },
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
  await new Promise<void>((resolve) =>
    resetServer ? resetServer.close(() => resolve()) : resolve(),
  );
  if (fakeDir) await rm(fakeDir, { recursive: true, force: true });
});

describe('KW2 secret leakage', () => {
  const ids = { bearer: '', basic: '', header: '', refused: '' };
  /** Connections whose outside system fails, redirects, answers too much or refuses the socket. */
  const flight = { fail500: '', unauthorized: '', redirect: '', big: '', down: '' };
  const slack = { id: '' };
  /** The Meta connections (TINB2S03). */
  const meta = { whatsapp: '', page: '' };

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
      [
        { secrets: { token: `${PLANTED.createToken}${'x'.repeat(4096)}` } },
        'VALIDATION',
        [{ path: 'secrets.token', code: 'secret_too_long' }],
      ],
      [
        { secrets: { apiKey: PLANTED.createToken } },
        'VALIDATION',
        [{ path: 'secrets.apiKey', code: 'unknown_secret' }],
      ],
      [
        { settings: { baseUrl: base(), auth: 'bearer', token: PLANTED.createToken } },
        'VALIDATION',
        [{ path: 'settings.token', code: 'invalid_setting' }],
      ],
    ];
    for (const [over, code, issues] of refusals) {
      const input = { ...httpInput({ baseUrl: base(), auth: 'bearer' }, secrets), ...over };
      const res = await rpc('connections.create', input);
      expect(codeOf(res), JSON.stringify(over).slice(0, 80)).toBe(code);
      if (issues !== undefined) expect(issuesOf(res)).toMatchObject(issues as object[]);
    }
    // Without the master keys nothing can be sealed, so nothing is stored.
    vi.stubEnv('TENANT_SECRETS_KEYS', '');
    try {
      const unsealed = httpInput({ baseUrl: base(), auth: 'bearer' }, secrets);
      const res = await rpc('connections.create', unsealed);
      expect(issuesOf(res)).toEqual([{ path: 'secrets', code: 'secrets_unavailable' }]);
      expect(await readConnection(ws.db, unsealed.id)).toBeNull();
    } finally {
      vi.unstubAllEnvs();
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
    // The owner the store sealed for: the row and where its secrets go (`boxOwner`).
    const owner = boxOwner(row);
    const elsewhere = boxOwner({ ...row, host: `elsewhere.${row.host}` });
    await thrown('openSecrets (another owner)', () => openSecrets(ws.tenantId, newId(), box));
    await thrown('openSecrets (the row id alone)', () => openSecrets(ws.tenantId, row.id, box));
    await thrown('openSecrets (another host)', () => openSecrets(ws.tenantId, elsewhere, box));
    await thrown('openSecrets (another tenant)', () => openSecrets(newId(), owner, box));
    vi.stubEnv('TENANT_SECRETS_KEYS', '');
    try {
      await thrown('sealSecrets (no key)', () =>
        sealSecrets(ws.tenantId, owner, { token: PLANTED.createToken }),
      );
      await thrown('openSecrets (no key)', () => openSecrets(ws.tenantId, owner, box));
    } finally {
      vi.unstubAllEnvs();
    }
    // Positive control: the box does open for its own tenant and row.
    expect(openSecrets(ws.tenantId, owner, box)).toEqual({ token: PLANTED.updateToken });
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

  it('an outside system that fails, redirects, answers too much or refuses the socket gives no secret back', async () => {
    const mode = (baseUrl: string) =>
      created(httpInput({ baseUrl, auth: 'bearer' }, { token: PLANTED.flightToken }));
    flight.fail500 = await mode(`${base()}/fail500`);
    flight.unauthorized = await mode(`${base()}/unauthorized`);
    flight.redirect = await mode(`${base()}/redirect`);
    flight.big = await mode(`${base()}/big`);
    flight.down = await mode(base(DOWN));
    server.requests.length = 0;
    const before = server.connections;
    const outcome = async (id: string) => (await rpc('connections.test', { id })).data;
    expect(await outcome(flight.fail500)).toMatchObject({
      ok: false,
      status: 500,
      code: 'http_500',
    });
    expect(await outcome(flight.unauthorized)).toMatchObject({ ok: true, status: 401 });
    // Not followed: the answer of the first hop is the answer.
    expect(await outcome(flight.redirect)).toMatchObject({ ok: true, status: 302 });
    expect(await outcome(flight.big)).toMatchObject({ ok: false, code: 'response_too_large' });
    expect(await outcome(flight.down)).toMatchObject({ ok: false, code: 'connect_failed' });
    // Positive control: the token was in flight on each call that reached the server.
    expect(server.requests.map((r) => r.headers.authorization)).toEqual(
      Array(4).fill(`Bearer ${PLANTED.flightToken}`),
    );
    expect(server.connections - before).toBe(4);

    // A disabled connection is not called.
    const disabled = await rpc('connections.update', {
      id: flight.down,
      expectedVersion: await versionOf(flight.down),
      status: 'disabled',
    });
    expect(disabled.status, JSON.stringify(disabled.data)).toBe(200);
    expect(await outcome(flight.down)).toMatchObject({ ok: false, code: 'connection_disabled' });

    const codes: (string | null)[] = [];
    for (const id of Object.values(flight)) {
      const calls = await rpc('connections.calls', { id });
      const items = (calls.data as { items: { code: string | null }[] }).items;
      expect(items.length).toBe(1);
      codes.push(items[0]?.code ?? null);
    }
    expect(codes).toEqual(['http_500', 'http_401', null, 'response_too_large', 'connect_failed']);
    expect((await rpc('connections.list')).status).toBe(200);
  });

  it('a Slack webhook path, a secret that goes into the URL, shows in no answer and no record', async () => {
    await grant(ws.tenantId, { 'connectors.slack': true });
    app = newApp();
    const input = (webhookPath: string) => ({
      id: newId(),
      key: `kw2_${newId().replaceAll('-', '').slice(-12)}`,
      name: 'Leak probe, Slack',
      connector: 'slack',
      settings: {},
      secrets: { webhookPath },
    });
    // Refused: a path the connector does not take, and a name it does not have.
    const bad = await rpc('connections.create', input(`${PLANTED.slackRefused}?x=1`));
    expect(issuesOf(bad)).toEqual([{ path: 'secrets.webhookPath', code: 'secret_invalid' }]);
    const wrongName = await rpc('connections.create', {
      ...input(PLANTED.slackPath),
      secrets: { token: PLANTED.slackRefused },
    });
    expect(issuesOf(wrongName)).toEqual([{ path: 'secrets.token', code: 'unknown_secret' }]);

    slack.id = await created(input(PLANTED.slackPath));
    const test = async () => (await rpc('connections.test', { id: slack.id })).data;
    server.requests.length = 0;
    expect(await test()).toMatchObject({ ok: true, status: 200 });
    const updated = await rpc('connections.update', {
      id: slack.id,
      expectedVersion: await versionOf(slack.id),
      secrets: { webhookPath: PLANTED.slackUpdatePath },
    });
    expect(updated.status, JSON.stringify(updated.data)).toBe(200);
    const badUpdate = await rpc('connections.update', {
      id: slack.id,
      expectedVersion: await versionOf(slack.id),
      secrets: { webhookPath: `${PLANTED.slackRefused}/../x` },
    });
    expect(issuesOf(badUpdate)).toEqual([{ path: 'secrets.webhookPath', code: 'secret_invalid' }]);
    expect(await test()).toMatchObject({ ok: true, status: 200 });
    // Positive control: the gate put each path into the URL it called, and the server echoed it.
    expect(server.requests.map((r) => r.path)).toEqual([
      PLANTED.slackPath,
      PLANTED.slackUpdatePath,
    ]);

    // Refused by the gate: the record of the refusal is made from the URL with its placeholder.
    setEgressForTests(slackPrivateGate);
    try {
      const before = server.connections;
      expect(await test()).toMatchObject({ ok: false, code: 'address_not_public' });
      expect(server.connections).toBe(before);
    } finally {
      setEgressForTests(gate);
    }
    // Through the file fake.
    setEgressForTests(null);
    vi.stubEnv('FAKE_EGRESS_DIR', fakeDir);
    try {
      expect(await test()).toMatchObject({ ok: true, status: 200 });
    } finally {
      vi.unstubAllEnvs();
      setEgressForTests(gate);
    }
    const written = (await readFakeEgress(fakeDir)).at(-1);
    expect(written?.request.url).toBe(`https://${SLACK}/services/{{secret:webhookTail}}`);
    expect(written?.request.secretNames).toEqual(['webhookPath', 'webhookTail']);

    const calls = await rpc('connections.calls', { id: slack.id });
    const items = (calls.data as { items: { path: string; code: string | null }[] }).items;
    expect(items.map((c) => c.path)).toEqual(Array(4).fill('/services/{{secret:webhookTail}}'));
    expect(items.map((c) => c.code)).toEqual([null, 'address_not_public', null, null]);
    const types = await rpc('connections.types');
    const slackType = (types.data as { types: { key: string; enabled: boolean }[] }).types.find(
      (t) => t.key === 'slack',
    );
    expect(slackType?.enabled).toBe(true);
    const list = await rpc('connections.list');
    const listed = (list.data as { items: { id: string; secrets: unknown }[] }).items;
    expect(listed.find((c) => c.id === slack.id)?.secrets).toEqual([
      { name: 'webhookPath', set: true },
    ]);
  });

  it('what a workflow call would keep of an answer that echoes the request holds no secret', async () => {
    // Everything of the echo that a step could declare: single values and the whole answer.
    const declared = [
      { name: 'authorization', pointer: '/echoed/authorization', type: 'text' },
      { name: 'key', pointer: '/echoed/x-api-key', type: 'text' },
      { name: 'url', pointer: '/url', type: 'text' },
      { name: 'all', pointer: '', type: 'text' },
    ];
    const call = async (
      connectionId: string,
      operation = 'request',
      input: Record<string, string> = { method: 'GET' },
    ) => {
      const result = await callConnector(ws.db, actor(), {
        connectionId,
        operation,
        input,
        declared,
        source: 'workflow',
        features: FEATURES,
      });
      sinks.push({ where: `result of callConnector (${operation})`, text: JSON.stringify(result) });
      return result;
    };
    server.requests.length = 0;
    expect(await call(ids.bearer)).toMatchObject({
      ok: true,
      status: 200,
      output: { authorization: 'Bearer [secret]' },
    });
    expect(await call(ids.basic)).toMatchObject({
      ok: true,
      output: { authorization: 'Basic [secret]' },
    });
    expect(await call(ids.header)).toMatchObject({ ok: true, output: { key: '[secret]' } });
    expect(await call(slack.id, 'post_message', { text: 'KW2' })).toMatchObject({
      ok: true,
      status: 200,
    });
    expect(await call(flight.redirect)).toMatchObject({
      ok: true,
      status: 302,
      output: { authorization: 'Bearer [secret]' },
    });
    expect(await call(flight.fail500)).toMatchObject({ ok: false, code: 'http_500' });
    expect(await call(flight.unauthorized)).toMatchObject({ ok: false, code: 'http_401' });
    expect(await call(flight.big)).toMatchObject({ ok: false, code: 'response_too_large' });
    // Positive control: each value was sent, so each answer above did hold it before the gate
    // cleaned it.
    expect(server.requests.map((r) => r.headers.authorization)).toEqual([
      `Bearer ${PLANTED.updateToken}`,
      `Basic ${basicOf(PLANTED.username, PLANTED.updatePassword)}`,
      undefined,
      undefined,
      ...Array(4).fill(`Bearer ${PLANTED.flightToken}`),
    ]);
    expect(server.requests[2]?.headers['x-api-key']).toBe(PLANTED.headerKey);
    expect(server.requests[3]?.path).toBe(PLANTED.slackUpdatePath);
  });

  it('an input the contract refuses, and a base URL with a password, are answered without the value', async () => {
    const v = await versionOf(ids.bearer);
    const good = () => httpInput({ baseUrl: base(), auth: 'bearer' }, {});
    const wrong: [string, unknown][] = [
      ['connections.create', { ...good(), secrets: { token: [PLANTED.malformed] } }],
      ['connections.create', { ...good(), secrets: { token: { value: PLANTED.malformed } } }],
      ['connections.create', { ...good(), secrets: PLANTED.malformed }],
      [
        'connections.update',
        { id: ids.bearer, expectedVersion: v, secrets: { token: [PLANTED.malformed] } },
      ],
      ['connections.update', { id: ids.bearer, expectedVersion: v, secrets: [PLANTED.malformed] }],
    ];
    for (const [procedure, input] of wrong) {
      const res = await rpc(procedure, input);
      expect(res.status, `${procedure}: ${JSON.stringify(res.data)}`).toBe(400);
    }
    // A body that is not JSON, cut off inside the value.
    const cut = JSON.stringify({ json: { ...good(), secrets: { token: PLANTED.malformed } } });
    const broken = await rpc('connections.create', undefined, cut.slice(0, cut.length - 12));
    expect(broken.status).toBe(400);

    // A password in the base URL is a credential too: refused, and not repeated.
    const withPassword = `https://kw2user:${encodeURIComponent(PLANTED.malformed)}@${API}/v1`;
    const refusal = [{ path: 'settings.baseUrl', code: 'invalid_setting' }];
    const create = await rpc(
      'connections.create',
      httpInput({ baseUrl: withPassword, auth: 'none' }, {}),
    );
    expect(issuesOf(create)).toEqual(refusal);
    const update = await rpc('connections.update', {
      id: ids.bearer,
      expectedVersion: v,
      settings: { baseUrl: withPassword, auth: 'bearer' },
      secrets: { token: PLANTED.updateToken },
    });
    expect(issuesOf(update)).toEqual(refusal);
    expect(await versionOf(ids.bearer)).toBe(v);
  });

  it('remove answers no secret, and a removed connection is gone', async () => {
    const res = await rpc('connections.remove', { id: ids.header });
    expect(res.status).toBe(200);
    expect((await rpc('connections.remove', { id: ids.header })).status).toBe(404);
    expect((await rpc('connections.test', { id: ids.header })).status).toBe(404);
  });

  it('the Meta connectors send their tokens in a header only, and no answer, detail or byte answer gives one back', async () => {
    await grant(ws.tenantId, { 'inbox.whatsapp': true, 'inbox.meta': true });
    app = newApp();
    const metaInput = (
      connector: string,
      settings: Record<string, string>,
      secrets: Record<string, string>,
    ) => ({
      id: newId(),
      key: `kw2_${newId().replaceAll('-', '').slice(-12)}`,
      name: 'Leak probe, Meta',
      connector,
      settings,
      secrets,
    });
    const waSettings = { phoneNumberId: '106540352242922', businessAccountId: '102290129340398' };
    // Refused: a token with a space, which Meta never issues; the value is not repeated.
    const bad = await rpc(
      'connections.create',
      metaInput('whatsapp_cloud', waSettings, { accessToken: `${PLANTED.malformed} x` }),
    );
    expect(issuesOf(bad)).toEqual([{ path: 'secrets.accessToken', code: 'secret_invalid' }]);
    meta.whatsapp = await created(
      metaInput('whatsapp_cloud', waSettings, { accessToken: PLANTED.waToken }),
    );
    meta.page = await created(
      metaInput(
        'meta_messaging',
        { pageId: '104512345678901' },
        { pageAccessToken: PLANTED.pageToken },
      ),
    );
    server.requests.length = 0;
    for (const id of [meta.whatsapp, meta.page]) {
      const tested = await rpc('connections.test', { id });
      expect(tested.data, JSON.stringify(tested.data)).toMatchObject({ ok: true, status: 200 });
    }

    const metaCall = async (connectionId: string, operation: string, input: JsonObject) => {
      const result = await callConnector(ws.db, actor(), {
        connectionId,
        operation,
        input,
        source: 'inbox',
        features: [...FEATURES, 'inbox.whatsapp', 'inbox.meta'],
      });
      sinks.push({ where: `result of a Meta call (${operation})`, text: JSON.stringify(result) });
      if (result.ok && result.body !== undefined) {
        const bytes = Buffer.from(result.body);
        sinks.push({ where: `bytes of a Meta call (${operation})`, text: bytes.toString('utf8') });
        sinks.push({
          where: `bytes of a Meta call (${operation})`,
          text: bytes.toString('latin1'),
        });
      }
      return result;
    };
    const wa = (operation: string, input: JsonObject = {}) =>
      metaCall(meta.whatsapp, operation, input);
    const page = (operation: string, input: JsonObject = {}) =>
      metaCall(meta.page, operation, input);
    const message = {
      messaging_product: 'whatsapp',
      to: '+15550001111',
      type: 'text',
      text: { body: 'KW2' },
    };
    expect(await wa('send_message', { message })).toMatchObject({ ok: true, status: 200 });
    expect(await wa('mark_read', { messageId: 'wamid.KW2' })).toMatchObject({ ok: true });
    expect(await wa('media_info', { mediaId: 'graph400' })).toMatchObject({
      ok: false,
      code: 'http_400',
      detail: {
        code: 190,
        error_subcode: 460,
        type: 'OAuthException Bearer [secret]',
        usage: 'Bearer [secret]',
      },
    });
    expect(await wa('templates_list')).toMatchObject({ ok: true });
    expect(await wa('account_check')).toMatchObject({ ok: true });
    const waBytes = await wa('media_download', {
      url: `https://${LOOKASIDE}/whatsapp_business/attachments/?mid=kw2`,
    });
    expect(waBytes).toMatchObject({ ok: true, contentType: 'application/json' });
    // Positive control: the echo of the header came back in the bytes, cleaned.
    expect(Buffer.from((waBytes.ok && waBytes.body) || []).toString()).toContain('Bearer [secret]');
    expect(
      await page('send_message', {
        recipientId: '6543210987654321',
        message: { text: 'KW2' },
        humanAgent: true,
      }),
    ).toMatchObject({ ok: true });
    expect(
      await page('user_profile', { userId: '6543210987654321', platform: 'instagram' }),
    ).toMatchObject({ ok: true });
    expect(await page('account_check')).toMatchObject({ ok: true });
    expect(
      await page('media_download', { url: `https://${CDN}/v/t1/kw2.jpg?oh=00_kw2&oe=1` }),
    ).toMatchObject({ ok: true });

    // Positive control: each token was sent, in the header only, and never to the CDN link.
    const waAuth = `Bearer ${PLANTED.waToken}`;
    const pageAuth = `Bearer ${PLANTED.pageToken}`;
    expect(server.requests.map((r) => [r.headers.host, r.headers.authorization])).toEqual([
      [GRAPH, waAuth],
      [GRAPH, pageAuth],
      ...Array(5).fill([GRAPH, waAuth]),
      [LOOKASIDE, waAuth],
      ...Array(3).fill([GRAPH, pageAuth]),
      [CDN, undefined],
    ]);
    for (const got of server.requests) {
      expect(foundIn(got.url, NEEDLES), got.url).toEqual([]);
    }
    for (const id of [meta.whatsapp, meta.page]) {
      const calls = await rpc('connections.calls', { id });
      const items = (calls.data as { items: { path: string }[] }).items;
      expect(items.length).toBeGreaterThan(0);
      for (const item of items) expect(item.path).not.toContain('?');
    }
  });

  it('0 occurrences in every sink, each encoded form included', async () => {
    // Procedure answers (body and headers), VALIDATION data, thrown messages.
    expect(sinks.some((s) => s.where.startsWith('answer of connections.'))).toBe(true);
    expect(sinks.filter((s) => s.where.startsWith('thrown by')).length).toBe(9);
    expect(sinks.filter((s) => s.where.startsWith('result of callConnector')).length).toBe(8);
    expect(sinks.filter((s) => s.where.startsWith('result of a Meta call')).length).toBe(10);
    expect(sinks.filter((s) => s.where.startsWith('bytes of a Meta call')).length).toBe(4);
    expect(leaksIn(sinks), 'answers, thrown messages and results of calls').toEqual([]);

    // Console output, and what was written straight to stdout and stderr. The canary first:
    // found in each, the captures were still in place when the file ended.
    console.error(CANARY);
    process.stdout.write(`${CANARY}\n`);
    process.stderr.write(`${CANARY}\n`);
    expect(consoleLines.filter((line) => line.includes(CANARY))).toHaveLength(1);
    expect(streamWrites.filter((text) => text.includes(CANARY))).toHaveLength(2);
    expect(leaksIn(consoleLines.map((text) => ({ where: 'console', text }))), 'console').toEqual(
      [],
    );
    expect(
      leaksIn(streamWrites.map((text) => ({ where: 'stdout or stderr', text }))),
      'stdout and stderr',
    ).toEqual([]);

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
    // The rows read are the rows written: what is known to be in each table is found there.
    const textOf = (table: string) => rows.find((r) => r.table === table)?.text ?? '';
    const bearerKey = (await readConnection(ws.db, ids.bearer))?.key ?? 'no such connection';
    expect(textOf('integration_connections')).toContain(bearerKey);
    expect(textOf('audit_log')).toContain(bearerKey);
    expect(textOf('outbox')).toContain(ids.bearer);
    expect(textOf('connector_calls')).toContain(ids.bearer);
    expect(textOf('connector_calls')).toContain('/services/{{secret:webhookTail}}');
    expect(textOf('connector_calls')).toContain('/whatsapp_business/attachments/');
    const named = [
      ...(await column('audit_log', 'x.detail')).map((text) => ({ where: 'audit_log', text })),
      ...(await column('outbox', 'x.payload')).map((text) => ({ where: 'outbox', text })),
    ];
    expect(named.length).toBeGreaterThan(0);
    expect(leaksIn(named), 'audit_log.detail and outbox.payload').toEqual([]);

    // The sealed boxes themselves: ciphertext shows no form of a value (a box that only encoded
    // its values, in base64 or hex, would).
    const boxes = (await column('integration_connections', 'x.secret_box')).filter((box) =>
      box.includes('"kid"'),
    );
    expect(boxes.length).toBe(11);
    expect(leaksIn(boxes.map((text) => ({ where: 'secret_box', text }))), 'sealed boxes').toEqual(
      [],
    );

    // Every other schema of the database (the platform's tables, sign-in, the staff's), all
    // rows. The database looks for the few roots every needle holds (the two unique parts of
    // the planted values, plain, in hex and inside base64); the rows it finds are searched with
    // every needle here. The same search finds the workspace's id in the platform's tenants.
    const roots = [...rootsOf(run), ...rootsOf(run2)];
    const uncovered = NEEDLES.filter(
      (n) => !roots.some((root) => n.value.toLowerCase().includes(root)),
    );
    expect(
      uncovered.map((n) => n.label),
      'needles that hold no root',
    ).toEqual([]);
    const elsewhere = await otherSchemas(roots, [ws.tenantId.toLowerCase()]);
    expect(elsewhere.length).toBeGreaterThan(10);
    expect(elsewhere.filter((t) => t.rows > 0).length).toBeGreaterThan(5);
    const suspects = elsewhere.flatMap((t) => t.suspects.map((text) => ({ where: t.table, text })));
    expect(leaksIn(suspects), 'tables outside the tenant schema').toEqual([]);
    expect(
      elsewhere.filter((t) => t.table.endsWith(' platform.tenants')).map((t) => t.control),
    ).toContain(1);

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
    expect(found(Buffer.from(PLANTED.headerKey).toString('hex').toUpperCase())).toContain(
      'headerKey (hex)',
    );
    expect(found(`/services/${PLANTED.slackPath.split('/').at(-1)}`)).toContain(
      'slackPath (segment 3) (plain)',
    );
    // A value inside a longer text that was then encoded, at each of the three positions.
    for (const before of ['', 'a', 'ab', 'abc', '{"token":"']) {
      for (const encoding of ['base64', 'base64url'] as const) {
        const text = Buffer.from(`${before}${PLANTED.createToken}"}`).toString(encoding);
        expect(found(text).join(), `${encoding} after ${before.length} bytes`).toContain(
          'createToken (inside',
        );
      }
    }
    expect(found(basicOf(PLANTED.username, 'another password'))).toContain(
      'username (inside base64, position 0)',
    );
    expect(found(basicOf('someone', PLANTED.password)).join()).toContain('password (inside base64');
  });
});
