// The verification of a tenant move (docs/design/part-30.md 2.21, step 3): it proves that both
// databases hold the same rows of a tenant, every row and never a sample, and copies again what
// differs. This is what makes a move right; the rounds before it only make it fast.
//
// The rows of a table fall into buckets by the hash of their primary key. Each side answers per
// bucket how many rows it has and the sum of their hashes, so no row travels, no order matters,
// and a difference names the few rows to copy again.
import type { SqlRunner } from '../contract.ts';
import { quoteIdent } from '../migrate.ts';
import {
  batchLimit,
  copiedTables,
  keyOf,
  laneOf,
  paceOf,
  readTable,
  type Throttle,
  tableSql,
  writeRows,
} from './bulk.ts';
import type { CatalogTable, TableName } from './policies.ts';
import { type CopySide, readTenant, writeTenant } from './session.ts';

/** Above this many rows of the tenant a table has `MANY_BUCKETS`, so that a repair stays small. */
export const MANY_ROWS = 1_000_000;
const BUCKETS = 64;
const MANY_BUCKETS = 1_024;
/** The most tables checked at once, each on one lane of either side. */
const MAX_LANES = 4;
/**
 * For a reading that hashes the tenant's rows: one processor a statement. PostgreSQL may add
 * workers to the scan of a large table by itself, which would take the processors of the other tenants.
 */
export const NO_WORKERS = `select set_config('max_parallel_workers_per_gather', '0', true)`;
/** No row takes less room on disk: its header and address, the tenant's id and another key. */
const ROW_BYTES = 50;

interface Sides {
  source: CopySide;
  target: CopySide;
  tenantId: string;
}

export interface VerifyTableOptions extends Sides {
  /** From `copiedTables`. */
  table: CatalogTable;
  /** Another limit than `MANY_ROWS`. */
  manyRows?: number;
  /**
   * Reads each side in ranges of this many rows, in the order of the primary key, and looks at
   * `signal` between them; left out, in one statement, which nothing ends early.
   */
  rangeRows?: number;
  /** With `rangeRows`, stops before the next range: the check rejects with the signal's reason. */
  signal?: AbortSignal;
}

export interface TableCheck {
  table: TableName;
  /** How many buckets the rows were spread over. */
  buckets: number;
  /** The tenant's rows on the source. */
  rows: number;
  /** The buckets that are not the same on both sides, in order; empty when the tables are equal. */
  differing: number[];
}

export interface VerifyTenantOptions extends Sides {
  /** From `copiedTables`; left out, every copied table. */
  tables?: readonly CatalogTable[];
  manyRows?: number;
  /** As for `verifyTable`, for each table that may hold more rows of the tenant than that. */
  rangeRows?: number;
  /** Called when a table is checked; several tables are checked at once. */
  onTable?: (check: TableCheck) => Promise<void> | void;
  /** Stops before the next table, or range: the check rejects with the signal's reason. */
  signal?: AbortSignal;
}

export interface RepairOptions extends Sides {
  /** From `copiedTables`. */
  table: CatalogTable;
  /** `buckets` and `differing` of the table's check. */
  buckets: number;
  differing: readonly number[];
  /** Fewer rows per transaction than `BATCH_ROWS`. */
  batchRows?: number;
  throttle?: Throttle;
  /** Stops before the next batch: the repair rejects with the signal's reason. */
  signal?: AbortSignal;
}

export interface VerifyAndRepairOptions
  extends Omit<VerifyTenantOptions, 'tables'>,
    Pick<RepairOptions, 'batchRows' | 'throttle'> {
  /** At most this many repairs, each followed by a check. Default 3. */
  rounds?: number;
}

export interface TableBuckets {
  table: TableName;
  buckets: number[];
}

export interface VerifyResult {
  /** Every copied table was the same on both sides when it was last checked. */
  ok: boolean;
  /** How many repairs ran. */
  rounds: number;
  /** What was copied again, over all rounds. */
  repaired: TableBuckets[];
  /** What still differs. */
  differing: TableBuckets[];
}

// ---------- buckets and sums ----------

/** How many buckets a table with this many rows of the tenant has; a power of two. */
export const bucketCount = (rows: number, manyRows = MANY_ROWS): number =>
  rows > manyRows ? MANY_BUCKETS : BUCKETS;

const rowText = (names: readonly string[]): string =>
  `row(${names.map((name) => `t.${quoteIdent(name)}`).join(', ')})::text`;

/** The bucket of a row `t`, as SQL: a number from 0, below `buckets`. */
export const bucketSql = (table: CatalogTable, buckets: number): string =>
  `(hashtextextended(${rowText(table.primaryKey)}, 0) & ${buckets - 1})::int`;

