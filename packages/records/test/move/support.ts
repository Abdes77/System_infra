// Tenants on the local target `moved` with a json type whose records are in a generated table of its
// own (docs/contracts/records.md §1.10; docs/design/part-33.md 2.9). Importing this file points the process
// environment at `moved`, because `getTenantDb`, `commitChange` and the record store read nothing
// else: a file that imports it never uses `test` too (the rule of packages/db/test/generated/support.ts).
//
// The table is made by the product's own phase (`applyGeneratedMigrations`) from a plan row, the rows
// go over with the product's own copy (`copyAfter`), and the states are set as the migrator, one
// allowed transition after the other. The window and its checks are later steps.
import {
  type Change,
  commitChange,
  type DbTarget,
  getTenantDb,
  type SqlRunner,
  type TenantDb,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { withConn } from '@erp/db/testing';
import { afterAll, expect } from 'vitest';
import { type Env, localDbEnv } from '../../../db/src/env.ts';
import {
  type ApplyGeneratedOptions,
  type ApplyGeneratedResult,
  applyGeneratedMigrations,
} from '../../../db/src/generated/apply.ts';
import { fieldColumn } from '../../../db/src/generated/plan.ts';
import {
  asMovedTenant,
  deleteMovedRows,
  deleteMovedTenants,
  dropGeneratedTables,
  ensureMoved,
  movedEnv,
  movedTenant,
  type ScratchTenantDatabase,
  seedPlanned,
  underGeneratedLock,
} from '../../../db/test/generated/support.ts';
import { formulaHash, plansOf } from '../../src/formula/server.ts';
import {
  type AccessPolicy,
  type AccessRule,
  catchUpSlice,
  checkSlice,
  copySlice,
  countSlice,
  createRecordStore,
  type Expr,
  ensureRecordIndexFields,
  type FieldDef,
  type FieldTypeKey,
  fillRecordIndex,
  finishCheck,
  type MoveContext,
  type MoveOutcome,
  type MoveSlice,
  type RecordStore,
  type RecordStoreDeps,
  type RecordTypeDef,
  runWindow,
  type SchemaView,
  startCheck,
  startCopy,
  type TypePolicy,
  type Values,
} from '../../src/index.ts';
import { columnsOf } from '../../src/move/columns.ts';
import { batchFor } from '../../src/move/engine.ts';
import { type MoveProgress, progressOf } from '../../src/move/progress.ts';
import { copyAfter, countRows, differingIds, digestRange, movePair } from '../../src/move/sql.ts';
import { systemPolicy } from '../../src/system.ts';
import { insertRawRecords, sampleSchema } from '../../src/testing.ts';
import { orderedIds, write } from './sql-support.ts';

// First out with the further tenant databases of a run on `split`: `moved` has one.
for (const name of Object.keys(localDbEnv('split'))) delete process.env[name];
Object.assign(process.env, localDbEnv('moved'));

// ---------- tenants ----------

const tenants: string[] = [];
const tables: string[] = [];
let ready: Promise<void> | undefined;

/** To be called once by a test file: purges its tenants and drops its tables after the last test. */
export function cleanUpAfterAll(): void {
  afterAll(async () => {
    for (const id of tenants) {
      // Under the lock of the phase: a purge walks every table of the schema.
      await withConn(
        'admin',
        'tenant',
        (c) =>
          underGeneratedLock(c, () => c.query('select tenant_fn.purge_tenant($1::uuid)', [id])),
        movedEnv(),
      );
    }
    await dropGeneratedTables(tables);
    await deleteMovedRows(tenants);
    await deleteMovedTenants(tenants);
  }, 120_000);
}

/** The tenants in a scratch database, which goes whole with its tenants. */
const homes = new Map<string, ScratchTenantDatabase>();
const homeOf = (db: TenantDb): { target: DbTarget; env: Env } =>
  homes.get(db.tenantId) ?? { target: 'tenant', env: movedEnv() };

/**
 * A tenant of its own, in the split layout whatever the layout of the run: on `moved`, or in a
 * scratch database that the test file made and drops.
 */
export async function newTenant(scratch?: ScratchTenantDatabase): Promise<TenantDb> {
  ready ??= ensureMoved();
  await ready;
  const id = await movedTenant(scratch?.id);
  if (scratch) {
    homes.set(id, scratch);
    Object.assign(process.env, scratch.env);
  } else tenants.push(id);
  await setRecordStorage(id, 'split');
  return getTenantDb(id);
}

/** Runs `fn` as the migrator with the tenant set. */
export const asMigrator = <T>(db: TenantDb, fn: (c: SqlRunner) => Promise<T>): Promise<T> =>
  asMovedTenant(db.tenantId, fn, homeOf(db).target, homeOf(db).env);

// ---------- the move ----------

/**
 * Gives the type its generated table; `leaveOut` are fields that get no column. The table's name.
 * `schema` is needed when a formula of the type reads records of another type.
 */
export async function planTable(
  db: TenantDb,
  type: RecordTypeDef,
  leaveOut: readonly string[] = [],
  schema: SchemaView = { types: [type] },
): Promise<string> {
  const columns = columnsOf(type, schema).filter((c) => !leaveOut.includes(c.fieldId));
  const { target, env } = homeOf(db);
  const plan = { v: 1 as const, typeId: type.id, columns };
  const table = await seedPlanned(db.tenantId, plan, target, env);
  if (!homes.has(db.tenantId)) tables.push(table);
  const made = await runPhase(db);
  if (made.failed.length > 0) throw new Error(`no table: ${JSON.stringify(made.failed)}`);
  return table;
}

/** The generated phase for the tenant alone. */
export const runPhase = (
  db: TenantDb,
  over: ApplyGeneratedOptions = {},
): Promise<ApplyGeneratedResult> =>
  applyGeneratedMigrations({
    env: homeOf(db).env,
    tenantIds: [db.tenantId],
    log: () => {},
    retryPauseMs: 50,
    ...over,
  });

/**
 * One commit that waits for the log, then a read of the tenant's generated tables. The local server
 * commits without waiting, and a vacuum takes no row for visible to all whose commit is not in the
 * log yet; this one brings those before it too. PostgreSQL knows that place in the log for 32
 * transactions together, so a later one that did not wait can hide the rows again: the read notes
 * on each row that it is committed, and the vacuum believes that.
 */
export const flushCommits = (db: TenantDb): Promise<unknown> =>
  asMigrator(db, async (c) => {
    await c.query('set synchronous_commit = on');
    await c.query(`select pg_logical_emit_message(true, 'test', 'flush')`);
    const own = await c.query<{ table: string }>(
      `select p.table_name as "table" from tenant.record_type_placements p
        where p.table_name is not null`,
    );
    for (const { table } of own) await c.query(`select count(*) from tenant."${table}"`);
  });

/**
 * Brings a type that was checked whole to `ready`: the phase, which vacuums its table, and
 * `finishCheck` in turn. More than once where an open transaction of another test file keeps rows
 * from being marked; at most 60 s.
 */
export async function untilReady(ctx: MoveContext): Promise<void> {
  const end = Date.now() + 60_000;
  for (;;) {
    await flushCommits(ctx.db);
    const { failed } = await runPhase(ctx.db);
    if (failed.length > 0) throw new Error(`the phase failed: ${JSON.stringify(failed)}`);
    await finishCheck(ctx);
    const { state, progress } = await placementOf(ctx.db, ctx.type);
    if (state === 'ready') return;
    if (state !== 'copying' || Date.now() > end) {
      throw new Error(`not ready: ${state} ${JSON.stringify(progress)}`);
    }
    await new Promise((r) => setTimeout(r, 250));
  }
}

/** Sets the state of the placement, as the migrator. */
export const setState = (db: TenantDb, type: RecordTypeDef, state: string): Promise<unknown> =>
  asMigrator(db, (c) =>
    c.query('update tenant.record_type_placements set state = $2 where type_id = $1::uuid', [
      type.id,
      state,
    ]),
  );

/**
 * Puts the placement into `state` whatever it was, which no transition allows: the row is taken out
 * and written again as it was, in one transaction.
 */
export const forceState = (db: TenantDb, type: RecordTypeDef, state: string): Promise<unknown> =>
  asMigrator(db, async (c) => {
    await c.query('begin');
    const [row] = await c.query<{ row: unknown }>(
      `delete from tenant.record_type_placements p where p.type_id = $1::uuid returning to_jsonb(p) as row`,
      [type.id],
    );
    await c.query(
      `insert into tenant.record_type_placements
       select (jsonb_populate_record(null::tenant.record_type_placements,
         $1::jsonb || jsonb_build_object('state', $2::text, 'rev', ($1::jsonb->>'rev')::bigint + 1))).*`,
      [JSON.stringify(row?.row), state],
    );
    await c.query('commit');
  });

/** The configured type as the type of its table, as the copy needs it before the type is moved. */
export const targetOf = (
  type: RecordTypeDef,
  table: string,
  leaveOut: readonly string[] = [],
  schema: SchemaView = { types: [type] },
) => {
  const planned = new Set(
    columnsOf(type, schema)
      .map((c) => c.fieldId)
      .filter((id) => !leaveOut.includes(id)),
  );
  return {
    ...type,
    storage: 'table' as const,
    table,
    fields: type.fields.map((f) => (planned.has(f.id) ? { ...f, column: fieldColumn(f.id) } : f)),
  };
};

/**
 * Moves the type: its table, the rows, the states up to `moved`. With `empty` the rows left in the
 * shared table are deleted, so a read that misses the type's own table finds nothing.
 */
export async function moveType(
  db: TenantDb,
  type: RecordTypeDef,
  options: {
    leaveOut?: readonly string[];
    empty?: boolean;
    until?: string;
    schema?: SchemaView;
  } = {},
): Promise<string> {
  const { leaveOut = [], empty = true, until = 'moved', schema } = options;
  const table = await planTable(db, type, leaveOut, schema);
  for (const state of ['copying', 'ready', 'switching', 'moved']) {
    await setState(db, type, state);
    if (state === 'copying') await copyAll(db, type, targetOf(type, table, leaveOut, schema));
    if (state === until) break;
  }
  if (empty && until === 'moved') await emptyShared(db, type);
  return table;
}

async function copyAll(db: TenantDb, source: RecordTypeDef, target: RecordTypeDef): Promise<void> {
  let after: string | null = null;
  for (;;) {
    const from: string | null = after;
    const ids: string[] = await write(db, async (tx) =>
      copyAfter(tx, await movePair(tx, source, target), from, 500),
    );
    const last = ids.at(-1);
    if (last === undefined) return;
    after = last;
  }
}

/** Deletes the rows of the type in the shared table, as the cleaning does days after a move. */
export const emptyShared = (db: TenantDb, type: RecordTypeDef): Promise<unknown> =>
  asMigrator(db, (c) =>
    c.query('delete from tenant.records_v2 where tenant_id = $1::uuid and type_id = $2::uuid', [
      db.tenantId,
      type.id,
    ]),
  );

/** Every row of the type in a table, whole, by id: read without the code under test. */
export const rawRows = (
  db: TenantDb,
  type: RecordTypeDef,
  table: string,
): Promise<Record<string, unknown>[]> =>
  asMigrator(db, async (c) =>
    (
      await c.query<{ row: Record<string, unknown> }>(
        `select to_jsonb(r) as row from tenant."${table}" r
          where r.tenant_id = $1::uuid and r.type_id = $2::uuid order by r.id`,
        [db.tenantId, type.id],
      )
    ).map((r) => r.row),
  );
/** The shared table of the split layout. */
export const SHARED = 'records_v2';

// ---------- the stages ----------

/** A budget that never ends. */
export const NO_LIMIT = { remainingMs: () => 60_000, expired: () => false };

/** What a stage of the move of `type` gets. */
export const contextOf = (
  db: TenantDb,
  type: RecordTypeDef,
  over: Partial<MoveContext> = {},
): MoveContext => ({
  db,
  type,
  actor: { userId: null, staffId: null, requestId: 'test.move' },
  budget: NO_LIMIT,
  ...over,
});

export interface Placement {
  state: string;
  rev: string;
  progress: MoveProgress;
  last_error: unknown;
  copy_started_at: string | null;
  ready_at: string | null;
  failed_windows: number;
  switch_started_at: string | null;
  moved_at: string | null;
}
/** The placement of the type, read as the migrator. */
export const placementOf = (db: TenantDb, type: RecordTypeDef): Promise<Placement> =>
  asMigrator(db, async (c) => {
    const [row] = await c.query<Omit<Placement, 'progress'> & { progress: unknown }>(
      `select state, rev::text as rev, progress, last_error, copy_started_at::text as copy_started_at,
              ready_at::text as ready_at, failed_windows,
              switch_started_at::text as switch_started_at, moved_at::text as moved_at
         from tenant.record_type_placements where type_id = $1::uuid`,
      [type.id],
    );
    if (!row) throw new Error('no placement');
    return { ...row, progress: progressOf(row.progress) };
  });

/** The notes of the type, in the order of their numbers. */
export const notesOf = (
  db: TenantDb,
  type: RecordTypeDef,
): Promise<{ seq: string; id: string }[]> =>
  asMigrator(db, (c) =>
    c.query<{ seq: string; id: string }>(
      `select seq::text as seq, id::text as id from tenant.record_type_move_dirty d
        where d.type_id = $1::uuid order by d.seq`,
      [type.id],
    ),
  );

export interface Trace {
  action: string;
  object_id: string;
  detail: Record<string, unknown>;
}
/** The audit rows of the move of the type in the order they were written, and its events. */
export const tracesOf = (
  db: TenantDb,
  type: RecordTypeDef,
): Promise<{ audit: Trace[]; events: { topic: string; payload: Record<string, unknown> }[] }> =>
  asMigrator(db, async (c) => ({
    audit: await c.query<Trace & Record<string, unknown>>(
      `select a.action, a.object_id, a.detail from (
         select * from tenant.audit_log union all select * from tenant.audit_log_v2) a
        where a.object_kind = 'record_type_move' and a.object_id = $1::text order by a.id`,
      [type.id],
    ),
    events: await c.query<{ topic: string; payload: Record<string, unknown> }>(
      `select o.topic, o.payload from (
         select * from tenant.outbox union all select * from tenant.outbox_v2) o
        where o.topic like 'recordTypeMoves.%' and o.payload->>'typeId' = $1::text order by o.id`,
      [type.id],
    ),
  }));

// ---------- running and comparing ----------

/** Calls a stage until it has no work left; how often it was called. */
export async function runStage(
  ctx: MoveContext,
  stage: (ctx: MoveContext) => Promise<MoveSlice>,
): Promise<number> {
  for (let calls = 1; ; calls += 1) {
    if (!(await stage(ctx)).more) return calls;
    if (calls > 500) throw new Error('the stage does not end');
  }
}
export async function copyWhole(ctx: MoveContext): Promise<void> {
  for (const stage of [startCopy, copySlice, catchUpSlice]) await runStage(ctx, stage);
}

/** Takes a `created` type through every stage to `moved`, as the jobs do; at most 60 s for the window. */
export async function moveWhole(ctx: MoveContext): Promise<void> {
  await copyWhole(ctx);
  for (const stage of [startCheck, checkSlice]) await runStage(ctx, stage);
  await untilReady(ctx);
  await openWindow(ctx);
}
/** The window of a `ready` type, again while the table waits for its vacuum or a fence for a lock. */
export async function openWindow(ctx: MoveContext): Promise<void> {
  const end = Date.now() + 60_000;
  for (;;) {
    await runStage(ctx, countSlice);
    const { outcome, reason } = await runWindow(ctx, { remainingMs: () => 20_000 });
    if (outcome === 'moved') return;
    if (outcome !== 'not_ready' || Date.now() > end) throw new Error(`${outcome}: ${reason}`);
    await flushCommits(ctx.db);
    await runPhase(ctx.db);
  }
}

/** What differs between the two tables, by the checksums of the full check, and the rows of each. */
export async function compared(db: TenantDb, type: RecordTypeDef, table: string) {
  const limit = batchFor(type.fields.length, 2_000);
  const seen = { differing: [] as string[], sameSums: true };
  for (let after: string | null = null; ; ) {
    const from: string | null = after;
    const range = await db.read(async (tx) => {
      const pair = await movePair(tx, type, targetOf(type, table));
      seen.differing.push(...(await differingIds(tx, pair, from, limit)));
      return digestRange(tx, pair, from, limit);
    });
    seen.sameSums &&= range.source.sum === range.target.sum;
    if (range.last === null) break;
    after = range.last;
  }
  return db.read(async (tx) => {
    const pair = await movePair(tx, type, targetOf(type, table));
    return {
      ...seen,
      source: await countRows(tx, pair, 'source'),
      target: await countRows(tx, pair, 'target'),
    };
  });
}
export async function expectSame(db: TenantDb, type: RecordTypeDef, table: string, rows?: number) {
  const seen = await compared(db, type, table);
  expect(seen).toMatchObject({ differing: [], sameSums: true });
  expect(seen.target).toEqual(seen.source);
  if (rows !== undefined) expect(seen.source.all).toBe(rows);
}

/** A type of `columns` text fields, so that a batch is small; the first ones are filled. */
export const wideType = (columns: number): RecordTypeDef =>
  jsonType(
    'wide',
    Array.from({ length: columns }, (_, i): Extra => [`f${i}`, 'text']),
  );

export const seed = (
  db: TenantDb,
  type: RecordTypeDef,
  rows: Values[],
  ids = orderedIds(rows.length),
) =>
  insertRawRecords(
    db,
    type.id,
    rows.map((values, i) => ({ values, opts: { id: ids[i] as string } })),
    { types: [type] },
  );
export const named = (type: RecordTypeDef, n: number, key = 'f0') =>
  Array.from({ length: n }, (_, i) => vals(type, { [key]: `name ${i}` }));

/** Deletes the shared row for good, as the purge of old records does. */
export const purge = (db: TenantDb, type: RecordTypeDef, id: string) =>
  write(db, (tx) =>
    tx.query(
      `delete from tenant.records_v2 r
        where r.tenant_id = $1::uuid and r.type_id = $2::uuid and r.id = $3::uuid`,
      [tx.tenantId, type.id, id],
    ),
  );

export class Killed extends Error {}
/** A commit that dies once right before every change and once right after each that wrote. */
export function dying(db: TenantDb): { commit: MoveContext['commit']; changes: () => number } {
  const met = new Set<string>();
  let changes = 0;
  return {
    changes: () => changes,
    commit: async (change: Change<MoveOutcome>) => {
      const next = `${change.action} after ${changes}`;
      if (!met.has(next)) {
        met.add(next);
        throw new Killed();
      }
      await commitChange(db, change);
      changes += 1;
      throw new Killed();
    },
  };
}

// ---------- types ----------

export const fid = (type: RecordTypeDef, key: string): string => {
  const field = type.fields.find((f) => f.key === key);
  if (!field) throw new Error(`no field ${key} on ${type.key}`);
  return field.id;
};
/** The column of a field in a generated table. */
export const col = (type: RecordTypeDef, key: string): string => fieldColumn(fid(type, key));
/** Values by the keys of the fields. */
export const vals = (type: RecordTypeDef, byKey: Record<string, unknown>): Values =>
  Object.fromEntries(Object.entries(byKey).map(([k, v]) => [fid(type, k), v])) as Values;

export type Extra = [key: string, type: FieldTypeKey, more?: Partial<FieldDef>];
/** The json sample type with more fields; `indexed` are the keys of the fields flagged so. */
export function sampleWith(extra: Extra[] = [], indexed: string[] = []): RecordTypeDef {
  const base = sampleSchema().types.find((t) => t.storage === 'json') as RecordTypeDef;
  const added = extra.map(([key, type, more]): FieldDef => ({ id: newId(), key, type, ...more }));
  return {
    ...base,
    fields: [...base.fields, ...added].map((f) =>
      indexed.includes(f.key) ? { ...f, indexed: true } : f,
    ),
  };
}
/** A plain json type of its own. */
export const jsonType = (key: string, fields: Extra[]): RecordTypeDef => {
  const made = fields.map(([k, type, more]): FieldDef => ({ id: newId(), key: k, type, ...more }));
  return { id: newId(), key, storage: 'json', labelFieldId: made[0]?.id as string, fields: made };
};

// ---------- stores and rules ----------

export const USER = newId();
export const actor = { userId: USER, staffId: null, requestId: 'test.placed' };

export const depsOf = (
  db: TenantDb,
  types: RecordTypeDef[],
  policy: AccessPolicy = systemPolicy(),
): RecordStoreDeps => ({ db, schema: { types }, policy, actor });
export const storeOf = (db: TenantDb, types: RecordTypeDef[], policy?: AccessPolicy): RecordStore =>
  createRecordStore(depsOf(db, types, policy));

const ALLOW: AccessRule = { allow: true };
export const rules = (over: Partial<TypePolicy> = {}): TypePolicy => ({
  read: ALLOW,
  create: ALLOW,
  update: ALLOW,
  delete: ALLOW,
  hidden: [],
  readonly: [],
  ...over,
});
export const expr = (root: unknown): Expr => ({ v: 1, root }) as Expr;
export const cmp = (op: string, field: string, value: unknown) => ({
  op,
  left: { field },
  right: { value },
});
export const when = (root: unknown): AccessRule => ({ allow: true, when: expr(root) });
/** Only through the link fields, as a role with link rules gives it. */
export const through = (...fields: string[]): AccessRule => ({
  allow: true,
  when: expr({ op: 'or', args: [] }),
  via: fields.map((field) => ({ field })),
});

/** Makes the index entries of every flagged field and their state rows `ready`. */
export async function fillIndex(db: TenantDb, schema: SchemaView): Promise<void> {
  await ensureRecordIndexFields(db, schema);
  const done = await fillRecordIndex(
    db,
    schema,
    { remainingMs: () => 60_000, expired: () => false },
    { now: () => new Date(Date.now() + 3_600_000) },
  );
  if (!done.done) throw new Error('the index is not filled');
}

/** Marks the computed fields of a type as calculated with their formulas of now. */
export const setComputedReady = (
  db: TenantDb,
  type: RecordTypeDef,
  keys: readonly string[],
  schema: SchemaView = { types: [type] },
): Promise<unknown> =>
  asMigrator(db, async (c) => {
    for (const key of keys) {
      const id = fid(type, key);
      await c.query(
        `insert into tenant.computed_fields (tenant_id, field_id, type_id, formula_hash, state)
         values ($1::uuid, $2::uuid, $3::uuid, $4, 'ready')
         on conflict (tenant_id, field_id)
         do update set formula_hash = excluded.formula_hash, state = 'ready'`,
        [db.tenantId, id, type.id, formulaHash(plansOf(schema), id)],
      );
    }
  });
