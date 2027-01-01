// TS10BS25: the way back of a move, `pnpm db:typemoves revert` (docs/design/part-33.md 2.12). In a scratch
// database of `moved`, as fields.test.ts: some cases build an index concurrently, and such a build and an
// open transaction of another test file wait for each other. What stands in a table is read as the
// migrator, without the code under test.
import { spawnSync } from 'node:child_process';
import { commitChange, getTenantDb, mirrorAsMigrator, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  ensureMoved,
  movedEnv,
  movedPlatformRow,
  type ScratchTenantDatabase,
  scratchTenantDatabase,
} from '../../../db/test/generated/support.ts';
import { expectClean, sealedOnly } from '../../../db/test/migrate/databases.ts';
import {
  cleanMoved,
  type FieldDef,
  fillSlice,
  indexPlanCounts,
  type MoveContext,
  MoveNotRevertibleError,
  MoveNotSplitError,
  type RecordRow,
  type RecordTypeDef,
  RecordTypeMovingError,
  requestFields,
  resetIndexPlanCounts,
  revertType,
} from '../../src/index.ts';
import { TYPE_MOVE_CLEAN_AFTER_DAYS, TYPE_MOVE_SETTLE_MS } from '../../src/move/constants.ts';
import { flagDecision, type PlacementState } from '../../src/move/decide.ts';
import { columnRows } from '../../src/move/engine.ts';
import { readyIndexFields } from '../../src/store/index-plan.ts';
import { insertRawRecords } from '../../src/testing.ts';
import { orderedIds, write } from './sql-support.ts';
import {
  asMigrator,
  cmp,
  col,
  contextOf,
  copyWhole,
  dying,
  emptyShared,
  expr,
  fid,
  fillIndex,
  forceState,
  jsonType,
  Killed,
  moveType,
  moveWhole,
  named,
  newTenant,
  notesOf,
  placementOf,
  planTable,
  rawRows,
  runPhase,
  SHARED,
  sampleWith,
  seed,
  setState,
  storeOf,
  tracesOf,
  vals,
  wideType,
} from './support.ts';

vi.stubEnv('RECORD_INDEX', '');
let scratch: ScratchTenantDatabase;
beforeAll(async () => {
  await ensureMoved();
  scratch = await scratchTenantDatabase('erp_t10a_revert_');
  // A copy of the template says it is `main`; a transaction routed to it is refused until it does not.
  await withConn(
    'migrator',
    scratch.target,
    (c) =>
      c.query(`update hosting.settings set value = $1 where key = 'database_id'`, [scratch.id]),
    scratch.env,
  );
}, 120_000);
afterAll(async () => {
  vi.unstubAllEnvs();
  await scratch?.drop();
}, 60_000);

const DAY = 86_400_000;
const asOperator = (db: TenantDb) => getTenantDb(db.tenantId, 'migrator');
const revert = (db: TenantDb, type: RecordTypeDef, over: { commit?: MoveContext['commit'] } = {}) =>
  revertType({ tenantId: db.tenantId, typeId: type.id, ...over });
const itemType = () =>
  jsonType('item', [
    ['name', 'text', { indexed: true }],
    ['size', 'number'],
  ]);

/** Rows of a table without the columns that hold values, which differ by design. */
const systemOf = (rows: Record<string, unknown>[]) =>
  rows.map(({ tenant_id, id, type_id, owner_id, created_at, created_by, ...r }) => ({
    ...{ tenant_id, id, type_id, owner_id, created_at, created_by },
    ...{ updated_at: r.updated_at, updated_by: r.updated_by },
    ...{ version: r.version, deleted_at: r.deleted_at },
  }));
/** The state rows and the entries the shared index has of the type. */
const indexOf = (db: TenantDb, type: RecordTypeDef) =>
  asMigrator(db, async (c) => {
    const [row] = await c.query<{ fields: number; entries: number }>(
      `select (select count(*)::int from tenant.record_index_fields f where f.type_id = $1::uuid) as fields,
              (select count(*)::int from tenant.record_index_v2 i where i.type_id = $1::uuid) as entries`,
      [type.id],
    );
    return row;
  });
/** The parts of the two shared tables that hold rows of the type, by name. */
const partsOf = (db: TenantDb, type: RecordTypeDef) =>
  asMigrator(db, async (c) => {
    const rows = await c.query<{ part: string }>(
      `select r.tableoid::regclass::text as part from tenant.records_v2 r where r.type_id = $1::uuid
       union select i.tableoid::regclass::text from tenant.record_index_v2 i where i.type_id = $1::uuid
       order by part`,
      [type.id],
    );
    return rows.map((r) => r.part);
  });
/** The time of the database, and the tables an `analyze` (not the server's own) looked at since. */
const clockOf = (db: TenantDb) =>
  asMigrator(db, async (c) => {
    const [row] = await c.query<{ now: string }>('select clock_timestamp()::text as now');
    return row?.now as string;
  });
const analyzedSince = (db: TenantDb, since: string) =>
  asMigrator(db, async (c) => {
    const rows = await c.query<{ part: string }>(
      `select s.relid::regclass::text as part from pg_stat_all_tables s
        where s.last_analyze > $1::timestamptz order by part`,
      [since],
    );
    return rows.map((r) => r.part);
  });
