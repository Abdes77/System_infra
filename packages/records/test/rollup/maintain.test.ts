// TS9BS03: applying records to stored totals, building them in batches that may stop anywhere, and
// deleting a switched-off one, on the real database and on both storage settings (`pnpm
// test:legacy` runs the legacy layout). What is stored is compared with a calculation in
// JavaScript (`expectedRows`) and with the sums of its own members (`faults`).
import type { TenantDb, TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { describe, expect, it } from 'vitest';
import { createRecordStore, type RecordTypeDef } from '../../src/index.ts';
import type { PlannedRollup } from '../../src/rollup/index.ts';
import { TOTALS_BATCH } from '../../src/rollup/index.ts';
import { tableOf } from '../../src/store/get.ts';
import {
  applyRecords,
  buildBatch,
  contributionSql,
  insertRollup,
  isDataError,
  lockTotals,
  markUnneeded,
  purgeBatch,
  saveCheck,
  setRollupState,
  storedRollups,
  TOTALS_PURGE_BATCH,
  TOTALS_SAVING_FROM,
  TotalsBusy,
} from '../../src/store/rollup/index.ts';
import { switchOffRollupsOf } from '../../src/store/rollup/switch-off.ts';
import { systemPolicy } from '../../src/system.ts';
import {
  ACTOR,
  applyIds,
  buildAll,
  buildOnce,
  columnOf,
  definition,
  expectedRows,
  faults,
  idOf,
  inChange,
  putRecords,
  record,
  rollupOf,
  rowsOf,
  SOUND,
  STORAGES,
  sampleType,
  startRollup,
  type TestRecord,
  testTenants,
  trace,
  underLock,
  watchingJit,
  withTexts,
} from './support.ts';

const tenantDb = testTenants();
const eur = (amount: number) => ({ amount, currency: 'EUR' });
const usd = (amount: number) => ({ amount, currency: 'USD' });
const REF = '0190a5e0-0000-7000-8000-0000000000aa';

/** By day and choice, a number and an amount: what most tests here store. */
const byDay = (type: RecordTypeDef): PlannedRollup =>
  definition(type, {
    dateField: idOf(type, 'date'),
    grain: 'day',
    dims: [idOf(type, 'choice')],
    measures: [idOf(type, 'number'), idOf(type, 'money')],
  });

const CHOICES = ['todo', 'doing', 'done'];
/** Records over a few days, choices and currencies, some without a date, a choice or a value. */
const mixed = (count: number): TestRecord[] =>
  Array.from({ length: count }, (_, i) =>
    record({
      ...(i % 7 === 0 ? {} : { date: `2026-03-0${(i % 4) + 1}` }),
      ...(i % 5 === 0 ? {} : { choice: CHOICES[i % 3] }),
      ...(i % 11 === 0 ? {} : { number: i - 20 }),
      ...(i % 3 === 0 ? {} : { money: i % 2 === 0 ? eur(i * 10) : usd(i) }),
    }),
  );
const ids = (records: readonly TestRecord[]) => records.map((r) => r.id);

/** The rows are those of `records`, and the rollup is sound. */
async function expectHolds(
  db: TenantDb,
  id: string,
  type: RecordTypeDef,
  def: PlannedRollup,
  records: readonly TestRecord[],
): Promise<void> {
  expect(await rowsOf(db, id)).toEqual(expectedRows(type, def, records));
  expect(await faults(db, id)).toEqual(SOUND);
  const live = records.filter((r) => !r.deleted).length;
  expect((await rollupOf(db, id)).memberCount).toBe(live);
}

/** `tx` that runs `before` once, right before its first statement that matches `at`. */
function hooked(tx: TenantWriteTx, at: RegExp, before: () => Promise<unknown>): TenantWriteTx {
  let done = false;
  return {
    ...tx,
    query: async (text, params) => {
      if (!done && at.test(text)) {
        done = true;
        await before();
      }
      return tx.query(text, params);
    },
  };
}

describe.each(STORAGES)('applying records, %s storage', (storage) => {
  const type = sampleType(storage);
  const def = byDay(type);

  it('apply-twice: the same ids again, in any order, in parts and named twice, write nothing', async () => {
    const db = await tenantDb();
    const records = mixed(60);
    await putRecords(db, type, records);
    const id = await startRollup(db, def);
    expect(await applyIds(db, id, type, ids(records))).toEqual({ applied: 60 });
    await expectHolds(db, id, type, def, records);

    const before = await trace(db, id);
    const all = ids(records);
    expect(await applyIds(db, id, type, all)).toEqual({ applied: 0 });
    expect(await applyIds(db, id, type, [...all].reverse().slice(0, 25))).toEqual({ applied: 0 });
    expect(await applyIds(db, id, type, [...all.slice(3, 9), ...all.slice(3, 9)])).toEqual({
      applied: 0,
    });
    // An id of no record, of a record of another type, and no id at all.
    const other = sampleType(storage === 'json' ? 'table' : 'json');
    const foreign = record({ number: 5 });
    await putRecords(db, other, [foreign]);
    expect(await applyIds(db, id, type, [newId(), foreign.id])).toEqual({ applied: 0 });
    expect(await applyIds(db, id, type, [])).toEqual({ applied: 0 });
    expect(await trace(db, id)).toEqual(before);
  });

  it('apply-version: an update moves the record between rows and sums; a lower version counts as different too', async () => {
    const db = await tenantDb();
    const a = record({ date: '2026-03-01', choice: 'todo', number: 10, money: eur(100) });
    const b = record({ date: '2026-03-01', choice: 'todo', number: 1, money: eur(7) });
    await putRecords(db, type, [a, b]);
    const id = await startRollup(db, def);
    await applyIds(db, id, type, ids([a, b]));

    const steps: [string, TestRecord][] = [
      ['another day', { ...a, version: 2, values: { ...a.values, date: '2026-03-02' } }],
      ['another choice', { ...a, version: 3, values: { ...a.values, choice: 'done' } }],
      ['back beside b', { ...a, version: 4 }],
      // Counts cancel out in the row and only the sums change.
      [
        'other amounts only',
        { ...a, version: 5, values: { ...a.values, number: 11, money: eur(1) } },
      ],
      ['another currency', { ...a, version: 6, values: { ...a.values, money: usd(1) } }],
      ['no values, no date', { ...a, version: 7, values: { choice: 'todo' } }],
      ['a lower version', { ...a, version: 2, values: { number: 3, date: '2026-03-01' } }],
    ];
    for (const [name, next] of steps) {
      await putRecords(db, type, [next]);
      expect(await applyIds(db, id, type, ids([a, b])), name).toEqual({ applied: 1 });
      await expectHolds(db, id, type, def, [next, b]);
      expect(await applyIds(db, id, type, ids([a, b])), name).toEqual({ applied: 0 });
    }
  });

  it('apply-delete: a record deleted by the store leaves rows and members, its row goes when it was the last', async () => {
    const db = await tenantDb();
    const store = createRecordStore({
      db,
      schema: { types: [type] },
      policy: systemPolicy(),
      actor: ACTOR,
    });
    const a = record({ date: '2026-03-01', choice: 'todo', number: 10, money: eur(100) });
    const b = record({ date: '2026-03-01', choice: 'todo', number: 1 });
    await putRecords(db, type, [a, b]);
    const id = await startRollup(db, def);
    await applyIds(db, id, type, ids([a, b]));

    await store.remove(type.id, a.id, { expectedVersion: 1 });
    expect(await applyIds(db, id, type, [a.id])).toEqual({ applied: 1 });
    await expectHolds(db, id, type, def, [b]);

    await store.remove(type.id, b.id, { expectedVersion: 1 });
    expect(await applyIds(db, id, type, ids([a, b]))).toEqual({ applied: 1 });
    expect(await rowsOf(db, id)).toEqual([]);
    expect(await rollupOf(db, id)).toMatchObject({ rowCount: 0, memberCount: 0 });
    expect(await applyIds(db, id, type, ids([a, b]))).toEqual({ applied: 0 });
  });

  it('apply-restore: a record that is no longer deleted is counted again', async () => {
    const db = await tenantDb();
    const a = record({ date: '2026-03-01', choice: 'todo', number: 10, money: eur(100) });
    const b = record({ date: '2026-03-01', choice: 'todo', number: 1 });
    await putRecords(db, type, [a, b]);
    const id = await startRollup(db, def);
    await applyIds(db, id, type, ids([a, b]));
    const first = await rowsOf(db, id);

    await putRecords(db, type, [{ ...a, version: 2, deleted: true }]);
    expect(await applyIds(db, id, type, [a.id])).toEqual({ applied: 1 });
    await expectHolds(db, id, type, def, [b]);
    await putRecords(db, type, [{ ...a, version: 3 }]);
    expect(await applyIds(db, id, type, [a.id])).toEqual({ applied: 1 });
    expect(await rowsOf(db, id)).toEqual(first);
    expect(await faults(db, id)).toEqual(SOUND);
  });

  it('apply-long-text: four text dimensions of 500 four-byte characters', async () => {
    const db = await tenantDb();
    const long = withTexts(type, 3);
    const keys = ['text', 'extra_text_1', 'extra_text_2', 'extra_text_3'];
    // 500 different-looking characters outside the basic plane, so nothing is compressed away.
    const text = (seed: number) =>
      Array.from({ length: 500 }, (_, i) =>
        String.fromCodePoint(0x20000 + ((i * 7919 + seed * 104_729) % 40_000)),
      ).join('');
    const values = Object.fromEntries(keys.map((k, i) => [k, text(i)]));
    const almost = { ...values, extra_text_3: `${text(3).slice(0, -2)}\u{20000}` };
    expect(Buffer.byteLength(text(0))).toBe(2000);
    const records = [
      record({ ...values, number: 1 }),
      record({ ...values, number: 2 }),
      record({ ...almost, number: 4 }),
    ];
    await putRecords(db, long, records);
    const d = definition(long, {
      dims: keys.map((k) => idOf(long, k)),
      measures: [idOf(long, 'number')],
    });
    const id = await startRollup(db, d);
    expect(await applyIds(db, id, long, ids(records))).toEqual({ applied: 3 });
    await expectHolds(db, id, long, d, records);
    expect((await rollupOf(db, id)).rowCount).toBe(2);
  });

  it('numbers are exact, and equal numbers of a different scale keep their own rows', async () => {
    const db = await tenantDb();
    const number = idOf(type, 'number');
    const records = ['0.1', '0.2', '12345678901234567890.05'].map((_, i) => record({ number: i }));
    await putRecords(db, type, records);
    const put = (r: TestRecord, value: string) =>
      inChange(db, (tx) => {
        const column = columnOf(type, 'number');
        return tx.query(
          column === null
            ? `update ${tableOf(type)} set version = version + 1,
                 data = jsonb_set(data, array[$3::text], to_jsonb($4::text::numeric))
                where tenant_id = $1::uuid and id = $2::uuid`
            : `update ${tableOf(type)} set version = version + 1, ${column} = $4::text::numeric
                where tenant_id = $1::uuid and id = $2::uuid and $3::text is not null`,
          [tx.tenantId, r.id, number, value],
        );
      });
    const [a, b, c] = records as [TestRecord, TestRecord, TestRecord];
    await put(a, '0.1');
    await put(b, '0.2');
    await put(c, '12345678901234567890.05');
    const sums = await startRollup(db, definition(type, { measures: [number] }));
    await applyIds(db, sums, type, ids(records));
    const [sum] = await db.read((tx) =>
      tx.query<{ s: string }>(
        `select v #>> array[$3::text, '', '0'] as s from tenant.totals_rollup_rows
          where tenant_id = $1::uuid and rollup_id = $2::uuid`,
        [tx.tenantId, sums, number],
      ),
    );
    expect(sum?.s).toBe('12345678901234567890.35');

    // `1` and `1.0` are equal as jsonb and have different keys (note of TS9BS01).
    await put(a, '1');
    await put(b, '1.0');
    const keyed = await startRollup(db, definition(type, { dims: [number] }));
    await applyIds(db, keyed, type, ids(records));
    expect(await faults(db, keyed)).toEqual(SOUND);
    await put(b, '1');
    await applyIds(db, keyed, type, ids(records));
    expect(await faults(db, keyed)).toEqual(SOUND);
    expect((await rollupOf(db, keyed)).rowCount).toBe(2);
  });

  it('a rollup the statistics do not know: only the members of the ids are read, not the whole rollup for each', async () => {
    const db = await tenantDb();
    const records = mixed(TOTALS_BATCH * 2);
    await putRecords(db, type, records);
    const id = await startRollup(db, def);
    const ids = records.slice(0, 200).map((r) => r.id);
    // All in one transaction: whenever the tables are analyzed, they do not know this rollup.
    const read = await underLock(db, id, async (tx, r) => {
      for (let i = 0; i < 2; i++) await buildBatch(tx, r, type);
      const fetched = async () => {
        const [row] = await tx.query<{ n: number; sort: string }>(
          `select (idx_tup_fetch + seq_tup_read)::int as n, current_setting('enable_sort') as sort
             from pg_stat_xact_user_tables
            where relid = 'tenant.totals_rollup_members'::regclass`,
        );
        return row ?? { n: Number.NaN, sort: 'none' };
      };
      const before = await fetched();
      expect(await applyRecords(tx, r, type, ids)).toEqual({ applied: 0 });
      const after = await fetched();
      expect(after.sort).toBe('on');
      return after.n - before.n;
    });
    expect(read).toBeGreaterThanOrEqual(ids.length);
    expect(read).toBeLessThanOrEqual(ids.length * 2);
    expect(await faults(db, id)).toEqual(SOUND);
  });

  it('is never compiled by the database, whatever its plan is thought to cost, and puts the setting back', async () => {
    const db = await tenantDb();
    const records = mixed(20);
    await putRecords(db, type, records);
    const id = await startRollup(db, def);
    const compiled: boolean[] = [];
    await underLock(db, id, async (tx, r) => {
      const watched = watchingJit(tx, compiled);
      await tx.query(`select set_config('jit', 'on', true)`);
      expect(await applyRecords(watched, r, type, ids(records))).toEqual({ applied: 20 });
      // What the watcher sees of a statement that may be compiled: it was not blind before.
      await watched.query('with x as materialized (select 1 as a) select a from x where a > 0');
    });
    expect(compiled).toEqual([false, true]);
  });

  it('build-stop: a build stopped after every batch, with records applied between, ends as an uninterrupted one', async () => {
    const db = await tenantDb();
    const records = mixed(TOTALS_BATCH * 2 + 300);
    await putRecords(db, type, records);
    const id = await startRollup(db, def);

    const built: unknown[] = [];
    const change = async (at: number, next: Partial<TestRecord>) => {
      records[at] = { ...(records[at] as TestRecord), version: 2, ...next };
      await putRecords(db, type, [records[at] as TestRecord]);
      return (records[at] as TestRecord).id;
    };
    for (let round = 0; ; round++) {
      // The batch is done and then lost: the change is rolled back, and nothing is left of it.
      const before = await trace(db, id);
      await expect(
        underLock(db, id, async (tx, r) => {
          await buildBatch(tx, r, type);
          throw new Error('stopped');
        }),
      ).rejects.toThrow('stopped');
      expect(await trace(db, id)).toEqual(before);

      const batch = await buildOnce(db, id, type);
      built.push(batch);
      if (batch.state !== 'building') break;
      expect(await faults(db, id)).toEqual(SOUND);
      // After the batch that found the last new record nothing changes any more.
      if (round > 2) continue;
      // Records before and after the position: changed, deleted and new ones.
      const touched = [
        await change(10 + round, { values: { number: 1000 + round } }),
        await change(TOTALS_BATCH * 2 + 100 + round, { values: { choice: 'done' } }),
        await change(20 + round, { deleted: true }),
        await change(TOTALS_BATCH * 2 + 200 + round, { deleted: true }),
      ];
      const added = record({ date: '2026-04-01', number: round });
      records.push(added);
      await putRecords(db, type, [added]);
      expect(await applyIds(db, id, type, [...touched, added.id])).toEqual(
        // The deleted record after the position was never a member.
        round < 2 ? { applied: 4 } : { applied: 5 },
      );
    }
    // The third batch has the 300 records left, less the two deleted before it and with the two
    // added; the fourth the record added after it.
    expect(built).toEqual([
      { built: TOTALS_BATCH, state: 'building' },
      { built: TOTALS_BATCH, state: 'building' },
      { built: 300, state: 'building' },
      { built: 1, state: 'building' },
      { built: 0, state: 'live' },
    ]);
    await expectHolds(db, id, type, def, records);

    // The same definition built in one go: the same rows.
    const stopped = await rowsOf(db, id);
    await inChange(db, (tx) => setRollupState(tx, [id], 'disabled', 'test'));
    const fresh = await startRollup(db, def);
    await buildAll(db, fresh, type);
    expect(await rowsOf(db, fresh)).toEqual(stopped);
    expect(await rollupOf(db, fresh)).toMatchObject({
      state: 'live',
      rowCount: stopped.length,
      memberCount: records.filter((r) => !r.deleted).length,
    });
  }, 60_000);

  it('other-tenant: two tenants with the same type, definition and record ids: work for one changes nothing of the other', async () => {
    const [one, two] = [await tenantDb(), await tenantDb()];
    const records = mixed(40);
    await putRecords(one, type, records);
    await putRecords(two, type, records);
    const mine = await startRollup(one, def);
    const theirs = await startRollup(two, def);
    await buildAll(two, theirs, type);
    const before = await trace(two, theirs);

    await applyIds(one, mine, type, ids(records).slice(0, 5));
    await buildAll(one, mine, type);
    await putRecords(one, type, [{ ...(records[0] as TestRecord), version: 2, deleted: true }]);
    await applyIds(one, mine, type, ids(records));

    // The other tenant's rollup in this tenant's change: not found, not written, not deleted.
    const foreign = await rollupOf(two, theirs);
    const gone = record({ number: 1 });
    await putRecords(one, type, [gone]);
    const attempts: ((tx: TenantWriteTx) => Promise<unknown>)[] = [
      (tx) => applyRecords(tx, foreign, type, [gone.id]),
      (tx) => buildBatch(tx, foreign, type),
      (tx) => setRollupState(tx, [theirs], 'disabled', 'test'),
      (tx) => markUnneeded(tx, [theirs], new Date()),
      (tx) => saveCheck(tx, theirs, { checkRow: null, checkAfter: newId() }),
    ];
    for (const attempt of attempts) {
      await expect(inChange(one, attempt)).rejects.toBeInstanceOf(TotalsBusy);
    }
    await expect(inChange(one, (tx) => purgeBatch(tx, theirs))).rejects.toThrow('not switched off');
    expect(await one.read((tx) => storedRollups(tx, { ids: [theirs] }))).toEqual([]);

    await inChange(one, (tx) => setRollupState(tx, [mine], 'disabled', 'test'));
    await underLock(one, mine, (tx) => purgeBatch(tx, mine));
    await startRollup(one, def);
    expect(await trace(two, theirs)).toEqual(before);
  });
});

describe('what a rollup may be made of', () => {
  it('apply-typed-table: columns and `extra` of rt_sample, money and its currency', async () => {
    const db = await tenantDb();
    const type = sampleType('table');
    const f = (key: string) => idOf(type, key);
    const records = [
      record({
        date_time: '2026-03-01T10:15:30.500Z',
        boolean: true,
        choice: 'todo',
        reference: REF,
        email: 'a@example.test',
        number: 5,
        money: eur(1050),
      }),
      record({
        date_time: '2026-03-01T10:59:59.999Z',
        boolean: true,
        choice: 'todo',
        reference: REF,
        email: 'a@example.test',
        money: usd(20),
      }),
      record({ date_time: '2026-03-01T11:00:00.000Z', boolean: false, number: -5 }),
      record({ number: 0, money: eur(0) }),
    ];
    await putRecords(db, type, records);
    // `choice` and `email` are in `extra`, the others in columns.
    const d = definition(type, {
      dateField: f('date_time'),
      grain: 'hour',
      dims: [f('boolean'), f('choice'), f('reference'), f('email')],
      measures: [f('number'), f('money')],
    });
    const id = await startRollup(db, d);
    await buildAll(db, id, type);
    await expectHolds(db, id, type, d, records);
    expect(await rowsOf(db, id)).toEqual([
      {
        bucket: '-infinity',
        keys: [null, null, null, null],
        n: 1,
        v: { [f('number')]: { '': [0, 1] }, [f('money')]: { EUR: [0, 1] } },
      },
      {
        bucket: '2026-03-01T10:00:00.000Z',
        keys: [true, 'todo', REF, 'a@example.test'],
        n: 2,
        v: { [f('number')]: { '': [5, 1] }, [f('money')]: { EUR: [1050, 1], USD: [20, 1] } },
      },
      {
        bucket: '2026-03-01T11:00:00.000Z',
        keys: [false, null, null, null],
        n: 1,
        v: { [f('number')]: { '': [-5, 1] } },
      },
    ]);
  });

  it.each(STORAGES)(
    'a system date-time by the hour in UTC, a system field as dimension, %s storage',
    async (storage) => {
      const db = await tenantDb();
      const type = sampleType(storage);
      const records = [
        record({ number: 1 }, { createdAt: '2026-03-29T00:30:00.000Z' }),
        record({ number: 2 }, { createdAt: '2026-03-29T01:30:00.000Z' }),
        record({ number: 4 }, { createdAt: '2026-03-29T01:59:59.999Z' }),
      ];
      await putRecords(db, type, records);
      const d = definition(type, {
        dateField: 'createdAt',
        grain: 'hour',
        dims: ['ownerId'],
        measures: [idOf(type, 'number')],
      });
      const id = await startRollup(db, d);
      // The session's time zone plays no part.
      await underLock(db, id, async (tx, r) => {
        await tx.query(`select set_config('timezone', 'Asia/Kolkata', true)`);
        await applyRecords(tx, r, type, ids(records));
      });
      await expectHolds(db, id, type, d, records);
      expect((await rollupOf(db, id)).rowCount).toBe(2);
    },
  );

  it('a definition the type does not allow, and more ids than one batch, are refused', async () => {
    const db = await tenantDb();
    const type = sampleType('json');
    const number = idOf(type, 'number');
    const id = await startRollup(db, definition(type, { measures: [number] }));
    const computed: RecordTypeDef = {
      ...type,
      fields: type.fields.map((f) => (f.id === number ? { ...f, computed: { formula: '1' } } : f)),
    };
    const refused = 'does not allow this definition';
    await expect(applyIds(db, id, computed, [newId()])).rejects.toThrow(refused);
    await expect(buildOnce(db, id, computed)).rejects.toThrow(refused);
    await expect(buildOnce(db, id, sampleType('table'))).rejects.toThrow(refused);
    expect(() => contributionSql(definition(type, { dims: [`x' or true --`] }), type)).toThrow(
      refused,
    );
    const many = Array.from({ length: TOTALS_BATCH + 1 }, () => newId());
    await expect(applyIds(db, id, type, many)).rejects.toThrow(RangeError);
    expect(await rollupOf(db, id)).toMatchObject({ state: 'building', backfillAfter: null });
  });

  it('bad-data: a value the database refuses ends the change, and only that rollup is set failed', async () => {
    // Only `data` of the shared record table can hold such a date; a date column refuses it.
    const db = await tenantDb('shared');
    const type = sampleType('json');
    const good = mixed(5);
    const bad = record({ date: 'soon', number: 3 });
    await putRecords(db, type, [...good, bad]);
    const byDate = await startRollup(db, byDay(type));
    const other = definition(type, { measures: [idOf(type, 'number')] });
    const plain = await startRollup(db, other);

    const failure = await buildOnce(db, byDate, type).catch((e: unknown) => e);
    expect(isDataError(failure)).toBe(true);
    expect(await applyIds(db, byDate, type, [bad.id]).catch(isDataError)).toBe(true);
    expect(await rowsOf(db, byDate)).toEqual([]);
    expect(await rollupOf(db, byDate)).toMatchObject({
      state: 'building',
      memberCount: 0,
      backfillAfter: null,
    });
    await inChange(db, (tx) => setRollupState(tx, [byDate], 'failed', 'data'));
    expect(await rollupOf(db, byDate)).toMatchObject({ state: 'failed', reason: 'data' });

    await buildAll(db, plain, type);
    await expectHolds(db, plain, type, other, [...good, bad]);

    for (const no of [new TotalsBusy(), new Error('x'), { code: '23505' }, { code: 22 }, null]) {
      expect(isDataError(no)).toBe(false);
    }
  });

  it('a stored row that would count below zero stops the change', async () => {
    const db = await tenantDb();
    const type = sampleType('json');
    const records = [record({ choice: 'todo' }), record({ choice: 'todo' })];
    await putRecords(db, type, records);
    const id = await startRollup(db, definition(type, { dims: [idOf(type, 'choice')] }));
    await applyIds(db, id, type, ids(records));
    const spoil = (sql: string) => inChange(db, (tx) => tx.query(sql, [tx.tenantId, id]));
    await putRecords(
      db,
      type,
      records.map((r) => ({ ...r, version: 2, deleted: true })),
    );
    for (const sql of [
      `update tenant.totals_rollup_rows set n = 1 where tenant_id = $1::uuid and rollup_id = $2::uuid`,
      `delete from tenant.totals_rollup_rows where tenant_id = $1::uuid and rollup_id = $2::uuid`,
    ]) {
      await spoil(sql);
      const before = await trace(db, id);
      await expect(applyIds(db, id, type, ids(records))).rejects.toThrow('never held');
      expect(await trace(db, id)).toEqual(before);
    }
  });
});

describe('the state of a rollup', () => {
  const type = sampleType('json');
  const def = byDay(type);
  const DATE = idOf(type, 'date');

  /** Many records with `text` different in each and `email` in `perKey` of them. */
  const many = (count: number, perKey: number) =>
    Array.from({ length: count }, (_, i) =>
      record({ text: `t${i}`, email: `e${Math.floor(i / perKey)}@example.test`, number: 1 }),
    );

  it('build-no-saving: from 10,000 members with more than one row per four, it is disabled', async () => {
    const db = await tenantDb();
    const records = many(TOTALS_SAVING_FROM, 4);
    await putRecords(db, type, records.slice(1));
    const by = (key: string) => definition(type, { dims: [idOf(type, key)] });
    const texts = await startRollup(db, by('text'));
    const mails = await startRollup(db, by('email'));

    // One member less than the limit: it stays, however little it saves.
    expect((await buildAll(db, texts, type)).at(-1)).toEqual({ built: 0, state: 'live' });
    await inChange(db, (tx) => setRollupState(tx, [texts], 'disabled', 'test'));
    await putRecords(db, type, records.slice(0, 1));

    const again = await startRollup(db, by('text'));
    expect((await buildAll(db, again, type)).at(-1)).toEqual({ built: 0, state: 'disabled' });
    expect(await rollupOf(db, again)).toMatchObject({
      state: 'disabled',
      reason: 'no_saving',
      rowCount: TOTALS_SAVING_FROM,
      memberCount: TOTALS_SAVING_FROM,
    });
    // Exactly one row per four members is enough.
    expect((await buildAll(db, mails, type)).at(-1)).toEqual({ built: 0, state: 'live' });
    expect(await rollupOf(db, mails)).toMatchObject({
      state: 'live',
      reason: null,
      rowCount: TOTALS_SAVING_FROM / 4,
    });
  }, 120_000);

  it('purge: in batches that may stop between two, the counts go with the data; an active rollup is refused', async () => {
    const db = await tenantDb();
    const count = TOTALS_PURGE_BATCH + 500;
    await putRecords(db, type, many(count, 1));
    const d = definition(type, { dims: [idOf(type, 'text')] });
    const id = await startRollup(db, d);
    const refused = 'not switched off';
    await expect(underLock(db, id, (tx) => purgeBatch(tx, id))).rejects.toThrow(refused);
    await buildAll(db, id, type);
    const live = await trace(db, id);
    await expect(underLock(db, id, (tx) => purgeBatch(tx, id))).rejects.toThrow(refused);
    await expect(inChange(db, (tx) => purgeBatch(tx, newId()))).rejects.toThrow(refused);
    expect(await trace(db, id)).toEqual(live);

    await inChange(db, (tx) => setRollupState(tx, [id], 'disabled', 'test'));
    expect(await underLock(db, id, (tx) => purgeBatch(tx, id))).toEqual({
      deleted: TOTALS_PURGE_BATCH * 2,
      more: true,
    });
    expect(await rollupOf(db, id)).toMatchObject({ rowCount: 500, memberCount: 500 });

    // While data is left the row stays, also when the definition is wanted again.
    const next = await startRollup(db, d);
    expect((await rollupOf(db, id)).state).toBe('disabled');
    await inChange(db, (tx) => setRollupState(tx, [next], 'failed', 'data'));

    expect(await underLock(db, id, (tx) => purgeBatch(tx, id))).toEqual({
      deleted: 1000,
      more: false,
    });
    expect(await rollupOf(db, id)).toMatchObject({ rowCount: 0, memberCount: 0 });
    expect(await underLock(db, next, (tx) => purgeBatch(tx, next))).toEqual({
      deleted: 0,
      more: false,
    });

    // Empty now: a new rollup of the definition replaces both, and leaves those of others alone.
    const other = await startRollup(db, definition(type, { dims: [idOf(type, 'email')] }));
    await inChange(db, (tx) => setRollupState(tx, [other], 'disabled', 'test'));
    const last = await startRollup(db, d);
    const left = await db.read((tx) => storedRollups(tx));
    expect(left.map((r) => r.id).sort()).toEqual([other, last].sort());
  }, 60_000);

  it('switched-off-while-built: between two batches: it stays disabled and gets no further data', async () => {
    const db = await tenantDb();
    const records = mixed(TOTALS_BATCH + 50);
    await putRecords(db, type, records);
    const id = await startRollup(db, def);
    await buildOnce(db, id, type);
    expect(await inChange(db, (tx) => switchOffRollupsOf(tx, type.id, [DATE]))).toBe(1);
    const before = await trace(db, id);
    await expect(buildOnce(db, id, type)).rejects.toBeInstanceOf(TotalsBusy);
    await expect(
      applyIds(db, id, type, [(records.at(-1) as TestRecord).id]),
    ).rejects.toBeInstanceOf(TotalsBusy);
    expect(await trace(db, id)).toEqual(before);
    expect(await rollupOf(db, id)).toMatchObject({ state: 'disabled', reason: 'config' });
  });

  it.each([
    ['before its records are applied', 1, /totals_rollup_rows/],
    ['before its counts are written', 1, /^update tenant\.totals_rollups set row_count/],
    ['before the finished one is set live', 2, /^update tenant\.totals_rollups set state/],
  ])('switched-off-while-built: during a batch, %s', async (_name, batch, at) => {
    const db = await tenantDb();
    await putRecords(db, type, mixed(30));
    const id = await startRollup(db, def);
    if (batch === 2) await buildOnce(db, id, type);
    const before = await rowsOf(db, id);
    let off = 0;
    await expect(
      underLock(db, id, (tx, r) => {
        const spied = hooked(tx, at, async () => {
          off = await inChange(db, (own) => switchOffRollupsOf(own, type.id, [DATE]));
        });
        return buildBatch(spied, r, type);
      }),
    ).rejects.toBeInstanceOf(TotalsBusy);
    expect(off).toBe(1);
    expect(await rowsOf(db, id)).toEqual(before);
    expect(await faults(db, id)).toEqual(SOUND);
    expect(await rollupOf(db, id)).toMatchObject({ state: 'disabled', reason: 'config' });
    await expect(buildOnce(db, id, type)).rejects.toBeInstanceOf(TotalsBusy);
  });

  it('switched-off-while-built: one that comes after the counts are written waits for the batch, then holds', async () => {
    const db = await tenantDb();
    const records = mixed(30);
    await putRecords(db, type, records);
    const id = await startRollup(db, def);
    let off: Promise<number> | undefined;
    const position = /^update tenant\.totals_rollups set backfill_after/;
    const batch = await underLock(db, id, (tx, r) => {
      const spied = hooked(tx, position, async () => {
        off = inChange(db, (own) => switchOffRollupsOf(own, type.id, [DATE]));
      });
      return buildBatch(spied, r, type);
    });
    expect(batch).toEqual({ built: 30, state: 'building' });
    expect(await off).toBe(1);
    await expect(buildOnce(db, id, type)).rejects.toBeInstanceOf(TotalsBusy);
    expect(await rollupOf(db, id)).toMatchObject({ state: 'disabled', reason: 'config' });
    await expectHolds(db, id, type, def, records);
  });

  it('switched-off-while-built: only a building rollup becomes live; disabled and failed are final', async () => {
    const db = await tenantDb();
    const dims = ['choice', 'boolean', 'email', 'phone'].map((k) => [idOf(type, k)]);
    const [building, live, disabled, failed] = (await Promise.all(
      dims.map((d) => startRollup(db, definition(type, { dims: d }))),
    )) as [string, string, string, string];
    const set = (...a: [string[], 'live' | 'disabled' | 'failed', string | null]) =>
      inChange(db, (tx) => setRollupState(tx, ...a));
    expect(await set([live], 'live', null)).toBe(1);
    expect(await set([disabled], 'disabled', 'config')).toBe(1);
    expect(await set([failed], 'failed', 'data')).toBe(1);
    const before = await Promise.all([live, disabled, failed].map((id) => trace(db, id)));

    for (const id of [live, disabled, failed]) {
      await expect(set([id], 'live', null)).rejects.toBeInstanceOf(TotalsBusy);
    }
    for (const id of [disabled, failed]) {
      await expect(set([id], 'disabled', 'staff')).rejects.toBeInstanceOf(TotalsBusy);
      await expect(set([id], 'failed', 'data')).rejects.toBeInstanceOf(TotalsBusy);
    }
    // Together with a building one: that one alone moves.
    expect(await set([building, live, disabled, failed], 'live', null)).toBe(1);
    expect(await set([], 'live', null)).toBe(0);
    expect((await rollupOf(db, building)).state).toBe('live');
    expect(await Promise.all([live, disabled, failed].map((id) => trace(db, id)))).toEqual(before);
  });

  it('a new rollup starts at the epoch and horizon of the change feed; an active equal one is kept', async () => {
    const db = await tenantDb();
    const [horizon] = await db.read((tx) =>
      tx.query<{ x: string }>(`select pg_snapshot_xmin(pg_current_snapshot())::text as x`),
    );
    const id = await startRollup(db, def);
    const r = await rollupOf(db, id);
    expect(r).toMatchObject({
      ...def,
      id,
      state: 'building',
      source: 'plan',
      reason: null,
      epoch: 1,
      rowCount: 0,
      memberCount: 0,
      syncedAt: null,
      backfillAfter: null,
      checkRow: null,
    });
    expect(r.cursorTxid).toBeGreaterThanOrEqual(BigInt(horizon?.x ?? 'none'));
    expect(r.createdAt).toBeInstanceOf(Date);
    const again = () => inChange(db, (tx) => insertRollup(tx, def, 'staff'));
    expect(await again()).toBeNull();
    await inChange(db, (tx) => setRollupState(tx, [id], 'live', null));
    expect(await again()).toBeNull();
    const select = (sel: Parameters<typeof storedRollups>[1]) =>
      db.read(async (tx) => (await storedRollups(tx, sel)).map((x) => x.id));
    expect(await select({ typeId: type.id, states: ['live'] })).toEqual([id]);
    expect(await select({ states: ['building'] })).toEqual([]);
    expect(await select({ typeId: newId() })).toEqual([]);
    expect(await select({ ids: [] })).toEqual([]);
  });

  it('the position of the comparison and the time without need are stored and read back', async () => {
    const db = await tenantDb();
    const id = await startRollup(db, def);
    const at = new Date('2026-12-01T02:03:04.567Z');
    const checkAfter = newId();
    const kh = 'ab'.repeat(32);
    await inChange(db, async (tx) => {
      await markUnneeded(tx, [id], at);
      await saveCheck(tx, id, { checkedAt: at, checkRow: { bucket: '-infinity', kh }, checkAfter });
    });
    expect(await rollupOf(db, id)).toMatchObject({
      unneededSince: at,
      checkedAt: at,
      checkRow: { bucket: '-infinity', kh },
      checkAfter,
    });
    // Without a time the last one stays.
    await inChange(db, async (tx) => {
      await markUnneeded(tx, [id], null);
      await markUnneeded(tx, [], at);
      await saveCheck(tx, id, { checkRow: null, checkAfter: null });
    });
    expect(await rollupOf(db, id)).toMatchObject({
      unneededSince: null,
      checkedAt: at,
      checkRow: null,
      checkAfter: null,
    });
  });

  it('the lock is one per tenant, and `try` does not wait for it', async () => {
    const [one, two] = [await tenantDb(), await tenantDb()];
    // The first write of a tenant adds its row to `hosting.tenants`; a second one beside it waits
    // for that. So the row is there before one change runs inside another.
    await inChange(one, async () => {});
    await inChange(one, async (tx) => {
      await lockTotals(tx);
      await lockTotals(tx, 'try');
      await expect(inChange(one, (own) => lockTotals(own, 'try'))).rejects.toBeInstanceOf(
        TotalsBusy,
      );
      await inChange(two, (own) => lockTotals(own, 'try'));
    });
    await inChange(one, (tx) => lockTotals(tx, 'try'));
  });
});
