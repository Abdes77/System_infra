// What a move will cost, measured before it is announced (docs/design/part-30.md 2.21, step 3, and
// 2.23): the size of the tenant on the source, and how long it will be read-only. Every statement
// is a read of `readTenant`, so nothing is written and no neighbour's row is counted.
import type { SqlRunner } from '../contract.ts';
import { copiedTables, laneOf, tableSql } from './bulk.ts';
import {
  type CatalogTable,
  MOVE_POLICIES,
  type MovePolicy,
  type TableName,
  WHOLE_MAX_ROWS,
} from './policies.ts';
import { type CopySide, readTenant } from './session.ts';
import { bucketCount, bucketSql, rowHashSql } from './verify.ts';

/** At most this many rows of a table are weighed; the rest is reckoned from them. */
const WEIGHED_ROWS = 10_000;
/** The verification spreads every table over this many buckets while it reads it. */
const BUCKETS = bucketCount(Number.POSITIVE_INFINITY);
/** The buckets whose rows are hashed by the timed sample: 1 % of them. */
export const SAMPLED_BUCKETS = Math.round(BUCKETS / 100);
/** The tables, by bytes, that are timed; the others are reckoned by the rate of these. */
export const SAMPLED_TABLES = 8;
/** The tables `verifyTenant` checks at once. */
const LANES = 4;
/** How often each of the two passes of a sample is timed. */
export const TIMED_PASSES = 3;
/** Added for the last round of changes and the switch. */
export const WINDOW_FLOOR_SECONDS = 30;

export interface TableSize {
  table: TableName;
  policy: MovePolicy['policy'];
  /** The tenant's rows on the source. */
  rows: number;
  /** An estimate of their size, from at most 10,000 of them. */
  bytes: number;
}

export interface TenantSize {
  /** Every copied table, in name order. */
  tables: TableSize[];
  rows: number;
  bytes: number;
  /** The `whole` tables with more than `WHOLE_MAX_ROWS` rows of the tenant, in name order. */
  refusals: TableName[];
}

export interface WindowEstimate {
  /** How long the workspace will be read-only. */
  seconds: number;
  /** The same, rounded up, at least 1. */
  minutes: number;
}

export interface PlanOptions {
  source: CopySide;
  tenantId: string;
  /** Milliseconds, as the throttle's; only `estimateWindow` times anything. */
  clock?: () => number;
  /** Stops before the next table: the call rejects with the signal's reason. */
  signal?: AbortSignal;
}

export interface EstimateWindowOptions extends PlanOptions {
  /** `tables` of `measureTenant`. */
  tables: readonly Pick<TableSize, 'table' | 'rows' | 'bytes'>[];
}

/** The copied tables of the source. A move's target has the same ones, or the preflight refuses. */
const tablesOf = ({ source, tenantId }: PlanOptions): Promise<CatalogTable[]> =>
  copiedTables({ source, target: source, tenantId });

// ---------- sizes ----------

async function sizeOf(lane: SqlRunner, tenantId: string, table: CatalogTable): Promise<TableSize> {
  const from = `from ${tableSql(table)} t where t.tenant_id = $1::uuid`;
  const [rows, bytes] = await readTenant(lane, tenantId, async (tx) => {
    const [counted] = await tx.query<{ rows: string }>(`select count(*)::text as rows ${from}`, [
      tenantId,
    ]);
    const [weighed] = await tx.query<{ rows: string; bytes: string }>(
      `select count(*)::text as rows, coalesce(sum(pg_column_size(s.*)), 0)::text as bytes
         from (select t.* ${from} limit ${WEIGHED_ROWS}) s`,
      [tenantId],
    );
    const all = Number(counted?.rows);
    const some = Number(weighed?.rows);
    return [all, some === 0 ? 0 : Math.round((Number(weighed?.bytes) * all) / some)];
  });
  const policy = (MOVE_POLICIES[table.name] as MovePolicy).policy;
  return { table: table.name, policy, rows, bytes };
}

