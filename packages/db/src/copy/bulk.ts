// The bulk copy of a tenant move (docs/design/part-30.md 2.19): every table of one tenant, read by
// primary key in small batches and written to the target. The caller saves the position after each
// batch, so a copy can stop anywhere and go on later; a batch written twice changes nothing. The
// tenant works on meanwhile: what it changes behind the position is the work of the later rounds.
import { setTimeout as delay } from 'node:timers/promises';
import type { SqlRunner } from '../contract.ts';
import { quoteIdent } from '../migrate.ts';
import {
  type CatalogTable,
  type CatalogUniqueIndex,
  catalogTables,
  policyOf,
  type TableName,
  tenantTables,
} from './policies.ts';
import { type CopySide, readBoth, readTenant, writeTenant } from './session.ts';

/** The most rows of one batch; a table with big rows has a smaller `batchRows` in its policy. */
export const BATCH_ROWS = 5_000;
/** A batch, and one statement that writes rows, ends at about this many characters of text. */
export const BATCH_SIZE = 16 * 1024 * 1024;
// The first rows of a batch tell how big its rows are, before more of them are fetched.
const FIRST_FETCH = 16;
const FETCH_GROWTH = 4;

/** How long the copy waits for a quieter source before it looks again; no sleep is longer. */
const PAUSE_MS = 1_000;

/** One row: each column as its own text, by name. SQL null is `null`, a JSON null the text `null`. */
export type TextRow = Record<string, string | null>;

/** How much of the source the copy may take from the other tenants there. */
export interface Throttle {
  /** At most this many rows a second, over all tables. Default 20,000. */
  rowsPerSecond?: number;
  /** The copy waits while more backends than this work in the source database. Default 20. */
  maxActive?: number;
  /** Milliseconds from any start. */
  clock?: () => number;
  sleep?: (ms: number) => Promise<unknown>;
}

interface ReadOptions {
  source: CopySide;
  tenantId: string;
  /** Fewer rows per batch than `BATCH_ROWS`. */
  batchRows?: number;
  throttle?: Throttle;
  /** Stops the copy before its next batch. */
  signal?: AbortSignal;
}

interface CopyOptions extends ReadOptions {
  target: CopySide;
}

export interface CopiedBatch {
  table: TableName;
  /** The primary key of the last row, as JSON text: `after` of a copy that goes on from here. */
  after: string;
  rows: number;
}

export interface ReadTableOptions extends ReadOptions {
  /** From `copiedTables`. */
  table: CatalogTable;
  /** The last saved position; left out, the table is read from its start. */
  after?: string;
  /** An SQL condition on the table's columns: only the rows it holds for are read. */
  only?: string;
}

export interface CopyTableOptions extends Omit<ReadTableOptions, 'only'>, CopyOptions {
  table: CatalogTable;
  /** Called when the batch is committed on the target. */
  onBatch: (batch: CopiedBatch) => Promise<void>;
}

/** How far the copy of a tenant is; plain JSON. */
export interface CopyProgress {
  /** The tables that are read to their end. */
  done: TableName[];
  /** The table being copied, and the position in it. */
  table?: TableName;
  after?: string;
  /** Rows copied per table. */
  rows: Record<TableName, number>;
}

export interface CopyTenantOptions extends CopyOptions {
  /** The last saved progress; left out, the copy starts from the beginning. */
  progress?: CopyProgress;
  save: (progress: CopyProgress) => Promise<void>;
}

export const laneOf = (side: CopySide): SqlRunner => {
  const [lane] = side.lanes;
  if (!lane) throw new TypeError(`bulk copy: database "${side.databaseId}" has no lane`);
  return lane;
};

export const tableSql = (table: CatalogTable): string =>
  table.name.split('.').map(quoteIdent).join('.');

// ---------- the tables ----------

/**
 * Every table a move copies, in name order, as the target has it; its `columns` are the ones the
 * copy reads and writes: those of both sides that are not generated. The table of a placed record
 * type is among them for its own tenant only. Throws for a table that could not be copied.
 */
