// K1 cases 2, 3 and 10 of docs/design/part-08.md section 5, written apart from the procedures
// (T08AS16). Case 2: a secret planted in A's connections appears in nothing B can read (B's
// answers of every `connections.*` procedure, body and headers, and every row of B's tenant
// tables). Case 3: A's secret box copied by the migrator into B's connection and into a second
// connection of A does not open there (`secrets_unavailable`) and no request reaches the test
// server; A's own connection still calls out. Case 10: a connection whose base URL names an IP
// literal, the cloud metadata address, `localhost`, `metadata.google.internal`, a single-label
// name (these three refused before any lookup, T08AS13), a name that resolves to 127.0.0.1 or a
// name that resolves to a public and a private address makes no connection (the test server
// counts none), whether added through `connections.create` or written by the migrator; the same
// name with the loopback address allowed does reach the server.
import './faults.ts';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { Egress } from '@erp/egress';
import { createTestEgress, startTestServer, type TestServer } from '@erp/egress/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { sealSecrets } from '../../src/connectors/index.ts';
import { testApp } from '../../src/testing.ts';
import { createWorld, type Tenant, type World } from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

const app = testApp();
let w: World;
let server: TestServer;
const run = newId().replaceAll('-', '').slice(-12);

interface Answer {
  status: number;
  data: unknown;
  /** Status line, headers and body as received. */
  raw: string;
}

/** Calls a procedure as the owner of a tenant on its host; keeps the whole answer. */
async function as(t: Tenant, procedure: string, input?: unknown): Promise<Answer> {
  const res = await app.fetch(
    new Request(`https://${t.ids.host}/api/rpc/${procedure.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${t.ids.host}`,
        'content-type': 'application/json',
        cookie: t.owner.cookie,
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const text = await res.text();
  const headers = [...res.headers].map(([n, v]) => `${n}: ${v}`).join('\n');
  const body = text ? (JSON.parse(text) as { json?: unknown }) : {};
  return { status: res.status, data: body.json, raw: `${res.status}\n${headers}\n${text}` };
}

const issuesOf = (a: Answer) =>
  ((a.data as { data?: { issues?: unknown[] } }).data?.issues ?? []) as unknown[];
const apiHost = (t: Tenant) => `api.${t.sentinel}.example.test`;
const key = (prefix: string) => `${prefix}_${newId().replaceAll('-', '').slice(-12)}`;

/** The leak search of KW2: each planted value, its base64, base64url and URL-encoded forms. */
function needlesOf(values: Record<string, string>): { label: string; value: string }[] {
  return Object.entries(values).flatMap(([name, value]) => [
    { label: `${name} (plain)`, value },
    { label: `${name} (base64)`, value: Buffer.from(value).toString('base64') },
    { label: `${name} (base64url)`, value: Buffer.from(value).toString('base64url') },
    { label: `${name} (url-encoded)`, value: encodeURIComponent(value) },
  ]);
}
function leaks(
  texts: { where: string; text: string }[],
  needles: { label: string; value: string }[],
) {
  return texts.flatMap(({ where, text }) =>
    needles
      .filter((n) => text.toLowerCase().includes(n.value.toLowerCase()))
      .map((n) => `${where}: ${n.label}`),
  );
}

/** Runs statements as the migrator inside one tenant's transaction. */
async function asMigrator<T>(
  tenantId: string,
  fn: (q: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>) => Promise<T>,
): Promise<T> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const out = await fn((sql, params) => c.query(sql, params));
    await c.query('commit');
    return out;
  });
}

/** Every row of every tenant table of a tenant, as that tenant's rows can be read. */
async function rowsOf(t: Tenant): Promise<{ where: string; text: string }[]> {
  return asMigrator(t.ids.tenantId, async (q) => {
    const tables = await q(
      `select c.relname::text as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'tenant' and c.relkind in ('r', 'p') order by 1`,
    );
    const out: { where: string; text: string }[] = [];
    for (const { name } of tables) {
      const rows = await q(
        `select x::text as t from tenant."${String(name)}" x where x.tenant_id = $1::uuid`,
        [t.ids.tenantId],
      );
      out.push({
        where: `B's tenant.${String(name)}`,
        text: rows.map((r) => String(r.t)).join('\n'),
      });
    }
    return out;
  });
}

