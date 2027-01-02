// Replay of generated migrations on another database (design docs/design/part-33.md 4.1, 10;
// TS10AS12): before part 30 copies a tenant that has generated tables, the target database needs
// them. `replayGeneratedMigrations` reads the ledger rows of that one tenant on the source
// (`tenant_id = $1`, never another tenant's), and runs on the target, in order, those whose names
// the target's ledger lacks, each recorded there with the same name, SQL and checksum.
//
// Nothing runs that was not verified first: every row to run is checked before the first one runs
// (its checksum is the sha256 of its stored SQL, `checkRenderedSql` accepts the SQL, every
// `rt_m_` name in it and in the row's name is `generatedTableName(tenant, row's type)`, its
// statements are those of its kind), and with it the whole ledger of the tenant (`verifyOrder`: per
// table the counters are 1, 2, 3, … from its one `create`, in the order the rows were recorded, and
// no row adds a column twice or names one that is not there yet); one failing check stops the
// replay with an error and runs nothing. Both sides are held under the runner's advisory lock
// (`erp:migrate:<schema>`, `withTryLock`): a connection that ended meanwhile took it along, so the
// source is read, and each entry runs, only on the connection that holds it. An entry with the
// no-transaction line runs alone and its index is checked valid and as rendered before its ledger
// row; every other entry runs with its ledger row in one transaction.
import { createHash } from 'node:crypto';
import type postgres from 'postgres';
import { type Env, loadDbEnv } from '../env.ts';
import {
  assertDirectUrl,
  assertLockHolder,
  connect,
  databaseName,
  ensureMetaTables,
  quoteIdent,
  reachLines,
  withTryLock,
} from '../migrate.ts';
import { reachPass, readyInStateB } from '../ops-reach.ts';
import {
  dropGeneratedIndex,
  expectedIndexDef,
  indexOf,
  type LockedSession,
  runAlone,
  tenantUrl,
} from './apply.ts';
import { generatedTableName } from './plan.ts';
import {
  checkRenderedSql,
  type GeneratedMigrationKind,
  isOfKind,
  NO_TRANSACTION_LINE,
  type RenderedStatement,
} from './render.ts';

export interface ReplayGeneratedOptions {
  /** The tenant whose ledger rows are replayed; no other tenant's row is read. */
  tenantId: string;
  /**
   * The source: the migrator's URL of the tenant database, or variables whose migrator URLs lead
   * to it (the tenant's `platform.tenants.database_id` over the tenant URLs).
   */
  from: Env | string;
  /** The target, in the same two forms. */
  to: Env | string;
  log?: (line: string) => void;
  /** Schema of the ledger and name of the advisory lock; `meta` except in tests. */
  schema?: string;
  /** `lock_timeout` of each statement on the target, in milliseconds. */
  lockTimeoutMs?: number;
  /** How long to wait for the advisory lock of each side, in milliseconds. */
  lockWaitMs?: number;
}

export interface ReplayGeneratedResult {
  /** The ledger names run and recorded on the target, in the order they ran. */
  applied: string[];
  /** The tenant's ledger names the target already had (with the same checksum). */
  present: string[];
}

/** A replay that stopped; `code` says why. Nothing after the check that failed has run. */
export class GeneratedReplayError extends Error {
  readonly code: string;
  readonly entry: string | undefined;
  constructor(code: string, message: string, entry?: string) {
    super(entry ? `${message} (${entry})` : message);
    this.name = 'GeneratedReplayError';
    this.code = code;
    this.entry = entry;
  }
}

interface LedgerRow {
  name: string;
  tenant_id: string;
  type_id: string;
  kind: string;
  sql: string;
  checksum: string;
}

