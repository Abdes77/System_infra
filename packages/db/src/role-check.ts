// The check of one connection's role (docs/contracts/tenancy.md §4.3): `assertSafeDbRole`
// (role-safety.ts), the look at the reach of a database (reach.ts, ops-reach.ts), the identity check
// of a reporting copy (reporting.ts) and the standby switch-over (tools/standby/switch.mjs) all ask
// it. A file of its own because reporting.ts and reach.ts are loaded by tenant-db.ts, and
// role-safety.ts needs the lists of databases, which load tenant-db.ts.
//
// `unsafeRoleReason` takes the role to check as a parameter (the connection's own role when it is
// null), so the switch-over checks the application roles of a database it opens with the same query
// over its own connection. Whether a connection is the role its kind asks for is the one thing only
// its own check asks: a caller that names a role says itself which one it means.
import postgres, { type ISql } from 'postgres';
import type { UnsafeDbRoleReason } from './contract.ts';
import { JSON_TYPES } from './json-types.ts';
import { NoAnswerError } from './no-answer.ts';
// The two files import each other: each uses the other's names inside its functions only.
import { HOLDINGS } from './ops-reach.ts';

/** The login role of kind `ops`, and of no other kind (tenancy.md §1.1). */
const OPS_ROLE = 'erp_ops';

/**
 * Whether the sessions of `role` (an expression) start without the guard triggers:
 * `session_replication_role` is set to anything but `origin` for everybody, here or in every database
 * of the server, or for the role itself. A value the server was started with is no row anywhere; the
 * role's own connection sees it. Of any other setting nothing is asked here.
 */
const replicaMode = (role: string): string => `(
           exists (select from pg_catalog.pg_db_role_setting s, pg_catalog.unnest(s.setconfig) as c
                    where (s.setrole = 0 or s.setrole = (select x.oid from pg_catalog.pg_roles x
                                                          where x.rolname = ${role}))
                      and (s.setdatabase = 0
                        or s.setdatabase = (select d.oid from pg_catalog.pg_database d
                                             where d.datname = pg_catalog.current_database()))
                      and pg_catalog.lower(c) like 'session\\_replication\\_role=%'
                      and pg_catalog.lower(c) <> 'session_replication_role=origin')
           or (session_user = ${role}
               and pg_catalog.current_setting('session_replication_role') <> 'origin'))`;

// `$1` is the role to check; null checks the connection's own role (`current_user`), and then also
// that nobody is signed in, or acts, as the role of kind `ops`. `has_state`: the database has a record of
// its rights that can be asked for; `erp_admin` may always ask, so one that may not is an error there.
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
                           'SELECT, INSERT, UPDATE, REFERENCES'))) as platform_privilege,
         ${replicaMode('r.rolname')} as replica_mode,
         exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'staff_reach' and p.proname = 'state' and p.pronargs = 0
                    and (r.rolname = 'erp_admin'
                      or (has_schema_privilege(n.oid, 'USAGE') and has_function_privilege(p.oid, 'EXECUTE')))) as has_state
    from pg_roles r where r.rolname = coalesce($1::name, current_user)`;

// What `erp_admin` still holds where the rights are `erp_ops`'s: anything in effect that `pnpm
// db:ops-reach --check` counts (`HOLDINGS`), or a membership in any role. A default privilege gives
// nothing by itself. Always of `erp_admin`, whichever role the caller names: it is the role the state
// is about.
const adminHolds = (): string => `
  select exists (select from pg_catalog.pg_auth_members m join pg_catalog.pg_roles r on r.oid = m.member
                  where r.rolname = 'erp_admin')
      or exists (select from (${HOLDINGS}) h
                  where h.admin and not h.kept and h.kind <> 'default') as holds`;

