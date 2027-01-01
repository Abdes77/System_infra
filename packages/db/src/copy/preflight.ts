// Why a pair of databases may not be used for the move of a tenant (docs/design/part-30.md 2.18,
// 2.19): what the two databases themselves can say (`databaseRefusals`), and with it what the
// platform database knows (`movePreflight`, for the runner of a move). Nothing here writes.
import type { MoveState, SqlRunner } from '../contract.ts';
import { quoteIdent } from '../migrate.ts';
import { openOperations } from '../move-schedule.ts';
import { loadSteps } from '../online.ts';
import { type HostingState, readHosting } from './hosting.ts';
import {
  type CatalogColumn,
  type CatalogTable,
  catalogTables,
  comparePolicies,
  isGenerated,
  policyOf,
  type TableName,
  tenantTables,
  WHOLE_MAX_ROWS,
} from './policies.ts';
import type { MoveRow } from './rows.ts';
import { type CopySide, readBoth, readTenant, writeTenant } from './session.ts';

export type RefusalCode =
  | 'replica_refused'
  | 'stats_refused'
  | 'version_differs'
  | 'migrations_differ'
  | 'policy_missing'
  | 'columns_differ'
  | 'whole_too_large'
  | 'storage_copying'
  | 'type_move_running'
  // Not found here: `replayGenerated` (generated.ts) refuses with it.
  | 'generated_failed'
  | 'storage_default_differs'
  | 'logs_flag_differs'
  | 'target_not_empty'
  // Found by `movePreflight` alone.
  | 'not_migrated'
  | 'database_state'
  | 'own_id_differs'
  | 'route_differs'
  | 'not_hosted'
  | 'target_not_served'
  | 'online_step_running'
  | 'operation_open'
  | 'archived_month'
  // Found by the runner (move.ts) at its start.
  | 'client_urls_missing';

/** Texts name tables, columns, files, settings and database ids, never a value of a row. */
export interface Refusal {
  code: RefusalCode;
  message: string;
  /** Every place the cause was found: a database id, a table, a migration, one per entry. */
  detail?: readonly string[];
}

// The line of docs/design/part-30.md section 8, "Replica mode for the migrator".
const REPLICA_REFUSED =
  'On each hosted database, as the owner role: `grant set on parameter session_replication_role ' +
  "to erp_migrator;` Check Neon's documentation that its owner role may grant it; if it may not, " +
  'ask Neon support, because moves need it.';

const sqlState = (error: unknown): unknown => (error as { code?: unknown } | null)?.code;
const PRIVILEGE = '42501';

const laneOf = (side: CopySide): SqlRunner => {
  const [lane] = side.lanes;
  if (!lane) throw new TypeError(`databaseRefusals: database "${side.databaseId}" has no lane`);
  return lane;
};

/** A table of the catalog as SQL. */
const tableSql = (name: TableName): string => name.split('.').map(quoteIdent).join('.');

const isCopied = ({ name }: CatalogTable): boolean => {
  const policy = policyOf(name);
  return policy !== undefined && policy.policy !== 'skip';
};

async function mayUseReplicaMode(lane: SqlRunner, tenantId: string): Promise<boolean> {
  try {
    await writeTenant(lane, tenantId, async () => {});
    return true;
  } catch (error) {
    if (sqlState(error) === PRIVILEGE) return false;
    throw error;
  }
}

/** What a database is, apart from the tenant. */
interface Facts {
  databaseId: string;
  replica: boolean;
  /** Also true where the engine does not need the right: only the source is throttled. */
  stats: boolean;
  major: number;
  /** Checksum by file name. */
  migrations: Map<string, string>;
  /** Without the generated tables of other tenants. */
  catalog: CatalogTable[];
  /** Those of them that hold a row of the tenant. */
  strays: TableName[];
  /** `storage.defaults`, value by key. */
  defaults: Map<string, string>;
  logs: string | undefined;
}

/** What tells whether the role of a side can read every table. */
type Rights = Pick<Facts, 'replica' | 'stats'>;

