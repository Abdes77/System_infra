// Records deleted since the restore point (docs/DECISIONS.md F12-6). A deleted record keeps its row
// (`deleted_at`), so the restore would make it live again, and with it what a person asked to have
// deleted. Nothing in the database says why a record was deleted, so the staff member decides:
// - the preview counts them per type and names them (`report.deleted`, up to 10,000 ids; the
//   records only changed since are counted in `report.changedRecords`);
// - the start names those that stay deleted (`keepDeleted`: ids, or `all`) and confirms that the
//   others come back (`confirmDeleted`), else `deleted_review_required`;
// - what the preview did not name, because it was deleted later, stays deleted without a question.
// A record stays deleted together with every record its delete rules deleted (F12-18): the job of the
// rules deletes those later, each with a time of its own, but the history row of such a delete names
// the record it followed (`cause`), so they are found over every level. A restored record that still
// points at a kept deletion, because its own delete or change had another reason, stays and loses
// the pointer: the swap queues the job of the rules for it (`rulesToApply`).
// In the swap (`deletedToKeep` before the rows are replaced, `keepDeleted` after) such a record gets
// its `deleted_at` back and loses what a deleted record has none of: its own links, unique keys and
// search row; its files are detached. Its index rows, which the admin role may not write, go in the
// finishing phase (`dropDeletedIndex`), as the tenant's own role. Stored computed values that count
// other records are calculated anew. Ids and counts only, never a value.
//
// Two more things a person takes away without deleting a record come back too (F12-20) and are in
// `report.deleted`: `comments`, whose text a deletion empties, with the same choice as a record; and
// `files` taken off a record that is still there. A file is part of the record's own values, which
// come back as they were, so it cannot be kept off: the start confirms it, and somebody takes it
// off again.
import {
  commitChange,
  getTenantDb,
  type Json,
  type JsonObject,
  OUTBOX_SOURCE,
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
  const deleted: JsonObject =
    after === null
      ? { total: 0, byType: {}, ids: [], complete: true }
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

/** What came apart from a live tenant since the point, asked for in both databases. */
const TAKEN = {
  comments: {
    live: (_table: RecordTable) => `select c.id::text as id from tenant.comments c
       where c.tenant_id = $1::uuid and c.deleted_at > $2::timestamptz - ${BEGAN_BEFORE}`,
    point: `select c.id::text as id from tenant.comments c
       where c.tenant_id = $1::uuid and c.id = any($2::uuid[]) and c.deleted_at is null`,
  },
  // The files of a deleted record go with the record: its own choice says what happens.
  files: {
    live: (table: RecordTable) => `select f.id::text as id from tenant.file_objects f
       where f.tenant_id = $1::uuid and f.detached_at > $2::timestamptz - ${BEGAN_BEFORE}
         and f.deleted_at is null and f.record_id is not null
         and not exists (select 1 from tenant.${table} r
                          where r.tenant_id = f.tenant_id and r.id = f.record_id
                            and r.deleted_at is not null)`,
    point: `select f.id::text as id from tenant.file_objects f
       where f.tenant_id = $1::uuid and f.id = any($2::uuid[]) and f.detached_at is null
         and f.deleted_at is null and f.record_id is not null`,
  },
} as const;
const TAKEN_TABLE = { comments: 'comments', files: 'file_objects' } as const;

/** Fills `report.deleted.comments` and `report.deleted.files`, once the records are counted. */
export async function countTaken(ctx: PhaseContext, table: RecordTable): Promise<void> {
  const { tenantId, at } = ctx.run;
  const live = getTenantDb(tenantId, 'admin');
  const snapshot = await ctx.snapshotTenant();
  const part: JsonObject = { ...asObject(ctx.run.report.deleted) };
  for (const kind of ['comments', 'files'] as const) {
    const now = await reading(live, (q) =>
      q(TAKEN[kind].live(table), [tenantId, at.toISOString()]),
    );
    const back: string[] = [];
    for (let n = 0; n < now.length; n += DELETED_IDS_MAX) {
      const page = now.slice(n, n + DELETED_IDS_MAX).map((r) => String(r.id));
      const then = await reading(snapshot, async (q) => {
        const name = `tenant.${TAKEN_TABLE[kind]}`;
        const [there] = await q('select to_regclass($1) is not null as present', [name]);
        return there?.present === true ? q(TAKEN[kind].point, [tenantId, page]) : [];
      });
      for (const row of then) back.push(String(row.id));
    }
    part[kind] = {
      total: back.length,
      ids: back.sort().slice(0, DELETED_IDS_MAX),
      complete: back.length <= DELETED_IDS_MAX,
    };
  }
  ctx.run.report = { ...ctx.run.report, deleted: part };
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
  const comments = asObject(deleted.comments);
  // Nothing keeps a file off its record.
  const files = count(asObject(deleted.files).total);
  const total = count(deleted.total) + count(comments.total);
  const keep = choice.keepDeleted ?? [];
  if (keep === 'all') {
    if (files > 0 && choice.confirmDeleted !== true) return { refuse: 'deleted_review_required' };
    return { options: { keepDeleted: 'all' } };
  }
  if (
    keep.length > DELETED_IDS_MAX ||
    keep.some((id) => typeof id !== 'string' || !UUID.test(id))
  ) {
    return { refuse: 'keep_deleted_unknown' };
  }
  const ids = [...new Set(keep.map((id) => id.toLowerCase()))].sort();
  const known = new Set([...texts(deleted.ids), ...texts(comments.ids)]);
  const complete = deleted.complete === true && comments.complete !== false;
  if (complete && ids.some((id) => !known.has(id))) {
    return { refuse: 'keep_deleted_unknown' };
  }
  if ((ids.length < total || files > 0) && choice.confirmDeleted !== true) {
    return { refuse: 'deleted_review_required' };
  }
  return { options: ids.length > 0 ? { keepDeleted: ids } : {} };
}

// ---- the swap ----

/** The records that stay deleted: ids and their `deleted_at`, in step. */
export interface KeptDeletions {
  ids: string[];
  times: string[];
  /** Those of them that only followed another one by its delete rules. */
  along: ReadonlySet<string>;
  /**
   * Per kept record whose delete rules have not had their turn yet: the records that point at it
   * now, which the rule `cascade` may still delete.
   */
  pending: ReadonlyMap<string, readonly string[]>;
}

/** What `keepDeleted` did. */
export interface KeptResult {
  total: number;
  along: number;
  /** The payloads of the job of the delete rules (`DELETE_RULES_JOB`) to queue. */
  rules: JsonObject[];
}

/** The job that applies the delete rules of one deleted record (`LINKS_APPLY_JOB` of the server). */
export const DELETE_RULES_JOB = 'records.links.apply';
/** More ids than this do not go into a job's payload: the rules then apply as they are set. */
const PENDING_MAX = 1_000;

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
    `with recursive gone as materialized (
       select r.id, r.type_id, r.deleted_at from tenant.${table} r
        where r.tenant_id = $1::uuid and r.deleted_at > $2::timestamptz - ${BEGAN_BEFORE}),
     root as materialized (
       select g.id from gone g
        where $4::boolean
           or g.id = any($3::uuid[])
           or case when $5::boolean then g.id <> all($6::uuid[])
                   else g.deleted_at > $7::timestamptz end),
     followed as materialized (
       select g.id, v.cause ->> 'recordId' as after
         from gone g
         join tenant.record_versions v
           on v.tenant_id = $1::uuid and v.type_id = g.type_id and v.record_id = g.id
        where v.action = 'delete' and v.cause ->> 'kind' = 'link'),
     kept as (
       select id from root
       union
       select f.id from kept k join followed f on f.after = k.id::text)
     select g.id::text as id,
            to_char(g.deleted_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at,
            g.id not in (select id from root) as along
       from gone g join kept k on k.id = g.id
      order by g.id`,
    [
      run.tenantId,
      run.at.toISOString(),
      texts(run.options.keepDeleted),
      all,
      deleted.complete === true,
      texts(deleted.ids),
      typeof preview.askedAt === 'string' ? preview.askedAt : run.at.toISOString(),
    ],
  );
  const ids = rows.map((r) => String(r.id));
  return {
    ids,
    times: rows.map((r) => String(r.at)),
    along: new Set(rows.filter((r) => r.along === true).map((r) => String(r.id))),
    pending: await rulesUnderWay(q, run.tenantId, table, ids),
  };
}

