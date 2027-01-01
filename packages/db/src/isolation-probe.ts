// probeIsolation (docs/design/part-11.md 2.22 and 4.2): reads the catalog of each tenant
// database and probes it with live reads, and says which rule of docs/contracts/tenancy.md §1
// and §2 is broken where. It only reads: every transaction is read only, every tenant setting
// is local to its transaction, and a live read only asks whether a row exists, never for one.
import type { DbRole } from './contract.ts';
import type { Env } from './env.ts';
import { DATABASE_ROLES, type DatabaseRole } from './hosts/database-roles.ts';
import { newId } from './id.ts';
import { forgetReach, reachRole, staffDatabaseIds, unreachedReason } from './reach.ts';
import { tenantDatabaseIds } from './registry.ts';
import { openTenantPool, type Sql, tenantStatement } from './tenant-db.ts';

export type IsolationDefectCode =
  | 'not_table'
  | 'rls_off'
  | 'rls_not_forced'
  | 'policy_count'
  | 'policy_text'
  | 'first_key'
  | 'role_attribute'
  | 'role_owns'
  | 'client_privilege'
  | 'rows_visible';

export interface IsolationDefect {
  code: IsolationDefectCode;
  relation?: string;
  role?: string;
  detail: string;
}

export interface IsolationReport {
  ok: boolean;
  checkedAt: string;
  durationMs: number;
  databases: { id: string; relations: number; defects: IsolationDefect[] }[];
  /**
   * The databases that were not probed: this process does not reach them (`reason` is one of
   * `ReachWhy`; another host may) or they could not be opened (the code of the error). Never a
   * defect, and `ok` is false while there is one. The probe always answers the list; it is optional
   * for a stand-in of a test.
   */
  unreached?: { id: string; reason: string }[];
}

export interface IsolationProbeOptions {
  /**
   * The role the probe connects as; default the one each database is reached by (`tenantReach`): as
   * `erp_admin` it would see nothing in a database in state B and find nothing there.
   */
  role?: DbRole;
  /**
   * The tenant databases to probe; default `staffDatabaseIds`, and with a `role` every one that
   * role reaches: the environment's and the registry's with a credential of it
   * (`tenantDatabaseIds`).
   */
  databaseIds?: string[];
  /** The schemas whose relations are examined; default every `tenant*` schema but `tenant_fn`. */
  schemas?: string[];
  /** The connection variables, as `tenantPool` takes them; default the process environment. */
  env?: Env;
  /** The app roles checked against §1.1; default every `erp_*` role but `erp_migrator`. */
  appRoles?: string[];
  /**
   * The roles compared with a line of their own instead of §1.1: they must have exactly the
   * attributes and memberships it names, no more and no less, and own nothing. Default: the lines
   * of `DATABASE_ROLES` that are no app role's, so `erp_backup`. Every other `erp_*` role, the owner
   * role of a hosted project too, stays under §1.1.
   */
  roleLines?: readonly RoleLine[];
  /** The role checked against §1.5; default `erp_client`. */
  clientRole?: string;
}

export type RoleLine = Pick<DatabaseRole, 'name' | 'bypassRls' | 'memberOf'>;

/** `erp_backup`, which reads every tenant's rows for the nightly copy. */
const ROLE_LINES: readonly RoleLine[] = DATABASE_ROLES.filter(
  (role) => role.bypassRls || role.memberOf.length > 0,
);

const ROLES: readonly DbRole[] = ['admin', 'client', 'ops', 'migrator'];
// tenancy §2.2; PostgreSQL prints it with extra brackets and `::text`, so compare without them
// (as packages/db/test/contract/rls-catalog.test.ts does).
const POLICY = `tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid`;
const plain = (sql: unknown): string =>
  String(sql)
    .toLowerCase()
    .replace(/::text|[\s()]/g, '');
const KIND_NAMES: Record<string, string> = {
  v: 'a view',
  m: 'a materialized view',
  f: 'a foreign table',
};
// Kinds whose rows a live read may reach (a foreign table would reach another server).
const READ_KINDS = new Set(['r', 'p', 'v', 'm']);

