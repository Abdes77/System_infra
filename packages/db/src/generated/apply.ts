// The generated-migrations phase of `pnpm db:migrate` (design docs/design/part-33.md 2.2, 2.6, 4.1,
// 5.1; Q33.7, Q33.8): it turns the pending plans of the tenants' type moves into tables, columns
// and indexes, as the migrator, and records each in the ledger `meta.generated_migrations`.
//
// Connections and roles: one migrator connection to the platform database (reads the pending
// rows, writes them back, each in a short transaction with a lock timeout), and one migrator
// connection per tenant database, which holds the runner's advisory lock (`erp:migrate:<schema>`)
// for the whole database, so the phase never runs beside a file migration or another phase. The
// lock goes with its connection, and the driver replaces an ended one without an error: each
// transaction and each statement run alone compares the backend with the one that took the lock,
// and another one ends the run. Per tenant
// the work runs in one transaction with `app.tenant_id` set to the tenant of the platform row
// before anything of the tenant is read: row security binds the migrator too, so only that
// tenant's placement and column rows are seen, and the table name is derived from the
// transaction's own tenant. The DDL, its ledger row and the states commit together; an `index`
// builds alone, outside a transaction (no other transaction of the phase is open in that database
// meanwhile: `create index concurrently` waits for every older snapshot), then its ledger row and
// state commit. A stop anywhere leaves one of three states, each handled at the next run (2.6):
// (a) the tenant committed, the platform row not: nothing to do, `ddl_pending` is cleared;
// (b) an index built, not recorded: found valid in the catalog, recorded without a second build;
// (c) a table without its ledger row: recorded without DDL when it matches what the plan renders,
// otherwise the item fails and nothing is run.
//
// A type that is prepared again (`planned` after a cancel or a move back) keeps the table its
// `create` in the ledger made: what the plan has and the table lacks is added, nothing is dropped,
// and every column row of the plan ends `live`, because the copy fills exactly those. Beyond
// `max_tables_per_database` no table is made: the type waits in `planned` with `table_cap`, which
// is no failure of the run.
//
// The platform row mirrors the placement as it is after the work, read and written under the lock
// every writer of the mirror takes (mirror.ts). An item's error is written to its placement, where
// the reports find it, and goes when the item succeeds; one that is only a wait is only logged.
//
// One tenant never stops the phase for another: whatever goes wrong with a row (a lock its tenant
// holds on either database, a plan that is refused) is that row's failure, and only a lost
// connection, or something that is no tenant's, ends the run. A tenant whose item met a lock until
// its tries were used up is left for the next run, so its locks cost the others one item's wait (and
// at most one lock timeout of parity, which looks at the tenant's other tables all the same). An
// index build that gave up is not counted so: it waits for every older snapshot of the database,
// whoever holds it. The database's other index builds, of every tenant, are then left for the next
// run, and its `create` and `columns` items, which wait for no snapshot, go on.
//
// The databases (TS6BS09b): those of `ownerTargets`, the environment's first, then those only the
// registry knows, by id. A move whose database the run cannot reach (no target of the list, no
// credential that opens, a stored URL that is pooled or none, a refused connection to a database of
// the registry, a database that holds another id) is a failed item, never a line alone, so
// `--generated` exits 1 until it is made. For a database only the registry knows no line or error
// says more than its id, a fixed sentence and an error code: its URL was sealed.
//
// Then, in every tenant database the run visits (all of them, or those of `tenantIds`), under the
// same lock: system-column parity (2.5, last paragraph, TS10AS12). Each generated table of a
// tenant with a move gets, by a `parity` migration, every column the json records table has and
// it lacks; the tenant and type come from its placement read under `app.tenant_id`.
//
// Last of all, for the same tenants, the vacuum of the tables whose type is checked, `ready` or
// `moved` (vacuum.ts): one that is held up is only logged, one that fails is `vacuum_failed`.
import { createHash } from 'node:crypto';
import type postgres from 'postgres';
import { type Env, loadDbEnv } from '../env.ts';
import {
  assertDirectUrl,
  assertLockHolder,
  connect,
  databaseName,
  ensureMetaTables,
  isTransient,
  quoteIdent,
  readDatabaseIdentity,
  withTryLock,
} from '../migrate.ts';
import {
  codeSuffix,
  ownerTargets,
  registryEnv,
  TARGET_PROBLEMS,
  type TargetProblem,
} from '../migrate-targets.ts';
import { DatabasesError } from '../registry-write.ts';
import { mirrorLock, readPlacementNow, runnerOf, writeMirror } from './mirror.ts';
import {
  fieldColumn,
  GeneratedPlanError,
  generatedTableName,
  parseTypeTablePlan,
  type TypeTablePlan,
} from './plan.ts';
import {
  type BaseColumn,
  type RenderedMigration,
  renderColumns,
  renderCreate,
  renderIndex,
  renderParity,
  WHOLE_TEXT_LENGTH,
} from './render.ts';
import { VACUUM_LIMIT_MS, vacuumTables } from './vacuum.ts';

export interface ApplyGeneratedOptions {
  /**
   * Variables to read the migrator's URLs and DATABASE_SECRET_KEYS from; default: the process
   * environment, else `dev`.
   */
  env?: Env;
  /** A local target (`dev`, `test`, `moved`, ...) for the URLs; the keys still come from `env`. */
  target?: string;
  /** Only the platform rows of these tenants (tests act on their own); default: every tenant. */
  tenantIds?: string[];
  /** Checked between items: once aborted, the phase stops before the next item. */
  signal?: AbortSignal;
  log?: (line: string) => void;
  /** Schema of the bookkeeping tables and name of the advisory lock; `meta` except in tests. */
  schema?: string;
  /** `lock_timeout` of each statement, in milliseconds. */
  lockTimeoutMs?: number;
  /** How often an item that failed with a transient error is tried again in this run. */
  retries?: number;
  retryPauseMs?: number;
  /** The time all vacuums of the run have together, in milliseconds; ten minutes unless given. */
  vacuumLimitMs?: number;
}

export interface ApplyGeneratedResult {
  /** The names of the ledger rows written by this run (`g_<table>_<kind>_<n>`). */
  applied: string[];
  /** The items that failed; each is tried again at the next run. */
  failed: { name: string; error: string }[];
}

/**
 * The codes of the phase. One in a placement's `last_error` was written by it (`table_cap` by the
 * jobs too), and goes when the item succeeds; every other code is a job's.
 */
const PHASE_CODES = [
  'ddl_failed',
  'generated_id_invalid',
  'generated_plan_invalid',
  'index_failed',
  'index_mismatch',
  'placement_missing',
  'plan_mismatch',
  'plan_type_mismatch',
  'records_table_missing',
  'table_cap',
  'table_mismatch',
  'table_missing',
  'tenant_id_invalid',
  'tenant_mismatch',
  'tenant_not_set',
] as const;
type PhaseCode = (typeof PHASE_CODES)[number];

const isPhaseCode = (code: unknown): boolean => (PHASE_CODES as readonly unknown[]).includes(code);

/** What a failed item leaves on its placement: a code and an id. */
interface ItemError {
  code: PhaseCode;
  fieldId?: string;
}

/** An item that cannot be applied as it stands; `code` is written to the placement. */
export class GeneratedApplyError extends Error {
  readonly code: PhaseCode;
  readonly fieldId: string | undefined;
  constructor(code: PhaseCode, message: string, fieldId?: string) {
    super(message);
    this.name = 'GeneratedApplyError';
    this.code = code;
    this.fieldId = fieldId;
  }
}

interface Settings {
  schema: string;
  lockTimeoutMs: number;
  retries: number;
  retryPauseMs: number;
  log: (line: string) => void;
  signal: AbortSignal | undefined;
  /** What the vacuums of all databases of this run have left. */
  vacuumTime: { leftMs: number };
}

/** A session that works under the advisory lock. */
export interface LockedSession {
  /** `lock_timeout` of its statements, in milliseconds. */
  lockTimeoutMs: number;
  /** The backend that took the lock (`withTryLock`); on another one the lock is gone. */
  lockHolder: number;
}

/** The settings of a tenant database's part of the run, under its lock. */
type Locked = Settings &
  LockedSession & {
    /** The most generated tables staff allow in one database (`max_tables_per_database`). */
    maxTables: number;
    /** Set once an index build of this database gave up waiting: the others would wait as long. */
    builds: { gaveUp: boolean };
  };

interface PendingRow {
  tenantId: string;
  typeId: string;
  databaseId: string;
  /** `updated_at` as it was read, to the microsecond. */
  updatedAt: string;
}

interface Placement {
  tenant_id: string;
  type_id: string;
  state: string;
  table_name: string | null;
  plan: unknown;
}

interface ColumnRow {
  field_id: string;
  kind: string;
  text_class: boolean;
  state: string;
  index_state: string;
  index_attempts: number;
}

type Tx = postgres.TransactionSql;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const INDEX_NAME = /^rt_m_[0-9a-f]{40}_i[1-9][0-9]{0,2}u?$/;
/** Index attempts after which an `index` request is left `failed` (design 2.6). */
export const INDEX_ATTEMPTS = 3;

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

