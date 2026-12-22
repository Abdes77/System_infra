// The generated-migrations phase of `pnpm db:migrate` (design docs/design/part-33.md 2.2, 2.6, 4.1,
// 5.1; Q33.7, Q33.8): it turns the pending plans of the tenants' type moves into tables, columns
// and indexes, as the migrator, and records each in the ledger `meta.generated_migrations`.
//
// Connections and roles: one migrator connection to the platform database (reads the pending
// rows, writes them back, never inside a transaction that stays open), and one migrator connection
// per tenant database, which holds the runner's advisory lock (`erp:migrate:<schema>`) for the
// whole database, so the phase never runs beside a file migration or another phase. Per tenant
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
// Then, in every tenant database the run visits (all of them, or those of `tenantIds`), under the
// same lock: system-column parity (2.5, last paragraph, TS10AS12). Each generated table of a
// tenant with a move gets, by a `parity` migration, every column the json records table has and
// it lacks; the tenant and type come from its placement read under `app.tenant_id`.
import { createHash } from 'node:crypto';
import type postgres from 'postgres';
import { commandEnv, type Env, loadDbEnv } from '../env.ts';
import {
  assertDirectUrl,
  connect,
  databaseName,
  ensureMetaTables,
  isTransient,
  quoteIdent,
  withAdvisoryLock,
} from '../migrate.ts';
import {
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
} from './render.ts';

export interface ApplyGeneratedOptions {
  /** Variables to read the migrator's URLs from; default: the process environment, else `dev`. */
  env?: Env;
  /** A local target (`dev`, `test`, `moved`, ...) instead of `env`. */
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
}

export interface ApplyGeneratedResult {
  /** The names of the ledger rows written by this run (`g_<table>_<kind>_<n>`). */
  applied: string[];
  /** The items that failed; each is tried again at the next run. */
  failed: { name: string; error: string }[];
}

