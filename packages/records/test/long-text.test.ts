// Long text in `data_long` (design part-02 2.20; records.md §1.4, §5, §7.2). In the split layout a
// save of a `json` type puts each long-text value in `data_long` and takes it out of `data`; a
// read takes `data_long` first, then `data`, so a value saved before the split (one that
// `insertRawRecord` writes, all in `data`) is read, filtered on and listed, and moves the next
// time its record is saved. In the legacy layout nothing changes. Results are the same in both.
import { type Actor, getTenantDb, type TenantDb, type TenantReadTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type AccessPolicy,
  createRecordStore,
  type Expr,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
} from '../src/index.ts';
import { fieldSql } from '../src/sql/field-sql.ts';
import { systemPolicy } from '../src/system.ts';
import { insertRawRecord, sampleSchema } from '../src/testing.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

type Layout = 'legacy' | 'split';
const LAYOUTS: readonly Layout[] = ['legacy', 'split'];
const ACTOR: Actor = { userId: newId(), staffId: null, requestId: 'test.long-text' };

const sample = sampleSchema();
const JSON_TYPE = sample.types.find((t) => t.storage === 'json') as RecordTypeDef;
const fid = (key: string): string => {
  const field = JSON_TYPE.fields.find((f) => f.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field.id;
};
const TEXT = fid('text');
const LONG = fid('long_text');
const NUMBER = fid('number');
const VIEW: SchemaView = { types: [JSON_TYPE] };
/** The same type without its long-text field. */
const PLAIN_TYPE: RecordTypeDef = {
  ...JSON_TYPE,
  fields: JSON_TYPE.fields.filter((f) => f.id !== LONG),
};

const contains = (value: string): Expr => ({
  v: 1,
  root: { op: 'contains', left: { field: LONG }, right: { value } },
});
// `longText` has no `eq` (records.md §2.1: contains, startsWith); `startsWith` with the whole
// text is the exact match.
const equals = (value: string): Expr => ({
  v: 1,
  root: { op: 'startsWith', left: { field: LONG }, right: { value } },
});
const empty: Expr = { v: 1, root: { op: 'empty', arg: { field: LONG } } };

interface Sent {
  text: string;
  params: unknown[];
}
/** A handle on `db` that records every statement its read transactions send. */
function recording(db: TenantDb): { db: TenantDb; sent: Sent[] } {
  const sent: Sent[] = [];
  return {
    sent,
    db: {
      tenantId: db.tenantId,
      read: (fn) =>
        db.read((tx) =>
          fn({
            tenantId: tx.tenantId,
            storage: tx.storage,
            query: (text, params = []) => {
              sent.push({ text, params: [...params] });
              return tx.query(text, params);
            },
          } satisfies TenantReadTx),
        ),
    },
  };
}

interface Pinned {
  layout: Layout;
  tenantId: string;
  db: TenantDb;
  store: RecordStore;
}
const pinned = {} as Record<Layout, Pinned>;
const storeOf = (db: TenantDb, schema: SchemaView, policy: AccessPolicy = systemPolicy()) =>
  createRecordStore({ db, schema, policy, actor: ACTOR });

/** Plain SQL as the migrator, with the tenant set; `commit` keeps what it wrote. */
function asMigrator<T>(
  tenantId: string,
  text: string,
  params: unknown[] = [],
  commit = false,
): Promise<T[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const rows = (await c.query(text, params)) as T[];
      await c.query(commit ? 'commit' : 'rollback');
      return rows;
    } catch (e) {
      await c.query('rollback');
      throw e;
    }
  });
}

/** The two columns of a record as stored; `data_long` is null where the layout has none. */
async function stored(p: Pinned, id: string) {
  const table = p.layout === 'split' ? 'records_v2' : 'records';
  const long = p.layout === 'split' ? 'data_long::text' : 'null::text';
  const [row] = await asMigrator<{ data: string; data_long: string | null }>(
    p.tenantId,
    `select data::text as data, ${long} as data_long from tenant.${table} where id = $1::uuid`,
    [id],
  );
  if (!row) throw new Error('no such record');
  return {
    data: JSON.parse(row.data) as Record<string, unknown>,
    dataLong:
      row.data_long === null ? null : (JSON.parse(row.data_long) as Record<string, unknown>),
  };
}