/**
 * The hash of a row `t`, as SQL: a bigint. Of every column by name, because the order of the
 * columns can differ between two databases, and as the text of a row, where a JSON null and an SQL
 * null differ.
 */
export const rowHashSql = (table: CatalogTable): string =>
  `('x' || left(md5(${rowText(table.columns.map((c) => c.name))}), 16))::bit(64)::bigint`;

interface Sum {
  rows: number;
  sum: bigint;
}

/**
 * Count and sum per bucket, for the finer number of buckets; buckets without a row are left out.
 *
 * The inner select stays a step of its own (`offset 0`), so that only two numbers per row are
 * grouped: in one step the planner may sort the tenant's whole rows on disk.
 */
async function sumsOf(
  lane: SqlRunner,
  tenantId: string,
  table: CatalogTable,
  { rangeRows, signal }: Pick<VerifyTableOptions, 'rangeRows' | 'signal'> = {},
): Promise<Sum[]> {
  const sums: Sum[] = [];
  const add = async (tx: SqlRunner, range = '', values: readonly string[] = []): Promise<void> => {
    const found = await tx.query<{ bucket: number; rows: string; sum: string }>(
      `select bucket, count(*)::text as rows, sum(hash::numeric)::text as sum
         from (select ${bucketSql(table, MANY_BUCKETS)} as bucket, ${rowHashSql(table)} as hash
                 from ${tableSql(table)} t where t.tenant_id = $1::uuid${range} offset 0) r
        group by bucket`,
      [tenantId, ...values],
    );
    for (const { bucket, rows, sum } of found) {
      const before = sums[bucket];
      sums[bucket] = {
        rows: Number(rows) + (before?.rows ?? 0),
        sum: BigInt(sum) + (before?.sum ?? 0n),
      };
    }
  };
  const key = keyOf(table);
  await readTenant(lane, tenantId, async (tx) => {
    await tx.query(NO_WORKERS);
    if (rangeRows === undefined || key.length === 0) return add(tx);
    const types = new Map(table.columns.map((c) => [c.name, c.type]));
    const names = key.map((name) => `t.${quoteIdent(name)}`).join(', ');
    // The values are cast and `tenant_id` stays out, as in `keysetRead` of bulk.ts, for the index.
    const compared = (operator: '>' | '<=', first: number): string => {
      const values = key.map((name, i) => `$${first + i}::text::${types.get(name)}`);
      return ` and (${names}) ${operator} (${values.join(', ')})`;
    };
    const texts = key.map((name) => `t.${quoteIdent(name)}::text as ${quoteIdent(name)}`);
    // Each side has ranges of its own: only the sums over all of them are compared.
    let after: string[] = [];
    for (;;) {
      signal?.throwIfAborted();
      const from = after.length > 0 ? compared('>', 2) : '';
      const [end] = await tx.query<Record<string, string>>(
        `select ${texts.join(', ')} from ${tableSql(table)} t where t.tenant_id = $1::uuid${from}
          order by ${names} offset ${rangeRows - 1} limit 1`,
        [tenantId, ...after],
      );
      if (!end) return add(tx, from, after);
      const upTo = key.map((name) => end[name] as string);
      await add(tx, from + compared('<=', 2 + after.length), [...after, ...upTo]);
      after = upTo;
    }
  });
  return sums;
}

/** The same sums for fewer buckets: a bucket is the low bits of the hash, so they add up. */
function fold(sums: readonly Sum[], buckets: number): Sum[] {
  const folded = Array.from({ length: buckets }, (): Sum => ({ rows: 0, sum: 0n }));
  sums.forEach(({ rows, sum }, bucket) => {
    const into = folded[bucket & (buckets - 1)] as Sum;
    into.rows += rows;
    into.sum += sum;
  });
  return folded;
}

/** Resolves or rejects when all have ended, so that no lane is still busy then. */
async function allEnded<T>(running: readonly Promise<T>[]): Promise<T[]> {
  await Promise.allSettled(running);
  return Promise.all(running);
}

/** Compares every row of the tenant in one table, on the first lane of both sides at once. */
export async function verifyTable(options: VerifyTableOptions): Promise<TableCheck> {
  const { source, target, tenantId, table, manyRows, rangeRows, signal } = options;
  if (rangeRows !== undefined && !(Number.isInteger(rangeRows) && rangeRows >= 1)) {
    throw new TypeError('verification: a range has at least one row');
  }
  const sides = [source, target].map(laneOf);
  // One reading per side, always with the finer buckets: how many rows there are, and with it the
  // number of buckets, is known only after it.
  const sums = await allEnded(
    sides.map((lane) => sumsOf(lane, tenantId, table, { rangeRows, signal })),
  );
  const [here, there] = sums.map((side) => side.reduce((all, { rows }) => all + rows, 0)) as [
    number,
    number,
  ];
  const buckets = bucketCount(Math.max(here, there), manyRows);
  const [from, to] = sums.map((side) => fold(side, buckets)) as [Sum[], Sum[]];
  const differing = from.flatMap(({ rows, sum }, bucket) => {
    const other = to[bucket] as Sum;
    return rows === other.rows && sum === other.sum ? [] : [bucket];
  });
  return { table: table.name, buckets, rows: here, differing };
}

