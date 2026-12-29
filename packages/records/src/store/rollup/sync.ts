// Upkeep of stored totals from the change log, their rebuild and the daily comparison
// (docs/design/part-32.md 2.8, 2.9, 2.11, track TS9B). The rules of every caller stand at the top
// of `maintain.ts`; two more hold here:
// - `readPass` runs before the first change-log row of the pass is read, and its answer goes with
//   every batch of that pass. What a pass then proves: every change committed up to `pass.at` is in
//   the stored rows. A change that committed before `pass.at` was visible to every batch; one that
//   was still running then has a number at or above `pass.horizon`, where the next pass starts;
// - a comparison answers whether something is wrong, never what: no value, no key of a value.
import { FEED_EPOCH_SQL, FEED_HORIZON_SQL, type TenantReadTx, type TenantWriteTx } from '@erp/db';
import type { RecordTypeDef, SchemaView } from '../../contract.ts';
import {
  TOTALS_BATCH,
  TOTALS_CHECK_RECORDS,
  TOTALS_REBUILD_AFTER_DAYS,
} from '../../rollup/constants.ts';
import { defHash, definitionAllowed } from '../../rollup/match.ts';
import type { PlannedRollup } from '../../rollup/types.ts';
import { readSettings, tableOf } from '../get.ts';
import {
  ACTIVE,
  applyRecords,
  contributionSql,
  FIRST_ID,
  forLookups,
  insertRollup,
  isActive,
  type StoredRollup,
  setRollupState,
  storedRollups,
  updateRollups,
} from './maintain.ts';

/** With nothing pending a rollup is still marked as synced when it was not for this long. */
export const TOTALS_IDLE_MINUTES = 10;
/** At most this many stored rows per `checkRows`. */
export const TOTALS_CHECK_KEYS = 500;
/** Those rows count at most this many members together, unless the first alone counts more. */
export const TOTALS_CHECK_MEMBERS = 50_000;

/** Where the change log stood when a pass began. */
export interface Pass {
  /** Every transaction with a smaller number had ended. */
  horizon: bigint;
  /** The database's time, read with the horizon (whole milliseconds, rounded down). */
  at: Date;
  /** The epoch of the tenant's change feed. */
  epoch: number;
}

/** The last change-log row a pass has applied. */
export interface PassPosition {
  txid: bigint;
  id: string;
}

export type RebuildReason =
  | 'epoch'
  | 'horizon'
  | 'config'
  | 'mismatch'
  | 'restore'
  | 'staff'
  | 'feature'
  | 'erasure';

/** The horizon, the time and the epoch in one statement, before the first row of a pass is read. */
export async function readPass(tx: TenantReadTx): Promise<Pass> {
  const [row] = await tx.query<{ horizon: string; at: Date; epoch: number }>(
    `select ${FEED_HORIZON_SQL} as horizon, ${FEED_EPOCH_SQL} as epoch,
            date_trunc('milliseconds', clock_timestamp()) as at`,
    [tx.tenantId],
  );
  if (!row) throw new Error('stored totals: the change feed gave no horizon');
  return { horizon: BigInt(row.horizon), at: row.at, epoch: Number(row.epoch) };
}

/**
 * One batch of a pass: applies the records of the next `TOTALS_BATCH` change-log rows from the
 * rollup's cursor on, after the position `after` of the pass (null: from the start), also those at
 * or above the horizon. `next` is the position of the next batch; null: the pass is complete and
 * `cursorTxid` and `syncedAt` say so. Neither ever goes back. The caller holds the lock and passes
 * the rollup as read under it; one that is switched off, or of another epoch than the pass
 * (`rebuildReasonOf`), is left as it is.
 */