export async function copiedTables({
  source,
  target,
  tenantId,
}: Pick<CopyOptions, 'source' | 'target' | 'tenantId'>): Promise<CatalogTable[]> {
  const [{ tables: from }, to] = await readBoth(
    [laneOf(source), (lane) => readTenant(lane, tenantId, (tx) => tenantTables(tx, tenantId))],
    [laneOf(target), (lane) => readTenant(lane, tenantId, catalogTables)],
  );
  const targets = new Map(to.map((table) => [table.name, table]));
  const tables = from.flatMap((table) => {
    const policy = policyOf(table.name);
    if (!policy) throw new Error(`bulk copy: ${table.name} has no move policy`);
    if (policy.policy === 'skip') return [];
    const other = targets.get(table.name);
    if (!other) throw new Error(`bulk copy: the target has no table ${table.name}`);
    const written = new Set(table.columns.filter((c) => !c.generated).map((c) => c.name));
    const columns = other.columns.filter((c) => !c.generated && written.has(c.name));
    const names = new Set(columns.map((c) => c.name));
    if (other.primaryKey[0] !== 'tenant_id' || !other.primaryKey.every((c) => names.has(c))) {
      throw new Error(`bulk copy: ${table.name} has no primary key that starts with tenant_id`);
    }
    return [{ ...other, columns }];
  });
  return tables.sort((a, b) => (a.name < b.name ? -1 : 1));
}

// ---------- the tables with rows ----------

/**
 * The longest a look waits for one table. It holds the locks of all of them at once, so it gives way
 * to a migration that locks several, before the server calls the two a deadlock (after 1 s).
 */
const LOOK_LOCK_MS = 500;
const LOCK_NOT_AVAILABLE = '55P03';

/**
 * Which of `tables` hold a row of the tenant, all at one moment and in one statement: a pass over the
 * tables need not go to each of the many that are empty. Fails with `55P03` where a table stays
 * locked. What it sets holds until the end of the transaction, so nothing else is read there.
 */
export async function tablesWithRows(
  tx: SqlRunner,
  tenantId: string,
  tables: readonly TableName[],
  lockMs = LOOK_LOCK_MS,
): Promise<Set<TableName>> {
  if (tables.length === 0) return new Set();
  // By the primary key, which starts with the tenant: with old statistics the planner may expect a
  // row at once, and read a whole table of the neighbours to find none.
  await tx.query(
    `select set_config('lock_timeout', $1, true), set_config('enable_seqscan', 'off', true)`,
    [`${Math.min(lockMs, LOOK_LOCK_MS)}ms`],
  );
  const looks = tables.map((name, at) => {
    const from = name.split('.').map(quoteIdent).join('.');
    return `(select ${at} as at from ${from} where tenant_id = $1::uuid limit 1)`;
  });
  const found = await tx.query<{ at: number }>(looks.join(' union all '), [tenantId]);
  return new Set(found.map(({ at }) => tables[at] as TableName));
}

/**
 * The tables a pass has to go to on this lane: a table that is left out had no row of the tenant at
 * a moment after the call. While a table is locked it answers all: then each is read, and waited
 * for, by itself.
 */
export async function tablesToRead(
  lane: SqlRunner,
  tenantId: string,
  tables: readonly CatalogTable[],
): Promise<Set<TableName>> {
  const names = tables.map(({ name }) => name);
  try {
    return await readTenant(lane, tenantId, (tx) => tablesWithRows(tx, tenantId, names));
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code !== LOCK_NOT_AVAILABLE) throw error;
    return new Set(names);
  }
}

// ---------- reading ----------

/** The select list that reads rows of `table`, named `t` in the statement, as `TextRow`. */
export function textColumns(table: CatalogTable): string {
  return table.columns
    .map((c) => `t.${quoteIdent(c.name)}::text as ${quoteIdent(c.name)}`)
    .join(', ');
}

/** The primary key without `tenant_id`, which is the same in every row of a copy. */
export const keyOf = (table: CatalogTable): string[] => table.primaryKey.slice(1);

function parsePosition(table: CatalogTable, after: string): string[] {
  const position: unknown = JSON.parse(after);
  const fits =
    Array.isArray(position) &&
    position.length === keyOf(table).length &&
    position.every((value) => typeof value === 'string');
  if (!fits) throw new TypeError(`bulk copy: the saved position does not fit ${table.name}`);
  return position;
}