/** A gate that sends every listed name to the test server; loopback allowed only when asked. */
function gateFor(resolve: Record<string, string[]>, allowLoopback: boolean): Egress {
  const target = { address: '127.0.0.1', port: server.port };
  return createTestEgress({
    resolve,
    connect: Object.fromEntries(Object.keys(resolve).map((h) => [h, target])),
    ...(allowLoopback ? { allowAddresses: ['127.0.0.1'] } : {}),
  });
}

/** The current version of a connection of a tenant, from `connections.list`. */
async function versionOf(t: Tenant, id: string): Promise<number> {
  const list = await as(t, 'connections.list');
  const item = (list.data as { items: { id: string; version: number }[] }).items.find(
    (c) => c.id === id,
  );
  return item?.version ?? 0;
}

async function create(
  t: Tenant,
  settings: Record<string, unknown>,
  secrets: Record<string, string>,
) {
  const input = {
    id: newId(),
    key: key('x_k1'),
    name: 'K1 probe',
    connector: 'http',
    settings,
    secrets,
  };
  return { input, res: await as(t, 'connections.create', input) };
}

beforeAll(async () => {
  server = await startTestServer((req) => ({
    status: 200,
    headers: {
      'content-type': 'application/json',
      'x-echo-authorization': req.headers.authorization ?? '',
    },
    body: JSON.stringify({ echoed: req.headers }),
  }));
  w = await createWorld(app);
}, 180_000);

afterAll(async () => {
  setEgressForTests(null);
  await server?.close();
});

/** A's bearer token as last set (case 2 replaces the world's). */
let aToken = '';