/** Every record of the type as the store answers, deleted ones as null. */
const answersOf = async (db: TenantDb, type: RecordTypeDef, ids: readonly string[]) => {
  const store = storeOf(db, [type]);
  const rows: (RecordRow | null)[] = [];
  for (const id of ids) rows.push(await store.get(type.id, id));
  return rows;
};
/** The platform row of the type. */
const platformRow = async (db: TenantDb, type: RecordTypeDef) => {
  const [row] = await withConn(
    'migrator',
    'platform',
    (c) =>
      c.query<{ state: string; ddl_pending: boolean }>(
        'select state, ddl_pending from platform.record_type_moves where tenant_id = $1 and type_id = $2',
        [db.tenantId, type.id],
      ),
    movedEnv(),
  );
  return row;
};
const setProgress = (db: TenantDb, type: RecordTypeDef, members: object) =>
  asMigrator(db, (c) =>
    c.query(
      `update tenant.record_type_placements set progress = progress || $2::jsonb where type_id = $1::uuid`,
      [type.id, JSON.stringify(members)],
    ),
  );
/** Deletes a row for good, which no path of the store does. */
const deleteFrom = (db: TenantDb, table: string, id: string) =>
  asMigrator(db, (c) =>
    c.query(`delete from tenant."${table}" r where r.tenant_id = $1::uuid and r.id = $2::uuid`, [
      db.tenantId,
      id,
    ]),
  );

/** Plans the type once more, as the watch job does on a request of staff; then the phase. */
async function planAgain(db: TenantDb, type: RecordTypeDef): Promise<void> {
  await setState(db, type, 'flagged');
  await asMigrator(db, (c) =>
    c.query(
      `update tenant.record_type_placements set state = 'planned', progress = progress - 'withdrawn'
        where type_id = $1::uuid`,
      [type.id],
    ),
  );
  await movedPlatformRow(db.tenantId, type.id, 'planned');
  expect((await runPhase(db)).failed).toEqual([]);
  expect((await placementOf(db, type)).state).toBe('created');
}

/** `n` records with values in every kind of column, every seventh deleted, moved with its index filled. */
async function movedSample(n: number) {
  const db = await newTenant(scratch);
  const type = sampleWith([], ['text', 'number']);
  const ids = orderedIds(n);
  await insertRawRecords(
    db,
    type.id,
    ids.map((id, i) => ({
      values: vals(type, {
        text: `name ${i % 7}`,
        long_text: `long ${i} ${'x'.repeat(3_000)}`,
        number: i / 4,
        money: { amount: i, currency: 'EUR' },
        date: '2026-02-28',
        date_time: '2026-03-01T10:11:12.345Z',
        boolean: i % 2 === 0,
        multi_choice: ['red'],
        reference: newId(),
      }),
      opts: { id, ...(i % 7 === 6 ? { deletedAt: '2026-01-05T00:00:00.000Z' } : {}) },
    })),
    { types: [type] },
  );
  await fillIndex(db, { types: [type] });
  const table = await moveType(db, type, { empty: false });
  return { db, type, table, ids, store: storeOf(db, [type]) };
}

/** Changes, deletes and makes a record; the ids of all. */
async function writes(m: Awaited<ReturnType<typeof movedSample>>): Promise<string[]> {
  const { store, type, ids } = m;
  await store.update(type.id, ids[0] as string, {
    expectedVersion: 1,
    values: vals(type, { text: 'changed', long_text: 'a new long text', number: null }),
  });
  await store.update(type.id, ids[0] as string, {
    expectedVersion: 2,
    values: vals(type, { date: '2026-12-31' }),
  });
  await store.remove(type.id, ids[1] as string, { expectedVersion: 1 });
  const made = await store.create(type.id, {
    values: vals(type, { text: 'made', long_text: 'y'.repeat(9_000), number: 7 }),
  });
  return [...ids, made.id];
}