/** The `changes` of the audit rows of a record, oldest first. */
async function changesOf(p: Pinned, id: string): Promise<Record<string, unknown>[]> {
  const rows = await asMigrator<{ detail: string }>(
    p.tenantId,
    `select detail::text as detail from tenant.audit_log where object_id = $1 and action <> 'record.raw_insert' order by at, id`,
    [id],
  );
  return rows.map((r) => (JSON.parse(r.detail) as { changes: Record<string, unknown> }).changes);
}

const create = (p: Pinned, values: Record<string, unknown>) =>
  p.store.create(JSON_TYPE.id, { values });
const ids = async (p: Pinned, filter?: Expr) =>
  (
    await p.store.list({ typeId: JSON_TYPE.id, filter, sort: [{ field: TEXT, dir: 'asc' }] })
  ).rows.map((r) => r.values[TEXT]);

vi.stubEnv('RECORD_INDEX', '');

beforeAll(async () => {
  for (const layout of LAYOUTS) {
    // `data` and `data_long` are columns of the shared record table.
    const tenant = await createTestTenant({ placement: 'shared' });
    await setRecordStorage(tenant.tenantId, layout);
    const db = getTenantDb(tenant.tenantId);
    pinned[layout] = { layout, tenantId: tenant.tenantId, db, store: storeOf(db, VIEW) };
  }
}, 30_000);
afterAll(async () => {
  for (const layout of LAYOUTS) if (pinned[layout]) await purgeTenant(pinned[layout].tenantId);
});