/** How many rows of the tenant one side has in each copied table, and the sum of their hashes. */
export async function tenantSums(
  side: CopySide,
  tenantId: string,
): Promise<Record<TableName, { rows: number; sum: string }>> {
  const tables = await copiedTables({ source: side, target: side, tenantId });
  // One statement for all tables, which are many.
  const sums = tables.map(
    (table, at) =>
      `select ${at} as at, count(*)::text as rows, coalesce(sum(${rowHashSql(table)}::numeric), 0)::text as sum
         from ${tableSql(table)} t where t.tenant_id = $1::uuid`,
  );
  const found = await readTenant(laneOf(side), tenantId, (tx) =>
    tx.query<{ at: number; rows: string; sum: string }>(sums.join(' union all '), [tenantId]),
  );
  return Object.fromEntries(
    found
      .sort((a, b) => a.at - b.at)
      .map(({ at, rows, sum }) => [(tables[at] as CatalogTable).name, { rows: Number(rows), sum }]),
  );
}

// ---------- the tenant ----------

/** The bytes of whole tables on disk, all tenants and all parts, without reading a row. */
const BYTES = `
  select name, (pg_table_size(name::regclass) + coalesce(
           (select sum(pg_table_size(relid)) from pg_partition_tree(name::regclass)
             where relid <> name::regclass), 0))::text as bytes
    from json_array_elements_text($1::text::json) as t(name)`;

/**
 * The tables with the largest first, so that the last one to end is a small one. The tenant has at
 * most the `bytes` of the smaller side, which is often a database of its own.
 */
async function largestFirst(
  { source, target, tenantId }: Sides,
  tables: readonly CatalogTable[],
): Promise<{ table: CatalogTable; bytes: number }[]> {
  const names = JSON.stringify(tables.map(tableSql));
  const [here, there] = await allEnded(
    [source, target].map(async (side) => {
      const found = await readTenant(laneOf(side), tenantId, (tx) =>
        tx.query<{ name: string; bytes: string }>(BYTES, [names]),
      );
      return new Map(found.map(({ name, bytes }) => [name, Number(bytes)]));
    }),
  );
  const sizeOf = (table: CatalogTable): number =>
    Math.min(here?.get(tableSql(table)) ?? 0, there?.get(tableSql(table)) ?? 0);
  return tables.map((table) => ({ table, bytes: sizeOf(table) })).sort((a, b) => b.bytes - a.bytes);
}

/**
 * Compares every copied table, each on one lane of either side and at most four at once; answers
 * their checks, the largest table first.
 */
export async function verifyTenant(options: VerifyTenantOptions): Promise<TableCheck[]> {
  const { source, target, tenantId, manyRows, rangeRows, onTable, signal } = options;
  signal?.throwIfAborted();
  const tables = await largestFirst(options, options.tables ?? (await copiedTables(options)));
  const checks: TableCheck[] = [];
  let next = 0;
  let failed = false;
  const work = async (from: SqlRunner, to: SqlRunner): Promise<void> => {
    try {
      while (next < tables.length && !failed) {
        signal?.throwIfAborted();
        const at = next++;
        const { table, bytes } = tables[at] as (typeof tables)[number];
        // Where no second range fits, the end of the first is not asked for.
        const large = rangeRows !== undefined && bytes > rangeRows * ROW_BYTES;
        const check = await verifyTable({
          source: { ...source, lanes: [from] },
          target: { ...target, lanes: [to] },
          tenantId,
          table,
          manyRows,
          ...(large ? { rangeRows, signal } : {}),
        });
        checks[at] = check;
        await onTable?.(check);
      }
    } catch (error) {
      // The other lanes stop at their next table.
      failed = true;
      throw error;
    }
  };
  const pairs = Math.min(source.lanes.length, target.lanes.length, MAX_LANES);
  await allEnded(
    Array.from({ length: pairs }, (_, i) =>
      work(source.lanes[i] as SqlRunner, target.lanes[i] as SqlRunner),
    ),
  );
  return checks;
}

// ---------- the repair ----------

// The rows of a batch are found by their address alone, whatever the statistics of the target say:
// with those from before the tenant came, the planner may read all its rows for every batch.
const BY_ADDRESS = `select set_config('enable_seqscan', 'off', true),
  set_config('enable_indexscan', 'off', true), set_config('enable_indexonlyscan', 'off', true),
  set_config('enable_bitmapscan', 'off', true)`;