describe('a type moved back', () => {
  for (const cleaned of [false, true]) {
    it(`every write since the move is back in the shared table${cleaned ? ': after the cleaning, when no shared row is left' : ''}`, async () => {
      const m = await movedSample(20);
      const { db, type, table } = m;
      const ids = await writes(m);
      if (cleaned) {
        await asMigrator(db, (c) =>
          c.query(
            'update tenant.record_type_placements set moved_at = now() where type_id = $1::uuid',
            [type.id],
          ),
        );
        const later = new Date(Date.now() + (TYPE_MOVE_CLEAN_AFTER_DAYS + 1) * DAY);
        expect(await cleanMoved(contextOf(db, type, { now: () => later }))).toEqual({
          more: false,
        });
        expect(await rawRows(db, type, SHARED)).toHaveLength(0);
      }
      const before = await answersOf(db, type, ids);
      expect(before[0]?.values).toMatchObject(vals(type, { text: 'changed', date: '2026-12-31' }));
      expect(before[1]).toBeNull();
      const own = await rawRows(db, type, table);

      expect(await revert(db, type)).toBe(21);

      const shared = await rawRows(db, type, SHARED);
      expect(shared.map((r) => r.id)).toEqual([...ids].sort());
      expect(shared.every((r) => JSON.stringify(r.data_long) === '{}')).toBe(true);
      const made = shared.find((r) => r.id === ids.at(-1));
      expect(made?.data).toEqual(
        vals(type, { text: 'made', long_text: 'y'.repeat(9_000), number: 7 }),
      );
      expect(await answersOf(db, type, ids)).toEqual(before);
      // The generated table keeps its rows, and nothing of the move is left beside them.
      expect(await rawRows(db, type, table)).toEqual(own);
      expect(await notesOf(db, type)).toEqual([]);
      expect(await placementOf(db, type)).toMatchObject({
        state: 'reverted',
        last_error: null,
        progress: { copied: 21, total: 21 },
      });
      const { audit } = await tracesOf(db, type);
      const changes = audit.filter((a) => a.action === 'recordTypeMoves.revert');
      expect(changes[0]?.detail).toEqual({ typeId: type.id, state: 'reverting' });
      expect(changes.at(-1)?.detail).toEqual({ typeId: type.id, state: 'reverted', total: 21 });
      expect(await platformRow(db, type)).toEqual({ state: 'reverted', ddl_pending: false });
    }, 60_000);
  }

  it('versions, owners and times come back as they were', async () => {
    const m = await movedSample(15);
    const { db, type, table } = m;
    await writes(m);
    const owner = newId();
    await asMigrator(db, (c) =>
      c.query(
        `update tenant."${table}" set owner_id = $2::uuid, version = 41,
                created_at = '2020-02-29T01:02:03.456789Z', updated_at = '2021-03-04T05:06:07.654321Z'
          where id = $1::uuid`,
        [m.ids[4], owner],
      ),
    );
    const own = systemOf(await rawRows(db, type, table));
    expect(own.filter((r) => r.deleted_at !== null)).toHaveLength(3);
    expect(own[4]).toMatchObject({ owner_id: owner, version: 41 });
    expect(own[4]?.created_at).toContain('03.456789');
    await revert(db, type);
    expect(systemOf(await rawRows(db, type, SHARED))).toEqual(own);
  }, 60_000);

  it('saves are refused while it runs and work afterwards', async () => {
    const { db, type, table, ids, store } = await movedSample(10);
    const id = ids[0] as string;
    const save = (expectedVersion: number) =>
      store.update(type.id, id, { expectedVersion, values: vals(type, { text: 'late' }) });
    const operator = asOperator(db);
    let refused = 0;
    await revert(db, type, {
      commit: async (change) => {
        const outcome = await commitChange(operator, change);
        if (outcome.at?.state === 'reverting') {
          await expect(save(1)).rejects.toBeInstanceOf(RecordTypeMovingError);
          await expect(store.create(type.id, { values: {} })).rejects.toBeInstanceOf(
            RecordTypeMovingError,
          );
          await expect(store.remove(type.id, id, { expectedVersion: 1 })).rejects.toBeInstanceOf(
            RecordTypeMovingError,
          );
          refused += 1;
        }
        return outcome;
      },
    });
    // The begin, a batch and its end, a range and its end, and the index.
    expect(refused).toBeGreaterThanOrEqual(6);
    const own = await rawRows(db, type, table);
    expect((await save(1)).version).toBe(2);
    expect((await store.get(type.id, id))?.values).toMatchObject(vals(type, { text: 'late' }));
    // In the shared table alone.
    expect(await rawRows(db, type, table)).toEqual(own);
  }, 60_000);

  it('a save that is under way when it begins comes back too', async () => {
    const { db, type, table, ids, store } = await movedSample(5);
    let begun = () => {};
    const started = new Promise<void>((resolve) => {
      begun = resolve;
    });
    const save = write(db, async (tx) => {
      await tx.query(
        `update tenant."${table}" r set version = 2, ${col(type, 'text')} = 'under way'
          where r.tenant_id = $1::uuid and r.id = $2::uuid`,
        [tx.tenantId, ids[0]],
      );
      begun();
      await new Promise((r) => setTimeout(r, 1_500));
      expect((await placementOf(db, type)).state).toBe('moved');
    });
    await started;
    await Promise.all([save, revert(db, type)]);
    expect(await store.get(type.id, ids[0] as string)).toMatchObject({
      version: 2,
      values: vals(type, { text: 'under way' }),
    });
  }, 60_000);

  it('reads never stop', async () => {
    const { db, type, ids, store } = await movedSample(60);
    const text = fid(type, 'text');
    const look = async () => ({
      one: await store.get(type.id, ids[3] as string),
      list: (
        await store.list({ typeId: type.id, filter: expr(cmp('eq', text, 'name 3')), limit: 100 })
      ).rows,
      totals: await store.totals({ typeId: type.id, measures: [{ fn: 'count' }] }),
    });
    const before = await look();
    expect(before.list.length).toBeGreaterThan(5);
    let ended = false;
    let looks = 0;
    const reader = (async () => {
      while (!ended) {
        expect(await look()).toEqual(before);
        looks += 1;
      }
    })();
    const operator = asOperator(db);
    const moving = revert(db, type, {
      // The commit of each change is met by whole looks before and after it.
      commit: async (change) => {
        const seen = looks;
        while (looks < seen + 2) await new Promise((r) => setTimeout(r, 5));
        return commitChange(operator, change);
      },
    }).finally(() => {
      ended = true;
    });
    await Promise.all([moving, reader]);
    expect(looks).toBeGreaterThan(12);
    expect(await look()).toEqual(before);
  }, 60_000);

  it('the index is filled again by the fill job and lists use it', async () => {
    const { db, type, store } = await movedSample(30);
    expect((await indexOf(db, type))?.entries).toBeGreaterThan(0);
    const indexed = [fid(type, 'text'), fid(type, 'number')];
    const ready = async () =>
      [...(await db.read((tx) => readyIndexFields(tx, type, indexed)))].sort();
    const listed = async () => {
      resetIndexPlanCounts();
      const { rows } = await store.list({
        typeId: type.id,
        filter: expr(cmp('eq', fid(type, 'text'), 'name 2')),
      });
      return { ids: rows.map((r) => r.id).sort(), counts: indexPlanCounts() };
    };
    const { ids } = await listed();
    expect(ids).toHaveLength(4);
    const parts = await partsOf(db, type);
    expect(parts).toHaveLength(2);
    const since = await clockOf(db);
    await revert(db, type);
    // Fresh statistics for the fill, of the parts that hold the tenant and of no other.
    expect(await analyzedSince(db, since)).toEqual(parts);
    // No entry of before the move is left to be believed.
    expect(await indexOf(db, type)).toEqual({ fields: 0, entries: 0 });
    expect(await ready()).toEqual([]);
    expect(await listed()).toMatchObject({ ids, counts: { lookup: 0 } });
    await fillIndex(db, { types: [type] });
    expect(await ready()).toEqual([...indexed].sort());
    // 26 live records with a text and a number each.
    expect(await indexOf(db, type)).toEqual({ fields: 2, entries: 52 });
    const now = await listed();
    expect(now.ids).toEqual(ids);
    expect(now.counts).toMatchObject({ lookup: 1, native: 0 });
  }, 60_000);

  it('a stop at any batch and a second run end the same', async () => {
    const db = await newTenant(scratch);
    const type = wideType(200);
    const ids = orderedIds(300);
    await seed(db, type, named(type, 300), ids);
    await fillIndex(db, { types: [type] });
    const table = await moveType(db, type, { empty: false });
    const store = storeOf(db, [type]);
    for (const id of [ids[0], ids[150], ids[299]] as string[]) {
      await store.update(type.id, id, { expectedVersion: 1, values: vals(type, { f1: 'since' }) });
    }
    await deleteFrom(db, table, ids[200] as string);
    const before = await answersOf(db, type, ids);

    const { commit, changes } = dying(asOperator(db));
    let runs = 0;
    for (; (await placementOf(db, type)).state !== 'reverted'; runs += 1) {
      expect(runs).toBeLessThan(200);
      await expect(revert(db, type, { commit })).rejects.toBeInstanceOf(Killed);
    }
    // The begin; three batches and their end; five ranges, one of them twice, and their end; the end.
    expect(changes()).toBeGreaterThanOrEqual(12);
    expect(runs).toBeGreaterThan(changes());
    expect(await answersOf(db, type, ids)).toEqual(before);
    const [own, shared] = [await rawRows(db, type, table), await rawRows(db, type, SHARED)];
    expect(shared).toHaveLength(299);
    expect(systemOf(shared)).toEqual(systemOf(own));
    // Once it is back there is nothing to go on with.
    const { rev } = await placementOf(db, type);
    await expect(revert(db, type)).rejects.toThrow(/in state reverted/);
    expect((await placementOf(db, type)).rev).toBe(rev);
  }, 120_000);

  it('a record deleted for good after the move does not come back', async () => {
    const { db, type, table, ids } = await movedSample(12);
    const gone = [ids[2], ids[11]] as string[];
    for (const id of gone) await deleteFrom(db, table, id);
    expect(await rawRows(db, type, SHARED)).toHaveLength(12);
    expect(await revert(db, type)).toBe(10);
    const left = (await rawRows(db, type, SHARED)).map((r) => r.id);
    expect(left).toEqual(ids.filter((id) => !gone.includes(id)));
    const deleted = (await tracesOf(db, type)).audit.map((a) => a.detail.deleted ?? 0);
    expect(deleted.filter((n) => n !== 0)).toEqual([2]);
    expect(JSON.stringify(await tracesOf(db, type))).not.toContain(gone[0]);
  }, 60_000);

  it('a record that stays different stops it with its id, and a later run ends it', async () => {
    const db = await newTenant(scratch);
    const [type, other] = [itemType(), itemType()];
    const rows = await seed(db, type, named(type, 4, 'name'));
    const table = await moveType(db, type);
    // Its id is taken in the shared table by a record of another type, which is never written over.
    const taken = rows[2]?.id as string;
    await seed(db, other, named(other, 1, 'name'), [taken]);
    for (let n = 0; n < 2; n += 1) {
      await expect(revert(db, type)).rejects.toThrow(new RegExp(`record ${taken} still differs`));
      expect(await placementOf(db, type)).toMatchObject({
        state: 'reverting',
        last_error: { code: 'check_failed', recordId: taken },
      });
    }
    expect(await rawRows(db, other, SHARED)).toHaveLength(1);
    expect(JSON.stringify(await tracesOf(db, type))).not.toContain(taken);
    await deleteFrom(db, SHARED, taken);
    expect(await revert(db, type)).toBe(4);
    expect(systemOf(await rawRows(db, type, SHARED))).toEqual(
      systemOf(await rawRows(db, type, table)),
    );
    expect(await placementOf(db, type)).toMatchObject({ state: 'reverted', last_error: null });
  }, 60_000);

  it('a type moved back can move again', async () => {
    const m = await movedSample(20);
    const { db, type, table, store } = m;
    const ids = await writes(m);
    await revert(db, type);
    // Saved, made and deleted while it is back: the second move takes the shared rows, not the old ones.
    await store.update(type.id, ids[2] as string, {
      expectedVersion: 1,
      values: vals(type, { text: 'between' }),
    });
    await deleteFrom(db, SHARED, ids[3] as string);
    const more = [
      ...ids,
      (await store.create(type.id, { values: vals(type, { text: 'new' }) })).id,
    ];
    const before = await answersOf(db, type, more);
    await planAgain(db, type);
    await moveWhole(contextOf(db, type));
    expect((await placementOf(db, type)).state).toBe('moved');
    await emptyShared(db, type);
    expect(await answersOf(db, type, more)).toEqual(before);
    expect(await rawRows(db, type, table)).toHaveLength(21);
    // And back once more.
    expect(await revert(db, type)).toBe(21);
    expect(await answersOf(db, type, more)).toEqual(before);
  }, 120_000);

  it('a type with 400 filled columns is moved back within the statement limit', async () => {
    const db = await newTenant(scratch);
    const type = wideType(400);
    const full = (i: number) =>
      vals(type, Object.fromEntries(type.fields.map((f, n) => [f.key, `value ${i} ${n}`])));
    await seed(
      db,
      type,
      Array.from({ length: 120 }, (_, i) => full(i)),
    );
    const table = await moveType(db, type);
    const operator = asOperator(db);
    const batches: number[] = [];
    let slowest = 0;
    await revert(db, type, {
      commit: async (change) => {
        const started = performance.now();
        const outcome = await commitChange(operator, change);
        slowest = Math.max(slowest, performance.now() - started);
        batches.push(outcome.at?.progress.copied ?? 0);
        return outcome;
      },
    });
    expect([...new Set(batches)].slice(0, 4)).toEqual([0, 50, 100, 120]);
    // The migrator has no limit of its own; far from the 10 s an app role has, also on a slower server.
    expect(slowest).toBeLessThan(5_000);
    const [own, shared] = [await rawRows(db, type, table), await rawRows(db, type, SHARED)];
    expect(systemOf(shared)).toEqual(systemOf(own));
    expect(shared.map((r) => r.data)).toEqual(Array.from({ length: 120 }, (_, i) => full(i)));
  }, 120_000);
});