describe.each(LAYOUTS)('long text in a %s tenant', (layout) => {
  const p = () => pinned[layout];
  const split = layout === 'split';

  it('create writes the long text to data_long (split) or data (legacy)', async () => {
    const row = await create(p(), { [TEXT]: 'a-created', [LONG]: 'needle in a haystack' });
    expect(row.values).toEqual({ [TEXT]: 'a-created', [LONG]: 'needle in a haystack' });
    const s = await stored(p(), row.id);
    if (split) {
      expect(s.data).toEqual({ [TEXT]: 'a-created' });
      expect(s.dataLong).toEqual({ [LONG]: 'needle in a haystack' });
    } else {
      expect(s.data).toEqual({ [TEXT]: 'a-created', [LONG]: 'needle in a haystack' });
      expect(s.dataLong).toBeNull();
    }
    expect((await p().store.get(JSON_TYPE.id, row.id))?.values).toEqual(row.values);
    expect((await p().store.getMany(JSON_TYPE.id, [row.id]))[0]?.values).toEqual(row.values);
  });

  it('a value placed in data by plain SQL is read, filtered on and listed', async () => {
    const before = await insertRawRecord(p().db, JSON_TYPE.id, {
      [TEXT]: 'b-before-split',
      [LONG]: 'older needle text',
    });
    const none = await insertRawRecord(p().db, JSON_TYPE.id, { [TEXT]: 'c-without' });
    const s = await stored(p(), before.id);
    expect(s.data).toEqual({ [TEXT]: 'b-before-split', [LONG]: 'older needle text' });
    if (split) expect(s.dataLong).toEqual({});

    expect((await p().store.get(JSON_TYPE.id, before.id))?.values[LONG]).toBe('older needle text');
    expect(await ids(p(), contains('needle'))).toEqual(['a-created', 'b-before-split']);
    expect(await ids(p(), equals('older needle text'))).toEqual(['b-before-split']);
    expect(await ids(p(), empty)).toEqual(['c-without']);
    expect(await ids(p())).toEqual(['a-created', 'b-before-split', 'c-without']);
    const page = await p().store.list({ typeId: JSON_TYPE.id });
    expect(page.rows.find((r) => r.id === before.id)?.values[LONG]).toBe('older needle text');
    expect(page.rows.find((r) => r.id === none.id)?.values).toEqual({ [TEXT]: 'c-without' });
    // A total filtered on the field reads it too.
    const totals = await p().store.totals({
      typeId: JSON_TYPE.id,
      filter: contains('older needle'),
      measures: [{ fn: 'count' }],
    });
    expect(totals.groups).toEqual([{ key: null, values: [1] }]);
  });

  it('setting a value that sits in data moves it to data_long; the audit shows the old value', async () => {
    const raw = await insertRawRecord(p().db, JSON_TYPE.id, {
      [TEXT]: 'd-move',
      [LONG]: 'sat in data',
    });
    const row = await p().store.update(JSON_TYPE.id, raw.id, {
      expectedVersion: 1,
      values: { [LONG]: 'now moved' },
    });
    expect(row.values).toEqual({ [TEXT]: 'd-move', [LONG]: 'now moved' });
    const s = await stored(p(), raw.id);
    if (split) {
      expect(s.data).toEqual({ [TEXT]: 'd-move' });
      expect(s.dataLong).toEqual({ [LONG]: 'now moved' });
    } else {
      expect(s.data).toEqual({ [TEXT]: 'd-move', [LONG]: 'now moved' });
    }
    expect(await changesOf(p(), raw.id)).toEqual([{ [LONG]: ['sat in data', 'now moved'] }]);
    expect((await p().store.get(JSON_TYPE.id, raw.id))?.values[LONG]).toBe('now moved');
    expect(await ids(p(), equals('sat in data'))).toEqual([]);
    expect(await ids(p(), equals('now moved'))).toEqual(['d-move']);
    // A second save changes it in place.
    await p().store.update(JSON_TYPE.id, raw.id, {
      expectedVersion: 2,
      values: { [LONG]: 'again' },
    });
    expect((await stored(p(), raw.id)).data[LONG]).toBe(split ? undefined : 'again');
    expect((await p().store.get(JSON_TYPE.id, raw.id))?.values[LONG]).toBe('again');
  });

  it('clearing a value leaves none, while it sits in data or in data_long', async () => {
    const inData = await insertRawRecord(p().db, JSON_TYPE.id, {
      [TEXT]: 'e-clear-data',
      [LONG]: 'old in data',
    });
    const cleared = await p().store.update(JSON_TYPE.id, inData.id, {
      expectedVersion: 1,
      values: { [LONG]: null },
    });
    expect(cleared.values).toEqual({ [TEXT]: 'e-clear-data' });
    expect(await stored(p(), inData.id)).toEqual({
      data: { [TEXT]: 'e-clear-data' },
      dataLong: split ? {} : null,
    });
    expect((await p().store.get(JSON_TYPE.id, inData.id))?.values).toEqual({
      [TEXT]: 'e-clear-data',
    });
    expect(await changesOf(p(), inData.id)).toEqual([{ [LONG]: ['old in data', null] }]);

    const inLong = await create(p(), { [TEXT]: 'f-clear-long', [LONG]: 'old in long' });
    await p().store.update(JSON_TYPE.id, inLong.id, {
      expectedVersion: 1,
      values: { [LONG]: null },
    });
    expect(await stored(p(), inLong.id)).toEqual({
      data: { [TEXT]: 'f-clear-long' },
      dataLong: split ? {} : null,
    });
    expect((await p().store.get(JSON_TYPE.id, inLong.id))?.values).toEqual({
      [TEXT]: 'f-clear-long',
    });
    expect(await changesOf(p(), inLong.id)).toEqual([
      { [TEXT]: [null, 'f-clear-long'], [LONG]: [null, 'old in long'] },
      { [LONG]: ['old in long', null] },
    ]);
    expect(await ids(p(), empty)).toContain('f-clear-long');
    expect(await ids(p(), empty)).toContain('e-clear-data');
  });

  it('a patch of another field leaves the long text where it is', async () => {
    const inData = await insertRawRecord(p().db, JSON_TYPE.id, {
      [TEXT]: 'g-data',
      [LONG]: 'stays in data',
    });
    const inLong = await create(p(), { [TEXT]: 'h-long', [LONG]: 'stays in long' });
    for (const [id, text] of [
      [inData.id, 'g-data'],
      [inLong.id, 'h-long'],
    ] as const) {
      const before = await stored(p(), id);
      const row = await p().store.update(JSON_TYPE.id, id, {
        expectedVersion: 1,
        values: { [NUMBER]: 7 },
      });
      expect(row.values[LONG]).toBe(text === 'g-data' ? 'stays in data' : 'stays in long');
      expect(await stored(p(), id)).toEqual({
        data: { ...before.data, [NUMBER]: 7 },
        dataLong: before.dataLong,
      });
    }
    expect(await ids(p(), contains('stays in'))).toEqual(['g-data', 'h-long']);
  });

  it('a patch of the long text and other fields together moves the one and keeps the rest', async () => {
    const raw = await insertRawRecord(p().db, JSON_TYPE.id, {
      [TEXT]: 'j-mixed',
      [NUMBER]: 3,
      [LONG]: 'mixed before',
    });
    const row = await p().store.update(JSON_TYPE.id, raw.id, {
      expectedVersion: 1,
      values: { [TEXT]: 'j-mixed-2', [NUMBER]: null, [LONG]: 'mixed after' },
    });
    expect(row.values).toEqual({ [TEXT]: 'j-mixed-2', [LONG]: 'mixed after' });
    expect(await stored(p(), raw.id)).toEqual(
      split
        ? { data: { [TEXT]: 'j-mixed-2' }, dataLong: { [LONG]: 'mixed after' } }
        : { data: { [TEXT]: 'j-mixed-2', [LONG]: 'mixed after' }, dataLong: null },
    );
    // A clear of the long text with a set of another field leaves no long text anywhere.
    await p().store.update(JSON_TYPE.id, raw.id, {
      expectedVersion: 2,
      values: { [NUMBER]: 4, [LONG]: null },
    });
    expect(await stored(p(), raw.id)).toEqual({
      data: { [TEXT]: 'j-mixed-2', [NUMBER]: 4 },
      dataLong: split ? {} : null,
    });
    expect(await changesOf(p(), raw.id)).toEqual([
      {
        [TEXT]: ['j-mixed', 'j-mixed-2'],
        [NUMBER]: [3, null],
        [LONG]: ['mixed before', 'mixed after'],
      },
      { [NUMBER]: [null, 4], [LONG]: ['mixed after', null] },
    ]);
  });

  it('a key in data_long wins over one in data, and a clear removes both', async () => {
    if (!split) return;
    const row = await create(p(), { [TEXT]: 'i-both', [LONG]: 'in long' });
    await asMigrator(
      p().tenantId,
      `update tenant.records_v2 set data = data || jsonb_build_object($2::text, 'stale in data')
        where id = $1::uuid`,
      [row.id, LONG],
      true,
    );
    expect((await p().store.get(JSON_TYPE.id, row.id))?.values[LONG]).toBe('in long');
    expect(await ids(p(), equals('stale in data'))).toEqual([]);
    await p().store.update(JSON_TYPE.id, row.id, { expectedVersion: 1, values: { [LONG]: null } });
    expect(await stored(p(), row.id)).toEqual({ data: { [TEXT]: 'i-both' }, dataLong: {} });
    expect((await p().store.get(JSON_TYPE.id, row.id))?.values).toEqual({ [TEXT]: 'i-both' });
  });

  it('nothing is written to data_long in the legacy layout', async () => {
    if (split) return;
    const [col] = await asMigrator<{ n: number }>(
      p().tenantId,
      `select count(*)::int as n from information_schema.columns
        where table_schema = 'tenant' and table_name = 'records' and column_name = 'data_long'`,
    );
    expect(col?.n).toBe(0);
    const [v2] = await asMigrator<{ n: number }>(
      p().tenantId,
      `select count(*)::int as n from tenant.records_v2 where tenant_id = $1::uuid`,
      [p().tenantId],
    );
    expect(v2?.n).toBe(0);
  });
});

