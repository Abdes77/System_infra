// TS10BS24: a move that ends without a switch (cancel, retry), and the cleaning days after one
// (docs/design/part-33.md 2.10, 2.12). On the target `moved` (support.ts). What is left in each table
// is read as the migrator, without the code under test.
import { commitChange, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import { movedEnv } from '../../../db/test/generated/support.ts';
import {
  cancelMove,
  catchUpSlice,
  cleanMoved,
  copySlice,
  type MoveContext,
  type MoveSlice,
  type RecordRow,
  type RecordTypeDef,
  resetStaleWindow,
  retryMove,
  startCopy,
} from '../../src/index.ts';
import {
  answersOf,
  flagDecision,
  hasWork,
  mayOpenWindow,
  type PlacementState,
  type WorkRequests,
} from '../../src/move/decide.ts';
import { insertRawRecords } from '../../src/testing.ts';
import { orderedIds, write } from './sql-support.ts';
import {
  asMigrator,
  cleanUpAfterAll,
  cmp,
  contextOf,
  copyWhole,
  dying,
  expectSame,
  expr,
  fid,
  fillIndex,
  forceState,
  jsonType,
  Killed,
  moveType,
  moveWhole,
  NO_LIMIT,
  named,
  newTenant,
  notesOf,
  placementOf,
  planTable,
  purge,
  rawRows,
  runStage,
  SHARED,
  sampleWith,
  seed,
  setState,
  storeOf,
  tracesOf,
  vals,
  wideType,
} from './support.ts';

cleanUpAfterAll();

const DAY = 86_400_000;
/** A time of the platform row, long before any time of the tenant's database. */
const ASKED = new Date('2026-02-01T10:00:00.000Z');
const AFTER = new Date(ASKED.getTime() + 1);

const itemType = () => jsonType('item', [['name', 'text', { indexed: true }]]);
const save = (db: TenantDb, type: RecordTypeDef, name: string) =>
  storeOf(db, [type]).create(type.id, { values: vals(type, { name }) });

/** A budget that ends after `n` looks at it. */
const looks = (n: number): MoveContext['budget'] => {
  let left = n;
  return {
    remainingMs: () => 60_000,
    expired: () => {
      left -= 1;
      return left < 0;
    },
  };
};

/** Changes the placement as the migrator; `sets` is SQL with `$2` on for `params`. */
const setPlacement = (db: TenantDb, type: RecordTypeDef, sets: string, ...params: unknown[]) =>
  asMigrator(db, (c) =>
    c.query(`update tenant.record_type_placements set ${sets} where type_id = $1::uuid`, [
      type.id,
      ...params,
    ]),
  );
/** The members of the placement no other helper reads. */
const kept = (db: TenantDb, type: RecordTypeDef) =>
  asMigrator(db, async (c) => {
    const [row] = await c.query(
      `select p.table_name, p.plan, p.cleaned_at::text as cleaned_at,
              (select jsonb_agg(to_jsonb(k) order by k.field_id) from tenant.record_type_columns k
                where k.tenant_id = p.tenant_id and k.type_id = p.type_id) as columns
         from tenant.record_type_placements p where p.type_id = $1::uuid`,
      [type.id],
    );
    return row as Record<string, unknown>;
  });
const workOf = async (db: TenantDb, type: RecordTypeDef, requests: WorkRequests = {}) => {
  const { state, progress, ready_at, moved_at } = await placementOf(db, type);
  const time = (v: string | null) => (v === null ? null : new Date(v));
  return hasWork(
    { state: state as PlacementState, progress, readyAt: time(ready_at), movedAt: time(moved_at) },
    [],
    requests,
    { autoSwitch: false, quietFrom: 2, quietTo: 5 },
    new Date(),
  );
};

/** `n` records copied into the type's table, one saved since, and the placement put into `state`. */
async function onItsWay(state: PlacementState, n = 3) {
  const db = await newTenant();
  const type = itemType();
  await seed(db, type, named(type, n, 'name'));
  const table = await planTable(db, type);
  const ctx = contextOf(db, type);
  await copyWhole(ctx);
  await save(db, type, 'noted');
  expect((await rawRows(db, type, table)).length).toBe(n);
  expect(await notesOf(db, type)).toHaveLength(1);
  if (state !== 'copying') await forceState(db, type, state);
  return { db, type, table, ctx };
}

/** Every call dies at its next change; a killed run is started again. How often it died. */
async function untilDone(stage: () => Promise<MoveSlice>): Promise<number> {
  for (let kills = 0; kills < 200; kills += 1) {
    try {
      for (let calls = 0; (await stage()).more; calls += 1) {
        if (calls > 100) throw new Error('the stage does not end');
      }
      return kills;
    } catch (error) {
      if (!(error instanceof Killed)) throw error;
    }
  }
  throw new Error('it does not end');
}

// ---------- the cancel ----------

describe('the cancel', () => {
  for (const state of ['planned', 'created', 'copying', 'ready', 'failed'] as const) {
    it(`cancel empties the table and leaves the shared records as they are: ${state}`, async () => {
      const { db, type, table, ctx } = await onItsWay(state);
      await setPlacement(db, type, `last_error = '{"code":"window_timeout"}'`);
      // Another type of the workspace on its way stays as it is.
      const other = itemType();
      await seed(db, other, named(other, 2, 'name'));
      const otherTable = await planTable(db, other);
      await copyWhole(contextOf(db, other));
      await save(db, other, 'noted too');
      const of = async (t: RecordTypeDef, own: string) => ({
        shared: await rawRows(db, t, SHARED),
        own: await rawRows(db, t, own),
        notes: await notesOf(db, t),
        placement: await placementOf(db, t),
      });
      const shared = await rawRows(db, type, SHARED);
      const [before, plan] = [await of(other, otherTable), await kept(db, type)];

      expect(await cancelMove(ctx, ASKED)).toEqual({ more: false });
      const at = ASKED.toISOString();
      const now = await of(type, table);
      expect(now).toMatchObject({ shared, own: [], notes: [] });
      expect(now.placement).toMatchObject({ state: 'cancelled', last_error: null });
      expect(now.placement.progress).toMatchObject({
        emptying: false,
        withdrawn: { code: null, at },
        answered: { cancelAt: at },
      });
      expect(await kept(db, type)).toEqual(plan);
      expect(await of(other, otherTable)).toEqual(before);
      // Nothing of the type is noted any more, and a second call finds nothing to do.
      await save(db, type, 'later');
      expect(await notesOf(db, type)).toEqual([]);
      const { rev } = await placementOf(db, type);
      expect(await cancelMove(ctx, ASKED)).toEqual({ more: false });
      expect((await placementOf(db, type)).rev).toBe(rev);
      const { audit } = await tracesOf(db, type);
      expect(audit.slice(-3).map((a) => a.detail)).toEqual([
        { typeId: type.id, state: 'cancelled' },
        { typeId: type.id, state: 'cancelled', emptied: 3, notes: 1 },
        { typeId: type.id, state: 'cancelled', notes: 0 },
      ]);
    }, 60_000);
  }

  it('cancel empties the table and leaves the shared records as they are: a type that is gone, with and without a table', async () => {
    const { db, type, table, ctx } = await onItsWay('ready');
    const shared = await rawRows(db, type, SHARED);
    // All the job knows of a type that left the configuration.
    const standIn: RecordTypeDef = {
      ...jsonType('gone', [['x', 'text']]),
      id: type.id,
      fields: [],
    };
    const epoch = new Date(0);
    expect(await cancelMove({ ...ctx, type: standIn }, epoch, 'unknown_type')).toEqual({
      more: false,
    });
    expect(await placementOf(db, type)).toMatchObject({
      state: 'cancelled',
      last_error: { code: 'unknown_type' },
      progress: { withdrawn: { code: 'unknown_type', at: epoch.toISOString() }, emptying: false },
    });
    expect(await rawRows(db, type, table)).toEqual([]);
    expect(await rawRows(db, type, SHARED)).toEqual(shared);

    // `planned`, and the phase has made no table yet.
    const bare = itemType();
    await seed(db, bare, named(bare, 2, 'name'));
    await asMigrator(db, (c) =>
      c.query(
        `insert into tenant.record_type_placements (tenant_id, type_id, state)
         values ($1::uuid, $2::uuid, 'planned')`,
        [db.tenantId, bare.id],
      ),
    );
    expect(await cancelMove(contextOf(db, bare), ASKED)).toEqual({ more: false });
    expect(await placementOf(db, bare)).toMatchObject({
      state: 'cancelled',
      progress: { emptying: false },
    });
    expect(await rawRows(db, bare, SHARED)).toHaveLength(2);
  }, 60_000);

  it('cancel during a copy with writers loses nothing', async () => {
    const db = await newTenant();
    const type = wideType(100);
    const rows = await seed(db, type, named(type, 2_500));
    const table = await planTable(db, type);
    const store = storeOf(db, [type]);
    const ctx = contextOf(db, type);
    const last = new Map<string, RecordRow | null>();
    let running = true;
    const writer = async (n: number) => {
      for (let i = n; running && i < rows.length; i += 4) {
        const id = rows[i]?.id as string;
        const values = vals(type, { f0: `changed ${i}` });
        last.set(id, await store.update(type.id, id, { expectedVersion: 1, values }));
        if (i % 3 === 0) {
          await store.remove(type.id, id, { expectedVersion: 2 });
          last.set(id, null);
        }
        const made = await store.create(type.id, { values: vals(type, { f0: `made ${i}` }) });
        last.set(made.id, made);
      }
    };
    const copy = async () => {
      while ((await placementOf(db, type)).state !== 'cancelled') await copyWhole(ctx);
    };
    const work = Promise.all([copy(), ...[0, 1, 2, 3].map(writer)]);
    work.catch(() => {});
    try {
      while (!((await placementOf(db, type)).progress.copied > 0)) {
        await new Promise((r) => setTimeout(r, 10));
      }
      await runStage(ctx, (c) => cancelMove(c, ASKED));
      // While people go on saving.
      expect(await rawRows(db, type, table)).toEqual([]);
      expect(await notesOf(db, type)).toEqual([]);
    } finally {
      running = false;
      await work;
    }
    expect((await placementOf(db, type)).state).toBe('cancelled');
    expect(await rawRows(db, type, table)).toEqual([]);
    expect(await notesOf(db, type)).toEqual([]);
    expect(last.size).toBeGreaterThan(0);
    for (const [id, answer] of last) expect(await store.get(type.id, id)).toEqual(answer);
    const made = [...last.keys()].filter((id) => !rows.some((r) => r.id === id));
    expect(await rawRows(db, type, SHARED)).toHaveLength(rows.length + made.length);
  }, 120_000);

  it('a note that commits after the cancel goes too', async () => {
    const { db, type, ctx } = await onItsWay('copying');
    const [first] = await rawRows(db, type, SHARED);
    // A writer that saw the type `copying` and is not done yet.
    await asMigrator(db, async (c) => {
      await c.query('begin');
      await c.query('update tenant.records_v2 set version = version + 1 where id = $1::uuid', [
        first?.id,
      ]);
      expect(await cancelMove(ctx, ASKED)).toEqual({ more: true });
      expect(await placementOf(db, type)).toMatchObject({
        state: 'cancelled',
        progress: { emptying: true },
      });
      await c.query('commit');
    });
    expect(await notesOf(db, type)).toHaveLength(1);
    expect(await workOf(db, type)).toEqual({ work: true });
    await runStage(ctx, (c) => cancelMove(c, ASKED));
    expect(await notesOf(db, type)).toEqual([]);
    expect(await workOf(db, type)).toEqual({ work: false });
  }, 60_000);

  const large = {
    split: true,
    known: true,
    jsonType: true,
    liveCount: 2_000_000,
    cancelRequestedAt: ASKED,
    requestedAt: null,
    hasTable: false,
    tables: 0,
    cap: 200,
  };

  it('a flagged type is withdrawn and not flagged again by its size', async () => {
    const db = await newTenant();
    const type = itemType();
    await seed(db, type, named(type, 2, 'name'));
    // As the watch leaves a type that waits for a place: written with the rights of the app.
    await write(db, (tx) =>
      tx.query(
        `insert into tenant.record_type_placements (tenant_id, type_id, state, last_error)
         values ($1::uuid, $2::uuid, 'flagged', '{"code":"table_cap"}')`,
        [tx.tenantId, type.id],
      ),
    );
    const ctx = contextOf(db, type);
    expect(await cancelMove(ctx, ASKED)).toEqual({ more: false });
    const { state, progress, last_error } = await placementOf(db, type);
    const at = ASKED.toISOString();
    expect({ state, last_error }).toEqual({ state: 'flagged', last_error: null });
    expect(progress).toMatchObject({ withdrawn: { code: null, at }, answered: { cancelAt: at } });
    expect(progress.emptying).toBeUndefined();
    const { withdrawn } = progress;
    expect(flagDecision({ ...large, withdrawn })).toEqual({ do: 'nothing' });
    expect(flagDecision({ ...large, withdrawn, requestedAt: AFTER })).toEqual({ do: 'plan' });
    // The same request again changes nothing.
    const { rev } = await placementOf(db, type);
    expect(await cancelMove(ctx, ASKED)).toEqual({ more: false });
    expect((await placementOf(db, type)).rev).toBe(rev);
  }, 60_000);

  it('a cancelled type keeps the time of its cancel, and flagDecision leaves it alone', async () => {
    const { db, type, ctx } = await onItsWay('ready');
    // Planned for a request that was made before the cancel.
    const requestedAt = new Date(ASKED.getTime() - DAY);
    await setPlacement(
      db,
      type,
      'progress = progress || $2::jsonb',
      JSON.stringify({ answered: answersOf({ requestedAt }) }),
    );
    await runStage(ctx, (c) => cancelMove(c, ASKED));
    const { withdrawn, answered } = (await placementOf(db, type)).progress;
    expect(withdrawn).toEqual({ code: null, at: ASKED.toISOString() });
    expect(answered).toEqual({
      ...answersOf({ requestedAt }),
      cancelAt: ASKED.toISOString(),
    });
    const input = { ...large, hasTable: true, withdrawn, requestedAt };
    expect(flagDecision(input)).toEqual({ do: 'nothing' });
    expect(flagDecision({ ...input, requestedAt: AFTER })).toEqual({ do: 'plan' });

    // Planned anew, the cancel that was acted on does not end the new move; a later one does.
    await forceState(db, type, 'created');
    expect(await cancelMove(ctx, ASKED)).toEqual({ more: false });
    expect((await placementOf(db, type)).state).toBe('created');
    await cancelMove(ctx, AFTER);
    expect((await placementOf(db, type)).state).toBe('cancelled');
  }, 60_000);

  it('cancel comes too late in the window and after', async () => {
    const { db, type, table, ctx } = await onItsWay('switching');
    for (const state of ['switching', 'moved', 'reverting']) {
      if (state !== 'switching') await forceState(db, type, state);
      const all = async () => [
        await placementOf(db, type),
        await rawRows(db, type, table),
        await rawRows(db, type, SHARED),
        await notesOf(db, type),
        await tracesOf(db, type),
      ];
      const before = await all();
      expect(await cancelMove(ctx, ASKED), state).toEqual({ more: false, tooLate: true });
      expect(await cancelMove(ctx, ASKED, 'unknown_type')).toEqual({ more: false, tooLate: true });
      expect(await all(), state).toEqual(before);
    }
  }, 60_000);

  it('a cancel given while the window is open acts when the window goes back', async () => {
    const { db, type, table, ctx } = await onItsWay('switching');
    const requests = { cancelRequestedAt: ASKED };
    expect(await cancelMove(ctx, ASKED)).toMatchObject({ tooLate: true });
    // The run of the window died: the next one puts the type back.
    expect(await resetStaleWindow(ctx)).toBe(true);
    expect((await placementOf(db, type)).state).toBe('ready');
    expect(await workOf(db, type, requests)).toEqual({ work: true });
    expect(await cancelMove(ctx, ASKED)).toEqual({ more: false });
    expect((await placementOf(db, type)).state).toBe('cancelled');
    expect(await rawRows(db, type, table)).toEqual([]);
    expect(await workOf(db, type, requests)).toEqual({ work: false });
  }, 60_000);

  it('a cancel stopped while it empties is seen as work and ends empty', async () => {
    const db = await newTenant();
    const type = wideType(200);
    await seed(db, type, named(type, 300));
    const table = await planTable(db, type);
    const ctx = contextOf(db, type);
    await copyWhole(ctx);
    // One batch of 125 rows fits.
    expect(await cancelMove({ ...ctx, budget: looks(1) }, ASKED)).toEqual({ more: true });
    expect(await rawRows(db, type, table)).toHaveLength(175);
    expect(await placementOf(db, type)).toMatchObject({
      state: 'cancelled',
      progress: { emptying: true, answered: { cancelAt: ASKED.toISOString() } },
    });
    // The request is answered, and the work is seen all the same.
    expect(await workOf(db, type, { cancelRequestedAt: ASKED })).toEqual({ work: true });
    await runStage({ ...ctx, budget: NO_LIMIT }, (c) => cancelMove(c, ASKED));
    expect(await rawRows(db, type, table)).toEqual([]);
    expect(await workOf(db, type)).toEqual({ work: false });
  }, 60_000);

  it('in a tenant that is not split a cancel works and empties, and no other stage does', async () => {
    const { db, type, table, ctx } = await onItsWay('failed');
    const flagged = itemType();
    await write(db, (tx) =>
      tx.query(
        `insert into tenant.record_type_placements (tenant_id, type_id, state)
         values ($1::uuid, $2::uuid, 'flagged')`,
        [tx.tenantId, flagged.id],
      ),
    );
    await setRecordStorage(db.tenantId, 'legacy');
    const refused = { code: 'MOVE_NOT_SPLIT' };
    const before = await placementOf(db, type);
    await expect(retryMove(ctx, ASKED, null)).rejects.toMatchObject(refused);
    for (const stage of [startCopy, copySlice, catchUpSlice, cleanMoved]) {
      await expect(stage(ctx)).rejects.toMatchObject(refused);
    }
    expect(await placementOf(db, type)).toEqual(before);
    expect(await rawRows(db, type, table)).toHaveLength(3);

    await runStage(ctx, (c) => cancelMove(c, ASKED));
    expect(await placementOf(db, type)).toMatchObject({
      state: 'cancelled',
      progress: { emptying: false },
    });
    expect(await rawRows(db, type, table)).toEqual([]);
    expect(await notesOf(db, type)).toEqual([]);
    expect(await cancelMove(contextOf(db, flagged), ASKED)).toEqual({ more: false });
    expect((await placementOf(db, flagged)).progress.withdrawn?.at).toBe(ASKED.toISOString());
  }, 60_000);
});

// ---------- the retry ----------

describe('the retry', () => {
  it('retry starts from an empty table and moves', async () => {
    const { db, type, table, ctx } = await onItsWay('copying', 5);
    // Gone while nobody notes it: only the emptying takes it out of the table.
    await setPlacement(
      db,
      type,
      `state = 'failed', failed_windows = 3, last_error = '{"code":"check_failed"}'`,
    );
    const [first] = await rawRows(db, type, SHARED);
    await purge(db, type, first?.id as string);

    expect(await retryMove(ctx, ASKED, null)).toEqual({ more: false });
    const created = await placementOf(db, type);
    expect(created).toMatchObject({ state: 'created', failed_windows: 0, last_error: null });
    expect(created.progress).toEqual({
      copied: 0,
      total: 0,
      copiedSeq: '0',
      verifiedSeq: '0',
      answered: { confirmedAt: new Date(0).toISOString(), retryAt: ASKED.toISOString() },
    });
    await runStage(ctx, startCopy);
    expect(await rawRows(db, type, table)).toEqual([]);
    expect(await notesOf(db, type)).toEqual([]);
    await moveWhole(ctx);
    expect((await placementOf(db, type)).state).toBe('moved');
    await expectSame(db, type, table, 5);
  }, 120_000);

  it('a retry leaves an open cancel open and needs a new confirmation', async () => {
    const { db, type, ctx } = await onItsWay('failed');
    const confirmedAt = new Date(ASKED.getTime() - 1);
    const cancelRequestedAt = AFTER;
    await retryMove(ctx, ASKED, confirmedAt);
    const { state, progress } = await placementOf(db, type);
    expect(state).toBe('created');
    expect(progress.answered).toEqual({
      retryAt: ASKED.toISOString(),
      confirmedAt: confirmedAt.toISOString(),
    });
    // The same request does not act twice.
    await setState(db, type, 'copying');
    await setState(db, type, 'failed');
    const requests = { retryRequestedAt: ASKED, confirmedAt };
    expect(await workOf(db, type, requests)).toEqual({ work: false });
    await retryMove(ctx, ASKED, confirmedAt);
    expect((await placementOf(db, type)).state).toBe('failed');

    const window = {
      readyAt: new Date(ASKED.getTime() - DAY),
      answeredConfirmedAt: progress.answered.confirmedAt,
      autoSwitch: false,
      hour: 0,
      quietFrom: 0,
      quietTo: 0,
    };
    expect(mayOpenWindow({ ...window, confirmedAt })).toBe(false);
    expect(mayOpenWindow({ ...window, confirmedAt: AFTER })).toBe(true);

    expect(await workOf(db, type, { ...requests, cancelRequestedAt })).toEqual({ work: true });
    await cancelMove(ctx, cancelRequestedAt);
    expect((await placementOf(db, type)).state).toBe('cancelled');
  }, 60_000);
});

// ---------- the cleaning ----------

/** What a moved type has left in the shared tables, by count. */
const leftOf = (db: TenantDb, type: RecordTypeDef) =>
  asMigrator(db, async (c) => {
    const n = async (table: string) => {
      const [row] = await c.query<{ n: number }>(
        `select count(*)::int as n from tenant.${table}
          where tenant_id = $1::uuid and type_id = $2::uuid`,
        [db.tenantId, type.id],
      );
      return row?.n;
    };
    return {
      records: await n(SHARED),
      entries: await n('record_index_v2'),
      fields: await n('record_index_fields'),
      notes: await n('record_type_move_dirty'),
    };
  });
const NOTHING = { records: 0, entries: 0, fields: 0, notes: 0 };

const MOVED_AT = new Date('2026-03-01T00:00:00.000Z');
const LATER = new Date(MOVED_AT.getTime() + 8 * DAY);

/** A type of `n` records that moved at `MOVED_AT`, with its entries, state row and notes left behind. */
async function movedBefore(db: TenantDb, n: number, type = itemType(), at = LATER) {
  const rows = await seed(db, type, named(type, n, 'name'));
  await fillIndex(db, { types: [type] });
  const table = await moveType(db, type, { empty: false });
  await write(db, (tx) =>
    tx.query(
      `insert into tenant.record_type_move_dirty (tenant_id, type_id, id)
       select $1::uuid, $2::uuid, gen_random_uuid() from generate_series(1, 3)`,
      [tx.tenantId, type.id],
    ),
  );
  await setPlacement(db, type, 'moved_at = $2::timestamptz', MOVED_AT.toISOString());
  expect(await leftOf(db, type)).toEqual({ records: n, entries: n, fields: 1, notes: 3 });
  return { db, type, table, rows, ctx: contextOf(db, type, { now: () => at }) };
}

describe('the cleaning', () => {
  it('cleaning waits seven days', async () => {
    const { db, type, ctx } = await movedBefore(await newTenant(), 3);
    const before = [await placementOf(db, type), await leftOf(db, type), await tracesOf(db, type)];
    const at = (ms: number) => ({ ...ctx, now: () => new Date(MOVED_AT.getTime() + ms) });
    expect(await cleanMoved(at(7 * DAY))).toEqual({ more: false });
    expect([await placementOf(db, type), await leftOf(db, type), await tracesOf(db, type)]).toEqual(
      before,
    );
    expect(await cleanMoved(at(7 * DAY + 1))).toEqual({ more: false });
    expect(await leftOf(db, type)).toEqual(NOTHING);
    const { cleaned_at } = await kept(db, type);
    expect(Date.parse(cleaned_at as string)).toBe(MOVED_AT.getTime() + 7 * DAY + 1);
    // Once.
    const { rev } = await placementOf(db, type);
    expect(await cleanMoved(ctx)).toEqual({ more: false });
    expect((await placementOf(db, type)).rev).toBe(rev);
    // Only a moved type, however long ago: a move back meets no cleaning.
    const back = await movedBefore(db, 2);
    await setState(db, back.type, 'reverting');
    const left = await leftOf(db, back.type);
    expect(await cleanMoved(back.ctx)).toEqual({ more: false });
    expect(await leftOf(db, back.type)).toEqual(left);
  }, 60_000);

  it('cleaning deletes the shared rows, the entries and the notes of that type alone', async () => {
    const db = await newTenant();
    const { type, table, ctx } = await movedBefore(db, 4_500);
    const second = await movedBefore(db, 4);
    // Another workspace with the very same type, and a type that never moved.
    const other = await movedBefore(await newTenant(), 5, type);
    const plain = itemType();
    await seed(db, plain, named(plain, 6, 'name'));
    await fillIndex(db, { types: [plain] });
    const rest = async () => [
      await leftOf(db, second.type),
      await leftOf(other.db, type),
      await leftOf(db, plain),
      await placementOf(db, second.type),
      await placementOf(other.db, type),
      await rawRows(db, second.type, second.table),
    ];
    const before = await rest();
    const own = await rawRows(db, type, table);

    expect(await cleanMoved(ctx)).toEqual({ more: false });
    expect(await leftOf(db, type)).toEqual(NOTHING);
    expect(await rest()).toEqual(before);
    // The served table is not touched.
    expect(await rawRows(db, type, table)).toEqual(own);
    const { progress, last_error } = await placementOf(db, type);
    expect(last_error).toBeNull();
    for (const member of ['stage', 'cleanCursor', 'cleanStoppedAt']) {
      expect(progress).not.toHaveProperty(member);
    }
    const details = (await tracesOf(db, type)).audit
      .filter((a) => a.action === 'recordTypeMoves.clean')
      .map(({ detail: { typeId, state, ...counts } }) => counts);
    expect(details).toEqual([
      { proven: 4_500 },
      {},
      { cleaned: 2_000 },
      { cleaned: 2_000 },
      { cleaned: 500 },
      { fields: 1, entries: 2_000, notes: 3 },
      { fields: 0, entries: 2_000, notes: 0 },
      { fields: 0, entries: 500, notes: 0 },
      { fields: 0, entries: 0, notes: 0 },
    ]);
  }, 120_000);

  it('a shared row the table does not hold stops the cleaning', async () => {
    const db = await newTenant();
    const { type, table, rows, ctx } = await movedBefore(db, 2_100);
    const ids = rows.map((r) => r.id).sort();
    const lost = ids.at(-1) as string;
    const inTable = (sql: string, ...params: unknown[]) =>
      asMigrator(db, (c) => c.query(sql.replaceAll('$table', `tenant."${table}"`), params));
    const stops = async (recordId: string, records = 2_100) => {
      const { audit } = await tracesOf(db, type);
      expect(await cleanMoved(ctx)).toEqual({ more: false });
      expect((await leftOf(db, type)).records).toBe(records);
      expect(await placementOf(db, type)).toMatchObject({
        state: 'moved',
        last_error: { code: 'check_failed', recordId },
        progress: { cleanStoppedAt: LATER.toISOString() },
      });
      expect((await kept(db, type)).cleaned_at).toBeNull();
      const now = (await tracesOf(db, type)).audit;
      expect(now.length).toBeGreaterThan(audit.length);
      expect(JSON.stringify(now)).not.toContain(recordId);
    };
    // The last of all is an older version: nothing of the batch before it is deleted either.
    const version = 'update $table set version = $2 where id = $1::uuid';
    await rawVersion(db, lost, 5);
    await stops(lost);
    // Not there at all.
    await inTable(version, lost, 9);
    const [gone] = await asMigrator(db, (c) =>
      c.query<{ row: unknown }>(
        `delete from tenant."${table}" t where t.id = $1::uuid returning to_jsonb(t) as row`,
        [ids[7]],
      ),
    );
    await stops(ids[7] as string);
    await inTable(
      'insert into $table select (jsonb_populate_record(null::$table, $1::jsonb)).*',
      JSON.stringify(gone?.row),
    );

    // Lost after the proof, before its batch: that batch stays whole, the one before is gone.
    expect(await cleanMoved({ ...ctx, budget: looks(3) })).toEqual({ more: true });
    expect((await leftOf(db, type)).records).toBe(100);
    expect((await placementOf(db, type)).last_error).toBeNull();
    await inTable(version, lost, 4);
    await stops(lost, 100);
    // A higher version is right: a restore raises the served rows alone.
    await inTable(version, lost, 6);
    expect(await cleanMoved(ctx)).toEqual({ more: false });
    expect(await leftOf(db, type)).toEqual(NOTHING);
    expect(await placementOf(db, type)).toMatchObject({ last_error: null });
  }, 120_000);

  it('stopped at any batch, cleaning and cancel resume', async () => {
    const db = await newTenant();
    const { type, table, ctx } = await movedBefore(db, 2_100);
    const own = await rawRows(db, type, table);
    const cleaning = dying(db);
    // Every change is killed before and after, and once more the look that finds the end.
    expect(await untilDone(() => cleanMoved({ ...ctx, commit: cleaning.commit }))).toBe(15);
    expect(cleaning.changes()).toBe(7);
    expect(await leftOf(db, type)).toEqual(NOTHING);
    expect(await rawRows(db, type, table)).toEqual(own);
    expect((await kept(db, type)).cleaned_at).not.toBeNull();

    const wide = wideType(200);
    await seed(db, wide, named(wide, 300));
    const wideTable = await planTable(db, wide);
    await copyWhole(contextOf(db, wide));
    const shared = await rawRows(db, wide, SHARED);
    const cancel = dying(db);
    const dies = contextOf(db, wide, { commit: cancel.commit });
    await untilDone(() => cancelMove(dies, ASKED));
    // The state, three batches, the end.
    expect(cancel.changes()).toBeGreaterThanOrEqual(5);
    expect(await rawRows(db, wide, wideTable)).toEqual([]);
    expect(await rawRows(db, wide, SHARED)).toEqual(shared);
    expect(await placementOf(db, wide)).toMatchObject({
      state: 'cancelled',
      progress: { emptying: false },
    });
  }, 120_000);

  it('after the cleaning the records answer as before', async () => {
    const db = await newTenant();
    const type = sampleWith([], ['text', 'number']);
    const ids = orderedIds(60);
    const values = (i: number) =>
      vals(type, {
        text: `name ${i % 7}`,
        long_text: `long ${i}`,
        number: i / 4,
        money: { amount: i, currency: 'EUR' },
        date: '2026-02-28',
        boolean: i % 2 === 0,
        multi_choice: ['red'],
        reference: newId(),
      });
    await insertRawRecords(
      db,
      type.id,
      ids.map((id, i) => ({
        values: values(i),
        opts: { id, ...(i % 9 === 0 ? { deletedAt: '2026-01-05T00:00:00.000Z' } : {}) },
      })),
      { types: [type] },
    );
    await fillIndex(db, { types: [type] });
    await moveType(db, type, { empty: false });
    await setPlacement(db, type, 'moved_at = $2::timestamptz', MOVED_AT.toISOString());
    const store = storeOf(db, [type]);
    const [text, number] = [fid(type, 'text'), fid(type, 'number')];
    const answers = async () => ({
      each: await Promise.all(ids.map((id) => store.get(type.id, id))),
      equal: await store.list({ typeId: type.id, filter: expr(cmp('eq', text, 'name 3')) }),
      sorted: await store.list({
        typeId: type.id,
        filter: expr(cmp('gte', number, 5)),
        sort: [{ field: number, dir: 'desc' }],
      }),
      totals: await store.totals({
        typeId: type.id,
        measures: [{ fn: 'count' }, { fn: 'sum', field: number }],
      }),
    });
    const before = await answers();
    expect(before.equal.rows.length).toBeGreaterThan(0);
    expect(await cleanMoved(contextOf(db, type, { now: () => LATER }))).toEqual({ more: false });
    expect(await leftOf(db, type)).toEqual(NOTHING);
    expect(await answers()).toEqual(before);
    // And they are saved on.
    const id = ids[1] as string;
    const saved = await store.update(type.id, id, {
      expectedVersion: 1,
      values: vals(type, { text: 'new' }),
    });
    expect(await store.get(type.id, id)).toEqual(saved);
    await store.remove(type.id, id, { expectedVersion: 2 });
    expect(await store.get(type.id, id)).toBeNull();
    expect((await leftOf(db, type)).records).toBe(0);
  }, 60_000);

  it('a type that was cleaned, moved back and moves again is cleaned again', async () => {
    const { db, type, table, ctx } = await movedBefore(await newTenant(), 3);
    expect(await cleanMoved(ctx)).toEqual({ more: false });
    expect((await kept(db, type)).cleaned_at).not.toBeNull();
    // The way back leaves the times of the placement as they are; its records are shared ones again.
    await forceState(db, type, 'created');
    await seed(db, type, named(type, 2, 'name'));
    const { db: own, type: same, actor, budget } = ctx;
    await moveWhole({ db: own, type: same, actor, budget });
    expect((await kept(db, type)).cleaned_at).toBeNull();
    const { moved_at } = await placementOf(db, type);
    expect(Date.parse(moved_at as string)).toBeGreaterThan(LATER.getTime());
    expect((await leftOf(db, type)).records).toBe(2);

    const after = new Date(Date.parse(moved_at as string) + 8 * DAY);
    expect(await cleanMoved({ ...ctx, now: () => after })).toEqual({ more: false });
    expect(await leftOf(db, type)).toEqual(NOTHING);
    expect(await rawRows(db, type, table)).toHaveLength(2);
    expect((await kept(db, type)).cleaned_at).not.toBeNull();
  }, 120_000);

  it('a batch of the index entries is found by its keys, however many are left', async () => {
    const db = await newTenant();
    const { ctx } = await movedBefore(db, 2_100);
    const plans: string[] = [];
    const commit: MoveContext['commit'] = (change) =>
      commitChange(db, {
        ...change,
        apply: (tx) =>
          change.apply({
            ...tx,
            query: async <T extends Record<string, unknown>>(text: string, params?: unknown[]) => {
              if (text.startsWith('delete from tenant.record_index_v2')) {
                // All test files share the parts of the table: a small one would be read whole.
                await tx.query(`select set_config('enable_seqscan', 'off', true)`);
                const lines = await tx.query<Record<string, string>>(`explain ${text}`, params);
                plans.push(lines.map((l) => Object.values(l)[0]).join('\n'));
              }
              return tx.query<T>(text, params);
            },
          }),
      });
    expect(await cleanMoved({ ...ctx, commit })).toEqual({ more: false });
    expect(plans.length).toBeGreaterThan(1);
    for (const plan of plans) expect(plan).toMatch(/Index Cond: .*ROW\(.*record_id.* <= ROW\(/);
  }, 60_000);

  it('the cleaning and a move back never meet', async () => {
    const { db, type, ctx } = await movedBefore(await newTenant(), 3);
    const key = `hashtextextended('erp.records:' || $1::uuid::text, 0)`;
    await withConn(
      'migrator',
      'tenant',
      async (c) => {
        // The move back holds the records lock of the tenant alone; the cleaning waits for it.
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [db.tenantId]);
        await c.query(`select pg_advisory_xact_lock(${key})`, [db.tenantId]);
        const run = cleanMoved(ctx);
        await new Promise((r) => setTimeout(r, 300));
        await c.query(
          `update tenant.record_type_placements set state = 'reverting' where type_id = $1::uuid`,
          [type.id],
        );
        await c.query('commit');
        expect(await run).toEqual({ more: false });
      },
      movedEnv(),
    );
    expect(await leftOf(db, type)).toEqual({ records: 3, entries: 3, fields: 1, notes: 3 });
    expect((await placementOf(db, type)).state).toBe('reverting');
  }, 60_000);
});

/** Gives the row in the shared table another version, which the guard refuses once a type has moved. */
async function rawVersion(db: TenantDb, id: string, version: number): Promise<void> {
  await asMigrator(db, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('erp.type_move_restore', '1', true)`);
    await c.query('update tenant.records_v2 set version = $2 where id = $1::uuid', [id, version]);
    await c.query('commit');
  });
}