// ---------- fields whose column does not hold every value ----------

describe('the values of a field in transition', () => {
  /** A type moved with `name`, published again with the late fields, which have their columns `added`. */
  async function withLate(n: number) {
    const db = await newTenant(scratch);
    const base = itemType();
    const table = await moveType(db, base);
    const late = jsonType('late', [
      ['late_text', 'text', { indexed: true }],
      ['late_price', 'money'],
    ]);
    const type = { ...base, fields: [...base.fields, ...late.fields] };
    const rows = await seed(
      db,
      type,
      Array.from({ length: n }, (_, i) =>
        vals(type, {
          name: `n${i}`,
          late_text: `t${i}`,
          late_price: { amount: i, currency: 'EUR' },
        }),
      ),
    );
    const ctx = contextOf(db, type);
    expect((await requestFields(ctx, { types: [type] })).wrote).toBe(true);
    await movedPlatformRow(db.tenantId, type.id, 'moved');
    expect((await runPhase(db)).failed).toEqual([]);
    const ids = rows.map((r) => r.id);
    return { db, type, table, ids, store: storeOf(db, [type]) };
  }
  const looks = (n: number): MoveContext['budget'] => {
    let left = n;
    return { remainingMs: () => 60_000, expired: () => left-- <= 0 };
  };
  const stateOf = async (db: TenantDb, type: RecordTypeDef, key: string) =>
    (await db.read((tx) => columnRows(tx, type.id))).find((r) => r.fieldId === fid(type, key))
      ?.state;

  it('a type moved back while a field was filling moves again with every value', async () => {
    const { db, type, table, ids, store } = await withLate(2_100);
    // One batch of two is filled.
    expect(await fillSlice(contextOf(db, type, { budget: looks(2) }))).toEqual({ more: true });
    expect(await stateOf(db, type, 'late_text')).toBe('filling');
    const filled = (await rawRows(db, type, table)).filter(
      (r) => r[col(type, 'late_text')] !== null,
    ).length;
    expect(filled).toBeGreaterThan(0);
    expect(filled).toBeLessThan(2_100);
    for (const [id, late_text] of [
      [ids[0], 'saved'],
      [ids[2_099], 'saved too'],
      [ids[1], null],
      [ids[2_098], null],
    ] as const) {
      await store.update(type.id, id as string, {
        expectedVersion: 1,
        values: vals(type, { late_text }),
      });
    }
    const seen = async () =>
      new Map((await rawRows(db, type, SHARED)).map((r) => [r.id, r.data as object]));
    const expected = new Map(
      ids.map((id, i) => {
        const late_text = { 0: 'saved', 1: null, 2098: null, 2099: 'saved too' }[i];
        return [
          id,
          vals(type, {
            name: `n${i}`,
            late_price: { amount: i, currency: 'EUR' },
            ...(late_text === null ? {} : { late_text: late_text ?? `t${i}` }),
          }),
        ];
      }),
    );
    await revert(db, type);
    expect(await seen()).toEqual(expected);

    await planAgain(db, type);
    expect(await stateOf(db, type, 'late_text')).toBe('live');
    await moveWhole(contextOf(db, type));
    await emptyShared(db, type);
    const rows = await rawRows(db, type, table);
    expect(rows).toHaveLength(2_100);
    expect(rows.every((r) => JSON.stringify(r.extra) === '{}')).toBe(true);
    const some = [0, 1, 2, 1_999, 2_000, 2_098, 2_099].map((i) => ids[i] as string);
    expect((await answersOf(db, type, some)).map((r) => r?.values)).toEqual(
      some.map((id) => expected.get(id)),
    );
  }, 120_000);

  it('a value cleared after live and before the strip stays cleared after a move back', async () => {
    const { db, type, table, ids, store } = await withLate(5);
    const later = () => new Date(Date.now() + TYPE_MOVE_SETTLE_MS + 1_000);
    expect(await fillSlice(contextOf(db, type))).toEqual({ more: false });
    expect(await fillSlice(contextOf(db, type, { now: later }))).toEqual({ more: false });
    expect(await stateOf(db, type, 'late_text')).toBe('live');
    const extras = (await rawRows(db, type, table)).map((r) => Object.keys(r.extra as object));
    expect(extras.every((keys) => keys.includes(fid(type, 'late_text')))).toBe(true);
    const id = ids[1] as string;
    await store.update(type.id, id, {
      expectedVersion: 1,
      values: vals(type, { late_text: null, late_price: null }),
    });
    await revert(db, type);
    const values = vals(type, { name: 'n1' });
    expect((await store.get(type.id, id))?.values).toEqual(values);
    expect((await rawRows(db, type, SHARED)).find((r) => r.id === id)?.data).toEqual(values);
    expect((await store.get(type.id, ids[2] as string))?.values).toMatchObject(
      vals(type, { late_text: 't2' }),
    );
  }, 60_000);

  it('a field that took a type of another kind comes back with its values', async () => {
    const db = await newTenant(scratch);
    const old = jsonType('item', [
      ['name', 'text'],
      ['before', 'number'],
      ['after', 'text'],
    ]);
    const retyped = (type: RecordTypeDef, key: string, next: FieldDef['type']): RecordTypeDef => ({
      ...type,
      fields: type.fields.map((f) => (f.key === key ? { id: f.id, key, type: next } : f)),
    });
    // Before the move: its column is a number's, its values are texts.
    const first = retyped(old, 'before', 'text');
    const rows = await seed(db, first, [
      vals(first, { name: 'a', before: 'not a number' }),
      vals(first, { name: 'b', before: '7' }),
      vals(first, { name: 'c', after: 'old' }),
    ]);
    const table = await planTable(db, old);
    await moveWhole(contextOf(db, first));
    await emptyShared(db, first);
    // After it: no record holds a value any more, then the field takes amounts.
    const [a, b, c] = rows.map((r) => r.id) as [string, string, string];
    await storeOf(db, [first]).update(first.id, c, {
      expectedVersion: 1,
      values: vals(first, { after: null }),
    });
    const now = retyped(first, 'after', 'money');
    const eur = { amount: 5, currency: 'EUR' };
    await storeOf(db, [now]).update(now.id, b, {
      expectedVersion: 1,
      values: vals(now, { after: eur }),
    });
    const own = await rawRows(db, now, table);
    expect(own.map((r) => [r[col(now, 'before')], r[col(now, 'after')]])).toEqual([
      [null, null],
      [null, null],
      [null, null],
    ]);

    await revert(db, now);
    expect((await answersOf(db, now, [a, b, c])).map((r) => r?.values)).toEqual([
      vals(now, { name: 'a', before: 'not a number' }),
      vals(now, { name: 'b', before: '7', after: eur }),
      vals(now, { name: 'c' }),
    ]);
    expect((await rawRows(db, now, SHARED)).map((r) => r.data)).toEqual([
      vals(now, { name: 'a', before: 'not a number' }),
      vals(now, { name: 'b', before: '7', after: eur }),
      vals(now, { name: 'c' }),
    ]);
  }, 120_000);
});