/** Per record of `ids` whose delete rules still wait in the outbox: who points at it now. */
async function rulesUnderWay(
  q: Query,
  tenantId: string,
  table: RecordTable,
  ids: readonly string[],
): Promise<Map<string, string[]>> {
  if (ids.length === 0) return new Map();
  const rows = await q(
    `select l.to_record_id::text as id, array_agg(distinct l.from_record_id::text) as pointing
       from tenant.record_links l
       join tenant.${table} r
         on r.tenant_id = l.tenant_id and r.id = l.from_record_id and r.deleted_at is null
      where l.tenant_id = $1::uuid and l.to_record_id = any($2::uuid[])
        and l.to_record_id::text in (
          select coalesce(o.payload ->> 'id', o.payload ->> 'recordId') from ${OUTBOX_SOURCE} o
           where o.tenant_id = $1::uuid and o.processed_at is null
             and o.topic in ('record.deleted', 'job.${DELETE_RULES_JOB}'))
      group by l.to_record_id`,
    [tenantId, ids],
  );
  return new Map(rows.map((r) => [String(r.id), (r.pointing as unknown[]).map(String)]));
}

/**
 * After the rows are replaced: the records are deleted again. A restored record that points at one
 * of them is left to the job of the delete rules, which writes as every save of the app does.
 */
