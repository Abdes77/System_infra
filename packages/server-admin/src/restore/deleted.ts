// Records deleted since the restore point (docs/DECISIONS.md F12-6). A deleted record keeps its row
// (`deleted_at`), so the restore would make it live again, and with it what a person asked to have
// deleted. Nothing in the database says why a record was deleted, so the staff member decides:
// - the preview counts them per type and names them (`report.deleted`, up to 10,000 ids; the
//   records only changed since are counted in `report.changedRecords`);
// - the start names those that stay deleted (`keepDeleted`: ids, or `all`) and confirms that the
//   others come back (`confirmDeleted`), else `deleted_review_required`;
// - what the preview did not name, because it was deleted later, stays deleted without a question.
// A record stays deleted together with everything one delete took with it (the same `deleted_at`).
// In the swap (`deletedToKeep` before the rows are replaced, `keepDeleted` after) such a record gets
// its `deleted_at` back and loses what a deleted record has none of: its own links, unique keys and
// search row; its files are detached. Its index rows, which the admin role may not write, go in the
// finishing phase (`dropDeletedIndex`), as the tenant's own role. Stored computed values that count
// other records are calculated anew. Ids and counts only, never a value.
import {
  commitChange,
  getTenantDb,
  type Json,
  type JsonObject,
  type Row,
  type TenantDb,
} from '@erp/db';
import type { PhaseContext, RestoreRun } from './engine.ts';

type Query = (text: string, params?: readonly unknown[]) => Promise<Row[]>;
export type RecordTable = 'records' | 'records_v2';

/** At most this many ids in `report.deleted.ids`, and in the start's `keepDeleted`. */
export const DELETED_IDS_MAX = 10_000;
/** How long before the restore point a deletion may have begun that was saved after it. */
const BEGAN_BEFORE = "interval '1 hour'";
/** The entry of the tenant's log when index rows of kept deletions were removed. */
export const INDEX_DROPPED = 'tenant.restore.deleted_kept';

const asObject = (value: Json | undefined): JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {};
const texts = (value: Json | undefined): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
const count = (value: Json | undefined): number => (typeof value === 'number' ? value : 0);

const reading = <T>(db: TenantDb, fn: (q: Query) => Promise<T>): Promise<T> =>
  db.read(async (tx) => {
    await tx.query(`select set_config('TimeZone', 'UTC', true)`);
    return fn((text, params) => tx.query(text, params ?? []));
  });

// ---- the preview ----

/**
 * One page of the comparison: the live records of the snapshot after `after`, asked for in the
 * live table. Fills `report.deleted` and `report.changedRecords`; answers the last id read, or
 * null at the end.
 */
export async function countDeleted(
  ctx: PhaseContext,
  table: RecordTable,
  after: string | null,
  limit: number,
): Promise<{ used: number; after: string | null }> {
  const { tenantId } = ctx.run;
  const live = getTenantDb(tenantId, 'admin');
  const then = await reading(await ctx.snapshotTenant(), (q) =>
    q(
      `select r.id::text as id, r.version from tenant.${table} r
        where r.tenant_id = $1::uuid and r.deleted_at is null
          and ($2::uuid is null or r.id > $2::uuid)
        order by r.id limit $3::int`,
      [tenantId, after, limit],
    ),
  );
  const report = ctx.run.report;
  const [clock] =
    after === null ? await reading(live, (q) => q('select clock_timestamp()::text as t')) : [];
  const deleted: JsonObject =
    after === null
      ? { total: 0, byType: {}, ids: [], complete: true, asOf: String(clock?.t) }
      : { ...asObject(report.deleted) };
  const changedRecords: JsonObject = after === null ? {} : { ...asObject(report.changedRecords) };
  if (then.length > 0) {
    const now = await reading(live, (q) =>
      q(
        `select r.id::text as id, r.type_id::text as type_id, r.deleted_at is not null as deleted
           from unnest($2::uuid[], $3::int[]) s(id, version)
           join tenant.${table} r on r.tenant_id = $1::uuid and r.id = s.id
          where r.deleted_at is not null or r.version <> s.version
          order by r.id`,
        [tenantId, then.map((r) => String(r.id)), then.map((r) => Number(r.version))],
      ),
    );
    const byType: JsonObject = { ...asObject(deleted.byType) };
    const ids = texts(deleted.ids);
    for (const row of now) {
      const type = String(row.type_id);
      if (row.deleted !== true) {
        changedRecords[type] = count(changedRecords[type]) + 1;
        continue;
      }
      byType[type] = count(byType[type]) + 1;
      deleted.total = count(deleted.total) + 1;
      if (ids.length < DELETED_IDS_MAX) ids.push(String(row.id));
      else deleted.complete = false;
    }
    deleted.byType = byType;
    deleted.ids = ids;
  }
  ctx.run.report = { ...report, deleted, changedRecords };
  return {
    used: then.length,
    after: then.length < limit ? null : String(then[then.length - 1]?.id),
  };
}

// ---- the start ----