// ---------- what it refuses, and whom it leaves alone ----------

describe('what a move back does not touch', () => {
  it('a type that is not moved is refused and nothing changes', async () => {
    const db = await newTenant(scratch);
    const type = itemType();
    await seed(db, type, named(type, 3, 'name'));
    await expect(revert(db, type)).rejects.toThrow(/has no placement/);
    const table = await planTable(db, type);
    await copyWhole(contextOf(db, type));
    await storeOf(db, [type]).create(type.id, { values: vals(type, { name: 'noted' }) });
    const all = async () => ({
      placement: await placementOf(db, type),
      shared: await rawRows(db, type, SHARED),
      own: await rawRows(db, type, table),
      notes: await notesOf(db, type),
      traces: await tracesOf(db, type),
      platform: await platformRow(db, type),
    });
    for (const state of [
      'flagged',
      'planned',
      'created',
      'copying',
      'ready',
      'switching',
      'failed',
      'cancelled',
      'reverted',
    ] satisfies PlacementState[]) {
      await forceState(db, type, state);
      const before = await all();
      const refused = revert(db, type);
      await expect(refused).rejects.toBeInstanceOf(MoveNotRevertibleError);
      await expect(refused).rejects.toThrow(`in state ${state}`);
      expect(await all(), state).toEqual(before);
    }
    for (const id of ['', 'nothing', type.id.toUpperCase()]) {
      await expect(revertType({ tenantId: db.tenantId, typeId: id })).rejects.toThrow(/type id/);
      await expect(revertType({ tenantId: id, typeId: type.id })).rejects.toThrow(/tenant id/);
    }
  }, 60_000);

  it('a tenant that is not split is refused', async () => {
    const { db, type, table } = await movedSample(3);
    for (const layout of ['legacy', 'copying'] as const) {
      await setRecordStorage(db.tenantId, layout);
      const before = [await placementOf(db, type), await rawRows(db, type, SHARED)];
      for (const state of ['moved', 'reverting']) {
        await forceState(db, type, state);
        await expect(revert(db, type)).rejects.toBeInstanceOf(MoveNotSplitError);
        expect((await placementOf(db, type)).state).toBe(state);
      }
      await forceState(db, type, 'moved');
      const { rev: _, ...placement } = await placementOf(db, type);
      expect(before[0]).toMatchObject(placement);
      expect(await rawRows(db, type, SHARED)).toEqual(before[1]);
      const old = await asMigrator(db, (c) =>
        c.query('select id from tenant.records r where r.tenant_id = $1::uuid', [db.tenantId]),
      );
      expect(old).toEqual([]);
    }
    await setRecordStorage(db.tenantId, 'split');
    expect(await revert(db, type)).toBe((await rawRows(db, type, table)).length);
  }, 60_000);

  it('nothing of another tenant is read or written', async () => {
    const { db, type } = await movedSample(8);
    // Another workspace with the very same type, moved too; and another moved type of this one.
    const other = await newTenant(scratch);
    const rows = [vals(type, { text: 'theirs' }), vals(type, { text: 'theirs too' })];
    await seed(other, type, rows);
    await fillIndex(other, { types: [type] });
    const otherTable = await moveType(other, type, { empty: false });
    const second = itemType();
    await seed(db, second, named(second, 3, 'name'));
    await fillIndex(db, { types: [second] });
    const secondTable = await moveType(db, second, { empty: false });
    const rest = async () => {
      const of = async (d: TenantDb, t: RecordTypeDef, table: string) => ({
        shared: await rawRows(d, t, SHARED),
        own: await rawRows(d, t, table),
        placement: await placementOf(d, t),
        index: await indexOf(d, t),
        traces: await tracesOf(d, t),
        platform: await platformRow(d, t),
      });
      return [await of(other, type, otherTable), await of(db, second, secondTable)];
    };
    const before = await rest();
    expect(before[0]?.index).toMatchObject({ fields: 2, entries: 2 });
    // Every statement on tenant data names this tenant, and the setting row security reads is its own.
    const operator = asOperator(db);
    const settings = new Set<unknown>();
    await revert(db, type, {
      commit: (change) =>
        commitChange(operator, {
          ...change,
          apply: async (tx) => {
            const [row] = await tx.query<{ t: string }>(
              `select current_setting('app.tenant_id') as t`,
            );
            settings.add(row?.t);
            return change.apply(tx);
          },
        }),
    });
    expect([...settings]).toEqual([db.tenantId]);
    expect(await rest()).toEqual(before);
    expect((await rawRows(db, type, SHARED)).every((r) => r.tenant_id === db.tenantId)).toBe(true);
  }, 60_000);
});

