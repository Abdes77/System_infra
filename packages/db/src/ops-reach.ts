// What `erp_ops` holds in a database, kept equal to what `erp_admin` holds in its tenant schemas
// (track T12H, Q12.90; docs/contracts/tenancy.md §1.7). State A of `staff_reach.record`, in which
// every database is: the rights of `erp_admin` are the truth. State B is left alone here.
//
// One comparison in both directions, what `erp_ops` lacks and what it holds beyond `erp_admin`, over
// rights in effect (`has_*_privilege`: a grant, PUBLIC, a membership), with the schemas and policies
// read from the catalog. Two callers write by it, each under the one fixed lock (`lockReach`): the
// transaction of each migration file (`followInFile`) and the pass at the end of a run (`reachPass`).
// `erp_admin` never changes. On the platform side `erp_ops` holds a fixed list
// of functions (`PLATFORM_FUNCTIONS`) and nothing else, in either state.
//
// A right through a membership of `erp_admin` (`pg_read_all_data`, say) would become a standing grant
// of `erp_ops`: while `erp_admin` is not a plain role nothing is given.
//
// `scratchTemplateName` (testing.ts) hashes this file and what it imports: a scratch database of a
// test must hold the rights this code gives.
import type postgres from 'postgres';
import type { ISql } from 'postgres';
import { plainRoleProblem, unsafeRoleReason } from './role-safety.ts';

type Tx = postgres.TransactionSql;

/** The one lock of everything that reads the state in order to write rights: never per schema. */
export const REACH_LOCK = 'erp:staff-reach';

/** What the shared openers call on the platform database as the role of the tenant connection. */
export const PLATFORM_FUNCTIONS = [
  'database_endpoint',
  'database_touch',
  'databases_list',
  'staff_reach_seen',
  'sweep_tenants',
  'tenant_runtime',
] as const;

export type ReachState = 'A' | 'B';

/** One right in which the two roles differ (on the platform side: `erp_ops` and the fixed list). */
export interface ReachDifference {
  kind: 'role' | 'schema' | 'table' | 'sequence' | 'function' | 'default' | 'policy';
  /** The object as SQL writes it; of a default the kind of object and its schema. */
  object: string;
  /** The privilege, with its column when it is one of a column; of a policy its name. */
  right: string;
  /** What `erp_ops` lacks, or holds beyond `erp_admin`. */
  change: 'lacks' | 'beyond';
}

