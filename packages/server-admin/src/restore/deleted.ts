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
// the record it followed (`cause`), so they are found over every level. The restore replaces the
// history, so the swap carries these rows over (F12-23). A record that two rules would have deleted
// has the name of only one; it stays with either (F12-24): the values it was deleted with and the
// restored ones are asked for a `cascade` link to a kept record too. A restored record that still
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
import type { EffectiveConfig } from '@erp/config';
import {
  commitChange,
  getTenantDb,
  type Json,
  type JsonObject,
  OUTBOX_SOURCE,
  type Row,
  type SqlRunner,
  type TenantDb,
} from '@erp/db';
import { carryDeletes, type DeleteRow, lastDeletes } from '@erp/records';
import type { PhaseContext, RestoreRun } from './engine.ts';
import { RestoreRefusal } from './errors.ts';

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
   * Per kept record whose delete rules have not had their turn yet: the records the rule `cascade`
   * may still delete, those that point at it now and, over every level, at them.
   */
  pending: ReadonlyMap<string, readonly string[]>;
  /** The other records deleted by a rule: `keepDeleted` asks their restored links. */
  others: readonly Follower[];
  /** The history rows of the deletions of all of them. */
  history: readonly DeleteRow[];
}

/** A record deleted by a rule: when, and the records it was deleted for. */
interface Follower {
  id: string;
  at: string;
  after: readonly string[];
}

/** A transaction of the tenant, for the reads and writes of the record store's own tables. */
type Tx = SqlRunner & { readonly tenantId: string };

