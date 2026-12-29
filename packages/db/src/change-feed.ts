// The reader, the expiry and the epoch of the change feed (docs/design/part-06.md 2.2, 2.4, 4.1
// "packages/db", 10.4; the write path is `writeFeed` in write-path.ts).
//
// A poll with cursor `x` gets the rows with `x <= txid < horizon` and the new cursor `horizon`,
// where the horizon is the lowest transaction number still running in the database
// (`pg_snapshot_xmin(pg_current_snapshot())`). A transaction below the horizon has ended, so its
// rows are visible to the statement that reads them; one at or above it is delivered by a later
// poll: nothing is skipped and nothing is delivered twice. Transaction numbers are 64-bit: they
// travel as text in SQL and as `bigint` in JavaScript, never as a JavaScript number.
import type { Change, DbRole, Row, TenantReadTx } from './contract.ts';
import { commandEnv, type Env, loadDbEnv } from './env.ts';
import { openTenantPool, tenantDbFor, tenantStatement } from './tenant-db.ts';
import { commitChange } from './write-path.ts';

/** The most rows one read returns; one more read tells that there were more (`overflow`). */
export const FEED_ROW_LIMIT = 2000;

/** One row of `tenant.change_log`: a changed record (`typeId`, `recordId`) or a subject. */
export interface FeedRow {
  typeId: string | null;
  recordId: string | null;
  subject: string | null;
  /** Only with `subject`: the one user the row is for; null = every member. */
  userId: string | null;
  kind: 'created' | 'updated' | 'deleted' | 'restored' | 'subject';
  version: number | null;
  txid: bigint;
}

export interface FeedRead {
  /** The tenant's epoch (1 without a row). */
  epoch: number;
  /** The cursor of the next read: every transaction below it has ended. */
  horizon: bigint;
  /** At most `FEED_ROW_LIMIT` rows, by transaction number. */
  rows: FeedRow[];
  /** More than `FEED_ROW_LIMIT` rows were in the range: `rows` holds the first ones only. */
  overflow: boolean;
}

/**
 * SQL expression of a tenant's epoch, 1 without a row. For the select list of a statement whose
 * first parameter is the tenant's id.
 */
export const FEED_EPOCH_SQL = `coalesce((select e.epoch from tenant.change_feed_epoch e
    where e.tenant_id = $1::uuid), 1)`;
/** SQL expression of the horizon as text: every transaction with a smaller number has ended. */
export const FEED_HORIZON_SQL = 'pg_snapshot_xmin(pg_current_snapshot())::text';

const EPOCH = `select ${FEED_EPOCH_SQL} as epoch`;
const HORIZON = `select ${FEED_HORIZON_SQL} as horizon`;
// `order by txid` alone would take the output column of that name, which is text: "100000" would come
// before "99999", and the index on (tenant_id, txid) could not serve the order.
const ROWS = `select type_id::text as type_id, record_id::text as record_id, subject,
    user_id::text as user_id, kind, version, txid::text as txid
  from tenant.change_log l
  where tenant_id = $1::uuid and l.txid >= $2::bigint and l.txid < $3::bigint
  order by l.txid, l.id
  limit $4::int`;

function bigintOf(value: unknown, what: string): bigint {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    throw new Error(`change feed: ${what} is not a transaction number`);
  }
  return BigInt(value);
}

function textOf(value: bigint, what: string): string {
  if (typeof value !== 'bigint' || value < 0n) {
    throw new TypeError(`change feed: ${what} must be a non-negative bigint`);
  }
  return value.toString();
}

/**
 * What changed in the caller's tenant since `fromTxid`, inside the caller's tenant read
 * transaction: the epoch, the horizon, then the rows with `fromTxid <= txid < horizon` by
 * transaction number. The horizon is read before the rows, so a transaction that ends between
 * the two statements is at or above it and comes with the next read.
 */
export async function readChanges(tx: TenantReadTx, fromTxid: bigint): Promise<FeedRead> {
  const from = textOf(fromTxid, 'fromTxid');
  const [epochRow] = await tx.query<{ epoch: number }>(EPOCH, [tx.tenantId]);
  const epoch = Number(epochRow?.epoch ?? 1);
  const [horizonRow] = await tx.query<{ horizon: string }>(HORIZON);
  const horizon = bigintOf(horizonRow?.horizon, 'the horizon');
  const found = await tx.query<{
    type_id: string | null;
    record_id: string | null;
    subject: string | null;
    user_id: string | null;
    kind: FeedRow['kind'];
    version: number | null;
    txid: string;
  }>(ROWS, [tx.tenantId, from, horizon.toString(), FEED_ROW_LIMIT + 1]);
  const overflow = found.length > FEED_ROW_LIMIT;
  const rows = (overflow ? found.slice(0, FEED_ROW_LIMIT) : found).map(
    (r): FeedRow => ({
      typeId: r.type_id,
      recordId: r.record_id,
      subject: r.subject,
      userId: r.user_id,
      kind: r.kind,
      version: r.version === null ? null : Number(r.version),
      txid: bigintOf(r.txid, 'a row'),
    }),
  );
  return { epoch, horizon, rows, overflow };
}

