// The body of a connector call (docs/design/part-09.md 2.45, 2.46): `ConnectorCallInput.body`, what
// its `read` answers cleaned of every secret, also of one echoed in JSON escapes, the new sources,
// and the connection by its key with the pin a kept answer depends on.
import type { Json, JsonObject } from '@erp/config';
import { type Actor, getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import {
  createTestEgress,
  type RecordedRequest,
  startTestServer,
  type TestReply,
  type TestServer,
} from '@erp/egress/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  CONNECTOR_BODY_MAX_BYTES,
  type ConnectorCallInput,
  callConnector,
  connectionPin,
  createConnection,
  readConnection,
  readConnectionByKey,
  removeConnection,
  storeTokens,
  updateConnection,
} from '../../src/connectors/index.ts';
import { seedTenant } from '../../src/testing.ts';
import { formsOf, foundIn } from './needles.ts';
import { defineFakeOAuthConnector } from './oauth-fake.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const HOST = 'body.t09fs02.example.com';
const VENDOR = 'id.t09fs02.example.com';
const oauthDef = defineFakeOAuthConnector({ key: 't09fs02_code', host: VENDOR, flow: 'code' });
const FEATURES = ['connectors.core', 'connectors.http', 'connectors.oauth'];

const tag = () => newId().replaceAll('-', '').slice(-12);

let server: TestServer;
let reply: (req: RecordedRequest) => TestReply;
let tenantId: string;
let db: TenantDb;
let other: TenantDb;
let actor: Actor;

async function tenantOf(): Promise<{ tenantId: string; db: TenantDb; actor: Actor }> {
  const owner = `owner${tag()}@example.test`;
  const t = await seedTenant({ subdomain: `body${tag()}`, plan: `plan${tag()}`, users: [owner] });
  return {
    tenantId: t.tenantId,
    db: getTenantDb(t.tenantId),
    actor: { userId: t.users[owner] ?? null, staffId: null, requestId: `req-${tag()}` },
  };
}

beforeAll(async () => {
  server = await startTestServer((req) => reply(req));
  const target = { address: '127.0.0.1', port: server.port };
  setEgressForTests(
    createTestEgress({
      resolve: { [HOST]: ['127.0.0.1'], [VENDOR]: ['127.0.0.1'] },
      allowAddresses: ['127.0.0.1'],
      connect: { [HOST]: target, [VENDOR]: target },
    }),
  );
  ({ tenantId, db, actor } = await tenantOf());
  other = (await tenantOf()).db;
}, 60_000);

afterAll(async () => {
  setEgressForTests(null);
  await server.close();
});

beforeEach(() => {
  server.requests.length = 0;
  reply = () => ({ status: 200, headers: { 'content-type': 'text/plain' }, body: 'hello' });
});

async function connection(
  settings: JsonObject,
  secrets: Record<string, string>,
  given: { id?: string; key?: string; connector?: string; db?: TenantDb } = {},
): Promise<string> {
  const id = given.id ?? newId();
  await createConnection(
    given.db ?? db,
    actor,
    {
      id,
      key: given.key ?? `c_${tag()}`,
      name: 'Outside',
      connector: given.connector ?? 'http',
      settings,
      secrets,
    },
    { features: FEATURES },
  );
  return id;
}
const bearer = (token: string, given?: Parameters<typeof connection>[2]) =>
  connection({ baseUrl: `https://${HOST}`, auth: 'bearer' }, { token }, given);

const call = (connectionId: string, extra: Partial<ConnectorCallInput> = {}) =>
  callConnector(db, actor, {
    connectionId,
    operation: 'request',
    input: { method: 'GET', path: '/x' },
    source: 'datasource',
    features: FEATURES,
    ...extra,
  });

const MAX = { maxBytes: CONNECTOR_BODY_MAX_BYTES };
const parse = (body: Uint8Array): Json => JSON.parse(new TextDecoder().decode(body)) as Json;
/** A JSON string literal with every character as `\uXXXX`. */
const escaped = (text: string): string =>
  `"${text.replace(/[\s\S]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)}"`;