/** The link fields with the rule `cascade` of the configurations given, those of any of them. */
export function cascadeFields(sides: readonly (EffectiveConfig | null)[]): string[] {
  const ids = new Set<string>();
  for (const side of sides) {
    for (const object of side?.objects ?? []) {
      if (object.kind === 'field' && object.body.onDelete === 'cascade') ids.add(object.id);
    }
  }
  return [...ids].sort();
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
/** More ids than this do not go into a job's payload: the run ends `DELETE_RULES_WAITING`. */
const PENDING_MAX = 1_000;
/** Too many records wait for the delete rules of a kept record: they run first (F12-24). */
export const DELETE_RULES_WAITING = 'delete_rules_waiting';

/** Under the swap's lock, before the rows are replaced: the live deletions that stay. */
export async function deletedToKeep(
  tx: Tx,
  run: Pick<RestoreRun, 'tenantId' | 'at' | 'options'>,
  table: RecordTable,
  preview: JsonObject,
  cascade: readonly string[],
): Promise<KeptDeletions> {
  const q: Query = (text, params) => tx.query(text, params ?? []);
  const deleted = asObject(preview.deleted);
  const all = run.options.keepDeleted === 'all';
  const rows = await q(
    `with recursive gone as materialized (
       select r.id, r.type_id, r.deleted_at, r.data from tenant.${table} r
        where r.tenant_id = $1::uuid and r.deleted_at > $2::timestamptz - ${BEGAN_BEFORE}),
     root as materialized (
       select g.id from gone g
        where $4::boolean
           or g.id = any($3::uuid[])
           or case when $5::boolean then g.id <> all($6::uuid[])
                   else g.deleted_at > $7::timestamptz end),
     caused as materialized (
       select g.id, g.data, v.cause
         from gone g
         join lateral (
           select h.cause from tenant.record_versions h
            where h.tenant_id = $1::uuid and h.type_id = g.type_id and h.record_id = g.id
              and h.action = 'delete'
            order by h.version desc limit 1) v on v.cause ->> 'kind' = 'link'),
     -- The record named, those an earlier restore added, and what it still pointed at.
     followed as materialized (
       select c.id, c.cause ->> 'recordId' as after from caused c
       union
       select c.id, a.id from caused c
         cross join lateral jsonb_array_elements_text(
           case jsonb_typeof(c.cause -> 'also') when 'array' then c.cause -> 'also'
                else '[]'::jsonb end) a(id)
       union
       select c.id, p.id from caused c
         cross join lateral unnest($8::text[]) f(id)
         cross join lateral jsonb_array_elements_text(
           case jsonb_typeof(c.data -> f.id) when 'array' then c.data -> f.id
                when 'string' then jsonb_build_array(c.data -> f.id)
                else '[]'::jsonb end) p(id)),
     kept as (
       select id from root
       union
       select f.id from kept k join followed f on f.after = k.id::text)
     select g.id::text as id, g.type_id::text as type_id,
            to_char(g.deleted_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at,
            k.id is not null as kept,
            g.id not in (select id from root) as along,
            array(select f.after from followed f where f.id = g.id) as after
       from gone g left join kept k on k.id = g.id
      where k.id is not null or g.id in (select id from caused)
      order by g.id`,
    [
      run.tenantId,
      run.at.toISOString(),
      texts(run.options.keepDeleted),
      all,
      deleted.complete === true,
      texts(deleted.ids),
      typeof preview.askedAt === 'string' ? preview.askedAt : run.at.toISOString(),
      [...cascade],
    ],
  );
  const kept = rows.filter((r) => r.kept === true);
  const ids = kept.map((r) => String(r.id));
  const history = await lastDeletes(
    tx,
    rows.map((r) => String(r.type_id)),
    rows.map((r) => String(r.id)),
  );
  const after = new Map(rows.map((r) => [String(r.id), (r.after as unknown[]).map(String)]));
  return {
    ids,
    times: kept.map((r) => String(r.at)),
    along: new Set(kept.filter((r) => r.along === true).map((r) => String(r.id))),
    pending: await rulesUnderWay(q, run.tenantId, table, ids, cascade),
    others: rows
      .filter((r) => r.kept !== true)
      .map((r) => ({ id: String(r.id), at: String(r.at), after: after.get(String(r.id)) ?? [] })),
    history: history.map(({ recordId, row }) => ({
      recordId,
      row: withAlso(row, after.get(recordId) ?? [], new Set(ids)),
    })),
  };
}

/**
 * The history row of a deletion with the kept records the record pointed at when it was deleted,
 * beside the one its cause names: the restored values, all the next restore sees, may lack them.
 */
function withAlso(
  row: JsonObject,
  after: readonly string[],
  kept: ReadonlySet<string>,
): JsonObject {
  const cause = asObject(row.cause);
  const also = after.filter((id) => id !== cause.recordId && kept.has(id));
  if (cause.kind !== 'link' || also.length === 0) return row;
  return { ...row, cause: { ...cause, also: also.sort() } };
}

/**
 * Per record of `ids` whose delete rules still wait in the outbox: the records that point at it now
 * through a field of `cascade`, and at those, over every level.
 */
async function rulesUnderWay(
  q: Query,
  tenantId: string,
  table: RecordTable,
  ids: readonly string[],
  cascade: readonly string[],
): Promise<Map<string, string[]>> {
  if (ids.length === 0 || cascade.length === 0) return new Map();
  const rows = await q(
    `with recursive waiting as materialized (
       select w.id from unnest($2::uuid[]) w(id)
        where w.id::text in (
          select coalesce(o.payload ->> 'id', o.payload ->> 'recordId') from ${OUTBOX_SOURCE} o
           where o.tenant_id = $1::uuid and o.processed_at is null
             and o.topic in ('record.deleted', 'job.${DELETE_RULES_JOB}'))),
     pointing as (
       select w.id as top, w.id from waiting w
       union
       select p.top, l.from_record_id
         from pointing p
         join tenant.record_links l
           on l.tenant_id = $1::uuid and l.to_record_id = p.id and l.field_id = any($3::uuid[])
         join tenant.${table} r
           on r.tenant_id = l.tenant_id and r.id = l.from_record_id and r.deleted_at is null)
     select p.top::text as id, array_agg(p.id::text) as pointing
       from pointing p where p.id <> p.top group by p.top`,
    [tenantId, ids, cascade],
  );
  const pending = new Map(rows.map((r) => [String(r.id), (r.pointing as unknown[]).map(String)]));
  // Without the list the rules could delete a record that has moved away and is live.
  if ([...pending.values()].some((list) => list.length > PENDING_MAX)) {
    throw new RestoreRefusal(DELETE_RULES_WAITING);
  }
  return pending;
}

/**
 * After the rows are replaced: only the rules of the kept record itself obey the list of its job.
 * Those of the records it deletes follow every link, so a restored record that had moved away from
 * one of these would be deleted while it is live. The rules have to end first (F12-24).
 */
async function checkLaterLevels(
  q: Query,
  tenantId: string,
  table: RecordTable,
  pending: KeptDeletions['pending'],
  cascade: readonly string[],
): Promise<void> {
  const members = [...new Set([...pending.values()].flat())];
  if (members.length === 0) return;
  const reached = await q(
    `select 1 from tenant.record_links l
       join tenant.${table} r
         on r.tenant_id = l.tenant_id and r.id = l.from_record_id and r.deleted_at is null
      where l.tenant_id = $1::uuid and l.to_record_id = any($2::uuid[])
        and l.field_id = any($3::uuid[]) and l.from_record_id <> all($2::uuid[])
      limit 1`,
    [tenantId, members, cascade],
  );
  if (reached.length > 0) throw new RestoreRefusal(DELETE_RULES_WAITING);
}

/** The records of `others` whose restored links with the rule `cascade` lead to a kept deletion. */
async function stillLinked(
  q: Query,
  tenantId: string,
  kept: KeptDeletions,
  cascade: readonly string[],
): Promise<Follower[]> {
  if (kept.others.length === 0 || kept.ids.length === 0) return [];
  const reasons = new Map(kept.others.map((o) => [o.id, new Set(o.after)]));
  const links = await q(
    `select l.from_record_id::text as id, l.to_record_id::text as "to" from tenant.record_links l
      where l.tenant_id = $1::uuid and l.from_record_id = any($2::uuid[])
        and l.field_id = any($3::uuid[])`,
    [tenantId, [...reasons.keys()], cascade],
  );
  for (const l of links) reasons.get(String(l.id))?.add(String(l.to));
  const stay = new Set(kept.ids);
  const added: Follower[] = [];
  let left = [...kept.others];
  for (let before = -1; before !== added.length; ) {
    before = added.length;
    left = left.filter((other) => {
      if (![...(reasons.get(other.id) ?? [])].some((id) => stay.has(id))) return true;
      stay.add(other.id);
      added.push(other);
      return false;
    });
  }
  return added;
}

/**
 * After the rows are replaced: the records are deleted again. A restored record that points at one
 * of them is left to the job of the delete rules, which writes as every save of the app does.
 */
export async function keepDeleted(
  tx: Tx,
  table: RecordTable,
  kept: KeptDeletions,
  cascade: readonly string[],
): Promise<KeptResult> {
  if (kept.ids.length === 0) return { total: 0, along: 0, rules: [] };
  const { tenantId } = tx;
  const q: Query = (text, params) => tx.query(text, params ?? []);
  const added = await stillLinked(q, tenantId, kept, cascade);
  const along = new Set([...kept.along, ...added.map((a) => a.id)]);
  const rows = await q(
    `update tenant.${table} r set deleted_at = k.at
       from unnest($2::uuid[], $3::timestamptz[]) k(id, at)
      where r.tenant_id = $1::uuid and r.id = k.id and r.deleted_at is null
      returning r.id::text as id, r.type_id::text as type_id`,
    [
      tenantId,
      [...kept.ids, ...added.map((a) => a.id)],
      [...kept.times, ...added.map((a) => a.at)],
    ],
  );
  if (rows.length === 0) return { total: 0, along: 0, rules: [] };
  // Why they are deleted, for the next restore: the history as it was, not a new entry.
  const again = new Set(rows.map((r) => String(r.id)));
  await carryDeletes(
    tx,
    kept.history.filter((h) => again.has(h.recordId)).map((h) => h.row),
  );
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
  await checkLaterLevels(q, tenantId, table, kept.pending, cascade);
  const pointedAt = await q(
    `select distinct k.type_id::text as type_id, k.id::text as id from ${from}
       join tenant.record_links l on l.tenant_id = $1::uuid and l.to_record_id = k.id
      order by id`,
    pairs,
  );
  return {
    total: rows.length,
    along: rows.filter((r) => along.has(String(r.id))).length,
    rules: pointedAt.map((r): JsonObject => {
      const id = String(r.id);
      const pending = kept.pending.get(id) ?? [];
      return { typeId: String(r.type_id), recordId: id, cascade: [...pending] };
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

/** The files taken off a live record since the point that the preview did not name, by id. */
export async function filesNotNamed(
  q: Query,
  run: Pick<RestoreRun, 'tenantId' | 'at'>,
  table: RecordTable,
  preview: JsonObject,
): Promise<string[]> {
  const named = asObject(asObject(preview.deleted).files);
  const known = new Set(texts(named.ids));
  const rows = await q(
    `select f.id::text as id from tenant.file_objects f
      where f.id::text in (${TAKEN.files.live(table)}) and f.tenant_id = $1::uuid
        and ($3::boolean or f.detached_at > $4::timestamptz)`,
    [
      run.tenantId,
      run.at.toISOString(),
      named.complete !== false,
      typeof preview.askedAt === 'string' ? preview.askedAt : run.at.toISOString(),
    ],
  );
  return rows.map((r) => String(r.id)).filter((id) => !known.has(id));
}

/**
 * After the rows are replaced: a file of `filesNotNamed` that is on its record again was never
 * shown to anybody, and it cannot be kept off, so the run ends with nothing changed (F12-20).
 */
export async function checkFiles(q: Query, tenantId: string, ids: readonly string[]) {
  if (ids.length === 0) return;
  const back = await q(TAKEN.files.point, [tenantId, ids]);
  if (back.length > 0) refuseFiles(back.map((r) => String(r.id)));
}

/** The same look when the run has counted: what its own report names beside the preview's. */
export function checkFilesReviewed(report: JsonObject, preview: JsonObject): void {
  const now = asObject(asObject(report.deleted).files);
  const named = asObject(asObject(preview.deleted).files);
  const known = new Set(texts(named.ids));
  if (named.complete === false) return;
  const more = texts(now.ids).filter((id) => !known.has(id));
  if (more.length > 0) refuseFiles(more);
}

function refuseFiles(ids: string[]): never {
  throw new RestoreRefusal(
    'deleted_review_required',
    ids.sort().map((id) => `file:${id}`),
  );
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
