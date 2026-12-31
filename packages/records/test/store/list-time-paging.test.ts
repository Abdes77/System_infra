// Paging a list sorted by a time (records.md §6.4): the pages together give every row exactly
// once and in order. The columns `created_at` and `updated_at` hold microseconds (a write stores
// the time of its transaction), while a row shows milliseconds (§2.1). A cursor that carried the
// shown time gave rows twice (ascending) or left rows out (descending).
import { commitChange, getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createRecordStore,
  type ListQuery,
  type RecordStore,
  type RecordTypeDef,
  ValidationError,
} from '../../src/index.ts';
import { tableOf } from '../../src/store/get.ts';
import { systemPolicy } from '../../src/system.ts';
import { sampleSchema } from '../../src/testing.ts';

const actor = { userId: newId(), staffId: null, requestId: 'test.list-time-paging' };
const STORAGES = ['json', 'table'] as const;
const DIRS = ['asc', 'desc'] as const;
const SIZES = [1, 2, 3, 7, 10, 50];

const storeOf = (db: TenantDb): RecordStore =>
  createRecordStore({ db, schema: sampleSchema(), policy: systemPolicy(), actor });
const typeIn = (storage: string): RecordTypeDef =>
  sampleSchema().types.find((t) => t.storage === storage) as RecordTypeDef;
const fieldIn = (type: RecordTypeDef, key: string): string =>
  type.fields.find((f) => f.key === key)?.id as string;

/** Every page of a query: the ids in the order given; stops after `most` rows. */
async function idsOf(store: RecordStore, q: ListQuery, most: number): Promise<string[]> {
  const ids: string[] = [];
  let cursor: string | null = null;
  while (ids.length <= most) {
    const got = await store.list({ ...q, ...(cursor ? { cursor } : {}) });
    ids.push(...got.rows.map((r) => r.id));
    if (got.nextCursor === null) return ids;
    cursor = got.nextCursor;
  }
  return ids;
}

/** Runs one statement over the table of the type in one `commitChange`. */
const sql = (
  db: TenantDb,
  type: RecordTypeDef,
  text: (table: string) => string,
  params: unknown[],
) =>
  commitChange(db, {
    actor,
    action: 'test.rows',
    object: { kind: 'type', id: type.id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await tx.query(text(tableOf(type)), params);
    },
    audit: () => ({}),
    events: () => [{ topic: 'record.updated', payload: { typeId: type.id } }],
  });

/** `n` rows of one transaction, all with the times `now()`, as a batch write leaves them. */
const writeTogether = (db: TenantDb, type: RecordTypeDef, n: number) =>
  sql(
    db,
    type,
    (table) =>
      `insert into ${table} (tenant_id, id, type_id, created_at, updated_at)
       select $1::uuid, x, $2::uuid, now(), now() from unnest($3::uuid[]) as u(x)`,
    [db.tenantId, type.id, Array.from({ length: n }, () => newId())],
  );

/** The ids in the order the list promises: the exact time, then the id ascending. */
async function expected(db: TenantDb, type: RecordTypeDef, column: string, dir: string) {
  const rows = await db.read((tx) =>
    tx.query<{ id: string }>(
      `select id::text as id from ${tableOf(type)}
        where type_id = $1::uuid and deleted_at is null order by ${column} ${dir}, id asc`,
      [type.id],
    ),
  );
  return rows.map((r) => r.id);
}

