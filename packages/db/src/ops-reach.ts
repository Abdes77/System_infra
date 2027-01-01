// What `erp_ops` holds in the tenant schemas of a database (track T12H, Q12.90;
// docs/contracts/tenancy.md §1.7), by the state in `staff_reach.record`:
// - A: the rights of `erp_admin` are the truth, and `erp_ops` is kept equal to them;
// - B: `erp_ops` holds the rights and `erp_admin` none (`giveBack` leads back). The truth is the list
//   `rights` of the record, written only in the transaction that changes the rights.
// `flipToOps` and `giveBack` change the state; every migrate run keeps it.
//
// State A: one comparison in both directions, what `erp_ops` lacks and what it holds beyond `erp_admin`, over
// rights in effect (`has_*_privilege`: a grant, PUBLIC, a membership), with the schemas and policies
// read from the catalog. Two callers write by it, each under the one fixed lock (`lockReach`): the
// transaction of each migration file (`followInFile`) and the pass at the end of a run (`reachPass`).
// `erp_admin` never changes there. On the platform side `erp_ops` holds a fixed list
// of functions (`PLATFORM_FUNCTIONS`) and nothing else, in either state.
//
// A right through a membership of `erp_admin` (`pg_read_all_data`, say) would become a standing grant
// of `erp_ops`: while `erp_admin` is not a plain role nothing is given, nor while `erp_ops` is not a
// safe one. What `erp_ops` holds beyond `erp_admin` is taken all the same (`narrowsOps`).
//
// State B: a right that `erp_ops` lost although the list holds it is never given again by a run, only
// reported, because it may be what somebody took away; a role made anew (another oid) lost everything
// at once and is given the whole list (`readyInStateB`). There too a right through a membership is
// no grant: while either role is a member of a role or a superuser (`holdsMore`) a run moves nothing
// from `erp_admin` to `erp_ops`, and the list takes in nothing of what `erp_ops` holds meanwhile.
//
// `scratchTemplateName` (testing.ts) hashes this file and what it imports: a scratch database of a
// test must hold the rights this code gives.
import type postgres from 'postgres';
import type { ISql } from 'postgres';
import { plainRoleProblem, roleAdministrators, unsafeRoleReason } from './role-check.ts';
import { requireLock, withTryLock } from './runner-lock.ts';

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
  constructor(schemas: string[], before: 'pass' | 'files' = 'pass') {
    super(
      `erp_admin has no usage on schema ${schemas.join(', ')} of a database in state A; ` +
        (before === 'pass'
          ? 'its rights are the truth there, so nothing was given to erp_ops'
          : 'its rights are the truth there, so no file was applied: give it back first, ' +
            schemas.map((name) => `grant usage on schema ${name} to erp_admin`).join('; ')),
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
 * snapshot a `create index concurrently` would wait for (`withTryLock` of runner-lock.ts). Call it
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
  /** A restrictive policy, which takes rows away from the roles it names. */
  restrictive?: boolean;
}

/** Whether mending `row` leaves `erp_ops` with less: what may be done whoever the role is. */
const narrowsOps = (row: ReachDifference & { restrictive?: boolean }): boolean =>
  (row.change === 'beyond') !== (row.restrictive === true);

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
           ids.ops = any (p.polroles) as held, not p.polpermissive as restrictive,
           (select pg_catalog.string_agg(pg_catalog.format('%I', r.rolname), ', '
                                         order by pg_catalog.array_position(p.polroles, r.oid))
              from pg_catalog.pg_roles r
             where r.oid = any (p.polroles) and r.oid <> ids.ops) as others
      from ids, pg_catalog.pg_policy p
           join pg_catalog.pg_class c on c.oid = p.polrelid
           join ns on ns.id = c.relnamespace
  )
  select kind, object, "right", object as target, null as roles,
         case when want then 'lacks' else 'beyond' end as change, false as restrictive
    from rights where want <> held
  union all
  select kind, object, v || ' WITH GRANT OPTION', object, null, 'beyond', false from options
  union all
  select 'default', objects || case when target = '' then '' else ' in schema ' || target end,
         "right", target, null, case when want then 'lacks' else 'beyond' end, false
    from defaults where coalesce(want, false) <> held
  union all
  select 'policy', object, name, object,
         case when want then others || ', erp_ops' else others end,
         case when want then 'lacks' else 'beyond' end, restrictive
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

/** How a role comes to hold in effect more than it was granted, as a line says it. */
const HOLDS_MORE = {
  superuser: 'holds every right as a superuser',
  'member-of-role': 'holds rights through a membership',
} as const;

/**
 * Whether `role` holds in effect (`has_*_privilege`) more than it was granted: a superuser, or a
 * member of any role. Not `plainRoleProblem`, which names the first problem of a role alone: one with
 * CREATEDB and a membership reads `createdb` there, and CREATEDB by itself gives no right on a table.
 */