/** The rows and bytes of the tenant in every table a move copies, from the source alone. */
export async function measureTenant(options: PlanOptions): Promise<TenantSize> {
  const { source, tenantId, signal } = options;
  signal?.throwIfAborted();
  const tables: TableSize[] = [];
  for (const table of await tablesOf(options)) {
    signal?.throwIfAborted();
    tables.push(await sizeOf(laneOf(source), tenantId, table));
  }
  return {
    tables,
    rows: tables.reduce((sum, { rows }) => sum + rows, 0),
    bytes: tables.reduce((sum, { bytes }) => sum + bytes, 0),
    refusals: tables
      .filter(({ policy, rows }) => policy === 'whole' && rows > WHOLE_MAX_ROWS)
      .map(({ table }) => table),
  };
}

// ---------- the window ----------

/**
 * A pass over the tenant's rows of a table that finds the bucket of each and, for the sampled
 * buckets, `hash`. `ctid` is in no index, so both passes of a sample read the rows themselves, as
 * the verification does.
 */
const passSql = (table: CatalogTable, hash: string): string =>
  `select count(at)::text as rows, sum(hash::numeric)::text as sum
     from (select t.ctid as at,
                  case when ${bucketSql(table, BUCKETS)} < ${SAMPLED_BUCKETS} then ${hash} end as hash
             from ${tableSql(table)} t where t.tenant_id = $1::uuid offset 0) r`;

/** The seconds the verification needs for one table, from a sample of its rows. */
async function timedSample(
  lane: SqlRunner,
  tenantId: string,
  table: CatalogTable,
  clock: () => number,
): Promise<number> {
  const counting = passSql(table, '1::bigint');
  const hashing = passSql(table, rowHashSql(table));
  return readTenant(lane, tenantId, async (tx) => {
    const timed = async (text: string): Promise<number> => {
      const started = clock();
      await tx.query(text, [tenantId]);
      return (clock() - started) / 1_000;
    };
    // Untimed, so that the first timed pass does not pay alone for reading the rows from disk.
    await tx.query(counting, [tenantId]);
    // In turn, and the quickest of each: the difference is a hundredth of the hashing, so what else
    // the server does during one pass would be multiplied by a hundred.
    let t0 = Number.POSITIVE_INFINITY;
    let t1 = Number.POSITIVE_INFINITY;
    for (let pass = 0; pass < TIMED_PASSES; pass++) {
      t0 = Math.min(t0, await timed(counting));
      t1 = Math.min(t1, await timed(hashing));
    }
    return t0 + (Math.max(t1 - t0, 0) * BUCKETS) / SAMPLED_BUCKETS;
  });
}

/** When the last lane ends, if each takes the next table, in this order, as soon as it is free. */
function spread(seconds: readonly number[]): number {
  const lanes = new Array<number>(LANES).fill(0);
  for (const next of seconds) {
    const free = lanes.indexOf(Math.min(...lanes));
    lanes[free] = (lanes[free] as number) + next;
  }
  return Math.max(...lanes);
}

/**
 * How long the tenant will be read-only: the time `verifyTenant` will need, if the target is as
 * fast as the source, plus a last round. The largest tables are timed on a sample of 1 % of their
 * buckets; the others are reckoned by their bytes. The sample uses one lane of the source.
 */
export async function estimateWindow(options: EstimateWindowOptions): Promise<WindowEstimate> {
  const { source, tenantId, signal, clock = () => performance.now() } = options;
  signal?.throwIfAborted();
  const byName = new Map((await tablesOf(options)).map((table) => [table.name, table]));
  const largest = options.tables.filter(({ rows }) => rows > 0).sort((a, b) => b.bytes - a.bytes);
  const seconds: number[] = [];
  let sampledSeconds = 0;
  let sampledBytes = 0;
  for (const { table: name, bytes } of largest) {
    signal?.throwIfAborted();
    if (seconds.length >= SAMPLED_TABLES) {
      seconds.push(sampledBytes === 0 ? 0 : (sampledSeconds / sampledBytes) * bytes);
      continue;
    }
    const table = byName.get(name);
    if (!table) throw new Error(`move plan: ${name} is not a copied table`);
    const took = await timedSample(laneOf(source), tenantId, table, clock);
    seconds.push(took);
    sampledSeconds += took;
    sampledBytes += bytes;
  }
  const total = spread(seconds) + WINDOW_FLOOR_SECONDS;
  return { seconds: total, minutes: Math.max(1, Math.ceil(total / 60)) };
}