/**
 * Connection failures are not tied to one item: they fail the whole run. They are never retried
 * either: the driver would open a new connection, which does not hold the advisory lock.
 */
export function isConnectionError(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return (
    typeof code === 'string' &&
    (code.startsWith('08') ||
      code.startsWith('CONNECTION_') ||
      code === 'CONNECT_TIMEOUT' ||
      code === '57P01')
  );
}

/** A statement gave up waiting for a lock someone else holds. */
const isLockTimeout = (error: unknown): boolean =>
  (error as { code?: unknown } | null)?.code === '55P03';

/** An error a later attempt in this run can get past, on the same (locked) connection. */
export function isRetryable(error: unknown): boolean {
  return isTransient(error) && !isConnectionError(error);
}

function codeOf(error: unknown): PhaseCode {
  if (error instanceof GeneratedApplyError || error instanceof GeneratedPlanError) {
    return error.code;
  }
  return 'ddl_failed';
}

function explain(error: unknown): string {
  const sqlState = (error as { code?: unknown } | null)?.code;
  const code = codeOf(error);
  return code === 'ddl_failed' && typeof sqlState === 'string' ? `${code} (${sqlState})` : code;
}

async function retrying<T>(s: Settings, what: string, fn: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      if (attempt >= s.retries || !isRetryable(e)) throw e;
      const pause = s.retryPauseMs * (attempt + 1);
      s.log(`migrate: generated ${what} failed (${explain(e)}); retrying in ${pause} ms`);
      await sleep(pause);
    }
  }
}

/** One short transaction on the platform database, each of its statements with a lock timeout. */
async function onPlatform<T>(
  platform: postgres.Sql,
  s: Settings,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  return (await platform.begin(async (tx) => {
    await tx.unsafe(`set local lock_timeout = ${Math.trunc(s.lockTimeoutMs)}`).simple();
    return fn(tx);
  })) as T;
}

/**
 * One transaction on the tenant database, on the connection that holds the lock, with
 * `app.tenant_id` set to `tenantId` (local to it) before `fn` reads anything; `fn` gets the tenant
 * the transaction holds.
 */
async function inTenant<T>(
  sql: postgres.Sql,
  tenantId: string,
  s: Locked,
  fn: (tx: Tx, tenant: string) => Promise<T>,
): Promise<T> {
  return (await sql.begin(async (tx) => {
    await tx.unsafe(`set local lock_timeout = ${Math.trunc(s.lockTimeoutMs)}`).simple();
    const [row] = await tx.unsafe(
      "select set_config('app.tenant_id', $1, true) as tenant, pg_backend_pid() as backend",
      [tenantId],
    );
    assertLockHolder(s.lockHolder, row?.backend);
    const tenant = String(row?.tenant ?? '');
    if (!UUID.test(tenant) || tenant !== tenantId) {
      throw new GeneratedApplyError('tenant_not_set', 'the transaction holds no tenant');
    }
    return fn(tx, tenant);
  })) as T;
}

// ---------------------------------------------------------------------------------------------
// Catalog reads

const COLUMNS_OF = `select a.attname::text as name, format_type(a.atttypid, a.atttypmod) as type,
         a.attnotnull as "notNull", pg_get_expr(d.adbin, d.adrelid) as "default"
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
   where n.nspname = 'tenant' and c.relname = $1 and c.relkind in ('r', 'p')
     and a.attnum > 0 and not a.attisdropped
   order by a.attnum`;

async function columnsOf(q: postgres.Sql | Tx, table: string): Promise<BaseColumn[]> {
  const rows = await q.unsafe(COLUMNS_OF, [table]);
  return rows.map((r) => ({
    name: String(r.name),
    type: String(r.type),
    notNull: r.notNull === true,
    default: r.default === null ? null : String(r.default),
  }));
}

/**
 * The base columns of a generated table (2.5): those of the json records table of this database
 * (`records_v2` when it exists, else `records`, in schema `tenant`) but `data` and `data_long`.
 * Null when neither exists.
 */
async function readBaseColumns(sql: postgres.Sql): Promise<BaseColumn[] | null> {
  const [found] = await sql.unsafe(
    `select c.relname::text as name
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'tenant' and c.relname in ('records_v2', 'records')
        and c.relkind in ('r', 'p')
      order by (c.relname = 'records_v2') desc
      limit 1`,
  );
  if (!found) return null;
  const columns = await columnsOf(sql, String(found.name));
  return columns.filter((c) => c.name !== 'data' && c.name !== 'data_long');
}

async function tableExists(q: postgres.Sql | Tx, table: string): Promise<boolean> {
  const [row] = await q.unsafe(
    `select exists (select from pg_class c join pg_namespace n on n.oid = c.relnamespace
                     where n.nspname = 'tenant' and c.relname = $1) as found`,
    [table],
  );
  return row?.found === true;
}

interface IndexInfo {
  valid: boolean;
  def: string;
}

/** An index of schema `tenant` by name: valid or not, and its `pg_get_indexdef` text. */
export async function indexOf(q: postgres.Sql | Tx, name: string): Promise<IndexInfo | null> {
  const [row] = await q.unsafe(
    `select i.indisvalid as valid, pg_get_indexdef(i.indexrelid) as def
       from pg_index i
       join pg_class c on c.oid = i.indexrelid
       join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'tenant' and c.relname = $1`,
    [name],
  );
  return row ? { valid: row.valid === true, def: String(row.def) } : null;
}

interface TableIndex extends IndexInfo {
  name: string;
}

/** Every index of a table of schema `tenant`, by name. */
async function indexesOf(tx: Tx, table: string): Promise<TableIndex[]> {
  const rows = await tx.unsafe(
    `select c.relname::text as name, pg_get_indexdef(i.indexrelid) as def, i.indisvalid as valid
       from pg_index i
       join pg_class c on c.oid = i.indexrelid
       join pg_class t on t.oid = i.indrelid
       join pg_namespace n on n.oid = t.relnamespace
      where n.nspname = 'tenant' and t.relname = $1
      order by c.relname`,
    [table],
  );
  return rows.map((r) => ({ name: String(r.name), def: String(r.def), valid: r.valid === true }));
}

/** The generated tables of this database, by the catalog (schema `tenant`, `rt_m_<40 hex>`). */
async function generatedTables(q: postgres.Sql | Tx): Promise<string[]> {
  const rows = await q.unsafe(
    `select c.relname::text as name
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'tenant' and c.relkind in ('r', 'p')
        and c.relname ~ '^rt_m_[0-9a-f]{40}$'
      order by 1`,
  );
  return rows.map((r) => String(r.name));
}

// ---------------------------------------------------------------------------------------------
// "Matches": what the rendered SQL makes, as the catalog shows it

const CREATE_INDEX =
  /^create index (?:concurrently if not exists )?"([a-z0-9_]+)" on "tenant"\."(rt_m_[0-9a-f]{40})" \((.+)\) where "deleted_at" is null(?: and (.+))?$/;
const INDEX_COLUMN = /^"([a-z0-9_]+)"(?: collate "(C)")?$/;
/** The md5 of a text column, the one call an index holds. */
const TEXT_DIGEST = /^md5\("(f_[0-9a-f]{32})"\)$/;
/** What the index on the whole value of a text leaves out (`WHOLE_TEXT_LENGTH`). */
const WHOLE_TEXT = new RegExp(`^${WHOLE_TEXT_LENGTH} >= length\\("(f_[0-9a-f]{32})"\\)$`);

/** The `pg_get_indexdef` text of a rendered `create index` statement; null for another statement. */
export function expectedIndexDef(statement: string): { name: string; def: string } | null {
  const m = CREATE_INDEX.exec(statement.trim());
  if (!m) return null;
  const [, name, table, list, limit] = m as unknown as [string, string, string, string, string?];
  const columns = list.split(', ').map((part) => {
    const text = TEXT_DIGEST.exec(part);
    if (text) return `md5(${text[1]})`;
    const c = INDEX_COLUMN.exec(part);
    if (!c) throw new GeneratedApplyError('table_mismatch', 'an index column outside the pattern');
    return c[2] ? `${c[1]} COLLATE "${c[2]}"` : String(c[1]);
  });
  let where = '(deleted_at IS NULL)';
  if (limit !== undefined) {
    const whole = WHOLE_TEXT.exec(limit);
    if (!whole)
      throw new GeneratedApplyError('table_mismatch', 'an index limit outside the pattern');
    where = `(${where} AND (${WHOLE_TEXT_LENGTH} >= length(${whole[1]})))`;
  }
  return {
    name,
    def: `CREATE INDEX ${name} ON tenant.${table} USING btree (${columns.join(', ')}) WHERE ${where}`,
  };
}

const TYPE_SPELLING: Readonly<Record<string, string>> = { timestamptz: 'timestamp with time zone' };
const COLUMN_LINE = /^"([a-z0-9_]+)" ([a-z ]+?)( not null)?(?: default (.+))?$/;

const CONSTRAINT_LINE = /^constraint "([a-z0-9_]+)" (.+)$/;
const MONEY_CHECK = /^check \(\("([a-z0-9_]+)" is null\) = \("([a-z0-9_]+)" is null\)\)$/;

