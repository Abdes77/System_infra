// The login roles of a tenant database (docs/design/part-30.md 2.10, stage 3) and the SQL that
// brings an empty database's server to them, as the host's owner role. Never through a host's
// API: a role made by Neon's API joins its administrative role. Internal owner code: `pnpm
// db:create` calls it, and nothing here is exported from the package.
//
// No error of this file holds a URL, a password or a statement: it is a fixed sentence with a
// role name and an SQLSTATE at most, and it has no `cause`.
import { randomBytes } from 'node:crypto';
import type { Sql, TransactionSql } from 'postgres';
import { quoteIdent } from '../migrate.ts';
import { isPostgresError } from '../pg-error.ts';
import { DATABASE_ROLES, type DatabaseRole } from './database-roles.ts';

export { DATABASE_ROLES, type DatabaseRole, REPLICATOR_ROLE } from './database-roles.ts';

/** A new random password of 32 bytes (43 characters, all allowed by `PASSWORD_RULE`). */
export function newRolePassword(): string {
  return randomBytes(32).toString('base64url');
}

export interface EnsureRolesResult {
  created: string[];
  /** Roles that existed and got the given password. */
  passwordSet: string[];
  /** Roles that existed and kept their password. */
  kept: string[];
  /** Optional roles left out: no password given, or the owner role lacks the right. */
  skipped: { name: string; reason: 'absent' | 'not_permitted' }[];
}

const SENTENCES = {
  role_missing: 'a login role is missing and no password was given for it',
  role_unsafe: 'an existing login role has attributes it must not have, or may not log in',
  role_member: 'an existing login role is a member of a role it must not be in',
  server_in_use: 'the login roles of this server already serve another database',
  in_use: 'the database is in use already',
  marked_for_another:
    'the login roles were made for another platform, or for another row of a registry; no password was ' +
    'changed. Only when they are certainly yours: as the owner, comment on role erp_migrator is null, ' +
    'and run this again',
  bad_password: 'a role password must be 8 to 128 letters, digits, "_" or "-"',
  failed: 'the login roles could not be made',
} as const;

export class DatabaseRolesError extends Error {
  constructor(
    readonly code: keyof typeof SENTENCES,
    readonly role?: string,
    readonly sqlstate?: string,
  ) {
    const notes = [role && `role ${role}`, sqlstate && `SQLSTATE ${sqlstate}`].filter(Boolean);
    super(SENTENCES[code] + (notes.length > 0 ? ` (${notes.join(', ')})` : ''));
    this.name = 'DatabaseRolesError';
  }
}

const PASSWORD_RULE = /^[A-Za-z0-9_-]{8,128}$/;
const NOT_PERMITTED = '42501';

function sqlstateOf(error: unknown): string | undefined {
  return isPostgresError(error) ? error.code : undefined;
}

interface Planned {
  role: DatabaseRole;
  /** The quoted name. */
  ident: string;
  password: string | null;
}

/**
 * The password as an SQL literal: a role's password cannot be a bind parameter. The rule leaves
 * nothing to escape. It is sent as plain text, because Neon refuses a hashed one.
 */
function passwordLiteral(role: DatabaseRole, password: string): string {
  if (!PASSWORD_RULE.test(password)) throw new DatabaseRolesError('bad_password', role.name);
  return `'${password}'`;
}

/**
 * Roles belong to the server, not to a database: throws when the owning role already owns
 * another database, whose logins a new password would lock out.
 */
async function refuseServedServer(tx: TransactionSql, owns: string, database: string) {
  const other = await tx.unsafe(
    `select 1 from pg_catalog.pg_database d join pg_catalog.pg_roles r on r.oid = d.datdba
      where r.rolname = $1 and d.datname <> $2 limit 1`,
    [owns, database],
  );
  if (other.length > 0) throw new DatabaseRolesError('server_in_use', owns);
}

const MARK_RULE = /^[a-z0-9:_]{1,80}$/;

/**
 * Whose login roles these are: the mark `ensureDatabaseRoles` left on the owning role `name` (its
 * comment, which every role of the server can read); null without one, and without the role.
 */
export async function readRolesMark(
  sql: Sql | TransactionSql,
  name: string,
): Promise<string | null> {
  const [row] = await sql.unsafe(
    `select pg_catalog.shobj_description(oid, 'pg_authid') as mark
       from pg_catalog.pg_roles where rolname = $1`,
    [name],
  );
  return (row?.mark as string | null | undefined) ?? null;
}

/**
 * The last look before a password is set, in the transaction that sets it (finding F4 of the
 * security review): two platforms can find one project by its name at the same moment. The lock
 * makes them take turns, so the second one sees the mark, or the schemas, of the first.
 */
