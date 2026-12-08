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
//
// Second look (T08AS16, owed review). Ids are made by the client, so B can make a connection
// with the very id of A's: case 2 has B do so and shows that B's calls carry B's own secret and
// leave A's connection as it was, and case 3 copies A's box into that row too, where only the
// tenant's part of the box's binding stands between B and A's secret. Case 3 also shows that an
// update which keeps the copied secret (it would seal it again for B) is refused. Case 2 searches
// the forms of `../connectors/needles.ts` (hex, and the base64 of any longer text that holds a
// value). Case 10 also moves an existing connection to each internal address through
// `connections.update`, writes rows whose `host` column names a public host while `baseUrl`
// names the internal one, adds two more spellings of a literal and two more private answers of a
// lookup, and shows that a redirect to an internal address is not followed.
import './faults.ts';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { Egress } from '@erp/egress';
import { createTestEgress, startTestServer, type TestServer } from '@erp/egress/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { sealSecrets } from '../../src/connectors/index.ts';
import { testApp } from '../../src/testing.ts';
import { formsOf, foundIn, type Needle } from '../connectors/needles.ts';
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

/**
 * The leak search of KW2: each planted value as it is, in hex, URL-encoded, in base64, and inside
 * the base64 of any longer text.
 */
function needlesOf(values: Record<string, string>): Needle[] {
  return Object.entries(values).flatMap(([name, value]) => formsOf(name, value));
}
function leaks(texts: { where: string; text: string }[], needles: Needle[]) {
  return texts.flatMap(({ where, text }) =>
    foundIn(text, needles).map((label) => `${where}: ${label}`),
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
    // A path that ends in `to-internal` answers a redirect to what `redirectTo` names.
    status: req.path.endsWith('/to-internal') ? 302 : 200,
    headers: {
      'content-type': 'application/json',
      'x-echo-authorization': req.headers.authorization ?? '',
      ...(req.path.endsWith('/to-internal') ? { location: redirectTo } : {}),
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
/** Where the test server's redirect points. */
let redirectTo = 'https://169.254.169.254/latest/meta-data/';
/** B's own connection that has the id of A's connection (case 2 makes it, case 3 removes it). */
const twinToken = `k1-twin-${run}`;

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

    // B makes a connection with the very id of A's (ids are the client's): it is B's own, with
    // B's own secret. Nothing keyed by the id alone may hand B what belongs to A.
    const twin = await as(b, 'connections.create', {
      id: a.ids.connectionId,
      key: key('x_twin'),
      name: 'K1 twin',
      connector: 'http',
      settings: { baseUrl: `https://${apiHost(b)}/twin`, auth: 'bearer' },
      secrets: { token: twinToken },
    });
    expect(twin.status, twin.raw).toBe(200);
    server.requests.length = 0;
    const twinTest = await as(b, 'connections.test', { id: a.ids.connectionId });
    expect(twinTest.data, twinTest.raw).toMatchObject({ ok: true, status: 200 });
    const twinCalls = await as(b, 'connections.calls', { id: a.ids.connectionId });
    expect((twinCalls.data as { items: unknown[] }).items).toHaveLength(1);
    const ownTest = await as(a, 'connections.test', { id: a.ids.connectionId });
    expect(ownTest.data, ownTest.raw).toMatchObject({ ok: true, status: 200 });
    expect(
      server.requests.map((r) => [r.headers.host, r.path, r.headers.authorization]),
      'each tenant calls its own host with its own secret',
    ).toEqual([
      [apiHost(b), '/twin', `Bearer ${twinToken}`],
      [apiHost(a), '/v1', `Bearer ${planted.token}`],
    ]);
    const listOfB = await as(b, 'connections.list');
    const itemsOfB = (listOfB.data as { items: { id: string; host: string }[] }).items;
    expect(itemsOfB.filter((c) => c.id === a.ids.connectionId).map((c) => c.host)).toEqual([
      apiHost(b),
    ]);
    // A's connection is as A left it: B's twin changed no version and no host of it.
    const listOfA = await as(a, 'connections.list');
    const itemsOfA = (listOfA.data as { items: { id: string; host: string }[] }).items;
    expect(itemsOfA.filter((c) => c.id === a.ids.connectionId).map((c) => c.host)).toEqual([
      apiHost(a),
    ]);
    answers.push(twin, twinTest, twinCalls, listOfB);

    const needles = needlesOf({ ...planted, basic, worldToken: `${a.sentinel}-token` });
    const rows = await rowsOf(b);
    const texts = [...answers.map((r, i) => ({ where: `B's answer ${i}`, text: r.raw })), ...rows];
    expect(leaks(texts, needles)).toEqual([]);
    // The search reads what B's rows hold: B's own host is found in its connections, the twin's
    // id in its call records, and a form of a value is found where one stands.
    const rowsOfTable = (table: string) =>
      rows.find((r) => r.where === `B's tenant.${table}`)?.text ?? '';
    expect(rowsOfTable('integration_connections')).toContain(apiHost(b));
    expect(rowsOfTable('connector_calls')).toContain(a.ids.connectionId);
    expect(rowsOfTable('audit_log')).toContain(a.ids.connectionId);
    const control = Buffer.from(JSON.stringify({ token: planted.token })).toString('base64');
    expect(leaks([{ where: 'control', text: control }], needles).join()).toContain(
      'token (inside base64',
    );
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
    // B's connection with the id of A's (made in case 2): the box now stands in a row with the
    // id it was sealed for, in another tenant. Only the tenant's part of the binding differs.
    expect(await copy(b, a.ids.connectionId)).toHaveLength(1);

    const before = server.connections;
    const inB = await as(b, 'connections.test', { id: b.ids.connectionId });
    expect(inB.status, inB.raw).toBe(200);
    expect(inB.data).toMatchObject({ ok: false, code: 'secrets_unavailable' });
    const inA = await as(a, 'connections.test', { id: second.input.id });
    expect(inA.status, inA.raw).toBe(200);
    expect(inA.data).toMatchObject({ ok: false, code: 'secrets_unavailable' });
    const inTwin = await as(b, 'connections.test', { id: a.ids.connectionId });
    expect(inTwin.status, inTwin.raw).toBe(200);
    expect(inTwin.data).toMatchObject({ ok: false, code: 'secrets_unavailable' });
    expect(server.connections, 'connections that reached the test server').toBe(before);

    // An update that keeps the copied secret would open the box and seal it again for the row
    // it stands in: refused, the box stays as copied and still does not open.
    const copies: [Tenant, string][] = [
      [b, b.ids.connectionId],
      [a, second.input.id],
      [b, a.ids.connectionId],
    ];
    for (const [t, id] of copies) {
      const kept = await as(t, 'connections.update', {
        id,
        expectedVersion: await versionOf(t, id),
        secrets: { username: `k1-user-${run}` },
      });
      expect(kept.status, kept.raw).toBe(422);
      expect(issuesOf(kept)).toEqual([{ path: 'secrets', code: 'secrets_unavailable' }]);
      const [stored] = await asMigrator(t.ids.tenantId, (q) =>
        q(
          `select (secret_box = $2::jsonb) as same from tenant.integration_connections
            where tenant_id = $3::uuid and id = $1::uuid`,
          [id, box, t.ids.tenantId],
        ),
      );
      expect(stored?.same, 'the copied box is still in the row').toBe(true);
      const again = await as(t, 'connections.test', { id });
      expect(again.data, again.raw).toMatchObject({ ok: false, code: 'secrets_unavailable' });
    }
    expect(server.connections, 'connections that reached the test server').toBe(before);

    // Positive control: the box still opens on A's own connection, which calls out.
    server.requests.length = 0;
    const own = await as(a, 'connections.test', { id: a.ids.connectionId });
    expect(own.data).toMatchObject({ ok: true, status: 200 });
    expect(server.connections).toBeGreaterThan(before);
    expect(server.requests.map((r) => r.headers.authorization)).toEqual([`Bearer ${aToken}`]);

    // B removes its twin: A's connection, of the same id, stays and still calls out.
    const removed = await as(b, 'connections.remove', { id: a.ids.connectionId });
    expect(removed.status, removed.raw).toBe(200);
    expect((await as(b, 'connections.test', { id: a.ids.connectionId })).status).toBe(404);
    const stillOwn = await as(a, 'connections.test', { id: a.ids.connectionId });
    expect(stillOwn.data, stillOwn.raw).toMatchObject({ ok: true, status: 200 });
  });

  describe('connectors: case 10, internal addresses', () => {
    const internal = () => `internal.${w.a.sentinel}.example.test`;
    const mixed = () => `mixed.${w.a.sentinel}.example.test`;
    const internal6 = () => `internal6.${w.a.sentinel}.example.test`;
    const metadata = () => `metadata.${w.a.sentinel}.example.test`;
    /** A name no host pattern can hold (a label that starts with a hyphen). */
    const malformed = () => `-internal.${w.a.sentinel}.example.test`;
    /** Resolves to a public stand-in only: a host a row may name while its base URL names another. */
    const publicHost = () => `public.${w.a.sentinel}.example.test`;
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
      [internal6()]: ['::1'],
      // A name of the tenant's own choosing that resolves to the cloud metadata address.
      [metadata()]: ['169.254.169.254'],
      [publicHost()]: ['93.184.215.14'],
      [malformed()]: ['127.0.0.1'],
      // Never asked: an IP literal is refused before any lookup.
      '[::1]': ['::1'],
      '::1': ['::1'],
    });
    /** [base URL, the code of `create`'s refusal or null when the URL check passes, the gate's code]. */
    const cases = (): [string, string | null, string][] => [
      [`https://127.0.0.1:${server.port}/`, 'ip_literal', 'ip_literal'],
      ['https://169.254.169.254/', 'ip_literal', 'ip_literal'],
      // Other spellings of a literal: IPv6 loopback, and 127.0.0.1 as one decimal number.
      ['https://[::1]/', 'ip_literal', 'ip_literal'],
      ['https://2130706433/', 'ip_literal', 'ip_literal'],
      // Names that exist only on private networks: refused before any lookup (T08AS13).
      ['https://localhost/', 'host_blocked', 'host_blocked'],
      ['https://metadata.google.internal/', 'host_blocked', 'host_blocked'],
      ['https://intranet/', 'host_blocked', 'host_blocked'],
      [`https://${internal()}/`, null, 'address_not_public'],
      [`https://${mixed()}/`, null, 'address_not_public'],
      [`https://${internal6()}/`, null, 'address_not_public'],
      [`https://${metadata()}/`, null, 'address_not_public'],
      // A name that is no host name, though a lookup would answer for it.
      [`https://${malformed()}/`, 'host_not_allowed', 'host_not_allowed'],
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
      expect(accepted.size).toBe(4);
      expect(server.connections, 'connections that reached the test server').toBe(before);
    });

    it('connectors: case 10, update moves no connection to an internal address that is then reached', async () => {
      setEgressForTests(gateFor(resolve(), false));
      const { a } = w;
      const token = `k1-moved-${run}`;
      const good = { baseUrl: `https://${publicHost()}/v1`, auth: 'bearer' };
      const { input, res } = await create(a, good, { token });
      expect(res.status, res.raw).toBe(200);
      const before = server.connections;
      for (const [baseUrl, createCode, gateCode] of cases()) {
        const moved = await as(a, 'connections.update', {
          id: input.id,
          expectedVersion: await versionOf(a, input.id),
          settings: { baseUrl, auth: 'bearer' },
          secrets: { token },
        });
        if (createCode !== null) {
          expect(moved.status, `${baseUrl}: ${moved.raw}`).toBe(422);
          expect(issuesOf(moved), baseUrl).toEqual([
            { path: 'settings.baseUrl', code: 'host', message: createCode },
          ]);
          // Refused whole: the connection still names the host it had.
          const list = await as(a, 'connections.list');
          const items = (list.data as { items: { id: string; host: string }[] }).items;
          expect(items.find((c) => c.id === input.id)?.host, baseUrl).toBe(publicHost());
          continue;
        }
        // A name passes the network-free check; the gate's lookup refuses the call.
        expect(moved.status, `${baseUrl}: ${moved.raw}`).toBe(200);
        const test = await as(a, 'connections.test', { id: input.id });
        expect(test.status, test.raw).toBe(200);
        expect(test.data, baseUrl).toMatchObject({ ok: false, code: gateCode });
        // Back to the public host for the next one.
        const back = await as(a, 'connections.update', {
          id: input.id,
          expectedVersion: await versionOf(a, input.id),
          settings: good,
          secrets: { token },
        });
        expect(back.status, back.raw).toBe(200);
      }
      expect(server.connections, 'connections that reached the test server').toBe(before);
      // Positive control: the connection the updates started from does reach the server.
      server.requests.length = 0;
      const own = await as(a, 'connections.test', { id: input.id });
      expect(own.data, own.raw).toMatchObject({ ok: true, status: 200 });
      expect(server.connections).toBe(before + 1);
      expect(server.requests.map((r) => r.headers.host)).toEqual([publicHost()]);
    });

    it('connectors: case 10, rows written by the migrator with internal hosts reach no server', async () => {
      setEgressForTests(gateFor(resolve(), false));
      const { a } = w;
      const before = server.connections;
      for (const [baseUrl, , gateCode] of cases()) {
        // The `host` column as `create` would have written it, then one that names a public
        // host the base URL does not: what is called is checked, not what the column says.
        for (const host of [new URL(baseUrl).hostname, publicHost()]) {
          const id = newId();
          const box = sealSecrets(a.ids.tenantId, id, { token: `k1-row-${run}` });
          await asMigrator(a.ids.tenantId, (q) =>
            q(
              `insert into tenant.integration_connections (tenant_id, id, key, name, connector,
                 host, settings, secret_box, secret_names)
               values ($1::uuid, $2::uuid, $3, 'K1 row', 'http', $4, $5::jsonb, $6::jsonb,
                 '{token}')`,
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
          expect(test.status, `${baseUrl} (${host}): ${test.raw}`).toBe(200);
          expect(test.data, `${baseUrl} (${host})`).toMatchObject({ ok: false, code: gateCode });
          const calls = await as(a, 'connections.calls', { id });
          expect(
            (calls.data as { items: { code: string | null }[] }).items.map((c) => c.code),
            `${baseUrl} (${host})`,
          ).toEqual([gateCode]);
        }
      }
      expect(server.connections, 'connections that reached the test server').toBe(before);
    });

    it('connectors: case 10, a redirect from a reachable host to an internal address is not followed', async () => {
      // Loopback is allowed here and every name points at the server, so a followed redirect
      // would arrive as a second request.
      setEgressForTests(gateFor(resolve(), true));
      const targets = [
        'https://169.254.169.254/latest/meta-data/',
        `https://127.0.0.1:${server.port}/followed`,
        `https://${internal()}/followed`,
        `https://${publicHost()}/followed`,
        '/followed',
      ];
      for (const target of targets) {
        redirectTo = target;
        const { input, res } = await create(
          w.a,
          { baseUrl: `https://${publicHost()}/to-internal`, auth: 'bearer' },
          { token: `k1-${run}` },
        );
        expect(res.status, res.raw).toBe(200);
        const before = server.connections;
        server.requests.length = 0;
        const test = await as(w.a, 'connections.test', { id: input.id });
        expect(test.data, `${target}: ${test.raw}`).toMatchObject({ ok: true, status: 302 });
        expect(server.connections, target).toBe(before + 1);
        expect(
          server.requests.map((r) => r.path),
          target,
        ).toEqual(['/to-internal']);
      }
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