/** The `pg_get_constraintdef` text of a rendered table constraint. */
function expectedConstraintDef(text: string): string {
  if (text === 'primary key ("tenant_id", "id")') return 'PRIMARY KEY (tenant_id, id)';
  if (text === 'check ("version" >= 1)') return 'CHECK ((version >= 1))';
  if (text === `check (jsonb_typeof("extra") = 'object')`) {
    return "CHECK ((jsonb_typeof(extra) = 'object'::text))";
  }
  const money = MONEY_CHECK.exec(text);
  if (money) return `CHECK (((${money[1]} IS NULL) = (${money[2]} IS NULL)))`;
  throw new GeneratedApplyError('table_mismatch', 'a rendered constraint outside the pattern');
}

const byName = (a: { name: string }, b: { name: string }): number => a.name.localeCompare(b.name);

/** The columns, constraints, indexes and comment a rendered `create` makes, as the catalog has them. */
function expectedOfCreate(m: RenderedMigration): {
  columns: BaseColumn[];
  constraints: { name: string; def: string }[];
  indexes: { name: string; def: string }[];
  comment: string;
} {
  const statements = m.sql.split(';\n').map((x) => x.trim());
  const create = statements[0] ?? '';
  const body = create.slice(create.indexOf('(\n') + 2, create.lastIndexOf('\n)'));
  const columns: BaseColumn[] = [];
  const constraints: { name: string; def: string }[] = [];
  for (const line of body.split(',\n')) {
    const text = line.trim();
    const constraint = CONSTRAINT_LINE.exec(text);
    if (constraint) {
      constraints.push({
        name: String(constraint[1]),
        def: expectedConstraintDef(String(constraint[2])),
      });
      continue;
    }
    const c = COLUMN_LINE.exec(text);
    if (!c)
      throw new GeneratedApplyError('table_mismatch', 'a rendered column outside the pattern');
    const type = String(c[2]);
    columns.push({
      name: String(c[1]),
      type: TYPE_SPELLING[type] ?? type,
      notNull: c[3] !== undefined,
      default: c[4] ?? null,
    });
  }
  const table = m.tableName;
  const indexes = [
    {
      name: `${table}_pkey`,
      def: `CREATE UNIQUE INDEX ${table}_pkey ON tenant.${table} USING btree (tenant_id, id)`,
    },
  ];
  for (const statement of statements) {
    const index = expectedIndexDef(statement);
    if (index) indexes.push(index);
  }
  const comment = /^comment on table "tenant"\."rt_m_[0-9a-f]{40}" is '([^']+)'$/.exec(
    statements.find((x) => x.startsWith('comment on table')) ?? '',
  )?.[1];
  if (!comment)
    throw new GeneratedApplyError('table_mismatch', 'the rendered create has no comment');
  return {
    columns,
    constraints: constraints.sort(byName),
    indexes: indexes.sort(byName),
    comment,
  };
}

/** What the catalog says of a table itself; `same_policy`, `same_grants` as the placements' are. */
async function relationOf(tx: Tx, table: string) {
  const [rel] = await tx.unsafe(
    `select obj_description(c.oid, 'pg_class') as comment, c.relrowsecurity as rls,
            c.relforcerowsecurity as forced, pg_get_userbyid(c.relowner)::text as owner,
            c.relpersistence = 'p' as logged, c.relhasrules as rules,
            (select count(*)::int from pg_trigger g
              where g.tgrelid = c.oid and not g.tgisinternal) as triggers,
            (select count(*)::int from pg_attribute a
              where a.attrelid = c.oid and a.attacl is not null) as column_grants,
            (select array_agg(x::text order by x::text) from unnest(c.relacl) x)
              is not distinct from
            (select array_agg(x::text order by x::text) from pg_class p, unnest(p.relacl) x
              where p.oid = 'tenant.record_type_placements'::regclass) as same_grants,
            (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies,
            (select count(*)::int from pg_policy p, pg_policy r
              where p.polrelid = c.oid and r.polrelid = 'tenant.record_type_placements'::regclass
                and p.polname = 'tenant_isolation' and r.polname = 'tenant_isolation'
                and p.polcmd = r.polcmd and p.polpermissive = r.polpermissive
                and p.polroles = r.polroles
                and pg_get_expr(p.polqual, p.polrelid) = pg_get_expr(r.polqual, r.polrelid)
                and pg_get_expr(p.polwithcheck, p.polrelid)
                    = pg_get_expr(r.polwithcheck, r.polrelid)) as same_policy
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'tenant' and c.relname = $1`,
    [table],
  );
  return rel;
}

/**
 * What no generated table may lack: row security enabled and forced, exactly the one policy
 * `tenant_fn.protect` makes, the migrator as its owner, and logged (a publication takes no other).
 */
function guardDifference(rel: Awaited<ReturnType<typeof relationOf>>): string | null {
  if (rel?.rls !== true || rel?.forced !== true) return 'row security';
  if (rel?.policies !== 1 || rel?.same_policy !== 1) return 'policy';
  if (rel?.owner !== 'erp_migrator') return 'owner';
  if (rel?.logged !== true) return 'persistence';
  return null;
}

/**
 * Why the existing table differs from what `m` (a rendered `create`) makes, or null when it
 * matches: the same columns (name, type, not null, default, in order), the same constraints and
 * indexes (each valid, same definition), the same comment (tenant, type and plan hash), owned by
 * the migrator, row security enabled and forced, with exactly the one policy `tenant_fn.protect`
 * makes; logged, without a trigger or a rule, and granted as `tenant.record_type_placements` is
 * (the default privileges of the schema), with no grant on a column.
 */
async function tableDifference(tx: Tx, m: RenderedMigration): Promise<string | null> {
  const table = m.tableName;
  const want = expectedOfCreate(m);
  const have = await columnsOf(tx, table);
  if (JSON.stringify(have) !== JSON.stringify(want.columns)) return 'columns';
  const indexes = await indexesOf(tx, table);
  const haveIndexes = indexes.map(({ name, def }) => ({ name, def }));
  haveIndexes.sort(byName);
  if (indexes.some((index) => !index.valid)) return 'indexes';
  if (JSON.stringify(haveIndexes) !== JSON.stringify(want.indexes)) return 'indexes';
  // Not-null constraints have rows here from PostgreSQL 18 on; the columns above cover them.
  const constraints = await tx.unsafe(
    `select r.conname::text as name, pg_get_constraintdef(r.oid) as def
       from pg_constraint r
       join pg_class c on c.oid = r.conrelid
       join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'tenant' and c.relname = $1 and r.contype <> 'n'`,
    [table],
  );
  const haveConstraints = constraints.map((r) => ({ name: String(r.name), def: String(r.def) }));
  haveConstraints.sort(byName);
  if (JSON.stringify(haveConstraints) !== JSON.stringify(want.constraints)) return 'constraints';
  const rel = await relationOf(tx, table);
  if (rel?.comment !== want.comment) return 'comment';
  const guard = guardDifference(rel);
  if (guard !== null) return guard;
  if (rel?.triggers !== 0 || rel?.rules !== false) return 'triggers or rules';
  if (rel?.same_grants !== true || rel?.column_grants !== 0) return 'grants';
  return null;
}

// ---------------------------------------------------------------------------------------------
// The ledger

async function nextN(q: postgres.Sql | Tx, s: Settings, table: string): Promise<number> {
  const [row] = await q.unsafe(
    `select count(*)::int as n from ${quoteIdent(s.schema)}.generated_migrations
      where left(name, $2) = $1`,
    [`g_${table}_`, `g_${table}_`.length],
  );
  return Number(row?.n ?? 0) + 1;
}

async function recorded(
  q: postgres.Sql | Tx,
  s: Settings,
  tenantId: string,
  typeId: string,
  sqlText: string,
): Promise<boolean> {
  const [row] = await q.unsafe(
    `select exists (select from ${quoteIdent(s.schema)}.generated_migrations
                     where tenant_id = $1 and type_id = $2 and checksum = $3 and sql = $4) as found`,
    [tenantId, typeId, sha256(sqlText), sqlText],
  );
  return row?.found === true;
}

/** Whether the ledger holds the `create` of the type's table: the phase made it, and never drops one. */
async function madeBefore(tx: Tx, s: Settings, tenantId: string, typeId: string) {
  const [row] = await tx.unsafe(
    `select exists (select from ${quoteIdent(s.schema)}.generated_migrations
                     where tenant_id = $1 and type_id = $2 and kind = 'create') as found`,
    [tenantId, typeId],
  );
  return row?.found === true;
}

async function record(
  tx: Tx,
  s: Settings,
  tenantId: string,
  typeId: string,
  m: RenderedMigration,
): Promise<void> {
  await tx.unsafe(
    `insert into ${quoteIdent(s.schema)}.generated_migrations
       (name, tenant_id, type_id, kind, sql, checksum)
     values ($1, $2, $3, $4, $5, $6)`,
    [m.name, tenantId, typeId, m.kind, m.sql, sha256(m.sql)],
  );
}

// ---------------------------------------------------------------------------------------------
// One tenant's type

const PLACEMENT = `select tenant_id::text as tenant_id, type_id::text as type_id, state, table_name, plan
    from tenant.record_type_placements where type_id = $1`;
