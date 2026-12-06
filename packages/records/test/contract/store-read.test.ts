// Frozen contract test: docs/contracts/records.md §6.1 to §6.6 and §6.10 (R8, R35, R36). The read
// side of the record store on both storage settings: every list case of store-cases.json, keyset
// paging, cursors, limits, `get`, `labels`, and soft-deleted rows that never come back.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createRecordStore,
  type ListQuery,
  NotFoundError,
  type RawRecordOptions,
  type RecordRow,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
  ValidationError,
} from '../../src/index.ts';
import { systemPolicy } from '../../src/system.ts';
import { insertRawRecord, sampleSchema } from '../../src/testing.ts';
import table from './store-cases.json';
import { STORAGES, sampleType, valuesById, withIds } from './support.ts';

const actor = { userId: table.userId, staffId: null, requestId: 'contract.store-read' };
const storeOf = (db: TenantDb, schema: SchemaView = sampleSchema()): RecordStore =>
  createRecordStore({ db, schema, policy: systemPolicy(), actor, now: () => new Date(table.now) });
const otherStorage = (storage: string) => (storage === 'json' ? 'table' : 'json');

/** The first issue of the ValidationError `fn` throws, as `{ path, code }`; else what happened. */
async function issueOf(fn: () => Promise<unknown>): Promise<unknown> {
  try {
    await fn();
  } catch (e) {
    if (e instanceof ValidationError) return { path: e.issues[0]?.path, code: e.issues[0]?.code };
    return e;
  }
  return 'no error was thrown';
}

/** Every page of a query, `limit(n)` rows at a time (undefined: the default), checked as read. */
async function readAll(store: RecordStore, q: ListQuery, limit?: (page: number) => number) {
  const rows: RecordRow[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 1000; page++) {
    const size = limit?.(page);
    const got = await store.list({
      ...q,
      ...(cursor ? { cursor } : {}),
      ...(size ? { limit: size } : {}),
    });
    // Only a first page may be empty, and only when nothing matches.
    if (got.rows.length === 0) expect([page, got.nextCursor]).toEqual([0, null]);
    if (size !== undefined) expect(got.rows.length).toBeLessThanOrEqual(size);
    rows.push(...got.rows);
    if (got.nextCursor === null) return rows;
    if (size !== undefined) expect(got.rows.length, `page ${page} is full`).toBe(size);
    cursor = got.nextCursor;
  }
  throw new Error('more than 1000 pages');
}

type RawRow = Omit<RawRecordOptions, 'id' | 'schema'> & { values: object };
/** Writes the rows with `insertRawRecord`, with ids that ascend in the order given. */
const insertInOrder = async (db: TenantDb, type: RecordTypeDef, rows: RawRow[]) => {
  const ids = rows.map(() => newId()).sort();
  const out: RecordRow[] = [];
  for (const [i, { values, ...system }] of rows.entries()) {
    out.push(
      await insertRawRecord(db, type.id, valuesById(type, values), {
        ...system,
        id: ids[i] as string,
      }),
    );
  }
  return out;
};

