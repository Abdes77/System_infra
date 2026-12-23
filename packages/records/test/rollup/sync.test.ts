// TS9BS04: stored totals follow the change log, a rollup that can no longer be trusted is replaced,
// and the daily comparison finds what is wrong and nothing else. On the real database and on both
// storage settings (`pnpm test:legacy` runs the legacy layout). `fresh` builds the definition anew
// from the records in a change that is rolled back: what the stored rows must be.
import { bumpFeedEpoch, commitChange, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { pollUntil } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import {
  ConflictError,
  createRecordStore,
  type FieldDef,
  fillNumbers,
  NotFoundError,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
  writeComputed,
} from '../../src/index.ts';
import { type PlannedRollup, TOTALS_BATCH } from '../../src/rollup/index.ts';
import { tableOf } from '../../src/store/get.ts';
import {
  buildBatch,
  checkMembers,
  checkRows,
  insertRollup,
  lockTotals,
  type Pass,
  type PassPosition,
  purgeBatch,
  type RebuildReason,
  readPass,
  rebuildReasonOf,
  rebuildRollups,
  type StoredRollup,
  setRollupState,
  storedRollups,
  syncBatch,
  syncNeeded,
} from '../../src/store/rollup/index.ts';
import { systemPolicy } from '../../src/system.ts';
import { drainRules, ruleSchema, typeIn } from '../links/delete-rules-fixture.ts';
import {
  ACTOR,
  buildAll,
  buildOnce,
  byId,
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
  type TotalsRow,
  testTenants,
  trace,
  underLock,
  watchingJit,
} from './support.ts';

const tenantDb = testTenants();
const eur = (amount: number) => ({ amount, currency: 'EUR' });
const usd = (amount: number) => ({ amount, currency: 'USD' });
const CHOICES = ['todo', 'doing', 'done'];

/** By day and choice, a number and an amount. */
const byDay = (type: RecordTypeDef): PlannedRollup =>
  definition(type, {
    dateField: idOf(type, 'date'),
    grain: 'day',
    dims: [idOf(type, 'choice')],
    measures: [idOf(type, 'number'), idOf(type, 'money')],
  });

const valuesAt = (i: number): Record<string, unknown> => ({
  ...(i % 7 === 0 ? {} : { date: `2026-03-0${(i % 4) + 1}` }),
  ...(i % 5 === 0 ? {} : { choice: CHOICES[i % 3] }),
  ...(i % 11 === 0 ? {} : { number: i - 20 }),
  ...(i % 3 === 0 ? {} : { money: i % 5 < 3 ? eur(i * 10) : usd(i) }),
});
const mixed = (count: number): TestRecord[] =>
  Array.from({ length: count }, (_, i) => record(valuesAt(i)));

const storeOf = (db: TenantDb, schema: SchemaView): RecordStore =>
  createRecordStore({ db, schema, policy: systemPolicy(), actor: ACTOR });

const passOf = (db: TenantDb): Promise<Pass> => db.read((tx) => readPass(tx));

/** One whole pass over a rollup, a change per batch, as the upkeep job does; what was applied. */
async function runPass(db: TenantDb, id: string, type: RecordTypeDef): Promise<number> {
  const pass = await passOf(db);
  let applied = 0;
  let after: PassPosition | null = null;
  do {
    const from: PassPosition | null = after;
    const batch = await underLock(db, id, (tx, r) => syncBatch(tx, r, type, pass, from));
    applied += batch.applied;
    after = batch.next;
  } while (after !== null);
  return applied;
}

/** The rows a build of the rollup's definition from the present records gives. */
async function fresh(db: TenantDb, id: string, type: RecordTypeDef): Promise<TotalsRow[]> {
  const undo = new Error('rolled back');
  let rows: TotalsRow[] | undefined;
  await underLock(db, id, async (tx, r) => {
    await setRollupState(tx, [id], 'disabled', 'test');
    const anew = await insertRollup(tx, r, 'plan');
    const [building] = await storedRollups(tx, { ids: [anew ?? 'none'] });
    while ((await buildBatch(tx, building as StoredRollup, type)).state === 'building');
    rows = await rowsOf({ tenantId: tx.tenantId, read: (fn) => fn(tx) } as TenantDb, anew ?? '');
    throw undo;
  }).catch((error: unknown) => {
    if (error !== undo) throw error;
  });
  if (!rows) throw new Error('nothing was built');
  return rows;
}

/** The stored rows are those of a fresh build, and agree with their members. */
async function expectFresh(db: TenantDb, id: string, type: RecordTypeDef): Promise<TotalsRow[]> {
  const rows = await rowsOf(db, id);
  expect(rows).toEqual(await fresh(db, id, type));
  expect(await faults(db, id)).toEqual(SOUND);
  return rows;
}

/** Every slice of the comparison of the stored rows from the start: whether each was right. */
async function rowSlices(
  db: TenantDb,
  id: string,
  limits?: { keys: number; members: number },
): Promise<boolean[]> {
  const out: boolean[] = [];
  let checkRow: StoredRollup['checkRow'] = null;
  do {
    const at: StoredRollup['checkRow'] = checkRow;
    const r = await db.read(async (tx) => {
      const [rollup] = await storedRollups(tx, { ids: [id] });
      return checkRows(tx, { ...(rollup as StoredRollup), checkRow: at }, limits);
    });
    out.push(r.ok);
    checkRow = r.next;
    if (out.length > 2000) throw new Error('the comparison does not end');
  } while (checkRow !== null);
  return out;
}

/** Every slice of the comparison of the members from the start. */
async function memberSlices(
  db: TenantDb,
  id: string,
  type: RecordTypeDef,
  limit?: number,
): Promise<boolean[]> {
  const out: boolean[] = [];
  let checkAfter: string | null = null;
  do {
    const at: string | null = checkAfter;
    const r = await db.read(async (tx) => {
      const [rollup] = await storedRollups(tx, { ids: [id] });
      return checkMembers(tx, { ...(rollup as StoredRollup), checkAfter: at }, type, limit);
    });
    out.push(r.ok);
    checkAfter = r.next;
    if (out.length > 2000) throw new Error('the comparison does not end');
  } while (checkAfter !== null);
  return out;
}

/** One change-log row per id, all in one transaction, as a bulk write leaves them. */
const announce = (db: TenantDb, type: RecordTypeDef, ids: readonly string[]) =>
  commitChange(db, {
    actor: ACTOR,
    action: 'test.rollup',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const [row] = await tx.query<{ x: string }>('select pg_current_xact_id()::text as x');
      return BigInt(row?.x ?? 'none');
    },
    audit: () => ({}),
    events: () =>
      ids.map((id) => ({
        topic: 'record.updated',
        payload: { typeId: type.id, id, version: 2 },
      })),
  });