async function callRows(connectionId: string) {
  return db.read((tx) =>
    tx.query(
      `select source, status, error_code, response_bytes from tenant.connector_calls
        where connection_id = $1::uuid order by at`,
      [connectionId],
    ),
  );
}

describe('the body of a call', () => {
  it('F2-01 without body the result has the members it had, and the limit is 1 MB', async () => {
    const id = await bearer(`tok-planted-${tag()}`);
    const res = await call(id);
    expect(Object.keys(res).sort()).toEqual(['ms', 'ok', 'output', 'status']);
    expect(res).toMatchObject({ ok: true, status: 200, output: { status: 200 } });
    reply = () => ({ status: 200, body: 'x'.repeat(2_000_000) });
    expect(await call(id)).toMatchObject({
      ok: false,
      code: 'response_too_large',
      transient: false,
    });
  });

  it('F2-02 with body it carries the bytes, the content type and the larger limit', async () => {
    const id = await bearer(`tok-planted-${tag()}`);
    const bytes = Uint8Array.from({ length: 2_000_000 }, (_, i) => i % 256);
    reply = () => ({ status: 200, headers: { 'content-type': 'text/csv; x=1' }, body: bytes });
    const res = await call(id, { body: MAX });
    if (!res.ok) throw new Error(res.code);
    expect(Object.keys(res).sort()).toEqual([
      'body',
      'contentType',
      'ms',
      'ok',
      'output',
      'status',
    ]);
    expect(res.contentType).toBe('text/csv; x=1');
    expect(Buffer.from(res.body ?? []).equals(Buffer.from(bytes))).toBe(true);
    expect(await call(id, { body: { maxBytes: 1_999_999 } })).toMatchObject({
      code: 'response_too_large',
    });
  });

  it('F2-02 with read it carries data in place of the bytes', async () => {
    const id = await bearer(`tok-planted-${tag()}`);
    reply = () => ({ status: 200, body: '{"a":[1,null,true,"x"],"__proto__":{"b":"c"}}' });
    let type: string | undefined;
    const res = await call(id, {
      body: {
        ...MAX,
        read: (body, contentType) => {
          type = contentType;
          return parse(body);
        },
      },
    });
    if (!res.ok) throw new Error(res.code);
    expect(type).toBe('');
    expect(res.contentType).toBe('');
    expect('body' in res).toBe(false);
    expect(JSON.stringify(res.data)).toBe('{"a":[1,null,true,"x"],"__proto__":{"b":"c"}}');
    reply = () => ({ status: 200, body: '' });
    expect(await call(id, { body: { ...MAX, read: () => [] } })).toMatchObject({ data: [] });
  });

  it('F2-03 a bad maxBytes throws and nothing is sent', async () => {
    const id = await bearer(`tok-planted-${tag()}`);
    for (const maxBytes of [0, -1, 1.5, Number.NaN, CONNECTOR_BODY_MAX_BYTES + 1, '5' as never]) {
      await expect(call(id, { body: { maxBytes } })).rejects.toBeInstanceOf(TypeError);
    }
    expect(CONNECTOR_BODY_MAX_BYTES).toBe(5_242_880);
    expect(server.requests).toHaveLength(0);
    expect(await callRows(id)).toHaveLength(0);
  });
});