// Lists are passed as JSON text: the pools send a string for a json parameter as it is.
const SCHEMAS = `
  select nspname::text as name from pg_namespace
   where left(nspname, 6) = 'tenant' and nspname <> 'tenant_fn' order by 1`;
const RELATIONS = `
  select n.nspname::text as schema, c.relname::text as name, c.relkind::text as kind,
         format('%I.%I', n.nspname, c.relname) as quoted,
         c.relrowsecurity as rls, c.relforcerowsecurity as forced,
         (select a.attname::text || ' ' || format_type(a.atttypid, a.atttypmod)
            from pg_index i
            join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
           where i.indrelid = c.oid and i.indisprimary) as first_key,
         coalesce((select json_agg(json_build_object(
                     'name', p.polname, 'cmd', p.polcmd, 'permissive', p.polpermissive,
                     'roles', p.polroles::oid[]::text,
                     'using', pg_get_expr(p.polqual, p.polrelid),
                     'check', pg_get_expr(p.polwithcheck, p.polrelid)) order by p.polname)
                     from pg_policy p where p.polrelid = c.oid), '[]'::json) as policies,
         has_schema_privilege(current_user, n.oid, 'USAGE')
           and has_table_privilege(current_user, c.oid, 'SELECT') as readable
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname in (select json_array_elements_text($1::json))
     and c.relkind in ('r', 'p', 'v', 'm', 'f')
   order by 1, 2`;
const APP_ROLES = `
  select rolname::text as name from pg_roles
   where rolname ~ '^erp_' and rolname <> 'erp_migrator' order by 1`;
const ROLE_FACTS = `
  select r.rolname::text as name,
         r.rolsuper as superuser, r.rolbypassrls as bypassrls, r.rolcreaterole as createrole,
         r.rolcreatedb as createdb, r.rolreplication as replication,
         has_database_privilege(r.oid, current_database(), 'CREATE') as create_database,
         coalesce((select json_agg(g.rolname::text order by g.rolname)
                     from pg_auth_members m join pg_roles g on g.oid = m.roleid
                    where m.member = r.oid), '[]'::json) as member_of,
         coalesce((select json_agg(o.name order by o.name) from (
             select format('%I.%I', n.nspname, c.relname) as name
               from pg_class c join pg_namespace n on n.oid = c.relnamespace
              where c.relowner = r.oid
             union all
             select format('%I.%I', n.nspname, p.proname)
               from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where p.proowner = r.oid
             union all
             select format('schema %I', n.nspname) from pg_namespace n where n.nspowner = r.oid
           ) o), '[]'::json) as owned
    from pg_roles r
   where r.rolname in (select json_array_elements_text($1::json))
   order by 1`;
// Everything granted to the client role or to PUBLIC outside the system schemas, defaults
// included: the query of packages/db/test/contract/client-role.test.ts, one row per grant.
const CLIENT_GRANTS = `
  with me as (select array[0::oid, oid] as ids from pg_roles where rolname = $1),
       ns as (select oid, nspname::text as name from pg_namespace
               where nspname !~ '^(pg_catalog|information_schema|pg_toast|pg_temp)')
  select 'schema' as kind, ns.name as schema, ns.name as object,
         a.privilege_type::text as privilege, a.grantee = 0 as to_public
    from me, ns join pg_namespace n on n.oid = ns.oid,
         aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a
   where a.grantee = any(me.ids)
  union select 'relation', ns.name, ns.name || '.' || c.relname, a.privilege_type, a.grantee = 0
    from me, pg_class c join ns on ns.oid = c.relnamespace,
         aclexplode(coalesce(c.relacl, acldefault(
           (case c.relkind when 'S' then 'S' else 'r' end)::"char", c.relowner))) a
   where c.relkind in ('r', 'p', 'v', 'm', 'f', 'S') and a.grantee = any(me.ids)
  union select 'column', ns.name, ns.name || '.' || c.relname || '.' || t.attname,
         a.privilege_type, a.grantee = 0
    from me, pg_attribute t join pg_class c on c.oid = t.attrelid
         join ns on ns.oid = c.relnamespace, aclexplode(t.attacl) a
   where a.grantee = any(me.ids)
  union select 'function', ns.name, ns.name || '.' || p.proname, a.privilege_type, a.grantee = 0
    from me, pg_proc p join ns on ns.oid = p.pronamespace,
         aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
   where a.grantee = any(me.ids)
   order by 1, 3, 4`;