/** What a start says about the deleted records of its preview. */
export interface DeletedChoice {
  keepDeleted?: 'all' | readonly string[];
  confirmDeleted?: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The run options of a choice, or the code that refuses it: `deleted_review_required` when a
 * deleted record would come back and nobody confirmed it, `keep_deleted_unknown` for an id the
 * preview does not name (a typing error would bring the record back), `preview_expired` for a
 * preview made before it counted them.
 */
export function deletedChoice(
  report: JsonObject,
  choice: DeletedChoice,
): { options: JsonObject } | { refuse: string } {
  if (report.deleted === undefined) return { refuse: 'preview_expired' };
  const deleted = asObject(report.deleted);
  const total = count(deleted.total);
  const keep = choice.keepDeleted ?? [];
  if (keep === 'all') return { options: { keepDeleted: 'all' } };
  if (
    keep.length > DELETED_IDS_MAX ||
    keep.some((id) => typeof id !== 'string' || !UUID.test(id))
  ) {
    return { refuse: 'keep_deleted_unknown' };
  }
  const ids = [...new Set(keep.map((id) => id.toLowerCase()))].sort();
  const known = new Set(texts(deleted.ids));
  if (deleted.complete === true && ids.some((id) => !known.has(id))) {
    return { refuse: 'keep_deleted_unknown' };
  }
  if (ids.length < total && choice.confirmDeleted !== true) {
    return { refuse: 'deleted_review_required' };
  }
  return { options: ids.length > 0 ? { keepDeleted: ids } : {} };
}

// ---- the swap ----

/** The records that stay deleted: ids and their `deleted_at`, in step. */
export interface KeptDeletions {
  ids: string[];
  times: string[];
}

/** Under the swap's lock, before the rows are replaced: the live deletions that stay. */
export async function deletedToKeep(
  q: Query,
  run: Pick<RestoreRun, 'tenantId' | 'at' | 'options'>,
  table: RecordTable,
  preview: JsonObject,
): Promise<KeptDeletions> {
  const deleted = asObject(preview.deleted);
  const all = run.options.keepDeleted === 'all';
  const rows = await q(
    `with gone as (
       select r.id, r.deleted_at from tenant.${table} r
        where r.tenant_id = $1::uuid and r.deleted_at > $2::timestamptz - ${BEGAN_BEFORE}),
     named as (select distinct g.deleted_at from gone g where g.id = any($3::uuid[]))
     select g.id::text as id,
            to_char(g.deleted_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at
       from gone g
      where $4::boolean
         or g.deleted_at in (select n.deleted_at from named n)
         or case when $5::boolean then g.id <> all($6::uuid[])
                 else g.deleted_at > $7::timestamptz end
      order by g.id`,
    [
      run.tenantId,
      run.at.toISOString(),
      texts(run.options.keepDeleted),
      all,
      deleted.complete === true,
      texts(deleted.ids),
      typeof deleted.asOf === 'string' ? deleted.asOf : run.at.toISOString(),
    ],
  );
  return { ids: rows.map((r) => String(r.id)), times: rows.map((r) => String(r.at)) };
}

/** After the rows are replaced: the records are deleted again. Answers how many. */
export async function keepDeleted(
  q: Query,
  tenantId: string,
  table: RecordTable,
  kept: KeptDeletions,
): Promise<number> {
  if (kept.ids.length === 0) return 0;
  const rows = await q(
    `update tenant.${table} r set deleted_at = k.at
       from unnest($2::uuid[], $3::timestamptz[]) k(id, at)
      where r.tenant_id = $1::uuid and r.id = k.id and r.deleted_at is null
      returning r.id::text as id, r.type_id::text as type_id`,
    [tenantId, kept.ids, kept.times],
  );
  if (rows.length === 0) return 0;
  const pairs = [tenantId, rows.map((r) => String(r.id)), rows.map((r) => String(r.type_id))];
  const from = 'unnest($2::uuid[], $3::uuid[]) k(id, type_id)';
  await q(
    `delete from tenant.record_links l using ${from}
      where l.tenant_id = $1::uuid and l.from_type_id = k.type_id and l.from_record_id = k.id`,
    pairs,
  );
  for (const side of ['record_unique_keys', 'search_index']) {
    await q(
      `delete from tenant.${side} s using ${from}
        where s.tenant_id = $1::uuid and s.type_id = k.type_id and s.record_id = k.id`,
      pairs,
    );
  }
  await q(
    `update tenant.file_objects f set detached_at = now() from ${from}
      where f.tenant_id = $1::uuid and f.type_id = k.type_id and f.record_id = k.id
        and f.detached_at is null`,
    pairs,
  );
  // The restored totals of other records counted these. No formula has an empty hash, so the
  // reconcile that follows the republished configuration calculates every stored field again.
  await q(`update tenant.computed_fields set formula_hash = '' where tenant_id = $1::uuid`, [
    tenantId,
  ]);
  return rows.length;
}

// ---- after the swap ----

/** The index rows of deleted records go, as after every delete; repeatable. */
export async function dropDeletedIndex(run: RestoreRun): Promise<void> {
  const db = getTenantDb(run.tenantId);
  await commitChange(db, {
    actor: { userId: null, staffId: run.requestedBy, requestId: run.id },
    action: INDEX_DROPPED,
    object: { kind: 'tenant_restore_run', id: run.id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const split = tx.storage.records === 'split';
      const rows = await tx.query(
        `delete from tenant.${split ? 'record_index_v2' : 'record_index'} i
          using tenant.${split ? 'records_v2' : 'records'} r
          where i.tenant_id = $1::uuid and r.tenant_id = $1::uuid and r.id = i.record_id
            and r.type_id = i.type_id and r.deleted_at is not null
          returning 1 as one`,
        [tx.tenantId],
      );
      return rows.length;
    },
    audit: (indexRows) => ({ runId: run.id, indexRows }),
    events: () => [],
  });
}