interface Verified {
  row: LedgerRow;
  table: string;
  n: number;
  noTransaction: boolean;
  statements: RenderedStatement[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LEDGER_NAME = /^g_(rt_m_[0-9a-f]{40})_(create|columns|index|parity)_([1-9][0-9]{0,8})$/;
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

/**
 * Checks one ledger row of `tenantId` before it may run; throws `GeneratedReplayError` otherwise.
 * Exported for the tests; it reaches no database.
 */
export function verifyLedgerRow(row: LedgerRow, tenantId: string): Verified {
  const fail = (code: string, message: string): never => {
    throw new GeneratedReplayError(code, message, row.name);
  };
  if (row.tenant_id !== tenantId) fail('tenant_mismatch', 'a ledger row of another tenant');
  if (!UUID.test(row.type_id)) fail('type_invalid', 'the type id is not a lower-case uuid');
  if (typeof row.sql !== 'string' || sha256(row.sql) !== row.checksum) {
    fail('checksum_mismatch', 'the checksum is not the sha256 of the stored sql');
  }
  let statements: RenderedStatement[] = [];
  try {
    statements = checkRenderedSql(row.sql);
  } catch {
    fail('sql_refused', 'the stored sql is outside the templates');
  }
  const table = generatedTableName(tenantId, row.type_id);
  const names = row.sql.match(/rt_m_[0-9a-f]*/g) ?? [];
  if (names.length === 0 || names.some((name) => name !== table)) {
    fail('table_mismatch', "the sql names a table that is not the tenant's and type's");
  }
  const m = LEDGER_NAME.exec(row.name);
  if (!m || m[1] !== table || m[2] !== row.kind) {
    fail('name_mismatch', "the name is not the table's and kind's");
  }
  // The name holds one of the four kinds, and the row's.
  if (!isOfKind(row.kind as GeneratedMigrationKind, statements)) {
    fail('kind_mismatch', 'the sql is not what a migration of that kind holds');
  }
  const noTransaction = row.sql.startsWith(`${NO_TRANSACTION_LINE}\n`);
  return { row, table, n: Number((m as RegExpExecArray)[3]), noTransaction, statements };
}

/**
 * Checks the whole ledger of one tenant, in the order its rows were recorded: per table the
 * counters are 1, 2, 3, … (`nextN` of the phase counts them so), the first row and no other is a
 * `create`, no column is added twice, and an index or a check names only columns added before it.
 */
function verifyOrder(recorded: readonly Verified[]): void {
  const tables = new Map<string, { n: number; columns: Set<string> }>();
  for (const { row, table, n, statements } of recorded) {
    const fail = (message: string): never => {
      throw new GeneratedReplayError('order_mismatch', message, row.name);
    };
    const known = tables.get(table);
    if (n !== (known?.n ?? 0) + 1) fail("the counter is not the next of the table's");
    if ((row.kind === 'create') !== (known === undefined)) {
      fail('a table has one create, its first row');
    }
    const columns = known?.columns ?? new Set<string>();
    for (const statement of statements) {
      const adds = ['create_table', 'add_base_column', 'add_field_column'].includes(statement.kind);
      for (const column of statement.columns) {
        if (columns.has(column) === adds) {
          fail(adds ? 'a column is added twice' : 'a column is not there yet');
        }
        if (adds) columns.add(column);
      }
    }
    tables.set(table, { n, columns });
  }
}

/** The migrator's URL of the tenant's database of `where`. */
async function tenantDatabaseUrl(where: Env | string, tenantId: string): Promise<string> {
  if (typeof where === 'string') {
    assertDirectUrl(where);
    return where;
  }
  const { platformUrl, tenantUrls } = loadDbEnv('migrator', where);
  const platform = connect(platformUrl);
  try {
    const [row] = await platform.unsafe(
      'select database_id from platform.tenants where id::text = $1',
      [tenantId],
    );
    if (!row) throw new GeneratedReplayError('tenant_unknown', 'no platform.tenants row');
    const url = tenantUrl(tenantUrls, String(row.database_id));
    if (!url) {
      throw new GeneratedReplayError('database_unknown', 'the tenant database has no URL');
    }
    assertDirectUrl(url);
    return url;
  } finally {
    await platform.end({ timeout: 5 });
  }
}

function sameDatabase(a: string, b: string): boolean {
  const key = (url: string) => {
    const u = new URL(url);
    return `${u.hostname.toLowerCase()}:${u.port || '5432'}/${u.pathname.replace(/^\//, '')}`;
  };
  return key(a) === key(b);
}

async function recordOn(q: postgres.TransactionSql, schema: string, r: LedgerRow) {
  await q.unsafe(
    `insert into ${quoteIdent(schema)}.generated_migrations
       (name, tenant_id, type_id, kind, sql, checksum)
     values ($1, $2, $3, $4, $5, $6)`,
    [r.name, r.tenant_id, r.type_id, r.kind, r.sql, r.checksum],
  );
}

/** One transaction on the connection that holds the lock, with a lock timeout. */
async function locked<T>(
  sql: postgres.Sql,
  session: LockedSession,
  fn: (tx: postgres.TransactionSql) => Promise<T>,
): Promise<T> {
  return (await sql.begin(async (tx) => {
    await tx.unsafe(`set local lock_timeout = ${Math.trunc(session.lockTimeoutMs)}`).simple();
    const [row] = await tx.unsafe('select pg_backend_pid() as backend');
    assertLockHolder(session.lockHolder, row?.backend);
    return fn(tx);
  })) as T;
}

/** Runs one verified entry on the target and records it there. */
async function runEntry(
  to: postgres.Sql,
  v: Verified,
  tenantId: string,
  schema: string,
  session: LockedSession,
): Promise<void> {
  if (!v.noTransaction) {
    await locked(to, session, async (tx) => {
      await tx.unsafe("select set_config('app.tenant_id', $1, true)", [tenantId]);
      await tx.unsafe(v.row.sql).simple();
      await recordOn(tx, schema, v.row);
    });
    return;
  }
  const statement = v.row.sql.split('\n').slice(1).join('\n').replace(/;\s*$/, '');
  const want = expectedIndexDef(statement);
  if (!want) throw new GeneratedReplayError('sql_refused', 'not an index', v.row.name);
  await runAlone(to, session, v.row.sql);
  const have = await indexOf(to, want.name);
  if (!have?.valid) {
    if (have) await dropGeneratedIndex(to, session, want.name);
    throw new GeneratedReplayError('index_failed', 'the index build ended invalid', v.row.name);
  }
  if (have.def !== want.def) {
    throw new GeneratedReplayError('index_mismatch', 'an index of that name differs', v.row.name);
  }
  await locked(to, session, (tx) => recordOn(tx, schema, v.row));
}

/**
 * Applies on `to`, in order (per table, by the counter of its names), the ledger entries of
 * `tenantId` on `from` that `to` lacks, as the migrator, under the advisory lock of both sides.
 * A name `to` has with another checksum or tenant stops the replay. Running it again after it
 * stopped part way continues where it stopped.
 */
export async function replayGeneratedMigrations(
  options: ReplayGeneratedOptions,
): Promise<ReplayGeneratedResult> {
  const { tenantId } = options;
  if (typeof tenantId !== 'string' || !UUID.test(tenantId)) {
    throw new GeneratedReplayError('tenant_id_invalid', 'the tenant id is not a lower-case uuid');
  }
  const schema = options.schema ?? 'meta';
  quoteIdent(schema);
  const lockTimeoutMs = options.lockTimeoutMs ?? 5000;
  const lockWaitMs = options.lockWaitMs ?? 60_000;
  const log = options.log ?? ((line: string) => console.log(line));
  const fromUrl = await tenantDatabaseUrl(options.from, tenantId);
  const toUrl = await tenantDatabaseUrl(options.to, tenantId);
  if (sameDatabase(fromUrl, toUrl)) {
    throw new GeneratedReplayError('same_database', 'the source and the target are one database');
  }
  const lock = `erp:migrate:${schema}`;
  const result: ReplayGeneratedResult = { applied: [], present: [] };
  const from = connect(fromUrl);
  const to = connect(toUrl);
  const wait = {
    ms: lockWaitMs,
    busy: () => new GeneratedReplayError('lock_busy', `the lock ${lock} stayed taken`),
  };
  const replay = async (source: LockedSession, target: LockedSession): Promise<void> => {
    await ensureMetaTables(to, schema, target.lockHolder);
    const rows = (await locked(from, source, (tx) =>
      tx.unsafe(
        `select name, tenant_id::text as tenant_id, type_id::text as type_id, kind, sql, checksum
           from ${quoteIdent(schema)}.generated_migrations
          where tenant_id = $1
          order by applied_at, substring(name from '[0-9]+$')::numeric`,
        [tenantId],
      ),
    )) as unknown as LedgerRow[];
    const there = await to.unsafe(
      `select name, tenant_id::text as tenant_id, checksum
         from ${quoteIdent(schema)}.generated_migrations where name = any ($1::text[])`,
      [rows.map((r) => r.name)],
    );
    const have = new Map(there.map((r) => [String(r.name), r]));
    for (const row of rows) {
      const known = have.get(row.name);
      if (known && (known.tenant_id !== tenantId || known.checksum !== row.checksum)) {
        throw new GeneratedReplayError(
          'ledger_conflict',
          'the target has this name with other content',
          row.name,
        );
      }
    }
    // Every row, also one the target has: the order is checked over the whole ledger.
    const verified = rows.map((row) => verifyLedgerRow(row, tenantId));
    verifyOrder(verified);
    result.present.push(...rows.map((r) => r.name).filter((name) => have.has(name)));
    result.present.sort();
    // The order they were applied in: per table, by the counter n (`g_<table>_<kind>_<n>` counts
    // every kind of the table); a text order of the names would put `columns_2` before `create_1`.
    const todo = verified.filter((v) => !have.has(v.row.name));
    todo.sort((a, b) => (a.table === b.table ? a.n - b.n : a.table < b.table ? -1 : 1));
    await readyInStateB(to, {
      pending: todo.length > 0,
      log: reachLines(databaseName(toUrl), { log }).log,
      lockHolder: target.lockHolder,
    });
    for (const v of todo) {
      await runEntry(to, v, tenantId, schema, target);
      result.applied.push(v.row.name);
      log(`replay: generated applied ${v.row.name}`);
    }
    await reachPass(to, {
      ...reachLines(databaseName(toUrl), { log }),
      lockHolder: target.lockHolder,
    });
  };
  try {
    await withTryLock(
      from,
      lock,
      (source) =>
        withTryLock(
          to,
          lock,
          (target) =>
            replay({ lockTimeoutMs, lockHolder: source }, { lockTimeoutMs, lockHolder: target }),
          wait,
        ),
      wait,
    );
  } finally {
    await Promise.all([from.end({ timeout: 5 }), to.end({ timeout: 5 })]);
  }
  log(`replay: generated ok, ${result.applied.length} applied, ${result.present.length} present`);
  return result;
}