type Policy = {
  name: string;
  cmd: string;
  permissive: boolean;
  roles: string;
  using: string | null;
  check: string | null;
};
type Relation = {
  schema: string;
  name: string;
  kind: string;
  quoted: string;
  rls: boolean;
  forced: boolean;
  first_key: string | null;
  policies: Policy[];
  readable: boolean;
};
type RoleFacts = {
  name: string;
  superuser: boolean;
  bypassrls: boolean;
  createrole: boolean;
  createdb: boolean;
  replication: boolean;
  create_database: boolean;
  member_of: string[];
  owned: string[];
};
type Grant = {
  kind: string;
  schema: string;
  object: string;
  privilege: string;
  to_public: boolean;
};

/** What is wrong with one relation of a probed schema (tenancy §2.1 and §2.2). */
function relationDefects(r: Relation): IsolationDefect[] {
  const relation = `${r.schema}.${r.name}`;
  const kindName = KIND_NAMES[r.kind];
  if (kindName) {
    return [
      { code: 'not_table', relation, detail: `${relation} is ${kindName}, not a table (§2.1).` },
    ];
  }
  const out: IsolationDefect[] = [];
  if (!r.rls) {
    out.push({
      code: 'rls_off',
      relation,
      detail: `${relation} has row-level security disabled (§2.1).`,
    });
  }
  if (!r.forced) {
    out.push({
      code: 'rls_not_forced',
      relation,
      detail: `${relation} does not force row-level security on its owner (§2.1).`,
    });
  }
  const [p, ...more] = r.policies;
  if (p === undefined || more.length > 0) {
    out.push({
      code: 'policy_count',
      relation,
      detail: `${relation} has ${r.policies.length} policies instead of exactly one (§2.2).`,
    });
  } else {
    const forAllToPublic = p.cmd === '*' && p.permissive === true && p.roles === '{0}';
    const text =
      p.name === 'tenant_isolation' &&
      forAllToPublic &&
      plain(p.using) === plain(POLICY) &&
      plain(p.check) === plain(POLICY);
    if (!text) {
      out.push({
        code: 'policy_text',
        relation,
        detail: `${relation} has policy ${p.name}, which is not the tenant_isolation policy that tenant_fn.protect creates (§2.2).`,
      });
    }
  }
  if (r.first_key !== 'tenant_id uuid') {
    out.push({
      code: 'first_key',
      relation,
      detail: r.first_key
        ? `${relation} has a primary key starting with ${r.first_key} instead of tenant_id uuid (§2.1).`
        : `${relation} has no primary key starting with tenant_id uuid (§2.1).`,
    });
  }
  return out;
}

/** What breaks tenancy §1.1 for one app role, or its own line for a role that has one. */
function roleDefects(r: RoleFacts, line?: RoleLine): IsolationDefect[] {
  const attributes: [boolean, string][] = [
    [r.superuser, 'is a superuser'],
    [r.bypassrls && !line?.bypassRls, 'has BYPASSRLS'],
    [!r.bypassrls && line?.bypassRls === true, 'lacks BYPASSRLS, which its line names'],
    [r.createrole, 'has CREATEROLE'],
    [r.createdb, 'has CREATEDB'],
    [r.replication, 'has REPLICATION'],
    [r.create_database, 'holds CREATE on this database'],
  ];
  const out: IsolationDefect[] = attributes
    .filter(([holds]) => holds)
    .map(([, what]) => ({
      code: 'role_attribute',
      role: r.name,
      detail: `Role ${r.name} ${what} (§1.1).`,
    }));
  for (const group of line?.memberOf ?? []) {
    if (r.member_of.includes(group)) continue;
    out.push({
      code: 'role_attribute',
      role: r.name,
      detail: `Role ${r.name} is no member of role ${group}, which its line names (§1.1).`,
    });
  }
  for (const group of r.member_of) {
    if (line?.memberOf.includes(group)) continue;
    out.push({
      code: 'role_attribute',
      role: r.name,
      detail: `Role ${r.name} is a member of role ${group}, and an app role is a member of no role (§1.1).`,
    });
  }
  if (r.owned.length > 0) {
    const shown = r.owned.slice(0, 5).join(', ');
    const rest = r.owned.length > 5 ? ` and ${r.owned.length - 5} more` : '';
    out.push({
      code: 'role_owns',
      role: r.name,
      relation: r.owned[0],
      detail: `Role ${r.name} owns ${r.owned.length} objects in this database (${shown}${rest}), and an app role owns none (§1.1).`,
    });
  }
  return out;
}