describe.each(STORAGES)('a list sorted by a time, on %s storage', (storage) => {
  const type = typeIn(storage);
  const tenants: TestTenant[] = [];
  const worlds: Record<string, { db: TenantDb; store: RecordStore }> = {};

  beforeAll(async () => {
    for (const name of ['one by one', 'in one transaction', 'both']) {
      const tenant = await createTestTenant();
      tenants.push(tenant);
      const db = getTenantDb(tenant.tenantId);
      const store = storeOf(db);
      worlds[name] = { db, store };
      if (name !== 'in one transaction') {
        for (let i = 0; i < 24; i++) await store.create(type.id, { values: {} });
      }
      if (name !== 'one by one') {
        await writeTogether(db, type, 23);
        await writeTogether(db, type, 11);
      }
    }
  });
  afterAll(async () => {
    for (const t of tenants) await purgeTenant(t.tenantId);
  });

  describe.each(['one by one', 'in one transaction', 'both'])('rows written %s', (name) => {
    describe.each([
      ['createdAt', 'created_at'],
      ['updatedAt', 'updated_at'],
    ])('%s', (field, column) => {
      it.each(DIRS)('%s: pages of every size give each row once, in order', async (dir) => {
        const { db, store } = worlds[name] as { db: TenantDb; store: RecordStore };
        const want = await expected(db, type, column, dir);
        const got: Record<number, string[]> = {};
        for (const limit of SIZES) {
          got[limit] = await idsOf(
            store,
            { typeId: type.id, sort: [{ field, dir }], limit },
            want.length,
          );
        }
        expect(got).toEqual(Object.fromEntries(SIZES.map((s) => [s, want])));
      });
    });
  });
});

/** `cursor` with its position changed by `edit`, as a caller could send it. */
function edited(cursor: string, edit: (c: { k: unknown[]; id: string }) => void): string {
  const c = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  edit(c);
  return Buffer.from(JSON.stringify(c), 'utf8').toString('base64url');
}
const positionOf = (cursor: string | null): { k: unknown[]; id: string } =>
  JSON.parse(Buffer.from(cursor as string, 'base64url').toString('utf8'));

/** The issues of the ValidationError `fn` throws; what it answered otherwise. */
async function issuesOf(fn: () => Promise<unknown>): Promise<unknown> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ValidationError) return e.issues;
    throw e;
  }
}

describe.each(STORAGES)('the cursor of a list sorted by a time, on %s storage', (storage) => {
  const type = typeIn(storage);
  let tenant: TestTenant;
  let db: TenantDb;
  let store: RecordStore;
  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    store = storeOf(db);
    // The microseconds never end in 000, so a value cut to milliseconds is not the column's.
    await sql(
      db,
      type,
      (table) =>
        `insert into ${table} (tenant_id, id, type_id, created_at, updated_at)
         select $1::uuid, x, $2::uuid, t, t from (select x, timestamptz '2026-03-04 05:06:07.123456Z'
           + (n / 4) * interval '1 microsecond' as t
           from unnest($3::uuid[]) with ordinality as u(x, n)) v`,
      [db.tenantId, type.id, Array.from({ length: 12 }, () => newId())],
    );
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  const q = (dir: 'asc' | 'desc', cursor?: string): ListQuery => ({
    typeId: type.id,
    sort: [{ field: 'createdAt', dir }],
    limit: 5,
    ...(cursor ? { cursor } : {}),
  });

  it.each(DIRS)('%s: it carries the whole time, the row shows milliseconds (§2.1)', async (dir) => {
    const page = await store.list(q(dir));
    expect(page.rows.map((r) => r.createdAt)).toEqual(
      Array.from({ length: 5 }, () => '2026-03-04T05:06:07.123Z'),
    );
    expect(Object.keys(page.rows[0] ?? {}).sort()).toEqual(
      Object.keys((await store.get(type.id, page.rows[0]?.id as string)) ?? {}).sort(),
    );
    const at = positionOf(page.nextCursor);
    expect(at.id).toBe(page.rows.at(-1)?.id);
    expect(at.k).toEqual([expect.stringMatching(/^2026-03-04T05:06:07\.12345[6-9]Z$/)]);
  });

  it.each(DIRS)('%s: a cursor of milliseconds (the old form) is refused', async (dir) => {
    const cursor = (await store.list(q(dir))).nextCursor as string;
    const old = edited(cursor, (c) => {
      c.k = ['2026-03-04T05:06:07.123Z'];
    });
    const refused = [{ path: 'cursor', code: 'invalid_cursor' }];
    expect(await issuesOf(() => store.list(q(dir, old)))).toEqual(refused);
    for (const bad of [
      '2026-02-30T05:06:07.123456Z',
      '2026-03-04T05:06:07.1234567Z',
      '2026-03-04 05:06:07.123456',
      '2026-03-04T05:06:07.123456Z\n',
      '0000-03-04T05:06:07.123456Z',
      'now',
      1772600767123,
      ['2026-03-04T05:06:07.123456Z'],
    ]) {
      const c = edited(cursor, (x) => {
        x.k = [bad];
      });
      expect(await issuesOf(() => store.list(q(dir, c))), String(bad)).toEqual(refused);
    }
    // The cursor itself still answers, and the list starts again without one.
    expect((await store.list(q(dir, cursor))).rows).toHaveLength(5);
    expect((await store.list(q(dir))).rows).toHaveLength(5);
  });
});