describe('the statements of the store name data_long only where a long-text value may be', () => {
  const split = () => pinned.split;
  const hideLong: AccessPolicy = {
    types: {
      [JSON_TYPE.id]: {
        read: { allow: true },
        create: { allow: true },
        update: { allow: true },
        delete: { allow: true },
        hidden: [LONG],
        readonly: [],
      },
    },
  };

  /** The statements one call sends, with the stores of a type, a policy and a recording handle. */
  async function sentBy(
    schema: SchemaView,
    policy: AccessPolicy,
    call: (s: RecordStore) => Promise<unknown>,
  ): Promise<string[]> {
    const rec = recording(split().db);
    await call(storeOf(rec.db, schema, policy));
    const named = rec.sent.filter((s) => /records_v2/.test(s.text)).map((s) => s.text);
    expect(named.length).toBeGreaterThan(0);
    return named;
  }
  const calls = (typeId: string, id: string) => [
    (s: RecordStore) => s.list({ typeId }),
    (s: RecordStore) => s.get(typeId, id),
    (s: RecordStore) => s.getMany(typeId, [id]),
  ];
  let id: string;
  beforeAll(async () => {
    id = (await create(split(), { [TEXT]: 'z-statements', [LONG]: 'text' })).id;
  });

  it('none for a type without a long-text field', async () => {
    const schema: SchemaView = { types: [PLAIN_TYPE] };
    for (const call of calls(PLAIN_TYPE.id, id)) {
      for (const text of await sentBy(schema, systemPolicy(), call)) {
        expect(text).not.toContain('data_long');
      }
    }
  });

  it('none for a caller to whom the long-text field is hidden', async () => {
    for (const call of calls(JSON_TYPE.id, id)) {
      for (const text of await sentBy(VIEW, hideLong, call)) {
        expect(text).not.toContain('data_long');
      }
    }
    const row = await storeOf(split().db, VIEW, hideLong).get(JSON_TYPE.id, id);
    expect(row?.values).toEqual({ [TEXT]: 'z-statements' });
  });

  it('some for a caller who sees the long-text field', async () => {
    for (const call of calls(JSON_TYPE.id, id)) {
      const texts = await sentBy(VIEW, systemPolicy(), call);
      expect(texts.some((t) => t.includes('data_long'))).toBe(true);
    }
  });

  it('none in the legacy layout', async () => {
    const rec = recording(pinned.legacy.db);
    const store = storeOf(rec.db, VIEW);
    await store.list({ typeId: JSON_TYPE.id, filter: contains('x') });
    expect(rec.sent.length).toBeGreaterThan(0);
    for (const s of rec.sent) expect(s.text).not.toContain('data_long');
  });
});

describe('fieldSql', () => {
  it('gives today’s SQL outside a tenant transaction', () => {
    expect(fieldSql(JSON_TYPE, LONG).sql).toBe(`(r.data->>'${LONG}')`);
  });

  it('reads data_long first, then data, in a split transaction only', async () => {
    const inSplit = await pinned.split.db.read(async () => fieldSql(JSON_TYPE, LONG).sql);
    expect(inSplit).toBe(`coalesce(r.data_long->>'${LONG}', r.data->>'${LONG}')`);
    const inLegacy = await pinned.legacy.db.read(async () => fieldSql(JSON_TYPE, LONG).sql);
    expect(inLegacy).toBe(`(r.data->>'${LONG}')`);
    // Every other field of the split transaction is read as before.
    const other = await pinned.split.db.read(async () => fieldSql(JSON_TYPE, TEXT).sql);
    expect(other).toBe(`(r.data->>'${TEXT}')`);
  });
});