const COLUMN_ROWS = `select field_id::text as field_id, kind, text_class, state, index_state,
         index_attempts
    from tenant.record_type_columns where type_id = $1 order by field_id`;

async function readPlacement(tx: Tx, typeId: string, tenant: string): Promise<Placement | null> {
  const [row] = await tx.unsafe(`${PLACEMENT} for update`, [typeId]);
  if (!row) return null;
  // Row security shows only the transaction's tenant; checked again here.
  if (row.tenant_id !== tenant) throw new GeneratedApplyError('tenant_mismatch', 'placement');
  return row as unknown as Placement;
}

/** The plan of a placement, checked against its type and the transaction's tenant. */
function planOf(p: Placement, tenant: string): { plan: TypeTablePlan; table: string } {
  const plan = parseTypeTablePlan(p.plan);
  if (plan.typeId !== p.type_id) {
    throw new GeneratedApplyError('plan_type_mismatch', 'the plan names another type');
  }
  return { plan, table: generatedTableName(tenant, plan.typeId) };
}

/**
 * The column rows of a type, held against its plan before anything is rendered from it: each is a
 * field of the plan, and one whose column was made (it left `requested`) has the plan's kind and
 * text flag, for a column never changes.
 */
async function readColumnRows(tx: Tx, plan: TypeTablePlan): Promise<ColumnRow[]> {
  const rows = (await tx.unsafe(COLUMN_ROWS, [plan.typeId])) as unknown as ColumnRow[];
  const planned = new Map(plan.columns.map((c) => [c.fieldId, c]));
  for (const row of rows) {
    const c = planned.get(row.field_id);
    if (!c) {
      throw new GeneratedApplyError('plan_mismatch', 'a column outside the plan', row.field_id);
    }
    if (row.state !== 'requested' && (c.kind !== row.kind || c.text !== row.text_class)) {
      throw new GeneratedApplyError(
        'plan_mismatch',
        'the plan differs from a made column',
        row.field_id,
      );
    }
  }
  return rows;
}

/** Sets the column rows of `fields` whose column was just made, or found, from the plan. */
async function columnsMade(
  tx: Tx,
  plan: TypeTablePlan,
  fields: readonly string[],
  state: 'added' | 'live',
): Promise<void> {
  const made = plan.columns.filter((c) => fields.includes(c.fieldId));
  await tx.unsafe(
    `update tenant.record_type_columns r
        set state = $5, kind = c.kind, text_class = r.field_id::text = any ($4::text[])
       from unnest($2::text[], $3::text[]) as c (field_id, kind)
      where r.type_id = $1 and r.state = 'requested' and r.field_id::text = c.field_id`,
    [
      plan.typeId,
      made.map((c) => c.fieldId),
      made.map((c) => c.kind),
      made.filter((c) => c.text).map((c) => c.fieldId),
      state,
    ],
  );
}

/** The table of a placement that has one: the name must be the transaction tenant's. */
async function existingTable(tx: Tx, p: Placement, tenant: string) {
  const { plan, table } = planOf(p, tenant);
  if (p.table_name !== table) {
    throw new GeneratedApplyError('table_mismatch', 'the placement names another table');
  }
  if (!(await tableExists(tx, table))) {
    throw new GeneratedApplyError('table_missing', 'the placement table does not exist');
  }
  return { plan, table };
}

/** Writes the failure of an item on its placement, where it outlives the next report. */
async function keepError(tx: Tx, typeId: string, error: ItemError): Promise<void> {
  // Every update of a placement raises its `rev`: none for an error that is there already.
  await tx.unsafe(
    `update tenant.record_type_placements set last_error = $2::jsonb
      where type_id = $1 and last_error is distinct from $2::jsonb`,
    // An object: the connection encodes a jsonb parameter once (json-types.ts).
    [typeId, { ...error }],
  );
}

/**
 * Takes an error the phase wrote off the placement once nothing is pending any more; one a job
 * wrote stays. An index that was given up is not solved: while there is one, `index_failed` names
 * it.
 */
async function clearSolved(tx: Tx, typeId: string): Promise<void> {
  const now = await readPlacementNow(runnerOf(tx), typeId);
  const had = now?.lastError as { code?: unknown; fieldId?: unknown } | null | undefined;
  if (!now || !had || now.report.ddlPending || !isPhaseCode(had.code)) return;
  // A flagged type waits at the cap for its table: a job wrote that.
  if (had.code === 'table_cap' && now.state === 'flagged') return;
  const [first] = now.failedIndexes;
  if (had.code === 'index_failed' && now.failedIndexes.some((id) => id === had.fieldId)) return;
  const left: ItemError | null = first ? { code: 'index_failed', fieldId: first } : null;
  await tx.unsafe(
    `update tenant.record_type_placements set last_error = $2::jsonb
      where type_id = $1 and last_error = $3::jsonb`,
    [typeId, left as postgres.JSONValue, had as postgres.JSONValue],
  );
}

/** Indexable kinds (2.5): a field index exists only for these. */
const INDEXED_KINDS = new Set(['text', 'numeric', 'money', 'date', 'timestamptz', 'uuid']);

/** What the transaction of an item did; it counts, and is logged, once that has committed. */
type Step =
  | { kind: 'no placement' }
  | { kind: 'no table'; state: string }
  | { kind: 'at the cap'; tables: number }
  | { kind: 'table'; applied: string | null; adopted: boolean };

/** The rendered indexes of a field that is `indexed` in the plan (2.5): one, or two for a text. */
function indexVariants(tenantId: string, plan: TypeTablePlan, fieldId: string) {
  const c = plan.columns.find((x) => x.fieldId === fieldId);
  const input = { tenantId, plan, fieldId, n: 1 };
  const variants = [renderIndex(input)];
  if (c?.kind === 'text' && c.text) variants.push(renderIndex({ ...input, variant: 'whole' }));
  return variants;
}

/** The name and the `pg_get_indexdef` text of the index an `index` migration builds. */
function expectedOfIndex(m: RenderedMigration): { name: string; def: string } {
  const want = expectedIndexDef(m.sql.split('\n').slice(1).join('\n').replace(/;\s*$/, ''));
  if (!want || want.name !== indexNameOf(m)) {
    throw new GeneratedApplyError('index_mismatch', 'rendered index outside the pattern');
  }
  return want;
}

/**
 * The table of a type that is prepared again, made by the `create` the ledger holds (`m` is what
 * the plan would create now: the types of its columns come from there). It must still be what
 * `guardDifference` asks, with the key `(tenant_id, id)`, and a column of the plan it has must have
 * the plan's type; then the columns it lacks are added by one `columns` migration. Answers the
 * ledger name written, if any, and the `indexed` fields that lack an index: those are built later,
 * as any other. Nothing is dropped, and what the table has beyond the plan stays.
 */
async function keepTable(
  tx: Tx,
  s: Locked,
  tenant: string,
  plan: TypeTablePlan,
  m: RenderedMigration,
  n: number,
  indexed: readonly string[],
): Promise<{ applied: string | null; unindexed: string[] }> {
  const table = m.tableName;
  const differs = (why: string, fieldId?: string): never => {
    throw new GeneratedApplyError('table_mismatch', `the kept table differs (${why})`, fieldId);
  };
  if (!(await tableExists(tx, table))) {
    throw new GeneratedApplyError('table_missing', 'the ledger has a table that does not exist');
  }
  const guard = guardDifference(await relationOf(tx, table));
  if (guard !== null) differs(guard);
  const have = await indexesOf(tx, table);
  const [key] = await tx.unsafe(
    `select pg_get_constraintdef(r.oid) as def
       from pg_constraint r
       join pg_class c on c.oid = r.conrelid
       join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'tenant' and c.relname = $1 and r.contype = 'p'`,
    [table],
  );
  if (key?.def !== 'PRIMARY KEY (tenant_id, id)') differs('primary key');

  const types = new Map((await columnsOf(tx, table)).map((c) => [c.name, c.type]));
  const wanted = expectedOfCreate(m).columns;
  const missing: string[] = [];
  for (const { fieldId } of plan.columns) {
    const column = fieldColumn(fieldId);
    // One column, or two for money: all there, or none.
    const own = wanted.filter((c) => c.name === column || c.name === `${column}_currency`);
    if (own.every((c) => !types.has(c.name))) missing.push(fieldId);
    else if (own.some((c) => types.get(c.name) !== c.type)) differs('columns', fieldId);
  }
  const unindexed: string[] = [];
  for (const fieldId of indexed) {
    for (const variant of indexVariants(tenant, plan, fieldId)) {
      const want = expectedOfIndex(variant);
      const found = have.find((index) => index.name === want.name);
      // An index is named by its field's place in the plan: one of another field has the name.
      if (found?.valid && found.def !== want.def) {
        throw new GeneratedApplyError('index_mismatch', 'an index of that name differs', fieldId);
      }
      if (!found?.valid && !unindexed.includes(fieldId)) unindexed.push(fieldId);
    }
  }
  if (missing.length === 0) return { applied: null, unindexed };
  const columns = renderColumns({ tenantId: tenant, plan, fieldIds: missing, n });
  if (columns.tableName !== table) differs('rendered table');
  await tx.unsafe(columns.sql).simple();
  await record(tx, s, tenant, plan.typeId, columns);
  return { applied: columns.name, unindexed };
}