/** The kinds of role the check knows. */
export type CheckedKind = 'client' | 'admin' | 'ops';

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
// `replica_mode`: the role's sessions start with the triggers off (`replicaMode`), or it may switch them
// off (`session_replication_role`) or set that for the whole server; only the migrator may
// (docs/design/part-30.md 2.19).
// `table_privilege`: TRUNCATE, REFERENCES or TRIGGER on any table. Row security does not hold for the
// first two, and a trigger runs in the transactions of others.
// `system_function`: a function of the server that PUBLIC may not call (one that reads files, say).
// `parameter_privilege`: a right on any setting of the server.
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
                                 'SET, ALTER SYSTEM')
           or ${replicaMode('$1::pg_catalog.name')} as replica_mode,
         exists (select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
                  where n.nspname !~ '^pg_' and n.nspname <> 'information_schema'
                    and c.relkind in ('r', 'p', 'v', 'm', 'f')
                    and (pg_catalog.has_table_privilege($1::pg_catalog.name, c.oid,
                           'TRUNCATE, REFERENCES, TRIGGER')
                      or pg_catalog.has_any_column_privilege($1::pg_catalog.name, c.oid,
                           'REFERENCES'))) as table_privilege,
         exists (select 1 from pg_catalog.pg_proc p
                  where p.pronamespace = 'pg_catalog'::pg_catalog.regnamespace
                    and pg_catalog.has_function_privilege($1::pg_catalog.name, p.oid, 'EXECUTE')
                    and not pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE')) as system_function,
         exists (select 1 from pg_catalog.pg_parameter_acl a
                  where pg_catalog.has_parameter_privilege($1::pg_catalog.name, a.parname,
                          'SET, ALTER SYSTEM')) as parameter_privilege,
         exists (select 1 from pg_catalog.pg_db_role_setting s join pg_catalog.pg_roles r on r.oid = s.setrole
                  where r.rolname = $1::pg_catalog.name) as has_setting,
         pg_catalog.has_database_privilege($1::pg_catalog.name, pg_catalog.current_database(), 'CREATE, TEMP')
           or exists (select 1 from pg_catalog.pg_namespace n
                       where n.nspname !~ '^pg_temp'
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
 * staff-side table, no replica mode, nothing that walks past row security, no setting of its own, and
 * nowhere the right to create.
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
  if (row.table_privilege) return 'table-privilege';
  if (row.system_function) return 'system-function';
  if (row.parameter_privilege) return 'parameter-privilege';
  if (row.has_setting) return 'has-setting';
  return row.may_create ? 'may-create' : null;
}

/** Whether the database says that its rights are `erp_ops`'s. */
async function inStateB(sql: ISql): Promise<boolean> {
  const [now] = await sql.unsafe('select s.state from staff_reach.state() s');
  return now?.state === 'B';
}

/**
 * Whether the database is in state B and `erp_admin` holds anything there all the same. The state is
 * asked again after a right was found: where the rights were given back in between, it holds them by
 * right. One statement would not do: `has_*_privilege` answers by what is committed now, whatever the
 * snapshot of the statement.
 */
async function adminHoldsInB(sql: ISql): Promise<boolean> {
  if (!(await inStateB(sql))) return false;
  const [row] = await sql.unsafe(adminHolds());
  return row?.holds === true && (await inStateB(sql));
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
  if (kind === 'admin' && row.has_state && (await adminHoldsInB(sql))) return 'tenant-privilege';
  if (kind === 'client' && row.platform_privilege) return 'platform-privilege';
  return row.replica_mode ? 'replica-mode' : null;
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

/** How long an answer waits for its connection to close. What is not closed then goes on closing. */
const CLOSE_MS = 100;

/**
 * Why the role that `url` connects as is unsafe for `kind`, or null. Internal to this package:
 * `assertSafeDbRole` and the identity check of a reporting copy (reporting.ts) call it. It rejects
 * with NoAnswerError after `limitMs`, and opens nothing when `signal` is over already.
 */
export async function unsafeReason(
  url: string,
  kind: CheckedKind,
  limitMs?: number,
  signal?: AbortSignal,
): Promise<UnsafeDbRoleReason | null> {
  if (signal?.aborted) throw new Error('the check was over before this database had its turn');
  const sql = postgres(url, { max: 1, onnotice: () => {}, types: JSON_TYPES });
  // Drops the connection whatever it waits for: to open, to sign in or for the answer.
  const drop = () => void sql.end({ timeout: 0 });
  let late: NoAnswerError | undefined;
  const timer =
    limitMs === undefined
      ? undefined
      : setTimeout(() => {
          late = new NoAnswerError(limitMs);
          drop();
        }, limitMs);
  signal?.addEventListener('abort', drop, { once: true });
  try {
    return await reasonOver(sql, null, kind);
  } catch (error) {
    throw late ?? error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', drop);
    // The caller may have little time left: a slow close must not keep an unsafe role from being told.
    let waited: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      sql.end({ timeout: 5 }),
      new Promise<void>((resolve) => {
        waited = setTimeout(resolve, CLOSE_MS);
      }),
    ]);
    clearTimeout(waited);
  }
}