const spoil = (db: TenantDb, id: string, sql: string, params: unknown[] = []) =>
  inChange(db, (tx) => tx.query(sql, [tx.tenantId, id, ...params]));
const MINE = 'tenant_id = $1::uuid and rollup_id = $2::uuid';

/** A built rollup over `records`. */
async function built(
  db: TenantDb,
  type: RecordTypeDef,
  def: PlannedRollup,
  records: readonly TestRecord[],
): Promise<string> {
  await putRecords(db, type, records);
  const id = await startRollup(db, def);
  await buildAll(db, id, type);
  expect((await rollupOf(db, id)).state).toBe('live');
  return id;
}

/** Numbers that look random and are the same in every run. */
function dice(seed: number): (below: number) => number {
  let x = seed;
  return (below) => {
    x = (Math.imul(x, 1_103_515_245) + 12_345) >>> 0;
    return (x >>> 8) % below;
  };
}

describe.each(STORAGES)('stored totals follow the change log, %s storage', (storage) => {
  const type = sampleType(storage);
  const def = byDay(type);

  it('sync-writers: check-row: check-member: writers create, update and delete while the rollup is built, kept and compared in any order: no comparison reports it, and the end equals a fresh build', async () => {
    const db = await tenantDb();
    const records = mixed(TOTALS_BATCH * 2 + 200);
    await putRecords(db, type, records);
    const id = await startRollup(db, def);
    const store = storeOf(db, { types: [type] });

    const writes = { created: 0, updated: 0, deleted: 0, lost: 0 };
    const writer = async (n: number) => {
      const roll = dice(n + 1);
      const own: string[] = [];
      for (let i = 0; i < 40; i++) {
        const values = byId(type, valuesAt(roll(500)));
        // Now and then a record two writers want: one of them may lose.
        const target = roll(3) === 0 ? records[roll(5) * 500]?.id : own[roll(own.length || 1)];
        const what = roll(4);
        const row = what === 0 || !target ? null : await store.get(type.id, target);
        try {
          if (!row) {
            own.push((await store.create(type.id, { values })).id);
            writes.created++;
          } else if (what === 1) {
            await store.remove(type.id, row.id, { expectedVersion: row.version });
            writes.deleted++;
          } else {
            await store.update(type.id, row.id, { expectedVersion: row.version, values });
            writes.updated++;
          }
        } catch (error) {
          if (!(error instanceof ConflictError || error instanceof NotFoundError)) {
            throw error;
          }
          writes.lost++;
        }
      }
    };
    let writing = true;
    const writers = Promise.all([0, 1, 2, 3].map(writer)).finally(() => {
      writing = false;
    });
    // Awaited below; a writer that fails while a comparison runs is reported there.
    writers.catch(() => {});

    const roll = dice(99);
    const done = { passes: 0, batches: 0, comparisons: 0 };
    while (writing || done.comparisons < 3) {
      const { state } = await rollupOf(db, id);
      if (state === 'building' && roll(2) === 0) {
        await buildOnce(db, id, type);
        done.batches++;
      } else if (roll(2) === 0) {
        await runPass(db, id, type);
        done.passes++;
      } else {
        expect(await rowSlices(db, id, { keys: 3, members: 200 })).not.toContain(false);
        if (state === 'live') {
          expect(await memberSlices(db, id, type, 500)).not.toContain(false);
          done.comparisons++;
        }
      }
    }
    await writers;
    expect(Math.min(writes.created, writes.updated, writes.deleted)).toBeGreaterThan(0);
    expect(Math.min(done.passes, done.batches)).toBeGreaterThan(0);
    await runPass(db, id, type);
    expect((await rollupOf(db, id)).state).toBe('live');
    await expectFresh(db, id, type);
    expect(await rowSlices(db, id)).toEqual([true]);
    expect(await memberSlices(db, id, type)).not.toContain(false);
  }, 120_000);

  it('sync-above-horizon: a change that commits while an older transaction is open is in after the pass, the older one after the next', async () => {
    const db = await tenantDb();
    const [a, b] = [
      record({ date: '2026-03-01', choice: 'todo', number: 1 }),
      record({ date: '2026-03-01', choice: 'todo', number: 10 }),
    ];
    const id = await built(db, type, def, [a, b]);
    const store = storeOf(db, { types: [type] });

    // A delete as the store makes it, held open after its first write.
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let held: Promise<unknown> = Promise.resolve();
    const txid = await new Promise<bigint>((started, failed) => {
      held = commitChange(db, {
        actor: ACTOR,
        action: 'test.rollup',
        object: { kind: 'record', id: a.id },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          const [row] = await tx.query<{ x: string }>(
            `update ${tableOf(type)} set version = 2, deleted_at = now()
              where tenant_id = $1::uuid and id = $2::uuid
              returning pg_current_xact_id()::text as x`,
            [tx.tenantId, a.id],
          );
          started(BigInt(row?.x ?? 'none'));
          await gate;
        },
        audit: () => ({}),
        events: () => [
          { topic: 'record.deleted', payload: { typeId: type.id, id: a.id, version: 2 } },
        ],
      });
      held.catch(failed);
    });
    try {
      await store.update(type.id, b.id, {
        expectedVersion: 1,
        values: byId(type, { number: 100 }),
      });
      const committed = (await passOf(db)).at;
      expect(await runPass(db, id, type)).toBe(1);
      const b2 = { ...b, values: { ...b.values, number: 100 } };
      expect(await rowsOf(db, id)).toEqual(expectedRows(type, def, [a, b2]));
      const r = await rollupOf(db, id);
      expect(r.syncedAt?.getTime()).toBeGreaterThanOrEqual(committed.getTime());
      // The older transaction is not claimed: the next pass starts at or below its number.
      expect(r.cursorTxid).toBeLessThanOrEqual(txid);
      expect(await db.read((tx) => syncNeeded(tx, r))).toBe(true);
      // Its change is not seen yet, so the comparison finds nothing wrong either.
      expect(await memberSlices(db, id, type)).toEqual([true]);

      release();
      await held;
      expect(await memberSlices(db, id, type)).toEqual([true]);
      expect(await runPass(db, id, type)).toBe(1);
      expect(await rowsOf(db, id)).toEqual(expectedRows(type, def, [b2]));
    } finally {
      release();
      await held;
    }
    expect(await faults(db, id)).toEqual(SOUND);
  }, 30_000);

  it('sync-every-write: create, update, remove, an import, the delete rules `clear` and `cascade` and `fillNumbers` reach the rollup', async () => {
    const db = await tenantDb();
    const rules = ruleSchema();
    const from = typeIn(rules, storage);
    const target = typeIn(rules, 'json');
    const f = (key: string) => idOf(from, key);
    const d = definition(from, {
      dims: [f('reference'), f('text')],
      measures: [f('number'), f('money')],
    });
    const id = await built(db, from, d, []);
    const store = storeOf(db, rules);
    /** One pass applies exactly `count` records, and changes the rows. */
    const reaches = async (what: string, count: number) => {
      const before = await rowsOf(db, id);
      expect(await runPass(db, id, from), what).toBe(count);
      expect(await expectFresh(db, id, from), what).not.toEqual(before);
    };

    const pointed = await store.create(target.id, { values: byId(target, { number: 1 }) });
    const owner = await store.create(target.id, { values: byId(target, { number: 2 }) });
    // When the rollup's type is the target type itself, those two count too.
    const both = storage === 'json' ? 2 : 0;
    const a = await store.create(from.id, {
      values: byId(from, { number: 5, money: eur(50), reference: pointed.id }),
    });
    const b = await store.create(from.id, {
      values: byId(from, { number: 7, money: usd(70), reference: pointed.id, owner: owner.id }),
    });
    await reaches('create', 2 + both);

    await store.update(from.id, a.id, {
      expectedVersion: 1,
      values: byId(from, { number: 6, money: usd(5) }),
    });
    await reaches('update', 1);

    const c = await store.create(from.id, { values: byId(from, { number: 1000 }) });
    await reaches('create', 1);
    await store.remove(from.id, c.id, { expectedVersion: 1 });
    await reaches('remove', 1);

    // As `writeRow` of the import writes its rows: a create with the row's id and an update, each
    // with a command id; the same row again writes nothing.
    const row = { id: newId(), commandId: newId(), values: byId(from, { number: 11 }) };
    await store.create(from.id, row);
    await store.update(from.id, a.id, {
      expectedVersion: 2,
      values: byId(from, { number: 12 }),
      commandId: newId(),
    });
    await reaches('import', 2);
    await store.create(from.id, row);
    expect(await runPass(db, id, from)).toBe(0);

    // `reference` is emptied in both records.
    await store.remove(target.id, pointed.id, { expectedVersion: 1 });
    const cleared = await drainRules(db, rules, { typeId: target.id, id: pointed.id });
    expect(cleared.topics).toEqual(['record.updated', 'record.updated']);
    await reaches('clear', 2 + both / 2);

    // `b` is deleted with its owner.
    await store.remove(target.id, owner.id, { expectedVersion: 1 });
    expect((await drainRules(db, rules, { typeId: target.id, id: owner.id })).deleted).toEqual([
      b.id,
    ]);
    await reaches('cascade', 1 + both / 2);

    const numbered: SchemaView = {
      types: rules.types.map((t) => ({
        ...t,
        fields: t.fields.map((x) => (x.id === f('text') ? { ...x, autoNumber: {} } : x)),
      })),
    };
    expect(
      await fillNumbers({ db, schema: numbered }, { fieldId: f('text'), limit: 200 }),
    ).toMatchObject({ handled: 2 });
    await reaches('fillNumbers', 2);
  }, 60_000);

  it('sync-every-write: `writeComputed` changes a record and leaves no change-log row, which is why computed fields are refused', async () => {
    const db = await tenantDb();
    const a = record({ number: 5, choice: 'todo' });
    await putRecords(db, type, [a]);
    const number = idOf(type, 'number');
    const computed: RecordTypeDef = {
      ...type,
      fields: type.fields.map((x) => (x.id === number ? { ...x, computed: { formula: '1' } } : x)),
    };
    const logged = () =>
      db.read(async (tx) => {
        const [r] = await tx.query<{ n: number }>(
          `select count(*)::int as n from tenant.change_log
            where tenant_id = $1::uuid and type_id = $2::uuid`,
          [tx.tenantId, type.id],
        );
        return r?.n;
      });
    const before = await logged();
    const changed = await inChange(db, (tx) =>
      writeComputed(tx, computed, [{ id: a.id, values: { [number]: 6 } }]),
    );
    expect(changed).toEqual([a.id]);
    expect(await logged()).toBe(before);
  });

  it('check-row: a changed amount, count or currency, a lost row and a row nobody counts are each found', async () => {
    const db = await tenantDb();
    const records = mixed(80);
    const id = await built(db, type, def, records);
    const [number, money] = [idOf(type, 'number'), idOf(type, 'money')];
    expect(await rowSlices(db, id)).toEqual([true]);
    const good = await rowsOf(db, id);

    // One stored row: a day, `done`, with both currencies.
    const one = `${MINE} and bucket = '2026-03-03T00:00:00Z' and k1 = '"done"'`;
    const set = (v: string) => `update tenant.totals_rollup_rows set v = ${v} where ${one}`;
    const faultsOf: [string, string][] = [
      ['a count', `update tenant.totals_rollup_rows set n = n + 1 where ${one}`],
      ['a count of 0 or less', `update tenant.totals_rollup_rows set n = -1000000 where ${one}`],
      ['a sum of a number', set(`jsonb_set(v, '{${number},"",0}', '1')`)],
      ['a count of values', set(`jsonb_set(v, '{${number},"",1}', '1')`)],
      ['a sum of a currency', set(`jsonb_set(v, '{${money},USD,0}', '1')`)],
      ['a currency missing', set(`v #- '{${money},USD}'`)],
      ['a currency too many', set(`jsonb_set(v, '{${money},CHF}', '[0, 0]')`)],
      ['a field missing', set(`v - '${money}'`)],
      ['a field too many', set(`v || '{"x": {"": [1, 1]}}'`)],
      ['a row missing', `delete from tenant.totals_rollup_rows where ${one}`],
      [
        'the first row missing',
        `delete from tenant.totals_rollup_rows where ${MINE} and (bucket, kh) =
           (select bucket, kh from tenant.totals_rollup_rows where ${MINE} order by 1, 2 limit 1)`,
      ],
      [
        'the last row missing',
        `delete from tenant.totals_rollup_rows where ${MINE} and (bucket, kh) =
           (select bucket, kh from tenant.totals_rollup_rows where ${MINE}
             order by 1 desc, 2 desc limit 1)`,
      ],
      ['every row missing', `delete from tenant.totals_rollup_rows where ${MINE}`],
      [
        'a row too many',
        `insert into tenant.totals_rollup_rows (tenant_id, rollup_id, bucket, k1, n)
         values ($1::uuid, $2::uuid, '2026-03-03T00:00:00Z', '"none"', 1)`,
      ],
      ['every member missing', `delete from tenant.totals_rollup_members where ${MINE}`],
    ];
    const undo = new Error('rolled back');
    for (const [name, sql] of faultsOf) {
      const slices: Record<string, boolean[]> = {};
      await underLock(db, id, async (tx) => {
        await tx.query(sql, [tx.tenantId, id]);
        const own = { tenantId: tx.tenantId, read: (fn) => fn(tx) } as TenantDb;
        slices.whole = await rowSlices(own, id);
        slices.small = await rowSlices(own, id, { keys: 2, members: 1000 });
        throw undo;
      }).catch((error: unknown) => {
        if (error !== undo) throw error;
      });
      expect(slices.whole, name).toEqual([false]);
      expect(slices.small, name).toContain(false);
    }
    expect(await rowsOf(db, id)).toEqual(good);
    expect(await rowSlices(db, id)).toEqual([true]);

    // One switched off is being deleted: nothing of it is compared.
    await inChange(db, (tx) => setRollupState(tx, [id], 'disabled', 'test'));
    await spoil(db, id, `delete from tenant.totals_rollup_rows where ${MINE}`);
    expect(await rowSlices(db, id)).toEqual([true]);
    expect(await memberSlices(db, id, type)).toEqual([true]);
  });

  it('check-row: check-member: neither comparison is ever compiled by the database', async () => {
    const db = await tenantDb();
    const id = await built(db, type, def, mixed(20));
    for (const check of [checkRows, checkMembers]) {
      const compiled: boolean[] = [];
      await underLock(db, id, async (tx, r) => {
        await tx.query(`select set_config('jit', 'on', true)`);
        const watched = watchingJit(tx, compiled);
        expect(
          check === checkRows ? await checkRows(watched, r) : await checkMembers(watched, r, type),
        ).toEqual({ ok: true, next: null });
      });
      expect(compiled, check.name).toEqual([false]);
    }
  });

  it('check-member: a changed, a missing and a surplus member are each found, one that upkeep will repair is not', async () => {
    const db = await tenantDb();
    const records = mixed(40);
    const id = await built(db, type, def, records);
    const victim = records[17] as TestRecord;
    const number = idOf(type, 'number');
    expect(await memberSlices(db, id, type)).toEqual([true]);

    const one = `${MINE} and record_id = $3::uuid`;
    const undo = new Error('rolled back');
    const during = async (sql: string, params: unknown[]) => {
      let slices: boolean[] = [];
      await underLock(db, id, async (tx) => {
        await tx.query(sql, [tx.tenantId, id, ...params]);
        const own = { tenantId: tx.tenantId, read: (fn) => fn(tx) } as TenantDb;
        slices = await memberSlices(own, id, type);
        throw undo;
      }).catch((error: unknown) => {
        if (error !== undo) throw error;
      });
      return slices;
    };
    const member = (set: string) => `update tenant.totals_rollup_members set ${set} where ${one}`;
    const faultsOf: [string, string][] = [
      ['a sum', member(`v = jsonb_set(v, '{${number},"",0}', '999')`)],
      ['no values', member(`v = '{}'`)],
      ['a key', member(`k1 = '"none"'`)],
      ['a bucket', member(`bucket = '2020-01-01T00:00:00Z'`)],
      ['a version', member('version = version + 1')],
      ['missing', `delete from tenant.totals_rollup_members where ${one}`],
      [
        'of no record',
        `insert into tenant.totals_rollup_members (tenant_id, rollup_id, record_id, version, bucket)
         values ($1::uuid, $2::uuid, $3::uuid, 1, '-infinity')`,
      ],
    ];
    for (const [name, sql] of faultsOf) {
      const recordId = name === 'of no record' ? newId() : victim.id;
      expect(await during(sql, [recordId]), name).toEqual([false]);
    }

    // The same difference with a change-log row that upkeep has not read yet: left out.
    await putRecords(db, type, [{ ...victim, version: 2, values: { number: 999 } }]);
    expect(await memberSlices(db, id, type)).toEqual([false]);
    await announce(db, type, [victim.id]);
    expect(await memberSlices(db, id, type)).toEqual([true]);
    expect(await runPass(db, id, type)).toBe(1);
    expect(await memberSlices(db, id, type)).toEqual([true]);
    expect(await rowSlices(db, id)).toEqual([true]);
  });

  it('check-slices: with small limits the comparison of many keys and of one key ends after several slices and finds what is wrong in the last one', async () => {
    const db = await tenantDb();
    const records = mixed(120);
    const many = await built(db, type, def, records);
    const single = await built(
      db,
      type,
      definition(type, { measures: [idOf(type, 'number')] }),
      [],
    );
    await runPass(db, single, type);
    expect(await rowsOf(db, many)).toHaveLength(20);

    // By keys, and by members: 120 members in 20 rows, at most 20 members or one row a slice.
    const byKeys = { keys: 3, members: 1000 };
    const byMembers = { keys: 500, members: 20 };
    const right = (n: number) => Array.from({ length: n }, () => true);
    expect(await rowSlices(db, many, byKeys)).toEqual(right(7));
    const slices = await rowSlices(db, many, byMembers);
    expect(slices.length).toBeGreaterThan(5);
    expect(slices).toEqual(right(slices.length));
    expect(await rowSlices(db, many, { keys: 500, members: 1 })).toEqual(right(20));
    expect((await rollupOf(db, single)).rowCount).toBe(1);
    expect(await rowSlices(db, single, { keys: 1, members: 1 })).toEqual([true]);
    for (const id of [many, single]) {
      // 120 records, 50 a slice; exactly 60 a slice ends without an empty slice.
      expect(await memberSlices(db, id, type, 50)).toEqual(right(3));
      expect(await memberSlices(db, id, type, 60)).toEqual(right(2));

      const last = (table: string, order: string) =>
        `(select ${order} from ${table} where ${MINE} order by (${order}) desc limit 1)`;
      const members = 'tenant.totals_rollup_members';
      await spoil(
        db,
        id,
        `update ${members} set version = 9 where ${MINE}
            and record_id = ${last(members, 'record_id')}`,
      );
      expect(await memberSlices(db, id, type, 50)).toEqual([true, true, false]);
      await spoil(
        db,
        id,
        `update tenant.totals_rollup_rows set n = n + 1 where ${MINE} and (bucket, kh) in
           (select bucket, kh from tenant.totals_rollup_rows where ${MINE}
             order by bucket desc, kh desc limit 1)`,
      );
    }
    expect(await rowSlices(db, many, byKeys)).toEqual([...right(6), false]);
    expect((await rowSlices(db, many, byMembers)).indexOf(false)).toBe(slices.length - 1);
    expect(await rowSlices(db, single, { keys: 1, members: 1 })).toEqual([false]);
  });
});