/**
 * The column rows of a type whose table was just made or kept: every one of the plan ends `live`.
 * One that an earlier move left `added` or `filling` goes there in the steps 3301 allows. An index
 * the table has is `ready`, one it lacks (`unindexed`) `requested` with new attempts, and a request
 * left by an earlier plan for a field that this one does not index is taken back.
 */
async function settleRows(
  tx: Tx,
  plan: TypeTablePlan,
  indexed: readonly string[],
  unindexed: readonly string[],
): Promise<void> {
  const fields = plan.columns.map((c) => c.fieldId);
  await columnsMade(tx, plan, fields, 'live');
  for (const [from, to] of [
    ['added', 'filling'],
    ['filling', 'live'],
  ] as const) {
    await tx.unsafe(
      `update tenant.record_type_columns set state = $3 where type_id = $1 and state = $2`,
      [plan.typeId, from, to],
    );
  }
  const setIndex = (to: string, from: readonly string[], ids: readonly string[]) =>
    tx.unsafe(
      `update tenant.record_type_columns
          set index_state = $2, index_attempts = case when $2 = 'requested' then 0 else index_attempts end
        where type_id = $1 and index_state = any ($3::text[]) and field_id::text = any ($4::text[])`,
      [plan.typeId, to, [...from], [...ids]],
    );
  const others = fields.filter((id) => !indexed.includes(id));
  const there = indexed.filter((id) => !unindexed.includes(id));
  await setIndex('ready', ['none', 'requested', 'failed'], there);
  await setIndex('failed', ['ready'], unindexed);
  await setIndex('requested', ['none', 'requested', 'failed'], unindexed);
  await setIndex('requested', ['failed'], others);
  await setIndex('none', ['requested'], others);
}

/**
 * `create` (placement `planned`), in the transaction `tx`: makes the table, or keeps the one an
 * earlier preparation made (`keepTable`), then sets the states. Answers the ledger name written, if
 * any, and whether the table was there without a ledger row; or that the database is at its cap,
 * which is written on the placement and leaves everything else as it is.
 */
async function applyCreate(
  tx: Tx,
  s: Locked,
  p: Placement,
  tenant: string,
  base: BaseColumn[] | null,
  item: { name: string },
): Promise<Step> {
  const { plan, table } = planOf(p, tenant);
  const n = await nextN(tx, s, table);
  const kept = await madeBefore(tx, s, tenant, plan.typeId);
  item.name = `g_${table}_${kept ? 'columns' : 'create'}_${n}`;
  if (!base) throw new GeneratedApplyError('records_table_missing', 'no json records table');
  const rows = await readColumnRows(tx, plan);
  const rowless = plan.columns.find((c) => !rows.some((row) => row.field_id === c.fieldId));
  if (rowless) {
    // The copy fills the columns that have a `live` row: this one would stay empty unseen.
    throw new GeneratedApplyError('plan_mismatch', 'a field without a row', rowless.fieldId);
  }
  const m = renderCreate({ tenantId: tenant, plan, base, n });
  if (m.tableName !== table) throw new GeneratedApplyError('table_mismatch', 'rendered table');
  const indexed = plan.columns
    .filter((c) => c.indexed && INDEXED_KINDS.has(c.kind))
    .map((c) => c.fieldId);
  let applied: string | null = m.name;
  let adopted = false;
  let unindexed: string[] = [];
  if (kept) {
    ({ applied, unindexed } = await keepTable(tx, s, tenant, plan, m, n, indexed));
  } else {
    adopted = await tableExists(tx, table);
    if (adopted) {
      // Stop point (c): a table without its ledger row.
      const why = await tableDifference(tx, m);
      if (why !== null) {
        throw new GeneratedApplyError('table_mismatch', `the existing table differs (${why})`);
      }
    } else {
      // Under the lock of the database, so no other phase makes one between the count and this.
      const tables = (await generatedTables(tx)).length;
      if (tables >= s.maxTables) {
        await keepError(tx, plan.typeId, { code: 'table_cap' });
        return { kind: 'at the cap', tables };
      }
      await tx.unsafe(m.sql).simple();
    }
    await record(tx, s, tenant, plan.typeId, m);
  }
  await tx.unsafe(
    `update tenant.record_type_placements
        set state = 'created', table_name = $2,
            table_created_at = case when $3 then coalesce(table_created_at, now()) else now() end
      where type_id = $1`,
    [plan.typeId, table, kept],
  );
  await settleRows(tx, plan, indexed, unindexed);
  return { kind: 'table', applied, adopted };
}

/**
 * `columns` (column rows `requested` on a table that exists), in the transaction `tx`; the ledger
 * name written.
 */
async function applyColumns(
  tx: Tx,
  s: Locked,
  p: Placement,
  tenant: string,
  requested: string[],
  item: { name: string },
): Promise<string> {
  const { plan, table } = await existingTable(tx, p, tenant);
  const n = await nextN(tx, s, table);
  item.name = `g_${table}_columns_${n}`;
  await readColumnRows(tx, plan);
  const m = renderColumns({ tenantId: tenant, plan, fieldIds: requested, n });
  await tx.unsafe(m.sql).simple();
  await record(tx, s, tenant, plan.typeId, m);
  await columnsMade(tx, plan, requested, 'added');
  return m.name;
}

interface IndexWork {
  fieldId: string;
  variants: RenderedMigration[];
}

/** The `index` items of a placement: its column rows whose index is requested and column exists. */
async function indexWork(sql: postgres.Sql, s: Locked, row: PendingRow): Promise<IndexWork[]> {
  return inTenant(sql, row.tenantId, s, async (tx, tenant) => {
    const [found] = await tx.unsafe(PLACEMENT, [row.typeId]);
    const p = found as unknown as Placement | undefined;
    if (!p || p.table_name === null || p.state === 'planned') return [];
    const { plan } = await existingTable(tx, p, tenant);
    const columns = (await tx.unsafe(COLUMN_ROWS, [row.typeId])) as unknown as ColumnRow[];
    const asked = columns.filter((c) => c.index_state === 'requested' && c.state !== 'requested');
    if (asked.length === 0) return [];
    await readColumnRows(tx, plan);
    const work: IndexWork[] = [];
    for (const c of asked) {
      let variants: RenderedMigration[];
      try {
        variants = indexVariants(tenant, plan, c.field_id);
      } catch (e) {
        if (e instanceof GeneratedPlanError) {
          throw new GeneratedApplyError(e.code, e.message, c.field_id);
        }
        throw e;
      }
      work.push({ fieldId: c.field_id, variants });
    }
    return work;
  });
}

function indexNameOf(m: RenderedMigration): string {
  const name = /^create index concurrently if not exists "([a-z0-9_]+)" on /m.exec(m.sql)?.[1];
  if (!name || !INDEX_NAME.test(name)) {
    throw new GeneratedApplyError('index_mismatch', 'rendered index name outside the pattern');
  }
  return name;
}

/**
 * Runs one statement outside a transaction, on the connection that holds the lock, with a lock
 * timeout (as a no-transaction file).
 */
export async function runAlone(sql: postgres.Sql, session: LockedSession, text: string) {
  await sql.unsafe(`set lock_timeout = ${Math.trunc(session.lockTimeoutMs)}`).simple();
  try {
    const [row] = await sql.unsafe('select pg_backend_pid() as backend');
    assertLockHolder(session.lockHolder, row?.backend);
    await sql.unsafe(text).simple();
  } finally {
    await sql.unsafe('reset lock_timeout').simple();
  }
}

/**
 * Builds one index variant unless it is in the catalog, valid, already (stop point (b)); an invalid
 * one there is what a killed run left, and is dropped first (`if not exists` would build nothing).
 * Answers true when the index is valid and as rendered; false when the build ended invalid (the
 * index is dropped again). A valid index of that name with another definition fails the item.
 */
async function buildIndex(sql: postgres.Sql, s: Locked, m: RenderedMigration): Promise<boolean> {
  const name = indexNameOf(m);
  const want = expectedOfIndex(m);
  let have = await indexOf(sql, name);
  if (!have?.valid) {
    await retrying(s, m.name, async () => {
      if ((await indexOf(sql, name))?.valid === false) await dropGeneratedIndex(sql, s, name);
      try {
        await runAlone(sql, s, m.sql);
      } catch (e) {
        // A build stopped part way leaves an invalid index: the next try, or run, starts from none.
        if (isRetryable(e)) await dropGeneratedIndex(sql, s, name);
        throw e;
      }
    }).catch(async (e) => {
      // A lost connection fails the run (the lock went with it); nothing more runs here. A lock
      // that was not had is no failed build, even when what it left could not be dropped.
      if (isConnectionError(e) || isRetryable(e)) throw e;
      // A failure that leaves an invalid index counts as a failed build below; any other fails.
      if ((await indexOf(sql, name))?.valid === false) return;
      throw e;
    });
    have = await indexOf(sql, name);
  }
  if (!have) throw new GeneratedApplyError('index_mismatch', 'the index was not built');
  if (!have.valid) {
    await dropGeneratedIndex(sql, s, name);
    return false;
  }
  if (have.def !== want.def) {
    throw new GeneratedApplyError('index_mismatch', 'an index of that name differs');
  }
  return true;
}

