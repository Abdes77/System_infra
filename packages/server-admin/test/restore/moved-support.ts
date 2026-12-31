// A record type that moves to a table of its own, for the tests of the export and of the restore
// (TS10BS28). The move is the product's own, stage by stage (`packages/records/src/move`), and the table
// comes from the product's own phase (`applyGeneratedMigrations`).
//
// Everything works on the databases of the process environment, which must be those of a scratch layout
// (`createScratchLayout`): a generated table may exist in no shared test database, and the helpers of
// `packages/records/test/move/support.ts` point the environment at the shared `moved` when imported.
import {
  commitChange,
  generatedTableName,
  getTenantDb,
  type TenantDb,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { withConn } from '@erp/db/testing';
import {
  catchUpSlice,
  checkSlice,
  copySlice,
  countSlice,
  createRecordStore,
  type FieldDef,
  type FieldTypeKey,
  finishCheck,
  keepReady,
  type MoveContext,
  type MoveSlice,
  type RecordStore,
  type RecordTypeDef,
  runWindow,
  type SchemaView,
  startCheck,
  startCopy,
  type Values,
} from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { insertRawRecords } from '@erp/records/testing';
import { applyGeneratedMigrations } from '../../../db/src/generated/apply.ts';
import { columnsOf } from '../../../records/src/move/columns.ts';
import { type RestoreTestTenant, seedRestoreTenant } from './support.ts';
import { onTenant } from './swap-support.ts';

/** The shared table: these tenants are all in the split layout, whatever the layout of the run. */
export const SHARED = 'records_v2';
const DAY_MS = 86_400_000;

// ---------- a tenant with a type of its own ----------

export interface Extra {
  key: string;
  type: FieldTypeKey;
  more?: Partial<FieldDef>;
}

/** A json type with a text, an amount, a number and a link, and `extra` fields. */
export function dealType(extra: readonly Extra[] = []): RecordTypeDef {
  const id = newId();
  const field = ({ key, type, more }: Extra): FieldDef => ({ id: newId(), key, type, ...more });
  const fields = [
    field({ key: 'name', type: 'text', more: { indexed: true } }),
    field({ key: 'amount', type: 'money' }),
    field({ key: 'hours', type: 'number' }),
    field({ key: 'parent', type: 'reference', more: { targetTypeId: id } }),
    ...extra.map(field),
  ];
  return { id, key: 'deal', storage: 'json', labelFieldId: fields[0]?.id as string, fields };
}

export const fieldId = (type: RecordTypeDef, key: string): string => {
  const field = type.fields.find((f) => f.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field.id;
};

/** Values by the keys of the fields. */
export const valuesOf = (type: RecordTypeDef, byKey: Record<string, unknown>): Values =>
  Object.fromEntries(Object.entries(byKey).map(([k, v]) => [fieldId(type, k), v])) as Values;

/** The tenant of a case with its type, which no other tenant has. */
export interface Mover {
  tenant: RestoreTestTenant;
  tenantId: string;
  db: TenantDb;
  type: RecordTypeDef;
  schema: SchemaView;
  /** The name of the type's own table, whether it is there or not. */
  table: string;
  store: RecordStore;
}

const storeOf = (db: TenantDb, schema: SchemaView, userId: string): RecordStore =>
  createRecordStore({
    db,
    schema,
    policy: systemPolicy(),
    actor: { userId, staffId: null, requestId: 'test.moved' },
  });

/** A new tenant with the type that `make` gives it, which is in the shared table. */
export async function moverOf(
  label: string,
  make: (db: TenantDb, tenantId: string) => Promise<RecordTypeDef>,
): Promise<Mover> {
  // `shared`: the type that moves here is the test's own; no other type of the tenant has moved.
  const tenant = await seedRestoreTenant(label, 'shared');
  const { tenantId } = tenant;
  await setRecordStorage(tenantId, 'split');
  const db = getTenantDb(tenantId);
  const type = await make(db, tenantId);
  const schema = { types: [type] };
  const table = generatedTableName(tenantId, type.id);
  return { tenant, tenantId, db, type, schema, table, store: storeOf(db, schema, tenant.ownerId) };
}

/** A new tenant with `records` records of a type of its own. */
export async function newMover(label: string, records = 0): Promise<Mover> {
  const m = await moverOf(label, async () => dealType());
  await addRecords(m, records);
  return m;
}

/** Adds records with a value in every field, but no link; their ids. */
export async function addRecords(m: Mover, count: number, name = 'record'): Promise<string[]> {
  const rows = await insertRawRecords(
    m.db,
    m.type.id,
    Array.from({ length: count }, (_, i) => ({
      values: valuesOf(m.type, {
        name: `${name} ${i}`,
        amount: { amount: 1_000 + i, currency: i % 2 ? 'EUR' : 'USD' },
        hours: i,
      }),
    })),
    m.schema,
  );
  return rows.map((r) => r.id);
}

// ---------- the move ----------

/** What a stage of the move gets. */
export const moving = (m: Mover, over: Partial<MoveContext> = {}): MoveContext => ({
  db: m.db,
  type: m.type,
  actor: { userId: null, staffId: null, requestId: 'test.move' },
  budget: { remainingMs: () => 60_000, expired: () => false },
  ...over,
});

/** The generated phase for the tenant alone. */
export async function runPhase(m: Mover): Promise<void> {
  const made = await applyGeneratedMigrations({
    env: process.env,
    tenantIds: [m.tenantId],
    log: () => {},
    retryPauseMs: 50,
  });
  if (made.failed.length > 0) throw new Error(`the phase failed: ${JSON.stringify(made.failed)}`);
}

/**
 * The generated phase for the columns `requestFields` asked for. It looks only at the types whose platform
 * row says that something is to be made; the job that says so in the product is not under test here.
 */
export async function makeColumns(m: Mover): Promise<void> {
  const [row] = await withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.record_type_moves set ddl_pending = true
        where tenant_id = $1::uuid and type_id = $2::uuid returning 1 as one`,
      [m.tenantId, m.type.id],
    ),
  );
  if (row === undefined) throw new Error('no platform row of the move');
  await runPhase(m);
}

/** The state of the column of a field, as the placement has it; undefined without a row. */
export async function columnState(m: Mover, field: string): Promise<unknown> {
  const [row] = await onTenant(m.tenantId, (q) =>
    q(
      `select state from tenant.record_type_columns
        where tenant_id = $1::uuid and type_id = $2::uuid and field_id = $3::uuid`,
      [m.tenantId, m.type.id, field],
    ),
  );
  return row?.state;
}

/** Plans the type's own table and makes it: the placement is `created`. */
export async function createTable(m: Mover): Promise<void> {
  const columns = columnsOf(m.type, m.schema);
  await onTenant(m.tenantId, async (q) => {
    await q(
      `insert into tenant.record_type_placements
         (tenant_id, type_id, state, plan, flagged_at, planned_at)
       values ($1::uuid, $2::uuid, 'planned', $3::jsonb, now(), now())`,
      [m.tenantId, m.type.id, JSON.stringify({ v: 1, typeId: m.type.id, columns })],
    );
    for (const c of columns) {
      const indexed = c.indexed && c.kind !== 'boolean' && c.kind !== 'jsonb';
      await q(
        `insert into tenant.record_type_columns
           (tenant_id, type_id, field_id, kind, text_class, state, index_state)
         values ($1::uuid, $2::uuid, $3::uuid, $4, $5, 'requested', $6)`,
        [m.tenantId, m.type.id, c.fieldId, c.kind, c.text, indexed ? 'requested' : 'none'],
      );
    }
  });
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.record_type_moves (tenant_id, type_id, state, ddl_pending)
       values ($1::uuid, $2::uuid, 'planned', true)`,
      [m.tenantId, m.type.id],
    ),
  );
  await runPhase(m);
}

