// `ensureDatabaseRoles` on a server (TS6BS01, docs/design/part-30.md 2.10 stage 3), as an owner
// role like those of Neon and RDS: `createrole createdb`, not a superuser. Roles belong to the
// local server, which every test of the run uses: this file makes roles and databases with names
// of its own (`ts6b_<unix seconds>_<hex>_…`) only, never an `erp_*` role, and drops them.
import { randomBytes } from 'node:crypto';
import { inspect } from 'node:util';
import postgres, { type Sql, type TransactionSql } from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { roles as localRoles } from '../../../../tools/db/lib.mjs';
import {
  DATABASE_ROLES,
  type DatabaseRole,
  DatabaseRolesError,
  ensureDatabaseRoles,
  newRolePassword,
} from '../../src/hosts/roles.ts';
import { unsafeDbEnv } from '../../src/testing.ts';

const PREFIX = `ts6b_${Math.floor(Date.now() / 1000)}_${randomBytes(3).toString('hex')}`;
const OWNER = `${PREFIX}_owner`;
const OWNER_PASSWORD = newRolePassword();
const LEFTOVER_SECONDS = 15 * 60;

const open: Sql[] = [];

/** The local server's URL with another login and database. */
function urlOf(user: string, password: string, database: string): string {
  const url = new URL(unsafeDbEnv('superuser').CLIENT_PLATFORM_DATABASE_URL ?? '');
  if (user) {
    url.username = user;
    url.password = password;
  }
  url.pathname = `/${database}`;
  return url.toString();
}
const connectTo = (url: string): Sql => {
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  open.push(sql);
  return sql;
};
const superuser = connectTo(urlOf('', '', 'postgres'));

/** Drops the databases, then the roles, whose names `mine` accepts. */
async function dropAll(mine: (name: string) => boolean): Promise<void> {
  const databases = await superuser`select datname::text as name from pg_database`;
  for (const { name } of databases) {
    if (mine(name)) await superuser.unsafe(`drop database if exists "${name}" with (force)`);
  }
  const names = (await superuser`select rolname::text as name from pg_roles`)
    .map((r) => String(r.name))
    .filter(mine);
  // The owner last: it made the others.
  names.sort((a, b) => Number(a.endsWith('_owner')) - Number(b.endsWith('_owner')));
  for (const name of names) await superuser.unsafe(`drop role if exists "${name}"`);
}

beforeAll(async () => {
  const oldest = Date.now() / 1000 - LEFTOVER_SECONDS;
  await dropAll((name) => {
    const at = /^ts6b_(\d{10})_/.exec(name)?.[1];
    return at !== undefined && Number(at) < oldest;
  });
  await superuser.unsafe(
    `create role "${OWNER}" login nosuperuser createrole createdb password '${OWNER_PASSWORD}'`,
  );
}, 60_000);

afterAll(async () => {
  for (const sql of open) if (sql !== superuser) await sql.end({ timeout: 5 });
  await dropAll((name) => name.startsWith(`${PREFIX}_`));
  await superuser.end({ timeout: 5 });
}, 60_000);

interface Scene {
  database: string;
  mig: DatabaseRole;
  cli: DatabaseRole;
  bak: DatabaseRole;
  roles: DatabaseRole[];
  /** A connection of the owner role to `database`. */
  owner: Sql;
}

const like = (name: string, as: string): DatabaseRole => {
  const found = DATABASE_ROLES.find((r) => r.name === as);
  if (!found) throw new Error(`no role ${as}`);
  return { ...found, name };
};

let made = 0;
async function newDatabase(): Promise<string> {
  const name = `${PREFIX}_db${++made}`;
  await superuser.unsafe(`create database "${name}" owner "${OWNER}"`);
  return name;
}
const ownerOf = (database: string): Sql => connectTo(urlOf(OWNER, OWNER_PASSWORD, database));

/** A new empty database and role names that do not exist yet. */
async function scene(): Promise<Scene> {
  const database = await newDatabase();
  const mig = like(`${PREFIX}_${made}_mig`, 'erp_migrator');
  const cli = like(`${PREFIX}_${made}_cli`, 'erp_client');
  const bak = like(`${PREFIX}_${made}_bak`, 'erp_backup');
  return { database, mig, cli, bak, roles: [mig, cli, bak], owner: ownerOf(database) };
}

/** Passwords by role name; a role without one gets `null`. */
const passwords = (list: DatabaseRole[]): Record<string, string> =>
  Object.fromEntries(list.map((r) => [r.name, newRolePassword()]));