async function factsOf(
  side: CopySide,
  tenantId: string,
  { needsStats }: { needsStats: boolean },
): Promise<Facts> {
  const lane = laneOf(side);
  const replica = await mayUseReplicaMode(lane, tenantId);
  return readTenant(lane, tenantId, async (tx) => {
    // `usage`: the role has the rights of the group without `set role`, as pg_stat_activity asks.
    const [role] = await tx.query<{ stats: boolean }>(
      `select pg_has_role(current_user, 'pg_read_all_stats', 'usage') as stats`,
    );
    const [server] = await tx.query<{ major: number }>(
      `select current_setting('server_version_num')::int / 10000 as major`,
    );
    const migrations = await tx.query<{ name: string; checksum: string }>(
      `select name, checksum from meta.schema_migrations where kind = 'tenant' order by name`,
    );
    const stats = !needsStats || role?.stats === true;
    const { catalog, strays } = await tablesOf(tx, { replica, stats }, tenantId);
    const defaults = await tx.query<{ key: string; value: string }>(
      'select key, value from storage.defaults order by key',
    );
    const [logs] = await tx.query<{ value: string }>(
      `select value from lifecycle.settings where key = 'logs'`,
    );
    return {
      databaseId: side.databaseId,
      replica,
      stats,
      major: Number(server?.major),
      migrations: new Map(migrations.map((m) => [m.name, m.checksum])),
      catalog,
      strays,
      defaults: new Map(defaults.map((d) => [d.key, d.value])),
      logs: logs?.value,
    };
  });
}

const LEDGER: TableName = 'meta.generated_migrations';

/** The tables of a move of the tenant, and the generated tables of others with a row of it. */
async function tablesOf(
  tx: SqlRunner,
  rights: Rights,
  tenantId: string,
): Promise<Pick<Facts, 'catalog' | 'strays'>> {
  if ((await readable(tx, rights, [LEDGER])).length === 0) {
    // This role may not see whose a generated table is.
    const all = await catalogTables(tx);
    return { catalog: all.filter(({ name }) => !isGenerated(name)), strays: [] };
  }
  const { tables: catalog, others } = await tenantTables(tx, tenantId);
  return { catalog, strays: await tablesAbove(tx, rights, tenantId, others, 0) };
}

function migrationDifferences(source: Facts, target: Facts): string[] {
  const names = new Set([...source.migrations.keys(), ...target.migrations.keys()]);
  return [...names].sort().flatMap((name) => {
    const [a, b] = [source.migrations.get(name), target.migrations.get(name)];
    if (a === b) return [];
    if (a === undefined) return [`${name}: only in "${target.databaseId}"`];
    if (b === undefined) return [`${name}: only in "${source.databaseId}"`];
    return [`${name}: another checksum`];
  });
}

const typeOf = (column: CatalogColumn): string =>
  column.generated ? `${column.type} generated` : column.type;

/**
 * Tables on one side only are left to `policy_missing`: they lack an entry or an entry its table.
 * What only the source has of a generated table (columns, or all of it) the replay brings: a
 * difference only once it has run.
 */
function columnDifferences(source: Facts, target: Facts, replayed: boolean): string[] {
  const targets = new Map(target.catalog.map((t) => [t.name, t]));
  return source.catalog.filter(isCopied).flatMap((table) => {
    const other = targets.get(table.name);
    const generated = isGenerated(table.name);
    const onlySource = (at: string): string[] =>
      generated && !replayed ? [] : [`${at}: only in "${source.databaseId}"`];
    if (!other) return generated ? onlySource(table.name) : [];
    const a = new Map(table.columns.map((c) => [c.name, typeOf(c)]));
    const b = new Map(other.columns.map((c) => [c.name, typeOf(c)]));
    return [...new Set([...a.keys(), ...b.keys()])].sort().flatMap((column) => {
      const [inSource, inTarget] = [a.get(column), b.get(column)];
      if (inSource === inTarget) return [];
      const at = `${table.name}.${column}`;
      if (inSource === undefined) return [`${at}: only in "${target.databaseId}"`];
      if (inTarget === undefined) return onlySource(at);
      return [
        `${at}: ${inSource} in "${source.databaseId}", ${inTarget} in "${target.databaseId}"`,
      ];
    });
  });
}

/**
 * The tables the role of the engine can read. A role that `replica_refused` or `stats_refused`
 * names already may lack the right to a table too: the same fault, so that table is left out. For
 * any other role the read itself fails.
 */
async function readable(
  tx: SqlRunner,
  side: Rights,
  tables: readonly TableName[],
): Promise<readonly TableName[]> {
  if (side.replica && side.stats) return tables;
  const rows = await tx.query<{ name: TableName }>(
    `select t.name from json_array_elements_text($1::text::json) with ordinality as t(name, at)
      where has_table_privilege(current_user, t.name, 'select') order by t.at`,
    [JSON.stringify(tables)],
  );
  return rows.map((row) => row.name);
}