describe('secrets an answer echoes', () => {
  /**
   * A server that writes the texts plainly and in escapes, in values, a member name and a list.
   * What comes back as `data`, and the bytes without a reader.
   */
  async function echo(id: string, texts: string[], extra: Partial<ConnectorCallInput> = {}) {
    const all = texts.flatMap((t) => [JSON.stringify(t), escaped(t), escaped(`pre ${t} post`)]);
    const body = `{"list":[${all.join(',')}],"map":{${texts
      .map((t) => `${escaped(t)}:{"in":${escaped(`<${t}>`)}}`)
      .join(',')}},"kept":"kept text"}`;
    reply = () => ({ status: 200, headers: { 'content-type': 'application/json' }, body });
    const read = await call(id, { body: { ...MAX, read: parse }, ...extra });
    const plain = await call(id, { body: MAX, ...extra });
    if (!read.ok || !plain.ok) throw new Error('the call failed');
    expect((read.data as JsonObject).kept).toBe('kept text');
    return { data: read.data as JsonObject, body: Buffer.from(plain.body ?? []).toString('utf8') };
  }
  function expectGone(got: { data: Json; body: string }, name: string, secret: string) {
    const strings: string[] = [];
    JSON.stringify(got.data, (key, value) => {
      strings.push(key);
      if (typeof value === 'string') strings.push(value);
      return value;
    });
    expect(foundIn(strings.join('\n'), formsOf(name, secret))).toEqual([]);
    expect(foundIn(JSON.stringify(got.data), formsOf(name, secret))).toEqual([]);
    for (const form of [
      secret,
      encodeURI(secret),
      encodeURIComponent(secret),
      JSON.stringify(secret).slice(1, -1),
    ]) {
      expect(got.body.includes(form), `${name} in body`).toBe(false);
    }
  }

  it('F2-04 cleans a bearer token and the key of a header', async () => {
    const token = `tok-planted/"Q"\\-${tag()}`;
    expectGone(await echo(await bearer(token), [token, `Bearer ${token}`]), 'token', token);
    expect(server.requests[0]?.headers.authorization).toBe(`Bearer ${token}`);
    const keyed = await connection(
      { baseUrl: `https://${HOST}`, auth: 'header', authHeader: 'x-api-key' },
      { token },
    );
    expectGone(await echo(keyed, [token]), 'header key', token);
    expect(server.requests.at(-1)?.headers['x-api-key']).toBe(token);
  });

  it('F2-04 cleans a basic password and its header, and keeps the user name', async () => {
    const username = `basic-user-planted-${tag()}`;
    const password = `pw"Q/7\\é-planted-${tag()}`;
    const id = await connection(
      { baseUrl: `https://${HOST}`, auth: 'basic' },
      { username, password },
    );
    const header = Buffer.from(`${username}:${password}`, 'utf8').toString('base64');
    const got = await echo(id, [password, `${username}:${password}`, header, username]);
    expect(server.requests[0]?.headers.authorization).toBe(`Basic ${header}`);
    expectGone(got, 'password', password);
    expectGone(got, 'basic', header);
    expect((got.data.list as string[]).slice(-3)).toEqual([
      username,
      username,
      `pre ${username} post`,
    ]);
    expect(got.body).toContain(username);
  });

  it('F2-04 cleans the token of an OAuth connection and its refresh token', async () => {
    const id = await connection({}, {}, { connector: oauthDef.key });
    const accessToken = `at-planted-${tag()}`;
    const refreshToken = `rt-planted-${tag()}`;
    await storeTokens(db, actor, {
      connectionId: id,
      flow: 'code',
      kind: 'connect',
      tokens: {
        accessToken,
        refreshToken,
        expiresAt: new Date(Date.now() + 3_600_000),
        scopes: [],
      },
    });
    const got = await echo(id, [accessToken, refreshToken], { operation: 'me', input: {} });
    expect(server.requests[0]?.headers.authorization).toBe(`Bearer ${accessToken}`);
    expectGone(got, 'access token', accessToken);
    expectGone(got, 'refresh token', refreshToken);
  });

  it('F2-04 cleans a secret of digits that a reader turned into a number', async () => {
    const digits = '907351846205';
    const id = await bearer(digits);
    reply = () => ({ status: 200, body: `[${escaped(digits)},${escaped('12')},7]` });
    const read = (body: Uint8Array): Json => (parse(body) as Json[]).map(Number);
    expect(await call(id, { body: { ...MAX, read } })).toMatchObject({ data: [null, 12, 7] });
  });

  it('F2-04 cleans a long token echoed in every one of 100,000 texts in seconds', async () => {
    const token = `tok-planted-${'a1b2'.repeat(300)}-${tag()}`;
    const id = await bearer(token);
    reply = () => ({ status: 200, body: escaped(token) });
    const read = (body: Uint8Array): Json => Array(100_000).fill(parse(body)) as Json[];
    const started = Date.now();
    const res = await call(id, { body: { ...MAX, read } });
    if (!res.ok) throw new Error(res.code);
    expect(new Set(res.data as string[])).toEqual(new Set(['[secret]']));
    expect(Date.now() - started).toBeLessThan(20_000);
  }, 60_000);
});

