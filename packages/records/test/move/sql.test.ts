// TS10BS04: the statements that copy, compare and copy back the records of a type
// (docs/design/part-33.md 2.7), from `tenant.records_v2` to the typed table `tenant.rt_sample`.
import { getTenantDb, type TenantDb, type TenantReadTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { SCRATCH_TIMEOUT_MS, scratchDatabases } from '../../../db/test/dated/scratch.ts';
import { createRecordStore, type RecordTypeDef } from '../../src/index.ts';
import {
  copyAfter,
  copyBack,
  copyIds,
  countRows,
  deleteGone,
  differingIds,
  digestIds,
  digestRange,
  findUnfit,
  type MovePair,
  movePair,
  systemColumns,
} from '../../src/move/sql.ts';
import { tableOf } from '../../src/store/get.ts';
import { systemPolicy } from '../../src/system.ts';
import { insertRawRecord } from '../../src/testing.ts';
import {
  ACTOR,
  fid,
  moving,
  OTHER_TYPE_ID,
  orderedIds,
  reading,
  rowsOf,
  SOURCE,
  sameOnBoth,
  setData,
  TARGET,
  TYPE_ID,
  vals,
  write,
} from './sql-support.ts';

const scratch = scratchDatabases('erp_movesql_');
const tenants: string[] = [];
/** A tenant of its own, in the split layout whatever the layout of the run. */
async function newTenant(layout: 'split' | 'legacy' = 'split'): Promise<TenantDb> {
  // The source of these statements is the shared record table.
  const { tenantId } = await createTestTenant({ placement: 'shared' });
  tenants.push(tenantId);
  await setRecordStorage(tenantId, layout);
  return getTenantDb(tenantId);
}
afterAll(async () => {
  for (const tenantId of tenants) await purgeTenant(tenantId);
});

let db: TenantDb;
beforeEach(async () => {
  db = await newTenant();
});

const storeOf = (handle: TenantDb, type: RecordTypeDef) =>
  createRecordStore({
    db: handle,
    schema: { types: [type] },
    policy: systemPolicy(),
    actor: ACTOR,
  });
const copyAll = (handle: TenantDb) => moving(handle, (tx, pair) => copyAfter(tx, pair, null, 1000));
const rangeOf = (handle: TenantDb) =>
  reading(handle, (tx, pair) => digestRange(tx, pair, null, 1000));
const differing = (handle: TenantDb) =>
  reading(handle, (tx, pair) => differingIds(tx, pair, null, 1000));
const unfitOf = (handle: TenantDb) =>
  reading(handle, (tx, pair) => findUnfit(tx, pair, null, 1000));

const FULL = {
  text: 'Ünï "quoted" \\ text\nline',
  long_text: 'a long text',
  number: 12.25,
  money: { amount: -1050, currency: 'EUR' },
  date: '2026-02-28',
  date_time: '2026-03-01T10:11:12.345Z',
  boolean: false,
  choice: 'todo',
  multi_choice: ['red', 'blue'],
  reference: newId(),
  user: newId(),
  email: 'a@example.test',
  phone: '+31600000000',
  url: 'https://example.test/x?y=1',
};
const REMOVED = newId();

/** Five rows: every field, none, one soft-deleted, one saved before the split, one as raw JSON. */
async function seed(handle: TenantDb, ids = orderedIds(5)): Promise<string[]> {
  const [full, empty, gone, old, raw] = ids as [string, string, string, string, string];
  const person = newId();
  await insertRawRecord(handle, TYPE_ID, vals(FULL), {
    id: full,
    ownerId: person,
    createdBy: person,
    createdAt: '2026-01-01T00:00:00.123Z',
    updatedAt: '2026-01-02T00:00:00.456Z',
    updatedBy: newId(),
    version: 7,
  });
  await insertRawRecord(handle, TYPE_ID, {}, { id: empty });
  await insertRawRecord(handle, TYPE_ID, vals({ text: 'gone', number: 3 }), {
    id: gone,
    deletedAt: '2026-01-05T00:00:00.000Z',
  });
  // A long text in both columns: the one in `data_long` is the value.
  await insertRawRecord(handle, TYPE_ID, {}, { id: old });
  await setData(
    handle,
    old,
    JSON.stringify(vals({ text: '', long_text: 'before the split' })),
    JSON.stringify(vals({ long_text: 'after the split' })),
  );
  await insertRawRecord(handle, TYPE_ID, {}, { id: raw });
  await setData(
    handle,
    raw,
    `{"${fid('number')}": 1.50, "${REMOVED}": {"kept": [1.0, null]}, "${fid('email')}": "b@example.test"}`,
    `{"${newId()}": "a removed long text"}`,
  );
  return ids;
}

describe('source to target', () => {
  it('copies every field type, soft-deleted rows and unknown keys without changing a value', async () => {
    const ids = await seed(db);
    const [full, empty, gone, old, raw] = ids as [string, string, string, string, string];
    const before = await storeOf(db, SOURCE).getMany(TYPE_ID, ids);
    // In batches: each answers what it wrote, and its last id is the next cursor.
    const batches = await moving(db, async (tx, pair) => {
      const first = await copyAfter(tx, pair, null, 2);
      const second = await copyAfter(tx, pair, first.at(-1) ?? null, 3);
      return [first, second, await copyAfter(tx, pair, second.at(-1) ?? null, 3)];
    });
    expect(batches).toEqual([[full, empty], [gone, old, raw], []]);

    // Through the store, which reads the table of the type it is given.
    const store = storeOf(db, TARGET);
    expect(await store.getMany(TYPE_ID, ids)).toEqual(before);
    expect(await store.get(TYPE_ID, full)).toMatchObject({ version: 7, values: vals(FULL) });
    expect((await store.get(TYPE_ID, old))?.values).toEqual(
      vals({ text: '', long_text: 'after the split' }),
    );
    // As text.
    const source = await rowsOf(db, SOURCE);
    const target = await rowsOf(db, TARGET);
    expect(target).toHaveLength(5);
    expect(sameOnBoth(target)).toEqual(sameOnBoth(source));
    expect(target[2]?.deleted_at).not.toBeNull();
    expect(target[4]?.vals).toContain('1.50');
    expect(target[4]?.vals).toContain('[1.0, null]');
    // `extra` holds the values without a column and nothing else.
    const extra = target.map((r) => Object.keys(JSON.parse(r.json)).sort());
    const plain = ['long_text', 'choice', 'user', 'email', 'phone', 'url'].map(fid).sort();
    expect(extra[0]).toEqual(plain);
    expect(extra[1]).toEqual([]);
    expect(extra[4]).toHaveLength(3);
    expect(extra[4]).toContain(REMOVED);
  });

  it('a long text with a column is copied from either JSON column, and back', async () => {
    // `rt_sample` has one text column, so the long text takes the one of `text`.
    const long = fid('long_text');
    const target: RecordTypeDef = {
      ...TARGET,
      fields: SOURCE.fields.map((f) => (f.id === long ? { ...f, column: 'c_text' } : f)),
    };
    const [split, both, old, none] = orderedIds(4) as [string, string, string, string];
    for (const id of [split, both, old, none]) await insertRawRecord(db, TYPE_ID, {}, { id });
    const json = (value: string) => JSON.stringify({ [long]: value });
    await setData(db, split, '{}', json('new'));
    await setData(db, both, json('before the split'), json('after the split'));
    await setData(db, old, json('before the split'));
    await write(db, async (tx) => {
      const pair = await movePair(tx, SOURCE, target);
      expect(await findUnfit(tx, pair, null, 10)).toBeNull();
      expect(await copyAfter(tx, pair, null, 10)).toEqual([split, both, old, none]);
      expect(await differingIds(tx, pair, null, 10)).toEqual([]);
      const rows = await tx.query(
        `select r.c_text, r.extra from tenant.rt_sample r where r.tenant_id = $1::uuid order by r.id`,
        [tx.tenantId],
      );
      expect(rows).toEqual([
        { c_text: 'new', extra: {} },
        { c_text: 'after the split', extra: {} },
        { c_text: 'before the split', extra: {} },
        { c_text: null, extra: {} },
      ]);
      expect(await copyBack(tx, pair, null, 10)).toHaveLength(4);
      expect(await differingIds(tx, pair, null, 10)).toEqual([]);
    });
    const back = await storeOf(db, SOURCE).get(TYPE_ID, both);
    expect(back?.values).toEqual({ [long]: 'after the split' });
    // A long text that is no text does not fit its column.
    await setData(db, old, '{}', `{"${long}": 5}`);
    const unfit = await db.read(async (tx) =>
      findUnfit(tx, await movePair(tx, SOURCE, target), null, 10),
    );
    expect(unfit).toEqual({ recordId: old, fieldId: long });
  });

  it('copying twice changes nothing', async () => {
    const ids = await seed(db);
    await copyAll(db);
    const once = await rowsOf(db, TARGET);
    expect(await copyAll(db)).toEqual(ids);
    expect(await rowsOf(db, TARGET)).toEqual(once);
    // A list writes the rows it names, over what is there; an unknown id is no row.
    await setData(db, ids[0] as string, '{}');
    await setData(db, ids[1] as string, '{}');
    const listed = [ids[1], newId(), ids[0], ids[1]] as string[];
    expect(await moving(db, (tx, pair) => copyIds(tx, pair, listed))).toEqual(ids.slice(0, 2));
    expect(sameOnBoth(await rowsOf(db, TARGET))).toEqual(sameOnBoth(await rowsOf(db, SOURCE)));
    expect(await moving(db, (tx, pair) => copyIds(tx, pair, []))).toEqual([]);
  });

  it('deletes the rows whose source row is gone, and only those', async () => {
    const ids = await seed(db);
    await copyAll(db);
    const extra = newId();
    await insertRawRecord(db, TYPE_ID, {}, { id: extra, schema: { types: [TARGET] } });
    const listed = [ids[2] as string, extra, newId()];
    expect(await moving(db, (tx, pair) => deleteGone(tx, pair, listed))).toEqual([extra]);
    expect((await rowsOf(db, TARGET)).map((r) => r.id)).toEqual(ids);
  });
});

describe('comparing', () => {
  it('a changed value, a missing row, an extra row and a changed owner are each found', async () => {
    const ids = await seed(db);
    await copyAll(db);
    const equal = await rangeOf(db);
    expect(equal.last).toBe(ids[4]);
    expect(equal.source).toEqual(equal.target);
    expect(equal.source.rows).toBe(5);
    expect(await differing(db)).toEqual([]);

    const target = (tx: TenantReadTx) =>
      `${tableOf(TARGET)} r %s where r.tenant_id = '${tx.tenantId}'::uuid and r.id = $1::uuid`;
    const change = (set: string, id: string) =>
      write(db, (tx) => tx.query(`update ${target(tx).replace('%s', `set ${set}`)}`, [id]));
    const found = async (id: string) => {
      const range = await rangeOf(db);
      expect(range.source).not.toEqual(range.target);
      expect(await differing(db)).toEqual([id]);
      const [row] = await reading(db, (tx, pair) => digestIds(tx, pair, [id, id]));
      expect(row?.id).toBe(id);
      expect(row?.source).not.toBe(row?.target);
      return { range, row };
    };
    const repair = (id: string) => moving(db, (tx, pair) => copyIds(tx, pair, [id]));
    const [full, empty, gone, , raw] = ids as [string, string, string, string, string];

    // A number with another scale is another text.
    await change('c_numeric = 1.5', raw);
    await found(raw);
    await repair(raw);
    await change(`owner_id = '${newId()}'`, full);
    await found(full);
    await repair(full);
    await change('deleted_at = null', gone);
    await found(gone);
    await repair(gone);
    await change(`extra = '{"${REMOVED}": ""}'`, empty);
    await found(empty);
    await repair(empty);
    expect(await differing(db)).toEqual([]);

    await write(db, (tx) => tx.query(`delete from ${target(tx).replace('%s', '')}`, [empty]));
    const missing = await found(empty);
    expect(missing.range).toMatchObject({ source: { rows: 5 }, target: { rows: 4 } });
    expect(missing.row?.target).toBeNull();
    await repair(empty);

    // After the last source row, so only the ids of both sides together reach it.
    const extra = newId();
    await insertRawRecord(db, TYPE_ID, {}, { id: extra, schema: { types: [TARGET] } });
    const more = await found(extra);
    expect(more.range).toMatchObject({ last: extra, source: { rows: 5 }, target: { rows: 6 } });
    expect(more.row?.source).toBeNull();
    const tail = await reading(db, (tx, pair) => digestRange(tx, pair, ids[4] as string, 1000));
    expect(tail).toMatchObject({ last: extra, source: { rows: 0, sum: '0' }, target: { rows: 1 } });
    const past = await reading(db, (tx, pair) => digestRange(tx, pair, extra, 1000));
    const none = { rows: 0, sum: '0' };
    expect(past).toEqual({ last: null, source: none, target: none });

    const count = (side: 'source' | 'target') =>
      reading(db, (tx, pair) => countRows(tx, pair, side));
    expect(await count('source')).toEqual({ all: 5, live: 4 });
    expect(await count('target')).toEqual({ all: 6, live: 5 });
  });

  it('equal sides give equal sums whatever the order', async () => {
    const ids = await seed(db);
    // Written one by one from the last to the first, so the tables hold them in another order.
    for (const id of [...ids].reverse()) await moving(db, (tx, pair) => copyIds(tx, pair, [id]));
    const whole = await rangeOf(db);
    expect(whole.source).toEqual(whole.target);
    expect(whole.source.sum).not.toBe('0');
    // The ranges add up to the whole, and each row's digest is its part of the sum.
    let after: string | null = null;
    let sum = 0n;
    for (const rows of [2, 2, 1]) {
      const range = await reading(db, (tx, pair) => digestRange(tx, pair, after, 2));
      expect(range.source).toEqual(range.target);
      expect(range.source.rows).toBe(rows);
      sum += BigInt(range.source.sum);
      after = range.last;
    }
    expect(String(sum)).toBe(whole.source.sum);
    const shuffled = [3, 0, 4, 2, 1].map((i) => ids[i] as string);
    const each = await reading(db, (tx, pair) => digestIds(tx, pair, shuffled));
    expect(each.map((r) => r.id)).toEqual(ids);
    expect(each.every((r) => r.source !== null && r.source === r.target)).toBe(true);
    expect(String(each.reduce((n, r) => n + BigInt(r.source ?? 0), 0n))).toBe(whole.source.sum);
  });
});

describe('a value that does not fit its column', () => {
  /** A good row, then a row with the one value. */
  async function rowWith(key: string, value: unknown): Promise<string> {
    const [good, bad] = orderedIds(2) as [string, string];
    await insertRawRecord(db, TYPE_ID, vals(FULL), { id: good });
    await insertRawRecord(db, TYPE_ID, {}, { id: bad });
    await setData(db, bad, JSON.stringify({ ...vals(FULL), [fid(key)]: value }));
    return bad;
  }

  it.each([
    ['text', { an: 'object' }, false],
    ['number', 'twelve', true],
    ['money', { amount: 10.5, currency: 'EUR' }, true],
    ['money', { amount: 10 }, true],
    ['money', { currency: 'EUR' }, true],
    ['money', 'EUR 10', false],
    ['date', '2026-02-30', true],
    ['date_time', 'next week', true],
    ['boolean', 'maybe', true],
    ['reference', 'not an id', true],
  ])(
    'names the record and the field of a value that does not fit: %s %j',
    async (key, value, fails) => {
      const recordId = await rowWith(key, value);
      expect(await unfitOf(db)).toEqual({ recordId, fieldId: fid(key) });
      // The range is the one of a copy with the same arguments.
      const first = await reading(db, (tx, pair) => findUnfit(tx, pair, null, 1));
      expect(first).toBeNull();
      if (fails) await expect(copyAll(db)).rejects.toThrow();
      else {
        await copyAll(db);
        expect(await differing(db)).toEqual([recordId]);
      }
    },
  );

  it.each([
    ['text', 5],
    ['number', '5'],
    ['money', { amount: '10', currency: 'EUR' }],
    ['money', { amount: 10, currency: 'EUR', note: 'x' }],
    ['date', '2026-3-1'],
    ['date_time', '2026-03-01T10:00:00Z'],
    ['date_time', '2026-03-01T10:00:00.123456Z'],
    ['date_time', '2026-03-01T10:00:00.000+02:00'],
    ['boolean', 'true'],
    ['reference', newId().toUpperCase()],
    ['number', null],
  ])('a value that reads back differently does not fit: %s %j', async (key, value) => {
    const recordId = await rowWith(key, value);
    expect(await unfitOf(db)).toEqual({ recordId, fieldId: fid(key) });
    // Such a value casts, so the copy takes it; the comparison finds the row.
    await copyAll(db);
    expect(await differing(db)).toEqual([recordId]);
  });

  it('answers null when all fit, and the first field of the first record otherwise', async () => {
    const ids = await seed(db);
    expect(await unfitOf(db)).toBeNull();
    // JSON has no wrong value for a `jsonb` column, and a value without a column always fits.
    await setData(db, ids[0] as string, JSON.stringify(vals({ multi_choice: 'red', email: 7 })));
    expect(await unfitOf(db)).toBeNull();
    const bad = JSON.stringify(vals({ boolean: 'x', number: 'x' }));
    await setData(db, ids[3] as string, bad);
    await setData(db, ids[1] as string, bad);
    expect(await unfitOf(db)).toEqual({ recordId: ids[1], fieldId: fid('number') });
    const later = await reading(db, (tx, pair) => findUnfit(tx, pair, ids[1] as string, 1000));
    expect(later).toEqual({ recordId: ids[3], fieldId: fid('number') });
  });
});

describe('target to source', () => {
  it('copies back what was written after the move', async () => {
    const ids = await seed(db);
    const [full, empty, gone, old, raw] = ids as [string, string, string, string, string];
    await copyAll(db);
    const store = storeOf(db, TARGET);
    await store.update(TYPE_ID, full, {
      expectedVersion: 7,
      values: { ...vals({ text: 'changed', long_text: 'longer' }), [fid('number')]: null },
    });
    await store.remove(TYPE_ID, empty, { expectedVersion: 1 });
    await store.update(TYPE_ID, old, {
      expectedVersion: 1,
      values: vals({ long_text: 'saved after the move' }),
    });
    const made = await store.create(TYPE_ID, {
      values: vals({ text: 'new', date_time: FULL.date_time }),
    });
    const after = [full, old, raw, made.id];
    const written = await store.getMany(TYPE_ID, after);

    const back = await moving(db, async (tx, pair) => {
      const first = await copyBack(tx, pair, null, 4);
      return [first, await copyBack(tx, pair, first.at(-1) ?? null, 4)];
    });
    expect(back.flat()).toEqual([full, empty, gone, old, raw, made.id].sort());
    expect(await storeOf(db, SOURCE).getMany(TYPE_ID, after)).toEqual(written);
    expect((await storeOf(db, SOURCE).get(TYPE_ID, old))?.values).toMatchObject(
      vals({ long_text: 'saved after the move' }),
    );
    const source = await rowsOf(db, SOURCE);
    expect(sameOnBoth(source)).toEqual(sameOnBoth(await rowsOf(db, TARGET)));
    expect(source.every((r) => r.json.endsWith(' {}'))).toBe(true);
    expect(source.find((r) => r.id === raw)?.vals).toContain('1.50');
    expect(await differing(db)).toEqual([]);
  });

  it('never takes over a record of another type that has the id', async () => {
    const [id] = await seed(db);
    const other = { ...SOURCE, id: OTHER_TYPE_ID };
    const taken = newId();
    await insertRawRecord(db, OTHER_TYPE_ID, {}, { id: taken, schema: { types: [other] } });
    await insertRawRecord(db, TYPE_ID, {}, { id: taken, schema: { types: [TARGET] } });
    expect(await moving(db, (tx, pair) => copyBack(tx, pair, null, 10))).toEqual([]);
    expect(await rowsOf(db, SOURCE, OTHER_TYPE_ID)).toHaveLength(1);
    expect(await differing(db)).toContain(taken);
    expect(await differing(db)).toContain(id);
  });
});

describe('the columns', () => {
  it('a system column of both tables is copied without being named', {
    timeout: SCRATCH_TIMEOUT_MS,
  }, async () => {
    // On a database of its own: no other test may see the two tables change.
    const own = await scratch.createMigrated();
    const owner = own.connect('migrator');
    await owner.unsafe(
      'alter table tenant.records_v2 add column added_later text, add only_here int',
    );
    await owner.unsafe(
      'alter table tenant.rt_sample add column only_there int, add added_later text',
    );
    const id = newId();
    const client = own.connect('client');
    // The storage state is that of the running transaction on `test`; the statements go to `own`.
    await db.read((outer) =>
      client.begin(async (sql) => {
        await sql`select set_config('app.tenant_id', ${db.tenantId}, true)`;
        const tx: TenantReadTx = {
          tenantId: outer.tenantId,
          storage: outer.storage,
          query: async (text, params = []) =>
            [...(await sql.unsafe(text, params as never[]))] as never,
        };
        const pair = await movePair(tx, SOURCE, TARGET);
        expect(pair.system).toContain('added_later');
        expect(pair.system).toHaveLength(11);
        await tx.query(
          `insert into tenant.records_v2 (tenant_id, id, type_id, added_later) values ($1, $2, $3, 'x')`,
          [db.tenantId, id, TYPE_ID],
        );
        expect(await copyAfter(tx, pair, null, 10)).toEqual([id]);
        const value = async (table: string) =>
          (await tx.query(`select added_later from ${table} where id = $1::uuid`, [id]))[0];
        expect(await value('tenant.rt_sample')).toEqual({ added_later: 'x' });
        expect(await differingIds(tx, pair, null, 10)).toEqual([]);
        await tx.query(`update tenant.rt_sample set added_later = 'y'`);
        expect(await differingIds(tx, pair, null, 10)).toEqual([id]);
        expect(await copyBack(tx, pair, null, 10)).toEqual([id]);
        expect(await value('tenant.records_v2')).toEqual({ added_later: 'y' });
      }),
    );
  });

  it('are those of both tables but the values, and a pair that is no pair is refused', async () => {
    const names = await db.read((tx) => systemColumns(tx, SOURCE, TARGET));
    expect(names.join(' ')).toBe(
      'tenant_id id type_id owner_id created_at created_by updated_at updated_by version deleted_at',
    );
    const withField = (over: object): RecordTypeDef => ({
      ...TARGET,
      fields: TARGET.fields.map((f, i) => (i === 0 ? { ...f, ...over } : f)),
    });
    const refused: [RecordTypeDef, RecordTypeDef, RegExp][] = [
      [TARGET, TARGET, /json type/],
      [SOURCE, SOURCE, /table type/],
      [SOURCE, { ...TARGET, id: OTHER_TYPE_ID }, /same type/],
      [{ ...SOURCE, id: "x' or true" }, { ...TARGET, id: "x' or true" }, /UUID/],
      [SOURCE, { ...TARGET, table: 'x"; drop' }, /no valid table/],
      [SOURCE, withField({ column: 'a"b' }), /invalid column name/],
      [SOURCE, withField({ id: "x' or true" }), /unknown field/],
    ];
    for (const [source, target, message] of refused) {
      await expect(db.read((tx) => systemColumns(tx, source, target))).rejects.toThrow(message);
    }
  });
});

describe('the tenant', () => {
  it('nothing of tenant B is read, written or counted', async () => {
    const other = await newTenant();
    const ids = await seed(db);
    // The same ids with other values in both tables of B, one of them not fitting, and two more.
    await seed(other, ids);
    await copyAll(other);
    const alone = orderedIds(2);
    for (const id of alone) {
      await insertRawRecord(other, TYPE_ID, vals({ text: 'B' }), { id });
      await insertRawRecord(other, TYPE_ID, vals({ text: 'B' }), {
        id,
        schema: { types: [TARGET] },
      });
    }
    await setData(other, ids[0] as string, JSON.stringify(vals({ number: 'B' })));
    const before = [await rowsOf(other, SOURCE), await rowsOf(other, TARGET)];

    const sent: string[] = [];
    await moving(db, async (tx, pair: MovePair) => {
      const seen = {
        ...tx,
        query: (text: string, params?: readonly unknown[]) => {
          sent.push(text);
          expect(params?.[0]).toBe(db.tenantId);
          return tx.query(text, params);
        },
      } as typeof tx;
      const all = [...ids, ...alone];
      expect(await findUnfit(seen, pair, null, 100)).toBeNull();
      expect(await countRows(seen, pair, 'target')).toEqual({ all: 0, live: 0 });
      expect((await digestRange(seen, pair, null, 100)).target.rows).toBe(0);
      expect(await copyIds(seen, pair, all)).toEqual(ids);
      expect(await copyAfter(seen, pair, null, 100)).toEqual(ids);
      expect(await deleteGone(seen, pair, all)).toEqual([]);
      expect(await differingIds(seen, pair, null, 100)).toEqual([]);
      const rows = await digestIds(seen, pair, all);
      expect(rows.filter((r) => alone.includes(r.id)).every((r) => !r.source && !r.target)).toBe(
        true,
      );
      expect(await countRows(seen, pair, 'source')).toEqual({ all: 5, live: 4 });
      expect((await digestRange(seen, pair, null, 100)).last).toBe(ids[4]);
      expect(await copyBack(seen, pair, null, 100)).toEqual(ids);
    });
    expect([await rowsOf(other, SOURCE), await rowsOf(other, TARGET)]).toEqual(before);
    // Not by row security alone: every statement names the tenant for each table it reads, and
    // holds no value or key of a record.
    expect(sent).toHaveLength(11);
    for (const text of sent) {
      const tables = text.match(/from tenant\.\S+ \w+/g) ?? [];
      const filters = text.match(/\w+\.tenant_id = \$1::uuid and \w+\.type_id = \$2::uuid/g) ?? [];
      expect(tables.length).toBeGreaterThan(0);
      expect(filters).toHaveLength(tables.length);
      expect(text).not.toContain(REMOVED);
      for (const id of ids) expect(text).not.toContain(id);
    }
  });

  it('works on the table of the legacy layout, which has no `data_long`', async () => {
    const legacy = await newTenant('legacy');
    const [id] = orderedIds(1) as [string];
    await insertRawRecord(legacy, TYPE_ID, vals(FULL), { id });
    expect(await unfitOf(legacy)).toBeNull();
    expect(await copyAll(legacy)).toEqual([id]);
    expect(await differing(legacy)).toEqual([]);
    await storeOf(legacy, TARGET).update(TYPE_ID, id, {
      expectedVersion: 1,
      values: vals({ long_text: 'changed' }),
    });
    expect(await moving(legacy, (tx, pair) => copyBack(tx, pair, null, 10))).toEqual([id]);
    const row = await storeOf(legacy, SOURCE).get(TYPE_ID, id);
    expect(row).toMatchObject({ version: 2, values: vals({ ...FULL, long_text: 'changed' }) });
  });
});
