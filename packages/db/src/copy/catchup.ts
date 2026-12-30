// The catch-up rounds of a tenant move (docs/design/part-30.md 2.20): what the tenant changed while
// the bulk copy ran is copied again, in rounds, while the tenant goes on working. The change log
// names the changed records; the other tables are read by the time of their rows or in full
// (`MOVE_POLICIES`). A round may miss a change (a deleted `append` row, a change no column shows):
// the verification finds it. Each part of a round replaces rows by the source's present ones, so a
// round that was killed anywhere is run again with the same `from` and `roundStart`.
import type { SqlRunner } from '../contract.ts';
import { quoteIdent } from '../migrate.ts';
import {
  batchLimit,
  copiedTables,
  cursorBatches,
  laneOf,
  type Pace,
  paceOf,
  readTable,
  type TextRow,
  type Throttle,
  tableSql,
  tablesToRead,
  textColumns,
  typedRows,
  writeRows,
} from './bulk.ts';
import {
  type AppendPolicy,
  type CatalogTable,
  policyOf,
  type RecordPolicy,
  type TableName,
} from './policies.ts';
import { type CopySide, readBoth, readTenant, writeTenant } from './session.ts';

/**
 * `append` rows are read from this long before the start of the round before: the clocks of the
 * writers differ, and a row carries the time its transaction began.
 */
export const OVERLAP_MS = 120_000;
/** Record ids per page; one page is one transaction on each side. */
export const ID_PAGE = 1_000;

const ENOUGH_IDS = 1_000;
const ENOUGH_MS = 30_000;

export interface RoundOptions {
  source: CopySide;
  target: CopySide;
  tenantId: string;
  /** The horizon saved before the bulk copy, then `next` of the round before. */
  from: bigint;
  /**
   * `startedAt` of the round before, or the time the bulk copy started. Left out, the `append`
   * tables are read in full.
   */
  roundStart?: number;
  /**
   * The tenant's writes have stopped: every change is taken, also one above the horizon, which
   * any other tenant's open transaction holds back.
   */
  final: boolean;
  throttle?: Throttle;
  /** Stops the round before its next read: it rejects with the signal's reason. */
  signal?: AbortSignal;
}

export interface RoundResult {
  /** `from` of the next round. */
  next: bigint;
  /** How many records the change log named. */
  recordIds: number;
  /** Rows written on the target, for the tables that had any. */
  rows: Record<TableName, number>;
  /** When the round started, by the clock of the source, in milliseconds since 1970. */
  startedAt: number;
  ms: number;
}

/** True when another round would hardly make the window shorter. */
export const enough = ({ recordIds, ms }: Pick<RoundResult, 'recordIds' | 'ms'>): boolean =>
  recordIds < ENOUGH_IDS || ms < ENOUGH_MS;

/**
 * The lowest transaction still running in the cluster of the lane: every transaction below it has
 * ended. A 64-bit number, so never a JavaScript number.
 */
export async function readHorizon(lane: SqlRunner): Promise<bigint> {
  const [row] = await lane.query<{ horizon: string }>(
    'select pg_snapshot_xmin(pg_current_snapshot())::text as horizon',
  );
  if (!/^\d+$/.test(row?.horizon ?? '')) throw new Error('catch-up: the horizon is not a number');
  return BigInt(row?.horizon as string);
}

/** What the parts of one round share. */
interface Round {
  from: SqlRunner;
  to: SqlRunner;
  options: RoundOptions;
  tables: CatalogTable[];
  pace: Pace;
  rows: Record<TableName, number>;
}

/** `Pace.read` of the source; rejects when the signal stopped the round. */
async function readSource<T>(round: Round, fn: (tx: SqlRunner) => Promise<T>): Promise<T> {
  const read = await round.pace.read(round.from, round.options.tenantId, fn);
  if (read) return read.value;
  throw round.options.signal?.reason;
}

async function write(
  round: Round,
  to: SqlRunner,
  table: CatalogTable,
  rows: readonly TextRow[],
): Promise<number> {
  if (rows.length === 0) return 0;
  await writeRows(to, table, rows);
  round.rows[table.name] = (round.rows[table.name] ?? 0) + rows.length;
  return rows.length;
}

// ---------- rows by the value of a column ----------

