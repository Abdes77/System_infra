// Why a pair of databases may not be used for the move of a tenant (docs/design/part-30.md 2.18,
// 2.19): what the two databases themselves can say. It writes nothing; what needs the registry is
// checked by the runner of a move, which calls this.
import type { SqlRunner } from '../contract.ts';
import { quoteIdent } from '../migrate.ts';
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
import { type CopySide, readTenant, writeTenant } from './session.ts';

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
  | 'target_not_empty';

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
 * What only the source has of a generated table (columns, or all of it) the replay brings after
 * the first preflight: a difference only when the move resumes.
 */
function columnDifferences(source: Facts, target: Facts, resuming: boolean): string[] {
  const targets = new Map(target.catalog.map((t) => [t.name, t]));
  return source.catalog.filter(isCopied).flatMap((table) => {
    const other = targets.get(table.name);
    const generated = isGenerated(table.name);
    const onlySource = (at: string): string[] =>
      generated && !resuming ? [] : [`${at}: only in "${source.databaseId}"`];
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
  const found: TableName[] = [];
  for (const name of await readable(tx, side, tables)) {
    const rows = await tx.query(
      `select 1 from ${tableSql(name)} where tenant_id = $1::uuid offset $2::bigint limit 1`,
      [tenantId, more],
    );
    if (rows.length > 0) found.push(name);
  }
  return found;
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

async function runningTypeMoves(tx: SqlRunner, tenantId: string): Promise<string[]> {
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
 * Uses the first lane of each side.
 */
export async function databaseRefusals(
  source: CopySide,
  target: CopySide,
  tenantId: string,
  { resuming }: { resuming: boolean },
): Promise<Refusal[]> {
  const from = await factsOf(source, tenantId, { needsStats: true });
  const to = await factsOf(target, tenantId, { needsStats: false });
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
  const columns = columnDifferences(from, to, resuming);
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