/** `erp_ops` cannot be kept equal, because `erp_admin` itself lacks what every tenant read needs. */
export class ReachBrokenError extends Error {
  constructor(schemas: string[]) {
    super(
      `erp_admin has no usage on schema ${schemas.join(', ')} of a database in state A; ` +
        'its rights are the truth there, so nothing was given to erp_ops',
    );
    this.name = 'ReachBrokenError';
  }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const literal = (text: string): string => `'${text.replaceAll("'", "''")}'`;
const codeOf = (error: unknown): string => String((error as { code?: unknown } | null)?.code ?? '');

// ---------------------------------------------------------------------------------------------
// The lock and the state

/** How often a waiter asks again for the lock. */
const LOCK_POLL_MS = 100;

/** The state the record holds, or null: no record, no state. */
async function readState(sql: ISql, lock: boolean): Promise<ReachState | null> {
  const [table] = await sql.unsafe(
    `select pg_catalog.to_regclass('staff_reach.record') is not null as present`,
  );
  if (table?.present !== true) return null;
  const [row] = await sql.unsafe(
    `select state from staff_reach.record${lock ? ' for update' : ''}`,
  );
  return row ? (String(row.state) as ReachState) : null;
}

/**
 * Begins a transaction that writes rights: the fixed lock, then the row of the record, whose state
 * it answers. The lock is asked for again and again, never waited for inside one statement, whose
 * snapshot a `create index concurrently` would wait for (`withAdvisoryLock` of migrate.ts). Call it
 * before any `lock_timeout` is set: the wait is no failure and no retry of the caller.
 */
export async function lockReach(tx: Tx): Promise<ReachState | null> {
  const take = `select pg_catalog.pg_try_advisory_xact_lock(
                         pg_catalog.hashtextextended($1, 0)) as taken`;
  while ((await tx.unsafe(take, [REACH_LOCK]))[0]?.taken !== true) await sleep(LOCK_POLL_MS);
  return readState(tx, true);
}

/** Whether the database has the record at all: before it has, a file takes no lock. */
export async function hasReachRecord(sql: ISql): Promise<boolean> {
  const [row] = await sql.unsafe(
    `select pg_catalog.to_regclass('staff_reach.record') is not null as present`,
  );
  return row?.present === true;
}

/** The own id a database holds in `hosting.settings`, or null (no row, or no such table). */
export async function ownDatabaseId(sql: ISql): Promise<string | null> {
  const [table] = await sql.unsafe(`select to_regclass('hosting.settings') is not null as present`);
  if (!table?.present) return null;
  const [row] = await sql.unsafe(`select value from hosting.settings where key = 'database_id'`);
  return row ? String(row.value) : null;
}

// ---------------------------------------------------------------------------------------------
// The comparison

/** A row of the comparison: a difference and what mends it. */
interface Row extends ReachDifference {
  /** `on ...` of the grant; of a default privilege its schema (empty: every schema). */
  target: string;
  /** Of a policy: the roles it shall name, as SQL writes them; null when only `erp_ops` is left. */
  roles: string | null;
}

// `$1`: whether the tenant side is compared; `$2`: the functions of the platform side.
//
// `ns`: `tenant_side` tells the schemas in which `erp_admin` is the measure from the four of the
// platform side, where it is the fixed list. Of schema `staff_reach` only `state()` is given: any
// other right there is one too many. A right on a column can only come from the table or from the
// column's own list, so columns without a list need no look. An object that vanishes while the
// query runs has no answer (null) and gives no row. A grant option is never copied: it is one too many.
const COMPARE = `
  with ids as materialized (
    select (select oid from pg_catalog.pg_roles where rolname = 'erp_admin') as admin,
           (select oid from pg_catalog.pg_roles where rolname = 'erp_ops') as ops,
           (select oid from pg_catalog.pg_roles where rolname = 'erp_migrator') as migrator
  ),
  ns as materialized (
    select n.oid as id, n.nspname, n.nspacl,
           n.nspname not in ('auth', 'staff', 'platform', 'platform_api') as tenant_side
      from pg_catalog.pg_namespace n
     where n.nspname !~ '^pg_' and n.nspname not in ('information_schema', 'public')
       and ($1::pg_catalog.bool
            or n.nspname in ('auth', 'staff', 'platform', 'platform_api'))
  ),
  rel as materialized (
    select c.oid as id, c.relkind, c.relacl, ns.tenant_side and ns.nspname <> 'staff_reach' as copied,
           pg_catalog.format('%I.%I', ns.nspname, c.relname) as name
      from pg_catalog.pg_class c join ns on ns.id = c.relnamespace
     where c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
  ),
  fn as materialized (
    select p.oid as id, p.proacl,
           ns.tenant_side and (ns.nspname <> 'staff_reach' or p.proname = 'state') as copied,
           ns.nspname = 'platform_api' and p.proname = any ($2::pg_catalog.text[]) as listed
      from pg_catalog.pg_proc p join ns on ns.id = p.pronamespace
  ),
  rights as (
    select 'schema' as kind, pg_catalog.format('%I', ns.nspname) as object, 'USAGE' as "right",
           case when ns.tenant_side
                then pg_catalog.has_schema_privilege(ids.admin, ns.id, 'USAGE')
                else ns.nspname = 'platform_api' end as want,
           pg_catalog.has_schema_privilege(ids.ops, ns.id, 'USAGE') as held
      from ids, ns
    union all
    select 'table', rel.name, v,
           rel.copied and pg_catalog.has_table_privilege(ids.admin, rel.id, v),
           pg_catalog.has_table_privilege(ids.ops, rel.id, v)
      from ids, rel,
           unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES',
                        'TRIGGER']) v
     where rel.relkind <> 'S'
    union all
    select 'table', rel.name, pg_catalog.format('%s (%I)', v, a.attname),
           rel.copied and pg_catalog.has_column_privilege(ids.admin, rel.id, a.attnum, v),
           pg_catalog.has_column_privilege(ids.ops, rel.id, a.attnum, v)
      from ids, rel
           join pg_catalog.pg_attribute a on a.attrelid = rel.id and a.attnum > 0
                and not a.attisdropped and a.attacl is not null,
           unnest(array['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) v
     where rel.relkind <> 'S'
    union all
    select 'sequence', rel.name, v,
           rel.copied and pg_catalog.has_sequence_privilege(ids.admin, rel.id, v),
           pg_catalog.has_sequence_privilege(ids.ops, rel.id, v)
      from ids, rel, unnest(array['USAGE', 'SELECT', 'UPDATE']) v
     where rel.relkind = 'S'
    union all
    select 'function', fn.id::pg_catalog.regprocedure::pg_catalog.text, 'EXECUTE',
           fn.listed or (fn.copied
                         and pg_catalog.has_function_privilege(ids.admin, fn.id, 'EXECUTE')),
           pg_catalog.has_function_privilege(ids.ops, fn.id, 'EXECUTE')
      from ids, fn
  ),
  options as (
    select 'schema' as kind, pg_catalog.format('%I', ns.nspname) as object, a.privilege_type as v
      from ids, ns, pg_catalog.aclexplode(ns.nspacl) a
     where a.grantee = ids.ops and a.is_grantable
    union all
    select case when rel.relkind = 'S' then 'sequence' else 'table' end, rel.name, a.privilege_type
      from ids, rel, pg_catalog.aclexplode(rel.relacl) a
     where a.grantee = ids.ops and a.is_grantable
    union all
    select 'table', rel.name, pg_catalog.format('%s (%I)', a.privilege_type, t.attname)
      from ids, rel join pg_catalog.pg_attribute t on t.attrelid = rel.id and not t.attisdropped,
           pg_catalog.aclexplode(t.attacl) a
     where t.attacl is not null and a.grantee = ids.ops and a.is_grantable
    union all
    select 'function', fn.id::pg_catalog.regprocedure::pg_catalog.text, a.privilege_type
      from ids, fn, pg_catalog.aclexplode(fn.proacl) a
     where a.grantee = ids.ops and a.is_grantable
  ),
  defaults as (
    select coalesce(pg_catalog.quote_ident(ns.nspname), '') as target,
           case d.defaclobjtype when 'r' then 'tables' when 'S' then 'sequences'
                when 'f' then 'functions' when 'T' then 'types' else 'schemas' end as objects,
           a.privilege_type as "right",
           bool_or(a.grantee = ids.admin and ns.tenant_side and ns.nspname <> 'staff_reach') as want,
           bool_or(a.grantee = ids.ops) as held
      from ids, pg_catalog.pg_default_acl d
           left join ns on ns.id = d.defaclnamespace,
           pg_catalog.aclexplode(d.defaclacl) a
     where d.defaclrole = ids.migrator and a.grantee in (ids.admin, ids.ops)
       and (ns.id is not null or d.defaclnamespace = 0)
     group by 1, 2, 3
  ),
  policies as (
    select pg_catalog.format('%I.%I', ns.nspname, c.relname) as object,
           pg_catalog.format('%I', p.polname) as name,
           ids.admin = any (p.polroles) and ns.tenant_side as want,
           ids.ops = any (p.polroles) as held,
           (select pg_catalog.string_agg(pg_catalog.format('%I', r.rolname), ', '
                                         order by pg_catalog.array_position(p.polroles, r.oid))
              from pg_catalog.pg_roles r
             where r.oid = any (p.polroles) and r.oid <> ids.ops) as others
      from ids, pg_catalog.pg_policy p
           join pg_catalog.pg_class c on c.oid = p.polrelid
           join ns on ns.id = c.relnamespace
  )
  select kind, object, "right", object as target, null as roles,
         case when want then 'lacks' else 'beyond' end as change
    from rights where want <> held
  union all
  select kind, object, v || ' WITH GRANT OPTION', object, null, 'beyond' from options
  union all
  select 'default', objects || case when target = '' then '' else ' in schema ' || target end,
         "right", target, null, case when want then 'lacks' else 'beyond' end
    from defaults where coalesce(want, false) <> held
  union all
  select 'policy', object, name, object,
         case when want then others || ', erp_ops' else others end,
         case when want then 'lacks' else 'beyond' end
    from policies where want <> held
   order by 1, 2, 3`;

async function compare(sql: ISql, tenantSide: boolean): Promise<Row[]> {
  const rows = await sql.unsafe(COMPARE, [tenantSide, [...PLATFORM_FUNCTIONS]]);
  return rows.map((row) => ({ ...row })) as unknown as Row[];
}

/** The roles the comparison is about that do not exist. */
async function missingRoles(sql: ISql): Promise<string[]> {
  const rows = await sql.unsafe(
    `select name from unnest(array['erp_admin', 'erp_ops']) name
      where not exists (select from pg_catalog.pg_roles where rolname = name)`,
  );
  return rows.map((row) => String(row.name));
}

/**
 * In what `erp_ops` differs from `erp_admin` in the database of `sql`, and on the platform side from
 * its fixed list; empty when it holds exactly the same. Reads the catalog alone, whatever the state,
 * so `erp_ops` can ask it for itself. The tenant side is compared where schema `tenant` is. A role
 * that does not exist is a difference. A default privilege another role planted is none
 * (`plantedDefaults`): it gives nothing on what `erp_migrator` makes.
 */
export async function reachDifference(sql: ISql): Promise<ReachDifference[]> {
  const missing = await missingRoles(sql);
  if (missing.length > 0) {
    return missing.map((object) => ({ kind: 'role', object, right: 'LOGIN', change: 'lacks' }));
  }
  const [row] = await sql.unsafe(
    `select exists (select from pg_catalog.pg_namespace where nspname = 'tenant') as tenant`,
  );
  return (await compare(sql, row?.tenant === true)).map(({ kind, object, right, change }) => ({
    kind,
    object,
    right,
    change,
  }));
}

/** One difference as a line: `erp_ops lacks SELECT on table tenant.x`. */
export function formatReachDifference(d: ReachDifference): string {
  if (d.kind === 'role') return `the role ${d.object} does not exist`;
  const verb = d.change === 'lacks' ? 'lacks' : 'holds beyond erp_admin:';
  if (d.kind === 'policy') return `erp_ops ${verb} policy ${d.right} on ${d.object}`;
  if (d.kind === 'default') return `erp_ops ${verb} default ${d.right} on ${d.object}`;
  return `erp_ops ${verb} ${d.right} on ${d.kind} ${d.object}`;
}

/**
 * Default privileges that somebody other than `erp_migrator` set and that concern the staff side: an
 * application role's own, or one for `erp_admin` or `erp_ops`. They reach only what that role
 * creates. They decide nothing and are only told: one line each.
 */
export async function plantedDefaults(sql: ISql): Promise<string[]> {
  const rows = await sql.unsafe(
    `select distinct pg_catalog.format('role %I set a default %s for %s%s', o.rolname,
              a.privilege_type, coalesce(pg_catalog.quote_ident(g.rolname), 'PUBLIC'),
              coalesce(' in schema ' || pg_catalog.quote_ident(n.nspname), '')) as line
       from pg_catalog.pg_default_acl d
            join pg_catalog.pg_roles o on o.oid = d.defaclrole
            left join pg_catalog.pg_namespace n on n.oid = d.defaclnamespace,
            pg_catalog.aclexplode(d.defaclacl) a
            left join pg_catalog.pg_roles g on g.oid = a.grantee
      where o.rolname <> 'erp_migrator' and a.grantee <> d.defaclrole
        and (pg_catalog.left(o.rolname::pg_catalog.text, 4) = 'erp_'
             or g.rolname in ('erp_admin', 'erp_ops'))
      order by 1`,
  );
  return rows.map((row) => String(row.line));
}

/**
 * The tables with row security on which `erp_ops` holds a right while no policy names it or PUBLIC:
 * it reaches no row there. A role of a policy that `erp_ops` is a member of does not count: it is a
 * member of none.
 */
export async function tablesWithoutPolicy(sql: ISql): Promise<string[]> {
  const rows = await sql.unsafe(
    `select pg_catalog.format('%I.%I', n.nspname, c.relname) as name
       from pg_catalog.pg_roles r, pg_catalog.pg_class c
            join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where r.rolname = 'erp_ops' and c.relkind in ('r', 'p') and c.relrowsecurity
        and n.nspname !~ '^pg_' and n.nspname <> 'information_schema'
        and (pg_catalog.has_table_privilege(r.oid, c.oid, 'SELECT, INSERT, UPDATE, DELETE')
             or pg_catalog.has_any_column_privilege(r.oid, c.oid, 'SELECT, INSERT, UPDATE'))
        and not exists (select from pg_catalog.pg_policy p
                         where p.polrelid = c.oid
                           and p.polroles operator(pg_catalog.&&) array[r.oid, 0::pg_catalog.oid])
      order by 1`,
  );
  return rows.map((row) => String(row.name));
}

// ---------------------------------------------------------------------------------------------
// Writing

/** The statements that mend `rows` (policies aside), what is taken first: one for each object. */
function statementsOf(rows: Row[]): string[] {
  const groups = new Map<string, { row: Row; option: boolean; rights: string[] }>();
  for (const row of rows) {
    if (row.kind === 'policy' || row.kind === 'role') continue;
    const option = row.right.endsWith(' WITH GRANT OPTION');
    const key = [row.change, option, row.kind, row.object].join('\0');
    const group = groups.get(key) ?? { row, option, rights: [] };
    group.rights.push(option ? row.right.slice(0, -' WITH GRANT OPTION'.length) : row.right);
    groups.set(key, group);
  }
  const statements = [...groups.values()].map(({ row, option, rights }) => {
    const gives = row.change === 'lacks';
    // What `erp_ops` itself gave on with a grant option goes along (`cascade`).
    const [verb, role] = gives ? ['grant', 'to erp_ops'] : ['revoke', 'from erp_ops cascade'];
    const what = `${verb} ${option ? 'grant option for ' : ''}${rights.join(', ')}`;
    if (row.kind === 'default') {
      const objects = row.object.split(' ')[0];
      const where = row.target === '' ? '' : ` in schema ${row.target}`;
      const text = `alter default privileges for role erp_migrator${where} ${what} on ${objects} ${role}`;
      return { gives, text };
    }
    const kind = row.kind === 'function' ? 'routine' : row.kind;
    return { gives, text: `${what} on ${kind} ${row.target} ${role}` };
  });
  return [...statements.filter((s) => !s.gives), ...statements.filter((s) => s.gives)].map(
    (s) => s.text,
  );
}

/** An object that vanished since the catalog was read. */
const VANISHED = ['42P01', '42883', '3F000', '42704', '42703'];

/** Runs `statements` in one block; one whose object has vanished meanwhile is left out. */
async function run(tx: Tx, statements: string[]): Promise<void> {
  if (statements.length === 0) return;
  const block = `declare v_statement pg_catalog.text;
    begin
      foreach v_statement in array array[${statements.map(literal).join(', ')}]::pg_catalog.text[] loop
        begin
          execute v_statement;
        exception when undefined_table or undefined_function or invalid_schema_name
                    or undefined_object or undefined_column then
          null;
        end;
      end loop;
    end`;
  await tx.unsafe(`do language plpgsql ${literal(block)}`).simple();
}

/** How long a tenant write may stand behind the lock on the tables of the policies. */
const POLICY_LOCK_MS = 150;

/**
 * The place of a table in the lock statement: `commitChange` writes the tables of `tenant`, then
 * `jobs.due`, then `feed.ticks`, and whoever takes them in another order can block it for good.
 */
function lockPlace(table: string): number {
  const place = ['tenant.', 'jobs.', 'feed.'].findIndex((schema) => table.startsWith(schema));
  return place < 0 ? 3 : place;
}

/**
 * Changes the policies of `rows`: their tables locked first, all in one statement, for at most
 * `POLICY_LOCK_MS` altogether (`lock_timeout` counts for each table, `statement_timeout` for all).
 * Not got: the statement fails and the caller's transaction or savepoint is undone. The tables alone,
 * not their partitions, which a policy of the parent does not touch.
 */
async function changePolicies(tx: Tx, rows: Row[]): Promise<void> {
  if (rows.length === 0) return;
  const tables = [...new Set(rows.map((row) => row.object))].sort(
    (a, b) => lockPlace(a) - lockPlace(b),
  );
  const [before] = await tx.unsafe(
    `select pg_catalog.current_setting('lock_timeout') as lock,
            pg_catalog.current_setting('statement_timeout') as statement`,
  );
  const limits = (lock: unknown, statement: unknown) =>
    tx.unsafe(
      `select pg_catalog.set_config('lock_timeout', $1, true),
              pg_catalog.set_config('statement_timeout', $2, true)`,
      [String(lock), String(statement)],
    );
  await limits(`${POLICY_LOCK_MS}ms`, `${POLICY_LOCK_MS}ms`);
  await tx.unsafe(
    `lock table ${tables.map((t) => `only ${t}`).join(', ')} in access exclusive mode`,
  );
  await limits(before?.lock, before?.statement);
  for (const row of rows) {
    // A policy for `erp_ops` alone: without it the role holds what `erp_admin` holds.
    await tx.unsafe(
      row.roles === null
        ? `drop policy ${row.right} on ${row.object}`
        : `alter policy ${row.right} on ${row.object} to ${row.roles}`,
    );
  }
}

/** A lock not got, or a catalog row another session changed: a later try can succeed. */
function isBusy(error: unknown): boolean {
  const code = codeOf(error);
  if (['55P03', '57014', '40P01', '40001', ...VANISHED].includes(code)) return true;
  const message = String((error as { message?: unknown } | null)?.message ?? '');
  return code === 'XX000' && /^tuple concurrently (updated|deleted)$/.test(message);
}

/** How often the comparison is repeated: a right taken from a table can leave a column lacking. */
const ROUNDS = 3;

/** Mends every right of `rows` and what then still differs; answers the policies that differ. */
async function writeRights(
  tx: Tx,
  tenantSide: boolean,
  first: Row[],
): Promise<{ written: Row[]; left: Row[] }> {
  let rows = first;
  const written: Row[] = [];
  for (let round = 0; round < ROUNDS; round++) {
    const statements = statementsOf(rows);
    if (statements.length === 0) break;
    await run(tx, statements);
    written.push(...rows.filter((row) => row.kind !== 'policy'));
    rows = await compare(tx, tenantSide);
  }
  return { written, left: rows };
}

/** Why nothing is given to `erp_ops`, or null. */
async function reasonNotToGive(sql: ISql, tenantSide: boolean): Promise<string | null> {
  if ((await missingRoles(sql)).includes('erp_ops')) return 'the role erp_ops does not exist';
  const reason = await unsafeRoleReason(sql, 'erp_ops', 'ops');
  if (reason) return `erp_ops is not a safe role (${reason})`;
  const admin = tenantSide ? await plainRoleProblem(sql, 'erp_admin') : null;
  return admin ? `erp_admin is not a plain role (${admin})` : null;
}

/** Whether `erp_ops` may be given what `erp_admin` holds in a tenant database in state A. */
export async function mayGiveToOps(sql: ISql): Promise<boolean> {
  return (await reasonNotToGive(sql, true)) === null;
}

/** Which of `tenant` and `tenant_fn` exist without usage for `erp_admin`: then nothing is copied. */
async function lostByAdmin(sql: ISql): Promise<string[]> {
  const rows = await sql.unsafe(
    `select n.nspname::pg_catalog.text as name from pg_catalog.pg_namespace n
      where n.nspname in ('tenant', 'tenant_fn')
        and pg_catalog.has_schema_privilege('erp_admin', n.oid, 'USAGE') is not true
      order by 1`,
  );
  return rows.map((row) => String(row.name));
}

/**
 * Makes `erp_ops` equal inside the transaction of a migration file, after its SQL, so a run that
 * stops later leaves nothing unequal behind. `state` is the one the
 * transaction reads under the lock. Tried once: when a table of a policy is in use, or another
 * session changes the same catalog row, that part is undone (a savepoint) and left to the pass, for
 * a failure here would count as one of the file. Nothing happens while `erp_ops` is missing or not
 * safe; a new database gives PUBLIC the right to temporary objects until migration 0095, so there
 * the role is not safe before that file.
 */
export async function followInFile(tx: Tx, state: ReachState | null): Promise<void> {
  const tenantSide = state === 'A';
  const rows = await compare(tx, tenantSide);
  if (rows.length === 0 || (await reasonNotToGive(tx, tenantSide)) !== null) return;
  if (tenantSide && (await lostByAdmin(tx)).length > 0) return;
  const attempt = async (work: (sp: Tx) => Promise<void>): Promise<void> => {
    try {
      await tx.savepoint(work);
    } catch (error) {
      if (!isBusy(error)) throw error;
    }
  };
  let left = rows;
  await attempt(async (sp) => {
    left = (await writeRights(sp, tenantSide, rows)).left;
  });
  const policies = left.filter((row) => row.kind === 'policy');
  if (policies.length > 0) await attempt((sp) => changePolicies(sp, policies));
}

export interface ReachPassOptions {
  /** Takes each line; default: none is written. */
  log?: (line: string) => void;
  /** Takes each warning; default: `log`. */
  warn?: (line: string) => void;
  /** How often the pass is tried while a table of its policies stays in use. */
  tries?: number;
  /** The pause between two tries, in milliseconds. */
  pauseMs?: number;
}

export interface ReachPassResult {
  state: ReachState | null;
  /** The rights and policies that were changed; empty when nothing was written. */
  changed: ReachDifference[];
  /** Why something was left as it was, one line each. */
  warnings: string[];
}

async function passOnce(tx: Tx): Promise<ReachPassResult> {
  const state = await lockReach(tx);
  // For a catalog row or a table another session holds; the policies have their own, shorter one.
  await tx.unsafe(`set local lock_timeout = '1s'`);
  const tenantSide = state === 'A';
  if (tenantSide) {
    const lost = await lostByAdmin(tx);
    if (lost.length > 0) throw new ReachBrokenError(lost);
  }
  if (state !== null) {
    await tx.unsafe(
      `update staff_reach.record set database_id = $1::pg_catalog.text
        where $1::pg_catalog.text is not null and database_id is distinct from $1::pg_catalog.text`,
      [await ownDatabaseId(tx)],
    );
  }
  const [platform] = await tx.unsafe(
    `select pg_catalog.to_regnamespace('platform_api') is not null as present`,
  );
  // Neither side: the fixture folders of the migration tests.
  if (state === null && platform?.present !== true) return { state, changed: [], warnings: [] };

  const reason = await reasonNotToGive(tx, tenantSide);
  if (reason) return { state, changed: [], warnings: [`${reason}: nothing was given to it`] };
  const { written, left } = await writeRights(tx, tenantSide, await compare(tx, tenantSide));
  const policies = left.filter((row) => row.kind === 'policy');
  await changePolicies(tx, policies);
  const still = policies.length > 0 ? await compare(tx, tenantSide) : left;
  const warnings = still.map((row) => `${formatReachDifference(row)}, and this run cannot mend it`);
  if (state !== null) warnings.push(...(await plantedDefaults(tx)).map((l) => `${l}: ignored`));
  return { state, changed: [...written, ...policies], warnings };
}

/**
 * The end of every migrate run, of the generated phase and of the replay, on the migrator's
 * connection: `erp_ops` made equal to `erp_admin` (state A), its fixed list on the platform side,
 * and the database's own id written into the record. One transaction, all or nothing. A role that is
 * missing or not safe is given nothing: a warning, and the run goes on. A table of a policy that
 * stays in use: rolled back, a pause, again; at the end a warning, and the next run does it. Throws
 * `ReachBrokenError` when `erp_admin` lacks usage on `tenant` or `tenant_fn`: nothing is touched. In
 * state B only the platform side and the id are looked after.
 */
export async function reachPass(
  sql: postgres.Sql,
  options: ReachPassOptions = {},
): Promise<ReachPassResult> {
  const { log = () => {}, tries = 20, pauseMs = 500 } = options;
  const warn = options.warn ?? log;
  let result: ReachPassResult | undefined;
  for (let attempt = 1; !result; attempt++) {
    try {
      result = (await sql.begin(passOnce)) as ReachPassResult;
    } catch (error) {
      if (!isBusy(error)) throw error;
      if (attempt < tries) {
        await sleep(pauseMs);
        continue;
      }
      const why = `${(error as Error).message} at each of ${tries} tries`;
      const state = await readState(sql, false);
      const warnings = [`nothing was changed (${why}); the next run does it`];
      result = { state, changed: [], warnings };
    }
  }
  if (result.changed.length > 0) {
    const lacked = result.changed.filter((d) => d.change === 'lacks').length;
    log(`erp_ops: ${lacked} right(s) given, ${result.changed.length - lacked} taken`);
  }
  for (const line of result.warnings) warn(line);
  return result;
}

/** The state of the database of `sql` as the migrator reads it, or null without a record. */
export function reachState(sql: ISql): Promise<ReachState | null> {
  return readState(sql, false);
}

/** `<target> <database id>: A`, a line of `pnpm db:ops-reach --state` and of the end of a migrate. */
export function formatReachState(
  target: string,
  databaseId: string,
  state: ReachState | null,
): string {
  return `${target} ${databaseId}: ${state ?? 'no record'}`;
}
