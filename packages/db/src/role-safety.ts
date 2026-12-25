// assertSafeDbRole (docs/contracts/tenancy.md §4.3): refuses a database role that could see
// across tenants. Called at start-up and by the health route of each API entry. The check itself,
// `unsafeRoleReason`, takes the role to check as a parameter (the connection's own role when it is
// null), so the standby switch-over (tools/standby/switch.mjs, docs/design/part-31.md 2.7) checks
// the application roles of a database it opens with the same query over its own connection. Whether a
// connection is the role its kind asks for is the one thing only its own check asks: a caller that
// names a role says itself which one it means.
import postgres, { type ISql } from 'postgres';
import type { UnsafeDbRoleReason } from './contract.ts';
import { UnsafeDbRoleError } from './contract.ts';
import { commandEnv, loadDbEnv } from './env.ts';
import { JSON_TYPES } from './json-types.ts';

/** The login role of kind `ops`, and of no other kind (tenancy.md §1.1). */
const OPS_ROLE = 'erp_ops';

// `$1` is the role to check; null checks the connection's own role (`current_user`), and then also
// that nobody is signed in, or acts, as the role of kind `ops`.
const CHECK = `
  select r.rolsuper as superuser,
         r.rolbypassrls as bypassrls,
         $1::name is null and '${OPS_ROLE}' in (session_user, current_user) as wrong_role,
         exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                  where n.nspname = 'tenant' and c.relkind in ('r', 'p', 'v', 'm', 'f')
                    and pg_has_role(r.rolname, c.relowner, 'MEMBER')) as owns_tenant_table,
         exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                  where n.nspname in ('platform', 'staff') and c.relkind in ('r', 'p', 'v', 'm', 'f')
                    and (has_table_privilege(r.rolname, c.oid,
                           'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
                      or has_any_column_privilege(r.rolname, c.oid,
                           'SELECT, INSERT, UPDATE, REFERENCES'))) as platform_privilege
    from pg_roles r where r.rolname = coalesce($1::name, current_user)`;

/** The kinds of role the check knows. */
type CheckedKind = 'client' | 'admin' | 'ops';

const ORDER: UnsafeDbRoleReason[] = [
  'superuser',
  'bypassrls',
  'wrong-role',
  'createrole',
  'createdb',
  'replication',
  'member-of-role',
  'has-member',
  'owns-tenant-table',
  'owns-table',
  'owns-object',
  'platform-privilege',
  'replica-mode',
  'has-setting',
  'may-create',
];

/** What makes a login role more than a plain one, or `no-role`. */
export type PlainRoleProblem =
  | 'no-role'
  | 'superuser'
  | 'bypassrls'
  | 'createrole'
  | 'createdb'
  | 'replication'
  | 'member-of-role';

/**
 * Why the role named `role` (any role, whatever the connection's own) is not a plain role, or null
 * when it is one: no power of a role and a member of no role (one made in a host's console often
 * is). The same test as `platform.finder_import_grants()` (`platform/3902_finder_import_role.sql`).
 */
export async function plainRoleProblem(sql: ISql, role: string): Promise<PlainRoleProblem | null> {
  const [r] = await sql.unsafe(
    `select r.rolsuper, r.rolbypassrls, r.rolcreaterole, r.rolcreatedb, r.rolreplication,
            exists (select from pg_catalog.pg_auth_members m where m.member = r.oid) as member
       from pg_catalog.pg_roles r where r.rolname = $1::name`,
    [role],
  );
  if (!r) return 'no-role';
  if (r.rolsuper) return 'superuser';
  if (r.rolbypassrls) return 'bypassrls';
  if (r.rolcreaterole) return 'createrole';
  if (r.rolcreatedb) return 'createdb';
  if (r.rolreplication) return 'replication';
  return r.member ? 'member-of-role' : null;
}

// Who is a member of the role `$1`, directly or through one another: one row for each member and
// each form of its membership, `admin_only` when that membership holds the ADMIN option and neither
// INHERIT nor SET. The migrator may be a member in any form, and who is a member only through the
// migrator is the migrator's matter: it owns every table anyway.
const MEMBERS = `
  with recursive members(oid, admin_only) as (
    select m.member, m.admin_option and not m.inherit_option and not m.set_option
      from pg_catalog.pg_auth_members m join pg_catalog.pg_roles r on r.oid = m.roleid
     where r.rolname = $1::pg_catalog.name
    union
    select m.member, m.admin_option and not m.inherit_option and not m.set_option
      from members x join pg_catalog.pg_auth_members m on m.roleid = x.oid
     where x.oid not in (select oid from pg_catalog.pg_roles where rolname = 'erp_migrator')
  )`;