/** The names of the tables of one side that hold more than `more` rows of the tenant. */
async function tablesAbove(
  tx: SqlRunner,
  side: Rights,
  tenantId: string,
  tables: readonly TableName[],
  more: number,
): Promise<TableName[]> {
  const names = await readable(tx, side, tables);
  if (names.length === 0) return [];
  // By the primary key, as `tablesWithRows` (bulk.ts): the planner may prefer to read a whole table of the
  // neighbours to find that it has no row of the tenant. It holds until the end of the transaction, whose
  // other statements read the catalog and single rows.
  await tx.query(`select set_config('enable_seqscan', 'off', true)`);
  // One statement for all tables, which are many: a run asks this more than once.
  const looks = names.map(
    (name, at) =>
      `(select ${at} as at from ${tableSql(name)} where tenant_id = $1::uuid offset $2::bigint limit 1)`,
  );
  const rows = await tx.query<{ at: number }>(looks.join(' union all '), [tenantId, more]);
  const found = new Set(rows.map((row) => Number(row.at)));
  return names.filter((_, at) => found.has(at));
}

async function copyingPlaces(tx: SqlRunner, source: Facts, tenantId: string): Promise<string[]> {
  const places: string[] = [];
  const state = await tx.query(
    `select 1 from tenant.storage_state
      where tenant_id = $1::uuid and key = 'records' and value = 'copying'`,
    [tenantId],
  );
  if (state.length > 0) places.push('tenant.storage_state');
  const working: TableName[] = ['tenant.records_copy_dirty', 'tenant.restore_stage'];
  return [...places, ...(await tablesAbove(tx, source, tenantId, working, 0))];
}

// The states in which a job writes rows of a generated table that no row of the change log names,
// or the reads of the type change over; all others are copied as they are.
const TYPE_MOVES: Record<TableName, string> = {
  'tenant.record_type_placements': `state in ('copying', 'switching', 'reverting')`,
  'tenant.record_type_columns': `state = 'filling'`,
};

/** The tables that say a record type of the tenant is being copied, or a column of one filled. */
export async function runningTypeMoves(tx: SqlRunner, tenantId: string): Promise<string[]> {
  const places: string[] = [];
  for (const [name, running] of Object.entries(TYPE_MOVES) as [TableName, string][]) {
    const rows = await tx.query(
      `select 1 from ${tableSql(name)} where tenant_id = $1::uuid and ${running} limit 1`,
      [tenantId],
    );
    if (rows.length > 0) places.push(name);
  }
  return places;
}

/** The storage keys whose default differs and that the tenant follows, having no row of its own. */
async function changedDefaults(
  tx: SqlRunner,
  tenantId: string,
  source: Facts,
  target: Facts,
): Promise<string[]> {
  const keys = [...new Set([...source.defaults.keys(), ...target.defaults.keys()])]
    .filter((key) => source.defaults.get(key) !== target.defaults.get(key))
    .sort();
  if (keys.length === 0) return [];
  const own = await tx.query<{ key: string }>(
    'select key from tenant.storage_state where tenant_id = $1::uuid',
    [tenantId],
  );
  const set = new Set(own.map((row) => row.key));
  return keys.filter((key) => !set.has(key));
}

/** The first entries of a list for a message; the whole list is in `detail`. */
const some = (entries: readonly string[]): string =>
  entries.length > 5
    ? `${entries.slice(0, 5).join('; ')}; and ${entries.length - 5} more`
    : entries.join('; ');

/**
 * Every reason why `tenantId` may not be moved from `source` to `target`, one entry per code;
 * empty when there is none. `resuming`: the move copied rows already, so the target may hold some.
 * `replayed`: the target has the tenant's generated tables by now (default: when resuming). Uses the
 * first lane of each side.
 */