// ---------- what the watch does with it afterwards ----------

describe('the requests of staff after a move back', () => {
  const decide = async (db: TenantDb, type: RecordTypeDef, requestedAt: Date) =>
    flagDecision({
      split: true,
      known: true,
      jsonType: true,
      liveCount: 2_000_000,
      requestedAt,
      cancelRequestedAt: null,
      withdrawn: (await placementOf(db, type)).progress.withdrawn,
      hasTable: true,
      tables: 1,
      cap: 100,
    });

  it('a type moved back is not planned again by its size', async () => {
    const { db, type } = await movedSample(3);
    const asked = new Date('2026-02-01T10:00:00.000Z');
    await setProgress(db, type, { answered: { requestedAt: asked.toISOString() } });
    await revert(db, type);
    expect((await placementOf(db, type)).progress).toMatchObject({
      answered: { requestedAt: asked.toISOString() },
      withdrawn: { code: null, at: asked.toISOString() },
    });
    expect(await decide(db, type, asked)).toEqual({ do: 'nothing' });
    // Planned by its size once, without any request.
    const second = await movedSample(3);
    await revert(second.db, second.type);
    const { withdrawn } = (await placementOf(second.db, second.type)).progress;
    expect(Math.abs(Date.now() - Date.parse(withdrawn?.at as string))).toBeLessThan(60_000);
    expect(await decide(second.db, second.type, asked)).toEqual({ do: 'nothing' });
  }, 60_000);

  it('a request made right after a move back is planned, also with the tenant clock ahead', async () => {
    const { db, type } = await movedSample(3);
    const asked = new Date(Date.now() - 3_600_000);
    await setProgress(db, type, { answered: { requestedAt: asked.toISOString() } });
    await revert(db, type);
    // The platform's clock is one minute behind that of the tenant's database.
    expect(await decide(db, type, new Date(Date.now() - 60_000))).toEqual({ do: 'plan' });
  }, 60_000);
});