/**
 * The rule of tenancy §1.5 (and §1.4 for `signup_create_staff`) a grant breaks, or null. From
 * part 11 on (T11A) also: more than `SELECT` and `INSERT` on `tenant.audit_log_v2` (`SELECT` since
 * T12GS03a: the tenant reads its own log), anything in schema `tenant_time` (the schema itself and
 * every part in it), anything but `SELECT` on `lifecycle.settings`.
 */
function forbiddenBy(g: Grant): string | null {
  const on = g.kind === 'schema' ? `schema ${g.object}` : g.object;
  if (g.kind === 'column') return 'no column-level grant';
  if (/^(TRUNCATE|REFERENCES|TRIGGER|CREATE)$/.test(g.privilege)) {
    return 'never TRUNCATE, REFERENCES, TRIGGER or CREATE';
  }
  if (/^(platform|staff|tenant_fn|meta)$/.test(g.schema)) {
    return 'nothing in platform, staff, tenant_fn or meta';
  }
  if (g.privilege === 'DELETE' && /^auth\.(user|org.*|subs.*)$/.test(on)) {
    return 'no DELETE on the sign-in tables user, organization and subscription';
  }
  if (/^(UPDATE|DELETE)$/.test(g.privilege) && on === 'tenant.config_versions') {
    return 'no UPDATE or DELETE on tenant.config_versions';
  }
  if (!/^(SELECT|INSERT)$/.test(g.privilege) && on === 'tenant.audit_log') {
    return 'nothing but SELECT and INSERT on tenant.audit_log';
  }
  // Part 11 (T11A): the dated audit log is append-only like the old one, its parts are reached
  // only through their parent, and the flag of the write path is read, never written.
  if (!/^(SELECT|INSERT)$/.test(g.privilege) && on === 'tenant.audit_log_v2') {
    return 'nothing but SELECT and INSERT on tenant.audit_log_v2';
  }
  if (g.schema === 'tenant_time') {
    return 'nothing in schema tenant_time';
  }
  if (g.privilege !== 'SELECT' && on === 'lifecycle.settings') {
    return 'nothing but SELECT on lifecycle.settings';
  }
  if (g.kind === 'function' && on === 'platform_api.signup_create_staff') {
    return 'no EXECUTE on platform_api.signup_create_staff (§1.4)';
  }
  return null;
}

function clientDefects(clientRole: string, grants: Grant[]): IsolationDefect[] {
  const out: IsolationDefect[] = [];
  for (const g of grants) {
    const rule = forbiddenBy(g);
    if (!rule) continue;
    const via = g.to_public ? ' through a grant to PUBLIC' : '';
    const on = g.kind === 'schema' ? `schema ${g.object}` : g.object;
    out.push({
      code: 'client_privilege',
      role: clientRole,
      relation: g.object,
      detail: `Role ${clientRole} holds ${g.privilege} on ${on}${via}, and tenancy §1.5 says ${rule}.`,
    });
  }
  return out;
}

const UNDEFINED_TABLE = '42P01';

/**
 * The live reads of tenancy §2.4: with no tenant (`''`) and with a fresh random tenant, does
 * the probing role see a row? One read-only transaction per relation; the setting is local to it.
 */
async function rowsVisible(sql: Sql, r: Relation): Promise<IsolationDefect | null> {
  const seen = await sql
    .begin('read only', async (tx) => {
      const found: string[] = [];
      for (const [tenant, label] of [
        ['', 'no tenant set'],
        [newId(), 'a random tenant set'],
      ] as const) {
        await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenant]);
        // Never the simple protocol (as tenant-db.ts): one statement per text, even if a quoted
        // name were ever wrong.
        const [row] = await tx.unsafe(`select exists (select 1 from ${r.quoted}) as found`, [], {
          simple: false,
        });
        if (row?.found === true) found.push(label);
      }
      return found;
    })
    .catch((error: { code?: string }) => {
      // Dropped between the catalog read and this read: nothing left to see.
      if (error?.code === UNDEFINED_TABLE) return [] as string[];
      throw error;
    });
  if (seen.length === 0) return null;
  const relation = `${r.schema}.${r.name}`;
  return {
    code: 'rows_visible',
    relation,
    detail: `The probing role reads a row of ${relation} with ${seen.join(' and with ')} (§2.4).`,
  };
}