export async function databaseRefusals(
  source: CopySide,
  target: CopySide,
  tenantId: string,
  { resuming, replayed = resuming }: { resuming: boolean; replayed?: boolean },
): Promise<Refusal[]> {
  const [from, to] = await readBoth(
    [laneOf(source), () => factsOf(source, tenantId, { needsStats: true })],
    [laneOf(target), () => factsOf(target, tenantId, { needsStats: false })],
  );
  const sides = [from, to];
  const refusals: Refusal[] = [];
  const refuse = (code: RefusalCode, detail: readonly string[], message: string): void => {
    if (detail.length > 0) refusals.push({ code, message, detail });
  };

  const noReplica = sides.filter((s) => !s.replica).map((s) => s.databaseId);
  refuse('replica_refused', noReplica, REPLICA_REFUSED);
  refuse(
    'stats_refused',
    from.stats ? [] : [from.databaseId],
    `On database "${from.databaseId}", as the owner role: \`grant pg_read_all_stats to erp_migrator;\` ` +
      'Without it a move does not see how busy the other tenants are.',
  );
  refuse(
    'version_differs',
    from.major === to.major ? [] : sides.map((s) => `${s.databaseId}: ${s.major}`),
    `PostgreSQL ${from.major} in "${from.databaseId}", ${to.major} in "${to.databaseId}"`,
  );
  const migrations = migrationDifferences(from, to);
  refuse('migrations_differ', migrations, `the applied migrations differ: ${some(migrations)}`);
  const policies = sides.flatMap((s) =>
    [
      ...comparePolicies(s.catalog),
      ...s.strays.map((name) => `${name}: holds rows of the tenant, but is no table of it`),
    ].map((issue) => `${s.databaseId}: ${issue}`),
  );
  refuse('policy_missing', policies, `the move policies do not fit: ${some(policies)}`);
  const columns = columnDifferences(from, to, replayed);
  refuse('columns_differ', columns, `the columns of copied tables differ: ${some(columns)}`);

  const wholes = from.catalog
    .filter((t) => policyOf(t.name)?.policy === 'whole')
    .map((t) => t.name);
  const { large, copying, typeMoves, defaults } = await readTenant(
    laneOf(source),
    tenantId,
    async (tx) => ({
      large: await tablesAbove(tx, from, tenantId, wholes, WHOLE_MAX_ROWS),
      copying: await copyingPlaces(tx, from, tenantId),
      typeMoves: await runningTypeMoves(tx, tenantId),
      defaults: await changedDefaults(tx, tenantId, from, to),
    }),
  );
  refuse(
    'whole_too_large',
    large,
    `more than ${WHOLE_MAX_ROWS} rows of the tenant in a table that is copied whole every round ` +
      `(give it another move policy): ${some(large)}`,
  );
  refuse(
    'storage_copying',
    copying,
    `the tenant's records are being copied or restored in "${from.databaseId}": ${some(copying)}`,
  );
  refuse(
    'type_move_running',
    typeMoves,
    'a record type of the tenant is being copied to or from a table of its own, or a new column of ' +
      `one is being filled, in "${from.databaseId}"; try again when that has ended: ${some(typeMoves)}`,
  );
  refuse(
    'storage_default_differs',
    defaults,
    'the tenant follows the storage default of its database and the other database has another ' +
      `(give the tenant a row of its own): ${some(defaults)}`,
  );
  refuse(
    'logs_flag_differs',
    from.logs === to.logs ? [] : sides.map((s) => s.databaseId),
    `the flag "logs" of lifecycle.settings differs between "${from.databaseId}" and "${to.databaseId}"`,
  );
  if (!resuming) {
    const copied = to.catalog.filter(isCopied).map((t) => t.name);
    const held = await readTenant(laneOf(target), tenantId, (tx) =>
      tablesAbove(tx, to, tenantId, copied, 0),
    );
    refuse(
      'target_not_empty',
      held,
      `"${to.databaseId}" holds rows of the tenant already: ${some(held)}`,
    );
  }
  return refusals;
}

// ---------- what the platform database knows ----------

type Hosted = HostingState | null;
interface HostedPair {
  source: readonly Hosted[];
  target: readonly Hosted[];
}
const SERVED: readonly Hosted[] = [null, 'active'];

/** The hosting rows a run may find on both sides, by the state of its move; null: no row. */
const HOSTED: Record<MoveState, readonly HostedPair[]> = {
  scheduled: [{ source: SERVED, target: [null, 'moved'] }],
  // The state is stored before the target's row is set.
  copying: [{ source: SERVED, target: [null, 'moved', 'incoming'] }],
  ready: [{ source: SERVED, target: ['incoming'] }],
  read_only: [{ source: [null, 'active', 'read_only'], target: ['incoming'] }],
  verifying: [{ source: [null, 'active', 'read_only'], target: ['incoming'] }],
  switching: [
    { source: ['read_only'], target: ['incoming', 'active'] },
    { source: ['active'], target: ['incoming'] },
  ],
  switched: [{ source: ['read_only', 'moved'], target: ['active'] }],
  cleaning: [{ source: ['moved'], target: ['active'] }],
  done: [],
  aborted: [],
  failed: [],
};