// ---------- the command ----------

/** The command on a type, with `env` for every database variable. */
function command(db: TenantDb, typeId: string, env: Record<string, string | undefined>) {
  const rest = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.includes('DATABASE_')),
  );
  return spawnSync(
    'pnpm',
    ['-s', 'db:typemoves', 'revert', '--tenant', db.tenantId, '--type', typeId],
    {
      cwd: new URL('../../../../', import.meta.url).pathname,
      encoding: 'utf8',
      env: { ...rest, ...env },
    },
  );
}

describe('pnpm db:typemoves revert', () => {
  it('with only the migrator URLs in the environment the type moves back and the platform row says so', async () => {
    const m = await movedSample(5);
    const { db, type } = m;
    const ids = await writes(m);
    const before = await answersOf(db, type, ids);
    expect((await platformRow(db, type))?.state).toBe('created');
    const urls = Object.entries(scratch.env).filter(([name]) => name.startsWith('MIGRATOR_'));
    expect(urls).toHaveLength(3);
    const run = (typeId: string) => command(db, typeId, Object.fromEntries(urls));
    const done = run(type.id);
    expect(done).toMatchObject({ status: 0, stderr: '' });
    expect(done.stdout).toContain(`${type.id} is back in the shared table with 6 record(s)`);
    expect(await platformRow(db, type)).toEqual({ state: 'reverted', ddl_pending: false });
    expect(await answersOf(db, type, ids)).toEqual(before);
    expect(await rawRows(db, type, SHARED)).toHaveLength(6);

    const again = run(type.id);
    expect(again).toMatchObject({ status: 1, stdout: '' });
    expect(again.stderr).toMatch(/^db:typemoves: record type .* is in state reverted/);
    const none = run(newId());
    expect(none.status).toBe(1);
    expect(none.stderr).toContain('has no placement');
    for (const { stdout, stderr } of [done, again, none]) {
      expect(stdout + stderr).not.toMatch(/postgres(ql)?:\/\/|long 3|changed/);
    }
  }, 120_000);

  it('reaches a database that only the registry knows with its sealed URL, and the platform row says so', async () => {
    const m = await movedSample(5);
    const { db, type } = m;
    const ids = await writes(m);
    const before = await answersOf(db, type, ids);
    const { env, ring, seal, unseal } = sealedOnly(scratch);

    const shut = command(db, type.id, env);
    expect(shut).toMatchObject({ status: 1, stdout: '' });
    expect(shut.stderr).toBe(
      `db:typemoves: database ${scratch.id}: it has no migrator credential in the registry\n`,
    );
    expect((await placementOf(db, type)).state).toBe('moved');

    try {
      await seal();
      const done = command(db, type.id, env);
      expect(done).toMatchObject({ status: 0, stderr: '' });
      expect(done.stdout).toContain(`${type.id} is back in the shared table with 6 record(s)`);
      expect(await platformRow(db, type)).toEqual({ state: 'reverted', ddl_pending: false });
      expect(await answersOf(db, type, ids)).toEqual(before);
      expectClean([ring], shut.stderr, done.stdout);
    } finally {
      await unseal();
    }
  }, 120_000);

  it('writes nothing in a database of the registry that holds another id or none, nor its state on the platform row', async () => {
    const m = await movedSample(2);
    const { db, type } = m;
    const before = await platformRow(db, type);
    const { env, ring, seal, unseal } = sealedOnly(scratch);
    const setId = (id: string | null) =>
      withConn(
        'migrator',
        scratch.target,
        async (c) => {
          await c.query(`delete from hosting.settings where key = 'database_id'`);
          if (id === null) return;
          await c.query(`insert into hosting.settings (key, value) values ('database_id', $1)`, [
            id,
          ]);
        },
        scratch.env,
      );
    try {
      await seal();
      for (const [id, holds] of [
        ['another', 'the id of another database'],
        [null, 'no id of its own'],
      ] as const) {
        await setId(id);
        const why = `database ${scratch.id}: the database its URL reaches holds ${holds}`;
        const refused = command(db, type.id, env);
        expect(refused).toMatchObject({ status: 1, stdout: '' });
        expect(refused.stderr).toBe(`db:typemoves: ${why}\n`);
        expectClean([ring], refused.stderr);
        const ids = { tenantId: db.tenantId, typeId: type.id };
        await expect(mirrorAsMigrator({ ...ids, env })).rejects.toThrow(why);
        expect((await placementOf(db, type)).state).toBe('moved');
        expect(await platformRow(db, type)).toEqual(before);
      }
    } finally {
      await setId(scratch.id);
      await unseal();
    }
  }, 120_000);
});