async function probeDatabase(
  sql: Sql,
  opts: IsolationProbeOptions,
): Promise<{ relations: number; defects: IsolationDefect[] }> {
  const clientRole = opts.clientRole ?? 'erp_client';
  const roleLines = opts.roleLines ?? ROLE_LINES;
  const catalog = await sql.begin('read only', async (tx) => {
    const schemas = opts.schemas ?? (await tx.unsafe(SCHEMAS)).map((row) => String(row.name));
    const relations = (await tx.unsafe(RELATIONS, [JSON.stringify(schemas)])).map((row) => ({
      ...row,
    })) as unknown as Relation[];
    const appRoles = opts.appRoles ?? (await tx.unsafe(APP_ROLES)).map((row) => String(row.name));
    const roleNames = [...new Set([...appRoles, clientRole])];
    const roles = (await tx.unsafe(ROLE_FACTS, [JSON.stringify(roleNames)])).map((row) => ({
      ...row,
    })) as unknown as RoleFacts[];
    const grants = (await tx.unsafe(CLIENT_GRANTS, [clientRole])).map((row) => ({
      ...row,
    })) as unknown as Grant[];
    return { relations, roles, grants };
  });
  const defects: IsolationDefect[] = [
    ...catalog.relations.flatMap(relationDefects),
    ...catalog.roles.flatMap((r) =>
      roleDefects(
        r,
        roleLines.find((line) => line.name === r.name),
      ),
    ),
    ...clientDefects(clientRole, catalog.grants),
  ];
  for (const r of catalog.relations) {
    if (!r.readable || !READ_KINDS.has(r.kind)) continue;
    const defect = await rowsVisible(sql, r);
    if (defect) defects.push(defect);
  }
  return { relations: catalog.relations.length, defects };
}

/**
 * The pool to probe `id` on, once a connection of it has answered. The reach is asked anew and not
 * taken from a kept answer: `erp_admin` meets no refusal here after a flip, it only sees less.
 */
async function openForProbe(id: string, opts: IsolationProbeOptions): Promise<Sql> {
  const { env } = opts;
  if (!opts.role) forgetReach(id, env);
  const role = opts.role ?? (await reachRole(id, env));
  const sql = await openTenantPool(id, role, env);
  await tenantStatement(sql, id, role, env, 'select 1');
  return openTenantPool(id, role, env);
}

/**
 * Probes the tenant databases one at a time on the pools `getTenantDb` uses and reports every
 * broken rule of tenancy §1 and §2. Writes nothing. A database that is not reached from here or
 * cannot be opened is named under `unreached`; an unexpected error of one that is open rejects.
 */
export async function probeIsolation(opts: IsolationProbeOptions = {}): Promise<IsolationReport> {
  const started = Date.now();
  const { role, env } = opts;
  if (role !== undefined && !ROLES.includes(role)) {
    throw new Error(`unknown role "${String(role)}"`);
  }
  const databaseIds =
    opts.databaseIds ?? (await (role ? tenantDatabaseIds({ role, env }) : staffDatabaseIds(env)));
  const databases: IsolationReport['databases'] = [];
  const unreached: { id: string; reason: string }[] = [];
  for (const id of databaseIds) {
    let sql: Sql;
    try {
      sql = await openForProbe(id, opts);
    } catch (error) {
      unreached.push({ id, reason: unreachedReason(error) });
      continue;
    }
    databases.push({ id, ...(await probeDatabase(sql, opts)) });
  }
  return {
    ok: unreached.length === 0 && databases.every((d) => d.defects.length === 0),
    checkedAt: new Date(started).toISOString(),
    durationMs: Date.now() - started,
    databases,
    unreached,
  };
}