/** Drops a field index of a generated table (one whose build ended invalid), outside a transaction. */
export async function dropGeneratedIndex(sql: postgres.Sql, session: LockedSession, name: string) {
  if (!INDEX_NAME.test(name)) throw new GeneratedApplyError('index_mismatch', 'index name');
  await runAlone(sql, session, `drop index concurrently if exists "tenant".${quoteIdent(name)}`);
}

/** Records a failed build: one more attempt, `failed` with the error after the third. */
async function indexFailed(
  sql: postgres.Sql,
  s: Locked,
  row: PendingRow,
  fieldId: string,
): Promise<{ attempts: number; failed: boolean }> {
  return inTenant(sql, row.tenantId, s, async (tx) => {
    const [r] = await tx.unsafe(
      `update tenant.record_type_columns
          set index_attempts = index_attempts + 1,
              index_state = case when index_attempts + 1 >= $3 then 'failed' else index_state end
        where type_id = $1 and field_id = $2::uuid
        returning index_attempts, index_state`,
      [row.typeId, fieldId, INDEX_ATTEMPTS],
    );
    const failed = r?.index_state === 'failed';
    if (failed) {
      await tx.unsafe(
        'update tenant.record_type_placements set last_error = $2::jsonb where type_id = $1',
        // An object: the connection encodes a jsonb parameter once (json-types.ts).
        [row.typeId, { code: 'index_failed', fieldId }],
      );
    }
    return { attempts: Number(r?.index_attempts ?? 0), failed };
  });
}

/**
 * Every `index` item of one placement, each built alone, then recorded with its state; `applied`
 * is called with the name of each ledger row once its transaction has committed, `fail` with
 * whether the build itself failed. Nothing is built once a build of this database gave up waiting.
 */
async function applyIndexes(
  sql: postgres.Sql,
  s: Locked,
  row: PendingRow,
  applied: (name: string) => void,
  fail: (name: string, error: unknown, building: boolean) => void,
): Promise<void> {
  const work = await indexWork(sql, s, row);
  for (const item of work) {
    if (s.builds.gaveUp) {
      s.log(
        `migrate: generated ${row.tenantId}/${row.typeId}: index builds left for the next run: ` +
          'one of this database gave up waiting',
      );
      return;
    }
    for (const [k, variant] of item.variants.entries()) {
      if (s.signal?.aborted) return;
      const last = k === item.variants.length - 1;
      let name = variant.name;
      let building = false;
      try {
        name = `g_${variant.tableName}_index_${await nextN(sql, s, variant.tableName)}`;
        const done = await recorded(sql, s, row.tenantId, row.typeId, variant.sql);
        // Also one the ledger has: an index that is gone since is built again (`buildIndex` leaves
        // one that is there), and its row says `ready` only when it stands.
        building = true;
        const valid = await buildIndex(sql, s, variant);
        building = false;
        if (!valid) {
          const { attempts, failed } = await indexFailed(sql, s, row, item.fieldId);
          s.log(
            `migrate: generated ${name}: the build ended invalid ` +
              `(attempt ${attempts} of ${INDEX_ATTEMPTS}${failed ? ', left failed' : ''})`,
          );
          throw new GeneratedApplyError(
            'index_failed',
            'the index build ended invalid',
            item.fieldId,
          );
        }
        const written = await retrying(s, name, () =>
          inTenant(sql, row.tenantId, s, async (tx, tenant) => {
            let entry: string | null = null;
            if (!done) {
              const table = generatedTableName(tenant, row.typeId);
              const n = await nextN(tx, s, table);
              const p = await readPlacement(tx, row.typeId, tenant);
              if (!p) throw new GeneratedApplyError('placement_missing', 'placement gone');
              const { plan } = planOf(p, tenant);
              const m = renderIndex({
                tenantId: tenant,
                plan,
                fieldId: item.fieldId,
                n,
                ...(k === 1 ? { variant: 'whole' as const } : {}),
              });
              if (m.sql !== variant.sql) {
                throw new GeneratedApplyError('index_mismatch', 'the plan changed meanwhile');
              }
              await record(tx, s, tenant, row.typeId, m);
              entry = m.name;
            }
            if (last) {
              await tx.unsafe(
                `update tenant.record_type_columns set index_state = 'ready'
                  where type_id = $1 and field_id = $2::uuid and index_state = 'requested'`,
                [row.typeId, item.fieldId],
              );
              await clearSolved(tx, row.typeId);
            }
            return entry;
          }),
        );
        if (written) applied(written);
      } catch (e) {
        if (isConnectionError(e)) throw e;
        fail(name, e, building);
        if (isLockTimeout(e)) {
          // A lock of the tenant: its other indexes would wait for it too, and are left.
          if (!building) return;
          s.builds.gaveUp = true;
        }
        break;
      }
    }
  }
}

/**
 * One platform row: its placement's DDL, its indexes, then the row itself. Whatever fails for this
 * tenant is in `failed`; only a lost connection is thrown. Answers whether the item met a lock of
 * its tenant until its tries were used up (a build that gave up waiting is not that).
 */
async function applyOne(
  sql: postgres.Sql,
  platform: postgres.Sql,
  row: PendingRow,
  base: BaseColumn[] | null,
  s: Locked,
  result: ApplyGeneratedResult,
): Promise<boolean> {
  const label = `${row.tenantId}/${row.typeId}`;
  let error: ItemError | null = null;
  let failed = false;
  let metLock = false;
  const fail = (name: string, e: unknown, building = false): void => {
    const code = codeOf(e);
    result.failed.push({ name, error: code });
    failed = true;
    // What only waited is tried again at the next run: it is no error of the type.
    if (!isRetryable(e)) {
      error ??= {
        code,
        ...(e instanceof GeneratedApplyError && e.fieldId ? { fieldId: e.fieldId } : {}),
      };
    }
    metLock ||= !building && isLockTimeout(e);
    s.log(`migrate: generated ${name} failed: ${explain(e)}`);
  };
  const applied = (name: string): void => {
    s.log(`migrate: generated applied ${name}`);
    result.applied.push(name);
  };
  const item = { name: nameOf(row.tenantId, row.typeId) };
  // `create` or `columns`: DDL, ledger row and states in one transaction of the tenant.
  let step: Step | null = null;
  try {
    step = await retrying(s, label, () =>
      inTenant(sql, row.tenantId, s, async (tx, tenant): Promise<Step> => {
        const p = await readPlacement(tx, row.typeId, tenant);
        if (!p) return { kind: 'no placement' };
        if (p.state === 'planned') {
          const made = await applyCreate(tx, s, p, tenant, base, item);
          await clearSolved(tx, row.typeId);
          return made;
        }
        if (p.table_name === null) return { kind: 'no table', state: p.state };
        const columns = (await tx.unsafe(COLUMN_ROWS, [row.typeId])) as unknown as ColumnRow[];
        const requested = columns.filter((c) => c.state === 'requested').map((c) => c.field_id);
        if (requested.length === 0) return { kind: 'table', applied: null, adopted: false };
        const name = await applyColumns(tx, s, p, tenant, requested, item);
        await clearSolved(tx, row.typeId);
        return { kind: 'table', applied: name, adopted: false };
      }),
    );
  } catch (e) {
    if (isConnectionError(e)) throw e;
    fail(item.name, e);
  }
  if (step?.kind === 'table') {
    if (step.adopted) {
      s.log(`migrate: generated ${item.name}: the table exists and matches; recorded without DDL`);
    }
    if (step.applied) applied(step.applied);
    try {
      await applyIndexes(sql, s, row, applied, fail);
    } catch (e) {
      if (isConnectionError(e)) throw e;
      fail(nameOf(row.tenantId, row.typeId), e);
    }
  } else if (step) {
    const why = step.kind === 'no table' ? `placement ${step.state}` : step.kind;
    s.log(
      step.kind === 'at the cap'
        ? `migrate: generated ${label} waits: its database has ${step.tables} generated tables, ` +
            `${s.maxTables} are allowed`
        : `migrate: generated ${label} skipped: ${why}`,
    );
  }
  // The platform row, as the migrator, after the tenant's work committed (stop point (a)). It only
  // mirrors the tenant's rows, so no lock is waited for twice here: the next run writes it.
  try {
    if (step?.kind === 'no placement') {
      // Nothing to make: the row stops waiting, unless it was reported anew since it was read (its
      // placement may have come with that report).
      await onPlatform(platform, s, (tx) =>
        tx.unsafe(
          `update platform.record_type_moves set ddl_pending = false, updated_at = now()
            where tenant_id = $1 and type_id = $2 and updated_at = $3::timestamptz`,
          [row.tenantId, row.typeId, row.updatedAt],
        ),
      );
      return metLock;
    }
    // First the placement's error, committed: the row mirrors nothing that could still be rolled
    // back. After a lock of the tenant it waits for the next run, like the item.
    const found = error;
    if (found && !metLock) {
      await inTenant(sql, row.tenantId, s, (tx) => keepError(tx, row.typeId, found));
    } else if (!failed && step?.kind === 'table') {
      await inTenant(sql, row.tenantId, s, (tx) => clearSolved(tx, row.typeId));
    }
    // Reading and writing under the mirror's lock (mirror.ts): a request reported meanwhile waits
    // for it, reads later, and so is not overwritten.
    await inTenant(sql, row.tenantId, s, async (tx) => {
      await mirrorLock(runnerOf(tx), row.typeId);
      const now = await readPlacementNow(runnerOf(tx), row.typeId);
      if (!now) return;
      await onPlatform(platform, s, (p) => writeMirror(runnerOf(p), row.tenantId, now.report));
    });
  } catch (e) {
    if (isConnectionError(e)) throw e;
    fail(nameOf(row.tenantId, row.typeId), e);
  }
  return metLock;
}