/** Values that differ late or are easily rounded, per kind; `undefined`: no value. */
const HARD: Record<string, unknown[]> = {
  number: [
    0.1 + 0.2,
    0.3,
    1e-7,
    1.0000000000000002,
    9007199254740991,
    -9007199254740991,
    5e-324,
    undefined,
  ],
  money: [
    { amount: 9007199254740991, currency: 'EUR' },
    { amount: 9007199254740990, currency: 'EUR' },
    { amount: -1, currency: 'USD' },
    { amount: 1, currency: 'JPY' },
    undefined,
  ],
  text: ['Ä', 'A\u0308', 'a', 'A', 'ä', 'z', '\u{1F600}', 'a b', 'ab', undefined],
  date: ['0001-01-01', '9999-12-31', '2026-02-28', undefined],
  date_time: [
    '0001-01-01T00:00:00.001Z',
    '9999-12-31T23:59:59.999Z',
    '2026-03-04T05:06:07.123Z',
    '2026-03-04T05:06:07.124Z',
    undefined,
  ],
  boolean: [true, false, undefined],
};

describe.each(STORAGES)('every other sort key, on %s storage', (storage) => {
  const type = typeIn(storage);
  let tenant: TestTenant;
  let db: TenantDb;
  let store: RecordStore;
  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    store = storeOf(db);
    for (let i = 0; i < 20; i++) {
      const values = Object.entries(HARD).flatMap(([key, all]) => {
        const v = all[i % all.length];
        return v === undefined ? [] : [[fieldIn(type, key), v]];
      });
      await store.create(type.id, { values: Object.fromEntries(values) });
    }
    if (storage === 'table') {
      // A typed column may hold what SQL wrote: a time to the microsecond, many rows of one.
      await sql(
        db,
        type,
        (table) => `update ${table} set c_timestamptz = now() where type_id = $1::uuid
          and id in (select id from ${table} where type_id = $1::uuid order by id limit 9)`,
        [type.id],
      );
    }
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  describe.each(Object.keys(HARD))('%s', (key) => {
    it.each(DIRS)('%s: pages of every size give the rows of one page', async (dir) => {
      const sort = [{ field: fieldIn(type, key), dir }];
      const whole = await store.list({ typeId: type.id, sort, limit: 200 });
      const want = whole.rows.map((r) => r.id);
      expect(new Set(want).size).toBe(20);
      for (const limit of [1, 2, 3, 7]) {
        const got = await idsOf(store, { typeId: type.id, sort, limit }, 20);
        expect(got, `pages of ${limit}`).toEqual(want);
      }
    });
  });

  it('a time as the second key', async () => {
    const sort = [
      { field: fieldIn(type, 'boolean'), dir: 'desc' as const },
      { field: 'updatedAt', dir: 'asc' as const },
    ];
    const want = (await store.list({ typeId: type.id, sort, limit: 200 })).rows.map((r) => r.id);
    for (const limit of [1, 3]) {
      expect(await idsOf(store, { typeId: type.id, sort, limit }, 20)).toEqual(want);
    }
  });
});