export async function syncBatch(
  tx: TenantWriteTx,
  rollup: StoredRollup,
  type: RecordTypeDef,
  pass: Pass,
  after: PassPosition | null,
): Promise<{ applied: number; next: PassPosition | null }> {
  if (!isActive(rollup) || rollup.epoch !== pass.epoch) return { applied: 0, next: null };
  const rows = await tx.query<{ txid: string; id: string; record_id: string }>(
    `select c.txid::text as txid, c.id::text as id, c.record_id::text as record_id
       from tenant.change_log c
      where c.tenant_id = $1::uuid and c.type_id = $2::uuid and c.txid >= $3::bigint
        and (c.txid, c.id) > ($4::bigint, $5::uuid)
      order by c.txid, c.id
      limit $6::int`,
    [
      tx.tenantId,
      rollup.typeId,
      rollup.cursorTxid.toString(),
      (after?.txid ?? 0n).toString(),
      after?.id ?? FIRST_ID,
      TOTALS_BATCH + 1,
    ],
  );
  const batch = rows.slice(0, TOTALS_BATCH);
  const { applied } = await applyRecords(tx, rollup, type, [
    ...new Set(batch.map((r) => r.record_id)),
  ]);
  const last = rows.length > TOTALS_BATCH ? batch.at(-1) : undefined;
  const next = last ? { txid: BigInt(last.txid), id: last.id } : null;
  const done = next !== null && next.txid < pass.horizon ? next.txid : pass.horizon;
  await updateRollups(
    tx,
    [rollup.id],
    ACTIVE,
    `cursor_txid = greatest(cursor_txid, $4::bigint),
     synced_at = greatest(synced_at, $5::timestamptz)`,
    [done.toString(), next === null ? pass.at : null],
  );
  return { applied, next };
}

/**
 * SQL condition: the change log holds a change of a type from a cursor on. The tenant is `$1`; the
 * type and the cursor are SQL expressions. For this folder only.
 */
export const pendingSql = (typeId: string, cursor: string): string =>
  `exists (select 1 from tenant.change_log c
            where c.tenant_id = $1::uuid and c.type_id = ${typeId} and c.txid >= ${cursor})`;

/**
 * Whether a pass has anything to write for this rollup: a change of its type from the cursor on, or
 * no completed pass for `TOTALS_IDLE_MINUTES`. An idle tenant so writes about six times an hour.
 */
export async function syncNeeded(tx: TenantReadTx, rollup: StoredRollup): Promise<boolean> {
  const [row] = await tx.query<{ needed: boolean }>(
    `select $4::timestamptz is null
         or $4::timestamptz < clock_timestamp() - make_interval(mins => $5::int)
         or ${pendingSql('$2::uuid', '$3::bigint')} as needed`,
    [
      tx.tenantId,
      rollup.typeId,
      rollup.cursorTxid.toString(),
      rollup.syncedAt,
      TOTALS_IDLE_MINUTES,
    ],
  );
  return row?.needed === true;
}

const DAY_MS = 86_400_000;

/**
 * Why upkeep cannot go on with a rollup, or null: `epoch` when the transaction numbers started
 * again (or its cursor lies above the horizon, which only that explains), `horizon` when the change
 * log may no longer hold every change since the last pass, `config` when the type is gone, does not
 * allow the definition any more, or gives it another hash. `pass` is read after the rollup, or under
 * the same lock: against an older one a cursor that has moved on would look like a new epoch.
 */
export function rebuildReasonOf(
  rollup: StoredRollup,
  type: RecordTypeDef | undefined,
  pass: Pass,
): 'epoch' | 'horizon' | 'config' | null {
  if (rollup.epoch !== pass.epoch || rollup.cursorTxid > pass.horizon) return 'epoch';
  const synced = rollup.syncedAt ?? rollup.createdAt;
  if (pass.at.getTime() - synced.getTime() > TOTALS_REBUILD_AFTER_DAYS * DAY_MS) return 'horizon';
  if (!type || !definitionAllowed(rollup, type)) return 'config';
  return defHash(rollup, type) === rollup.defHash ? null : 'config';
}

/**
 * Replaces rollups, in the caller's change and under the lock: each active one becomes `disabled`
 * with the reason, and its definition is stored as a new rollup in `building`, with a new id. One
 * that is `disabled` or `failed` already keeps its state and reason and gets a new rollup too; an
 * unknown id is skipped. With `schema` the hash is computed against it, and a definition its type no longer
 * allows gets no new rollup. `inserted` is lower than the ids too when an active rollup has the
 * definition already. An old rollup that holds nothing may be deleted on the way.
 */
export async function rebuildRollups(
  tx: TenantWriteTx,
  ids: readonly string[],
  reason: RebuildReason,
  schema?: SchemaView,
): Promise<{ disabled: number; inserted: number }> {
  const rollups = await storedRollups(tx, { ids });
  const active = rollups.filter(isActive).map((r) => r.id);
  const disabled = await setRollupState(tx, active, 'disabled', reason);
  let inserted = 0;
  for (const { typeId, dateField, grain, dims, measures, defHash: hash, source } of rollups) {
    let def: PlannedRollup = { typeId, dateField, grain, dims, measures, defHash: hash };
    if (schema) {
      const type = schema.types.find((t) => t.id === typeId);
      if (!type || !definitionAllowed(def, type)) continue;
      def = { ...def, defHash: defHash(def, type) };
    }
    if ((await insertRollup(tx, def, source)) !== null) inserted += 1;
  }
  return { disabled, inserted };
}