/**
 * The most generated tables staff allow in one database. Without the row of the settings nothing is
 * allowed: no table is made until it is there again.
 */
async function maxTablesOf(platform: postgres.Sql, s: Settings): Promise<number> {
  const [row] = await retrying(s, 'platform read', () =>
    onPlatform(platform, s, (tx) =>
      tx.unsafe(
        'select max_tables_per_database as max from platform.record_type_move_settings where id = 1',
      ),
    ),
  );
  return Number(row?.max ?? 0);
}

/** The name an item that failed before rendering is known by. */
function nameOf(tenantId: string, typeId: string): string {
  try {
    return `g_${generatedTableName(tenantId, typeId)}`;
  } catch {
    return `g_${tenantId}_${typeId}`;
  }
}

// ---------------------------------------------------------------------------------------------
// System-column parity (2.5, last paragraph; 2.6 kind `parity`)

/**
 * The tenants of this database whose tables parity looks at: those with a row in
 * `platform.record_type_moves` (only a move makes a generated table) whose `database_id` is one of
 * `databaseIds` (the ids naming this database), and of `tenantIds` when given.
 */
async function parityTenants(
  platform: postgres.Sql,
  s: Settings,
  databaseIds: string[],
  tenantIds: string[] | undefined,
): Promise<string[]> {
  const rows = await retrying(s, 'platform read', () =>
    onPlatform(platform, s, (tx) =>
      tx.unsafe(
        `select distinct m.tenant_id::text as tenant_id
           from platform.record_type_moves m
           join platform.tenants t on t.id = m.tenant_id
          where t.database_id = any ($1::text[])
            and ($2::text[] is null or m.tenant_id::text = any ($2::text[]))
          order by 1`,
        [databaseIds, tenantIds ?? null],
      ),
    ),
  );
  return rows.map((r) => String(r.tenant_id));
}

/**
 * Parity of one placement's table, in its own transaction of the tenant: the tenant and the type
 * come from the placement row read under `app.tenant_id` (never from the table's name or comment);
 * the placement's `table_name` must be the name those two derive, else the item fails and nothing
 * runs. The columns the records table has and the table lacks are added by `renderParity`, with
 * their ledger row. Answers the name written, or null when nothing was missing.
 */
async function parityOne(
  sql: postgres.Sql,
  s: Locked,
  tenantId: string,
  typeId: string,
  base: BaseColumn[],
  claimed: Set<string>,
): Promise<string | null> {
  return retrying(s, `parity ${tenantId}/${typeId}`, () =>
    inTenant(sql, tenantId, s, async (tx, tenant) => {
      const [found] = await tx.unsafe(PLACEMENT, [typeId]);
      const p = found as unknown as Placement | undefined;
      if (!p || p.table_name === null) return null;
      // Row security shows only the transaction's tenant; checked again here.
      if (p.tenant_id !== tenant) throw new GeneratedApplyError('tenant_mismatch', 'placement');
      const table = generatedTableName(tenant, p.type_id);
      if (p.table_name !== table) {
        throw new GeneratedApplyError(
          'table_mismatch',
          "the placement names a table that is not its tenant's and type's",
        );
      }
      claimed.add(table);
      if (!(await tableExists(tx, table))) {
        s.log(`migrate: generated parity g_${table}: the table does not exist; skipped`);
        return null;
      }
      const have = new Set((await columnsOf(tx, table)).map((c) => c.name));
      const missing = base.filter((c) => !have.has(c.name));
      if (missing.length === 0) return null;
      const n = await nextN(tx, s, table);
      const m = renderParity({ tenantId: tenant, typeId: p.type_id, missing, n });
      if (m.tableName !== table) throw new GeneratedApplyError('table_mismatch', 'rendered table');
      await tx.unsafe(m.sql).simple();
      await record(tx, s, tenant, p.type_id, m);
      return m.name;
    }),
  );
}

/**
 * Parity for every generated table of this database (of `tenantIds` when given), after the
 * create, columns and index work and under the same lock. A table no placement of a tenant of this
 * database claims is logged (nothing to derive its tenant from); a failed item, also the read of a
 * tenant's placements, is in `failed`, and after one that met a lock the tenant's other tables
 * wait for the next run. A tenant of `metLock` (an item of it met its lock in this run) is visited
 * too, as that lock may concern one of its tables only, but each table is tried once and the first
 * lock timeout is only logged: the item that met the lock is in `failed` already.
 */
async function parityDatabase(
  sql: postgres.Sql,
  platform: postgres.Sql,
  databaseIds: string[],
  base: BaseColumn[] | null,
  tenantIds: string[] | undefined,
  metLock: ReadonlySet<string>,
  s: Locked,
  result: ApplyGeneratedResult,
): Promise<void> {
  const tables = await generatedTables(sql);
  if (tables.length === 0 || !base) return;
  const claimed = new Set<string>();
  // Set once a tenant was left at a lock: which tables it claims is not known then.
  let unseen = false;
  const fail = (name: string, e: unknown): void => {
    if (isConnectionError(e)) throw e;
    result.failed.push({ name, error: codeOf(e) });
    s.log(`migrate: generated ${name} failed: ${explain(e)}`);
  };
  for (const tenantId of await parityTenants(platform, s, databaseIds, tenantIds)) {
    if (s.signal?.aborted) return;
    const hadLock = metLock.has(tenantId);
    const visit = hadLock ? { ...s, retries: 0 } : s;
    /** Handles an error of this tenant; answers whether it was a lock, so the rest of it waits. */
    const stopped = (name: string, e: unknown): boolean => {
      const lock = isLockTimeout(e);
      if (lock) unseen = true;
      if (lock && hadLock) {
        s.log(`migrate: generated parity of ${tenantId} waits for the next run: it met a lock`);
      } else fail(name, e);
      return lock;
    };
    let types: string[] = [];
    try {
      types = await inTenant(sql, tenantId, visit, async (tx) => {
        const rows = await tx.unsafe(
          `select type_id::text as type_id from tenant.record_type_placements
            where table_name is not null order by type_id`,
        );
        return rows.map((r) => String(r.type_id));
      });
    } catch (e) {
      stopped(`g_parity_${tenantId}`, e);
    }
    for (const typeId of types) {
      if (s.signal?.aborted) return;
      try {
        const name = await parityOne(sql, visit, tenantId, typeId, base, claimed);
        if (name) {
          s.log(`migrate: generated applied ${name}`);
          result.applied.push(name);
        }
      } catch (e) {
        if (stopped(`${nameOf(tenantId, typeId)}_parity`, e)) break;
      }
    }
  }
  // The tables of a tenant that was not visited whole are unknown here: none is called unclaimed.
  if (tenantIds || unseen) return;
  for (const table of tables) {
    if (!claimed.has(table)) {
      s.log(`migrate: generated parity ${table}: no placement of this database claims it; skipped`);
    }
  }
}

/** The vacuum of the generated tables of the tenants parity visits (vacuum.ts). */
async function vacuumDatabase(
  sql: postgres.Sql,
  platform: postgres.Sql,
  databaseIds: string[],
  tenantIds: string[] | undefined,
  s: Locked,
  result: ApplyGeneratedResult,
): Promise<void> {
  if (s.signal?.aborted || (await generatedTables(sql)).length === 0) return;
  await vacuumTables({
    tenants: await parityTenants(platform, s, databaseIds, tenantIds),
    inTenant: (tenantId, fn) => inTenant(sql, tenantId, s, (tx) => fn(runnerOf(tx))),
    alone: async (text, limitMs) => {
      await sql.unsafe(`set statement_timeout = ${Math.trunc(limitMs)}`).simple();
      try {
        await runAlone(sql, s, text);
      } finally {
        await sql.unsafe('reset statement_timeout').simple();
      }
    },
    time: s.vacuumTime,
    isHeldUp: isLockTimeout,
    fail: (name, e) => {
      if (isConnectionError(e)) throw e;
      result.failed.push({ name, error: 'vacuum_failed' });
      s.log(
        `migrate: generated ${name} failed: vacuum_failed (${String((e as { code?: unknown })?.code)})`,
      );
    },
    stopped: () => s.signal?.aborted === true,
    log: s.log,
  });
}

/** One tenant database of the phase and of `pnpm db:typemoves status`. */
export interface GeneratedDatabase {
  /** Its database ids: one, or those of the environment that name one URL. */
  ids: string[];
  /** The migrator's URL, a secret; null with a `problem`. */
  url: string | null;
  /** Whether only the registry knows it. */
  registry: boolean;
  problem?: TargetProblem;
}