/**
 * Makes the tenant's rows whose columns hold one of the given values each the same on the target
 * as on the source, and answers how many the source has. The target's go first, all of them: a
 * record that is gone goes too, and a unique value that moved between two of them is free.
 *
 * The values are one array of the column's own type and not a join or a list cast from text:
 * PostgreSQL then plans with the values themselves. It uses the index on the column, and where it
 * has none or the target's statistics are missing or old, it looks each row up in a hash of the
 * values: at worst one pass over the tenant's rows, never a comparison of every pair.
 */
async function replaceRows(
  round: Round,
  { from, to }: { from: SqlRunner; to: SqlRunner },
  table: CatalogTable,
  by: Record<string, readonly string[]>,
): Promise<number> {
  const types = new Map(table.columns.map((c) => [c.name, c.type]));
  const columns = Object.keys(by);
  const lists = columns.map(
    (c, i) => ` and t.${quoteIdent(c)} = any($${i + 2}::${types.get(c)}[])`,
  );
  const rowsOf = `from ${tableSql(table)} t where t.tenant_id = $1::uuid${lists.join('')}`;
  const quoted = (value: string) => `"${value.replace(/["\\]/g, '\\$&')}"`;
  const arrays = columns.map((c) => `{${[...new Set(by[c])].map(quoted).join(',')}}`);
  const params = [round.options.tenantId, ...arrays];

  await to.query(`delete ${rowsOf}`, params);
  const statement = { text: `select ${textColumns(table)} ${rowsOf}`, params };
  let written = 0;
  for await (const { rows } of cursorBatches(from, statement, batchLimit(table))) {
    written += await write(round, to, table, rows);
  }
  return written;
}

// ---------- record tables ----------

// Held outside a transaction, on the server: the ids of one moment, of which only a page is here.
const CHANGED = `declare copy_ids no scroll cursor with hold for
  select distinct type_id::text as type_id, record_id::text as record_id from tenant.change_log
   where tenant_id = $1::uuid and record_id is not null
     and txid >= $2::text::bigint and ($3::text is null or txid < $3::text::bigint)
   order by 1, 2`;
const COMPUTED =
  'select field_id::text as id from tenant.computed_fields where tenant_id = $1::uuid';

/** The computed fields of both sides: the target may still have one the source removed. */
async function computedFields({ from, to, options }: Round): Promise<string[]> {
  const read = (lane: SqlRunner) =>
    readTenant(lane, options.tenantId, (tx) =>
      tx.query<{ id: string }>(COMPUTED, [options.tenantId]),
    );
  return [...(await read(from)), ...(await read(to))].map((row) => row.id);
}

/** Copies the rows of the records in the cursor `copy_ids` again; answers how many it named. */
async function catchUpRecords(round: Round): Promise<number> {
  const { tenantId } = round.options;
  const lookups = round.tables.flatMap((table) => {
    const policy = policyOf(table.name);
    return policy?.policy === 'record' ? policy.keys.map((key) => ({ table, key })) : [];
  });
  const fields = lookups.some(({ key }) => key.field) ? await computedFields(round) : [];
  let recordIds = 0;
  for (;;) {
    const page = await readSource(round, async (from) => {
      const named = await from.query<{ type_id: string; record_id: string }>(
        `fetch forward ${ID_PAGE} from copy_ids`,
      );
      if (named.length === 0) return { ids: 0, rows: 0 };
      const ids = named.map((row) => row.record_id);
      const types = named.map((row) => row.type_id);
      const valuesOf = (key: RecordPolicy['keys'][number]) => ({
        ...(key.type && { [key.type]: types }),
        ...(key.field && { [key.field]: fields }),
        [key.id]: ids,
      });
      const rows = await writeTenant(round.to, tenantId, async (to) => {
        let sum = 0;
        for (const { table, key } of lookups) {
          sum += await replaceRows(round, { from, to }, table, valuesOf(key));
        }
        return sum;
      });
      return { ids: named.length, rows };
    });
    recordIds += page.ids;
    await round.pace.rest(page.rows);
    if (page.ids < ID_PAGE) return recordIds;
  }
}

// ---------- rows by their primary key ----------

const keyValues = (table: CatalogTable, row: TextRow): string =>
  JSON.stringify(table.primaryKey.map((name) => row[name]));

/** The rows of `$1` (`keyRows`) with the primary key only, each column in its own type. */
function typedKeys(table: CatalogTable): string {
  const key = new Set(table.primaryKey);
  return typedRows({ ...table, columns: table.columns.filter((c) => key.has(c.name)) });
}