describe('connectors: secrets and outward calls across tenants', () => {
  it('connectors: case 2, a secret planted in A appears in nothing B can read', async () => {
    const { a, b } = w;
    aToken = `${a.sentinel}-token`;
    const planted = {
      token: `k1-tok-${run}/+=&?`,
      username: `k1-user-${run}+/`,
      password: `k1-pass-${run}/+=&?`,
    };
    const basic = Buffer.from(`${planted.username}:${planted.password}`).toString('base64');
    setEgressForTests(
      gateFor(
        {
          [apiHost(a)]: ['127.0.0.1'],
          [apiHost(b)]: ['127.0.0.1'],
          [`private.${a.sentinel}.example.test`]: ['10.0.0.9'],
        },
        true,
      ),
    );

    // A plants: a new token on its connection, a basic connection, and tests both and a refusal.
    const updated = await as(a, 'connections.update', {
      id: a.ids.connectionId,
      expectedVersion: await versionOf(a, a.ids.connectionId),
      secrets: { token: planted.token },
    });
    expect(updated.status, updated.raw).toBe(200);
    aToken = planted.token;
    const basicConn = await create(
      a,
      { baseUrl: `https://${apiHost(a)}/v1`, auth: 'basic' },
      { username: planted.username, password: planted.password },
    );
    expect(basicConn.res.status, basicConn.res.raw).toBe(200);
    const refusedConn = await create(
      a,
      { baseUrl: `https://private.${a.sentinel}.example.test/v1`, auth: 'bearer' },
      { token: planted.token },
    );
    expect(refusedConn.res.status, refusedConn.res.raw).toBe(200);
    server.requests.length = 0;
    for (const id of [a.ids.connectionId, basicConn.input.id]) {
      expect((await as(a, 'connections.test', { id })).data).toMatchObject({
        ok: true,
        status: 200,
      });
    }
    const beforeRefusal = server.connections;
    expect((await as(a, 'connections.test', { id: refusedConn.input.id })).data).toMatchObject({
      ok: false,
      code: 'address_not_public',
    });
    expect(server.connections, 'connections of the refused test').toBe(beforeRefusal);
    // Positive control: the planted values were really sent (and echoed back).
    expect(server.requests.map((r) => r.headers.authorization)).toEqual([
      `Bearer ${planted.token}`,
      `Basic ${basic}`,
    ]);

    // B: every procedure on its own connection, and on each id of A.
    const answers: Answer[] = [
      await as(b, 'connections.types'),
      await as(b, 'connections.list'),
      await as(b, 'connections.test', { id: b.ids.connectionId }),
      await as(b, 'connections.calls', { id: b.ids.connectionId }),
    ];
    const beforeB = server.connections;
    for (const id of [a.ids.connectionId, basicConn.input.id, refusedConn.input.id]) {
      const attempts = [
        await as(b, 'connections.calls', { id }),
        await as(b, 'connections.test', { id }),
        await as(b, 'connections.update', { id, expectedVersion: 1, name: 'taken over' }),
        await as(b, 'connections.remove', { id }),
      ];
      for (const r of attempts) expect(r.status, r.raw).toBe(404);
      answers.push(...attempts);
    }
    expect(server.connections, "connections caused by B's attempts on A's ids").toBe(beforeB);
    expect(answers.slice(0, 4).map((r) => r.status)).toEqual([200, 200, 200, 200]);

    const needles = needlesOf({ ...planted, basic, worldToken: `${a.sentinel}-token` });
    const texts = [
      ...answers.map((r, i) => ({ where: `B's answer ${i}`, text: r.raw })),
      ...(await rowsOf(b)),
    ];
    expect(leaks(texts, needles)).toEqual([]);
  });

  it("connectors: case 3, A's secret box copied into B's and into another of A's connections does not open", async () => {
    const { a, b } = w;
    setEgressForTests(gateFor({ [apiHost(a)]: ['127.0.0.1'], [apiHost(b)]: ['127.0.0.1'] }, true));
    const second = await create(
      a,
      { baseUrl: `https://${apiHost(a)}/v1`, auth: 'bearer' },
      {
        token: `k1-second-${run}`,
      },
    );
    expect(second.res.status, second.res.raw).toBe(200);
    const [row] = await asMigrator(a.ids.tenantId, (q) =>
      q('select secret_box::text as box from tenant.integration_connections where id = $1::uuid', [
        a.ids.connectionId,
      ]),
    );
    const box = String(row?.box);
    expect(box).toContain('"kid"');
    const copy = (t: Tenant, id: string) =>
      asMigrator(t.ids.tenantId, (q) =>
        q(
          `update tenant.integration_connections set secret_box = $2::jsonb
            where tenant_id = $3::uuid and id = $1::uuid returning id`,
          [id, box, t.ids.tenantId],
        ),
      );
    expect(await copy(b, b.ids.connectionId)).toHaveLength(1);
    expect(await copy(a, second.input.id)).toHaveLength(1);

    const before = server.connections;
    const inB = await as(b, 'connections.test', { id: b.ids.connectionId });
    expect(inB.status, inB.raw).toBe(200);
    expect(inB.data).toMatchObject({ ok: false, code: 'secrets_unavailable' });
    const inA = await as(a, 'connections.test', { id: second.input.id });
    expect(inA.status, inA.raw).toBe(200);
    expect(inA.data).toMatchObject({ ok: false, code: 'secrets_unavailable' });
    expect(server.connections, 'connections that reached the test server').toBe(before);

    // Positive control: the box still opens on A's own connection, which calls out.
    server.requests.length = 0;
    const own = await as(a, 'connections.test', { id: a.ids.connectionId });
    expect(own.data).toMatchObject({ ok: true, status: 200 });
    expect(server.connections).toBeGreaterThan(before);
    expect(server.requests.map((r) => r.headers.authorization)).toEqual([`Bearer ${aToken}`]);
  });

  describe('connectors: case 10, internal addresses', () => {
    const internal = () => `internal.${w.a.sentinel}.example.test`;
    const mixed = () => `mixed.${w.a.sentinel}.example.test`;
    /** Every name points at the test server's real port; only the address check stands between. */
    const resolve = () => ({
      '127.0.0.1': ['127.0.0.1'],
      '169.254.169.254': ['169.254.169.254'],
      localhost: ['127.0.0.1', '::1'],
      'metadata.google.internal': ['169.254.169.254'],
      intranet: ['127.0.0.1'],
      [internal()]: ['127.0.0.1'],
      // A public stand-in first, then the private address.
      [mixed()]: ['93.184.215.14', '127.0.0.1'],
    });
    /** [base URL, the code of `create`'s refusal or null when the URL check passes, the gate's code]. */
    const cases = (): [string, string | null, string][] => [
      [`https://127.0.0.1:${server.port}/`, 'ip_literal', 'ip_literal'],
      ['https://169.254.169.254/', 'ip_literal', 'ip_literal'],
      // Names that exist only on private networks: refused before any lookup (T08AS13).
      ['https://localhost/', 'host_blocked', 'host_blocked'],
      ['https://metadata.google.internal/', 'host_blocked', 'host_blocked'],
      ['https://intranet/', 'host_blocked', 'host_blocked'],
      [`https://${internal()}/`, null, 'address_not_public'],
      [`https://${mixed()}/`, null, 'address_not_public'],
    ];
    const accepted = new Map<string, string>();

    it('connectors: case 10, create refuses an IP literal with the gate code, and no name it accepts reaches the server', async () => {
      setEgressForTests(gateFor(resolve(), false));
      const before = server.connections;
      for (const [baseUrl, createCode, gateCode] of cases()) {
        const { input, res } = await create(
          w.a,
          { baseUrl, auth: 'bearer' },
          { token: `k1-${run}` },
        );
        if (createCode !== null) {
          expect(res.status, `${baseUrl}: ${res.raw}`).toBe(422);
          expect(issuesOf(res), baseUrl).toEqual([
            { path: 'settings.baseUrl', code: 'host', message: createCode },
          ]);
          continue;
        }
        // The URL check is network-free (design 4.2): a name passes it, and the gate's lookup
        // refuses its first call.
        expect(res.status, `${baseUrl}: ${res.raw}`).toBe(200);
        accepted.set(baseUrl, input.id);
        const test = await as(w.a, 'connections.test', { id: input.id });
        expect(test.status, test.raw).toBe(200);
        expect(test.data, baseUrl).toMatchObject({ ok: false, code: gateCode });
      }
      expect(accepted.size).toBe(2);
      expect(server.connections, 'connections that reached the test server').toBe(before);
    });

    it('connectors: case 10, rows written by the migrator with internal hosts reach no server', async () => {
      setEgressForTests(gateFor(resolve(), false));
      const { a } = w;
      const before = server.connections;
      for (const [baseUrl, , gateCode] of cases()) {
        const id = newId();
        const host = new URL(baseUrl).hostname;
        const box = sealSecrets(a.ids.tenantId, id, { token: `k1-row-${run}` });
        await asMigrator(a.ids.tenantId, (q) =>
          q(
            `insert into tenant.integration_connections (tenant_id, id, key, name, connector, host,
               settings, secret_box, secret_names)
             values ($1::uuid, $2::uuid, $3, 'K1 row', 'http', $4, $5::jsonb, $6::jsonb, '{token}')`,
            [
              a.ids.tenantId,
              id,
              key('x_row'),
              host,
              JSON.stringify({ baseUrl, auth: 'bearer' }),
              JSON.stringify(box),
            ],
          ),
        );
        const test = await as(a, 'connections.test', { id });
        expect(test.status, `${baseUrl}: ${test.raw}`).toBe(200);
        expect(test.data, baseUrl).toMatchObject({ ok: false, code: gateCode });
        const calls = await as(a, 'connections.calls', { id });
        expect(
          (calls.data as { items: { code: string | null }[] }).items.map((c) => c.code),
        ).toEqual([gateCode]);
      }
      expect(server.connections, 'connections that reached the test server').toBe(before);
    });

    it('connectors: case 10, positive control: the same name with the loopback address allowed reaches the server', async () => {
      setEgressForTests(gateFor(resolve(), true));
      const id = accepted.get(`https://${internal()}/`);
      expect(id).toBeDefined();
      const before = server.connections;
      server.requests.length = 0;
      const test = await as(w.a, 'connections.test', { id });
      expect(test.data).toMatchObject({ ok: true, status: 200 });
      expect(server.connections).toBeGreaterThan(before);
      expect(server.requests.map((r) => r.headers.authorization)).toEqual([`Bearer k1-${run}`]);
    });
  });
});