/** The statement that reads the tenant's rows after a position (`only` those), in key order. */
export function keysetRead(
  table: CatalogTable,
  tenantId: string,
  after: string | undefined,
  limit: number,
  only?: string,
): { text: string; params: string[] } {
  // Qualified: `order by "id"` alone would mean the text of the select list, and use no index.
  const key = keyOf(table).map((name) => `t.${quoteIdent(name)}`);
  const position = after === undefined ? [] : parsePosition(table, after);
  const types = new Map(table.columns.map((c) => [c.name, c.type]));
  const values = keyOf(table).map((name, i) => `$${i + 2}::text::${types.get(name)}`);
  // `tenant_id` stays out of the row comparison: with it the index scan would start at the
  // tenant's first row every time and skip the rows before the position one by one.
  let where = 't.tenant_id = $1::uuid';
  if (after !== undefined) {
    where += key.length > 0 ? ` and (${key.join(', ')}) > (${values.join(', ')})` : ' and false';
  }
  if (only !== undefined) where += ` and (${only})`;
  const order = key.length > 0 ? ` order by ${key.join(', ')}` : '';
  return {
    text: `select ${textColumns(table)} from ${tableSql(table)} t where ${where}${order} limit ${limit}`,
    params: [tenantId, ...position],
  };
}

const sizeOf = (row: TextRow): number => {
  let size = 0;
  for (const name in row) size += row[name]?.length ?? 0;
  return size;
};

// The engine is the only one that works as its role while a move runs (its lanes may be several),
// so every other role is somebody else's work.
const ACTIVE = `
  select count(*)::int as active from pg_stat_activity
   where datname = current_database() and backend_type = 'client backend'
     and state = 'active' and usename <> current_user`;

/** Keeps to a throttle: reads wait for a quiet source, and take the time their rows may take. */
export interface Pace {
  /**
   * Runs `fn` in a `readTenant` of the source, once at most `maxActive` other backends work there.
   * Nothing when `signal` stopped the wait; `fn` has not run then.
   */
  read<T>(
    lane: SqlRunner,
    tenantId: string,
    fn: (tx: SqlRunner) => Promise<T>,
  ): Promise<{ value: T } | undefined>;
  /** Waits until as much time went by since the last read began as `rows` rows may take. */
  rest(rows: number): Promise<void>;
}

export function paceOf(throttle: Throttle = {}, signal?: AbortSignal): Pace {
  const { rowsPerSecond = 20_000, maxActive = 20 } = throttle;
  const { clock = () => performance.now(), sleep = delay } = throttle;
  if (!(rowsPerSecond > 0) || !(maxActive >= 0)) {
    throw new TypeError('bulk copy: the throttle needs rowsPerSecond above 0 and maxActive from 0');
  }
  let started = clock();
  return {
    async read(lane, tenantId, fn) {
      while (!signal?.aborted) {
        started = clock();
        const result = await readTenant(lane, tenantId, async (tx) => {
          // Without a limit nobody has to be counted: so in the window, where the tenant waits.
          if (maxActive === Number.POSITIVE_INFINITY) return { value: await fn(tx) };
          const [others] = await tx.query<{ active: number }>(ACTIVE);
          return Number(others?.active) <= maxActive ? { value: await fn(tx) } : undefined;
        });
        if (result) return result;
        await sleep(PAUSE_MS);
      }
      return undefined;
    },
    async rest(rows) {
      let left = (rows / rowsPerSecond) * 1_000 - (clock() - started);
      for (; left > 0 && !signal?.aborted; left -= PAUSE_MS) await sleep(Math.min(left, PAUSE_MS));
    },
  };
}

/** The most rows of one batch of a table: `batchRows`, or fewer by its policy. */
export function batchLimit(table: CatalogTable, batchRows = BATCH_ROWS): number {
  const limit = Math.min(batchRows, policyOf(table.name)?.batchRows ?? BATCH_ROWS, BATCH_ROWS);
  if (!(limit >= 1)) throw new TypeError('bulk copy: a batch has at least one row');
  return limit;
}

/**
 * The rows of a statement in batches of at most `limit` rows and about `BATCH_SIZE`. A cursor,
 * because all its rows must be of one moment: of two moments they could hold one unique value
 * twice. One at a time per transaction; a caller that stops early ends the transaction.
 */
export async function* cursorBatches(
  tx: SqlRunner,
  { text, params }: { text: string; params: readonly string[] },
  limit: number,
): AsyncGenerator<{ rows: TextRow[]; last: boolean }, void> {
  await tx.query(`declare copy_batch no scroll cursor for ${text}`, params);
  for (let last = false; !last; ) {
    const rows: TextRow[] = [];
    let size = 0;
    let ask = Math.min(FIRST_FETCH, limit);
    while (ask > 0 && !last) {
      const fetched = await tx.query<TextRow>(`fetch forward ${ask} from copy_batch`);
      for (const row of fetched) {
        rows.push(row);
        size += sizeOf(row);
      }
      last = fetched.length < ask;
      const fitting = Math.ceil(((BATCH_SIZE - size) * rows.length) / size);
      ask = Math.min(limit - rows.length, ask * FETCH_GROWTH, fitting);
    }
    yield { rows, last };
  }
  await tx.query('close copy_batch');
}

