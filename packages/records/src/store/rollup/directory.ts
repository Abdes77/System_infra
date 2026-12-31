// What stored totals a record type has, as a request sees them (docs/design/part-32.md 2.10, track
// TS9B): read in the transaction of every answer, never cached.
import { FEED_EPOCH_SQL, FEED_HORIZON_SQL, type TenantReadTx } from '@erp/db';
import type { RollupDef } from '../../rollup/types.ts';
import { DEFINITION_COLUMNS, definitionOf, type RawDefinition } from './maintain.ts';
import { pendingSql } from './sync.ts';

/**
 * "Nothing pending" is believed for at most this long after the last completed pass: the change log
 * is emptied after 14 days, and a healthy rollup is synced at least every `TOTALS_IDLE_MINUTES`.
 */
export const TOTALS_TRUST_SECONDS = 3600;

/** A `building` or `live` rollup and how far its rows can be relied on. */
export interface KnownRollup {
  def: RollupDef;
  /** The change log holds a change of the type that may not be in the rows yet. */
  pending: boolean;
  /** Every change committed up to this time is in the rows; null: no pass was completed yet. */
  syncedAt: Date | null;
  /**
   * `pending: false` and `syncedAt` can be relied on: the rollup is of the tenant's present feed
   * epoch, its cursor is not above the horizon (after a restore of the database the transaction
   * numbers start again, before anybody has raised the epoch), and its last pass, or without one
   * its creation, is at most `TOTALS_TRUST_SECONDS` old (on a copy: `laterOf`).
   */
  trusted: boolean;
}

/**
 * The time a reporting copy says it holds everything up to. Undefined on the database itself, also
 * for a reporting handle without a usable copy: its `asOf` is the clock of the app, not of the data.
 */
const copyTimeOf = (tx: TenantReadTx): Date | undefined =>
  tx.source === 'reporting' ? tx.asOf : undefined;

/**
 * The time ages are measured from: `now` of the database, or on a reporting copy the time it holds
 * everything up to, whichever is later. A copy whose clock is slow makes no total look younger.
 */
export function laterOf(now: Date, tx: TenantReadTx): Date {
  const asOf = copyTimeOf(tx);
  return asOf !== undefined && asOf.getTime() > now.getTime() ? asOf : now;
}

/**
 * The `building` and `live` rollups of a type, by id, in one statement, so that a rollup, its
 * change log, the epoch and the horizon are of one moment. `now` is the transaction's time.
 */
export async function rollupsOf(
  tx: TenantReadTx,
  typeId: string,
): Promise<{ now: Date; rollups: KnownRollup[] }> {
  // As `laterOf`; on the database itself the statement has no other time than its own.
  const asOf = copyTimeOf(tx);
  const from = asOf ? 'greatest(now(), $4::timestamptz)' : 'now()';
  // One row with the time alone when the type has none.
  const rows = await tx.query<
    { now: Date } & (
      | (RawDefinition & { synced_at: Date | null; pending: boolean; trusted: boolean })
      | { id: null }
    )
  >(
    `select now() as now, r.*
       from (select 1) one
       left join (
         select ${DEFINITION_COLUMNS}, synced_at,
                ${pendingSql('t.type_id', 't.cursor_txid')} as pending,
                t.epoch = ${FEED_EPOCH_SQL}
                  and t.cursor_txid <= (${FEED_HORIZON_SQL})::bigint
                  and coalesce(t.synced_at, t.created_at)
                        >= ${from} - make_interval(secs => $3::int) as trusted
           from tenant.totals_rollups t
          where t.tenant_id = $1::uuid and t.type_id = $2::uuid
            and t.state in ('building', 'live')
       ) r on true
      order by r.id`,
    [tx.tenantId, typeId, TOTALS_TRUST_SECONDS, ...(asOf ? [asOf] : [])],
  );
  const [first] = rows;
  if (!first) throw new Error('stored totals: the database gave no time');
  const rollups = rows.flatMap((r): KnownRollup[] =>
    r.id === null
      ? []
      : [{ def: definitionOf(r), pending: r.pending, syncedAt: r.synced_at, trusted: r.trusted }],
  );
  return { now: first.now, rollups };
}