/** The limits of `checkRows`, smaller in tests. */
export interface CheckRowsLimits {
  keys: number;
  members: number;
}

/**
 * Compares the next stored rows after `rollup.checkRow` with the sums of the members of the same
 * keys: at most `TOTALS_CHECK_KEYS` rows that count at most `TOTALS_CHECK_MEMBERS` members
 * together, at least one row. `next` is the key of the last row compared, or null at the end. A
 * stored row without members and a member without a stored row are wrong too. A rollup that is not
 * active (any more) has nothing to compare: its data is being deleted.
 *
 * One statement, so rows and members are of one moment. Every member is found by its key, one key
 * at a time: the first member key after the row before must be the row's own (`first`), the
 * members of the key are counted (`c`), and each amount of the stored row is compared with the
 * members' sum for that field and currency (`a`). A record has at most one currency per field, so
 * an amount the stored row lacks shows in the number of members with the field (`with_field`).
 * Unfolding the values of every member instead takes about three times as long. `offset 0` keeps
 * the planner from looking up each amount twice. Never compiled (JIT, `readSettings`): see
 * `applyRecords`.
 */
export async function checkRows(
  tx: TenantReadTx,
  rollup: StoredRollup,
  limits: CheckRowsLimits = { keys: TOTALS_CHECK_KEYS, members: TOTALS_CHECK_MEMBERS },
): Promise<{ ok: boolean; next: StoredRollup['checkRow'] }> {
  await readSettings(tx);
  const mine = 'm.tenant_id = $1::uuid and m.rollup_id = $2::uuid';
  const ofKey = `${mine} and m.bucket = p.bucket and m.kh = p.kh`;
  const firstAfter = (from: string) => `
    select m.bucket, m.kh from tenant.totals_rollup_members m
     where ${mine} and (m.bucket, m.kh) > (${from})
     order by m.bucket, m.kh
     limit 1`;
  const withField = rollup.measures.map(
    (_, i) => `count(*) filter (where m.v ? ($7::text[])[${i + 1}])`,
  );
  const [r] = await tx.query<{ ok: boolean; bucket: string | null; kh: string | null }>(
    `with active as materialized (
       select 1 from tenant.totals_rollups t
        where t.tenant_id = $1::uuid and t.id = $2::uuid and t.state in ('building', 'live')
     ), ahead as materialized (
       select s.*, row_number() over w as nr, sum(greatest(s.n, 1)) over w as counted,
              lag(s.bucket, 1, $3::text::timestamptz) over w as from_bucket,
              lag(s.kh, 1, decode($4::text, 'hex')) over w as from_kh
         from (select t.bucket, t.kh, t.n, t.v from tenant.totals_rollup_rows t
                where t.tenant_id = $1::uuid and t.rollup_id = $2::uuid
                  and (t.bucket, t.kh) > ($3::text::timestamptz, decode($4::text, 'hex'))
                order by t.bucket, t.kh
                limit $5::int + 1) s
       window w as (order by s.bucket, s.kh rows between unbounded preceding and current row)
     ), page as materialized (
       select * from ahead where nr = 1 or (nr <= $5::int and counted <= $6::bigint)
     ), wrong as (
       select 1 from page p
         left join lateral (${firstAfter('p.from_bucket, p.from_kh')}) first on true
        cross join lateral (
          select count(*) as n, array[${withField.join(', ')}]::bigint[] as with_field
            from tenant.totals_rollup_members m where ${ofKey}
        ) c
        where first.bucket is distinct from p.bucket or first.kh is distinct from p.kh
           or c.n <> p.n
           or exists (
             select 1 from unnest($7::text[], c.with_field) as f(id, n)
              where f.n <> (select coalesce(sum((e.value ->> 1)::numeric), 0)
                              from jsonb_each(p.v -> f.id) e))
           or exists (
             select 1 from jsonb_each(p.v) f
              cross join lateral jsonb_each(f.value) e
              cross join lateral (
                select sum((x.pair -> 0)::numeric) as total, sum((x.pair -> 1)::numeric) as n
                  from (select m.v -> f.key -> e.key as pair
                          from tenant.totals_rollup_members m where ${ofKey}
                        offset 0) x
              ) a
              where a.total is distinct from (e.value ->> 0)::numeric
                 or a.n is distinct from (e.value ->> 1)::numeric)
     ), last as materialized (
       select p.bucket, p.kh from page p order by p.nr desc limit 1
     ), goes_on as materialized (
       select (select count(*) from ahead) > (select count(*) from page) as more
     ), beyond as (
       select 1
         from (select l.bucket, l.kh from last l
               union all
               select $3::text::timestamptz, decode($4::text, 'hex')
                where not exists (select 1 from last)) z
        cross join lateral (${firstAfter('z.bucket, z.kh')}) x
        where not (select more from goes_on)
     )
     select not exists (select 1 from active)
              or not (exists (select 1 from beyond) or exists (select 1 from wrong)) as ok,
            case when g.more then l.bucket::text end as bucket,
            case when g.more then encode(l.kh, 'hex') end as kh
       from goes_on g left join last l on true`,
    [
      tx.tenantId,
      rollup.id,
      rollup.checkRow?.bucket ?? '-infinity',
      rollup.checkRow?.kh ?? '',
      limits.keys,
      limits.members,
      rollup.measures,
    ],
  );
  if (!r) throw new Error('stored totals: the comparison gave no answer');
  return {
    ok: r.ok,
    next: r.bucket === null || r.kh === null ? null : { bucket: r.bucket, kh: r.kh },
  };
}