/**
 * Deletes the tenant's rows of a table that `only` holds for, in transactions of the batch size.
 * One pass lists their addresses, held on the server outside a transaction. An address stays valid:
 * only the engine writes the tenant's rows on the target.
 */
async function deleteRows(options: Omit<RepairOptions, 'source'>, only: string): Promise<void> {
  const { target, tenantId, table, batchRows, throttle, signal } = options;
  const lane = laneOf(target);
  const limit = batchLimit(table, batchRows);
  const rowsOf = `from ${tableSql(table)} t where t.tenant_id = $1::uuid and ${only}`;
  signal?.throwIfAborted();
  await readTenant(lane, tenantId, (tx) =>
    tx.query(
      `declare copy_stale no scroll cursor with hold for
        select t.tableoid::text as part, t.ctid::text as address ${rowsOf}`,
      [tenantId],
    ),
  );
  try {
    for (let deleted = limit; deleted === limit; ) {
      signal?.throwIfAborted();
      // A new pace for each batch: its time counts from here, not from the start of the pass.
      const pace = paceOf(throttle, signal);
      deleted = await writeTenant(lane, tenantId, async (tx) => {
        const rows = await tx.query<{ part: string; address: string }>(
          `fetch forward ${limit} from copy_stale`,
        );
        await tx.query(BY_ADDRESS);
        // An address is one within its part of a partitioned table.
        for (const part of new Set(rows.map((row) => row.part))) {
          const own = rows.filter((row) => row.part === part).map((row) => `"${row.address}"`);
          await tx.query(
            `delete ${rowsOf} and t.tableoid = $2::text::oid and t.ctid = any($3::text::tid[])`,
            [tenantId, part, `{${own.join(',')}}`],
          );
        }
        return rows.length;
      });
      await pace.rest(deleted);
    }
  } finally {
    // Fails only when the connection is lost, and the cursor with it.
    await readTenant(lane, tenantId, (tx) => tx.query('close copy_stale')).catch(() => {});
  }
}

/**
 * Makes the differing buckets of a table on the target what they are on the source, on the first
 * lane of each side: their rows on the target go, then the source's are written. Every batch is a
 * transaction of its own, so a repair that stopped leaves buckets that differ, and the next check
 * finds them.
 */
export async function repairBuckets(options: RepairOptions): Promise<void> {
  const { source, target, tenantId, table, buckets, differing } = options;
  const { batchRows, throttle, signal } = options;
  if (differing.length === 0) return;
  if (!differing.every((bucket) => Number.isInteger(bucket))) {
    throw new TypeError('verification: a bucket is a whole number');
  }
  // All buckets in one pass over the table: no index knows the bucket of a row.
  const only = `${bucketSql(table, buckets)} in (${differing.join(', ')})`;
  await deleteRows(options, only);
  const lane = laneOf(target);
  const read = { source, tenantId, table, only, batchRows, throttle, signal };
  const done = await readTable(read, async (rows) => {
    await writeTenant(lane, tenantId, (tx) => writeRows(tx, table, rows));
    return rows.length;
  });
  if (!done) throw signal?.reason;
}

const bucketsOf = (checks: readonly TableCheck[]): TableBuckets[] =>
  checks.map(({ table, differing }) => ({ table, buckets: differing }));

/**
 * Compares every copied table and copies again what differs, then compares those tables again, at
 * most `rounds` times. A difference that stays is an answer (`ok: false`), not an error. While the
 * tenant still works on the source, differences left over are normal.
 */
export async function verifyAndRepair(options: VerifyAndRepairOptions): Promise<VerifyResult> {
  const { rounds = 3, batchRows, throttle, ...check } = options;
  const { source, target, tenantId, signal } = check;
  const tables = await copiedTables(check);
  const byName = new Map(tables.map((table) => [table.name, table]));
  const repaired = new Map<TableName, Set<number>>();
  let checks = await verifyTenant({ ...check, tables });
  let round = 0;
  for (; ; round++) {
    checks = checks.filter(({ differing }) => differing.length > 0);
    if (checks.length === 0 || round >= rounds) break;
    const again: CatalogTable[] = [];
    for (const { table: name, buckets, differing } of checks) {
      const table = byName.get(name) as CatalogTable;
      const sides = { source, target, tenantId, table };
      await repairBuckets({ ...sides, buckets, differing, batchRows, throttle, signal });
      const before = repaired.get(name) ?? [];
      repaired.set(name, new Set([...before, ...differing]));
      again.push(table);
    }
    checks = await verifyTenant({ ...check, tables: again });
  }
  return {
    ok: checks.length === 0,
    rounds: round,
    repaired: [...repaired].map(([table, buckets]) => ({
      table,
      buckets: [...buckets].sort((a, b) => a - b),
    })),
    differing: bucketsOf(checks),
  };
}