// A batch reads on in the primary key from the position before. With old statistics the planner may
// expect few rows of the tenant, and would read and sort all that are left for every batch.
const IN_KEY_ORDER = `select set_config('enable_sort', 'off', true),
  set_config('enable_incremental_sort', 'off', true)`;

/**
 * Reads the tenant's rows of one table after `after`, batch by batch in key order, on the first
 * lane of `source`; every batch is one transaction, which has ended when `handle` gets the rows and
 * the position after them. `handle` answers how many rows it copied, for the rate. True when the
 * table is read to its end, false when `signal` stopped it before.
 */
export async function readTable(
  options: ReadTableOptions,
  handle: (rows: TextRow[], after: string) => Promise<number>,
): Promise<boolean> {
  const { source, tenantId, table, only, signal } = options;
  const lane = laneOf(source);
  const pace = paceOf(options.throttle, signal);
  const limit = batchLimit(table, options.batchRows);
  let after = options.after;
  for (;;) {
    const statement = keysetRead(table, tenantId, after, limit, only);
    const read = await pace.read(lane, tenantId, async (tx) => {
      await tx.query(IN_KEY_ORDER);
      const { value } = await cursorBatches(tx, statement, limit).next();
      return value ?? { rows: [], last: true };
    });
    if (!read) return false;
    const { rows, last } = read.value;
    const end = rows.at(-1);
    if (end) {
      after = JSON.stringify(keyOf(table).map((name) => end[name]));
      // Each batch takes at least the time its rows may take, so the rate holds over all tables.
      await pace.rest(await handle(rows, after));
    }
    if (last) return true;
  }
}

// ---------- writing ----------

/** A select of the rows in `$1`, a JSON array of `TextRow`s, each column in its own type. */
export function typedRows(table: CatalogTable): string {
  const names = table.columns.map((c) => quoteIdent(c.name));
  const values = table.columns.map((c, i) => `r.${names[i]}::${c.type} as ${names[i]}`);
  const texts = names.map((name) => `${name} text`);
  return `select ${values.join(', ')} from json_to_recordset($1::text::json) as r(${texts.join(', ')})`;
}

function insertSql(table: CatalogTable): string {
  const names = table.columns.map((c) => quoteIdent(c.name));
  const key = new Set(table.primaryKey);
  const others = table.columns.filter((c) => !key.has(c.name)).map((c) => quoteIdent(c.name));
  const update = others.map((name) => `${name} = excluded.${name}`).join(', ');
  return `insert into ${tableSql(table)} (${names.join(', ')}) ${typedRows(table)}
    on conflict (${table.primaryKey.map(quoteIdent).join(', ')})
    do ${update ? `update set ${update}` : 'nothing'}`;
}

/**
 * Deletes the tenant's rows that hold a value of `index` which `$1` gives to another row. Each
 * written row looks up its holder in the index itself, because a join of the two sides compared
 * every pair of rows: minutes for one conflict in a full batch. Both `offset 0` are needed: the
 * inner one keeps the order of the join, the other casts the values first, since under row-level
 * security a condition with a cast in it does not reach the index. And `is true` keeps the list of
 * holders a hash, made once: with statistics from before the tenant came, the planner expects one
 * row of the tenant and would look all holders up again for each.
 */