/**
 * Compares the members of the next `TOTALS_CHECK_RECORDS` records after `rollup.checkAfter` (live
 * records and members, by id) with what the records contribute now. `next` is the last id
 * compared, or null at the end: the next call then starts at the first record again. A record with
 * a change-log row from the rollup's cursor on is left out, because upkeep is about to repair it.
 * Only a `live` rollup is compared: one being built lacks members, one switched off is deleted.
 *
 * One statement, so records, members, the change log and the cursor are of one moment. A value the
 * database refuses throws (`isDataError`). Never compiled, as `checkRows`.
 *
 * The members are read in the order of their primary key, `limit + 1` of them. A rollup the
 * statistics do not know yet counts as one member, and then reading all of it by its other index
 * and sorting looks cheaper: seconds per call at 2,000,000 members, against a statement limit of
 * 10 s (measured by TS9BS15). `forLookups` excludes that plan, as for `applyRecords`; the sorts of
 * the few thousand rows of the comparison itself still run.
 */
export async function checkMembers(
  tx: TenantReadTx,
  rollup: StoredRollup,
  type: RecordTypeDef,
  limit: number = TOTALS_CHECK_RECORDS,
): Promise<{ ok: boolean; next: string | null }> {
  await readSettings(tx);
  // Each side alone holds every id of the first `limit + 1` of both together that it has at all.
  const [r] = await forLookups(tx, () =>
    tx.query<{ ok: boolean; next: string | null }>(
      `with live as materialized (
       select t.cursor_txid from tenant.totals_rollups t
        where t.tenant_id = $1::uuid and t.id = $2::uuid and t.state = 'live'
     ), records as materialized (
       select r.id, r.version, ${contributionSql(rollup, type)}
         from ${tableOf(type)} r
        where r.tenant_id = $1::uuid and r.type_id = $3::uuid and r.deleted_at is null
          and r.id > $4::uuid
        order by r.id
        limit $5::int + 1
     ), members as materialized (
       select m.record_id, m.version, m.bucket, m.kh, m.v
         from tenant.totals_rollup_members m
        where m.tenant_id = $1::uuid and m.rollup_id = $2::uuid and m.record_id > $4::uuid
        order by m.record_id
        limit $5::int + 1
     ), ahead as materialized (
       select coalesce(r.id, m.record_id) as id,
              r.id is null or m.record_id is null or r.version <> m.version
                or r.bucket <> m.bucket or tenant.totals_key(r.k1, r.k2, r.k3, r.k4) <> m.kh
                or r.v <> m.v as differs
         from records r full join members m on m.record_id = r.id
        order by 1
        limit $5::int + 1
     ), page as materialized (
       select a.* from ahead a order by a.id limit $5::int
     ), pending as materialized (
       select c.record_id from tenant.change_log c
        where c.tenant_id = $1::uuid and c.type_id = $3::uuid
          and c.txid >= (select cursor_txid from live)
     )
     select not exists (select 1 from live) or not exists (
              select 1 from page p
               where p.differs and not exists (select 1 from pending c where c.record_id = p.id)
            ) as ok,
            case when (select count(*) from ahead) > (select count(*) from page)
                 then (select p.id::text from page p order by p.id desc limit 1) end as next`,
      [tx.tenantId, rollup.id, type.id, rollup.checkAfter ?? FIRST_ID, limit],
    ),
  );
  if (!r) throw new Error('stored totals: the comparison gave no answer');
  return r;
}