async function lookAgain(
  tx: TransactionSql,
  owning: Planned | undefined,
  { mark, unused }: { mark?: string; unused?: boolean },
): Promise<void> {
  await tx.unsafe(
    `select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('erp:database-roles', 0))`,
  );
  if (unused) {
    const [row] = await tx.unsafe(
      `select coalesce(pg_catalog.to_regnamespace('tenant'),
                       pg_catalog.to_regnamespace('hosting')) is not null as migrated`,
    );
    if (row?.migrated !== false) throw new DatabaseRolesError('in_use');
  }
  if (mark === undefined || !owning) return;
  const found = await readRolesMark(tx, owning.role.name);
  if (found !== null && found !== mark) {
    throw new DatabaseRolesError('marked_for_another', owning.role.name);
  }
}

/** Whether the role exists; throws when it exists and differs from its line. Repairs nothing. */
async function checkExisting(tx: TransactionSql, role: DatabaseRole): Promise<boolean> {
  const [row] = await tx.unsafe(
    `select rolcanlogin and not (rolsuper or rolcreaterole or rolcreatedb or rolreplication)
            and rolbypassrls = $2::boolean as safe
       from pg_catalog.pg_roles where rolname = $1`,
    [role.name, role.bypassRls],
  );
  if (!row) return false;
  if (row.safe !== true) throw new DatabaseRolesError('role_unsafe', role.name);
  const groups = await tx.unsafe(
    `select g.rolname::text as name from pg_catalog.pg_auth_members m
       join pg_catalog.pg_roles g on g.oid = m.roleid
       join pg_catalog.pg_roles r on r.oid = m.member
      where r.rolname = $1`,
    [role.name],
  );
  if (groups.some((g) => !role.memberOf.includes(String(g.name)))) {
    throw new DatabaseRolesError('role_member', role.name);
  }
  return true;
}

/** What a connection says about the role it logged in as. */
export interface LoginFacts {
  /** `current_user` and `session_user`: the driver sends a `user` in a URL's query, and it wins. */
  user: string;
  sessionUser: string;
  superuser: boolean;
  bypassRls: boolean;
  createRole: boolean;
  createDb: boolean;
  replication: boolean;
  /** The roles it is a direct member of. */
  memberOf: string[];
}

/**
 * Asks the connection `sql` whom it logged in as, from the catalog of its server. With `role` the facts
 * of that role instead, as a login of its own would give them (undefined when it does not exist): for
 * a database that refuses its login now.
 */
export async function readLogin(sql: Sql): Promise<LoginFacts>;
export async function readLogin(
  sql: Sql | TransactionSql,
  role: string,
): Promise<LoginFacts | undefined>;
export async function readLogin(
  sql: Sql | TransactionSql,
  role: string | null = null,
): Promise<LoginFacts | undefined> {
  const [row] = await sql.unsafe(
    `select coalesce($1::text, current_user::text) as "user",
            coalesce($1::text, session_user::text) as "sessionUser",
            r.rolsuper as superuser, r.rolbypassrls as "bypassRls",
            r.rolcreaterole as "createRole", r.rolcreatedb as "createDb",
            r.rolreplication as replication,
            array(select g.rolname::text from pg_catalog.pg_auth_members m
                    join pg_catalog.pg_roles g on g.oid = m.roleid
                   where m.member = r.oid order by 1) as "memberOf"
       from pg_catalog.pg_roles r where r.rolname = coalesce($1::text, current_user::text)`,
    [role],
  );
  return row as unknown as LoginFacts | undefined;
}

/**
 * How a login differs from its line, as `checkExisting` judges a role that exists: an attribute it
 * must not have (or lacks), or a role it must not be a member of. Null when it does not. What the
 * line allows beside it once the database has a standby (`withStandby`) is no difference.
 */
export function loginProblem(
  login: LoginFacts,
  line: Pick<DatabaseRole, 'bypassRls' | 'memberOf' | 'withStandby'>,
): 'attribute' | 'member' | null {
  const { superuser, createRole, createDb, replication } = login;
  if (superuser || createRole || createDb) return 'attribute';
  if (replication && line.withStandby?.replication !== true) return 'attribute';
  if (login.bypassRls !== line.bypassRls) return 'attribute';
  const allowed = [...line.memberOf, ...(line.withStandby?.memberOf ?? [])];
  return login.memberOf.some((group) => !allowed.includes(group)) ? 'member' : null;
}

async function createRole(tx: TransactionSql, { role, ident }: Planned, password: string) {
  await tx.unsafe(
    `create role ${ident} login nosuperuser ${role.bypassRls ? 'bypassrls' : 'nobypassrls'}
       nocreaterole nocreatedb noreplication password ${passwordLiteral(role, password)}`,
  );
  for (const group of role.memberOf) {
    await tx.unsafe(`grant ${quoteIdent(group)} to ${ident}`);
  }
}

