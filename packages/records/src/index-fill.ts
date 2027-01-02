// The fill of the shared record index (docs/design/part-01.md §2.3 forks 3 and 4, §3.3, §4.7):
// records that existed before a field got its state row receive their entries in the background,
// and the field becomes `ready` only when every live record has been visited. The scheduled job
// `record-index-fill` and the online step `0101_launch_record_index_fill` both call these two
// functions; each page is its own `commitChange`, so a fill can stop at any moment and continue
// at `fill_after`.
//
// Pass 1, `ensureRecordIndexFields`, gives every flagged, supported field of the view a state row
// (`ready` false). Pass 2, `fillRecordIndex`, works on one not-ready state row at a time:
// - The 60-second rule: a state row is filled only when its `created_at` (the database's clock)
//   is at least 60 seconds before now, so every write that began before the row existed has
//   finished; every write after it keeps the field's entries itself (`maintainIndex`).
// - A page takes the next 1,000 live records of the type after the row's `fill_after`, in id
//   order, locked `FOR SHARE`, so it reads the value a concurrent save left and a save that comes
//   later waits for the page and then keeps its own entry. In the id range of the page the field's
//   entries are replaced: computed with `indexValueSql` (the expression of the write path) where
//   the live record has a value, deleted where it has none, is soft-deleted or is gone.
// - The state row is locked `FOR UPDATE` first, so two fills of one field run one after the other;
//   a write only inserts it `on conflict do nothing`, which a row lock does not block.
// - A not-ready state row whose field is no longer in the view, or no longer of a supported type,
//   cannot be filled: it is deleted (never a ready row). Its entries stay but are never read
//   without a ready row; a new state row re-fills the whole id range.
import { commitChange, type TenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import type { FieldDef, RecordTypeDef, SchemaView } from './contract.ts';
import { indexTableOf, jsonRecordTable, tableOf } from './store/get.ts';
import { INDEX_FIELD_TYPES, indexColumnOf, indexValueSql } from './store/index-entries.ts';

/** Records per fill page. */
export const FILL_PAGE = 1_000;
/** A state row is filled only this long after it was created. */
export const FILL_DELAY_MS = 60_000;

/** The time a fill may still use: the shape of `Budget` of the scheduled route. */
export interface FillBudget {
  remainingMs(): number;
  expired(): boolean;
}

export interface FillOptions {
  /** The clock of the 60-second rule; default the database's own clock. */
  now?: () => Date;
}

export interface FillResult {
  /** The commits of this call: fill pages and the pages that made a field ready. */
  pages: number;
  /** The live records the fill pages visited. */
  records: number;
  /** The field ids made ready in this call. */
  ready: string[];
  /** True when a fillable not-ready state row is held by the 60-second rule. */
  waiting: boolean;
  /** True when no fillable not-ready state row is left. */
  done: boolean;
}

/** A field the index keeps; for its state row. */
export interface IndexFieldRef {
  typeId: string;
  fieldId: string;
}

const ACTOR = { userId: null, staffId: null, requestId: 'record-index-fill' };

const supported = (field: FieldDef): boolean =>
  INDEX_FIELD_TYPES.includes(field.type) && indexColumnOf(field) !== null;

/**
 * Pass 1: a state row (`ready` false) for every field of the view that is flagged `indexed`, of
 * a supported type and without one. Reads first and writes only when a row is missing, in one
 * `commitChange`. Returns the rows it added.
 */
export async function ensureRecordIndexFields(
  db: TenantDb,
  view: SchemaView,
): Promise<IndexFieldRef[]> {
  const wanted: IndexFieldRef[] = [];
  for (const type of view.types) {
    for (const field of type.fields) {
      if (field.indexed === true && supported(field)) {
        wanted.push({ typeId: type.id, fieldId: field.id });
      }
    }
  }
  if (wanted.length === 0) return [];
  const have = await db.read((tx) =>
    tx.query<{ type_id: string; field_id: string }>(
      `select type_id::text, field_id::text from tenant.record_index_fields
        where tenant_id = $1::uuid`,
      [db.tenantId],
    ),
  );
  const known = new Set(have.map((r) => `${r.type_id}:${r.field_id}`));
  const missing = wanted.filter((w) => !known.has(`${w.typeId}:${w.fieldId}`));
  if (missing.length === 0) return [];
  return commitChange(db, {
    actor: ACTOR,
    action: 'record_index.fields',
    object: { kind: 'record_index', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const rows = await tx.query<{ type_id: string; field_id: string }>(
        `insert into tenant.record_index_fields (tenant_id, type_id, field_id)
         select $1::uuid, f.type_id, f.field_id
           from unnest($2::uuid[], $3::uuid[]) as f(type_id, field_id)
         on conflict (tenant_id, type_id, field_id) do nothing
         returning type_id::text, field_id::text`,
        [db.tenantId, missing.map((m) => m.typeId), missing.map((m) => m.fieldId)],
      );
      return rows.map((r) => ({ typeId: r.type_id, fieldId: r.field_id }));
    },
    audit: (added) => ({ fields: added.map((a) => ({ typeId: a.typeId, fieldId: a.fieldId })) }),
    events: (added) => [
      {
        topic: 'record_index.fields_added',
        payload: { fields: added.map((a) => ({ typeId: a.typeId, fieldId: a.fieldId })) },
      },
    ],
  });
}

type StateRow = {
  type_id: string;
  field_id: string;
  due: boolean;
};

/** The not-ready state rows, oldest first, each with whether the 60-second rule lets it fill. */
function notReady(db: TenantDb, now: Date | null): Promise<StateRow[]> {
  return db.read((tx) =>
    tx.query<StateRow>(
      `select type_id::text, field_id::text,
              created_at <= coalesce($2::timestamptz, clock_timestamp())
                            - make_interval(secs => $3::int / 1000.0) as due
         from tenant.record_index_fields
        where tenant_id = $1::uuid and not ready
        order by created_at, field_id, type_id`,
      [db.tenantId, now ? now.toISOString() : null, FILL_DELAY_MS],
    ),
  );
}

/**
 * Deletes the entries of records that are deleted. A delete does it itself; a tenant restore that keeps
 * a deletion puts the rows of the restore point back, the index's among them, and the roles of the staff
 * side may not write the index. Until this ran, a search meets the entries and leaves the records out,
 * as it reads no deleted record. Called again it finds nothing and writes nothing: the job runs once
 * more for every page it fills, and the tenant's log gets one entry, not one per run.
 */
export async function dropDeletedEntries(db: TenantDb, runId: string): Promise<number> {
  const some = await db.read(async (tx) => {
    const rows = await tx.query(
      `select 1 as one from ${indexTableOf()} i, ${jsonRecordTable()} r
        where i.tenant_id = $1::uuid and r.tenant_id = $1::uuid and r.id = i.record_id
          and r.type_id = i.type_id and r.deleted_at is not null
        limit 1`,
      [tx.tenantId],
    );
    return rows.length > 0;
  });
  if (!some) return 0;
  return commitChange(db, {
    actor: ACTOR,
    action: 'tenant.restore.deleted_kept',
    object: { kind: 'tenant_restore_run', id: runId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const gone = await tx.query(
        `delete from ${indexTableOf()} i using ${jsonRecordTable()} r
          where i.tenant_id = $1::uuid and r.tenant_id = $1::uuid and r.id = i.record_id
            and r.type_id = i.type_id and r.deleted_at is not null
          returning 1 as one`,
        [tx.tenantId],
      );
      return gone.length;
    },
    audit: (indexRows) => ({ runId, indexRows }),
    events: (indexRows) => [
      { topic: 'tenant.restore.deleted_kept', payload: { runId, indexRows } },
    ],
  });
}

/** Where a field's entries come from: the type and field of the view, or null when it cannot be filled. */
function fillable(
  view: SchemaView,
  row: StateRow,
): { type: RecordTypeDef; field: FieldDef } | null {
  const type = view.types.find((t) => t.id === row.type_id);
  const field = type?.fields.find((f) => f.id === row.field_id);
  if (!type || !field || !supported(field)) return null;
  return { type, field };
}

/** Deletes not-ready state rows that cannot be filled; a ready row is never touched. */
async function dropUnfillable(db: TenantDb, rows: StateRow[]): Promise<void> {
  await commitChange(db, {
    actor: ACTOR,
    action: 'record_index.fields',
    object: { kind: 'record_index', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const gone = await tx.query<{ type_id: string; field_id: string }>(
        `delete from tenant.record_index_fields s
          using unnest($2::uuid[], $3::uuid[]) as f(type_id, field_id)
          where s.tenant_id = $1::uuid and s.type_id = f.type_id and s.field_id = f.field_id
            and not s.ready
         returning s.type_id::text, s.field_id::text`,
        [db.tenantId, rows.map((r) => r.type_id), rows.map((r) => r.field_id)],
      );
      return gone.map((r) => ({ typeId: r.type_id, fieldId: r.field_id }));
    },
    audit: (gone) => ({ dropped: gone }),
    events: (gone) => [{ topic: 'record_index.fields_dropped', payload: { fields: gone } }],
  });
}

interface PageResult {
  /** Live records visited; 0 for the page that made the field ready. */
  count: number;
  ready: boolean;
}

const COLUMNS = ['v_num', 'v_date', 'v_time', 'v_text', 'v_id'] as const;

/**
 * One page of one field in one transaction; null when the state row is gone or ready by now (a
 * concurrent fill or a deletion came first).
 */
async function fillPage(
  db: TenantDb,
  type: RecordTypeDef,
  field: FieldDef,
): Promise<PageResult | null> {
  let skipped = false;
  const result = await commitChange<PageResult>(db, {
    actor: ACTOR,
    action: 'record_index.fill',
    object: { kind: 'record_index_field', id: field.id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const [state] = await tx.query<{ fill_after: string | null }>(
        `select fill_after::text from tenant.record_index_fields
          where tenant_id = $1::uuid and type_id = $2::uuid and field_id = $3::uuid and not ready
          for update`,
        [db.tenantId, type.id, field.id],
      );
      if (!state) {
        skipped = true;
        return { count: 0, ready: false };
      }
      return fillRange(tx, type, field, state.fill_after);
    },
    audit: (page) => ({ typeId: type.id, fieldId: field.id, count: page.count, ready: page.ready }),
    events: (page) => [
      {
        topic: 'record_index.filled',
        payload: { typeId: type.id, fieldId: field.id, count: page.count, ready: page.ready },
      },
    ],
  });
  return skipped ? null : result;
}

/** Replaces the field's entries in the id range of the next page and moves `fill_after`. */
async function fillRange(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  field: FieldDef,
  after: string | null,
): Promise<PageResult> {
  // Both tables are named here, inside the page's transaction, for the tenant's layout.
  const table = tableOf(type);
  const index = indexTableOf();
  const value = indexValueSql(type, field);
  const column = indexColumnOf(field) as (typeof COLUMNS)[number];
  const base = [tx.tenantId, type.id, field.id, after];
  const page = await tx.query<{ id: string }>(
    `select r.id::text from ${table} r
      where r.tenant_id = $1::uuid and r.type_id = $2::uuid and r.deleted_at is null
        and ($3::uuid is null or r.id > $3::uuid)
      order by r.id
      limit ${FILL_PAGE}
      for share`,
    [tx.tenantId, type.id, after],
  );
  const last = page.at(-1)?.id ?? null;
  // A live record of the range keeps an entry exactly when it has a value; the test re-reads the
  // record, so a record committed in the range after the page was read keeps the entry its own
  // write made.
  const unkept = `not exists (
         select 1 from ${table} r
          where r.tenant_id = i.tenant_id and r.type_id = i.type_id and r.id = i.record_id
            and r.deleted_at is null and (${value}) is not null)`;
  if (last === null) {
    // No live record after `fill_after`: entries left there belong to records that are gone.
    await tx.query(
      `delete from ${index} i
        where i.tenant_id = $1::uuid and i.type_id = $2::uuid and i.field_id = $3::uuid
          and ($4::uuid is null or i.record_id > $4::uuid) and ${unkept}`,
      base,
    );
    await tx.query(
      `update tenant.record_index_fields set ready = true, ready_at = now()
        where tenant_id = $1::uuid and type_id = $2::uuid and field_id = $3::uuid`,
      [tx.tenantId, type.id, field.id],
    );
    return { count: 0, ready: true };
  }
  await tx.query(
    `insert into ${index} (tenant_id, type_id, record_id, field_id, ${column})
     select $1::uuid, $2::uuid, s.id, $3::uuid, s.v
       from (select r.id, ${value} as v from ${table} r
              where r.tenant_id = $1::uuid and r.type_id = $2::uuid and r.deleted_at is null
                and r.id = any($4::uuid[])) s
      where s.v is not null
     on conflict (tenant_id, type_id, record_id, field_id)
     do update set ${COLUMNS.map((c) => `${c} = excluded.${c}`).join(', ')}`,
    [tx.tenantId, type.id, field.id, page.map((p) => p.id)],
  );
  await tx.query(
    `delete from ${index} i
      where i.tenant_id = $1::uuid and i.type_id = $2::uuid and i.field_id = $3::uuid
        and ($4::uuid is null or i.record_id > $4::uuid) and i.record_id <= $5::uuid
        and ${unkept}`,
    [...base, last],
  );
  await tx.query(
    `update tenant.record_index_fields set fill_after = $4::uuid
      where tenant_id = $1::uuid and type_id = $2::uuid and field_id = $3::uuid`,
    [tx.tenantId, type.id, field.id, last],
  );
  return { count: page.length, ready: false };
}

/**
 * Pass 2: fills the not-ready state rows of the tenant page by page, oldest row first, and stops
 * between pages when the budget has expired. Rows of fields the view cannot fill are deleted.
 */
export async function fillRecordIndex(
  db: TenantDb,
  view: SchemaView,
  budget: FillBudget,
  options: FillOptions = {},
): Promise<FillResult> {
  const result: FillResult = { pages: 0, records: 0, ready: [], waiting: false, done: false };
  for (;;) {
    const rows = await notReady(db, options.now ? options.now() : null);
    // Only rows past the 60-second rule are judged, so a view loaded a moment before a field
    // was added never drops the field's new row.
    const unfillable = rows.filter((r) => r.due && fillable(view, r) === null);
    if (unfillable.length > 0) {
      await dropUnfillable(db, unfillable);
      continue;
    }
    const open = rows.filter((r) => fillable(view, r) !== null);
    const next = open[0];
    if (!next) {
      result.done = true;
      return result;
    }
    const target = open.find((r) => r.due);
    if (!target) {
      result.waiting = true;
      return result;
    }
    if (budget.expired()) return result;
    const { type, field } = fillable(view, target) as { type: RecordTypeDef; field: FieldDef };
    const page = await fillPage(db, type, field);
    if (page === null) continue;
    result.pages++;
    result.records += page.count;
    if (page.ready) result.ready.push(field.id);
  }
}
