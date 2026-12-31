// The rows kept in memory (T09FS03, design part 9, 2.40): for how long, for whom, and when never.
// The process's cache is replaced by one with a clock of this file.
import { DATA_SOURCE_CACHE_DEFAULT } from '@erp/config';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { readConnection, removeConnection, updateConnection } from '../../src/connectors/index.ts';
import { type LoadedRows, rowsCache, setSourceRows } from '../../src/datasources/index.ts';
import { type OutsideServer, startServer } from './support.ts';
import {
  actor,
  issuesOf,
  onRows,
  type SourceWorkspace,
  sourceBody,
  sourceObject,
  sourceWorkspace,
} from './workspace.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const S = { default: newId(), long: newId(), twin: newId(), params: newId(), never: newId() };
const objects = [
  sourceObject(S.default),
  sourceObject(S.long, { cacheSeconds: 3600 }),
  sourceObject(S.twin, { cacheSeconds: 3600 }),
  sourceObject(S.params, {
    cacheSeconds: 3600,
    input: { method: 'GET', path: '/items', query: { a: '{{param:a}}', b: '{{param:b}}' } },
    params: [
      { name: 'a', type: 'text' },
      { name: 'b', type: 'text' },
    ],
  }),
  sourceObject(S.never, { cacheSeconds: 0 }),
];
/** The same id in both tenants, as the data sources are. */
const CONNECTION = newId();

let out: OutsideServer;
let a: SourceWorkspace;
let b: SourceWorkspace;
let clock = 0;
const wasCache = setSourceRows(rowsCache());

beforeAll(async () => {
  out = await startServer();
  a = await sourceWorkspace(objects);
  b = await sourceWorkspace(objects);
}, 180_000);

let calls = 0;
beforeEach(async () => {
  clock = Date.parse('2031-05-06T07:08:09.000Z');
  setSourceRows(rowsCache({ now: () => clock }));
  calls = 0;
  // Every answer is another one and names the token it was asked with.
  out.answer((req) => ({
    status: 200,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      items: [{ number: `${tenantOf(req.headers.authorization)} ${++calls}` }],
    }),
  }));
  for (const [w, token] of [
    [a, 'token-of-a'],
    [b, 'token-of-b'],
  ] as const) {
    if (await readConnection(w.ws.db, CONNECTION))
      await removeConnection(w.ws.db, actor, CONNECTION);
    await w.connect({ id: CONNECTION, secrets: { token } });
  }
});
const tenantOf = (authorization = '') =>
  authorization === 'Bearer token-of-a' ? 'A' : authorization === 'Bearer token-of-b' ? 'B' : '?';

afterAll(async () => {
  setSourceRows(wasCache);
  await out?.close();
});

const read = async (w: SourceWorkspace, id: string, params?: unknown) => {
  const reply = await w.app().rows(w.ws.members.sales, id, params);
  expect(reply.status, reply.text).toBe(200);
  return { cell: reply.data.rows[0]?.[0], cached: reply.data.cached, at: reply.data.fetchedAt };
};

it('F3-09 a hit within cacheSeconds, a new call after', async () => {
  const at = new Date(clock).toISOString();
  expect(await read(a, S.default)).toEqual({ cell: 'A 1', cached: false, at });
  clock += DATA_SOURCE_CACHE_DEFAULT * 1000 - 1;
  // Another member: the rows are those of the tenant's connection, not of who asks.
  const hit = await a.app().rows(a.ws.members.viewer, S.default);
  expect(hit.data).toMatchObject({ rows: [['A 1']], cached: true, fetchedAt: at });
  clock += 1;
  expect(await read(a, S.default)).toEqual({
    cell: 'A 2',
    cached: false,
    at: new Date(clock).toISOString(),
  });
  // The data source's own time.
  await read(a, S.long);
  clock += 3_599_999;
  expect(await read(a, S.long)).toMatchObject({ cell: 'A 3', cached: true });
  clock += 1;
  expect(await read(a, S.long)).toMatchObject({ cell: 'A 4', cached: false });
});

