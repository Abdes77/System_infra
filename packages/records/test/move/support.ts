// Tenants on the local target `moved` with a json type whose records are in a generated table of its
// own (docs/contracts/records.md §1.10; docs/design/part-33.md 2.9). Importing this file points the process
// environment at `moved`, because `getTenantDb`, `commitChange` and the record store read nothing
// else: a file that imports it never uses `test` too (the rule of packages/db/test/generated/support.ts).
//
// The table is made by the product's own phase (`applyGeneratedMigrations`) from a plan row, the rows
// go over with the product's own copy (`copyAfter`), and the states are set as the migrator, one
// allowed transition after the other. The window and its checks are later steps.
import { getTenantDb, type SqlRunner, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { withConn } from '@erp/db/testing';
import { afterAll } from 'vitest';
import { localDbEnv } from '../../../db/src/env.ts';
import { applyGeneratedMigrations } from '../../../db/src/generated/apply.ts';
import { fieldColumn } from '../../../db/src/generated/plan.ts';
import {
  asMovedTenant,
  deleteMovedRows,
  deleteMovedTenants,
  dropGeneratedTables,
  ensureMoved,
  movedEnv,
  movedTenant,
  seedPlanned,
  underGeneratedLock,
} from '../../../db/test/generated/support.ts';
import {
  type AccessPolicy,
  type AccessRule,
  createRecordStore,
  type Expr,
  ensureRecordIndexFields,
  type FieldDef,
  type FieldTypeKey,
  fillRecordIndex,
  type RecordStore,
  type RecordStoreDeps,
  type RecordTypeDef,
  type SchemaView,
  type TypePolicy,
  type Values,
} from '../../src/index.ts';
import { columnsOf } from '../../src/move/columns.ts';
import type { MoveContext } from '../../src/move/engine.ts';
import { type MoveProgress, progressOf } from '../../src/move/progress.ts';
import { copyAfter, movePair } from '../../src/move/sql.ts';
import { systemPolicy } from '../../src/system.ts';
import { sampleSchema } from '../../src/testing.ts';
import { write } from './sql-support.ts';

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

/** A tenant of its own on `moved`, in the split layout whatever the layout of the run. */
export async function newTenant(): Promise<TenantDb> {
  ready ??= ensureMoved();
  await ready;
  const id = await movedTenant();
  tenants.push(id);
  await setRecordStorage(id, 'split');
  return getTenantDb(id);
}

/** Runs `fn` as the migrator with the tenant set. */
export const asMigrator = <T>(db: TenantDb, fn: (c: SqlRunner) => Promise<T>): Promise<T> =>
  asMovedTenant(db.tenantId, fn);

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
  const table = await seedPlanned(db.tenantId, { v: 1, typeId: type.id, columns });
  tables.push(table);
  const made = await applyGeneratedMigrations({
    env: movedEnv(),
    tenantIds: [db.tenantId],
    log: () => {},
    retryPauseMs: 50,
  });
  if (made.failed.length > 0) throw new Error(`no table: ${JSON.stringify(made.failed)}`);
  return table;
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
}
/** The placement of the type, read as the migrator. */
export const placementOf = (db: TenantDb, type: RecordTypeDef): Promise<Placement> =>
  asMigrator(db, async (c) => {
    const [row] = await c.query<Omit<Placement, 'progress'> & { progress: unknown }>(
      `select state, rev::text as rev, progress, last_error, copy_started_at::text as copy_started_at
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