async function holdsMore(
  sql: ISql,
  role: 'erp_admin' | 'erp_ops',
): Promise<keyof typeof HOLDS_MORE | 'no-role' | null> {
  const [r] = await sql.unsafe(
    `select r.rolsuper as superuser,
            exists (select from pg_catalog.pg_auth_members m where m.member = r.oid) as member
       from pg_catalog.pg_roles r where r.rolname = $1::pg_catalog.name`,
    [role],
  );
  if (!r) return 'no-role';
  if (r.superuser) return 'superuser';
  return r.member ? 'member-of-role' : null;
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

/**
 * The statements that give `role` what `rows` say it lacks and take what it holds beyond (policies
 * aside), what is taken first: one for each object.
 */
function statementsOf(rows: Row[], to: 'erp_ops' | 'erp_admin' = 'erp_ops'): string[] {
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
    // What `erp_ops` itself gave on with a grant option goes along (`cascade`). What `erp_admin` gave
    // on may be a right of another role: then the statement fails and somebody looks at it.
    const [verb, role] = gives
      ? ['grant', `to ${to}`]
      : ['revoke', to === 'erp_ops' ? 'from erp_ops cascade' : 'from erp_admin'];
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
 * Locks the tables whose policies are to change, all in one statement, for at most `POLICY_LOCK_MS`
 * altogether (`lock_timeout` counts for each table, `statement_timeout` for all). Not got: the
 * statement fails and the caller's transaction or savepoint is undone. The tables alone, not their
 * partitions, which a policy of the parent does not touch.
 */
async function lockTables(tx: Tx, names: string[]): Promise<void> {
  if (names.length === 0) return;
  const tables = [...new Set(names)].sort((a, b) => lockPlace(a) - lockPlace(b));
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
}

/** Changes the policies of `rows`, their tables locked first (`lockTables`). */
async function changePolicies(tx: Tx, rows: Row[]): Promise<void> {
  await lockTables(
    tx,
    rows.map((row) => row.object),
  );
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

/**
 * Mends every right of `first` and what then still differs, of what `mends` takes (default: all);
 * answers what of that still differs, the policies among it.
 */
async function writeRights(
  tx: Tx,
  tenantSide: boolean,
  first: Row[],
  mends: (row: Row) => boolean = () => true,
): Promise<{ written: Row[]; left: Row[] }> {
  let rows = first.filter(mends);
  const written: Row[] = [];
  for (let round = 0; round < ROUNDS; round++) {
    const statements = statementsOf(rows);
    if (statements.length === 0) break;
    await run(tx, statements);
    written.push(...rows.filter((row) => row.kind !== 'policy'));
    rows = (await compare(tx, tenantSide)).filter(mends);
  }
  return { written, left: rows };
}

const differenceKey = (d: ReachDifference): string =>
  [d.kind, d.object, d.right, d.change].join('\0');

/**
 * While nothing may be given to `erp_ops`: takes from it what it holds beyond its measure. A table of a
 * new file comes with the rights of the default privileges, and what the file then took from
 * `erp_admin` would stay with a role the run itself calls unsafe. Answers what was taken and what no
 * revoke takes (a right through a membership, say).
 */
async function takeBeyond(tx: Tx, tenantSide: boolean): Promise<{ taken: Row[]; left: Row[] }> {
  const first = (await compare(tx, tenantSide)).filter(narrowsOps);
  if (first.length === 0) return { taken: [], left: [] };
  const { left: rest } = await writeRights(tx, tenantSide, first, narrowsOps);
  await changePolicies(
    tx,
    rest.filter((row) => row.kind === 'policy'),
  );
  const left = (await compare(tx, tenantSide)).filter(narrowsOps);
  const stays = new Set(left.map(differenceKey));
  return { taken: first.filter((row) => !stays.has(differenceKey(row))), left };
}

/** Whether a default privilege of `erp_migrator` names `erp_ops`: it gives with every new object. */
async function givenByDefault(sql: ISql): Promise<boolean> {
  const [row] = await sql.unsafe(
    `select exists (select from pg_catalog.pg_default_acl d, pg_catalog.aclexplode(d.defaclacl) a
                     where d.defaclrole = (select oid from pg_catalog.pg_roles
                                            where rolname = 'erp_migrator')
                       and a.grantee = (select oid from pg_catalog.pg_roles
                                         where rolname = 'erp_ops')) as given`,
  );
  return row?.given === true;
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

/** Runs `work` in a savepoint: what cannot be done now because something is in use is undone. */
async function attempt(tx: Tx, work: (sp: Tx) => Promise<void>): Promise<void> {
  try {
    await tx.savepoint(work);
  } catch (error) {
    if (!isBusy(error)) throw error;
  }
}

/**
 * Makes `erp_ops` equal inside the transaction of a migration file, after its SQL, so a run that
 * stops later leaves nothing unequal behind. `state` is the one the
 * transaction reads under the lock. Tried once: when a table of a policy is in use, or another
 * session changes the same catalog row, that part is undone (a savepoint) and left to the pass, for
 * a failure here would count as one of the file. While `erp_ops` is not safe, or `erp_admin` not
 * plain, nothing is given, and only what `erp_ops` holds beyond `erp_admin` is taken; a new database
 * gives PUBLIC the right to temporary objects until migration 0095, so there the role is not safe
 * before that file. Nothing at all happens while a role is missing, or while `erp_admin` lacks usage
 * on `tenant` or `tenant_fn`: then its rights are no measure, and the pass says so.
 *
 * In state B `erp_admin` loses what the file gave it by name and `erp_ops` gets it, and the list is
 * written anew: what the file took from `erp_ops` is gone from it, also when a later file fails.
 * `lost` is what `lostRights` answered in the same transaction before the file's SQL.
 */
export async function followInFile(
  tx: Tx,
  state: ReachState | null,
  lost: LostRights | null = null,
): Promise<void> {
  if (state === 'B') await followInStateB(tx, lost);
  const tenantSide = state === 'A';
  const rows = await compare(tx, tenantSide);
  if (rows.length === 0) return;
  const missing = await missingRoles(tx);
  if (missing.includes('erp_ops') || (tenantSide && missing.length > 0)) return;
  if (tenantSide && (await lostByAdmin(tx)).length > 0) return;
  const mends = (await reasonNotToGive(tx, tenantSide)) === null ? () => true : narrowsOps;
  let left = rows.filter(mends);
  await attempt(tx, async (sp) => {
    left = (await writeRights(sp, tenantSide, rows, mends)).left;
  });
  const policies = left.filter((row) => row.kind === 'policy');
  if (policies.length > 0) await attempt(tx, (sp) => changePolicies(sp, policies));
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
  /** The backend that took the lock of the run: on another one nothing is written (`LockLostError`). */
  lockHolder?: number;
}

export interface ReachPassResult {
  state: ReachState | null;
  /** The rights and policies that were changed; empty when nothing was written. */
  changed: ReachDifference[];
  /** Why something was left as it was, one line each. */
  warnings: string[];
  /** State B: what the pass did there, one line each. */
  notes?: string[];
}

async function passOnce(tx: Tx, lockHolder?: number): Promise<ReachPassResult> {
  if (lockHolder !== undefined) await requireLock(tx, lockHolder);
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

  const b = state === 'B' ? await passInStateB(tx) : { notes: [], warnings: [] };
  const reason = await reasonNotToGive(tx, tenantSide);
  if (reason) {
    const exists = !(await missingRoles(tx)).includes('erp_ops');
    const { taken, left } = exists ? await takeBeyond(tx, tenantSide) : { taken: [], left: [] };
    const more = left.length - LOST_LINES;
    return {
      state,
      changed: taken,
      notes: b.notes,
      warnings: [
        state === 'B'
          ? `${reason}, and it is the role that holds the rights in state B`
          : `${reason}: nothing was given to it`,
        ...left
          .slice(0, LOST_LINES)
          .map((row) => `${formatReachDifference(row)}, and this run cannot take it`),
        ...(more > 0 ? [`${more} more of that kind: pnpm db:ops-reach --check names all`] : []),
        ...(tenantSide && (await givenByDefault(tx))
          ? [
              'the default privileges erp_ops was given before stay, as far as erp_admin has them: a ' +
                'new table comes with them',
            ]
          : []),
        ...b.warnings,
      ],
    };
  }
  const { written, left } = await writeRights(tx, tenantSide, await compare(tx, tenantSide));
  const policies = left.filter((row) => row.kind === 'policy');
  await changePolicies(tx, policies);
  const still = policies.length > 0 ? await compare(tx, tenantSide) : left;
  const warnings = [
    ...b.warnings,
    ...still.map((row) => `${formatReachDifference(row)}, and this run cannot mend it`),
  ];
  if (state !== null) warnings.push(...(await plantedDefaults(tx)).map((l) => `${l}: ignored`));
  return { state, changed: [...written, ...policies], notes: b.notes, warnings };
}

/**
 * The end of every migrate run, of the generated phase and of the replay, on the migrator's
 * connection: `erp_ops` made equal to `erp_admin` (state A), its fixed list on the platform side,
 * and the database's own id written into the record. One transaction, all or nothing. A role that is
 * missing or not safe is given nothing, and what it holds beyond is taken: a warning, which names what
 * no revoke takes, and the run goes on. A table of a policy that stays in use: rolled back, a pause,
 * again; at the end a warning, and the next run does it. Throws `ReachBrokenError` when `erp_admin`
 * lacks usage on `tenant` or `tenant_fn`: nothing is touched.
 *
 * In state B: a role made anew is given the list again, what `erp_admin` got meanwhile goes to
 * `erp_ops`, the list takes in what is new (generated tables), and what `erp_ops` lacks of it is told
 * with the statement that would give it.
 */
export async function reachPass(
  sql: postgres.Sql,
  options: ReachPassOptions = {},
): Promise<ReachPassResult> {
  const { log = () => {}, tries = 20, pauseMs = 500, lockHolder } = options;
  const warn = options.warn ?? log;
  let result: ReachPassResult | undefined;
  for (let attempt = 1; !result; attempt++) {
    try {
      result = (await sql.begin((tx) => passOnce(tx, lockHolder))) as ReachPassResult;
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
    const taken = result.changed.filter(narrowsOps).length;
    log(`erp_ops: ${result.changed.length - taken} right(s) given, ${taken} taken`);
  }
  for (const line of result.notes ?? []) log(line);
  for (const line of result.warnings) warn(line);
  return result;
}

// ---------------------------------------------------------------------------------------------
// State B: what each role holds, and the list of the record

/** One right of a role on one object, named as in `ReachDifference`. */
interface Right {
  kind: 'schema' | 'table' | 'sequence' | 'function' | 'default';
  object: string;
  right: string;
  /** `on ...` of the grant; of a default privilege its schema (empty: every schema). */
  target: string;
}

/** A policy whole; `roles` as SQL writes them, empty for PUBLIC. */
interface Policy {
  table: string;
  name: string;
  command: string;
  permissive: boolean;
  roles: string[];
  using: string | null;
  check: string | null;
}

interface HeldRight extends Right {
  admin: boolean;
  ops: boolean;
  /** `erp_admin` keeps it in state B. */
  kept: boolean;
  /** `erp_ops` gets it when a file gave it to `erp_admin`. */
  moves: boolean;
}
interface HeldPolicy extends Policy {
  admin: boolean;
  ops: boolean;
}
interface Holdings {
  rights: HeldRight[];
  policies: HeldPolicy[];
}

/** `rights` of the record: everything `erp_ops` must hold in the tenant schemas in state B. */
interface ReachList {
  v: 1;
  /**
   * The oid of the table `staff_reach.record`: another one in a dump restored elsewhere, where a new
   * role may have the oid of the old one by chance. A copy of the database keeps it.
   */
  record: string;
  objects: { kind: Right['kind']; object: string; rights: string[] }[];
  defaults: { objects: string; schema: string; rights: string[] }[];
  policies: Policy[];
}

/** What `erp_ops` lacks of the list on objects that exist. */
export interface LostRights {
  rights: Right[];
  /** Each policy of the list that is gone, does not name `erp_ops`, or reads otherwise (`now`). */
  policies: { want: Policy; now: Policy | undefined }[];
}

// Rights in effect of both roles on every object of the tenant schemas, one row for each right that
// either holds. `erp_admin` keeps in state B (`kept`): `staff_reach.state()`, and the bookkeeping
// schema of a migrate run where the database has the platform side as well (the restore reads it
// there). To `erp_ops` never goes (`moves`) the right to create, anything else of `staff_reach`, or a
// default privilege for every schema, which would reach the platform side. A right on a column is a
// row only where the role does not hold it on the whole table.
export const HOLDINGS = `
  with ids as materialized (
    select (select oid from pg_catalog.pg_roles where rolname = 'erp_admin') as admin,
           (select oid from pg_catalog.pg_roles where rolname = 'erp_ops') as ops,
           (select oid from pg_catalog.pg_roles where rolname = 'erp_migrator') as migrator
  ),
  ns as materialized (
    select n.oid as id, n.nspname, n.nspname = 'staff_reach' as reach,
           pg_catalog.to_regnamespace('platform') is not null
             and 2 = (select count(*) from pg_catalog.pg_class c
                       where c.relnamespace = n.oid and c.relkind = 'r'
                         and c.relname in ('schema_migrations', 'online_steps')) as books
      from pg_catalog.pg_namespace n
     where n.nspname !~ '^pg_'
       and n.nspname not in ('information_schema', 'public', 'auth', 'staff', 'platform',
                             'platform_api')
  ),
  rel as materialized (
    select c.oid as id, c.relkind, ns.reach, ns.books,
           pg_catalog.format('%I.%I', ns.nspname, c.relname) as name
      from pg_catalog.pg_class c join ns on ns.id = c.relnamespace
     where c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
  ),
  rights as (
    select 'schema' as kind, pg_catalog.format('%I', ns.nspname) as object, v as "right",
           pg_catalog.format('%I', ns.nspname) as target,
           pg_catalog.has_schema_privilege(ids.admin, ns.id, v) as admin,
           pg_catalog.has_schema_privilege(ids.ops, ns.id, v) as ops,
           ns.books or (ns.reach and v = 'USAGE') as kept, v = 'USAGE' as moves
      from ids, ns, unnest(array['USAGE', 'CREATE']) v
    union all
    select 'table', rel.name, v, rel.name,
           pg_catalog.has_table_privilege(ids.admin, rel.id, v),
           pg_catalog.has_table_privilege(ids.ops, rel.id, v), rel.books, not rel.reach
      from ids, rel,
           unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES',
                        'TRIGGER']) v
     where rel.relkind <> 'S'
    union all
    select 'table', rel.name, pg_catalog.format('%s (%I)', v, a.attname), rel.name,
           pg_catalog.has_column_privilege(ids.admin, rel.id, a.attnum, v)
             and not pg_catalog.has_table_privilege(ids.admin, rel.id, v),
           pg_catalog.has_column_privilege(ids.ops, rel.id, a.attnum, v)
             and not pg_catalog.has_table_privilege(ids.ops, rel.id, v), rel.books, not rel.reach
      from ids, rel
           join pg_catalog.pg_attribute a on a.attrelid = rel.id and a.attnum > 0
                and not a.attisdropped and a.attacl is not null,
           unnest(array['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) v
     where rel.relkind <> 'S'
    union all
    select 'sequence', rel.name, v, rel.name,
           pg_catalog.has_sequence_privilege(ids.admin, rel.id, v),
           pg_catalog.has_sequence_privilege(ids.ops, rel.id, v), rel.books, not rel.reach
      from ids, rel, unnest(array['USAGE', 'SELECT', 'UPDATE']) v
     where rel.relkind = 'S'
    union all
    select 'function', p.oid::pg_catalog.regprocedure::pg_catalog.text, 'EXECUTE',
           p.oid::pg_catalog.regprocedure::pg_catalog.text,
           pg_catalog.has_function_privilege(ids.admin, p.oid, 'EXECUTE'),
           pg_catalog.has_function_privilege(ids.ops, p.oid, 'EXECUTE'),
           ns.books or (ns.reach and p.proname = 'state'), not ns.reach
      from ids, pg_catalog.pg_proc p join ns on ns.id = p.pronamespace
    union all
    select 'default',
           d.objects || case when d.schema = '' then '' else ' in schema ' || d.schema end,
           d.privilege_type, d.schema, bool_or(d.grantee = ids.admin), bool_or(d.grantee = ids.ops),
           d.books, d.schema <> '' and not d.reach
      from ids, (select a.grantee, a.privilege_type, x.defaclrole,
                        coalesce(pg_catalog.quote_ident(ns.nspname), '') as schema,
                        coalesce(ns.books, false) as books, coalesce(ns.reach, false) as reach,
                        case x.defaclobjtype when 'r' then 'tables' when 'S' then 'sequences'
                             when 'f' then 'functions' when 'T' then 'types' else 'schemas' end
                          as objects
                   from pg_catalog.pg_default_acl x left join ns on ns.id = x.defaclnamespace,
                        pg_catalog.aclexplode(x.defaclacl) a
                  where ns.id is not null or x.defaclnamespace = 0) d
     where d.defaclrole = ids.migrator and d.grantee in (ids.admin, ids.ops)
     group by d.objects, d.schema, d.privilege_type, d.books, d.reach
  )
  select kind, object, "right", target, coalesce(admin, false) as admin,
         coalesce(ops, false) as ops, kept, moves
    from rights where admin or ops
   order by 1, 2, 3`;

// The policies of the tenant schemas that name either role, and those of the names `$1`.
const POLICIES = `
  select pg_catalog.format('%I.%I', n.nspname, c.relname) as "table",
         pg_catalog.format('%I', p.polname) as name,
         case p.polcmd when 'r' then 'select' when 'a' then 'insert' when 'w' then 'update'
              when 'd' then 'delete' else 'all' end as command,
         p.polpermissive as permissive,
         array(select pg_catalog.format('%I', r.rolname) from pg_catalog.pg_roles r
                where r.oid = any (p.polroles)
                order by pg_catalog.array_position(p.polroles, r.oid)) as roles,
         pg_catalog.pg_get_expr(p.polqual, p.polrelid) as "using",
         pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid) as "check",
         coalesce(ids.admin = any (p.polroles), false) as admin,
         coalesce(ids.ops = any (p.polroles), false) as ops
    from (select (select oid from pg_catalog.pg_roles where rolname = 'erp_admin') as admin,
                 (select oid from pg_catalog.pg_roles where rolname = 'erp_ops') as ops) ids,
         pg_catalog.pg_policy p
         join pg_catalog.pg_class c on c.oid = p.polrelid
         join pg_catalog.pg_namespace n on n.oid = c.relnamespace
   where n.nspname !~ '^pg_'
     and n.nspname not in ('information_schema', 'public', 'auth', 'staff', 'platform',
                           'platform_api')
     and (ids.admin = any (p.polroles) or ids.ops = any (p.polroles)
          or pg_catalog.format('%I', p.polname) = any ($1::pg_catalog.text[]))
   order by 1, 2`;

async function holdings(tx: Tx, list?: ReachList | null): Promise<Holdings> {
  const rights = await tx.unsafe(HOLDINGS);
  const policies = await tx.unsafe(POLICIES, [(list?.policies ?? []).map((p) => p.name)]);
  return {
    rights: rights.map((r) => ({ ...r })) as unknown as HeldRight[],
    policies: policies.map((p) => ({ ...p })) as unknown as HeldPolicy[],
  };
}

/**
 * Runs `work` with `search_path` on the catalog alone, so that the names and expressions read from it
 * carry their schemas whatever the session or a file has set: the list is compared by them.
 */
async function onCatalogPath<T>(tx: Tx, work: () => Promise<T>): Promise<T> {
  const setPath = (path: unknown) =>
    tx.unsafe(`select pg_catalog.set_config('search_path', $1, true)`, [String(path)]);
  const [before] = await tx.unsafe(`select pg_catalog.current_setting('search_path') as path`);
  await setPath('pg_catalog');
  const result = await work();
  // After an error the transaction, or its savepoint, is undone and the setting with it.
  await setPath(before?.path);
  return result;
}

interface ReachRecord {
  list: ReachList;
  /** The oid `erp_ops` has now is not the one the rights were given to, or this is a restored dump. */
  remade: boolean;
  /** Whether the role exists. */
  role: boolean;
}

/** The record of a database in state B. */
async function readRecord(tx: Tx): Promise<ReachRecord> {
  const [row] = await tx.unsafe(
    `select r.rights::pg_catalog.text as rights, r.ops_oid::pg_catalog.text as ops_oid,
            'staff_reach.record'::pg_catalog.regclass::pg_catalog.oid::pg_catalog.text as record,
            (select oid::pg_catalog.text from pg_catalog.pg_roles where rolname = 'erp_ops') as now
       from staff_reach.record r`,
  );
  const list = JSON.parse(String(row?.rights)) as ReachList;
  if (list?.v !== 1) throw new Error('staff_reach.record holds a list of rights of another form');
  return {
    list,
    role: row?.now !== null,
    remade: row?.now !== null && (row?.now !== row?.ops_oid || row?.record !== list.record),
  };
}

const defaultObject = (objects: string, schema: string): string => `${objects} in schema ${schema}`;

/** The rights of the list, policies aside, one by one. */
const rightsOfList = (list: ReachList): Right[] => [
  ...list.objects.flatMap(({ kind, object, rights }) =>
    rights.map((right) => ({ kind, object, right, target: object })),
  ),
  ...list.defaults.flatMap(({ objects, schema, rights }) =>
    rights.map((right) => ({
      kind: 'default' as const,
      object: defaultObject(objects, schema),
      right,
      target: schema,
    })),
  ),
];

const keyOf = (r: Right): string => [r.kind, r.object, r.right].join('\0');
const samePlace = (a: Policy, b: Policy): boolean => a.table === b.table && a.name === b.name;
/** All of a policy but `erp_admin`, which comes and goes with the state. */
const definition = (p: Policy): string =>
  JSON.stringify([
    p.command,
    p.permissive,
    p.roles.filter((role) => role !== 'erp_admin').sort(),
    p.using,
    p.check,
  ]);

/** The list as the record keeps it: one entry for each object, in a fixed order. */
function listOf(record: string, rights: Right[], policies: Policy[]): ReachList {
  const groups = new Map<string, Right[]>();
  for (const right of [...rights].sort((a, b) => (keyOf(a) < keyOf(b) ? -1 : 1))) {
    const key = [right.kind, right.object].join('\0');
    groups.set(key, [...(groups.get(key) ?? []), right]);
  }
  const list: ReachList = { v: 1, record, objects: [], defaults: [], policies: [] };
  for (const group of groups.values()) {
    const { kind, object, target } = group[0] as Right;
    const names = group.map((r) => r.right);
    if (kind === 'default') {
      const objects = object.split(' ')[0] ?? '';
      list.defaults.push({ objects, schema: target, rights: names });
    } else list.objects.push({ kind, object, rights: names });
  }
  list.policies = policies
    .map(({ table, name, command, permissive, roles, using, check }) => ({
      table,
      name,
      command,
      permissive,
      roles: roles.filter((role) => role !== 'erp_admin'),
      using,
      check,
    }))
    .sort((a, b) => ([a.table, a.name].join('\0') < [b.table, b.name].join('\0') ? -1 : 1));
  return list;
}

/** What `erp_ops` holds of the kinds the list keeps. */
const listed = (held: Holdings): Right[] => held.rights.filter((r) => r.ops && (r.moves || r.kept));

/** Of `rights` those `role` does not hold (`everything`: all of them) on objects that exist. */
async function lacking(
  tx: Tx,
  role: 'erp_ops' | 'erp_admin',
  rights: Right[],
  everything = false,
): Promise<Right[]> {
  if (rights.length === 0) return [];
  const entries = rights.map((r, n) => {
    const [, verb, column] = /^(\w+)(?: \((.*)\))?$/s.exec(r.right) ?? [];
    return { n, kind: r.kind, object: r.target, verb, col: column ?? null };
  });
  const rows = await tx.unsafe(
    `with e as (
       select e.*, r.oid as role,
              case when e.kind in ('schema', 'default')
                   then pg_catalog.to_regnamespace(e.object)::pg_catalog.oid end as ns,
              case when e.kind = 'function'
                   then pg_catalog.to_regprocedure(e.object)::pg_catalog.oid end as fn,
              c.oid as rel, a.attnum
         from pg_catalog.jsonb_to_recordset($2::pg_catalog.text::pg_catalog.jsonb)
                as e(n pg_catalog.int4, kind pg_catalog.text, object pg_catalog.text,
                     verb pg_catalog.text, col pg_catalog.text)
              left join pg_catalog.pg_roles r on r.rolname = $1
              left join pg_catalog.pg_class c
                on e.kind in ('table', 'sequence') and c.oid = pg_catalog.to_regclass(e.object)
                   and (c.relkind = 'S') = (e.kind = 'sequence')
              left join pg_catalog.pg_attribute a
                on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
                   and pg_catalog.quote_ident(a.attname) = e.col
     )
     select e.n from e
      where case e.kind
              when 'default' then e.ns is not null
              when 'schema' then e.ns is not null
                and ($3 or pg_catalog.has_schema_privilege(e.role, e.ns, e.verb) is not true)
              when 'function' then e.fn is not null
                and ($3 or pg_catalog.has_function_privilege(e.role, e.fn, e.verb) is not true)
              when 'sequence' then e.rel is not null
                and ($3 or pg_catalog.has_sequence_privilege(e.role, e.rel, e.verb) is not true)
              else case when e.col is null then e.rel is not null
                          and ($3 or pg_catalog.has_table_privilege(e.role, e.rel, e.verb) is not true)
                        else e.attnum is not null
                          and ($3 or pg_catalog.has_column_privilege(e.role, e.rel, e.attnum, e.verb)
                                     is not true) end
            end
      order by e.n`,
    [role, JSON.stringify(entries), everything],
  );
  return rows.map((row) => rights[Number(row.n)] as Right);
}

/** Which of `tables` exist. */
async function existing(tx: Tx, tables: string[]): Promise<Set<string>> {
  if (tables.length === 0) return new Set();
  const rows = await tx.unsafe(
    `select t as name from unnest($1::pg_catalog.text[]) t where pg_catalog.to_regclass(t) is not null`,
    [tables],
  );
  return new Set(rows.map((row) => String(row.name)));
}

/** What `erp_ops` lacks of `list`; an entry whose object is gone is not lacking. */
async function lostOf(tx: Tx, list: ReachList, held: Holdings): Promise<LostRights> {
  const has = new Set(held.rights.filter((r) => r.ops).map(keyOf));
  const rights = await lacking(
    tx,
    'erp_ops',
    rightsOfList(list).filter((r) => !has.has(keyOf(r))),
  );
  const policies = list.policies
    .map((want) => ({ want, now: held.policies.find((p) => samePlace(p, want)) }))
    .filter(({ want, now }) => !now?.ops || definition(now) !== definition(want));
  const tables = await existing(
    tx,
    policies.map((p) => p.want.table),
  );
  return { rights, policies: policies.filter((p) => tables.has(p.want.table)) };
}

/** Before the SQL of a file: what `erp_ops` lacks already, which that file did not take. */
export function lostRights(tx: Tx): Promise<LostRights> {
  return onCatalogPath(tx, async () => {
    const { list } = await readRecord(tx);
    return lostOf(tx, list, await holdings(tx, list));
  });
}

/**
 * Writes the list anew when it changed: what `erp_ops` holds now, and what it had `lost` before (see
 * `lostRights`) and still lacks. Of a lost policy the entry of the list stays unless it changed since.
 */
async function writeList(tx: Tx, before: ReachList, lost: LostRights): Promise<void> {
  // What the role holds in effect is then more than it was granted, or it is gone and holds nothing:
  // the list, which is the truth, stays as it is until a run can read the role's grants again.
  if ((await holdsMore(tx, 'erp_ops')) !== null) return;
  const held = await holdings(tx, before);
  const has = new Set(held.rights.filter((r) => r.ops).map(keyOf));
  const still = await lacking(
    tx,
    'erp_ops',
    lost.rights.filter((r) => !has.has(keyOf(r))),
  );
  const tables = await existing(
    tx,
    lost.policies.map((p) => p.want.table),
  );
  const missed = lost.policies
    .filter(({ want, now }) => {
      const after = held.policies.find((p) => samePlace(p, want));
      const same = after && now ? definition(after) === definition(now) : after === now;
      return same && tables.has(want.table);
    })
    .map((p) => p.want);
  const policies = held.policies.filter((p) => p.ops && !missed.some((m) => samePlace(m, p)));
  const next = listOf(before.record, [...listed(held), ...still], [...policies, ...missed]);
  const flat = (list: ReachList) =>
    JSON.stringify([
      rightsOfList(list).map(keyOf).sort(),
      list.policies.map((p) => [p.table, p.name, definition(p)].join('\0')).sort(),
    ]);
  if (flat(next) === flat(before)) return;
  await tx.unsafe('update staff_reach.record set rights = $1::pg_catalog.text::pg_catalog.jsonb', [
    JSON.stringify(next),
  ]);
}

const asRows = (rights: Right[], change: ReachDifference['change']): Row[] =>
  rights.map((r) => ({ ...r, change, roles: null }));

/** `erp_admin` still holds it in state B, and may not. */
const strayRights = (held: Holdings): HeldRight[] => held.rights.filter((r) => r.admin && !r.kept);
const strayPolicies = (held: Holdings): HeldPolicy[] => held.policies.filter((p) => p.admin);

/**
 * Why no right moves from `erp_admin` to `erp_ops` in state B, or null. What a role holds through a
 * membership (`pg_read_all_data`, say) or as a superuser is a right in effect but no grant: of
 * `erp_admin` it would become a standing grant of `erp_ops` and an entry of its list, and no revoke
 * takes it; of `erp_ops` it hides what that role lacks. As in state A (`reasonNotToGive`).
 */
async function reasonNotToMove(sql: ISql): Promise<string | null> {
  const admin = await holdsMore(sql, 'erp_admin');
  // Without the role there is nothing to move.
  if (admin !== null && admin !== 'no-role') return `erp_admin ${HOLDS_MORE[admin]}`;
  const ops = await holdsMore(sql, 'erp_ops');
  if (ops === 'no-role') return 'the role erp_ops does not exist';
  return ops ? `erp_ops ${HOLDS_MORE[ops]}` : null;
}

/**
 * Takes from `erp_admin` what it may not hold in state B, policies aside, and gives `erp_ops` what of
 * it that role lacks. Answers what was taken. What stays (a right of PUBLIC) is for the caller.
 * Nothing is taken or given while either role holds more than its grants (`reasonNotToMove`): what a
 * file gave `erp_admin` by name stays with it until a run finds neither a member of a role.
 */
async function takeRights(tx: Tx): Promise<Right[]> {
  if ((await reasonNotToMove(tx)) !== null) return [];
  const taken = new Map<string, Right>();
  let last = '';
  for (let round = 0; round < ROUNDS; round++) {
    const strays = strayRights(await holdings(tx));
    const now = strays.map(keyOf).join('\n');
    if (now === last) {
      for (const right of strays) taken.delete(keyOf(right));
      break;
    }
    last = now;
    for (const right of strays) taken.set(keyOf(right), right);
    const given = asRows(
      strays.filter((r) => r.moves && !r.ops),
      'lacks',
    );
    await run(tx, statementsOf(given));
    await run(tx, statementsOf(asRows(strays, 'beyond'), 'erp_admin'));
  }
  return [...taken.values()];
}

/** Puts `erp_ops` in the place of `erp_admin` in `policies`; their tables are locked. */
async function takePolicies(tx: Tx, policies: HeldPolicy[]): Promise<void> {
  for (const p of policies) {
    const roles = [...p.roles.filter((r) => !['erp_admin', 'erp_ops'].includes(r)), 'erp_ops'];
    await tx.unsafe(`alter policy ${p.name} on ${p.table} to ${roles.join(', ')}`);
  }
}

const createPolicy = (p: Policy, roles: string[]): string =>
  `create policy ${p.name} on ${p.table} as ${p.permissive ? 'permissive' : 'restrictive'} ` +
  `for ${p.command} to ${roles.join(', ')}` +
  (p.using === null ? '' : ` using (${p.using})`) +
  (p.check === null ? '' : ` with check (${p.check})`);

/** The statements that make the policy `now` (undefined: gone) what the list says. */
function mendPolicy({ want, now }: LostRights['policies'][number], roles = want.roles): string[] {
  if (!now) return [createPolicy(want, roles)];
  const parts = (p: Policy) => [p.command, p.permissive, p.using === null, p.check === null].join();
  // `alter policy` changes neither the command nor the kind, and takes no expression away.
  if (parts(now) !== parts(want)) {
    return [`drop policy ${want.name} on ${want.table}`, createPolicy(want, roles)];
  }
  return [
    `alter policy ${want.name} on ${want.table} to ${roles.join(', ')}` +
      (want.using === null ? '' : ` using (${want.using})`) +
      (want.check === null ? '' : ` with check (${want.check})`),
  ];
}

/** Of the roles `names`, as SQL writes them, those that exist. */
async function knownRoles(tx: Tx, names: string[]): Promise<Set<string>> {
  const rows = await tx.unsafe(
    `select pg_catalog.format('%I', rolname) as name from pg_catalog.pg_roles
      where pg_catalog.format('%I', rolname) = any ($1::pg_catalog.text[])`,
    [names],
  );
  return new Set(rows.map((row) => String(row.name)));
}

/** Gives a role made anew the whole list and notes its oid. Answers how much it lacked. */
async function giveListAgain(tx: Tx, list: ReachList): Promise<number> {
  const lost = await lostOf(tx, list, await holdings(tx, list));
  await run(tx, statementsOf(asRows(lost.rights, 'lacks')));
  await lockTables(
    tx,
    lost.policies.map((p) => p.want.table),
  );
  const known = await knownRoles(
    tx,
    lost.policies.flatMap((p) => p.want.roles),
  );
  for (const policy of lost.policies) {
    const roles = policy.want.roles.filter((role) => known.has(role));
    for (const statement of mendPolicy(policy, roles)) await tx.unsafe(statement);
  }
  await tx.unsafe(
    `update staff_reach.record
        set ops_oid = (select oid from pg_catalog.pg_roles where rolname = 'erp_ops'),
            rights = pg_catalog.jsonb_set(rights, '{record}', pg_catalog.to_jsonb(
              'staff_reach.record'::pg_catalog.regclass::pg_catalog.oid::pg_catalog.text))`,
  );
  return lost.rights.length + lost.policies.length;
}

/** What lacks of the list, one line each, with the statement that would give it. */
function lostLines(lost: LostRights): string[] {
  const line = (what: string, statements: string[]) =>
    `erp_ops lacks what the list of its rights holds: ${what}; to give it: ${statements.join('; ')}`;
  const objects = new Map<string, Right[]>();
  for (const right of lost.rights) {
    const key = [right.kind, right.object].join('\0');
    objects.set(key, [...(objects.get(key) ?? []), right]);
  }
  return [
    ...[...objects.values()].map((rights) => {
      const { kind, object } = rights[0] as Right;
      const verbs = rights.map((r) => r.right).join(', ');
      return line(`${verbs} on ${kind} ${object}`, statementsOf(asRows(rights, 'lacks')));
    }),
    ...lost.policies.map((p) => line(`policy ${p.want.name} on ${p.want.table}`, mendPolicy(p))),
  ];
}

const strayLines = (held: Holdings): string[] => [
  ...strayRights(held).map((r) => `erp_admin still holds ${r.right} on ${r.kind} ${r.object}`),
  ...strayPolicies(held).map((p) => `erp_admin is still named in policy ${p.name} on ${p.table}`),
];

/**
 * How many lines a run writes about lost rights, and about rights it cannot take; `pnpm db:ops-reach
 * --check` writes them all.
 */
const LOST_LINES = 20;

/**
 * `followInFile` in state B; `ensureMetaTables` calls it too, after it gave `erp_ops` new objects.
 * `lost` is the answer of `lostRights` before the change.
 */
export async function followInStateB(tx: Tx, lost: LostRights | null): Promise<void> {
  await onCatalogPath(tx, async () => {
    const { list } = await readRecord(tx);
    await attempt(tx, async (sp) => {
      await takeRights(sp);
    });
    const policies = strayPolicies(await holdings(tx));
    if (policies.length > 0) {
      await attempt(tx, async (sp) => {
        await lockTables(
          sp,
          policies.map((p) => p.table),
        );
        await takePolicies(sp, policies);
      });
    }
    await writeList(tx, list, lost ?? { rights: [], policies: [] });
  });
}

/** The tenant side of `reachPass` in state B. */
function passInStateB(tx: Tx): Promise<{ notes: string[]; warnings: string[] }> {
  return onCatalogPath(tx, async () => {
    const notes: string[] = [];
    const { list, role, remade } = await readRecord(tx);
    // Without the role, or with one that may not have the list, everything stays as it is; the
    // caller says why.
    if (!role || (remade && (await unsafeRoleReason(tx, 'erp_ops', 'ops')))) {
      return { notes, warnings: strayLines(await holdings(tx)) };
    }
    if (remade) notes.push(givenAgain(await giveListAgain(tx, list)));
    const { list: before } = await readRecord(tx);
    const lost = await lostOf(tx, before, await holdings(tx, before));
    const taken = await takeRights(tx);
    const policies = strayPolicies(await holdings(tx));
    await lockTables(
      tx,
      policies.map((p) => p.table),
    );
    await takePolicies(tx, policies);
    await writeList(tx, before, lost);
    const moved = taken.length + policies.length;
    if (moved > 0)
      notes.push(`erp_admin: ${moved} right(s) taken, which are of erp_ops in state B`);
    const lines = lostLines(lost);
    const more = lines.length - LOST_LINES;
    const unmoved = await reasonNotToMove(tx);
    return {
      notes,
      warnings: [
        // One line for the cause, not one for each right the role holds through it.
        ...(unmoved
          ? [
              `${unmoved}, which are no grants: nothing was moved from erp_admin to erp_ops` +
                (unmoved.startsWith('erp_ops')
                  ? ', and the list of its rights stays as it is'
                  : '') +
                '; pnpm db:ops-reach --check names what erp_admin holds',
            ]
          : strayLines(await holdings(tx)).map((line) => `${line}, and this run cannot take it`)),
        ...lines.slice(0, LOST_LINES),
        ...(more > 0 ? [`erp_ops lacks ${more} more: pnpm db:ops-reach --check names all`] : []),
      ],
    };
  });
}

const givenAgain = (n: number): string =>
  `erp_ops was made anew: ${n} right(s) of its list given again`;

/** A run in state B cannot go on: the role that holds the rights is not there, or not safe. */
export class ReachStoppedError extends Error {
  constructor(why: string) {
    super(
      `${why}, and this database is in state B, where that role holds the rights: nothing was applied; ` +
        'follow docs/RUNBOOK.md, "The role erp_ops is lost in state B"',
    );
    this.name = 'ReachStoppedError';
  }
}

/**
 * Before anything of a run is applied to a database in state B: a role made anew (dropped and made
 * again, or a dump restored elsewhere) is given its list, so that the files narrow what it holds and
 * new tables reach it. With `pending` work a role that is missing, or made anew and not safe, stops
 * the run (`ReachStoppedError`): what a file takes from a role that holds nothing would be given back
 * later. Without pending work the pass at the end tells it. `lockHolder` as that of `reachPass`.
 */
export async function readyInStateB(
  sql: postgres.Sql,
  options: {
    pending: boolean;
    log?: (line: string) => void;
    tries?: number;
    pauseMs?: number;
    lockHolder?: number;
  },
): Promise<void> {
  const { pending, log = () => {}, tries = 20, pauseMs = 500, lockHolder } = options;
  for (let attempt = 1; ; attempt++) {
    try {
      const line = (await sql.begin(async (tx) => {
        if (lockHolder !== undefined) await requireLock(tx, lockHolder);
        if ((await lockReach(tx)) !== 'B') return null;
        const { list, role, remade } = await onCatalogPath(tx, () => readRecord(tx));
        if (role && !remade) return null;
        const reason = role ? await unsafeRoleReason(tx, 'erp_ops', 'ops') : null;
        if (!role || reason) {
          if (!pending) return null;
          throw new ReachStoppedError(
            role
              ? `the role erp_ops was made anew and is not a safe role (${reason})`
              : 'the role erp_ops does not exist',
          );
        }
        await tx.unsafe(`set local lock_timeout = '1s'`);
        return givenAgain(await onCatalogPath(tx, () => giveListAgain(tx, list)));
      })) as string | null;
      if (line) log(line);
      return;
    } catch (error) {
      if (!isBusy(error)) throw error;
      if (attempt < tries) await sleep(pauseMs);
      else if (pending) throw error;
      else return;
    }
  }
}

/**
 * Before the first file of a run in a database in state A: `ReachBrokenError` when `erp_admin` lacks
 * usage on `tenant` or `tenant_fn`. Its rights are no measure then, so nothing would be taken from
 * `erp_ops` after a file (`followInFile`), and a table the file makes and narrows would keep for
 * `erp_ops` what the default privileges gave. `lockHolder` as that of `reachPass`.
 */
export async function readyInStateA(sql: postgres.Sql, lockHolder?: number): Promise<void> {
  await sql.begin(async (tx) => {
    if (lockHolder !== undefined) await requireLock(tx, lockHolder);
    if ((await readState(tx, false)) !== 'A') return;
    const lost = (await missingRoles(tx)).includes('erp_admin') ? [] : await lostByAdmin(tx);
    if (lost.length > 0) throw new ReachBrokenError(lost, 'files');
  });
}

/** A right a file names: what a `revoke` or a `grant` of its text is about. */
export interface NamedRight {
  /** `relation`: a table or a sequence, whichever the name leads to. */
  kind: 'relation' | 'schema' | 'function';
  object: string;
  /** The verb, with its column as SQL writes it when it is one of a column. */
  right: string;
}

const TABLE_RIGHTS = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'];
const COLUMN_RIGHTS = ['SELECT', 'INSERT', 'UPDATE', 'REFERENCES'];
const SEQUENCE_RIGHTS = ['USAGE', 'SELECT', 'UPDATE'];

/** The columns `texts`, as a file writes them, in the form the catalog has (`position` is `"position"`). */
async function columnsAsSql(tx: Tx, texts: string[]): Promise<Map<string, string>> {
  const rows = await tx.unsafe(
    `select t as text, pg_catalog.quote_ident((pg_catalog.parse_ident(t))[1]) as name
       from unnest($1::pg_catalog.text[]) t`,
    [[...new Set(texts)]],
  );
  return new Map(rows.map((row) => [String(row.text), String(row.name)]));
}

/**
 * Which of `functions` do not lead to a function although one of that name exists: their text has the
 * names of the arguments, say, or a type of another schema. In a savepoint each, for PostgreSQL answers
 * some of them with an error.
 */
async function unfoundFunctions(tx: Tx, functions: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  for (const text of new Set(functions)) {
    const resolves = await tx
      .savepoint(async (sp) => {
        const [row] = await sp.unsafe('select pg_catalog.to_regprocedure($1) is not null as ok', [
          text,
        ]);
        return row?.ok === true;
      })
      .catch((error: unknown) => {
        if (/^(?:42|22)/.test(codeOf(error))) return false;
        throw error;
      });
    if (resolves) continue;
    const [row] = await tx.unsafe(
      `select exists (select from pg_catalog.pg_proc p
                        join pg_catalog.pg_namespace n on n.oid = p.pronamespace
                       where array[n.nspname, p.proname]::pg_catalog.text[]
                             = pg_catalog.parse_ident($1)) as named`,
      [text.slice(0, text.indexOf('(')).trim()],
    );
    if (row?.named === true) out.add(text);
  }
  return out;
}

/**
 * Which of `named` `erp_ops` holds in effect, as their places in the list, and of which that could not
 * be asked (`unfound`, as `unfoundFunctions`). One whose object is gone is neither.
 */
export function heldByOps(
  sql: postgres.Sql,
  named: readonly NamedRight[],
): Promise<{ held: Set<number>; unfound: Set<number> }> {
  const columnOf = (right: string) => /^\w+ \((.*)\)$/s.exec(right)?.[1];
  return sql.begin('read only', (tx) =>
    onCatalogPath(tx, async () => {
      const columns = await columnsAsSql(
        tx,
        named.flatMap((one) => columnOf(one.right) ?? []),
      );
      const astray = await unfoundFunctions(
        tx,
        named.filter((one) => one.kind === 'function').map((one) => one.object),
      );
      const unfound = new Set<number>();
      const rights: (Right & { n: number })[] = named.flatMap((one, n) => {
        if (one.kind === 'function' && astray.has(one.object)) {
          unfound.add(n);
          return [];
        }
        const verb = /^\w+/.exec(one.right)?.[0];
        const column = columnOf(one.right);
        const as = (kind: Right['kind'], verbs: string[]) => {
          const right = `${verb}${column === undefined ? '' : ` (${columns.get(column)})`}`;
          const { object } = one;
          return verbs.some((v) => v === verb) ? [{ n, kind, object, target: object, right }] : [];
        };
        if (one.kind === 'schema') return as('schema', ['USAGE', 'CREATE']);
        if (one.kind === 'function') return as('function', ['EXECUTE']);
        if (column !== undefined) return as('table', COLUMN_RIGHTS);
        return [...as('table', TABLE_RIGHTS), ...as('sequence', SEQUENCE_RIGHTS)];
      });
      const there = await lacking(tx, 'erp_ops', rights, true);
      const lacks = new Set(await lacking(tx, 'erp_ops', rights));
      const held = there.filter((r) => !lacks.has(r)) as (Right & { n: number })[];
      return { held: new Set(held.map((r) => r.n)), unfound };
    }),
  ) as Promise<{ held: Set<number>; unfound: Set<number> }>;
}

/** Whether the list of the record holds the reading of the bookkeeping schema `schema`. */
export async function listHoldsBooks(tx: Tx, schema: string): Promise<boolean> {
  const { list } = await readRecord(tx);
  const holds = (kind: Right['kind'], object: string) =>
    list.objects.some((o) => o.kind === kind && o.object === object);
  return (
    holds('schema', schema) &&
    holds('table', `${schema}.schema_migrations`) &&
    holds('table', `${schema}.online_steps`)
  );
}

/** What is wrong with the rights in a database in state B. */
export interface StateBProblems {
  /** What `erp_admin` still holds. */
  admin: string[];
  /** What `erp_ops` lacks of its list, with the statement that would give it. */
  lost: string[];
  /** What `erp_ops` holds or lacks beside its fixed list on the platform side. */
  platform: string[];
}

/** Reads, as the migrator and in one snapshot, what is wrong in a database in state B. */
export async function stateBProblems(sql: postgres.Sql): Promise<StateBProblems> {
  return (await sql.begin('isolation level repeatable read read only', (tx) =>
    onCatalogPath(tx, async () => {
      const { list, role, remade } = await readRecord(tx);
      const held = await holdings(tx, list);
      const lost = lostLines(await lostOf(tx, list, held));
      if (!role) lost.unshift('the role erp_ops does not exist');
      else if (remade)
        lost.unshift('the role erp_ops was made anew: the next migrate gives it its list');
      const admin = await holdsMore(tx, 'erp_admin');
      return {
        admin: [
          // The cause of what follows: no run takes a right it holds that way.
          ...(admin !== null && admin !== 'no-role'
            ? [`erp_admin ${HOLDS_MORE[admin]}, which no run takes`]
            : []),
          ...strayLines(held),
        ],
        lost,
        platform: role ? (await compare(tx, false)).map(formatReachDifference) : [],
      };
    }),
  )) as StateBProblems;
}

/** Why `erp_ops` may not hold the rights of a database in state B, or null: a run there fails. */
export async function unsafeInStateB(sql: ISql): Promise<string | null> {
  return reasonNotToGive(sql, false);
}

// ---------------------------------------------------------------------------------------------
// The change of the state

/** The state was not changed, and nothing else was. */
export class ReachRefusedError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'ReachRefusedError';
  }
}

export interface ChangeStateOptions {
  /** Takes each line; default: none is written. */
  log?: (line: string) => void;
  /** How long the change is tried while something it needs is in use; default a minute. */
  forMs?: number;
  /** The pause between two tries, in milliseconds. */
  pauseMs?: number;
}

export interface ChangedState {
  /** The state the database is in now. */
  state: ReachState;
  /** False: it was in that state already, and nothing changed. */
  changed: boolean;
  /**
   * The roles that manage `erp_ops` (`roleAdministrators`): each can still make itself a full member
   * or set the password. Empty where nothing changed and after `giveBack`.
   */
  administrators: string[];
}

/** What `rehearseFlip` found: what `flipToOps` would do in a database, without doing it. */
export interface FlipRehearsal {
  /** The state the database is in, and stays in. */
  state: ReachState;
  /** Why the flip would refuse, or null. */
  refusal: string | null;
  /** What `erp_admin` would lose: each right, and each policy that would name `erp_ops` in its place. */
  goes: { kind: string; object: string; right: string }[];
  /** What `erp_admin` would keep although it may not, one line each: the flip then refuses. */
  stays: string[];
  /** As that of `ChangedState`. */
  administrators: string[];
}

/** Ends the transaction of a rehearsal, so that nothing of it stays. */
class Rehearsed extends Error {}

/** The first of `names`, and how many more there are. */
const someOf = (names: string[]): string =>
  names.slice(0, 5).join('; ') + (names.length > 5 ? `; and ${names.length - 5} more` : '');

/**
 * One change of the state of the database of `sql`, a connection of its own of the migrator
 * (`connect` of migrate.ts): under the lock of a migrate run, so that no file and no generated table
 * is half made beside it, and in one transaction that begins as every other that writes rights.
 * While a table or a catalog row it needs is in use it is undone, waits and begins again.
 */
async function changeState(
  sql: postgres.Sql,
  databaseId: string,
  options: ChangeStateOptions,
  to: ReachState,
  work: (tx: Tx) => Promise<{ administrators: string[]; notes?: string[] }>,
): Promise<ChangedState> {
  const { log = () => {}, forMs = 60_000, pauseMs = 500 } = options;
  /** What the change told, written once it is committed. */
  let notes: string[] = [];
  const once = async (tx: Tx, lockHolder: number): Promise<ChangedState> => {
    notes = [];
    await requireLock(tx, lockHolder);
    const state = await lockReach(tx);
    if (state === null) {
      throw new ReachRefusedError(
        'this database has no record of a state (staff_reach.record): migrate it first',
      );
    }
    const own = await ownDatabaseId(tx);
    if (own !== databaseId) {
      // Its text is shown only where it can be an id.
      const says = own === null ? 'none yet' : /^\w{1,63}$/.test(own) ? own : '(unnamed)';
      throw new ReachRefusedError(
        `this database says it is ${says}, not ${databaseId}: nothing was changed`,
      );
    }
    if (state === to) return { state, changed: false, administrators: [] };
    await tx.unsafe(`set local lock_timeout = '1s'`);
    const done = await onCatalogPath(tx, () => work(tx));
    notes = done.notes ?? [];
    return { state: to, changed: true, administrators: done.administrators };
  };
  return withTryLock(
    sql,
    'erp:migrate:meta',
    async (lockHolder) => {
      const started = Date.now();
      for (;;) {
        try {
          const changed = (await sql.begin((tx) => once(tx, lockHolder))) as ChangedState;
          for (const line of notes) log(line);
          return changed;
        } catch (error) {
          if (!isBusy(error)) throw error;
          if (Date.now() - started + pauseMs > forMs) {
            const seconds = Math.round((Date.now() - started) / 1000);
            throw new ReachRefusedError(
              `something it needs stayed in use for ${seconds} s (${(error as Error).message}): ` +
                'nothing was changed; try again when no long transaction runs',
            );
          }
          await sleep(pauseMs);
        }
      }
    },
    undefined,
    () => log('a migrate run holds the lock of this database; waiting for it'),
  );
}

/** Why `erp_admin` cannot lose its rights to `erp_ops` in a database in state A, or null. */
async function reasonNotToFlip(tx: Tx): Promise<string | null> {
  const [missing] = await missingRoles(tx);
  if (missing) return `the role ${missing} does not exist`;
  const plain = await plainRoleProblem(tx, 'erp_ops');
  if (plain) return `erp_ops is not a plain role (${plain})`;
  const unsafe = await unsafeRoleReason(tx, 'erp_ops', 'ops');
  if (unsafe) return `erp_ops is not a safe role (${unsafe})`;
  // What it holds through a membership has no entry that a revoke could remove.
  const admin = await plainRoleProblem(tx, 'erp_admin');
  if (admin) return `erp_admin is not a plain role (${admin})`;
  // A state A that is broken (`ReachBrokenError`): two roles that both lack it would count as equal,
  // the list would lack it for good, and `giveBack` refuses to lead back from there.
  const lost = await lostByAdmin(tx);
  if (lost.length > 0) {
    return `erp_admin has no usage on schema ${lost.join(', ')}, and its rights are the truth in state A`;
  }
  const differences = (await compare(tx, true)).map(formatReachDifference);
  return differences.length === 0
    ? null
    : `erp_ops does not hold what erp_admin holds (${someOf(differences)}): run pnpm db:migrate first`;
}

/**
 * Runs `work`, which changes rights. An object that is not the migrator's (another owner made it) ends
 * it with an error of PostgreSQL that names the object: a refusal like any other.
 */
async function asMigrator<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (codeOf(error) !== '42501') throw error;
    throw new ReachRefusedError(
      `erp_migrator may not change a right it has to (${(error as Error).message}): nothing was changed`,
    );
  }
}

/** What `flipToOps` does in its transaction; `told` hears what goes before anything is refused. */
async function flip(
  tx: Tx,
  databaseId: string,
  told?: (found: Pick<FlipRehearsal, 'goes' | 'stays' | 'administrators'>) => void,
): Promise<{ administrators: string[] }> {
  const reason = await reasonNotToFlip(tx);
  if (reason) throw new ReachRefusedError(`${reason}: nothing was changed`);
  const administrators = await roleAdministrators(tx, 'erp_ops');
  const before = await holdings(tx);
  const policies = strayPolicies(before);
  await lockTables(
    tx,
    policies.map((p) => p.table),
  );
  await asMigrator(async () => {
    await takeRights(tx);
    await takePolicies(tx, policies);
  });
  const held = await holdings(tx);
  const left = strayLines(held);
  if (told) {
    const stays = new Set(strayRights(held).map(keyOf));
    told({
      goes: [
        ...strayRights(before)
          .filter((r) => !stays.has(keyOf(r)))
          .map(({ kind, object, right }) => ({ kind, object, right })),
        ...policies.map((p) => ({ kind: 'policy', object: p.table, right: p.name })),
      ],
      stays: left,
      administrators,
    });
  }
  if (left.length > 0) {
    throw new ReachRefusedError(`${someOf(left)}, which no revoke takes: nothing was changed`);
  }
  const [record] = await tx.unsafe(
    `select 'staff_reach.record'::pg_catalog.regclass::pg_catalog.oid::pg_catalog.text as oid`,
  );
  const list = listOf(
    String(record?.oid),
    listed(held),
    held.policies.filter((p) => p.ops),
  );
  await tx.unsafe(
    `update staff_reach.record
        set state = 'B', since = pg_catalog.now(), database_id = $1,
            rights = $2::pg_catalog.text::pg_catalog.jsonb,
            ops_oid = (select oid from pg_catalog.pg_roles where rolname = 'erp_ops')`,
    [databaseId, JSON.stringify(list)],
  );
  return { administrators };
}

/**
 * State A to state B: `erp_ops` keeps what it holds, which becomes the list of the record, and
 * `erp_admin` loses everything in the tenant schemas but `staff_reach.state()` and, where the
 * database has the platform side as well, the bookkeeping of the migrate runs. Refuses with
 * `ReachRefusedError`, nothing changed, when `erp_ops` is not a safe role or not complete, when
 * `erp_admin` is not a plain role, lacks usage on `tenant` or `tenant_fn` (a broken state A, which
 * `giveBack` could not restore) or would keep a right (one of PUBLIC, say), when the database is
 * another than `databaseId`, or when a table of a policy stays in use for a minute.
 */
export function flipToOps(
  sql: postgres.Sql,
  databaseId: string,
  options: ChangeStateOptions = {},
): Promise<ChangedState> {
  return changeState(sql, databaseId, options, 'B', (tx) => flip(tx, databaseId));
}

/**
 * The transaction of `flipToOps`, run as it is and undone: what would go, what would stay although it
 * may not (a right of PUBLIC, say), and why the flip would refuse. Nothing of it is written; the tables
 * of the policies are locked for as long as it runs, as by the flip itself.
 */
export async function rehearseFlip(
  sql: postgres.Sql,
  databaseId: string,
  options: ChangeStateOptions = {},
): Promise<FlipRehearsal> {
  const found: FlipRehearsal = {
    state: 'A',
    refusal: null,
    goes: [],
    stays: [],
    administrators: [],
  };
  try {
    const { state } = await changeState(sql, databaseId, options, 'B', async (tx) => {
      await flip(tx, databaseId, (told) => Object.assign(found, told));
      throw new Rehearsed();
    });
    found.state = state;
  } catch (error) {
    if (error instanceof ReachRefusedError) found.refusal = error.message;
    else if (!(error instanceof Rehearsed)) throw error;
  }
  return found;
}

/**
 * State B to state A: `erp_admin` gets every right of the list whose object exists and what `erp_ops`
 * holds beyond it now (generated tables; the list alone while `erp_ops` is a member of a role, which
 * `log` is told); `erp_ops` keeps what it holds, and may have lost anything or be gone. Refuses with
 * `ReachRefusedError`, nothing changed, when `erp_admin` would not hold all of it, usage on `tenant`
 * first of all, when the database is another than `databaseId`, or when a table of a policy stays in
 * use for a minute.
 */
export function giveBack(
  sql: postgres.Sql,
  databaseId: string,
  options: ChangeStateOptions = {},
): Promise<ChangedState> {
  return changeState(sql, databaseId, options, 'A', async (tx) => {
    const problem = await plainRoleProblem(tx, 'erp_admin');
    if (problem === 'no-role') {
      throw new ReachRefusedError('the role erp_admin does not exist: nothing was changed');
    }
    const { list } = await readRecord(tx);
    const held = await holdings(tx, list);
    // What `erp_ops` holds through a membership is no grant: beyond the list `erp_admin` gets only
    // what an `erp_ops` holds whose rights in effect are its grants.
    const ops = await holdsMore(tx, 'erp_ops');
    const notes =
      ops !== null && ops !== 'no-role'
        ? [
            `erp_ops ${HOLDS_MORE[ops]}, which are no grants: erp_admin gets the list alone, not ` +
              'what erp_ops holds beyond it',
          ]
        : [];
    const beyond = ops === null ? listed(held) : [];
    const wanted = new Map([...rightsOfList(list), ...beyond].map((r) => [keyOf(r), r]));
    // What a role with powers holds in effect may go with them: it gets each right by name.
    const rights = await lacking(tx, 'erp_admin', [...wanted.values()], problem !== null);

    const places = [
      ...list.policies,
      ...held.policies.filter((p) => p.ops && !list.policies.some((l) => samePlace(l, p))),
    ];
    const tables = await existing(
      tx,
      places.map((p) => p.table),
    );
    const policies = places
      .map((want) => ({ want, now: held.policies.find((p) => samePlace(p, want)) }))
      // One that names nobody holds for PUBLIC, so for `erp_admin` too.
      .filter(({ want, now }) => tables.has(want.table) && !now?.admin && now?.roles.length !== 0);
    await lockTables(
      tx,
      policies.map((p) => p.want.table),
    );
    await asMigrator(() => run(tx, statementsOf(asRows(rights, 'lacks'), 'erp_admin')));
    const known = await knownRoles(
      tx,
      policies.flatMap((p) => p.want.roles),
    );
    for (const { want, now } of policies) {
      const statement = now
        ? `alter policy ${now.name} on ${now.table} to ${[...now.roles, 'erp_admin'].join(', ')}`
        : createPolicy(want, [...want.roles.filter((role) => known.has(role)), 'erp_admin']);
      await asMigrator(() => tx.unsafe(statement));
    }

    const lost = await lostByAdmin(tx);
    if (lost.length > 0) {
      throw new ReachRefusedError(
        `erp_admin would have no usage on schema ${lost.join(', ')}: nothing was changed`,
      );
    }
    const has = new Set((await holdings(tx)).rights.filter((r) => r.admin).map(keyOf));
    const left = (await lacking(tx, 'erp_admin', [...wanted.values()])).filter(
      (r) => !has.has(keyOf(r)),
    );
    if (left.length > 0) {
      const names = left.map((r) => `${r.right} on ${r.kind} ${r.object}`);
      throw new ReachRefusedError(
        `erp_admin could not be given ${someOf(names)}: nothing was changed`,
      );
    }
    await tx.unsafe(
      `update staff_reach.record
          set state = 'A', since = pg_catalog.now(), rights = null, ops_oid = null, database_id = $1`,
      [databaseId],
    );
    return { administrators: [], notes };
  });
}

/** Whether `OPS_REACH_GATE` lets a migrate run flip a local database by itself (`flipsByItself`). */
export function reachGate(
  env: Record<string, string | undefined> = process.env,
): 'open' | 'closed' {
  return env.OPS_REACH_GATE === 'open' ? 'open' : 'closed';
}

/** The state of the database of `sql` as the migrator reads it, or null without a record. */
export function reachState(sql: ISql): Promise<ReachState | null> {
  return readState(sql, false);
}

/**
 * `<target> <database id>: A`, a line of `pnpm db:ops-reach --state` and of the end of a migrate;
 * `: B (rights lost)` when `erp_ops` lacks something of its list there.
 */
export function formatReachState(
  target: string,
  databaseId: string,
  state: ReachState | null,
  lost = false,
): string {
  return `${target} ${databaseId}: ${state ?? 'no record'}${lost ? ' (rights lost)' : ''}`;
}