/** From `keyValues`: what `typedKeys` reads. */
const keyRows = (table: CatalogTable, keys: readonly string[]): string =>
  JSON.stringify(
    keys.map((key) => {
      const values: string[] = JSON.parse(key);
      return Object.fromEntries(table.primaryKey.map((name, i) => [name, values[i]]));
    }),
  );

/**
 * The tenant's rows with these keys, each looked up in the primary key: the values are cast first,
 * since under row-level security a condition with a cast in it does not reach the index.
 */
function readKeys(tx: SqlRunner, table: CatalogTable, keys: readonly string[]): Promise<TextRow[]> {
  const same = table.primaryKey.map(quoteIdent).map((name) => `r.${name} = k.${name}`);
  return tx.query<TextRow>(
    `select ${textColumns(table)} from (${typedKeys(table)} offset 0) k
      cross join lateral (
        select * from ${tableSql(table)} r where ${same.join(' and ')} offset 0) t`,
    [keyRows(table, keys)],
  );
}

/** `is true` keeps the list a hash that each row is looked up in, whatever the planner expects. */
async function deleteKeys(
  tx: SqlRunner,
  table: CatalogTable,
  keys: readonly string[],
): Promise<void> {
  if (keys.length === 0) return;
  const key = table.primaryKey.map(quoteIdent).join(', ');
  await tx.query(
    `delete from ${tableSql(table)}
      where ((${key}) in (select ${key} from (${typedKeys(table)}) k)) is true`,
    [keyRows(table, keys)],
  );
}

// ---------- append tables ----------

/** The rows of a policy a round reads on the source, as an SQL condition; none: every row. */
function changedSince(
  table: CatalogTable,
  { since = [], open }: AppendPolicy,
  roundStart: number | undefined,
): string | undefined {
  if (roundStart === undefined) return undefined;
  const cut = Math.max(roundStart - OVERLAP_MS, 0);
  // The first 48 bits of a UUID version 7 are its milliseconds (`id.ts`).
  const hex = Math.floor(cut).toString(16).padStart(12, '0');
  const firstId = `'${hex.slice(0, 8)}-${hex.slice(8)}-0000-0000-000000000000'::uuid`;
  const time = `'${new Date(cut).toISOString()}'::timestamptz`;
  const types = new Map(table.columns.map((c) => [c.name, c.type]));
  const terms = since.map(
    (name) => `t.${quoteIdent(name)} >= ${types.get(name) === 'uuid' ? firstId : time}`,
  );
  return [...terms, ...(open ? [`(${open})`] : [])].join(' or ');
}

/** Copies the new, changed and open rows of an `append` table, and those of its `children`. */
async function catchUpAppend(
  round: Round,
  table: CatalogTable,
  policy: AppendPolicy,
  children: readonly { table: CatalogTable; column: string }[],
): Promise<void> {
  const { source, target, tenantId, roundStart, throttle, signal } = round.options;
  /** Writes `rows`, removes the rows with the keys `gone`, and copies the children of both. */
  const store = async (rows: readonly TextRow[], gone: readonly string[] = []): Promise<number> => {
    if (rows.length + gone.length === 0) return 0;
    const put = (follow: (to: SqlRunner) => Promise<number>) =>
      writeTenant(round.to, tenantId, async (to) => {
        await deleteKeys(to, table, gone);
        return (await write(round, to, table, rows)) + (await follow(to));
      });
    if (children.length === 0) return put(async () => 0);
    // The one key column after `tenant_id`.
    const keys = [...rows.map((row) => keyValues(table, row)), ...gone];
    const parents = keys.map((key): string => JSON.parse(key)[1]);
    return readTenant(round.from, tenantId, (from) =>
      put(async (to) => {
        let sum = 0;
        for (const { table: child, column } of children) {
          sum += await replaceRows(round, { from, to }, child, { [column]: parents });
        }
        return sum;
      }),
    );
  };

  const only = changedSince(table, policy, roundStart);
  const read = { tenantId, table, throttle, signal };
  let done = await readTable({ ...read, source, only }, (rows) => store(rows));
  if (done && policy.open) {
    // What is still open on the target may be closed or gone on the source, without a time.
    const quiet = { ...throttle, maxActive: Number.POSITIVE_INFINITY };
    const open = { ...read, source: target, only: policy.open, throttle: quiet };
    done = await readTable(open, async (held) => {
      const missing = new Map(held.map((row) => [keyValues(table, row), row]));
      const present = await readSource(round, (tx) => readKeys(tx, table, [...missing.keys()]));
      const changed = present.filter((row) => {
        const key = keyValues(table, row);
        const old = missing.get(key);
        missing.delete(key);
        return table.columns.some(({ name }) => row[name] !== old?.[name]);
      });
      return store(changed, [...missing.keys()]);
    });
  }
  if (!done) throw signal?.reason;
}