/**
 * The databases whose generated tables the phase makes: `ownerTargets(env)`, each URL of the
 * environment once. A database of the registry is never put together with another one, whatever its
 * URL says: its own id is compared before anything is made there.
 */
export async function generatedDatabases(env: Env): Promise<GeneratedDatabase[]> {
  const { tenantUrls } = loadDbEnv('migrator', env);
  const out: GeneratedDatabase[] = [];
  for (const { id, url, problem } of await ownerTargets(env)) {
    const registry = !Object.hasOwn(tenantUrls, id);
    const same = registry ? undefined : out.find((d) => !d.registry && d.url === url);
    if (same) same.ids.push(id);
    else out.push({ ids: [id], url, registry, ...(problem ? { problem } : {}) });
  }
  return out;
}

/**
 * What the run did not reach in database `id`: an item per pending row of it, or one with the id
 * when no row names it (its generated tables were not compared with the records table). The
 * platform rows stay as they are, so the next run tries again.
 */
function notReached(
  id: string,
  rows: PendingRow[],
  why: string,
  s: Settings,
  result: ApplyGeneratedResult,
): void {
  const error = 'database_not_reached';
  const names = rows.length > 0 ? rows.map((r) => `${r.tenantId}/${r.typeId}`) : [id];
  for (const name of names) {
    result.failed.push({ name, error });
    s.log(`migrate: generated ${name} failed: ${error}: database ${id}: ${why}`);
  }
}

async function applyDatabase(
  { ids, url, registry }: { ids: string[]; url: string; registry: boolean },
  rows: PendingRow[],
  platform: postgres.Sql,
  tenantIds: string[] | undefined,
  s: Settings,
  result: ApplyGeneratedResult,
): Promise<void> {
  const id = ids[0] ?? '';
  let sql: postgres.Sql;
  try {
    sql = connect(url);
  } catch (e) {
    if (!registry) throw e;
    notReached(id, rows, 'its migrator URL is not a direct database URL', s, result);
    return;
  }
  let held = false;
  try {
    await withTryLock(sql, `erp:migrate:${s.schema}`, async (lockHolder) => {
      held = true;
      const placements = await tableExistsIn(sql, 'tenant', 'record_type_placements');
      if (registry) {
        if (!placements) {
          // Not migrated that far, or not the tenants' database: with a move of one of them, made
          // or pending, something was missed; without any, no generated table can stand there.
          const missed =
            rows.length > 0 || (await parityTenants(platform, s, ids, tenantIds)).length > 0;
          if (missed) notReached(id, rows, 'it has no placements table', s, result);
          return;
        }
        // Another database than the tenant's holds no placement of it, which would end the request.
        const own = (await readDatabaseIdentity(sql, { schema: s.schema })).databaseId;
        if (own !== id) {
          const holds = own === null ? 'no id of its own' : 'the id of another database';
          notReached(id, rows, `the database its URL reaches holds ${holds}`, s, result);
          return;
        }
      }
      await ensureMetaTables(sql, s.schema);
      if (!placements) {
        const database = databaseName(url);
        s.log(`migrate: generated: ${database} has no placements table; ${rows.length} skipped`);
        return;
      }
      const maxTables = rows.length > 0 ? await maxTablesOf(platform, s) : 0;
      const locked: Locked = { ...s, lockHolder, maxTables, builds: { gaveUp: false } };
      const base = await readBaseColumns(sql);
      const metLock = new Set<string>();
      for (const row of rows) {
        if (s.signal?.aborted) {
          s.log('migrate: generated: stopped');
          return;
        }
        if (metLock.has(row.tenantId)) {
          s.log(
            `migrate: generated ${row.tenantId}/${row.typeId} left for the next run: ` +
              'an item of its tenant met a lock',
          );
          continue;
        }
        if (await applyOne(sql, platform, row, base, locked, result)) metLock.add(row.tenantId);
      }
      if (s.signal?.aborted) return;
      await parityDatabase(sql, platform, ids, base, tenantIds, metLock, locked, result);
      await vacuumDatabase(sql, platform, ids, tenantIds, locked, result);
    });
  } catch (e) {
    if (!registry) throw e;
    // Never what the driver said: it can name the host of the sealed URL.
    if (!held) {
      // Nothing was begun there, so the other databases go on (docs/contracts/tenancy.md 8.4 ends the
      // phase for a connection that is lost with its lock).
      notReached(id, rows, `it could not be opened as the migrator${codeSuffix(e)}`, s, result);
      return;
    }
    throw new DatabasesError(`the generated migrations stopped at database ${id}${codeSuffix(e)}`);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

async function tableExistsIn(
  q: postgres.Sql | Tx,
  schema: string,
  table: string,
): Promise<boolean> {
  const [row] = await q.unsafe(
    `select exists (select from pg_class c join pg_namespace n on n.oid = c.relnamespace
                     where n.nspname = $1 and c.relname = $2) as found`,
    [schema, table],
  );
  return row?.found === true;
}

/**
 * The phase: every platform row with `ddl_pending` (of `tenantIds` when given), grouped by the
 * tenant database its tenant lives in (`database_id` over `generatedDatabases`), applied per
 * database under the runner's advisory lock. An item that fails, also because its database is not
 * reached (`notReached`; for one of the registry also a refused connection), is in `failed` and tried
 * again at the next run; an error not tied to one tenant (a connection lost with its lock, one that a
 * database of the environment refuses, a platform table that stays locked) is thrown.
 */
export async function applyGeneratedMigrations(
  options: ApplyGeneratedOptions = {},
): Promise<ApplyGeneratedResult> {
  const env = registryEnv(options.target, options.env);
  const { platformUrl, tenantUrls } = loadDbEnv('migrator', env);
  for (const url of [platformUrl, ...Object.values(tenantUrls)]) assertDirectUrl(url);
  const s: Settings = {
    schema: options.schema ?? 'meta',
    lockTimeoutMs: options.lockTimeoutMs ?? 5000,
    retries: options.retries ?? 5,
    retryPauseMs: options.retryPauseMs ?? 500,
    log: options.log ?? ((line) => console.log(line)),
    signal: options.signal,
    vacuumTime: { leftMs: options.vacuumLimitMs ?? VACUUM_LIMIT_MS },
  };
  const tenantIds = options.tenantIds;
  if (tenantIds?.some((id) => !UUID.test(id))) {
    throw new GeneratedApplyError('tenant_id_invalid', 'a tenant id is not a lower-case uuid');
  }
  const result: ApplyGeneratedResult = { applied: [], failed: [] };
  const platform = connect(platformUrl);
  try {
    const read = (text: string, params: postgres.ParameterOrJSON<never>[]) =>
      retrying(s, 'platform read', () => onPlatform(platform, s, (tx) => tx.unsafe(text, params)));
    const moves = await onPlatform(platform, s, (tx) =>
      tableExistsIn(tx, 'platform', 'record_type_moves'),
    );
    if (!moves) {
      s.log('migrate: generated: no platform.record_type_moves; nothing to do');
      return result;
    }
    const rows = await read(
      `select m.tenant_id::text as tenant_id, m.type_id::text as type_id, t.database_id,
              m.updated_at::text as updated_at
         from platform.record_type_moves m
         join platform.tenants t on t.id = m.tenant_id
        where m.ddl_pending
          and ($1::text[] is null or m.tenant_id::text = any ($1::text[]))
        order by t.database_id, m.tenant_id, m.type_id`,
      [tenantIds ?? null],
    );
    // With `tenantIds`, only the databases their tenants live in count.
    let homes: Set<string> | undefined;
    if (tenantIds) {
      const found = await read(
        `select distinct database_id from platform.tenants where id::text = any ($1::text[])`,
        [tenantIds],
      );
      homes = new Set(found.map((r) => String(r.database_id)));
    }
    const databases = (await generatedDatabases(env)).map((d) => ({
      ...d,
      rows: [] as PendingRow[],
    }));
    const byId = new Map(databases.flatMap((d) => d.ids.map((id) => [id, d] as const)));
    for (const r of rows) {
      const row: PendingRow = {
        tenantId: String(r.tenant_id),
        typeId: String(r.type_id),
        databaseId: String(r.database_id),
        updatedAt: String(r.updated_at),
      };
      const database = byId.get(row.databaseId);
      if (database) database.rows.push(row);
      else notReached(row.databaseId, [row], 'it is no database of this run', s, result);
    }
    const counted = databases.filter((d) => !homes || d.ids.some((id) => homes.has(id)));
    // Said before any database is opened: a lost connection ends the run without its result.
    for (const { ids, problem, rows: list } of counted) {
      if (problem) notReached(ids[0] ?? '', list, TARGET_PROBLEMS[problem], s, result);
    }
    // Every database is visited for parity (2.5), also one without a pending row.
    for (const { ids, url, registry, rows: list } of counted) {
      if (s.signal?.aborted) break;
      if (url === null) continue;
      await applyDatabase({ ids, url, registry }, list, platform, tenantIds, s, result);
    }
  } finally {
    await platform.end({ timeout: 5 });
  }
  s.log(`migrate: generated ok, ${result.applied.length} applied, ${result.failed.length} failed`);
  return result;
}