// `$1` is the role to check. `has_member`: a membership in it, or in a member of it, that is more
// than the one PostgreSQL 16 gives the role that makes another and never lets it give back (a role
// with CREATEROLE that is no superuser stays a member of each role it makes, with the ADMIN option
// alone; a host's owner role is such a role). Every other membership is refused:
// - one with INHERIT or SET, whose holder acts as the role;
// - one of a role of the application (`erp_*`), in any form;
// - one with the ADMIN option alone of a role that manages no roles (neither CREATEROLE nor
//   superuser): it can give itself SET at any moment and take it back, between two checks. A role
//   that manages roles can do the same and can set the password as well; no check closes that, so
//   `roleAdministrators` names it;
// - one without any option, which nothing needs.
// `owns_object`: anything at all, in any database of the cluster: a schema, a function, a sequence, a
// type, a default privilege, a database. PostgreSQL keeps every owner in the shared `pg_shdepend`.
// `replica_mode`: the role may switch the triggers of a session off (`session_replication_role`), or
// set that for the whole server; only the migrator may (docs/design/part-30.md 2.19).
// `has_setting`: a setting PostgreSQL gives each of its sessions, in one database or in all.
// `may_create`: temporary objects or schemas in this database, or objects in one of its schemas; by a
// grant to PUBLIC as well. PostgreSQL gives TEMP on a new database to PUBLIC, and migration 0095 takes
// it away: a database that has not run it is refused.
// The catalog is named in full: a `search_path` among the role's settings must not hide the answer.
const OPS_CHECK = `${MEMBERS}
  select exists (select 1 from members x join pg_catalog.pg_roles l on l.oid = x.oid
                  where l.rolname <> 'erp_migrator'
                    and (not x.admin_only
                      or pg_catalog.left(l.rolname::pg_catalog.text, 4) = 'erp_'
                      or not (l.rolsuper or l.rolcreaterole))) as has_member,
         exists (select 1 from pg_catalog.pg_class c join pg_catalog.pg_roles r on r.oid = c.relowner
                  where r.rolname = $1::pg_catalog.name and c.relkind in ('r', 'p', 'v', 'm', 'f')) as owns_table,
         exists (select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
                  where n.nspname in ('staff', 'auth', 'platform')
                    and c.relkind in ('r', 'p', 'v', 'm', 'f')
                    and (pg_catalog.has_table_privilege($1::pg_catalog.name, c.oid,
                           'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
                      or pg_catalog.has_any_column_privilege($1::pg_catalog.name, c.oid,
                           'SELECT, INSERT, UPDATE, REFERENCES'))) as platform_privilege,
         exists (select 1 from pg_catalog.pg_shdepend d join pg_catalog.pg_roles r on r.oid = d.refobjid
                  where d.refclassid = 'pg_catalog.pg_authid'::pg_catalog.regclass and d.deptype = 'o'
                    and r.rolname = $1::pg_catalog.name) as owns_object,
         pg_catalog.has_parameter_privilege($1::pg_catalog.name, 'session_replication_role',
                                 'SET, ALTER SYSTEM') as replica_mode,
         exists (select 1 from pg_catalog.pg_db_role_setting s join pg_catalog.pg_roles r on r.oid = s.setrole
                  where r.rolname = $1::pg_catalog.name) as has_setting,
         pg_catalog.has_database_privilege($1::pg_catalog.name, pg_catalog.current_database(), 'CREATE, TEMP')
           or exists (select 1 from pg_catalog.pg_namespace n
                       where n.nspname !~ '^pg_(temp|toast)'
                         and pg_catalog.has_schema_privilege($1::pg_catalog.name, n.oid, 'CREATE')) as may_create`;

/**
 * The names of the roles that are members of `role`, directly or through one another, in the order
 * of their bytes; `erp_migrator` and who is a member only through it are left out. For a role that
 * passes the check of kind `ops` these are the roles that manage it and nothing else: each holds
 * the ADMIN option alone and manages roles anyway (the role that made it on a host, say). Such a
 * role can still make itself a full member or set the password, so whoever sets a host up shows
 * these names.
 */
export async function roleAdministrators(sql: ISql, role: string): Promise<string[]> {
  const rows = await sql.unsafe(
    `${MEMBERS}
     select l.rolname::text as name from members x join pg_roles l on l.oid = x.oid
      where l.rolname <> 'erp_migrator' group by l.rolname order by l.rolname`,
    [role],
  );
  return rows.map((row) => String(row.name));
}

/**
 * The check of `erp_ops`: plain, no member but who manages it, owner of nothing, no right on a
 * staff-side table, no replica mode, no setting of its own, and nowhere the right to create.
 * `wrongRole`: the connection asked about is not `erp_ops`.
 */