export async function keepDeleted(
  q: Query,
  tenantId: string,
  table: RecordTable,
  kept: KeptDeletions,
): Promise<KeptResult> {
  if (kept.ids.length === 0) return { total: 0, along: 0, rules: [] };
  const rows = await q(
    `update tenant.${table} r set deleted_at = k.at
       from unnest($2::uuid[], $3::timestamptz[]) k(id, at)
      where r.tenant_id = $1::uuid and r.id = k.id and r.deleted_at is null
      returning r.id::text as id, r.type_id::text as type_id`,
    [tenantId, kept.ids, kept.times],
  );
  if (rows.length === 0) return { total: 0, along: 0, rules: [] };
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
  const pointedAt = await q(
    `select distinct k.type_id::text as type_id, k.id::text as id from ${from}
       join tenant.record_links l on l.tenant_id = $1::uuid and l.to_record_id = k.id
      order by id`,
    pairs,
  );
  return {
    total: rows.length,
    along: rows.filter((r) => kept.along.has(String(r.id))).length,
    rules: pointedAt.map((r): JsonObject => {
      const id = String(r.id);
      const cascade = kept.pending.get(id) ?? [];
      const target = { typeId: String(r.type_id), recordId: id };
      return cascade.length > PENDING_MAX ? target : { ...target, cascade: [...cascade] };
    }),
  };
}

/** Under the swap's lock, before the rows are replaced: the deleted comments that stay deleted. */
export async function commentsToKeep(
  q: Query,
  run: Pick<RestoreRun, 'tenantId' | 'at' | 'options'>,
  preview: JsonObject,
): Promise<{ ids: string[]; times: string[] }> {
  const named = asObject(asObject(preview.deleted).comments);
  const rows = await q(
    `select c.id::text as id,
            to_char(c.deleted_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at
       from tenant.comments c
      where c.tenant_id = $1::uuid and c.deleted_at > $2::timestamptz - ${BEGAN_BEFORE}
        and ($3::boolean
          or c.id = any($4::uuid[])
          or case when $5::boolean then c.id <> all($6::uuid[])
                  else c.deleted_at > $7::timestamptz end)`,
    [
      run.tenantId,
      run.at.toISOString(),
      run.options.keepDeleted === 'all',
      texts(run.options.keepDeleted),
      named.complete === true,
      texts(named.ids),
      typeof preview.askedAt === 'string' ? preview.askedAt : run.at.toISOString(),
    ],
  );
  return { ids: rows.map((r) => String(r.id)), times: rows.map((r) => String(r.at)) };
}

/** After the rows are replaced: the comments are as their deletion left them. Answers how many. */
export async function keepComments(
  q: Query,
  tenantId: string,
  kept: { ids: string[]; times: string[] },
): Promise<number> {
  if (kept.ids.length === 0) return 0;
  const rows = await q(
    `update tenant.comments c set deleted_at = k.at, body = '', mentions = '{}'
       from unnest($2::uuid[], $3::timestamptz[]) k(id, at)
      where c.tenant_id = $1::uuid and c.id = k.id and c.deleted_at is null
      returning 1 as one`,
    [tenantId, kept.ids, kept.times],
  );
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
    events: (indexRows) => [{ topic: INDEX_DROPPED, payload: { runId: run.id, indexRows } }],
  });
}