/** Whether a move in `state` may find these hosting rows; null: no row. */
export const fitsHosting = (state: MoveState, source: Hosted, target: Hosted): boolean =>
  HOSTED[state].some((pair) => pair.source.includes(source) && pair.target.includes(target));

/**
 * The lock `pnpm db:online` holds for its whole run, in the platform database. A move takes it
 * shared, so that it keeps the online steps out and no other move.
 */
export const ONLINE_LOCK = 'erp:online:meta';

export interface MovePreflightOptions {
  /** A connection of the migrator to the platform database, outside a transaction. */
  platform: SqlRunner;
  source: CopySide;
  target: CopySide;
  move: Pick<MoveRow, 'tenantId' | 'fromDatabaseId' | 'toDatabaseId' | 'state'>;
  /** As for `databaseRefusals`. */
  resuming: boolean;
  replayed?: boolean;
  /** Without it a target that sleeps counts as one that nobody serves. */
  asleep?: DatabaseAsleep;
}

async function isMigrated(side: CopySide): Promise<boolean> {
  const [row] = await laneOf(side).query<{ migrated: boolean }>(
    `select to_regclass('meta.schema_migrations') is not null
        and to_regnamespace('tenant') is not null as migrated`,
  );
  return row?.migrated === true;
}

/** Whether a database sleeps (`databaseAsleep` of `@erp/jobs`, which this package may not import). */
export type DatabaseAsleep = (databaseId: string) => Promise<boolean>;

/**
 * Whether somebody runs the jobs of the database of `side`: a worker was seen in it just now, or it
 * is a dedicated one that sleeps. No worker beats in that one, but its next touch wakes it, and the
 * switch of a move sends one.
 */
export async function isServed(
  side: Pick<CopySide, 'databaseId' | 'lanes'>,
  asleep?: DatabaseAsleep,
): Promise<boolean> {
  return (await workerSeen(laneOf(side))) || (await asleep?.(side.databaseId)) === true;
}

async function workerSeen(lane: SqlRunner): Promise<boolean> {
  const [row] = await lane.query<{ served: boolean }>(
    `select exists (select from jobs.workers
                     where seen_at > now() - interval '5 minutes') as served`,
  );
  return row?.served === true;
}

// Reading the files takes about a second, and a row of an old step would ask for it on every turn.
let stepFiles: Promise<ReadonlySet<string>> | undefined;
function knownSteps(): Promise<ReadonlySet<string>> {
  if (stepFiles) return stepFiles;
  const read = loadSteps().then((steps) => new Set(steps.map((step) => step.id)));
  stepFiles = read;
  read.catch(() => {
    stepFiles = undefined;
  });
  return read;
}

/** The ids of the online steps that are half done; an old row without a file stays for ever. */
async function stepsRunning(platform: SqlRunner): Promise<string[]> {
  const [table] = await platform.query<{ present: boolean }>(
    `select to_regclass('meta.online_steps') is not null as present`,
  );
  if (!table?.present) return [];
  const rows = await platform.query<{ id: string }>(
    `select id from meta.online_steps where status = 'running' order by id`,
  );
  if (rows.length === 0) return [];
  const known = await knownSteps();
  return rows.map((row) => row.id).filter((id) => known.has(id));
}

/**
 * The archived month parts of the target that hold an audit row of the tenant in the source. Once the
 * move has begun, a run that has not ended is none of them: it waits for the move (`archive-moves.ts`)
 * and then finds the rows there. Every hour such a run is made for the old parts that the move itself
 * made in the target, and a window that waited for it would wait for ever.
 */
async function archivedMonths({
  platform,
  source,
  move,
  resuming,
}: MovePreflightOptions): Promise<string[]> {
  const runs = await platform.query<{ part: string; from: string; to: string }>(
    `select part, period_from::text as from, period_to::text as to
       from platform.archive_runs
      where database_id = $1 and (state in ('done', 'failed') or not $2::boolean)`,
    [move.toDatabaseId, resuming],
  );
  if (runs.length === 0) return [];
  const within = `a.tenant_id = $1::uuid
    and a.id >= tenant_fn.uuid7_floor(r."from") and a.id < tenant_fn.uuid7_floor(r."to")`;
  const found = await readTenant(laneOf(source), move.tenantId, (tx) =>
    tx.query<{ part: string }>(
      `select r.part
         from json_to_recordset($2::text::json) as r(part text, "from" timestamptz, "to" timestamptz)
        where exists (select from tenant.audit_log_v2 a where ${within})
           or exists (select from tenant.audit_log a where ${within})
        order by r.part`,
      [move.tenantId, JSON.stringify(runs)],
    ),
  );
  return found.map((row) => row.part);
}