const from = (given: Record<string, string>) => (r: DatabaseRole) => given[r.name] ?? null;
const keepAll = () => null;

const attributes = async (name: string) => {
  const [row] = await superuser`
    select rolcanlogin, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolreplication
      from pg_roles where rolname = ${name}`;
  return row ? { ...row } : null;
};
const expected = (role: DatabaseRole) => ({
  rolcanlogin: true,
  rolsuper: false,
  rolbypassrls: role.bypassRls,
  rolcreaterole: false,
  rolcreatedb: false,
  rolreplication: false,
});
const groupsOf = async (name: string): Promise<string[]> =>
  (
    await superuser`
      select distinct g.rolname::text as name from pg_auth_members m
        join pg_roles g on g.oid = m.roleid join pg_roles r on r.oid = m.member
       where r.rolname = ${name} order by 1`
  ).map((r) => String(r.name));
const databaseOwner = async (database: string): Promise<string> => {
  const [row] = await superuser`
    select r.rolname::text as name from pg_database d join pg_roles r on r.oid = d.datdba
     where d.datname = ${database}`;
  return String(row?.name);
};
/** Everything a call may change: the stored passwords and attributes, members and the owner. */
const stateOf = async ({ database, roles }: Scene) => ({
  owner: await databaseOwner(database),
  roles: (
    await superuser`select * from pg_authid where rolname in ${superuser(roles.map((r) => r.name))}
                     order by rolname`
  ).map((r) => ({ ...r })),
  members: (
    await superuser`
      select m.* from pg_auth_members m join pg_roles r on r.oid in (m.roleid, m.member)
       where r.rolname in ${superuser(roles.map((r) => r.name))} order by m.oid`
  ).map((r) => ({ ...r })),
});