describe('a pass', () => {
  const type = sampleType('json');
  const def = byDay(type);

  it('sync-idle: nothing pending and synced a minute ago: no write; after ten minutes, or with a change, one', async () => {
    const db = await tenantDb();
    const records = mixed(10);
    const id = await built(db, type, def, records);
    const needed = async () => {
      const r = await rollupOf(db, id);
      return db.read((tx) => syncNeeded(tx, r));
    };
    // The step of the upkeep: a change only when one is needed.
    const step = async () => ((await needed()) ? runPass(db, id, type) : null);
    const synced = (ago: string) =>
      inChange(db, (tx) =>
        tx.query(
          `update tenant.totals_rollups set synced_at = clock_timestamp() - $3::interval
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, id, ago],
        ),
      );
    expect((await rollupOf(db, id)).syncedAt).toBeNull();
    expect(await step()).toBe(0);
    await synced('1 minute');
    const before = await trace(db, id);
    expect(await step()).toBeNull();
    // A change of another type, and one of another tenant, are none of this rollup's.
    const other = sampleType('table');
    await storeOf(db, { types: [other] }).create(other.id, { values: {} });
    await storeOf(await tenantDb(), { types: [type] }).create(type.id, { values: {} });
    expect(await step()).toBeNull();
    expect(await trace(db, id)).toEqual(before);

    await synced('11 minutes');
    const old = (await rollupOf(db, id)).syncedAt as Date;
    expect(await step()).toBe(0);
    expect((await rollupOf(db, id)).syncedAt?.getTime()).toBeGreaterThan(old.getTime());

    const added = await storeOf(db, { types: [type] }).create(type.id, { values: {} });
    expect(added.version).toBe(1);
    expect(await needed()).toBe(true);
    expect(await step()).toBe(1);
  });

  it('more changes than one batch holds: the cursor and the time are claimed only as far as they are true, and never go back', async () => {
    const db = await tenantDb();
    const records = mixed(TOTALS_BATCH + 200);
    const id = await built(db, type, def, records);
    await runPass(db, id, type);
    const before = await rollupOf(db, id);
    const next = records.map((r, i) => ({ ...r, version: 2, values: valuesAt(i + 1) }));
    await putRecords(db, type, next);
    // Two bulk writes: the first ends within the first batch, the second runs over its end.
    const ids = next.map((r) => r.id);
    const first = await announce(db, type, ids.slice(0, 700));
    const second = await announce(db, type, [...ids.slice(600), ...ids.slice(0, 5)]);
    // The horizon may be held back by other test files of this database.
    const pass = await pollUntil(async () => {
      const p = await passOf(db);
      return p.horizon > second ? p : null;
    });
    const batch = (p: Pass, after: PassPosition | null) =>
      underLock(db, id, (tx, r) => syncBatch(tx, r, type, p, after));

    const one = await batch(pass, null);
    expect(one).toMatchObject({ applied: 900, next: { txid: second } });
    expect(second).toBeGreaterThan(first);
    expect(await rollupOf(db, id)).toMatchObject({
      cursorTxid: second,
      syncedAt: before.syncedAt,
    });

    // Another run finishes a later pass in between; then the first one goes on.
    const later = await passOf(db);
    let after: PassPosition | null = null;
    do after = (await batch(later, after)).next;
    while (after !== null);
    const done = { cursorTxid: later.horizon, syncedAt: later.at };
    expect(await rollupOf(db, id)).toMatchObject(done);
    expect(await batch(pass, one.next)).toEqual({ applied: 0, next: null });
    expect(await rollupOf(db, id)).toMatchObject(done);
    expect(await rowsOf(db, id)).toEqual(expectedRows(type, def, next));

    // While an older transaction runs, a batch claims no more than the horizon of its pass.
    const held: Pass = { ...(await passOf(db)), horizon: done.cursorTxid + 1n };
    await announce(db, type, ids.slice(0, TOTALS_BATCH + 1));
    const above = await batch(held, null);
    expect(above.next?.txid).toBeGreaterThanOrEqual(held.horizon);
    expect(await rollupOf(db, id)).toMatchObject({
      cursorTxid: held.horizon,
      syncedAt: done.syncedAt,
    });
  }, 60_000);

  it('a rollup that is switched off, or of another epoch than the pass, is left as it is', async () => {
    const db = await tenantDb();
    const id = await built(db, type, def, mixed(5));
    await storeOf(db, { types: [type] }).create(type.id, { values: {} });
    const pass = await passOf(db);
    const nothing = { applied: 0, next: null };
    const before = await trace(db, id);
    const batch = (p: Pass) => underLock(db, id, (tx, r) => syncBatch(tx, r, type, p, null));
    expect(await batch({ ...pass, epoch: 2 })).toEqual(nothing);
    expect(await trace(db, id)).toEqual(before);
    for (const state of ['disabled', 'failed'] as const) {
      const off = await built(
        db,
        type,
        definition(type, { dims: [idOf(type, state === 'failed' ? 'email' : 'phone')] }),
        [],
      );
      await inChange(db, (tx) => setRollupState(tx, [off], state, 'test'));
      await storeOf(db, { types: [type] }).create(type.id, { values: {} });
      const was = await trace(db, off);
      expect(await underLock(db, off, (tx, r) => syncBatch(tx, r, type, pass, null))).toEqual(
        nothing,
      );
      expect(await trace(db, off)).toEqual(was);
    }
    expect(await batch(pass)).toMatchObject({ applied: 3 });
  });
});

describe('the rebuild', () => {
  const type = sampleType('json');
  const def = byDay(type);
  const schema: SchemaView = { types: [type] };

  const rebuild = (
    db: TenantDb,
    ids: readonly string[],
    reason: RebuildReason,
    s?: SchemaView,
  ): Promise<{ disabled: number; inserted: number }> =>
    inChange(db, async (tx) => {
      await lockTotals(tx);
      return rebuildRollups(tx, ids, reason, s);
    });

  const reasonOf = async (db: TenantDb, id: string, t: RecordTypeDef | undefined = type) =>
    rebuildReasonOf(await rollupOf(db, id), t, await passOf(db));

  /**
   * The rollup `id` is replaced for `reason`: the old one is switched off, purged, and gone when
   * the definition is stored again; the new one, returned, has another id and is built.
   */
  async function replaced(
    db: TenantDb,
    id: string,
    reason: RebuildReason,
    t: RecordTypeDef = type,
  ): Promise<StoredRollup> {
    const old = await rollupOf(db, id);
    const pass = await passOf(db);
    expect(await rebuild(db, [id], reason, { types: [t] })).toEqual({ disabled: 1, inserted: 1 });
    expect(await rollupOf(db, id)).toMatchObject({ state: 'disabled', reason });
    const all = await db.read((tx) => storedRollups(tx, { states: ['building', 'live'] }));
    expect(all).toHaveLength(1);
    const anew = all[0] as StoredRollup;
    expect(anew.id).not.toBe(id);
    const { typeId, dateField, grain, dims, measures, source } = old;
    expect(anew).toMatchObject({ typeId, dateField, grain, dims, measures, source });
    expect(anew).toMatchObject({ state: 'building', epoch: pass.epoch, memberCount: 0 });
    expect(anew.cursorTxid).toBeGreaterThanOrEqual(pass.horizon);
    expect(await reasonOf(db, anew.id, t)).toBeNull();

    while ((await underLock(db, id, (tx) => purgeBatch(tx, id))).more);
    expect(await rowsOf(db, id)).toEqual([]);
    expect(await rollupOf(db, id)).toMatchObject({ rowCount: 0, memberCount: 0 });
    await buildAll(db, anew.id, t);
    await expectFresh(db, anew.id, t);
    return rollupOf(db, anew.id);
  }

  const age = (db: TenantDb, id: string, set: string) =>
    inChange(db, (tx) =>
      tx.query(
        `update tenant.totals_rollups set ${set} where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, id],
      ),
    );

  it('rebuild-epoch: the transaction numbers started again: a new id, reason `epoch`, and the old one is purged', async () => {
    const db = await tenantDb();
    const id = await built(db, type, def, mixed(30));
    expect(await reasonOf(db, id)).toBeNull();
    expect(await bumpFeedEpoch(db.tenantId)).toBe(2);
    expect(await reasonOf(db, id)).toBe('epoch');
    expect((await replaced(db, id, 'epoch')).epoch).toBe(2);
  });

  it('cursor-ahead: a cursor above the horizon is a rebuild, reason `epoch`', async () => {
    const db = await tenantDb();
    const id = await built(db, type, def, mixed(30));
    const { horizon } = await passOf(db);
    await age(db, id, `cursor_txid = ${horizon + 1_000_000_000n}`);
    expect(await reasonOf(db, id)).toBe('epoch');
    const pass = await passOf(db);
    const r = await rollupOf(db, id);
    expect(rebuildReasonOf({ ...r, cursorTxid: pass.horizon }, type, pass)).toBeNull();
    expect(rebuildReasonOf({ ...r, cursorTxid: pass.horizon + 1n }, type, pass)).toBe('epoch');
    await replaced(db, id, 'epoch');
  });

  it('rebuild-old: not synced for more than 12 days, or never since it was made: a new id, reason `horizon`', async () => {
    const db = await tenantDb();
    const id = await built(db, type, def, mixed(30));
    await age(db, id, `created_at = now() - interval '13 days', synced_at = now()`);
    expect(await reasonOf(db, id)).toBeNull();
    await age(db, id, `synced_at = now() - interval '12 days' + interval '1 hour'`);
    expect(await reasonOf(db, id)).toBeNull();
    await age(db, id, 'synced_at = null');
    expect(await reasonOf(db, id)).toBe('horizon');
    await age(db, id, `created_at = now(), synced_at = now() - interval '12 days 1 minute'`);
    expect(await reasonOf(db, id)).toBe('horizon');
    await replaced(db, id, 'horizon');
  });

  it("rebuild-config: a field's type changed: a new id with the new hash, reason `config`", async () => {
    const db = await tenantDb();
    const mail = idOf(type, 'email');
    const d = definition(type, { dims: [mail], measures: [idOf(type, 'number')] });
    const id = await built(
      db,
      type,
      d,
      mixed(30).map((r, i) => ({ ...r, values: { ...r.values, email: `e${i % 4}@example.test` } })),
    );
    const changed: RecordTypeDef = {
      ...type,
      fields: type.fields.map((f): FieldDef => (f.id === mail ? { ...f, type: 'text' } : f)),
    };
    expect(await reasonOf(db, id)).toBeNull();
    expect(await reasonOf(db, id, changed)).toBe('config');
    const anew = await replaced(db, id, 'config', changed);
    expect(anew.defHash).toBe(definition(changed, d).defHash);
    expect(anew.defHash).not.toBe(d.defHash);
  });

  it('field-gone: a definition whose field or type is gone, or computed now, is switched off without a replacement', async () => {
    const number = idOf(type, 'number');
    const without = { ...type, fields: type.fields.filter((f) => f.id !== number) };
    const formula: RecordTypeDef = {
      ...type,
      fields: type.fields.map((f) => (f.id === number ? { ...f, computed: { formula: '1' } } : f)),
    };
    for (const types of [[without], [formula], []]) {
      const db = await tenantDb();
      const id = await built(db, type, def, mixed(5));
      const r = await rollupOf(db, id);
      expect(rebuildReasonOf(r, types[0], await passOf(db))).toBe('config');
      expect(await rebuild(db, [id], 'config', { types })).toEqual({ disabled: 1, inserted: 0 });
      const all = await db.read((tx) => storedRollups(tx));
      expect(all.map((x) => [x.id, x.state, x.reason])).toEqual([[id, 'disabled', 'config']]);
    }
  });

  it('several at once: active ones are replaced, one switched off or failed gets a new rollup and keeps its reason, an unknown id is skipped', async () => {
    const db = await tenantDb();
    const other = await tenantDb();
    const records = mixed(5);
    const by = (key: string) => definition(type, { dims: [idOf(type, key)] });
    const live = await built(db, type, by('choice'), records);
    const building = await startRollup(db, by('email'));
    const off = await built(db, type, by('phone'), records);
    const failed = await built(db, type, by('url'), records);
    await inChange(db, async (tx) => {
      await setRollupState(tx, [off], 'disabled', 'staff');
      await setRollupState(tx, [failed], 'failed', 'data');
    });
    const theirs = await built(other, type, by('choice'), records);
    const before = await trace(other, theirs);

    expect(await rebuild(db, [live, building, off, failed, theirs, newId()], 'staff')).toEqual({
      disabled: 2,
      inserted: 4,
    });
    const all = await db.read((tx) => storedRollups(tx));
    const states = (ids: string[]) =>
      all.filter((r) => ids.includes(r.id)).map((r) => [r.id, r.state, r.reason]);
    expect(states([live, off, failed])).toEqual([
      [live, 'disabled', 'staff'],
      [off, 'disabled', 'staff'],
      [failed, 'failed', 'data'],
    ]);
    const anew = all.filter((r) => r.state === 'building');
    expect(anew.map((r) => r.defHash).sort()).toEqual(
      ['choice', 'email', 'phone', 'url'].map((k) => by(k).defHash).sort(),
    );
    expect(anew.map((r) => r.id)).not.toContain(building);
    expect(await trace(other, theirs)).toEqual(before);

    // The definition is active again: the old ones do not get a second one.
    expect(await rebuild(db, [off, failed], 'staff', schema)).toEqual({ disabled: 0, inserted: 0 });
    expect(await rebuild(db, [], 'staff')).toEqual({ disabled: 0, inserted: 0 });
    expect(await rebuild(db, [newId()], 'staff')).toEqual({ disabled: 0, inserted: 0 });
  });
});