/**
 * Every reason why the move may not go on now, one entry per code; empty when there is none. Uses
 * the first lane of each side. A session that holds `ONLINE_LOCK` itself does not refuse itself.
 */
export async function movePreflight(options: MovePreflightOptions): Promise<Refusal[]> {
  const { platform, source, target, move, resuming, replayed } = options;
  const { tenantId, fromDatabaseId: from, toDatabaseId: to } = move;
  const refusals: Refusal[] = [];
  const refuse = (code: RefusalCode, detail: readonly string[], message: string): void => {
    if (detail.length > 0) refusals.push({ code, message, detail });
  };

  const states = await platform.query<{ id: string; state: string }>(
    // One whose removal has begun is `retired` by the guard of the registry, and is said to be it here.
    `select id, case when provider_ref ? 'removing' or removed_ref is not null then 'retired'
                     else state end as state
       from platform.databases where id in ($1, $2)`,
    [from, to],
  );
  const stateOf = new Map(states.map((row) => [row.id, row.state]));
  const unfit = [
    ...(['disabled', 'retired', undefined].includes(stateOf.get(from)) ? [from] : []),
    ...(stateOf.get(to) === 'active' ? [] : [to]),
  ].map((id) => `${id}: ${stateOf.get(id) ?? 'not registered'}`);
  refuse('database_state', unfit, `the registry does not allow this move: ${unfit.join('; ')}`);

  const [tenant] = await platform.query<{ database: string }>(
    'select database_id as database from platform.tenants where id = $1::uuid',
    [tenantId],
  );
  refuse(
    'route_differs',
    tenant?.database === from ? [] : [tenant?.database ?? 'no such tenant'],
    `the tenant does not live in "${from}", the source of this move`,
  );

  // A lock of the statement's own transaction: free again when it returns. Shared, as the runners
  // of other moves hold it: only `pnpm db:online` takes it for itself.
  const [online] = await platform.query<{ free: boolean }>(
    'select pg_try_advisory_xact_lock_shared(hashtextextended($1, 0)) as free',
    [ONLINE_LOCK],
  );
  const running = [...(online?.free ? [] : ['pnpm db:online']), ...(await stepsRunning(platform))];
  refuse(
    'online_step_running',
    running,
    `an online step is running or half done (end it with \`pnpm db:online\`): ${some(running)}`,
  );

  const operations = await openOperations(platform, tenantId);
  refuse('operation_open', operations, `the tenant has an open ${operations.join(' and ')}`);

  const bare: string[] = [];
  for (const side of [source, target]) if (!(await isMigrated(side))) bare.push(side.databaseId);
  refuse('not_migrated', bare, `run \`pnpm db:migrate\` for ${bare.join(' and ')} first`);
  // Every other check reads tables of both databases.
  if (bare.length > 0) return refusals;

  const wrong: string[] = [];
  for (const side of [source, target]) {
    const [own] = await laneOf(side).query<{ value: string }>(
      `select value from hosting.settings where key = 'database_id'`,
    );
    if (own?.value !== side.databaseId) {
      wrong.push(`${side.databaseId}: says ${own ? `"${own.value}"` : 'nothing'}`);
    }
  }
  refuse(
    'own_id_differs',
    wrong,
    `a database does not hold its own id (\`pnpm db:migrate\` writes it): ${wrong.join('; ')}`,
  );

  const rows = [
    (await readHosting(laneOf(source), tenantId))?.state ?? null,
    (await readHosting(laneOf(target), tenantId))?.state ?? null,
  ] as const;
  const fits = fitsHosting(move.state, ...rows);
  refuse(
    'not_hosted',
    fits ? [] : [`${from}: ${rows[0] ?? 'no row'}`, `${to}: ${rows[1] ?? 'no row'}`],
    `the hosting rows of the tenant do not belong to a move in state ${move.state}`,
  );

  refuse(
    'target_not_served',
    (await isServed(target, options.asleep)) ? [] : [to],
    `no worker was seen in "${to}" in the last 5 minutes, so nobody would run the tenant's jobs there`,
  );

  const months = await archivedMonths(options);
  refuse(
    'archived_month',
    months,
    `the tenant has audit rows of months that "${to}" has archived already, or is archiving; they ` +
      `would never be archived there (the source archives the same months soon): ${some(months)}`,
  );

  refusals.push(...(await databaseRefusals(source, target, tenantId, { resuming, replayed })));
  return refusals;
}