/** An item that cannot be applied as it stands; `code` is written to the platform row. */
export class GeneratedApplyError extends Error {
  readonly code: string;
  readonly fieldId: string | undefined;
  constructor(code: string, message: string, fieldId?: string) {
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
}

interface PendingRow {
  tenantId: string;
  typeId: string;
  databaseId: string;
}

interface Placement {
  tenant_id: string;
  type_id: string;
  state: string;
  table_name: string | null;
  plan: unknown;
  last_error: unknown;
}

interface ColumnRow {
  field_id: string;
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

/** An error a later attempt in this run can get past, on the same (locked) connection. */
export function isRetryable(error: unknown): boolean {
  return isTransient(error) && !isConnectionError(error);
}

function codeOf(error: unknown): string {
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

/**
 * One transaction on the tenant database with `app.tenant_id` set to `tenantId` (local to it)
 * before `fn` reads anything; `fn` gets the tenant the transaction holds.
 */
async function inTenant<T>(
  sql: postgres.Sql,
  tenantId: string,
  s: Settings,
  fn: (tx: Tx, tenant: string) => Promise<T>,
): Promise<T> {
  return (await sql.begin(async (tx) => {
    await tx.unsafe(`set local lock_timeout = ${Math.trunc(s.lockTimeoutMs)}`).simple();
    const [row] = await tx.unsafe("select set_config('app.tenant_id', $1, true) as tenant", [
      tenantId,
    ]);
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

// ---------------------------------------------------------------------------------------------
// "Matches": what the rendered SQL makes, as the catalog shows it

const CREATE_INDEX =
  /^create index (?:concurrently if not exists )?"([a-z0-9_]+)" on "tenant"\."(rt_m_[0-9a-f]{40})" \((.+)\) where "deleted_at" is null$/;
const INDEX_COLUMN = /^"([a-z0-9_]+)"(?: collate "(C|und-x-icu)")?$/;

/** The `pg_get_indexdef` text of a rendered `create index` statement; null for another statement. */
export function expectedIndexDef(statement: string): { name: string; def: string } | null {
  const m = CREATE_INDEX.exec(statement.trim());
  if (!m) return null;
  const [, name, table, list] = m as unknown as [string, string, string, string];
  const columns = list.split(', ').map((part) => {
    const c = INDEX_COLUMN.exec(part);
    if (!c) throw new GeneratedApplyError('table_mismatch', 'an index column outside the pattern');
    return c[2] ? `${c[1]} COLLATE "${c[2]}"` : String(c[1]);
  });
  return {
    name,
    def: `CREATE INDEX ${name} ON tenant.${table} USING btree (${columns.join(', ')}) WHERE (deleted_at IS NULL)`,
  };
}

const TYPE_SPELLING: Readonly<Record<string, string>> = { timestamptz: 'timestamp with time zone' };
const COLUMN_LINE = /^"([a-z0-9_]+)" ([a-z ]+?)( not null)?(?: default (.+))?$/;

/** The columns, indexes and comment a rendered `create` makes, in the catalog's spelling. */
function expectedOfCreate(m: RenderedMigration): {
  columns: BaseColumn[];
  indexes: { name: string; def: string }[];
  comment: string;
} {
  const statements = m.sql.split(';\n').map((x) => x.trim());
  const create = statements[0] ?? '';
  const body = create.slice(create.indexOf('(\n') + 2, create.lastIndexOf('\n)'));
  const columns: BaseColumn[] = [];
  for (const line of body.split(',\n')) {
    const text = line.trim();
    if (text.startsWith('constraint ')) continue;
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
  return { columns, indexes: indexes.sort((a, b) => a.name.localeCompare(b.name)), comment };
}

/**
 * Why the existing table differs from what `m` (a rendered `create`) makes, or null when it
 * matches: the same columns (name, type, not null, default, in order), the same indexes (each
 * valid, same definition), the same comment (tenant, type and plan hash), owned by the migrator,
 * row security enabled and forced, with exactly the one policy `tenant_fn.protect` makes.
 */
async function tableDifference(tx: Tx, m: RenderedMigration): Promise<string | null> {
  const table = m.tableName;
  const want = expectedOfCreate(m);
  const have = await columnsOf(tx, table);
  if (JSON.stringify(have) !== JSON.stringify(want.columns)) return 'columns';
  const indexes = await tx.unsafe(
    `select c.relname::text as name, pg_get_indexdef(i.indexrelid) as def, i.indisvalid as valid
       from pg_index i
       join pg_class c on c.oid = i.indexrelid
       join pg_class t on t.oid = i.indrelid
       join pg_namespace n on n.oid = t.relnamespace
      where n.nspname = 'tenant' and t.relname = $1
      order by c.relname`,
    [table],
  );
  const haveIndexes = indexes.map((r) => ({ name: String(r.name), def: String(r.def) }));
  haveIndexes.sort((a, b) => a.name.localeCompare(b.name));
  if (indexes.some((r) => r.valid !== true)) return 'indexes';
  if (JSON.stringify(haveIndexes) !== JSON.stringify(want.indexes)) return 'indexes';
  const [rel] = await tx.unsafe(
    `select obj_description(c.oid, 'pg_class') as comment, c.relrowsecurity as rls,
            c.relforcerowsecurity as forced, pg_get_userbyid(c.relowner)::text as owner,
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
  if (rel?.comment !== want.comment) return 'comment';
  if (rel?.rls !== true || rel?.forced !== true) return 'row security';
  if (rel?.policies !== 1 || rel?.same_policy !== 1) return 'policy';
  if (rel?.owner !== 'erp_migrator') return 'owner';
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

const PLACEMENT = `select tenant_id::text as tenant_id, type_id::text as type_id, state, table_name,
         plan, last_error
    from tenant.record_type_placements where type_id = $1`;
const COLUMN_ROWS = `select field_id::text as field_id, state, index_state, index_attempts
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

/** Indexable kinds (2.5): a field index exists only for these. */
const INDEXED_KINDS = new Set(['text', 'numeric', 'money', 'date', 'timestamptz', 'uuid']);

type Step = { kind: 'skip'; why: string } | { kind: 'table' } | { kind: 'none' };

/** `create` (placement `planned`), in the transaction `tx`. */
async function applyCreate(
  tx: Tx,
  s: Settings,
  p: Placement,
  tenant: string,
  base: BaseColumn[] | null,
  out: string[],
  item: { name: string },
): Promise<void> {
  const { plan, table } = planOf(p, tenant);
  const n = await nextN(tx, s, table);
  item.name = `g_${table}_create_${n}`;
  if (!base) throw new GeneratedApplyError('records_table_missing', 'no json records table');
  const m = renderCreate({ tenantId: tenant, plan, base, n });
  if (m.tableName !== table) throw new GeneratedApplyError('table_mismatch', 'rendered table');
  if (await tableExists(tx, table)) {
    // Stop point (c): a table without its ledger row.
    const why = await tableDifference(tx, m);
    if (why !== null) {
      throw new GeneratedApplyError('table_mismatch', `the existing table differs (${why})`);
    }
    s.log(`migrate: generated ${m.name}: the table exists and matches; recorded without DDL`);
  } else {
    await tx.unsafe(m.sql).simple();
  }
  if (!(await recorded(tx, s, tenant, plan.typeId, m.sql))) {
    await record(tx, s, tenant, plan.typeId, m);
    out.push(m.name);
  }
  await tx.unsafe(
    `update tenant.record_type_placements
        set state = 'created', table_name = $2, table_created_at = now()
      where type_id = $1`,
    [plan.typeId, table],
  );
  const fields = plan.columns.map((c) => c.fieldId);
  const indexed = plan.columns
    .filter((c) => c.indexed && INDEXED_KINDS.has(c.kind))
    .map((c) => c.fieldId);
  await tx.unsafe(
    `update tenant.record_type_columns set state = 'live'
      where type_id = $1 and state = 'requested' and field_id::text = any ($2::text[])`,
    [plan.typeId, fields],
  );
  await tx.unsafe(
    `update tenant.record_type_columns set index_state = 'ready'
      where type_id = $1 and index_state <> 'ready' and field_id::text = any ($2::text[])`,
    [plan.typeId, indexed],
  );
}

/** `columns` (column rows `requested` on a table that exists), in the transaction `tx`. */
async function applyColumns(
  tx: Tx,
  s: Settings,
  p: Placement,
  tenant: string,
  requested: string[],
  out: string[],
  item: { name: string },
): Promise<void> {
  const { plan, table } = await existingTable(tx, p, tenant);
  const n = await nextN(tx, s, table);
  item.name = `g_${table}_columns_${n}`;
  const m = renderColumns({ tenantId: tenant, plan, fieldIds: requested, n });
  await tx.unsafe(m.sql).simple();
  await record(tx, s, tenant, plan.typeId, m);
  out.push(m.name);
  await tx.unsafe(
    `update tenant.record_type_columns set state = 'added'
      where type_id = $1 and state = 'requested' and field_id::text = any ($2::text[])`,
    [plan.typeId, requested],
  );
}

interface IndexWork {
  fieldId: string;
  variants: RenderedMigration[];
}

/** The `index` items of a placement: its column rows whose index is requested and column exists. */
async function indexWork(sql: postgres.Sql, s: Settings, row: PendingRow): Promise<IndexWork[]> {
  return inTenant(sql, row.tenantId, s, async (tx, tenant) => {
    const [found] = await tx.unsafe(PLACEMENT, [row.typeId]);
    const p = found as unknown as Placement | undefined;
    if (!p || p.table_name === null || p.state === 'planned') return [];
    const { plan } = await existingTable(tx, p, tenant);
    const columns = (await tx.unsafe(COLUMN_ROWS, [row.typeId])) as unknown as ColumnRow[];
    const work: IndexWork[] = [];
    for (const c of columns) {
      if (c.index_state !== 'requested' || c.state === 'requested') continue;
      const planned = plan.columns.find((x) => x.fieldId === c.field_id);
      const variants: RenderedMigration[] = [];
      try {
        variants.push(renderIndex({ tenantId: tenant, plan, fieldId: c.field_id, n: 1 }));
        if (planned?.kind === 'text' && planned.text) {
          variants.push(
            renderIndex({ tenantId: tenant, plan, fieldId: c.field_id, n: 1, variant: 'sort' }),
          );
        }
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

/** Runs one statement outside a transaction with a lock timeout (as a no-transaction file). */
export async function runAlone(sql: postgres.Sql, lockTimeoutMs: number, text: string) {
  await sql.unsafe(`set lock_timeout = ${Math.trunc(lockTimeoutMs)}`).simple();
  try {
    await sql.unsafe(text).simple();
  } finally {
    await sql.unsafe('reset lock_timeout').simple();
  }
}

const alone = (sql: postgres.Sql, s: Settings, text: string): Promise<void> =>
  runAlone(sql, s.lockTimeoutMs, text);

/**
 * Builds one index variant unless it is in the catalog, valid, already (stop point (b)). Answers
 * true when the index is valid and as rendered; false when the build ended invalid (the index is
 * dropped again). A valid index of that name with another definition fails the item.
 */
async function buildIndex(sql: postgres.Sql, s: Settings, m: RenderedMigration): Promise<boolean> {
  const name = indexNameOf(m);
  const want = expectedIndexDef(m.sql.split('\n').slice(1).join('\n').replace(/;\s*$/, ''));
  if (!want || want.name !== name) {
    throw new GeneratedApplyError('index_mismatch', 'rendered index outside the pattern');
  }
  let have = await indexOf(sql, name);
  if (!have?.valid) {
    await retrying(s, m.name, async () => {
      try {
        await alone(sql, s, m.sql);
      } catch (e) {
        // A build stopped part way leaves an invalid index; a retry starts from none.
        if (isRetryable(e)) await dropIndex(sql, s, name);
        throw e;
      }
    }).catch(async (e) => {
      // A lost connection fails the run (the lock went with it); nothing more runs here.
      if (isConnectionError(e)) throw e;
      // A failure that leaves an invalid index counts as a failed build below; any other fails.
      if ((await indexOf(sql, name))?.valid === false) return;
      throw e;
    });
    have = await indexOf(sql, name);
  }
  if (!have) throw new GeneratedApplyError('index_mismatch', 'the index was not built');
  if (!have.valid) {
    await dropIndex(sql, s, name);
    return false;
  }
  if (have.def !== want.def) {
    throw new GeneratedApplyError('index_mismatch', 'an index of that name differs');
  }
  return true;
}

/** Drops a field index of a generated table (one whose build ended invalid), outside a transaction. */
export async function dropGeneratedIndex(sql: postgres.Sql, lockTimeoutMs: number, name: string) {
  if (!INDEX_NAME.test(name)) throw new GeneratedApplyError('index_mismatch', 'index name');
  await runAlone(
    sql,
    lockTimeoutMs,
    `drop index concurrently if exists "tenant".${quoteIdent(name)}`,
  );
}

const dropIndex = (sql: postgres.Sql, s: Settings, name: string): Promise<void> =>
  dropGeneratedIndex(sql, s.lockTimeoutMs, name);

/** Records a failed build: one more attempt, `failed` with the error after the third. */
async function indexFailed(
  sql: postgres.Sql,
  s: Settings,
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
        // An object: the driver serialises a jsonb parameter itself.
        [row.typeId, { code: 'index_failed', fieldId }],
      );
    }
    return { attempts: Number(r?.index_attempts ?? 0), failed };
  });
}

/** Every `index` item of one placement, each built alone, then recorded with its state. */
async function applyIndexes(
  sql: postgres.Sql,
  s: Settings,
  row: PendingRow,
  out: string[],
  fail: (name: string, error: unknown) => void,
): Promise<void> {
  const work = await indexWork(sql, s, row);
  for (const item of work) {
    for (const [k, variant] of item.variants.entries()) {
      if (s.signal?.aborted) return;
      const last = k === item.variants.length - 1;
      let name = variant.name;
      try {
        name = `g_${variant.tableName}_index_${await nextN(sql, s, variant.tableName)}`;
        const done = await recorded(sql, s, row.tenantId, row.typeId, variant.sql);
        if (!done && !(await buildIndex(sql, s, variant))) {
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
        await retrying(s, name, () =>
          inTenant(sql, row.tenantId, s, async (tx, tenant) => {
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
                ...(k === 1 ? { variant: 'sort' as const } : {}),
              });
              if (m.sql !== variant.sql) {
                throw new GeneratedApplyError('index_mismatch', 'the plan changed meanwhile');
              }
              await record(tx, s, tenant, row.typeId, m);
              out.push(m.name);
            }
            if (last) {
              await tx.unsafe(
                `update tenant.record_type_columns set index_state = 'ready'
                  where type_id = $1 and field_id = $2::uuid and index_state = 'requested'`,
                [row.typeId, item.fieldId],
              );
            }
          }),
        );
      } catch (e) {
        if (isConnectionError(e)) throw e;
        fail(name, e);
        break;
      }
    }
  }
}

const ERROR_CODE = /^[a-z][a-z_]{0,39}$/;

/**
 * A placement's `last_error` as the platform row may hold it: `{ code, recordId?, fieldId? }`, the
 * shape `platform_api.record_type_move_report` takes; null for anything else. The app roles write
 * that column with any json: a value the platform table refuses would stop the phase for every
 * tenant after this one, and free text would reach the staff page.
 */
function mirroredError(value: unknown): Record<string, string> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const out: Record<string, string> = {};
  for (const [key, v] of Object.entries(value)) {
    const pattern = key === 'code' ? ERROR_CODE : UUID;
    if (!['code', 'recordId', 'fieldId'].includes(key)) return null;
    if (typeof v !== 'string' || !pattern.test(v)) return null;
    out[key] = v;
  }
  return out.code === undefined ? null : out;
}

/** What is still to do for a placement: a `create`, a `columns` or an `index`. */
async function stillPending(sql: postgres.Sql, s: Settings, row: PendingRow) {
  return inTenant(sql, row.tenantId, s, async (tx) => {
    const [found] = await tx.unsafe(PLACEMENT, [row.typeId]);
    const p = found as unknown as Placement | undefined;
    if (!p) return null;
    let pending = p.state === 'planned';
    if (!pending && p.table_name !== null) {
      const columns = (await tx.unsafe(COLUMN_ROWS, [row.typeId])) as unknown as ColumnRow[];
      pending = columns.some(
        (c) =>
          c.state === 'requested' || (c.index_state === 'requested' && c.state !== 'requested'),
      );
    }
    return { pending, state: p.state, lastError: mirroredError(p.last_error) };
  });
}

async function applyOne(
  sql: postgres.Sql,
  platform: postgres.Sql,
  row: PendingRow,
  base: BaseColumn[] | null,
  s: Settings,
  result: ApplyGeneratedResult,
): Promise<void> {
  const label = `${row.tenantId}/${row.typeId}`;
  let error: { code: string; fieldId?: string } | null = null;
  const fail = (name: string, e: unknown): void => {
    const code = codeOf(e);
    result.failed.push({ name, error: code });
    error ??= {
      code,
      ...(e instanceof GeneratedApplyError && e.fieldId ? { fieldId: e.fieldId } : {}),
    };
    s.log(`migrate: generated ${name} failed: ${explain(e)}`);
  };
  const applied: string[] = [];
  const item = { name: nameOf(row) };
  // `create` or `columns`: DDL, ledger row and states in one transaction of the tenant.
  let step: Step = { kind: 'none' };
  try {
    step = await retrying(s, label, () => {
      applied.length = 0;
      return inTenant(sql, row.tenantId, s, async (tx, tenant): Promise<Step> => {
        const p = await readPlacement(tx, row.typeId, tenant);
        if (!p) return { kind: 'skip', why: 'no placement' };
        if (p.state === 'planned') {
          await applyCreate(tx, s, p, tenant, base, applied, item);
          return { kind: 'table' };
        }
        if (p.table_name === null) return { kind: 'skip', why: `placement ${p.state}` };
        const columns = (await tx.unsafe(COLUMN_ROWS, [row.typeId])) as unknown as ColumnRow[];
        const requested = columns.filter((c) => c.state === 'requested').map((c) => c.field_id);
        if (requested.length > 0) {
          await applyColumns(tx, s, p, tenant, requested, applied, item);
        }
        return { kind: 'table' };
      });
    });
  } catch (e) {
    if (isConnectionError(e)) throw e;
    fail(item.name, e);
  }
  for (const name of applied) s.log(`migrate: generated applied ${name}`);
  result.applied.push(...applied);
  if (step.kind === 'skip') {
    // Nothing of this tenant needs DDL: the row is left as it is (the phase runs on `test` too).
    s.log(`migrate: generated ${label} skipped: ${step.why}`);
    return;
  }
  if (step.kind === 'table') {
    const indexed: string[] = [];
    try {
      await applyIndexes(sql, s, row, indexed, fail);
    } catch (e) {
      if (isConnectionError(e)) throw e;
      fail(nameOf(row), e);
    }
    for (const name of indexed) s.log(`migrate: generated applied ${name}`);
    result.applied.push(...indexed);
  }
  // The platform row, as the migrator, after the tenant's work committed (stop point (a)).
  const now = await stillPending(sql, s, row);
  if (!now) return;
  await platform.unsafe(
    `update platform.record_type_moves
        set ddl_pending = $3, state = $4, last_error = $5::jsonb, updated_at = now()
      where tenant_id = $1 and type_id = $2`,
    [
      row.tenantId,
      row.typeId,
      now.pending,
      now.state,
      // An object or null: the driver serialises a jsonb parameter itself.
      (error ?? now.lastError) as postgres.JSONValue,
    ],
  );
}

/** The name an item that failed before rendering is known by. */
function nameOf(row: PendingRow): string {
  try {
    return `g_${generatedTableName(row.tenantId, row.typeId)}`;
  } catch {
    return `g_${row.tenantId}_${row.typeId}`;
  }
}

// ---------------------------------------------------------------------------------------------
// System-column parity (2.5, last paragraph; 2.6 kind `parity`)

/** The generated tables of this database, by the catalog (schema `tenant`, `rt_m_<40 hex>`). */
async function generatedTables(sql: postgres.Sql): Promise<string[]> {
  const rows = await sql.unsafe(
    `select c.relname::text as name
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'tenant' and c.relkind in ('r', 'p')
        and c.relname ~ '^rt_m_[0-9a-f]{40}$'
      order by 1`,
  );
  return rows.map((r) => String(r.name));
}

/**
 * The tenants of this database whose tables parity looks at: those with a row in
 * `platform.record_type_moves` (only a move makes a generated table) whose `database_id` is one of
 * `databaseIds` (the ids naming this database), and of `tenantIds` when given.
 */
async function parityTenants(
  platform: postgres.Sql,
  databaseIds: string[],
  tenantIds: string[] | undefined,
): Promise<string[]> {
  const rows = await platform.unsafe(
    `select distinct m.tenant_id::text as tenant_id
       from platform.record_type_moves m
       join platform.tenants t on t.id = m.tenant_id
      where t.database_id = any ($1::text[])
        and ($2::text[] is null or m.tenant_id::text = any ($2::text[]))
      order by 1`,
    [databaseIds, tenantIds ?? null],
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
  s: Settings,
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
 * database claims is logged (nothing to derive its tenant from); a failed item is in `failed`.
 */
async function parityDatabase(
  sql: postgres.Sql,
  platform: postgres.Sql,
  databaseIds: string[],
  base: BaseColumn[] | null,
  tenantIds: string[] | undefined,
  s: Settings,
  result: ApplyGeneratedResult,
): Promise<void> {
  const tables = await generatedTables(sql);
  if (tables.length === 0 || !base) return;
  const claimed = new Set<string>();
  for (const tenantId of await parityTenants(platform, databaseIds, tenantIds)) {
    if (s.signal?.aborted) return;
    const types = await inTenant(sql, tenantId, s, async (tx) => {
      const rows = await tx.unsafe(
        `select type_id::text as type_id from tenant.record_type_placements
          where table_name is not null order by type_id`,
      );
      return rows.map((r) => String(r.type_id));
    });
    for (const typeId of types) {
      if (s.signal?.aborted) return;
      try {
        const name = await parityOne(sql, s, tenantId, typeId, base, claimed);
        if (name) {
          s.log(`migrate: generated applied ${name}`);
          result.applied.push(name);
        }
      } catch (e) {
        if (isConnectionError(e)) throw e;
        const name = `${nameOf({ tenantId, typeId, databaseId: '' })}_parity`;
        result.failed.push({ name, error: codeOf(e) });
        s.log(`migrate: generated ${name} failed: ${explain(e)}`);
      }
    }
  }
  if (tenantIds) return;
  for (const table of tables) {
    if (!claimed.has(table)) {
      s.log(`migrate: generated parity ${table}: no placement of this database claims it; skipped`);
    }
  }
}

async function applyDatabase(
  url: string,
  databaseIds: string[],
  rows: PendingRow[],
  platform: postgres.Sql,
  tenantIds: string[] | undefined,
  s: Settings,
  result: ApplyGeneratedResult,
): Promise<void> {
  const database = databaseName(url);
  const sql = connect(url);
  try {
    await withAdvisoryLock(sql, `erp:migrate:${s.schema}`, async () => {
      await ensureMetaTables(sql, s.schema);
      if (!(await tableExistsIn(sql, 'tenant', 'record_type_placements'))) {
        s.log(`migrate: generated: ${database} has no placements table; ${rows.length} skipped`);
        return;
      }
      const base = await readBaseColumns(sql);
      for (const row of rows) {
        if (s.signal?.aborted) {
          s.log('migrate: generated: stopped');
          return;
        }
        await applyOne(sql, platform, row, base, s, result);
      }
      if (s.signal?.aborted) return;
      await parityDatabase(sql, platform, databaseIds, base, tenantIds, s, result);
    });
  } finally {
    await sql.end({ timeout: 5 });
  }
}

async function tableExistsIn(sql: postgres.Sql, schema: string, table: string): Promise<boolean> {
  const [row] = await sql.unsafe(
    `select exists (select from pg_class c join pg_namespace n on n.oid = c.relnamespace
                     where n.nspname = $1 and c.relname = $2) as found`,
    [schema, table],
  );
  return row?.found === true;
}

/**
 * The phase: every platform row with `ddl_pending` (of `tenantIds` when given), grouped by the
 * tenant database its tenant lives in (`database_id` over the migrator's tenant URLs), applied
 * per database under the runner's advisory lock. An item that fails is in `failed` and tried again
 * at the next run; an error not tied to one item (a connection, the lock) is thrown.
 */
export async function applyGeneratedMigrations(
  options: ApplyGeneratedOptions = {},
): Promise<ApplyGeneratedResult> {
  const env = commandEnv(options.target, options.env);
  const { platformUrl, tenantUrls } = loadDbEnv('migrator', env);
  for (const url of [platformUrl, ...Object.values(tenantUrls)]) assertDirectUrl(url);
  const s: Settings = {
    schema: options.schema ?? 'meta',
    lockTimeoutMs: options.lockTimeoutMs ?? 5000,
    retries: options.retries ?? 5,
    retryPauseMs: options.retryPauseMs ?? 500,
    log: options.log ?? ((line) => console.log(line)),
    signal: options.signal,
  };
  const tenantIds = options.tenantIds;
  if (tenantIds?.some((id) => !UUID.test(id))) {
    throw new GeneratedApplyError('tenant_id_invalid', 'a tenant id is not a lower-case uuid');
  }
  const result: ApplyGeneratedResult = { applied: [], failed: [] };
  const platform = connect(platformUrl);
  try {
    if (!(await tableExistsIn(platform, 'platform', 'record_type_moves'))) {
      s.log('migrate: generated: no platform.record_type_moves; nothing to do');
      return result;
    }
    const rows = await platform.unsafe(
      `select m.tenant_id::text as tenant_id, m.type_id::text as type_id, t.database_id
         from platform.record_type_moves m
         join platform.tenants t on t.id = m.tenant_id
        where m.ddl_pending
          and ($1::text[] is null or m.tenant_id::text = any ($1::text[]))
        order by t.database_id, m.tenant_id, m.type_id`,
      [tenantIds ?? null],
    );
    const groups = new Map<string, PendingRow[]>();
    for (const r of rows) {
      const row: PendingRow = {
        tenantId: String(r.tenant_id),
        typeId: String(r.type_id),
        databaseId: String(r.database_id),
      };
      const url = tenantUrls[row.databaseId];
      if (!url) {
        s.log(
          `migrate: generated ${row.tenantId}/${row.typeId} skipped: database ` +
            `${row.databaseId} is not among the tenant URLs`,
        );
        continue;
      }
      // Several ids may name one database: it is locked and visited once.
      const list = groups.get(url) ?? [];
      list.push(row);
      groups.set(url, list);
    }
    // Every database is visited for parity (2.5): with `tenantIds`, those their tenants live in.
    const idsOf = new Map<string, string[]>();
    for (const [id, url] of Object.entries(tenantUrls))
      idsOf.set(url, [...(idsOf.get(url) ?? []), id]);
    let visit = [...idsOf.keys()];
    if (tenantIds) {
      const homes = await platform.unsafe(
        `select distinct database_id from platform.tenants where id::text = any ($1::text[])`,
        [tenantIds],
      );
      const wanted = new Set(homes.map((r) => tenantUrls[String(r.database_id)]));
      visit = visit.filter((url) => wanted.has(url));
    }
    for (const url of groups.keys()) if (!visit.includes(url)) visit.push(url);
    for (const url of visit) {
      if (s.signal?.aborted) break;
      const ids = idsOf.get(url) ?? [];
      await applyDatabase(url, ids, groups.get(url) ?? [], platform, tenantIds, s, result);
    }
  } finally {
    await platform.end({ timeout: 5 });
  }
  s.log(`migrate: generated ok, ${result.applied.length} applied, ${result.failed.length} failed`);
  return result;
}
