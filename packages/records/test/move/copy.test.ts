// TS10BS20: a type is copied into its own table while people go on saving, and the records changed
// meanwhile are copied again (docs/design/part-33.md 2.10). On the target `moved` (support.ts). The
// writers are the store's own calls beside the copy; a stop is a commit that throws.
import { commitChange, type JsonObject, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { withConn } from '@erp/db/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { movedEnv } from '../../../db/test/generated/support.ts';
import {
  type AccessPolicy,
  auditDetailsFor,
  catchUpSlice,
  checkSlice,
  copySlice,
  type FieldTypeKey,
  keepReady,
  type MoveContext,
  type MoveSlice,
  type RecordTypeDef,
  retryMove,
  startCheck,
  startCopy,
  type Values,
} from '../../src/index.ts';
import { TYPE_MOVE_BATCH } from '../../src/move/constants.ts';
import { batchFor, changeFenced, changeMove } from '../../src/move/engine.ts';
import { insertRawRecords } from '../../src/testing.ts';
import { orderedIds, setData, write } from './sql-support.ts';
import {
  asMigrator,
  cleanUpAfterAll,
  cmp,
  col,
  compared,
  contextOf,
  copyWhole,
  depsOf,
  dying,
  type Extra,
  expectSame,
  expr,
  fid,
  forceState,
  jsonType,
  Killed,
  moveWhole,
  named,
  newTenant,
  notesOf,
  openWindow,
  placementOf,
  planTable,
  purge,
  rawRows,
  rules,
  runStage,
  SHARED,
  sampleWith,
  seed,
  setState,
  storeOf,
  tracesOf,
  untilReady,
  vals,
  when,
  wideType,
} from './support.ts';

cleanUpAfterAll();
afterEach(() => {
  vi.unstubAllEnvs();
});

const sum = (rows: { detail: Record<string, unknown> }[], member: string): number =>
  rows.reduce((n, r) => n + Number(r.detail[member] ?? 0), 0);

// ---------- the copy ----------

describe('the copy', () => {
  it('copies 5,000 records with soft-deleted ones, every value equal', async () => {
    const db = await newTenant();
    const type = sampleWith();
    const ids = orderedIds(5_000);
    const money = (i: number) => ({ amount: i - 2_500, currency: i % 2 ? 'EUR' : 'USD' });
    await insertRawRecords(
      db,
      type.id,
      ids.map((id, i) => ({
        // Every tenth record has no value at all.
        values:
          i % 10 === 0
            ? {}
            : vals(type, {
                text: `Ünï "${i}" \\ line\n`,
                long_text: `long ${i}`,
                number: i / 8,
                money: money(i),
                date: '2026-02-28',
                date_time: '2026-03-01T10:11:12.345Z',
                boolean: i % 2 === 0,
                choice: 'todo',
                multi_choice: ['red', 'blue'],
                reference: id,
                user: id,
              }),
        opts: { id, ...(i % 7 === 0 ? { deletedAt: '2026-01-05T00:00:00.000Z' } : {}) },
      })),
      { types: [type] },
    );
    await write(db, (tx) =>
      tx.query(
        `insert into tenant.record_counts (tenant_id, type_id, live_count, counted_at)
         values ($1::uuid, $2::uuid, 4285, now())`,
        [tx.tenantId, type.id],
      ),
    );
    const table = await planTable(db, type);
    const at = new Date('2026-05-01T10:00:00.000Z');
    const ctx = contextOf(db, type, { now: () => at });
    expect(await startCopy(ctx)).toEqual({ more: false });
    const started = await placementOf(db, type);
    expect(started).toMatchObject({ state: 'copying', last_error: null });
    expect(Date.parse(started.copy_started_at as string)).toBe(at.getTime());
    // The number of the job `records.counts`: nothing counts the type here.
    expect(started.progress).toMatchObject({ copied: 0, total: 4_285, emptying: false });
    expect(await copySlice(ctx)).toEqual({ more: false });
    expect(await catchUpSlice(ctx)).toEqual({ more: false });

    expect((await placementOf(db, type)).progress).toMatchObject({ copied: 5_000, copiedSeq: '0' });
    await expectSame(db, type, table, 5_000);
    expect((await compared(db, type, table)).target.live).toBe(4_285);
    // And by a way that shares nothing with the copy: the store, before and after the placement.
    const store = storeOf(db, [type]);
    const some = ids.filter((_, i) => i % 97 === 0);
    const before = await Promise.all(some.map((id) => store.get(type.id, id)));
    await forceState(db, type, 'moved');
    expect(await Promise.all(some.map((id) => store.get(type.id, id)))).toEqual(before);
  }, 120_000);

  it('a copied record keeps its version, owner and times', async () => {
    const db = await newTenant();
    const type = jsonType('item', [['name', 'text']]);
    const person = newId();
    const [plain] = await insertRawRecords(
      db,
      type.id,
      [
        {
          values: vals(type, { name: 'a' }),
          opts: {
            ownerId: person,
            createdBy: newId(),
            createdAt: '2026-01-01T00:00:00.123Z',
            updatedAt: '2026-01-02T00:00:00.456Z',
            updatedBy: newId(),
            version: 7,
          },
        },
      ],
      { types: [type] },
    );
    const table = await planTable(db, type);
    const ctx = contextOf(db, type);
    await copyWhole(ctx);
    const system = async (of: string) => {
      const [row] = await rawRows(db, type, of);
      const { data, data_long, extra, [col(type, 'name')]: value, ...rest } = row ?? {};
      return rest;
    };
    expect(await system(table)).toEqual(await system(SHARED));
    expect(await system(table)).toMatchObject({ version: 7, owner_id: person });

    // The catch-up too gives no new version: the client saves on with the one it read.
    const store = storeOf(db, [type]);
    const id = plain?.id as string;
    await store.update(type.id, id, { expectedVersion: 7, values: vals(type, { name: 'b' }) });
    await runStage(ctx, catchUpSlice);
    expect(await system(table)).toEqual(await system(SHARED));
    await forceState(db, type, 'moved');
    const saved = await store.update(type.id, id, {
      expectedVersion: 8,
      values: vals(type, { name: 'c' }),
    });
    expect(saved.version).toBe(9);
  }, 60_000);

  it('a type with 400 filled columns is copied within the statement limit', async () => {
    const db = await newTenant();
    const type = wideType(400);
    const filled = Object.fromEntries(type.fields.map((f, i) => [f.id, `value ${i}`])) as Values;
    await seed(
      db,
      type,
      Array.from({ length: 2_000 }, () => filled),
    );
    const table = await planTable(db, type);
    // The limits of an API process: 10 s for a statement, 5 s for a transaction.
    vi.stubEnv('TENANT_STATEMENT_TIMEOUT_MS', '10000');
    vi.stubEnv('TENANT_TX_LIMIT_MS', '5000');
    await copyWhole(contextOf(db, type));
    vi.unstubAllEnvs();
    await expectSame(db, type, table, 2_000);
    const batches = (await tracesOf(db, type)).audit.filter((a) => a.detail.copied);
    expect(batches).toHaveLength(2_000 / batchFor(400, TYPE_MOVE_BATCH));
  }, 180_000);

  it('the size of a batch follows the square of the columns', () => {
    expect([0, 50, 51, 100, 200, 400].map((n) => batchFor(n, 2_000))).toEqual([
      2_000, 2_000, 1_922, 500, 125, 50,
    ]);
  });

  it('a move of A copies nothing of B', async () => {
    const db = await newTenant();
    const other = await newTenant();
    const type = jsonType('a', [['name', 'text']]);
    const second = jsonType('b', [['name', 'text']]);
    await seed(db, type, named(type, 3, 'name'));
    await seed(db, second, named(second, 4, 'name'));
    // Another workspace with the very same type.
    await seed(other, type, named(type, 5, 'name'));
    const table = await planTable(db, type);
    const tableB = await planTable(db, second);
    const tableOther = await planTable(other, type);
    await setState(db, second, 'copying');
    await storeOf(db, [second]).create(second.id, { values: vals(second, { name: 'new' }) });
    const before = [await placementOf(db, second), await placementOf(other, type)];
    const notes = await notesOf(db, second);
    expect(notes).toHaveLength(1);

    await copyWhole(contextOf(db, type));
    await expectSame(db, type, table, 3);
    const [all] = await asMigrator(db, (c) =>
      c.query<{ n: number }>(`select count(*)::int as n from tenant."${table}"`),
    );
    expect(all?.n).toBe(3);
    expect(await rawRows(db, second, tableB)).toEqual([]);
    expect(await rawRows(other, type, tableOther)).toEqual([]);
    expect([await placementOf(db, second), await placementOf(other, type)]).toEqual(before);
    expect(await notesOf(db, second)).toEqual(notes);
  }, 60_000);

  it('a field that is no longer in the configuration keeps its value in its column', async () => {
    const db = await newTenant();
    const type = jsonType('item', [
      ['name', 'text'],
      ['price', 'money'],
      ['due', 'dateTime'],
      ['size', 'number'],
    ]);
    const values = vals(type, {
      name: 'a',
      price: { amount: 5, currency: 'EUR' },
      due: '2026-03-01T10:11:12.345Z',
      size: 1.5,
    });
    await seed(db, type, [values]);
    const table = await planTable(db, type);
    // Rolled back to a version without three of the fields, after the table was made.
    const now = { ...type, fields: type.fields.slice(0, 1) };
    await copyWhole(contextOf(db, now));
    const [row] = await rawRows(db, type, table);
    expect(row).toMatchObject({
      [col(type, 'name')]: 'a',
      [col(type, 'price')]: 5,
      [`${col(type, 'price')}_currency`]: 'EUR',
      [col(type, 'size')]: 1.5,
      extra: {},
    });
    // Published again it is there.
    await forceState(db, type, 'moved');
    expect((await storeOf(db, [type]).list({ typeId: type.id })).rows[0]?.values).toEqual(values);
  }, 60_000);

  /** Another type for some fields under the same ids, published after the table was made. */
  const retyped = (type: RecordTypeDef, types: Record<string, FieldTypeKey>): RecordTypeDef => ({
    ...type,
    fields: type.fields.map((f) =>
      types[f.key] ? { id: f.id, key: f.key, type: types[f.key] as FieldTypeKey } : f,
    ),
  });
  const TIME = '2026-03-01T10:11:12.345Z';
  const REF = newId();

  it('a field that took a type of another kind stays in extra and its column stays empty', async () => {
    const db = await newTenant();
    /** By the kind of the column: the type now, a value the column would take, one it would not. */
    const kinds: [string, FieldTypeKey, FieldTypeKey, unknown, unknown][] = [
      ['text', 'text', 'number', 7, 2.5],
      ['numeric', 'number', 'text', '7', 'x'],
      ['money', 'money', 'text', '4', 'x'],
      ['date', 'date', 'text', '2026-02-02', 'x'],
      ['timestamptz', 'dateTime', 'text', TIME, 'x'],
      ['boolean', 'boolean', 'text', 'true', 'x'],
      ['jsonb', 'multiChoice', 'text', 'a', 'x'],
      ['uuid', 'reference', 'text', REF, 'x'],
    ];
    const type = jsonType('item', [
      ['name', 'text'],
      ...kinds.map(
        ([key, was]): Extra => [key, was, was === 'multiChoice' ? { options: [{ id: 'a' }] } : {}],
      ),
    ]);
    const now = retyped(type, Object.fromEntries(kinds.map(([key, , is]) => [key, is])));
    const table = await planTable(db, type);
    const valuesAt = (n: 3 | 4, name: string) =>
      vals(type, { name, ...Object.fromEntries(kinds.map((k) => [k[0], k[n]])) });
    const [fits, not, deletedFits, deletedNot] = [
      valuesAt(3, 'fits'),
      valuesAt(4, 'not'),
      valuesAt(3, 'deleted'),
      valuesAt(4, 'deleted'),
    ];
    const deletedAt = '2026-01-05T00:00:00.000Z';
    const rows = await insertRawRecords(
      db,
      type.id,
      [
        { values: fits },
        { values: not },
        { values: deletedFits, opts: { deletedAt } },
        { values: deletedNot, opts: { deletedAt } },
        { values: vals(type, { name: 'none' }) },
      ],
      { types: [now] },
    );
    const byId = new Map(rows.map((r, i) => [r.id, [fits, not, deletedFits, deletedNot, null][i]]));
    const nameId = fid(type, 'name');
    /** Every column of such a field is empty, for money both, and `extra` has all their values. */
    const emptyColumns = async () => {
      for (const row of await rawRows(db, type, table)) {
        for (const [key] of kinds) expect(row[col(type, key)], key).toBeNull();
        expect(row[`${col(type, 'money')}_currency`]).toBeNull();
        const { [nameId]: name, ...others } = byId.get(row.id as string) ?? {};
        expect(row.extra).toEqual(others);
        if (name) expect(row[col(type, 'name')]).toBe(name);
      }
    };
    const ctx = contextOf(db, now);
    await copyWhole(ctx);
    await emptyColumns();
    await expectSame(db, type, table, 5);
    for (const stage of [startCheck, checkSlice]) await runStage(ctx, stage);
    await untilReady(ctx);
    await openWindow(ctx);
    expect((await placementOf(db, type)).state).toBe('moved');
    await emptyColumns();

    const store = storeOf(db, [now]);
    for (const [row, n] of [
      [rows[0], 3],
      [rows[1], 4],
    ] as const) {
      const id = row?.id as string;
      expect((await store.get(now.id, id))?.values).toEqual(byId.get(id));
      for (const k of kinds) {
        const filter = expr(cmp('eq', fid(type, k[0]), k[n]));
        const found = await store.list({ typeId: now.id, filter });
        expect(
          found.rows.map((r) => r.id),
          k[0],
        ).toEqual([id]);
      }
    }
    const saved = await store.update(now.id, rows[0]?.id as string, {
      expectedVersion: 1,
      values: valuesAt(4, 'saved'),
    });
    expect(saved.values).toEqual(valuesAt(4, 'saved'));
    expect((await store.get(now.id, saved.id))?.values).toEqual(valuesAt(4, 'saved'));
  }, 180_000);

  it('a field that takes another type while the copy runs or the type is ready moves with every value', async () => {
    for (const until of ['copying', 'ready'] as const) {
      const db = await newTenant();
      const type = jsonType('item', [
        ['name', 'text'],
        ['size', 'number'],
        ['price', 'money'],
      ]);
      const old = { size: 7, price: { amount: 5, currency: 'EUR' } };
      const rows = await seed(
        db,
        type,
        Array.from({ length: 4 }, (_, i) => vals(type, { name: `n${i}`, ...old })),
      );
      const table = await planTable(db, type);
      const before = contextOf(db, type);
      await copyWhole(before);
      if (until === 'ready') {
        for (const stage of [startCheck, checkSlice]) await runStage(before, stage);
        await untilReady(before);
      }
      expect((await rawRows(db, type, table))[0]).toMatchObject({ [col(type, 'size')]: 7 });

      // What allows another type: no record holds a value.
      for (const { id } of rows) {
        const values = vals(type, { size: null, price: null });
        await storeOf(db, [type]).update(type.id, id, { expectedVersion: 1, values });
      }
      const now = retyped(type, { size: 'text', price: 'text' });
      const store = storeOf(db, [now]);
      const saved = ['9', 'large'].map((size, i) =>
        vals(type, { name: `n${i}`, size, price: '5' }),
      );
      for (const [i, values] of saved.entries()) {
        await store.update(type.id, rows[i]?.id as string, { expectedVersion: 2, values });
      }
      const ctx = contextOf(db, now);
      if (until === 'copying') {
        await runStage(ctx, catchUpSlice);
        for (const stage of [startCheck, checkSlice]) await runStage(ctx, stage);
        await untilReady(ctx);
      } else {
        await runStage(ctx, keepReady);
      }
      await openWindow(ctx);
      for (const row of await rawRows(db, type, table)) {
        expect(row).toMatchObject({
          [col(type, 'size')]: null,
          [col(type, 'price')]: null,
          [`${col(type, 'price')}_currency`]: null,
        });
      }
      const values = await Promise.all(
        rows.map(async (r) => (await store.get(type.id, r.id))?.values),
      );
      expect(values).toEqual([...saved, ...[2, 3].map((i) => vals(type, { name: `n${i}` }))]);
    }
  }, 180_000);

  /** Sets the placement as a copy that met a value its column does not take left it. */
  const failedFor = (db: TenantDb, type: RecordTypeDef, recordId: string, fieldId: string) =>
    asMigrator(db, (c) =>
      c.query(
        `update tenant.record_type_placements set state = 'failed', last_error = $2::jsonb
          where type_id = $1::uuid`,
        [type.id, JSON.stringify({ code: 'value_not_castable', recordId, fieldId })],
      ),
    );
  const sized = () =>
    jsonType('item', [
      ['name', 'text'],
      ['size', 'number'],
    ]);

  it('a move that failed for such a field ends after a retry', async () => {
    const db = await newTenant();
    const type = sized();
    const now = retyped(type, { size: 'text' });
    const table = await planTable(db, type);
    const values = vals(type, { name: 'a', size: 'large' });
    const [row] = await seed(db, now, [values]);
    const id = row?.id as string;
    await setState(db, type, 'copying');
    await failedFor(db, type, id, fid(type, 'size'));
    const ctx = contextOf(db, now);
    expect(await retryMove(ctx, new Date(), null)).toEqual({ more: false });
    expect(await placementOf(db, type)).toMatchObject({ state: 'created', last_error: null });
    await moveWhole(ctx);
    expect((await rawRows(db, type, table))[0]).toMatchObject({ [col(type, 'size')]: null });
    expect((await storeOf(db, [now]).get(type.id, id))?.values).toEqual(values);
  }, 120_000);

  it('a removed field whose values do not fit its column fails with its name, and moves once it is published again and retried', async () => {
    const db = await newTenant();
    const type = sized();
    const now = retyped(type, { size: 'text' });
    await planTable(db, type);
    const values = vals(type, { name: 'a', size: 'large' });
    const [row] = await seed(db, now, [values]);
    const id = row?.id as string;
    const gone = { ...type, fields: type.fields.filter((f) => f.key !== 'size') };
    await copyWhole(contextOf(db, gone));
    expect(await placementOf(db, type)).toMatchObject({
      state: 'failed',
      last_error: { code: 'value_not_castable', recordId: id, fieldId: fid(type, 'size') },
    });
    const ctx = contextOf(db, now);
    await retryMove(ctx, new Date(), null);
    await moveWhole(ctx);
    expect((await storeOf(db, [now]).get(type.id, id))?.values).toEqual(values);
  }, 120_000);
});

// ---------- people saving meanwhile ----------

describe('changes during the copy', () => {
  it('writers during the copy lose nothing: create, update and remove', async () => {
    const db = await newTenant();
    // 500 records in a batch, so there are writes between the batches.
    const type = wideType(100);
    const rows = await seed(db, type, named(type, 2_500));
    const table = await planTable(db, type);
    const store = storeOf(db, [type]);
    const ctx = contextOf(db, type);
    const run = copyWhole(ctx);
    let copying = true;
    const end = run.finally(() => {
      copying = false;
    });
    const made: string[] = [];
    const removed: string[] = [];
    /** Saves without a pause while the copy runs, each writer on records of its own. */
    const writer = async (n: number) => {
      for (let i = n; copying && i < rows.length; i += 4) {
        const id = rows[i]?.id as string;
        await store.update(type.id, id, {
          expectedVersion: 1,
          values: vals(type, { f0: `changed ${i}`, f1: 'new' }),
        });
        if (i % 3 === 0) {
          await store.remove(type.id, id, { expectedVersion: 2 });
          removed.push(id);
        }
        const created = await store.create(type.id, { values: vals(type, { f0: `made ${i}` }) });
        made.push(created.id);
      }
    };
    await Promise.all([end, ...[0, 1, 2, 3].map(writer)]);
    expect(made.length).toBeGreaterThan(0);
    expect(removed.length).toBeGreaterThan(0);
    // The writers have stopped: after one more catch-up a record differs only when its note committed
    // behind a larger number that was read before ("a note that commits late", below).
    await runStage(ctx, catchUpSlice);
    const { copiedSeq } = (await placementOf(db, type)).progress;
    const notes = await notesOf(db, type);
    expect(notes.length).toBeGreaterThan(0);
    const early = new Set(notes.filter((n) => BigInt(n.seq) < BigInt(copiedSeq)).map((n) => n.id));
    const { differing } = await compared(db, type, table);
    expect(differing.filter((id) => !early.has(id))).toEqual([]);
    // And no more of them than notes the catch-up did not read: one it read and did not copy shows.
    const { audit } = await tracesOf(db, type);
    const read = sum(
      audit.filter((a) => a.action === 'recordTypeMoves.catchUp'),
      'notes',
    );
    expect(differing.length).toBeLessThanOrEqual(notes.length - read);
    // Nothing is lost: the check behind the fence finds those.
    for (const stage of [startCheck, checkSlice]) await runStage(ctx, stage);
    await expectSame(db, type, table, rows.length + made.length);
  }, 180_000);

  it('a record deleted for good leaves the table', async () => {
    const db = await newTenant();
    const type = jsonType('item', [['name', 'text']]);
    const rows = await seed(db, type, named(type, 3, 'name'));
    const table = await planTable(db, type);
    const ctx = contextOf(db, type);
    await copyWhole(ctx);
    await purge(db, type, rows[1]?.id as string);
    await runStage(ctx, catchUpSlice);
    expect((await rawRows(db, type, table)).map((r) => r.id)).toEqual([rows[0]?.id, rows[2]?.id]);
    const { audit } = await tracesOf(db, type);
    expect(audit.at(-1)?.detail).toMatchObject({ notes: 1, copied: 0, deleted: 1 });
  }, 60_000);

  it('a note that commits late is not lost for the check', async () => {
    const db = await newTenant();
    const type = jsonType('item', [['name', 'text']]);
    const [late, early] = (await seed(db, type, named(type, 2, 'name'))).map((r) => r.id) as [
      string,
      string,
    ];
    await planTable(db, type);
    const ctx = contextOf(db, type);
    await copyWhole(ctx);
    // The first writer has its number and is not committed when the second one is read.
    await asMigrator(db, async (c) => {
      await c.query('begin');
      await c.query('update tenant.records_v2 set version = version + 1 where id = $1::uuid', [
        late,
      ]);
      await storeOf(db, [type]).update(type.id, early, {
        expectedVersion: 1,
        values: vals(type, { name: 'early' }),
      });
      await runStage(ctx, catchUpSlice);
      await c.query('commit');
    });
    const { copiedSeq } = (await placementOf(db, type)).progress;
    const notes = await notesOf(db, type);
    expect(notes.map((n) => n.id)).toEqual([late, early]);
    expect(copiedSeq).toBe(notes[1]?.seq);
    expect(BigInt(notes[0]?.seq as string)).toBeLessThan(BigInt(copiedSeq));
    // It stays, whatever else is caught up: the check behind the fence finds it.
    await storeOf(db, [type]).create(type.id, { values: vals(type, { name: 'more' }) });
    await runStage(ctx, catchUpSlice);
    expect((await notesOf(db, type))[0]).toEqual(notes[0]);
  }, 60_000);

  it('a full round is followed by another one until few are left', async () => {
    const db = await newTenant();
    const type = wideType(200);
    const rows = await seed(db, type, named(type, 200));
    const table = await planTable(db, type);
    const ctx = contextOf(db, type);
    await copyWhole(ctx);
    await write(db, (tx) =>
      tx.query(
        'update tenant.records_v2 set version = version + 1 where tenant_id = $1::uuid and type_id = $2::uuid',
        [tx.tenantId, type.id],
      ),
    );
    expect(await catchUpSlice(ctx)).toEqual({ more: false });
    const rounds = (await tracesOf(db, type)).audit.filter(
      (a) => a.action === 'recordTypeMoves.catchUp',
    );
    // 62 noted rows a round at 200 columns.
    expect(rounds.map((r) => r.detail.notes)).toEqual([62, 62, 62, 14]);
    await expectSame(db, type, table, rows.length);
  }, 60_000);
});

// ---------- stopped, twice at once, again ----------

describe('runs that stop or meet', () => {
  it('stopped after any batch it resumes and ends the same', async () => {
    const db = await newTenant();
    const type = wideType(200);
    const rows = await seed(db, type, named(type, 300));
    const table = await planTable(db, type);
    // Leftovers of an earlier try, so the emptying is stopped too.
    await setState(db, type, 'copying');
    await runStage(contextOf(db, type), copySlice);
    await forceState(db, type, 'created');

    const { commit, changes } = dying(db);
    const ctx = contextOf(db, type, { commit });
    /** Every call dies at its next change; a killed run is started again. How often it died. */
    const untilDone = async (stage: (ctx: MoveContext) => Promise<MoveSlice>): Promise<number> => {
      for (let kills = 0; kills < 200; kills += 1) {
        try {
          await runStage(ctx, stage);
          return kills;
        } catch (error) {
          if (!(error instanceof Killed)) throw error;
        }
      }
      throw new Error('it does not end');
    };
    // Three batches and the change of the state, each killed before and after; and before the two
    // looks that find nothing: at the emptied table, and at the state that is changed already.
    expect(await untilDone(startCopy)).toBe(10);
    // Three batches and the end, and the look that finds the end.
    expect(await untilDone(copySlice)).toBe(9);
    const store = storeOf(db, [type]);
    for (const row of rows.slice(0, 5)) await store.remove(type.id, row.id, { expectedVersion: 1 });
    expect(await untilDone(catchUpSlice)).toBe(3);
    expect(changes()).toBe(9);

    await expectSame(db, type, table, 300);
    const { audit } = await tracesOf(db, type);
    const copies = audit.filter((a) => a.action === 'recordTypeMoves.copy' && a.detail.copied);
    // The first three batches are the earlier try's.
    expect(copies.slice(3).map((a) => a.detail.copied)).toEqual([125, 125, 50]);
    expect((await placementOf(db, type)).progress.copied).toBe(300);
  }, 120_000);

  it('a slice ends when its budget is spent and says that work is left', async () => {
    const db = await newTenant();
    const type = wideType(200);
    await seed(db, type, named(type, 300));
    const table = await planTable(db, type);
    let looks = 0;
    // One batch a slice.
    const budget = {
      remainingMs: () => 1_000,
      expired: () => {
        looks += 1;
        return looks % 2 === 0;
      },
    };
    const ctx = contextOf(db, type, { budget });
    await runStage(ctx, startCopy);
    looks = 0;
    expect(await copySlice(ctx)).toEqual({ more: true });
    expect((await placementOf(db, type)).progress.copied).toBe(125);
    expect(await runStage(ctx, copySlice)).toBeGreaterThan(2);
    await expectSame(db, type, table, 300);
  }, 60_000);

  it('two runs at once copy each record once and end the same', async () => {
    const db = await newTenant();
    const type = wideType(200);
    await seed(db, type, named(type, 1_000));
    const table = await planTable(db, type);
    const ctx = contextOf(db, type);
    await Promise.all([runStage(ctx, startCopy), runStage(ctx, startCopy)]);
    await Promise.all([runStage(ctx, copySlice), runStage(ctx, copySlice)]);
    await storeOf(db, [type]).create(type.id, { values: vals(type, { f0: 'new' }) });
    await Promise.all([runStage(ctx, catchUpSlice), runStage(ctx, catchUpSlice)]);
    await expectSame(db, type, table, 1_001);
    const { audit } = await tracesOf(db, type);
    const of = (name: string) => audit.filter((a) => a.action === `recordTypeMoves.${name}`);
    expect(of('startCopy')).toHaveLength(1);
    expect(sum(of('copy'), 'copied')).toBe(1_000);
    expect(sum(of('catchUp'), 'copied')).toBe(1);
    expect((await placementOf(db, type)).progress.copied).toBe(1_000);
  }, 60_000);

  it('leftover rows of an earlier try are emptied first', async () => {
    const db = await newTenant();
    const type = jsonType('item', [['name', 'text']]);
    const rows = await seed(db, type, named(type, 5, 'name'));
    const table = await planTable(db, type);
    const ctx = contextOf(db, type);
    await copyWhole(ctx);
    const store = storeOf(db, [type]);
    await store.update(type.id, rows[0]?.id as string, {
      expectedVersion: 1,
      values: vals(type, { name: 'noted' }),
    });
    // What the earlier try answered must not be asked again.
    const answered = { confirmedAt: '2026-04-01T00:00:00.000Z' };
    await asMigrator(db, (c) =>
      c.query(
        `update tenant.record_type_placements
            set state = 'failed', last_error = '{"code":"x"}',
                progress = progress || jsonb_build_object('answered', $2::jsonb, 'countedAt', now())
          where type_id = $1::uuid`,
        [type.id, JSON.stringify(answered)],
      ),
    );
    await setState(db, type, 'created');
    // Gone while nobody noted it: only the emptying takes it out of the table.
    await purge(db, type, rows[4]?.id as string);

    expect(await startCopy(ctx)).toEqual({ more: false });
    expect(await rawRows(db, type, table)).toEqual([]);
    expect(await notesOf(db, type)).toEqual([]);
    const begun = await placementOf(db, type);
    expect(begun).toMatchObject({ state: 'copying', last_error: null });
    expect(begun.progress).toEqual({
      copied: 0,
      total: 0,
      copiedSeq: '0',
      verifiedSeq: '0',
      emptying: false,
      answered,
    });
    const emptied = (await tracesOf(db, type)).audit.filter(
      (a) => a.action === 'recordTypeMoves.empty',
    );
    expect(emptied.map((a) => a.detail)).toEqual([
      { typeId: type.id, state: 'created', emptied: 5, notes: 1 },
    ]);
    await copyWhole(ctx);
    await expectSame(db, type, table, 4);
  }, 60_000);

  it('a batch of the emptying is found by its keys, however many rows and notes are left', async () => {
    const db = await newTenant();
    const type = jsonType('item', [['name', 'text']]);
    const n = 6_000;
    await seed(db, type, named(type, n, 'name'));
    const table = await planTable(db, type);
    const ctx = contextOf(db, type);
    await startCopy(ctx);
    await copySlice(ctx);
    await write(db, (tx) =>
      tx.query(
        'update tenant.records_v2 set version = version + 1 where tenant_id = $1::uuid and type_id = $2::uuid',
        [tx.tenantId, type.id],
      ),
    );
    await forceState(db, type, 'created');

    // The plan of every delete, taken right before it runs. A list of keys compared with each row
    // made a batch as slow as the table is long, and a long one could never be emptied.
    const plans: string[] = [];
    const commit: MoveContext['commit'] = (change) =>
      commitChange(db, {
        ...change,
        apply: (tx) =>
          change.apply({
            ...tx,
            query: async <T extends Record<string, unknown>>(text: string, params?: unknown[]) => {
              if (change.action === 'recordTypeMoves.empty' && text.startsWith('delete')) {
                // The notes of all test files share one table: a small one would be read whole.
                await tx.query(`select set_config('enable_seqscan', 'off', true)`);
                const lines = await tx.query<Record<string, string>>(`explain ${text}`, params);
                plans.push(lines.map((l) => Object.values(l)[0]).join('\n'));
              }
              return tx.query<T>(text, params);
            },
          }),
      });
    expect(await startCopy({ ...ctx, commit })).toEqual({ more: false });
    // Three full batches and the look that finds nothing, each of the table and of the notes.
    expect(plans).toHaveLength(8);
    for (const plan of plans) {
      expect(plan).toMatch(/Index Cond: .*\b(id|seq) <= /);
      expect(plan).not.toContain('ANY');
    }
    const emptied = (await tracesOf(db, type)).audit.filter(
      (a) => a.action === 'recordTypeMoves.empty',
    );
    expect(emptied.map((a) => [a.detail.emptied, a.detail.notes])).toEqual(
      Array.from({ length: 3 }, () => [2_000, 2_000]),
    );
    expect(await rawRows(db, type, table)).toEqual([]);
    expect(await notesOf(db, type)).toEqual([]);
  }, 60_000);

  it('a stage called in another state writes nothing', async () => {
    const db = await newTenant();
    const type = jsonType('item', [['name', 'text']]);
    await seed(db, type, named(type, 2, 'name'));
    const table = await planTable(db, type);
    const ctx = contextOf(db, type);
    const { rev } = await placementOf(db, type);
    for (const stage of [copySlice, catchUpSlice])
      expect(await stage(ctx)).toEqual({ more: false });
    expect((await placementOf(db, type)).rev).toBe(rev);
    await copyWhole(ctx);
    const done = await placementOf(db, type);
    const traces = await tracesOf(db, type);
    await copyWhole(ctx);
    expect(await placementOf(db, type)).toEqual(done);
    expect(await tracesOf(db, type)).toEqual(traces);
    await expectSame(db, type, table, 2);
  }, 60_000);
});

// ---------- refusals ----------

/** Everything the copy can write for the type but its placement and its traces. */
const rowsOf = async (db: TenantDb, type: RecordTypeDef, table: string) => ({
  shared: await rawRows(db, type, SHARED),
  own: await rawRows(db, type, table),
});

describe('a copy that cannot go on', () => {
  it('a value that does not fit fails the move, names the record and field and changes nothing', async () => {
    const db = await newTenant();
    const fields: Extra[] = Array.from({ length: 200 }, (_, i) => [`f${i}`, 'text']);
    const type = jsonType('item', [...fields, ['size', 'number'], ['price', 'money']]);
    const size = fid(type, 'size');
    const price = fid(type, 'price');
    const limit = batchFor(202, TYPE_MOVE_BATCH);
    const rows = await seed(db, type, named(type, limit + 20));
    const id = rows[limit + 7]?.id as string;
    const table = await planTable(db, type);
    const ctx = contextOf(db, type);
    /** The copy fails at `id` with `data` stored for it, and is put back for another try. */
    const failsWith = async (data: string, fieldId: string, at = 'copy') => {
      if (at === 'copy') {
        await setData(db, id, data);
        await runStage(ctx, startCopy);
      } else {
        await copyWhole(ctx);
        await setData(db, id, data);
      }
      const before = await rowsOf(db, type, table);
      expect(await (at === 'copy' ? copySlice : catchUpSlice)(ctx)).toEqual({ more: false });
      const failed = await placementOf(db, type);
      expect(failed.state).toBe('failed');
      expect(failed.last_error).toEqual({ code: 'value_not_castable', recordId: id, fieldId });
      const after = await rowsOf(db, type, table);
      expect(after.shared).toEqual(before.shared);
      if (at === 'copy') {
        // The batch before stays, of the one with the value there is nothing.
        expect(after.own.map((r) => r.id)).toEqual(rows.slice(0, limit).map((r) => r.id));
        expect(failed.progress.copied).toBe(limit);
      } else {
        expect(after.own).toEqual(before.own);
      }
      expect(JSON.stringify([failed, await tracesOf(db, type)])).not.toContain('secret');
      const { audit } = await tracesOf(db, type);
      expect(audit.at(-1)).toEqual({
        action: 'recordTypeMoves.unfit',
        object_id: type.id,
        detail: { typeId: type.id, state: 'failed', code: 'value_not_castable' },
      });
      await setData(db, id, '{}');
      await setState(db, type, 'created');
    };
    // Not a number at all: SQLSTATE 22P02. An amount without a currency: the check of the table, 23514.
    await failsWith(JSON.stringify({ [size]: 'secret' }), size);
    await failsWith(JSON.stringify({ [price]: { amount: 5 } }), price);
    await failsWith(JSON.stringify({ [size]: 'secret' }), size, 'catch-up');

    await copyWhole(ctx);
    await expectSame(db, type, table, rows.length);
  }, 120_000);

  it('a refused batch without a value to name throws an error without the text of the database', async () => {
    const db = await newTenant();
    const type = jsonType('item', [['name', 'text']]);
    await seed(db, type, [vals(type, { name: 'secret' })]);
    await planTable(db, type);
    const refused = Object.assign(new Error('failing row contains (secret)'), { code: '23502' });
    const ctx = contextOf(db, type, {
      commit: (change) =>
        change.action === 'recordTypeMoves.copy'
          ? Promise.reject(refused)
          : commitChange(db, change),
    });
    await startCopy(ctx);
    const error = await copySlice(ctx).catch((e: unknown) => e as Error);
    expect(error).toMatchObject({ code: 'MOVE_COPY_REFUSED', sqlState: '23502' });
    expect((error as Error).message).not.toContain('secret');
    expect((error as Error).cause).toBeUndefined();
    expect((await placementOf(db, type)).state).toBe('copying');
  }, 60_000);

  it('a plan with a column that is not live copies nothing and says so', async () => {
    const db = await newTenant();
    const type = jsonType('item', [
      ['name', 'text'],
      ['size', 'number'],
    ]);
    await seed(db, type, named(type, 3, 'name'));
    const table = await planTable(db, type);
    await asMigrator(db, async (c) => {
      const where = 'type_id = $1::uuid and field_id = $2::uuid';
      const key = [type.id, fid(type, 'size')];
      await c.query(`delete from tenant.record_type_columns where ${where}`, key);
      await c.query(
        `insert into tenant.record_type_columns (tenant_id, type_id, field_id, kind, state)
         values (current_setting('app.tenant_id')::uuid, $1::uuid, $2::uuid, 'numeric', 'added')`,
        key,
      );
    });
    const ctx = contextOf(db, type);
    for (const stage of [startCopy, copySlice]) expect(await stage(ctx)).toEqual({ more: false });
    expect(await placementOf(db, type)).toMatchObject({
      state: 'failed',
      last_error: { code: 'plan_mismatch' },
      copy_started_at: null,
    });
    expect(await rawRows(db, type, table)).toEqual([]);
    expect((await tracesOf(db, type)).audit.map((a) => a.detail)).toEqual([
      { typeId: type.id, state: 'failed', code: 'plan_mismatch' },
    ]);
  }, 60_000);

  it('a tenant that is not split is neither copied nor changed', async () => {
    const db = await newTenant();
    const type = jsonType('item', [['name', 'text']]);
    await seed(db, type, named(type, 3, 'name'));
    const table = await planTable(db, type);
    const ctx = contextOf(db, type);
    const refusedIn = async (stage: (c: MoveContext) => Promise<MoveSlice>) => {
      const before = [await placementOf(db, type), await tracesOf(db, type)];
      for (const layout of ['legacy', 'copying'] as const) {
        await setRecordStorage(db.tenantId, layout);
        await expect(stage(ctx)).rejects.toMatchObject({ code: 'MOVE_NOT_SPLIT' });
      }
      await setRecordStorage(db.tenantId, 'split');
      expect([await placementOf(db, type), await tracesOf(db, type)]).toEqual(before);
    };
    await refusedIn(startCopy);
    await startCopy(ctx);
    await refusedIn(copySlice);
    await refusedIn(catchUpSlice);
    expect(await rawRows(db, type, table)).toEqual([]);
  }, 60_000);
});

// ---------- the fence ----------

describe('the fence', () => {
  it('a long holder of the lock ends a fence as not granted, also in the prologue', async () => {
    const db = await newTenant();
    const type = jsonType('item', [['name', 'text']]);
    await seed(db, type, named(type, 2, 'name'));
    const table = await planTable(db, type);
    const ctx = contextOf(db, type);
    /** Runs `fn` while another session holds the records lock of the tenant. */
    const whileHeld = <T>(form: '' | '_shared', fn: () => Promise<T>): Promise<T> =>
      withConn(
        'migrator',
        'tenant',
        async (c) => {
          const key = `hashtextextended('erp.records:' || $1::uuid::text, 0)`;
          await c.query(`select pg_advisory_lock${form}(${key})`, [db.tenantId]);
          return fn();
        },
        movedEnv(),
      );
    let begun = 0;
    const fence = () =>
      changeFenced(
        ctx,
        { name: 'startCopy', from: ['created'] },
        async () => {
          begun += 1;
          return null;
        },
        { maxWaitMs: 300 },
      );
    const before = await placementOf(db, type);

    // Another writer holds the shared form: the exclusive one is not granted.
    await whileHeld('_shared', async () => {
      expect(await fence()).toEqual({ granted: false });
      expect(await startCopy(ctx)).toEqual({ more: true });
    });
    // The swap of a restore holds it whole: the change does not get past its prologue.
    vi.stubEnv('TENANT_STATEMENT_TIMEOUT_MS', '300');
    await whileHeld('', async () => {
      expect(await fence()).toEqual({ granted: false });
      expect(await startCopy(ctx)).toEqual({ more: true, heldUp: true });
    });
    // The limit of the transaction can come first.
    vi.stubEnv('TENANT_STATEMENT_TIMEOUT_MS', '5000');
    vi.stubEnv('TENANT_TX_LIMIT_MS', '300');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await whileHeld('', async () => {
      expect(await fence()).toEqual({ granted: false });
      expect(await startCopy(ctx)).toEqual({ more: true, heldUp: true });
    });
    vi.unstubAllEnvs();
    expect(begun).toBe(0);
    expect(await placementOf(db, type)).toEqual(before);
    expect(await tracesOf(db, type)).toEqual({ audit: [], events: [] });

    expect(await fence()).toMatchObject({ granted: true, result: { wrote: false }, attempts: 1 });
    // Once the work has begun the same error is one.
    vi.stubEnv('TENANT_STATEMENT_TIMEOUT_MS', '300');
    const slow = changeFenced(
      ctx,
      { name: 'startCopy', from: ['created'] },
      async (tx) => {
        await tx.query('select pg_sleep(5)');
        return null;
      },
      { maxWaitMs: 300 },
    );
    await expect(slow).rejects.toMatchObject({ code: '57014' });
    vi.unstubAllEnvs();

    // A slice of the copy that is held up is no failed move either.
    await startCopy(ctx);
    vi.stubEnv('TENANT_STATEMENT_TIMEOUT_MS', '300');
    await whileHeld('', async () => {
      for (const stage of [copySlice, catchUpSlice]) {
        expect(await stage(ctx)).toEqual({ more: true, heldUp: true });
      }
    });
    vi.unstubAllEnvs();
    expect(await placementOf(db, type)).toMatchObject({ state: 'copying', last_error: null });
    await copyWhole(ctx);
    await expectSame(db, type, table, 2);
  }, 60_000);

  it('a change of nothing writes nothing, not even the revision', async () => {
    const db = await newTenant();
    const type = jsonType('item', [['name', 'text']]);
    await planTable(db, type);
    const { rev } = await placementOf(db, type);
    const outcome = await changeMove(
      contextOf(db, type),
      { name: 'test', from: ['created'] },
      async (_tx, at) => ({
        event: 'changed',
        progress: { ...at.progress },
        lastError: null,
        counts: { copied: 0 },
      }),
    );
    expect(outcome).toMatchObject({ wrote: false, at: { state: 'created' } });
    expect((await placementOf(db, type)).rev).toBe(rev);
    expect(await tracesOf(db, type)).toEqual({ audit: [], events: [] });
  }, 60_000);
});

// ---------- the audit ----------

describe('the audit of a move', () => {
  it('one audit row and one event per batch, with counts and no value', async () => {
    const db = await newTenant();
    const type = wideType(200);
    const rows = await seed(
      db,
      type,
      Array.from({ length: 300 }, () => vals(type, { f0: 'secret' })),
    );
    await planTable(db, type);
    const ctx = contextOf(db, type);
    await copyWhole(ctx);
    await storeOf(db, [type]).update(type.id, rows[0]?.id as string, {
      expectedVersion: 1,
      values: vals(type, { f0: 'secret too' }),
    });
    await runStage(ctx, catchUpSlice);
    const { audit, events } = await tracesOf(db, type);
    const of = (more: JsonObject) => ({ typeId: type.id, state: 'copying', ...more });
    expect(audit.map((a) => [a.action, a.detail])).toEqual([
      ['recordTypeMoves.startCopy', of({ total: 0, notes: 0 })],
      ['recordTypeMoves.copy', of({ copied: 125 })],
      ['recordTypeMoves.copy', of({ copied: 125 })],
      ['recordTypeMoves.copy', of({ copied: 50 })],
      ['recordTypeMoves.copy', of({})],
      ['recordTypeMoves.catchUp', of({ notes: 1, copied: 1, deleted: 0 })],
    ]);
    expect(events.map((e) => e.payload)).toEqual(audit.map((a) => a.detail));
    expect(events.map((e) => e.topic.split('.')[1])).toEqual([
      'changed',
      'copied',
      'copied',
      'copied',
      'changed',
      'copied',
    ]);
    expect(JSON.stringify([audit, events])).not.toContain('secret');
  }, 60_000);

  it('an audit row of the move shows no count to a member who reads only a part of the type', async () => {
    const db = await newTenant();
    const type = jsonType('item', [
      ['name', 'text'],
      ['size', 'number'],
    ]);
    const rows = await seed(db, type, named(type, 4, 'name'));
    await planTable(db, type);
    const ctx = contextOf(db, type);
    const again = async () => {
      await setState(db, type, 'failed');
      await setState(db, type, 'created');
    };
    // Every stage once: the copy, a catch-up, the emptying before a second try, a value that does
    // not fit.
    await copyWhole(ctx);
    await purge(db, type, rows[3]?.id as string);
    await runStage(ctx, catchUpSlice);
    await again();
    await setData(db, rows[0]?.id as string, JSON.stringify({ [fid(type, 'size')]: 'x' }));
    await copyWhole(ctx);
    const { audit } = await tracesOf(db, type);
    expect(new Set(audit.map((a) => a.action.split('.')[1]))).toEqual(
      new Set(['startCopy', 'copy', 'catchUp', 'empty', 'unfit']),
    );

    const seenBy = (read: AccessPolicy['types'][string]['read']) =>
      auditDetailsFor(
        depsOf(db, [type], { types: { [type.id]: rules({ read }) } }),
        audit.map((a) => ({
          objectKind: 'record_type_move',
          objectId: a.object_id,
          detail: a.detail as JsonObject,
        })),
      );
    const part = await seenBy(when(cmp('eq', fid(type, 'name'), 'name 1')));
    expect(JSON.stringify(part)).not.toMatch(/:\s*\d/);
    expect(part).toHaveLength(audit.length);
    for (const detail of part) expect(detail).toMatchObject({ typeId: type.id });
    // A reader of all records sees the counts, one of none sees nothing.
    expect(await seenBy({ allow: true })).toEqual(audit.map((a) => a.detail));
    expect(await seenBy({ allow: false })).toEqual(audit.map(() => ({})));
  }, 60_000);
});