/**
 * The horizon of one tenant database and the highest tick of each tenant at or above `fromTxid`
 * (every tick when it is null), read from `feed.ticks` on the client role with no tenant set:
 * the ticks hold tenant ids and transaction numbers only, never tenant data (design 2.3). The
 * database is one of the environment or of the registry (`openTenantPool`, design part-30 2.3); a
 * read of no tenant makes no `hosting.enter` call, which checks one tenant.
 */
export async function readFeedHeads(
  databaseId: string,
  fromTxid: bigint | null,
): Promise<{ horizon: bigint; heads: Map<string, bigint> }> {
  const from = fromTxid === null ? null : textOf(fromTxid, 'fromTxid');
  const run = async (text: string, params: readonly unknown[] = []): Promise<Row[]> => {
    const sql = await openTenantPool(databaseId, 'client');
    return tenantStatement(sql, databaseId, 'client', undefined, text, params);
  };
  const [horizonRow] = await run(HORIZON);
  const horizon = bigintOf(horizonRow?.horizon, 'the horizon');
  const found =
    from === null
      ? await run(
          `select tenant_id::text as tenant_id, max(txid)::text as head from feed.ticks
            group by tenant_id`,
        )
      : await run(
          `select tenant_id::text as tenant_id, max(txid)::text as head from feed.ticks
            where txid >= $1::bigint group by tenant_id`,
          [from],
        );
  const heads = new Map<string, bigint>();
  for (const r of found) heads.set(String(r.tenant_id), bigintOf(r.head, 'a tick'));
  return { horizon, heads };
}

/**
 * Empties the change-log parts of the two days ahead and the tick parts of the two hours ahead
 * of one tenant database (`feed.expire()`, design 2.4); a part already empty is left as it is.
 */
export async function expireFeed(databaseId: string): Promise<void> {
  const sql = await openTenantPool(databaseId, 'client');
  await tenantStatement(sql, databaseId, 'client', undefined, 'select feed.expire()');
}

/**
 * The ids of the tenant databases configured in the environment of `role` (`main` first), without
 * asking the registry: what `localDatabaseIds` (region-sweep.ts) falls back to when the registry
 * cannot answer. Named `tenantDatabaseIds` until track TS6A took that name for the registry's list.
 */
export function configuredDatabaseIds(env?: Env, role: DbRole = 'client'): string[] {
  return Object.keys(loadDbEnv(role, commandEnv(undefined, env)).tenantUrls);
}

// Raises the epoch by one, or writes 2 when the tenant has no row (no row means 1).
const BUMP = `insert into tenant.change_feed_epoch as e (tenant_id, epoch, bumped_at)
    values ($1::uuid, 2, now())
  on conflict (tenant_id) do update set epoch = e.epoch + 1, bumped_at = now()
  returning epoch`;

/**
 * Raises one tenant's epoch by one, so every cursor issued before is refused (after a database
 * restore or failover, when transaction numbers can repeat, and on the target of a move): one
 * `commitChange` as the migrator, the only role that may write `tenant.change_feed_epoch`.
 * Resolves to the new epoch. `env` names the databases (a command's target); default the
 * process environment.
 */
export async function bumpFeedEpoch(tenantId: string, env?: Env): Promise<number> {
  const db = tenantDbFor(tenantId, 'migrator', env);
  const change: Change<{ epoch: number }> = {
    actor: { userId: null, staffId: null, requestId: 'feed.epoch_bumped' },
    action: 'feed.epoch_bumped',
    object: { kind: 'tenant', id: tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const [row] = await tx.query<{ epoch: number }>(BUMP, [tx.tenantId]);
      if (!row) throw new Error('bumpFeedEpoch: the epoch was not written');
      return { epoch: Number(row.epoch) };
    },
    audit: (r) => ({ epoch: r.epoch }),
    events: (r) => [{ topic: 'feed.epoch_bumped', payload: { epoch: r.epoch } }],
  };
  return (await commitChange(db, change)).epoch;
}