describe.each(STORAGES)('store list, get and labels on %s storage', (storage) => {
  let tenant: TestTenant;
  let store: RecordStore;
  let type: RecordTypeDef;
  let other: RecordTypeDef;
  let otherRow: RecordRow;
  const byKey: Record<string, RecordRow> = {};
  const keyOf: Record<string, string> = {};

  beforeAll(async () => {
    tenant = await createTestTenant();
    const db = getTenantDb(tenant.tenantId);
    type = sampleType(storage);
    other = sampleType(otherStorage(storage));
    const rows = table.rows.map(({ deleted, createdAt, values }) => ({
      values,
      createdAt,
      ...(deleted ? { deletedAt: createdAt } : {}),
    }));
    for (const [i, row] of (await insertInOrder(db, type, rows)).entries()) {
      const key = table.rows[i]?.key as string;
      byKey[key] = row;
      keyOf[row.id] = key;
    }
    otherRow = (await insertInOrder(db, other, [{ values: { text: 'other' } }]))[0] as RecordRow;
    store = storeOf(db);
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it.each(table.list)('$name ($clause)', async (c) => {
    const q = { typeId: type.id, ...withIds(type, c.query) } as ListQuery;
    if (Array.isArray(c.expected)) {
      expect((await readAll(store, q)).map((r) => keyOf[r.id])).toEqual(c.expected);
    } else {
      expect(await issueOf(() => store.list(q))).toMatchObject({ code: c.expected.error });
    }
  });

  it('answers the rows as RecordRow with the stored values (§6.1, §2.1, R35)', async () => {
    const { rows } = await store.list({ typeId: type.id });
    expect(rows).toEqual(['r01', 'r02', 'r03', 'r04', 'r05', 'r06', 'r07'].map((k) => byKey[k]));
  });

  it('a filter error is a ValidationError at path filter (§6.2, §4.6)', async () => {
    const filter = { v: 1, root: { op: 'eq', left: { field: 'nope' }, right: { value: 'x' } } };
    const q = { typeId: type.id, filter } as ListQuery;
    expect(await issueOf(() => store.list(q))).toEqual({ path: 'filter', code: 'unknown_field' });
    const bad = { typeId: type.id, filter: { v: 2, root: filter.root } } as unknown as ListQuery;
    expect(await issueOf(() => store.list(bad))).toEqual({
      path: 'filter',
      code: 'unsupported_version',
    });
  });

  it('refuses a fourth sort key and another dir as invalid_sort (§6.3)', async () => {
    const keys = ['$number', '$date', '$text', '$boolean'].map((f) => ({ field: f, dir: 'asc' }));
    const four = { typeId: type.id, sort: withIds(type, keys) } as ListQuery;
    expect(await issueOf(() => store.list(four))).toEqual({ path: 'sort', code: 'invalid_sort' });
    const sort = withIds(type, [{ field: '$number', dir: 'up' }]);
    const dir = { typeId: type.id, sort } as unknown as ListQuery;
    expect(await issueOf(() => store.list(dir))).toEqual({ path: 'sort', code: 'invalid_sort' });
  });

  it('get answers the row, or null for a deleted, unknown, foreign or malformed id (§6.6, §6.10)', async () => {
    for (const key of ['r01', 'r05', 'r06']) {
      expect(await store.get(type.id, byKey[key]?.id as string)).toEqual(byKey[key]);
    }
    expect(await store.get(type.id, byKey.r08?.id as string)).toBeNull();
    expect(await store.get(type.id, newId())).toBeNull();
    expect(await store.get(type.id, otherRow.id)).toBeNull();
    expect(await store.get(type.id, 'not-a-uuid')).toBeNull();
    expect(await store.get(other.id, otherRow.id)).toEqual(otherRow);
  });

  it('labels maps existing ids to the label field, "" without a value (§6.6, §6.10)', async () => {
    const ids = ['r01', 'r05', 'r06', 'r08'].map((k) => byKey[k]?.id as string);
    const got = await store.labels(type.id, [...ids, newId(), otherRow.id]);
    expect(got).toEqual({
      [ids[0] as string]: 'apple',
      [ids[1] as string]: '',
      [ids[2] as string]: 'Äpfel',
    });
    expect(await store.labels(type.id, [])).toEqual({});
  });

  it('labels takes at most 200 ids (§6.6)', async () => {
    const id = byKey.r01?.id as string;
    const many = [id, ...Array.from({ length: 199 }, () => newId())];
    expect(await store.labels(type.id, many)).toEqual({ [id]: 'apple' });
    const more = [...many, newId()];
    expect(await issueOf(() => store.labels(type.id, more))).toEqual({
      path: 'ids',
      code: 'out_of_range',
    });
  });

  it('labels are "" for a type without labelFieldId (§6.6)', async () => {
    const schema = {
      types: sampleSchema().types.map(({ labelFieldId: _, ...rest }): RecordTypeDef => rest),
    };
    const id = byKey.r01?.id as string;
    expect(await storeOf(getTenantDb(tenant.tenantId), schema).labels(type.id, [id])).toEqual({
      [id]: '',
    });
  });

  it('a soft-deleted row matches no filter (§6.10)', async () => {
    const root = { op: 'eq', left: { field: '$number' }, right: { value: 100 } };
    const q = { typeId: type.id, filter: withIds(type, { v: 1, root }) } as ListQuery;
    expect(await store.list(q)).toEqual({ rows: [], nextCursor: null });
  });

  it('a type that is not in the schema is NotFoundError (§6.1)', async () => {
    const typeId = newId();
    await expect(store.list({ typeId })).rejects.toBeInstanceOf(NotFoundError);
    await expect(store.get(typeId, byKey.r01?.id as string)).rejects.toBeInstanceOf(NotFoundError);
    await expect(store.labels(typeId, [])).rejects.toBeInstanceOf(NotFoundError);
  });
});

// 25 rows with ties and missing values in every sort field: `undefined` is no value.
const OPTIONS = ['todo', 'doing', 'done'];
const DATES = ['2026-03-01', '2026-01-15', '2026-02-01'];
const PAGING_ROWS = Array.from({ length: 25 }, (_, i) => ({
  number: i % 5 === 0 ? undefined : i % 3,
  date: i % 4 === 3 ? undefined : DATES[i % 4],
  boolean: i % 7 === 6 ? undefined : i % 2 === 0,
  choice: i % 6 === 5 ? undefined : OPTIONS[(i >> 1) % 3],
}));
type PagingValues = (typeof PAGING_ROWS)[number];
type PagingCase = {
  name: string;
  sort: { field: string; dir: 'asc' | 'desc' }[];
  only?: (v: PagingValues) => boolean;
};
const NUMBER_GTE_1 = { v: 1, root: { op: 'gte', left: { field: '$number' }, right: { value: 1 } } };
/** `'choice desc, date asc'` as a sort; the names are short keys or `id`. */
const sortOf = (spec: string) =>
  spec.split(', ').map((part) => {
    const [field, dir] = part.split(' ') as [string, 'asc' | 'desc'];
    return { field: field === 'id' ? 'id' : `$${field}`, dir };
  });
const PAGING: PagingCase[] = [
  { name: 'no sort', sort: [] },
  ...['number asc', 'number desc', 'choice desc, date asc', 'boolean asc, number desc, date desc']
    .concat('id desc')
    .map((name) => ({ name, sort: sortOf(name) })),
  {
    name: 'date desc under a filter',
    sort: sortOf('date desc'),
    only: (v) => (v.number ?? 0) >= 1,
  },
];

/** The order of §6.3 computed here: values per key, no value last, then id ascending. */
function expectedOrder(rows: { id: string; v: PagingValues }[], c: PagingCase): string[] {
  const keyValue = (r: { id: string; v: PagingValues }, field: string) => {
    if (field === 'id') return r.id;
    const v = r.v[field.slice(1) as keyof PagingValues];
    return field === '$choice' && v !== undefined ? OPTIONS.indexOf(v as string) : v;
  };
  return rows
    .filter((r) => c.only?.(r.v) ?? true)
    .sort((a, b) => {
      for (const { field, dir } of c.sort) {
        const [x, y] = [keyValue(a, field), keyValue(b, field)];
        if (x === y) continue;
        if (x === undefined) return 1;
        if (y === undefined) return -1;
        return (x < y ? -1 : 1) * (dir === 'asc' ? 1 : -1);
      }
      return a.id < b.id ? -1 : 1;
    })
    .map((r) => r.id);
}

describe.each(STORAGES)('keyset paging and cursors on %s storage', (storage) => {
  let tenant: TestTenant;
  let store: RecordStore;
  let type: RecordTypeDef;
  let rows: { id: string; v: PagingValues }[];
  const queryOf = (c: PagingCase): ListQuery => ({
    typeId: type.id,
    ...(c.only ? { filter: withIds(type, NUMBER_GTE_1) as ListQuery['filter'] } : {}),
    sort: withIds(type, c.sort),
  });

  beforeAll(async () => {
    tenant = await createTestTenant();
    const db = getTenantDb(tenant.tenantId);
    type = sampleType(storage);
    const defined = (v: PagingValues) =>
      Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined));
    const written = await insertInOrder(
      db,
      type,
      PAGING_ROWS.map((v) => ({ values: defined(v) })),
    );
    rows = written.map((r, i) => ({ id: r.id, v: PAGING_ROWS[i] as PagingValues }));
    store = storeOf(db);
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it.each(PAGING)(
    'pages of every size from 1 to 7 give each row once, in order: $name (§6.3, §6.4, R8)',
    async (c) => {
      const want = expectedOrder(rows, c);
      expect(want.length).toBeGreaterThan(7);
      for (let size = 1; size <= 7; size++) {
        const got = await readAll(store, queryOf(c), () => size);
        expect(
          got.map((r) => r.id),
          `pages of ${size}`,
        ).toEqual(want);
      }
    },
  );

  it('the limit may change from page to page (§6.4)', async () => {
    const c = PAGING[4] as PagingCase;
    const sizes = [3, 1, 7, 2, 5, 4, 6];
    const got = await readAll(store, queryOf(c), (page) => sizes[page % sizes.length] as number);
    expect(got.map((r) => r.id)).toEqual(expectedOrder(rows, c));
  });

  it('nextCursor is null exactly when no row follows (§6.4)', async () => {
    const q = queryOf(PAGING[0] as PagingCase);
    expect((await store.list({ ...q, limit: 25 })).nextCursor).toBeNull();
    expect((await store.list({ ...q, limit: 24 })).nextCursor).not.toBeNull();
    const first = await store.list({ ...q, limit: 20 });
    const rest = await store.list({ ...q, limit: 5, cursor: first.nextCursor as string });
    expect([rest.rows.length, rest.nextCursor]).toEqual([5, null]);
  });

  it('a cursor is base64url JSON of v, q, k and id of the last row (§6.4)', async () => {
    const c = PAGING[3] as PagingCase;
    const page = await store.list({ ...queryOf(c), limit: 4 });
    const last = rows.find((r) => r.id === page.rows.at(-1)?.id);
    const cursor = JSON.parse(Buffer.from(page.nextCursor as string, 'base64url').toString('utf8'));
    expect(Object.keys(cursor).sort()).toEqual(['id', 'k', 'q', 'v']);
    expect(cursor).toMatchObject({
      v: 1,
      id: last?.id,
      k: [last?.v.choice ?? null, last?.v.date ?? null],
    });
  });

  it('a cursor is refused on another query and when it does not decode (§6.4)', async () => {
    const c = PAGING[1] as PagingCase;
    const cursor = (await store.list({ ...queryOf(c), limit: 3 })).nextCursor as string;
    const other = sampleType(otherStorage(storage));
    const refused: ListQuery[] = [
      { ...queryOf(PAGING[2] as PagingCase), cursor },
      { ...queryOf({ ...c, only: () => true }), cursor },
      { typeId: other.id, sort: withIds(other, c.sort), cursor },
      { ...queryOf(c), cursor: 'not a cursor!' },
      { ...queryOf(c), cursor: Buffer.from('hello', 'utf8').toString('base64url') },
    ];
    for (const q of refused) {
      expect(await issueOf(() => store.list(q))).toEqual({
        path: 'cursor',
        code: 'invalid_cursor',
      });
    }
    expect((await store.list({ ...queryOf(c), cursor, limit: 3 })).rows).toHaveLength(3);
  });
});

describe.each(STORAGES)('list limits on %s storage', (storage) => {
  let tenant: TestTenant;
  let store: RecordStore;
  let type: RecordTypeDef;

  beforeAll(async () => {
    tenant = await createTestTenant();
    const db = getTenantDb(tenant.tenantId);
    type = sampleType(storage);
    await insertInOrder(
      db,
      type,
      Array.from({ length: 60 }, (_, i) => ({ values: { number: i } })),
    );
    store = storeOf(db);
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('the default limit is 50 (§6.5)', async () => {
    const first = await store.list({ typeId: type.id });
    expect(first.rows).toHaveLength(50);
    const rest = await store.list({ typeId: type.id, cursor: first.nextCursor as string });
    expect([rest.rows.length, rest.nextCursor]).toEqual([10, null]);
  });

  it('a limit from 1 to 200 is taken as it is (§6.5)', async () => {
    for (const [limit, n] of Object.entries({ 1: 1, 7: 7, 60: 60, 200: 60 })) {
      const { rows } = await store.list({ typeId: type.id, limit: Number(limit) });
      expect(rows, `limit ${limit}`).toHaveLength(n);
    }
  });

  it.each([0, -1, 1.5, 201, 1000, Number.NaN, '5'])(
    'limit %s is refused, never clamped (§6.5)',
    async (limit) => {
      const q = { typeId: type.id, limit } as ListQuery;
      expect(await issueOf(() => store.list(q))).toEqual({ path: 'limit', code: 'out_of_range' });
    },
  );
});