/** Calls a stage until it has no work left. */
export async function runStage(
  ctx: MoveContext,
  stage: (ctx: MoveContext) => Promise<MoveSlice>,
): Promise<void> {
  for (let calls = 0; calls < 500; calls++) if (!(await stage(ctx)).more) return;
  throw new Error('the stage does not end');
}

/** From the request on: the table is there and holds a first copy; the type is `copying`. */
export async function toCopying(m: Mover): Promise<void> {
  await createTable(m);
  for (const stage of [startCopy, copySlice]) await runStage(moving(m), stage);
}

/** On from `copying`. */
export async function toReady(m: Mover): Promise<void> {
  const ctx = moving(m);
  for (const stage of [catchUpSlice, startCheck, checkSlice]) await runStage(ctx, stage);
  const end = Date.now() + 60_000;
  for (;;) {
    await settle(m);
    await finishCheck(ctx);
    const { state } = await placementOf(m);
    if (state === 'ready') return;
    if (state !== 'copying' || Date.now() > end) throw new Error(`not ready: ${state}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

/**
 * Brings the commits so far into the log and notes on each row of the table that it is committed, so
 * that the vacuum of the phase marks its pages, which the window asks for.
 */
async function settle(m: Mover): Promise<void> {
  await onTenant(m.tenantId, async (q) => {
    await q('set local synchronous_commit = on');
    await q(`select pg_logical_emit_message(true, 'test', 'flush')`);
  });
  await onTenant(m.tenantId, (q) => q(`select count(*) from tenant."${m.table}"`));
  await runPhase(m);
}

/** On from `ready`, through the real window; `over` is the context of the window alone. */
export async function toMoved(m: Mover, over: Partial<MoveContext> = {}): Promise<void> {
  const end = Date.now() + 60_000;
  for (;;) {
    await runStage(moving(m), keepReady);
    await runStage(moving(m), countSlice);
    const { outcome, reason } = await runWindow(moving(m, over), { remainingMs: () => 20_000 });
    if (outcome === 'moved') return;
    if (outcome !== 'not_ready' || Date.now() > end) throw new Error(`${outcome}: ${reason}`);
    await settle(m);
  }
}

/** The whole move, from a type in the shared table. */
export async function moveWhole(m: Mover): Promise<void> {
  await toCopying(m);
  await toReady(m);
  await toMoved(m);
}

/** The clock of a cleaning that is due. */
export const LATER = { now: () => new Date(Date.now() + 8 * DAY_MS) };

/** Sets the state of the placement as the migrator, by a transition the database allows. */
export const setState = (m: Mover, state: string): Promise<unknown> =>
  onTenant(m.tenantId, (q) =>
    q(
      `update tenant.record_type_placements set state = $3
        where tenant_id = $1::uuid and type_id = $2::uuid`,
      [m.tenantId, m.type.id, state],
    ),
  );

export interface Placement {
  state: string;
  cleaned: boolean;
  lastError: unknown;
}
export async function placementOf(m: Mover): Promise<Placement> {
  const [row] = await onTenant(m.tenantId, (q) =>
    q(
      `select state, cleaned_at is not null as cleaned, last_error as "lastError"
         from tenant.record_type_placements where tenant_id = $1::uuid and type_id = $2::uuid`,
      [m.tenantId, m.type.id],
    ),
  );
  if (!row) throw new Error('no placement');
  return row as unknown as Placement;
}

// ---------- the rows, read without the code under test ----------

/** Every row of the type in `table`, whole, by id. */
export async function rawRows(m: Mover, table: string): Promise<Record<string, unknown>[]> {
  const rows = await onTenant(m.tenantId, (q) =>
    q(
      `select to_jsonb(r) as row from tenant."${table}" r
        where r.tenant_id = $1::uuid and r.type_id = $2::uuid order by r.id`,
      [m.tenantId, m.type.id],
    ),
  );
  return rows.map((r) => r.row as Record<string, unknown>);
}

/** Every record of the type as the store answers it: id, version and values. */
export async function served(m: Mover, ids: readonly string[]) {
  const out: Record<string, { version: number; values: Values } | null> = {};
  for (const id of ids) {
    const row = await m.store.get(m.type.id, id);
    out[id] = row && { version: row.version, values: row.values };
  }
  return out;
}

/** One change of the tenant that runs `apply`. */
export const inChange = <T>(m: Mover, apply: (tx: TenantWriteTx) => Promise<T>): Promise<T> =>
  commitChange(m.db, {
    actor: { userId: m.tenant.ownerId, staffId: null, requestId: newId() },
    action: 'test.moved',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => [{ topic: 'test.moved', payload: {} }],
  });