function removeHoldersSql(table: CatalogTable, index: CatalogUniqueIndex): string {
  // Each side is a select from one table, where the index's own expressions mean what they say.
  const key = table.primaryKey.map(quoteIdent);
  const columns = [
    ...key.map((name, i) => `${name} as p${i}`),
    ...index.keys.map((part, i) => `(${part}) as k${i}`),
  ].join(', ');
  const where = index.where === null ? '' : ` where ${index.where}`;
  // One lookup, or where nulls are equal one for each choice of parts that are null: an index
  // finds `=` and `is null`, but not `is not distinct from`.
  let lookups = [index.where === null ? [] : [`(${index.where})`]];
  index.keys.forEach((part, i) => {
    const equal = lookups.map((terms) => [...terms, `(${part}) = new.k${i}`]);
    const bothNull = lookups.map((terms) => [...terms, `(${part}) is null and new.k${i} is null`]);
    const nullable = index.nullsNotDistinct && part !== 'tenant_id';
    lookups = nullable ? [...equal, ...bothNull] : equal;
  });
  const holders = lookups.map(
    (terms) =>
      `select ${key.map((name, i) => `${name} as p${i}`).join(', ')}
         from ${tableSql(table)} where ${terms.join(' and ')}`,
  );
  const keyOfSide = (side: string) => key.map((_, i) => `${side}.p${i}`).join(', ');
  return `delete from ${tableSql(table)}
    where ((${key.join(', ')}) in (
      select ${keyOfSide('held')}
        from (select ${columns} from (${typedRows(table)}) b${where} offset 0) new
        cross join lateral (select * from (${holders.join(' union all ')}) h offset 0) held
       where (${keyOfSide('held')}) <> (${keyOfSide('new')}))) is true`;
}

/** The rows in statements of a bounded size: one text of a whole table may be too long. */
function* statements(rows: readonly TextRow[]): Generator<string> {
  let part: TextRow[] = [];
  let size = 0;
  for (const row of rows) {
    const own = sizeOf(row);
    if (part.length === BATCH_ROWS || (part.length > 0 && size + own > BATCH_SIZE)) {
      yield JSON.stringify(part);
      part = [];
      size = 0;
    }
    part.push(row);
    size += own;
  }
  if (part.length > 0) yield JSON.stringify(part);
}

const UNIQUE_VIOLATION = '23505';

/**
 * Writes rows of the tenant on the target inside its `writeTenant`: new ones are inserted, those
 * whose primary key exists are overwritten. The rows are of one moment of the source and hold every
 * column of `table` (from `copiedTables`). A stale row of the target that still holds a unique value of a
 * written row is removed; where the source has it still, a later round or the verification brings
 * it back.
 */
export async function writeRows(
  tx: SqlRunner,
  table: CatalogTable,
  rows: readonly TextRow[],
): Promise<void> {
  const insert = insertSql(table);
  for (const values of statements(rows)) {
    if (table.uniqueIndexes.length === 0) {
      await tx.query(insert, [values]);
      continue;
    }
    await tx.query('savepoint copy_rows');
    try {
      await tx.query(insert, [values]);
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code !== UNIQUE_VIOLATION) throw error;
      await tx.query('rollback to savepoint copy_rows');
      for (const index of table.uniqueIndexes) {
        await tx.query(removeHoldersSql(table, index), [values]);
      }
      await tx.query(insert, [values]);
    }
    await tx.query('release savepoint copy_rows');
  }
}

// ---------- the copy ----------

/**
 * Copies the tenant's rows of one table after `after`, batch by batch, on the first lane of each
 * side. True when the table is read to its end, false when `signal` stopped it before.
 */
export async function copyTable(options: CopyTableOptions): Promise<boolean> {
  const { target, onBatch, ...read } = options;
  const { tenantId, table } = read;
  const to = laneOf(target);
  return readTable(read, async (rows, after) => {
    await writeTenant(to, tenantId, (tx) => writeRows(tx, table, rows));
    await onBatch({ table: table.name, after, rows: rows.length });
    return rows.length;
  });
}

/**
 * Copies every table that is not `skip`, one after the other in name order, and saves the progress
 * after every batch and every table. True when all are copied, false when `signal` stopped it.
 *
 * It first asks once which of them hold a row: an empty one is read then, as it were, and a row that
 * comes later is the work of the rounds, as in a table that was read before the row came.
 */
export async function copyTenant(options: CopyTenantOptions): Promise<boolean> {
  const { progress, save, ...copy } = options;
  let done = progress?.done ?? [];
  let rows = progress?.rows ?? {};
  const left = (await copiedTables(copy)).filter(({ name }) => !done.includes(name));
  const held = await tablesToRead(laneOf(copy.source), copy.tenantId, left);
  for (const table of left) {
    const { name } = table;
    if (copy.signal?.aborted) return false;
    const finished =
      !held.has(name) ||
      (await copyTable({
        ...copy,
        table,
        after: progress?.table === name ? progress.after : undefined,
        onBatch: async (batch) => {
          rows = { ...rows, [name]: (rows[name] ?? 0) + batch.rows };
          await save({ done, table: name, after: batch.after, rows });
        },
      }));
    if (!finished) return false;
    done = [...done, name];
    await save({ done, rows });
  }
  return true;
}
