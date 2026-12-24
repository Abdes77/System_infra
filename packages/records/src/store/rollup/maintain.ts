// The writes to stored totals (docs/design/part-32.md 2.9, track TS9B): applying records, building
// from existing records in batches, the state of a rollup and the deletion of a switched-off one.
//
// It reads every record of a type WITHOUT a policy: only maintenance code may import it
// (`@erp/records/rollup-maintenance`, the check `rollup-importers`).
//
// Rules of every caller:
// - a write happens in the `apply` of a `commitChange` that first took `lockTotals` and then read
//   the rollups again with `storedRollups`; what was read before the lock is not trusted;
// - a rollup may be switched off without that lock (`switchOffRollupsOf`). So every update of a
//   rollup names the state it expects and throws `TotalsBusy` when it matched no row: let it out
//   of `apply`, the change is then rolled back. `disabled` and `failed` are final: a rollup is
//   switched on again only as a new one with a new id;
// - the text of a database error may quote a record's value: log its code, never its message.
//
// No SQL on the three tables is written outside this folder.
import { readChanges, type TenantReadTx, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import type { RecordTypeDef } from '../../contract.ts';
import { TOTALS_BATCH, TOTALS_MAX_DIMS, TOTALS_MIN_SAVING } from '../../rollup/constants.ts';
import { definitionAllowed, type RollupDefinition } from '../../rollup/match.ts';
import type { PlannedRollup, RollupDef } from '../../rollup/types.ts';
import { fieldSql } from '../../sql/field-sql.ts';
import { tableOf } from '../get.ts';

/** From this many members a built rollup must save enough rows (`TOTALS_MIN_SAVING`). */
export const TOTALS_SAVING_FROM = 10_000;
/** At most this many members, and as many rows, are deleted per `purgeBatch`. */
export const TOTALS_PURGE_BATCH = 5_000;

/** A row of `tenant.totals_rollups`: the definition, its state and how far each work on it is. */
export interface StoredRollup extends RollupDef {
  source: 'plan' | 'staff';
  reason: string | null;
  epoch: number;
  cursorTxid: bigint;
  syncedAt: Date | null;
  backfillAfter: string | null;
  unneededSince: Date | null;
  checkedAt: Date | null;
  checkAfter: string | null;
  /** The key of the last stored row compared: the bucket as PostgreSQL's text, `kh` as hex. */
  checkRow: { bucket: string; kh: string } | null;
  createdAt: Date;
}

/** The tenant's lock is held elsewhere, or a rollup is no longer in the state the work expects. */
export class TotalsBusy extends Error {
  constructor(message = 'stored totals: the lock of the tenant is held elsewhere') {
    super(message);
    this.name = 'TotalsBusy';
  }
}

const switchedOff = () => new TotalsBusy('stored totals: a rollup is not in the expected state');

/**
 * A change would leave stored rows of a rollup with fewer records than none, or take a record from
 * a row that is not there: the rows do not hold what the members say, so the rollup is to be built
 * again (`rebuildRollups`, reason `mismatch`). Its message holds the id and a count only.
 */
export class TotalsMismatch extends Error {
  readonly rollupId: string;
  constructor(rollupId: string, rows: number) {
    super(`stored totals: ${rows} rows of rollup ${rollupId} would count records they never held`);
    this.name = 'TotalsMismatch';
    this.rollupId = rollupId;
  }
}

/**
 * True for an error of the database about a value it refuses (SQLSTATE class 22: a text that is
 * no date in a date field, a number out of range). Its message may hold that value.
 */
export function isDataError(error: unknown): boolean {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' && /^22[0-9A-Z]{3}$/.test(code);
}

/**
 * The tenant's lock on its stored totals, held until the transaction ends. `wait` (default) waits
 * for it; `try` throws `TotalsBusy` when another transaction holds it.
 */
export async function lockTotals(tx: TenantWriteTx, mode: 'wait' | 'try' = 'wait'): Promise<void> {
  const key = `hashtextextended('erp.totals:' || ($1::uuid)::text, 0)`;
  if (mode === 'wait') {
    await tx.query(`select pg_advisory_xact_lock(${key})`, [tx.tenantId]);
    return;
  }
  const [row] = await tx.query<{ got: boolean }>(
    `select pg_try_advisory_xact_lock(${key}) as got`,
    [tx.tenantId],
  );
  if (row?.got !== true) throw new TotalsBusy();
}

/** The columns of `RollupDef`, for a select list over `tenant.totals_rollups`. For this folder only. */
export const DEFINITION_COLUMNS = `id::text, type_id::text, date_field, grain, dims, measures,
  def_hash, state, row_count::text, member_count::text`;

/** A row of `DEFINITION_COLUMNS`. */
export interface RawDefinition extends Record<string, unknown> {
  id: string;
  type_id: string;
  date_field: string | null;
  grain: RollupDef['grain'];
  dims: string[];
  measures: string[];
  def_hash: string;
  state: RollupDef['state'];
  row_count: string;
  member_count: string;
}

export const definitionOf = (r: RawDefinition): RollupDef => ({
  id: r.id,
  typeId: r.type_id,
  dateField: r.date_field,
  grain: r.grain,
  dims: r.dims,
  measures: r.measures,
  defHash: r.def_hash,
  state: r.state,
  rowCount: Number(r.row_count),
  memberCount: Number(r.member_count),
});

interface RawRollup extends RawDefinition {
  source: StoredRollup['source'];
  reason: string | null;
  epoch: number;
  cursor_txid: string;
  synced_at: Date | null;
  backfill_after: string | null;
  unneeded_since: Date | null;
  checked_at: Date | null;
  check_after: string | null;
  check_bucket: string | null;
  check_kh: string | null;
  created_at: Date;
}

/** The tenant's rollups by id (the order they were made in); an absent member selects all. */
export async function storedRollups(
  tx: TenantReadTx,
  sel: {
    ids?: readonly string[];
    typeId?: string;
    states?: readonly RollupDef['state'][];
  } = {},
): Promise<StoredRollup[]> {
  const params: unknown[] = [tx.tenantId];
  const where = ['tenant_id = $1::uuid'];
  if (sel.ids) where.push(`id = any($${params.push([...sel.ids])}::uuid[])`);
  if (sel.typeId !== undefined) where.push(`type_id = $${params.push(sel.typeId)}::uuid`);
  if (sel.states) where.push(`state = any($${params.push([...sel.states])}::text[])`);
  const rows = await tx.query<RawRollup>(
    `select ${DEFINITION_COLUMNS}, source, reason, epoch, cursor_txid::text, synced_at,
            backfill_after::text, unneeded_since, checked_at, check_after::text,
            check_bucket::text, encode(check_kh, 'hex') as check_kh, created_at
       from tenant.totals_rollups
      where ${where.join(' and ')}
      order by id`,
    params,
  );
  return rows.map((r) => ({
    ...definitionOf(r),
    source: r.source,
    reason: r.reason,
    epoch: Number(r.epoch),
    cursorTxid: BigInt(r.cursor_txid),
    syncedAt: r.synced_at,
    backfillAfter: r.backfill_after,
    unneededSince: r.unneeded_since,
    checkedAt: r.checked_at,
    checkAfter: r.check_after,
    checkRow:
      r.check_bucket === null || r.check_kh === null
        ? null
        : { bucket: r.check_bucket, kh: r.check_kh },
    createdAt: r.created_at,
  }));
}

/** Above every transaction number: `readChanges` from here gives the epoch and horizon, no row. */
const NO_CHANGES = 9_223_372_036_854_775_807n;

/**
 * Stores a definition as a new rollup in `building`, kept up to date from now on (the feed's
 * horizon and epoch); its id, or null when an active rollup of the type has the same hash. Rows of
 * the same type and hash in `disabled` or `failed` that hold no data any more are deleted first.
 */
export async function insertRollup(
  tx: TenantWriteTx,
  def: PlannedRollup,
  source: 'plan' | 'staff',
): Promise<string | null> {
  await tx.query(
    `delete from tenant.totals_rollups t
      where t.tenant_id = $1::uuid and t.type_id = $2::uuid and t.def_hash = $3
        and t.state in ('disabled', 'failed')
        and not exists (select 1 from tenant.totals_rollup_members m
                         where m.tenant_id = $1::uuid and m.rollup_id = t.id)
        and not exists (select 1 from tenant.totals_rollup_rows s
                         where s.tenant_id = $1::uuid and s.rollup_id = t.id)`,
    [tx.tenantId, def.typeId, def.defHash],
  );
  const { epoch, horizon } = await readChanges(tx, NO_CHANGES);
  const [row] = await tx.query<{ id: string }>(
    `insert into tenant.totals_rollups (tenant_id, id, type_id, date_field, grain, dims, measures,
       def_hash, source, state, epoch, cursor_txid)
     values ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6::text[], $7::text[], $8, $9, 'building',
       $10::int, $11::bigint)
     on conflict (tenant_id, type_id, def_hash) where state in ('building', 'live') do nothing
     returning id::text`,
    [
      tx.tenantId,
      newId(),
      def.typeId,
      def.dateField,
      def.grain,
      [...def.dims],
      [...def.measures],
      def.defHash,
      source,
      epoch,
      horizon.toString(),
    ],
  );
  return row?.id ?? null;
}

/**
 * Updates rollups that are in one of the states `from`; how many. Throws `TotalsBusy` when none of
 * them is (any more). `set` may use the parameters from `$4` on. For this folder only: the one way
 * a rollup row is changed under the lock.
 */
export async function updateRollups(
  tx: TenantWriteTx,
  ids: readonly string[],
  from: readonly RollupDef['state'][],
  set: string,
  params: readonly unknown[],
): Promise<number> {
  if (ids.length === 0) return 0;
  const rows = await tx.query(
    `update tenant.totals_rollups set ${set}, updated_at = now()
      where tenant_id = $1::uuid and id = any($2::uuid[]) and state = any($3::text[])
      returning id`,
    [tx.tenantId, [...ids], [...from], ...params],
  );
  if (rows.length === 0) throw switchedOff();
  return rows.length;
}

/** The states in which a rollup is kept up to date. */
export const ACTIVE = ['building', 'live'] as const;
/** Whether a rollup is kept up to date: `building` or `live`. */
export const isActive = (rollup: Pick<RollupDef, 'state'>): boolean =>
  ACTIVE.some((state) => state === rollup.state);

/**
 * Moves rollups to `state` with the reason; how many. `live` is reached from `building` only,
 * `disabled` and `failed` from `building` and `live`: a rollup in any other state is left as it
 * is, and `TotalsBusy` is thrown when that is so for all of `ids`.
 */
export function setRollupState(
  tx: TenantWriteTx,
  ids: readonly string[],
  state: 'live' | 'disabled' | 'failed',
  reason: string | null,
): Promise<number> {
  const from = state === 'live' ? (['building'] as const) : ACTIVE;
  return updateRollups(tx, ids, from, 'state = $4, reason = $5', [state, reason]);
}

/** Notes since when active rollups are not needed by any published block; null: needed. */
export async function markUnneeded(
  tx: TenantWriteTx,
  ids: readonly string[],
  at: Date | null,
): Promise<void> {
  await updateRollups(tx, ids, ACTIVE, 'unneeded_since = $4::timestamptz', [at]);
}

/** Saves how far the daily comparison of an active rollup is, and when it was last complete. */
export async function saveCheck(
  tx: TenantWriteTx,
  id: string,
  c: { checkedAt?: Date; checkRow: StoredRollup['checkRow']; checkAfter: string | null },
): Promise<void> {
  await updateRollups(
    tx,
    [id],
    ACTIVE,
    `checked_at = coalesce($4::timestamptz, checked_at), check_bucket = $5::text::timestamptz,
     check_kh = decode($6::text, 'hex'), check_after = $7::uuid`,
    [c.checkedAt ?? null, c.checkRow?.bucket ?? null, c.checkRow?.kh ?? null, c.checkAfter],
  );
}

/** The columns `k1` to `k4`, each with the alias in front. */
const keysOf = (alias: string) =>
  Array.from({ length: TOTALS_MAX_DIMS }, (_, i) => `${alias}.k${i + 1}`).join(', ');

/** Throws for a definition the type does not allow (any more). */
function checkDefinition(rollup: RollupDefinition, type: RecordTypeDef): void {
  if (rollup.typeId !== type.id || !definitionAllowed(rollup, type)) {
    throw new Error('stored totals: the record type does not allow this definition');
  }
}

/**
 * What one record adds to a rollup, as the select list `bucket, k1, k2, k3, k4, v` over the row
 * alias `r`: the only place that says so. No value passes through JavaScript. Throws for a
 * definition the type does not allow (any more).
 */
export function contributionSql(rollup: RollupDefinition, type: RecordTypeDef): string {
  checkDefinition(rollup, type);
  const none = `'-infinity'::timestamptz`;
  let bucket = none;
  if (rollup.dateField !== null) {
    const { sql } = fieldSql(type, rollup.dateField);
    bucket =
      rollup.grain === 'day'
        ? `coalesce((${sql})::timestamp at time zone 'UTC', ${none})`
        : `coalesce(date_trunc('hour', (${sql}) at time zone 'UTC') at time zone 'UTC', ${none})`;
  }
  const keys = Array.from({ length: TOTALS_MAX_DIMS }, (_, i) => {
    const ref = rollup.dims[i];
    const value =
      ref === undefined
        ? `'null'::jsonb`
        : `coalesce(to_jsonb(${fieldSql(type, ref).sql}), 'null'::jsonb)`;
    return `${value} as k${i + 1}`;
  });
  // `fieldSql` refuses a ref that is neither a system field nor a UUID, so it is a safe literal.
  const values = rollup.measures.map((ref) => {
    const f = fieldSql(type, ref);
    const currency = f.currencySql ? `coalesce(${f.currencySql}, '')` : `''`;
    return `case when ${f.sql} is null then '{}'::jsonb else jsonb_build_object('${ref}',
      jsonb_build_object(${currency}, jsonb_build_array(${f.sql}, 1))) end`;
  });
  const v = values.length > 0 ? values.map((x) => `(${x})`).join(' || ') : `'{}'::jsonb`;
  return `${bucket} as bucket, ${keys.join(', ')}, ${v} as v`;
}

/**
 * Runs one statement planned without a sort wherever another plan exists, and never compiled (JIT);
 * the transaction's two settings are put back after it. A statement that fails ends the
 * transaction, and the settings with it. For this folder only.
 */
export async function forLookups<T>(tx: TenantReadTx, run: () => Promise<T>): Promise<T> {
  const set = (sort: string, jit: string) =>
    tx.query<{ sort: string; jit: string }>(
      `select s.sort, s.jit, set_config('enable_sort', $1, true), set_config('jit', $2, true)
         from (select current_setting('enable_sort') as sort,
                      current_setting('jit') as jit offset 0) s`,
      [sort, jit],
    );
  const [before] = await set('off', 'off');
  const result = await run();
  await set(before?.sort ?? 'on', before?.jit ?? 'on');
  return result;
}

/**
 * Makes the stored rows hold exactly what the records `ids` contribute now, whatever was applied
 * before; how many of them changed anything. A record changed when it is live and not a member, a
 * member and not live, or its version differs from its member's. The caller holds the lock.
 * Throws `TotalsMismatch` when a stored row lacks what a member is to be taken from.
 *
 * One statement: the records and their members, the sum of what is added and what is taken away
 * per stored row, then the rows and the members. What is added and what is taken away reach
 * `tenant.totals_add` apart: their difference has no entry where the counts cancel out, and
 * would lose a changed sum. The rows are grouped by `kh` too, because `1` and `1.0` are equal as
 * `jsonb` and have different keys.
 *
 * A rollup being built has no statistics yet, and a join planned without them reads the whole
 * rollup for every batch. So members and rows are looked up one key at a time (the member by the
 * order of its primary key: its other index looks as good to such a plan and is not), and deleted
 * by their address (`ctid`, which nobody else moves under the lock) only when there is one to go.
 * The order alone does not decide it: a rollup the statistics do not know counts as one member, and
 * then reading it whole and sorting looks cheaper, for every single record. `forLookups` excludes
 * that plan; nothing else in the statement needs a sort. The same missing statistics, with an index
 * that kept the size it had before a large rollup was deleted, price each lookup at thousands of
 * times its cost: PostgreSQL then compiled the statement for up to seconds to run it for a
 * millisecond, so it is never compiled.
 */
export async function applyRecords(
  tx: TenantWriteTx,
  rollup: StoredRollup,
  type: RecordTypeDef,
  ids: readonly string[],
): Promise<{ applied: number }> {
  if (ids.length > TOTALS_BATCH) {
    throw new RangeError(`applyRecords: at most ${TOTALS_BATCH} ids per call`);
  }
  if (ids.length === 0) return { applied: 0 };
  const [r] = await forLookups(tx, () =>
    tx.query<{
      changed: number;
      members: number;
      rows: number;
      broken: number;
    }>(
      `with live as materialized (
       select r.id, r.version, ${contributionSql(rollup, type)}
         from ${tableOf(type)} r
        where r.tenant_id = $1::uuid and r.type_id = $3::uuid and r.id = any($4::uuid[])
          and r.deleted_at is null
     ), old as materialized (
       select m.record_id, m.at, m.version, m.bucket, m.kh, ${keysOf('m')}, m.v
         from (select distinct u.id from unnest($4::uuid[]) as u(id)) i
        cross join lateral (
          select t.ctid as at, t.* from tenant.totals_rollup_members t
           where t.tenant_id = $1::uuid and t.rollup_id = $2::uuid and t.record_id >= i.id
           order by t.record_id
           limit 1
        ) m
        where m.record_id = i.id
     ), changed as materialized (
       select l.*, o.at as old_at, o.bucket as old_bucket, o.kh as old_kh, o.k1 as old_k1,
              o.k2 as old_k2, o.k3 as old_k3, o.k4 as old_k4, o.v as old_v
         from live l full join old o on o.record_id = l.id
        where l.id is null or o.record_id is null or l.version <> o.version
     ), moved as (
       select c.bucket, tenant.totals_key(${keysOf('c')}) as kh, ${keysOf('c')}, c.v, 1 as sign
         from changed c where c.id is not null
       union all
       select c.old_bucket, c.old_kh, c.old_k1, c.old_k2, c.old_k3, c.old_k4, c.old_v, -1
         from changed c where c.old_at is not null
     ), delta as (
       select x.bucket, x.kh, ${keysOf('x')}, sum(x.sign) as n,
              tenant.totals_sum(x.v) filter (where x.sign = 1) as added,
              tenant.totals_sum(x.v) filter (where x.sign = -1) as taken,
              bool_or(x.sign = -1) as takes
         from moved x
        group by x.bucket, x.kh, ${keysOf('x')}
     ), next as materialized (
       select d.bucket, d.kh, ${keysOf('d')}, s.at, coalesce(s.n, 0) + d.n as n,
              tenant.totals_add(
                tenant.totals_add(coalesce(s.v, '{}'), d.added, 1), d.taken, -1) as v,
              coalesce(s.n, 0) + d.n < 0 or (s.at is null and d.takes) as broken
         from delta d
         left join lateral (
           select t.ctid as at, t.n, t.v from tenant.totals_rollup_rows t
            where t.tenant_id = $1::uuid and t.rollup_id = $2::uuid
              and t.bucket = d.bucket and t.kh = d.kh
            limit 1
         ) s on true
        where d.n <> 0 or d.added <> d.taken
     ), emptied as (
       delete from tenant.totals_rollup_rows t
        where t.tenant_id = $1::uuid and t.rollup_id = $2::uuid
          and exists (select 1 from next x where x.n = 0)
          and t.ctid = any(array(select x.at from next x where x.n = 0))
     ), written as (
       insert into tenant.totals_rollup_rows
         (tenant_id, rollup_id, bucket, k1, k2, k3, k4, n, v)
       select $1::uuid, $2::uuid, x.bucket, ${keysOf('x')}, x.n, x.v from next x where x.n > 0
       on conflict (tenant_id, rollup_id, bucket, kh)
       do update set n = excluded.n, v = excluded.v
     ), gone as (
       delete from tenant.totals_rollup_members m
        where m.tenant_id = $1::uuid and m.rollup_id = $2::uuid
          and exists (select 1 from changed c where c.id is null)
          and m.ctid = any(array(select c.old_at from changed c where c.id is null))
     ), kept as (
       insert into tenant.totals_rollup_members
         (tenant_id, rollup_id, record_id, version, bucket, k1, k2, k3, k4, v)
       select $1::uuid, $2::uuid, c.id, c.version, c.bucket, ${keysOf('c')}, c.v
         from changed c where c.id is not null
       on conflict (tenant_id, rollup_id, record_id)
       do update set version = excluded.version, bucket = excluded.bucket, k1 = excluded.k1,
         k2 = excluded.k2, k3 = excluded.k3, k4 = excluded.k4, v = excluded.v
     )
     select c.changed, c.members, x.rows, x.broken
       from (select count(*)::int as changed,
                    coalesce(sum((id is not null)::int - (old_at is not null)::int), 0)::int as members
               from changed) c,
            (select (count(*) filter (where at is null and n > 0)
                     - count(*) filter (where at is not null and n = 0))::int as rows,
                    count(*) filter (where broken)::int as broken
               from next) x`,
      [tx.tenantId, rollup.id, type.id, [...ids]],
    ),
  );
  if (!r || r.changed === 0) return { applied: 0 };
  if (r.broken > 0) throw new TotalsMismatch(rollup.id, r.broken);
  await updateRollups(
    tx,
    [rollup.id],
    ACTIVE,
    'row_count = row_count + $4::int, member_count = member_count + $5::int',
    [r.rows, r.members],
  );
  return { applied: r.changed };
}

/** Below every record id. For this folder only. */
export const FIRST_ID = '00000000-0000-0000-0000-000000000000';

/**
 * The next batch of building a rollup from the live records of its type, in the order of their
 * ids; the position is stored with it, so the work may stop after any batch. Without a record left
 * the rollup becomes `live`, or `disabled` (`no_saving`) when it holds too many rows for its
 * members. The position is read here, not taken from `rollup`. Throws `TotalsBusy` when the rollup
 * is not in `building` (any more). The caller holds the lock.
 */
export async function buildBatch(
  tx: TenantWriteTx,
  rollup: StoredRollup,
  type: RecordTypeDef,
): Promise<{ built: number; state: 'building' | 'live' | 'disabled' }> {
  const [now] = await storedRollups(tx, { ids: [rollup.id], states: ['building'] });
  if (!now) throw switchedOff();
  checkDefinition(now, type);
  const page = await tx.query<{ id: string }>(
    `select r.id::text from ${tableOf(type)} r
      where r.tenant_id = $1::uuid and r.type_id = $2::uuid and r.deleted_at is null
        and r.id > $3::uuid
      order by r.id
      limit $4::int`,
    [tx.tenantId, type.id, now.backfillAfter ?? FIRST_ID, TOTALS_BATCH],
  );
  const last = page.at(-1);
  if (last) {
    const ids = page.map((r) => r.id);
    await applyRecords(tx, now, type, ids);
    await updateRollups(tx, [now.id], ['building'], 'backfill_after = $4::uuid', [last.id]);
    return { built: ids.length, state: 'building' };
  }
  if (now.memberCount >= TOTALS_SAVING_FROM && now.rowCount * TOTALS_MIN_SAVING > now.memberCount) {
    await setRollupState(tx, [now.id], 'disabled', 'no_saving');
    return { built: 0, state: 'disabled' };
  }
  await setRollupState(tx, [now.id], 'live', null);
  return { built: 0, state: 'live' };
}

/**
 * Deletes at most `TOTALS_PURGE_BATCH` members and as many rows of a rollup in `disabled` or
 * `failed`, its counts with them: how many were deleted, and whether any are left. The rollup
 * itself stays (`insertRollup` deletes it). Throws for a rollup in any other state and for an
 * unknown id. The caller holds the lock.
 */
export async function purgeBatch(
  tx: TenantWriteTx,
  rollupId: string,
): Promise<{ deleted: number; more: boolean }> {
  const off = ['disabled', 'failed'] as const;
  const [rollup] = await storedRollups(tx, { ids: [rollupId], states: off });
  if (!rollup) throw new Error('purgeBatch: the rollup is not switched off');
  // Each delete names its rows by their address in an array built once: one pass, no join.
  const remove = async (table: string): Promise<number> => {
    const [row] = await tx.query<{ n: number }>(
      `with gone as (
         delete from ${table}
          where tenant_id = $1::uuid and rollup_id = $2::uuid
            and ctid = any(array(select t.ctid from ${table} t
                                  where t.tenant_id = $1::uuid and t.rollup_id = $2::uuid
                                  limit $3::int))
          returning 1)
       select count(*)::int as n from gone`,
      [tx.tenantId, rollupId, TOTALS_PURGE_BATCH],
    );
    return row?.n ?? 0;
  };
  const members = await remove('tenant.totals_rollup_members');
  const rows = await remove('tenant.totals_rollup_rows');
  const [left] = await tx.query<{ members: boolean; rows: boolean }>(
    `select exists (select 1 from tenant.totals_rollup_members
                     where tenant_id = $1::uuid and rollup_id = $2::uuid) as members,
            exists (select 1 from tenant.totals_rollup_rows
                     where tenant_id = $1::uuid and rollup_id = $2::uuid) as rows`,
    [tx.tenantId, rollupId],
  );
  const leftOf = (any: boolean | undefined, count: number, deleted: number) =>
    any ? Math.max(count - deleted, 1) : 0;
  await updateRollups(tx, [rollupId], off, 'member_count = $4::bigint, row_count = $5::bigint', [
    leftOf(left?.members, rollup.memberCount, members),
    leftOf(left?.rows, rollup.rowCount, rows),
  ]);
  return { deleted: members + rows, more: left?.members === true || left?.rows === true };
}