it('F3-10 never across tenants whose ids, version and connection are the same', async () => {
  // Equal in everything the key holds but the tenant.
  for (const w of [a, b]) {
    await onRows(
      w.ws.tenantId,
      `update tenant.integration_connections set created_at = '2031-01-01T00:00:00Z'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [CONNECTION],
    );
  }
  const [ofA, ofB] = [
    await readConnection(a.ws.db, CONNECTION),
    await readConnection(b.ws.db, CONNECTION),
  ];
  expect([ofA?.version, ofA?.createdAt]).toEqual([ofB?.version, ofB?.createdAt]);
  expect(await read(a, S.long)).toMatchObject({ cell: 'A 1', cached: false });
  expect(await read(b, S.long)).toMatchObject({ cell: 'B 2', cached: false });
  expect(await read(a, S.long)).toMatchObject({ cell: 'A 1', cached: true });
  expect(await read(b, S.long)).toMatchObject({ cell: 'B 2', cached: true });
});

it('F3-10 never across data sources, params or versions; the order of params does not matter', async () => {
  await read(a, S.long);
  expect(await read(a, S.twin)).toMatchObject({ cell: 'A 2', cached: false });

  await read(a, S.params, { a: 'x', b: 'y' });
  expect(await read(a, S.params, { b: 'y', a: 'x' })).toMatchObject({ cell: 'A 3', cached: true });
  expect(await read(a, S.params, { a: 'y', b: 'x' })).toMatchObject({ cell: 'A 4', cached: false });
  expect(await read(a, S.params, { a: 'x' })).toMatchObject({ cell: 'A 5', cached: false });
  // Null and absent are the same value; an empty text is another one.
  expect(await read(a, S.params, { a: 'x', b: null })).toMatchObject({ cell: 'A 5', cached: true });
  expect(await read(a, S.params, { a: 'x', b: '' })).toMatchObject({ cell: 'A 6', cached: false });

  // A publish that changes the body, then one that changes something else.
  const moved = sourceBody({ cacheSeconds: 3600, input: { method: 'GET', path: '/moved' } });
  await a.publish([{ op: 'update', id: S.long, body: moved }] as never);
  expect(await read(a, S.long)).toMatchObject({ cell: 'A 7', cached: false });
  expect(out.requests.at(-1)?.path).toBe('/v1/moved');
  expect(await read(a, S.long)).toMatchObject({ cell: 'A 7', cached: true });
  await a.publish([
    { op: 'update', id: S.default, body: sourceBody({ cacheSeconds: 1 }) },
  ] as never);
  expect(await read(a, S.long)).toMatchObject({ cell: 'A 8', cached: false });
});

it('F3-11 a connection updated, disabled, then removed: never the rows of before', async () => {
  await read(a, S.long);
  expect(await read(a, S.long)).toMatchObject({ cell: 'A 1', cached: true });
  const { version } = await updateConnection(a.ws.db, actor, {
    id: CONNECTION,
    expectedVersion: 1,
    secrets: { token: 'token-of-b' },
  });
  expect(await read(a, S.long)).toMatchObject({ cell: 'B 2', cached: false });
  expect(await read(a, S.long)).toMatchObject({ cell: 'B 2', cached: true });

  const refused = async (code: string) => {
    const reply = await a.app().rows(a.ws.members.sales, S.long);
    expect(reply.status, reply.text).toBe(422);
    expect(issuesOf(reply)).toEqual([{ path: 'dataSource', code }]);
  };
  const off = await updateConnection(a.ws.db, actor, {
    id: CONNECTION,
    expectedVersion: version,
    status: 'disabled',
  });
  await refused('connection_disabled');
  await updateConnection(a.ws.db, actor, {
    id: CONNECTION,
    expectedVersion: off.version,
    status: 'active',
  });
  expect(await read(a, S.long), 'on again').toMatchObject({ cell: 'B 3', cached: false });
  await removeConnection(a.ws.db, actor, CONNECTION);
  await refused('connection_missing');
  // One made again with the same id and key is another connection.
  await a.connect({ id: CONNECTION, secrets: { token: 'token-of-a' } });
  expect(await read(a, S.long)).toMatchObject({ cell: 'A 4', cached: false });
});

it('F3-12 not kept: cacheSeconds 0, an error, more than 256 KB', async () => {
  await read(a, S.never);
  expect(await read(a, S.never)).toMatchObject({ cell: 'A 2', cached: false });

  const working = (count: number) => ({
    items: Array.from({ length: count }, () => ({ number: 'x'.repeat(1000) })),
  });
  out.answer({ status: 503 });
  expect((await a.app().rows(a.ws.members.sales, S.long)).status).toBe(422);
  // A row of 1,000 characters takes 1,005 bytes of JSON; 262,144 are kept.
  out.json(working(261));
  expect(await read(a, S.long), 'after the error').toMatchObject({ cached: false });
  expect(await read(a, S.long), '262,306 bytes').toMatchObject({ cached: false });
  out.json(working(260));
  expect(await read(a, S.long)).toMatchObject({ cached: false });
  expect(await read(a, S.long), '261,301 bytes').toMatchObject({ cached: true });
});

it('F3-12 exactly 256 KB is kept, one byte more is not; the 201st entry drops the first', async () => {
  const cache = rowsCache({ now: () => clock });
  let loads = 0;
  const load = (text: string) => async (): Promise<LoadedRows> => {
    loads += 1;
    return { rows: [[text]], truncated: false };
  };
  const cached = async (key: string, text = 'x') => {
    const res = await cache.read(key, 60, load(text));
    return 'cached' in res && res.cached;
  };
  // Six bytes of JSON around the text: `[["…"]]`; an `é` is two bytes.
  const full = `${'é'.repeat(1000)}${'x'.repeat(262_144 - 6 - 2000)}`;
  await cached('full', full);
  expect(await cached('full')).toBe(true);
  await cached('more', `${full}x`);
  expect(await cached('more')).toBe(false);
  // `full` and `more` are the two oldest; 198 more fill the cache.
  for (let i = 0; i < 198; i += 1) await cached(`k${i}`);
  loads = 0;
  expect(await cached('full'), 'the 200th entry drops nothing').toBe(true);
  await cached('one more');
  expect(loads).toBe(1);
  expect(await cached('more'), 'the second is still there').toBe(true);
  expect(await cached('k197')).toBe(true);
  expect(await cached('full'), 'the oldest is gone').toBe(false);
});

it('F3-12 what is kept is a copy: no reader can change what the next one gets', async () => {
  const cache = rowsCache({ now: () => clock });
  const loaded = { rows: [['x', 1, true, null]], truncated: true };
  const ask = () => cache.read('k', 60, async () => loaded);
  const first = await ask();
  const kept = { ...first, cached: true };
  const expected = structuredClone(kept);
  loaded.rows[0] = ['changed by the kind'];
  const second = await ask();
  expect(second).toEqual(expected);
  (second as { rows: unknown[][] }).rows[0]?.splice(0, 4, 'changed by a reader');
  expect(await ask()).toEqual(expected);
});

it('F3-13 ten equal calls at once make one outside call and one count', async () => {
  const inner = rowsCache({ now: () => clock });
  let asked = 0;
  let release = () => {};
  const all = new Promise<void>((resolve) => {
    release = resolve;
  });
  setSourceRows({
    read(key, seconds, load) {
      const answer = inner.read(key, seconds, load);
      asked += 1;
      if (asked === 10) release();
      return answer;
    },
  });
  // The server answers only once all ten have asked for the rows.
  out.answer(async () => {
    await all;
    return { status: 200, body: JSON.stringify({ items: [{ number: `call ${++calls}` }] }) };
  });
  const app = a.app();
  const replies = await Promise.all(
    Array.from({ length: 10 }, () => app.rows(a.ws.members.sales, S.twin)),
  );
  for (const reply of replies) {
    expect(reply.data).toMatchObject({ rows: [['call 1']], cached: false });
  }
  expect(calls).toBe(1);
  expect(app.counted('datasource_calls')).toBe(1);
  expect((await app.rows(a.ws.members.sales, S.twin)).data.cached).toBe(true);
});

it('F3-13 an error is shared by the calls that wait for it and by no later one', async () => {
  const cache = rowsCache({ now: () => clock });
  let loads = 0;
  const failing = async (): Promise<LoadedRows> => {
    loads += 1;
    return { error: 'timeout' };
  };
  const both = await Promise.all([cache.read('k', 60, failing), cache.read('k', 60, failing)]);
  expect(both).toEqual([{ error: 'timeout' }, { error: 'timeout' }]);
  expect(loads).toBe(1);
  const thrown = cache.read('k', 60, async () => {
    throw new Error('broken');
  });
  await expect(thrown).rejects.toThrow('broken');
  const good = await cache.read('k', 60, async () => ({ rows: [['x']], truncated: false }));
  expect(good).toMatchObject({ rows: [['x']], cached: false });
});