async function opsReason(
  sql: ISql,
  role: string,
  wrongRole = false,
): Promise<UnsafeDbRoleReason | null> {
  const problem = await plainRoleProblem(sql, role);
  // As for the other kinds: a role that does not exist reads `superuser`.
  if (problem === 'no-role' || problem === 'superuser') return 'superuser';
  if (problem === 'bypassrls') return problem;
  if (wrongRole) return 'wrong-role';
  if (problem) return problem;
  const [row] = await sql.unsafe(OPS_CHECK, [role]);
  if (!row || row.has_member) return 'has-member';
  if (row.owns_table) return 'owns-table';
  if (row.owns_object) return 'owns-object';
  if (row.platform_privilege) return 'platform-privilege';
  if (row.replica_mode) return 'replica-mode';
  if (row.has_setting) return 'has-setting';
  return row.may_create ? 'may-create' : null;
}

/** The check of `role` (null: the connection's own role) over `sql`, in the order of ORDER. */
async function reasonOver(
  sql: ISql,
  role: string | null,
  kind: CheckedKind,
): Promise<UnsafeDbRoleReason | null> {
  if (kind === 'ops') {
    if (role !== null) return opsReason(sql, role);
    const [own] = await sql.unsafe(
      'select session_user::pg_catalog.text as session, current_user::pg_catalog.text as current',
    );
    const isOps = own?.session === OPS_ROLE && own.current === OPS_ROLE;
    return opsReason(sql, String(own?.current), !isOps);
  }
  const [row] = await sql.unsafe(CHECK, [role]);
  if (!row) return 'superuser';
  if (row.superuser) return 'superuser';
  if (row.bypassrls) return 'bypassrls';
  if (row.wrong_role) return 'wrong-role';
  if (row.owns_tenant_table) return 'owns-tenant-table';
  if (kind === 'client' && row.platform_privilege) return 'platform-privilege';
  return null;
}

/**
 * The first reason why the role named `role` is not a safe role of `kind` in the database of
 * `sql` (any connection or transaction there, whatever its own role), or null when it is safe: the
 * check of `assertSafeDbRole` for a named role. A role that does not exist reads `superuser`, as
 * the connection's own role without a row does. Every rule of kind `ops` is asked here, over the
 * caller's own connection: a database only the registry names has no address in the environment
 * for `assertSafeDbRole` to open. The one thing not asked is `wrong-role`: the caller names the role,
 * whatever it is called.
 */
export function unsafeRoleReason(
  sql: ISql,
  role: string,
  kind: CheckedKind,
): Promise<UnsafeDbRoleReason | null> {
  return reasonOver(sql, role, kind);
}

/**
 * Why the role that `url` connects as is unsafe for `kind`, or null. Internal to this package:
 * `assertSafeDbRole` and the identity check of a reporting copy (reporting.ts) call it.
 */
export async function unsafeReason(
  url: string,
  kind: CheckedKind,
): Promise<UnsafeDbRoleReason | null> {
  const sql = postgres(url, { max: 1, onnotice: () => {}, types: JSON_TYPES });
  try {
    return await reasonOver(sql, null, kind);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

// Checks that are running, by kind and connection URLs. Callers that arrive while one runs
// share it, so a burst of health requests opens one set of connections, not one per request.
const running = new Map<string, Promise<void>>();

async function check(kind: CheckedKind, urls: string[]): Promise<void> {
  const found = new Set<UnsafeDbRoleReason>();
  for (const url of urls) {
    const reason = await unsafeReason(url, kind);
    if (reason) found.add(reason);
  }
  // The same reason whichever database is checked first: the most serious one wins.
  const reason = ORDER.find((r) => found.has(r));
  if (reason) throw new UnsafeDbRoleError(reason);
}

/**
 * Rejects with UnsafeDbRoleError when the role of `kind` connects as a superuser, has
 * `BYPASSRLS`, owns a table of schema `tenant`, or (client) holds a privilege on a table of
 * `platform` or `staff`; and when a connection of kind `ops` is not signed in and acting as
 * `erp_ops`, or one of another kind is either. `ops` is refused as well when it is not a plain role
 * (`plainRoleProblem`), when a role other than the migrator is a member of it with more than the
 * ADMIN option alone of a role that manages roles and is none of the application's, when it owns
 * anything, holds a privilege on a table of `staff`, `auth` or `platform`, may set
 * `session_replication_role`, has a setting of its own, or may create anything (`OPS_CHECK`).
 * Checks the platform connection and every tenant connection of the environment
 * (`unsafeRoleReason` is the same check of a named role over an open connection); the environment
 * is read at call time. Nothing is remembered once a check has finished.
 */
export function assertSafeDbRole(kind: CheckedKind): Promise<void> {
  let urls: string[];
  try {
    const { platformUrl, tenantUrls } = loadDbEnv(kind, commandEnv(undefined));
    urls = [...new Set([platformUrl, ...Object.values(tenantUrls)])];
  } catch (error) {
    return Promise.reject(error);
  }
  const key = [kind, ...urls].join('\n');
  let pending = running.get(key);
  if (!pending) {
    const started = check(kind, urls).finally(() => {
      if (running.get(key) === started) running.delete(key);
    });
    running.set(key, started);
    pending = started;
  }
  return pending;
}