/** Gives the database to `role`, unless it is the owner already. */
async function giveDatabase(tx: TransactionSql, { role, ident }: Planned, database: string) {
  const [state] = await tx.unsafe(
    `select exists (select 1 from pg_catalog.pg_database d
                      join pg_catalog.pg_roles r on r.oid = d.datdba
                     where d.datname = $1 and r.rolname = $2) as owned,
            pg_catalog.pg_has_role(current_user, $2::name, 'SET') as can_set`,
    [database, role.name],
  );
  if (state?.owned === true) return;
  // `alter database … owner to` needs the right to SET ROLE to the new owner; who creates a role
  // holds only the right to grant it. The grant ends with this transaction.
  const lend = state?.can_set !== true;
  if (lend) await tx.unsafe(`grant ${ident} to current_user with set true`);
  await tx.unsafe(`alter database ${quoteIdent(database)} owner to ${ident}`);
  if (lend) await tx.unsafe(`revoke ${ident} from current_user`);
}

/**
 * Brings the server of `database` to `opts.roles` (default `DATABASE_ROLES`) on `owner`, a
 * connection of the host's owner role, in one transaction: every role or none. `password` is
 * asked once per role: a string is set as its password (a new role needs one), `null` keeps the
 * password of an existing role. Existing roles are checked, never repaired. When a password is set,
 * `mark` says for whom: it is left on the owning role, and one that holds another mark refuses the
 * run; `unused` refuses a database that was migrated. Throws
 * `DatabaseRolesError`, or a plain error for a name that is no plain identifier.
 */
export async function ensureDatabaseRoles(
  owner: Sql,
  opts: {
    database: string;
    roles?: readonly DatabaseRole[];
    mark?: string;
    unused?: boolean;
    password(role: DatabaseRole): string | null;
  },
): Promise<EnsureRolesResult> {
  const { database, mark } = opts;
  const roles = opts.roles ?? DATABASE_ROLES;
  // Refused before a statement is sent.
  quoteIdent(database);
  const plan = roles.map((role): Planned => {
    for (const group of role.memberOf) quoteIdent(group);
    return { role, ident: quoteIdent(role.name), password: opts.password(role) };
  });
  for (const { role, password } of plan) if (password !== null) passwordLiteral(role, password);
  if (mark !== undefined && !MARK_RULE.test(mark)) throw new DatabaseRolesError('failed');
  const owning = plan.find((p) => p.role.ownsDatabase);
  const setsPassword = plan.some((p) => p.password !== null);

  // The role a statement is about, for the error.
  let at: string | undefined;
  try {
    return await owner.begin('isolation level read committed', async (tx) => {
      const result: EnsureRolesResult = { created: [], passwordSet: [], kept: [], skipped: [] };
      if (setsPassword) await lookAgain(tx, owning, opts);
      if (owning && setsPassword) await refuseServedServer(tx, owning.role.name, database);

      const existing = new Set<string>();
      for (const { role } of plan) {
        at = role.name;
        if (await checkExisting(tx, role)) existing.add(role.name);
      }

      for (const planned of plan) {
        const { role, ident, password } = planned;
        at = role.name;
        const exists = existing.has(role.name);
        if (password === null) {
          if (exists) result.kept.push(role.name);
          else if (role.required) throw new DatabaseRolesError('role_missing', role.name);
          else result.skipped.push({ name: role.name, reason: 'absent' });
          continue;
        }
        const write = async (on: TransactionSql) => {
          if (exists) {
            await on.unsafe(`alter role ${ident} password ${passwordLiteral(role, password)}`);
          } else await createRole(on, planned, password);
        };
        if (role.required) await write(tx);
        else {
          try {
            await tx.savepoint(write);
          } catch (error) {
            if (sqlstateOf(error) !== NOT_PERMITTED) throw error;
            result.skipped.push({ name: role.name, reason: 'not_permitted' });
            continue;
          }
        }
        (exists ? result.passwordSet : result.created).push(role.name);
      }

      if (owning) {
        at = owning.role.name;
        // The rule of the mark leaves nothing to escape.
        if (setsPassword && mark !== undefined) {
          await tx.unsafe(`comment on role ${owning.ident} is '${mark}'`);
        }
        await giveDatabase(tx, owning, database);
        // Again: a run for another database of this server may have ended since the first look.
        if (setsPassword) await refuseServedServer(tx, owning.role.name, database);
      }
      return result;
    });
  } catch (error) {
    if (error instanceof DatabaseRolesError) throw error;
    // The driver's error may hold the statement, and with it the password: only its code goes on.
    throw new DatabaseRolesError('failed', at, sqlstateOf(error));
  }
}