// ---------- whole tables ----------

const HASH = '#hash';

/** Reads a table in full and writes what differs, in one transaction on the target. */
async function catchUpWhole(round: Round, table: CatalogTable): Promise<void> {
  const { tenantId } = round.options;
  const columns = table.columns.map((c) => `t.${quoteIdent(c.name)}`).join(', ');
  const hash = `md5(row(${columns})::text) as "${HASH}"`;
  const rowsOf = `from ${tableSql(table)} t where t.tenant_id = $1::uuid`;
  const key = table.primaryKey.map(quoteIdent).map((name) => `t.${name}::text as ${name}`);
  const read = await readSource(round, (from) =>
    writeTenant(round.to, tenantId, async (to) => {
      const held = await to.query<TextRow>(`select ${key.join(', ')}, ${hash} ${rowsOf}`, [
        tenantId,
      ]);
      // What stays in it the source no longer has.
      const hashes = new Map(held.map((row) => [keyValues(table, row), row[HASH]]));
      const statement = {
        text: `select ${textColumns(table)}, ${hash} ${rowsOf}`,
        params: [tenantId],
      };
      let sum = 0;
      for await (const { rows } of cursorBatches(from, statement, batchLimit(table))) {
        const changed = rows.filter((row) => {
          const id = keyValues(table, row);
          const same = hashes.get(id) === row[HASH];
          hashes.delete(id);
          return !same;
        });
        await write(round, to, table, changed);
        sum += rows.length;
      }
      await deleteKeys(to, table, [...hashes.keys()]);
      return sum;
    }),
  );
  await round.pace.rest(read);
}

// ---------- the round ----------

/**
 * One round, on the first lane of each side. A change of a transaction still open at its start
 * comes with a later round. A page of records and a `whole` table each hold one read transaction
 * of the source while their rows are written.
 */
export async function catchUpRound(options: RoundOptions): Promise<RoundResult> {
  const { source, target, tenantId, from, roundStart, final, throttle, signal } = options;
  if (typeof from !== 'bigint' || from < 0n) {
    throw new TypeError('catch-up: from is a transaction number, a bigint');
  }
  if (roundStart !== undefined && !Number.isFinite(roundStart)) {
    throw new TypeError('catch-up: roundStart is a time in milliseconds');
  }
  signal?.throwIfAborted();
  const began = performance.now();
  const round: Round = {
    from: laneOf(source),
    to: laneOf(target),
    options,
    tables: await copiedTables(options),
    pace: paceOf(throttle, signal),
    rows: {},
  };

  // The horizon before the ids: every transaction below it has ended, so the ids show its changes.
  const { next, startedAt } = await readTenant(round.from, tenantId, async (tx) => {
    const horizon = await readHorizon(tx);
    const [now] = await tx.query<{ ms: string }>(
      'select floor(extract(epoch from clock_timestamp()) * 1000)::text as ms',
    );
    await tx.query(CHANGED, [tenantId, String(from), final ? null : String(horizon)]);
    return { next: horizon, startedAt: Number(now?.ms) };
  });
  let recordIds: number;
  try {
    recordIds = await catchUpRecords(round);
  } finally {
    // Fails only when the connection is lost, and the cursor with it.
    await readTenant(round.from, tenantId, (tx) => tx.query('close copy_ids')).catch(() => {});
  }

  // A table without a row of the tenant on either side has nothing to copy and nothing to remove. Asked
  // after the horizon, as the tables themselves are read: what comes later is of the next round.
  const look = (lane: SqlRunner) => tablesToRead(lane, tenantId, round.tables);
  const held = await readBoth([round.from, look], [round.to, look]);
  for (const table of round.tables) {
    if (!held.some((names) => names.has(table.name))) continue;
    const policy = policyOf(table.name);
    if (policy?.policy === 'whole') await catchUpWhole(round, table);
    if (policy?.policy !== 'append' || policy.parent) continue;
    const children = round.tables.flatMap((child) => {
      const own = policyOf(child.name);
      const parent = own?.policy === 'append' ? own.parent : undefined;
      return parent?.table === table.name ? [{ table: child, column: parent.column }] : [];
    });
    await catchUpAppend(round, table, policy, children);
  }
  return { next, recordIds, rows: round.rows, startedAt, ms: performance.now() - began };
}