/** `ok`, or the SQLSTATE of the refused login. */
async function login(name: string, password: string | undefined, database: string) {
  const sql = postgres(urlOf(name, password ?? '', database), { max: 1, onnotice: () => {} });
  try {
    const [row] = await sql`select current_user::text as name`;
    return row?.name === name ? 'ok' : 'another role';
  } catch (error) {
    return (error as { code?: string }).code;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/** The refusal of a call; it holds no password of `given` in any part. */
async function refusal(
  run: Promise<unknown>,
  given: Record<string, string> = {},
): Promise<DatabaseRolesError> {
  const error = await run.then(
    () => {
      throw new Error('accepted');
    },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(DatabaseRolesError);
  const refused = error as DatabaseRolesError;
  expect(refused.cause).toBeUndefined();
  const all = [
    inspect(refused, { depth: 9, showHidden: true }),
    refused.stack,
    JSON.stringify(refused),
  ].join('\n');
  for (const secret of [...Object.values(given), OWNER_PASSWORD]) expect(all).not.toContain(secret);
  expect(all).not.toMatch(/postgres(ql)?:\/\/|create role|alter role/i);
  return refused;
}

describe('ensureDatabaseRoles', { timeout: 60_000 }, () => {
  it('the list holds every role of pnpm db:setup but one, with the attributes it has there', async () => {
    // The import of the place catalogue has nothing on a tenant database (tenancy.md §1.10).
    const { erp_finder_import: platformOnly, ...tenantRoles } = localRoles;
    expect(platformOnly).toBeDefined();
    expect(DATABASE_ROLES.map((r) => r.name)).not.toContain('erp_finder_import');
    for (const name of Object.keys(tenantRoles)) {
      const role = DATABASE_ROLES.find((r) => r.name === name);
      expect(role, name).toBeDefined();
      if (!role) continue;
      expect(await attributes(name), name).toEqual(expected(role));
      expect(await groupsOf(name), name).toEqual([...role.memberOf, ...(role.mayJoin ?? [])]);
    }
  });

  it('makes every role from nothing and gives the database to the migrator', async () => {
    const s = await scene();
    const roles = [s.mig, s.cli];
    const given = passwords(roles);
    const asked: string[] = [];
    const result = await ensureDatabaseRoles(s.owner, {
      database: s.database,
      roles,
      password: (r) => {
        asked.push(r.name);
        return given[r.name] ?? null;
      },
    });
    expect(result).toEqual({
      created: [s.mig.name, s.cli.name],
      passwordSet: [],
      kept: [],
      skipped: [],
    });
    // Asked once per role: a random answer would else be stored as another one than was set.
    expect(asked).toEqual([s.mig.name, s.cli.name]);
    for (const role of roles) {
      expect(await attributes(role.name)).toEqual(expected(role));
      expect(await groupsOf(role.name)).toEqual([]);
      expect(await login(role.name, given[role.name], s.database)).toBe('ok');
      expect(await login(role.name, newRolePassword(), s.database)).toBe('28P01');
    }
    expect(await databaseOwner(s.database)).toBe(s.mig.name);
  });

  it('leaves the owner role unable to become the migrator', async () => {
    const s = await scene();
    const roles = [s.mig, s.cli];
    await ensureDatabaseRoles(s.owner, {
      database: s.database,
      roles,
      password: from(passwords(roles)),
    });
    for (const role of roles) {
      const [row] = await s.owner`select pg_has_role(${role.name}::name, 'SET') as set,
                                         pg_has_role(${role.name}::name, 'USAGE') as usage`;
      expect({ ...row }).toEqual({ set: false, usage: false });
      await expect(s.owner.unsafe(`set role "${role.name}"`)).rejects.toMatchObject({
        code: '42501',
      });
    }
  });

  it('a second run sets new passwords and creates nothing', async () => {
    const s = await scene();
    const roles = [s.mig, s.cli];
    const first = passwords(roles);
    const second = passwords(roles);
    const run = (given: Record<string, string>) =>
      ensureDatabaseRoles(s.owner, { database: s.database, roles, password: from(given) });
    await run(first);
    expect(await run(second)).toEqual({
      created: [],
      passwordSet: [s.mig.name, s.cli.name],
      kept: [],
      skipped: [],
    });
    for (const role of roles) {
      expect(await attributes(role.name)).toEqual(expected(role));
      expect(await login(role.name, second[role.name], s.database)).toBe('ok');
      expect(await login(role.name, first[role.name], s.database)).toBe('28P01');
    }
    expect(await databaseOwner(s.database)).toBe(s.mig.name);
  });

  it('null keeps a password', async () => {
    const s = await scene();
    const roles = [s.mig, s.cli];
    const given = passwords(roles);
    const run = (password: (r: DatabaseRole) => string | null) =>
      ensureDatabaseRoles(s.owner, { database: s.database, roles, password });
    await run(from(given));
    const before = await stateOf(s);
    expect(await run(keepAll)).toEqual({
      created: [],
      passwordSet: [],
      kept: [s.mig.name, s.cli.name],
      skipped: [],
    });
    expect(await stateOf(s)).toEqual(before);
    const changed = newRolePassword();
    expect(await run((r) => (r === s.cli ? changed : null))).toMatchObject({
      passwordSet: [s.cli.name],
      kept: [s.mig.name],
    });
    expect(await login(s.mig.name, given[s.mig.name], s.database)).toBe('ok');
    expect(await login(s.cli.name, changed, s.database)).toBe('ok');
  });

  it('a missing role without a password: refused when required, left out when optional', async () => {
    const s = await scene();
    const given = passwords([s.mig]);
    const before = await stateOf(s);
    const refused = await refusal(
      ensureDatabaseRoles(s.owner, { ...s, password: from(given) }),
      given,
    );
    expect(refused).toMatchObject({ code: 'role_missing', role: s.cli.name });
    // The migrator had been made in the same transaction.
    expect(await stateOf(s)).toEqual(before);
    expect(before.roles).toEqual([]);
    expect(
      await ensureDatabaseRoles(s.owner, { ...s, password: from(passwords([s.mig, s.cli])) }),
    ).toMatchObject({
      created: [s.mig.name, s.cli.name],
      skipped: [{ name: s.bak.name, reason: 'absent' }],
    });
    expect(await attributes(s.bak.name)).toBeNull();
  });

  it.each(['superuser', 'createrole', 'createdb', 'replication', 'bypassrls', 'nologin'])(
    'refuses an existing role that is %s, and changes nothing',
    async (attribute) => {
      const s = await scene();
      await superuser.unsafe(
        `create role "${s.cli.name}" login ${attribute}`.replace(/login nologin/, 'nologin'),
      );
      const before = await stateOf(s);
      const given = passwords(s.roles);
      for (const password of [from(given), from(passwords([s.mig]))]) {
        const refused = await refusal(ensureDatabaseRoles(s.owner, { ...s, password }), given);
        expect(refused).toMatchObject({ code: 'role_unsafe', role: s.cli.name });
      }
      expect(await stateOf(s)).toEqual(before);
      expect(before.owner).toBe(OWNER);
    },
  );

  it('refuses a backup role without its bypassrls, and an existing member of another role', async () => {
    const s = await scene();
    const given = passwords(s.roles);
    const run = () => refusal(ensureDatabaseRoles(s.owner, { ...s, password: from(given) }), given);
    await superuser.unsafe(`create role "${s.bak.name}" login`);
    expect(await run()).toMatchObject({ code: 'role_unsafe', role: s.bak.name });
    await superuser.unsafe(`alter role "${s.bak.name}" bypassrls`);
    await superuser.unsafe(`grant pg_read_all_data, pg_monitor to "${s.bak.name}"`);
    expect(await run()).toMatchObject({ code: 'role_member', role: s.bak.name });
    await superuser.unsafe(`create role "${s.cli.name}" login in role pg_read_all_data`);
    const before = await stateOf(s);
    expect(await run()).toMatchObject({ code: 'role_member', role: s.cli.name });
    expect(await stateOf(s)).toEqual(before);
    expect(before.owner).toBe(OWNER);
  });

  it('takes a migrator that may read the statistics, as a move needs it, and grants that to nobody', async () => {
    const s = await scene();
    const given = passwords(s.roles);
    const run = () => refusal(ensureDatabaseRoles(s.owner, { ...s, password: from(given) }), given);
    await superuser.unsafe(
      `create role "${s.mig.name}" login in role pg_read_all_stats, pg_monitor`,
    );
    expect(await run()).toMatchObject({ code: 'role_member', role: s.mig.name });
    await superuser.unsafe(`revoke pg_monitor from "${s.mig.name}"`);
    await superuser.unsafe(`create role "${s.cli.name}" login in role pg_read_all_stats`);
    expect(await run()).toMatchObject({ code: 'role_member', role: s.cli.name });
    await superuser.unsafe(`revoke pg_read_all_stats from "${s.cli.name}"`);
    const made = await ensureDatabaseRoles(superuser, {
      database: s.database,
      roles: [s.mig, s.cli],
      password: from(given),
    });
    expect(made.passwordSet).toEqual([s.mig.name, s.cli.name]);
    expect(await groupsOf(s.mig.name)).toEqual(['pg_read_all_stats']);
    expect(await groupsOf(s.cli.name)).toEqual([]);
  });

  it('the optional backup role: not permitted for this owner, made by a superuser', async () => {
    const s = await scene();
    const given = passwords(s.roles);
    const run = (owner: Sql) => ensureDatabaseRoles(owner, { ...s, password: from(given) });
    const skipped = [{ name: s.bak.name, reason: 'not_permitted' }];
    expect(await run(s.owner)).toEqual({
      created: [s.mig.name, s.cli.name],
      passwordSet: [],
      kept: [],
      skipped,
    });
    expect(await attributes(s.bak.name)).toBeNull();
    expect(await login(s.cli.name, given[s.cli.name], s.database)).toBe('ok');

    expect(await run(superuser)).toMatchObject({ created: [s.bak.name], skipped: [] });
    expect(await attributes(s.bak.name)).toEqual(expected(s.bak));
    expect(await groupsOf(s.bak.name)).toEqual(['pg_read_all_data']);
    expect(await login(s.bak.name, given[s.bak.name], s.database)).toBe('ok');

    // It exists now, made by another role: this owner may not set its password, and says so.
    const later = passwords(s.roles);
    expect(await ensureDatabaseRoles(s.owner, { ...s, password: from(later) })).toMatchObject({
      passwordSet: [s.mig.name, s.cli.name],
      skipped,
    });
    expect(await login(s.bak.name, given[s.bak.name], s.database)).toBe('ok');
  });

  it('two databases on one server: the second is refused, unless every password is kept', async () => {
    const s = await scene();
    const roles = [s.mig, s.cli];
    const given = passwords(roles);
    await ensureDatabaseRoles(s.owner, { database: s.database, roles, password: from(given) });
    const before = await stateOf(s);

    const second = await newDatabase();
    const owner = ownerOf(second);
    // One new password is enough to refuse, whichever role it is for.
    for (const wanted of [passwords(roles), passwords([s.cli])]) {
      const refused = await refusal(
        ensureDatabaseRoles(owner, { database: second, roles, password: from(wanted) }),
        wanted,
      );
      expect(refused).toMatchObject({ code: 'server_in_use', role: s.mig.name });
    }
    expect(await stateOf(s)).toEqual(before);
    expect(await databaseOwner(second)).toBe(OWNER);
    for (const role of roles) {
      expect(await login(role.name, given[role.name], s.database)).toBe('ok');
    }

    expect(
      await ensureDatabaseRoles(owner, { database: second, roles, password: keepAll }),
    ).toMatchObject({ kept: [s.mig.name, s.cli.name] });
    expect(await databaseOwner(second)).toBe(s.mig.name);
    expect(await databaseOwner(s.database)).toBe(s.mig.name);
    expect(await login(s.cli.name, given[s.cli.name], second)).toBe('ok');
  });

  it('refuses too when the other database gets the roles while the run is under way', async () => {
    const s = await scene();
    const roles = [s.mig, s.cli];
    await superuser.unsafe(`create role "${s.mig.name}" login password 'KeepThis1'`);
    await superuser.unsafe(`grant "${s.mig.name}" to "${OWNER}" with admin true, set false`);
    const other = await newDatabase();
    // The other run ends after this one's first look, before its first change.
    const between = {
      begin: (mode: string, fn: (tx: TransactionSql) => Promise<unknown>) =>
        s.owner.begin(mode, (tx) =>
          fn({
            unsafe: async (text: string, params?: string[]) => {
              if (text.startsWith('alter role')) {
                await superuser.unsafe(`alter database "${other}" owner to "${s.mig.name}"`);
              }
              return tx.unsafe(text, params);
            },
          } as unknown as TransactionSql),
        ),
    } as unknown as Sql;
    const refused = await refusal(
      ensureDatabaseRoles(between, {
        database: s.database,
        roles,
        password: from(passwords(roles)),
      }),
    );
    expect(refused.code).toBe('server_in_use');
    expect(await databaseOwner(other)).toBe(s.mig.name);
    expect(await login(s.mig.name, 'KeepThis1', other)).toBe('ok');
    expect(await attributes(s.cli.name)).toBeNull();
  });

  it('writes its mark as the owner role, keeps it, and refuses the roles of another mark', async () => {
    const at = await scene();
    const { database, mig, roles, owner } = at;
    const required = roles.filter((r) => r.required);
    const run = (mark: string) =>
      ensureDatabaseRoles(owner, {
        database,
        roles: required,
        mark,
        password: from(passwords(roles)),
      });
    const read = async () => {
      const [row] = await superuser`
        select shobj_description(oid, 'pg_authid') as mark from pg_roles where rolname = ${mig.name}`;
      return row?.mark;
    };
    await run('erp:acme:1');
    expect(await read()).toBe('erp:acme:1');
    await run('erp:acme:1');
    const before = await stateOf(at);
    await expect(run('erp:acme:2')).rejects.toMatchObject({
      code: 'marked_for_another',
      role: mig.name,
    });
    expect([await stateOf(at), await read()]).toEqual([before, 'erp:acme:1']);
    // It is written into a statement: nothing but a mark gets there.
    await expect(run("x' ; drop")).rejects.toMatchObject({ code: 'failed' });
  });

  it('a run that fails leaves no role, and its error holds an SQLSTATE and no password', async () => {
    const s = await scene();
    const given = passwords(s.roles);
    const before = await stateOf(s);
    // A required role the owner may not make: the statement that fails holds the password.
    const roles = [s.mig, s.cli, { ...s.bak, required: true }];
    const denied = await refusal(
      ensureDatabaseRoles(s.owner, { database: s.database, roles, password: from(given) }),
      given,
    );
    expect(denied).toMatchObject({ code: 'failed', role: s.bak.name, sqlstate: '42501' });
    expect(denied.message).toBe(
      `the login roles could not be made (role ${s.bak.name}, SQLSTATE 42501)`,
    );
    const absent = await refusal(
      ensureDatabaseRoles(s.owner, {
        database: `${PREFIX}_nowhere`,
        roles: [s.mig, s.cli],
        password: from(given),
      }),
      given,
    );
    expect(absent).toMatchObject({ code: 'failed', role: s.mig.name, sqlstate: '3D000' });
    // An optional role is left out for 42501 only: any other error of it fails the run.
    const noGroup = await refusal(
      ensureDatabaseRoles(superuser, {
        database: s.database,
        roles: [s.mig, s.cli, { ...s.bak, memberOf: [`${PREFIX}_no_group`] }],
        password: from(given),
      }),
      given,
    );
    expect(noGroup).toMatchObject({ code: 'failed', role: s.bak.name, sqlstate: '42704' });
    // A connection that cannot be opened: no SQLSTATE of the driver's own codes, no address.
    const wrong = connectTo(urlOf(OWNER, 'WrongSecret1', s.database));
    const closed = await refusal(ensureDatabaseRoles(wrong, { ...s, password: from(given) }), {
      ...given,
      wrong: 'WrongSecret1',
    });
    expect(closed).toMatchObject({ code: 'failed', sqlstate: '28P01' });
    expect(await stateOf(s)).toEqual(before);
    expect(before.roles).toEqual([]);
  });
});