describe('the record of a call for its body', () => {
  it('F2-05 stores and audits the sources datasource and import', async () => {
    const id = await bearer(`tok-planted-${tag()}`);
    for (const source of ['datasource', 'import'] as const) await call(id, { source, body: MAX });
    expect(await callRows(id)).toEqual(
      ['datasource', 'import'].map((source) => ({
        source,
        status: 200,
        error_code: null,
        response_bytes: 5,
      })),
    );
    const audit = await withConn('admin', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const rows = await c.query(
        `select detail->>'source' as source from tenant.audit_log
          where object_id = $1 and action = 'connector.call' order by at`,
        [id],
      );
      await c.query('commit');
      return rows as { source: string }[];
    });
    expect(audit.map((r) => r.source).sort()).toEqual(['datasource', 'import']);
  });

  it('F2-05 a read that throws is response_unreadable, and the call is recorded', async () => {
    const id = await bearer(`tok-planted-${tag()}`);
    let deep: Json = [];
    for (let i = 0; i < 200_000; i += 1) deep = [deep];
    for (const read of [
      (): Json => {
        throw new Error('planted reader text');
      },
      // The cleaning itself runs out of stack.
      (): Json => deep,
    ]) {
      const res = await call(id, { body: { ...MAX, read } });
      expect(res).toEqual({
        ok: false,
        code: 'response_unreadable',
        status: 200,
        ms: expect.any(Number),
        transient: false,
      });
    }
    expect(await callRows(id)).toMatchObject([
      { source: 'datasource', status: 200, error_code: null },
      { source: 'datasource', status: 200, error_code: null },
    ]);
  });
});

describe('a connection by its key', () => {
  it('F2-06 finds the own connection only', async () => {
    const key = `shared_${tag()}`;
    const mine = await bearer(`tok-planted-${tag()}`, { key });
    const theirs = await bearer(`tok-planted-${tag()}`, { key, db: other });
    expect(await readConnectionByKey(db, key)).toEqual(await readConnection(db, mine));
    expect((await readConnectionByKey(other, key))?.id).toBe(theirs);
    const only = `only_${tag()}`;
    await bearer(`tok-planted-${tag()}`, { key: only, db: other });
    expect(await readConnectionByKey(db, only)).toBeNull();
    for (const bad of ['', 'Upper', `${key}'`, 'a'.repeat(41), '\u0000', undefined as never]) {
      expect(await readConnectionByKey(db, bad)).toBeNull();
    }
  });

  it('F2-06 the pin changes with an update and a re-creation, not with a token refresh', async () => {
    const id = newId();
    const pin = async () => {
      const row = await readConnection(db, id);
      if (row === null) throw new Error('no connection');
      return connectionPin(row);
    };
    const add = () => connection({}, {}, { id, connector: oauthDef.key });
    await add();
    const first = await pin();
    expect(first).toMatch(/^1:\d{4}-\d{2}-\d{2}T[\d:.]+Z$/);
    for (const kind of ['connect', 'refresh'] as const) {
      await storeTokens(db, actor, {
        connectionId: id,
        flow: 'code',
        kind,
        tokens: { accessToken: `at-${tag()}`, expiresAt: null, scopes: [] },
      });
    }
    expect(await pin()).toBe(first);
    await updateConnection(db, actor, { id, expectedVersion: 1, name: 'New name' });
    const second = await pin();
    expect(second).not.toBe(first);
    await removeConnection(db, actor, id);
    await add();
    const third = await pin();
    expect(third.startsWith('1:')).toBe(true);
    expect([first, second]).not.toContain(third);
  });
});
