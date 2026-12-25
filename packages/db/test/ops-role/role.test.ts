// The login role `erp_ops` (docs/contracts/tenancy.md §1, §1.1, §4.1, §4.3): its flags, that it holds
// nothing yet, how the package connects as it, and what the check of a role refuses for it, over the
// addresses of the environment (`assertSafeDbRole`) and over an open connection (`unsafeRoleReason`).
//
// The unsafe roles are roles of this file (never `erp_*`, whose list other files read), and what they
// own or hold lies in a scratch database of this file, never in the shared test databases.
import { randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { checkCredentialUrl, setCredential } from '../../../../tools/db/databases.mjs';
import { roles as setupRoles } from '../../../../tools/db/lib.mjs';
import { type Env, loadDbEnv, localDbEnv } from '../../src/env.ts';
import {
  assertSafeDbRole,
  getTenantDb,
  loadSecretKeys,
  plainRoleProblem,
  platformApi,
  UnsafeDbRoleError,
} from '../../src/index.ts';
import { JSON_TYPES } from '../../src/json-types.ts';
import { databaseUrl, resetRegistryCaches } from '../../src/registry.ts';
import { roleAdministrators, unsafeRoleReason } from '../../src/role-safety.ts';
import {
  dbUrlEnv,
  LOCAL_SUPERUSER,
  newTenantId,
  reportingStandInEnv,
  tenantDatabases,
  withConn,
  withTempObjects,
} from '../../src/testing.ts';
import { rightsOf } from '../finder-import.ts';
import {
  createScratch,
  dropScratch,
  envFor,
  platformUrlFor,
  SCRATCH_TIMEOUT_MS,
  superuserSql,
} from '../registry/scratch.ts';

const tag = randomBytes(4).toString('hex');
const PASSWORD = 'scratch_local';
const name = (word: string) => `scratch_ops_${word}_${tag}`;

/** A membership with the ADMIN option alone: what PostgreSQL 16 gives the role that makes another. */
const ADMIN_ONLY = 'with admin true, inherit false, set false';
/** The statements that make `role` as the role `maker`, which has CREATEROLE and is no superuser. */
const madeBy = (maker: string, role: string, attrs = '', selfGrant = ''): string[] => [
  `set session authorization ${maker}`,
  `set createrole_self_grant = '${selfGrant}'`,
  `create role ${role} login ${attrs} password '${PASSWORD}'`,
  'reset createrole_self_grant',
  'reset session authorization',
];

interface Case {
  word: string;
  attrs?: string;
  /** Makes the role, where the plain `create role` of the superuser does not serve. */
  make?: (role: string) => string[];
  plant?: (role: string) => string[];
}

/** A role of its own for each refusal: what is planted, and the reason the check answers. */
const CASES: (Case & { reason: string })[] = [
  { word: 'super', attrs: 'superuser', reason: 'superuser' },
  { word: 'bypass', attrs: 'bypassrls', reason: 'bypassrls' },
  { word: 'createrole', attrs: 'createrole', reason: 'createrole' },
  { word: 'createdb', attrs: 'createdb', reason: 'createdb' },
  { word: 'replication', attrs: 'replication', reason: 'replication' },
  { word: 'ofgroup', plant: (r) => [`grant ${name('group')} to ${r}`], reason: 'member-of-role' },
  // Not even a membership that gives nothing by itself.
  {
    word: 'noinherit',
    plant: (r) => [`grant ${name('group')} to ${r} with inherit false, set false`],
    reason: 'member-of-role',
  },
  // Nor the ADMIN option alone: what the role holds in another role is refused in every form.
  {
    word: 'ofadmin',
    plant: (r) => [`grant ${name('group')} to ${r} ${ADMIN_ONLY}`],
    reason: 'member-of-role',
  },
  { word: 'haslogin', plant: (r) => [`grant ${r} to ${name('login')}`], reason: 'has-member' },
  // A group nobody signs in through is a full member all the same.
  { word: 'hasgroup', plant: (r) => [`grant ${r} to ${name('empty')}`], reason: 'has-member' },
  // INHERIT or SET, also alone and also for a role that manages roles.
  {
    word: 'hasset',
    plant: (r) => [`grant ${r} to ${name('maker')} with admin false, inherit false, set true`],
    reason: 'has-member',
  },
  {
    word: 'hasinherit',
    plant: (r) => [`grant ${r} to ${name('maker')} with admin false, inherit true, set false`],
    reason: 'has-member',
  },
  {
    word: 'hasadminset',
    plant: (r) => [`grant ${r} to ${name('maker')} with admin true, inherit false, set true`],
    reason: 'has-member',
  },
  // A membership without any option: nothing needs it.
  {
    word: 'hasnone',
    plant: (r) => [`grant ${r} to ${name('maker')} with admin false, inherit false, set false`],
    reason: 'has-member',
  },
  // The ADMIN option alone, held by a role that manages no roles: it can give itself the rest.
  {
    word: 'hasadmin',
    plant: (r) => [`grant ${r} to ${name('login')} ${ADMIN_ONLY}`],
    reason: 'has-member',
  },
  // PostgreSQL's `createrole_self_grant`: the maker is a full member as well, by its own grant.
  {
    word: 'hasselfgrant',
    make: (r) => madeBy(name('maker'), r, '', 'set, inherit'),
    reason: 'has-member',
  },
  // The role that manages it is fine by itself (`SAFE`), but a login role is a member of that one.
  {
    word: 'hasbehind',
    plant: (r) => [
      `create role ${name('makerb')} login createrole password '${PASSWORD}'`,
      `grant ${r} to ${name('makerb')} ${ADMIN_ONLY}`,
      `grant ${name('makerb')} to ${name('login')}`,
    ],
    reason: 'has-member',
  },
  {
    word: 'hasnested',
    plant: (r) => [
      `create role ${name('between')} nologin`,
      `grant ${r} to ${name('between')}`,
      `grant ${name('between')} to ${name('login')}`,
    ],
    reason: 'has-member',
  },
  {
    word: 'owner',
    plant: (r) => [
      `create table public.ops_owned (a int)`,
      `alter table public.ops_owned owner to ${r}`,
    ],
    reason: 'owns-table',
  },
  {
    word: 'staff',
    plant: (r) => [`create table staff.ops_t (a int)`, `grant select on staff.ops_t to ${r}`],
    reason: 'platform-privilege',
  },
  {
    word: 'auth',
    plant: (r) => [`create table auth.ops_t (a int)`, `grant delete on auth.ops_t to ${r}`],
    reason: 'platform-privilege',
  },
  {
    word: 'platform',
    plant: (r) => [
      `create table platform.ops_t (a int, b int)`,
      `grant update (b) on platform.ops_t to ${r}`,
    ],
    reason: 'platform-privilege',
  },
];
/**
 * Roles that are safe, with the roles that manage each (`roleAdministrators`). The memberships here
 * are the ones a host leaves no way around: PostgreSQL 16 makes a role with CREATEROLE that is no
 * superuser a member of each role it makes, with the ADMIN option alone, and lets nobody but a
 * superuser take that back.
 */
const SAFE: (Case & { administrators: string[] })[] = [
  { word: 'bare', administrators: [] },
  // Made as a host's owner role makes it: by SQL, as a role with CREATEROLE.
  { word: 'made', make: (r) => madeBy(name('maker'), r), administrators: ['maker'] },
  // The role that made it was itself made by such a role.
  {
    word: 'madetwice',
    make: (r) => [
      ...madeBy(name('maker'), name('makertwo'), 'createrole'),
      ...madeBy(name('makertwo'), r),
    ],
    administrators: ['maker', 'makertwo'],
  },
  // A superuser that was given the ADMIN option alone.
  {
    word: 'adminsuper',
    plant: (r) => [`grant ${r} to ${name('super')} ${ADMIN_ONLY}`],
    administrators: ['super'],
  },
];

let scratch = '';
let admin: ReturnType<typeof postgres> | undefined;
const superuser = () => {
  if (!admin) throw new Error('no connection');
  return admin;
};

/** The addresses of erp_ops, both at the scratch database, signing in as `role`. */
const opsAs = (role: string): Record<string, string> => {
  const url = platformUrlFor('ops', scratch, { name: role, password: PASSWORD }).toString();
  return { ...dbUrlEnv('platform', { url }, 'ops'), ...dbUrlEnv('tenant', { url }, 'ops') };
};
const stub = (env: Record<string, string>) => {
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
};
/** What `assertSafeDbRole(kind)` says: `safe`, its reason, or the error it was not meant to give. */
const answer = (kind: 'admin' | 'ops'): Promise<string> =>
  assertSafeDbRole(kind).then(
    () => 'safe',
    (e: unknown) => (e instanceof UnsafeDbRoleError ? e.reason : `other: ${String(e)}`),
  );

beforeAll(async () => {
  scratch = await createScratch('erp_ts6a_ops_');
  admin = postgres(platformUrlFor('migrator', scratch, LOCAL_SUPERUSER).toString(), {
    max: 1,
    onnotice: () => {},
    types: JSON_TYPES,
  });
  const run = (statement: string) => superuser().unsafe(statement);
  await run(`create role ${name('group')} nologin`);
  await run(`create role ${name('empty')} nologin`);
  await run(`create role ${name('login')} login password '${PASSWORD}'`);
  // A role that manages roles and is no superuser, as the owner role of a hosted database.
  await run(`create role ${name('maker')} login createrole password '${PASSWORD}'`);
  for (const c of [...CASES, ...SAFE] as Case[]) {
    const role = name(c.word);
    const make = c.make?.(role) ?? [
      `create role ${role} login ${c.attrs ?? ''} password '${PASSWORD}'`,
    ];
    for (const statement of [...make, ...(c.plant?.(role) ?? [])]) await run(statement);
  }
}, SCRATCH_TIMEOUT_MS);

afterEach(() => {
  vi.unstubAllEnvs();
  resetRegistryCaches();
});

afterAll(async () => {
  await admin?.end({ timeout: 5 });
  dropScratch(scratch);
  // With its database gone, nothing is owned by or granted to a role of this file any more. In one
  // statement: some of them are members of one another.
  const left = superuserSql(
    `select rolname from pg_roles where rolname like 'scratch\\_ops\\_%\\_${tag}'`,
  );
  const roles = left.split('\n').filter(Boolean);
  if (roles.length > 0) superuserSql(`drop role ${roles.join(', ')}`);
}, SCRATCH_TIMEOUT_MS);

describe('erp_ops as `pnpm db:setup` makes it', () => {
  it('has the flags of the other app roles, is a member of no role and has no member', async () => {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select r.rolname::text as role, r.rolcanlogin, r.rolsuper, r.rolbypassrls, r.rolcreaterole,
                r.rolcreatedb, r.rolreplication, r.rolinherit, r.rolconnlimit,
                (select count(*)::int from pg_auth_members m
                  where m.member = r.oid or m.roleid = r.oid) as members
           from pg_roles r where r.rolname in ('erp_ops', 'erp_admin', 'erp_client') order by 1`,
      ),
    );
    const plain = {
      rolcanlogin: true,
      rolsuper: false,
      rolbypassrls: false,
      rolcreaterole: false,
      rolcreatedb: false,
      rolreplication: false,
      rolinherit: true,
      rolconnlimit: -1,
      members: 0,
    };
    expect(rows).toEqual(
      ['erp_admin', 'erp_client', 'erp_ops'].map((role) => ({ role, ...plain })),
    );
    expect(setupRoles.erp_ops).toBe(
      new URL(localDbEnv('dev').OPS_TENANT_DATABASE_URL ?? '').password,
    );
  });

  it('signs in through its own addresses, on the platform and on every tenant database', async () => {
    for (const target of ['platform', ...tenantDatabases().map((d) => d.target)] as const) {
      const rows = await withConn('ops', target, (c) =>
        c.query('select current_user::text as cu, session_user::text as su'),
      );
      expect(rows, target).toEqual([{ cu: 'erp_ops', su: 'erp_ops' }]);
    }
  });

  it('holds nothing but what PUBLIC has, or besides exactly the two registry functions', async () => {
    const PUBLIC = ['CONNECT on database', 'USAGE on schema public'];
    // A database built after the role was made: 3000_database_registry.sql grants both.
    const REGISTRY = [
      'EXECUTE on platform_api.database_endpoint',
      'EXECUTE on platform_api.databases_list',
    ];
    const allowed = [PUBLIC, [...PUBLIC, ...REGISTRY].sort()];
    for (const target of ['platform', ...tenantDatabases().map((d) => d.target)] as const) {
      const held = await withConn('migrator', target, (c) => rightsOf(c, 'erp_ops'));
      expect(allowed, `${target}: ${held.join(', ')}`).toContainEqual(held);
    }
  });

  it('is what getTenantDb and platformApi connect as when they are asked for it', async () => {
    // It holds no function of the platform yet, so both are refused by the database; with a fallback
    // to the address of another role they would answer.
    await expect(platformApi('ops').tenant_runtime(newTenantId())).rejects.toThrow(
      /permission denied/,
    );
    await expect(getTenantDb(newTenantId(), 'ops').read(async () => 1)).rejects.toThrow(
      /permission denied/,
    );
    for (const key of ['OPS_PLATFORM_DATABASE_URL', 'OPS_TENANT_DATABASE_URL']) vi.stubEnv(key, '');
    await expect(getTenantDb(newTenantId(), 'ops').read(async () => 1)).rejects.toThrow(
      /OPS_PLATFORM_DATABASE_URL is not set/,
    );
  });

  it('the helpers of the tests know it', async () => {
    const [row] = await withTempObjects('ops', 'tenant', async (c) => {
      await c.query('create temporary table ops_t (a int)');
      return c.query<{ me: string }>(
        'select session_user::text as me from ops_t right join (select 1) x on true',
      );
    });
    expect(row).toEqual({ me: 'erp_ops' });
    const url = reportingStandInEnv(
      'main',
      'erp_ops_copy',
      'main',
      'ops',
    ).REPORTING_TENANT_DATABASE_URL;
    expect(new URL(url ?? '').username).toBe('erp_ops');
  }, 30_000);
});

describe('a registry credential of role ops', () => {
  it('is set by db:databases, and only erp_ops reads it back', async () => {
    const id = `ops${tag}`;
    const env: Env = {
      ...envFor(scratch),
      DATABASE_SECRET_KEYS: `k1:${randomBytes(32).toString('base64')}`,
    };
    const url = `postgres://erp_ops:${randomBytes(9).toString('hex')}@db.example.test:5432/erp_db`;
    expect(checkCredentialUrl(url, 'ops')).toBe(url);
    expect(() => checkCredentialUrl(url, 'admin')).toThrow('the user of the URL is not erp_admin');
    const sql = superuser();
    await sql.unsafe(
      `insert into platform.databases (id, region, kind, host, state)
       values ($1, 'eu', 'shared', 'local', 'active')`,
      [id],
    );
    await setCredential(sql, { id, role: 'ops' }, url, loadSecretKeys(env));
    // What the migration after the role gives (T12HS02); the functions tell the caller by who signed in.
    await sql.unsafe('grant usage on schema platform_api to erp_ops');
    await sql.unsafe(
      `grant execute on function platform_api.databases_list(), platform_api.database_endpoint(text)
         to erp_ops`,
    );
    expect(await databaseUrl(id, 'ops', env)).toBe(url);
    await expect(databaseUrl(id, 'admin', env)).rejects.toThrow(`no tenant database "${id}"`);
    // The environment of the role still wins.
    expect(await databaseUrl('main', 'ops', env)).toBe(loadDbEnv('ops', env).tenantUrls.main);
  });
});

describe('the safety check of kind ops', () => {
  it('passes for erp_ops, over the environment and over an open connection', async () => {
    expect(await answer('ops')).toBe('safe');
    expect(await unsafeRoleReason(superuser(), 'erp_ops', 'ops')).toBeNull();
  });

  it.each(CASES)('refuses a role: $word ($reason), in both forms', async ({ word, reason }) => {
    expect(await unsafeRoleReason(superuser(), name(word), 'ops')).toBe(reason);
    stub(opsAs(name(word)));
    expect(await answer('ops')).toBe(reason);
  });

  it.each(SAFE)(
    'passes a role: $word, in both forms, and names who manages it',
    async ({ word, administrators }) => {
      expect(await unsafeRoleReason(superuser(), name(word), 'ops')).toBeNull();
      expect(await roleAdministrators(superuser(), name(word))).toEqual(
        administrators.map(name).sort(),
      );
      stub(opsAs(name(word)));
      expect(await answer('ops')).toBe('safe');
    },
  );

  it('the memberships it passes are the ones PostgreSQL made, with the ADMIN option alone', async () => {
    const rows = await superuser().unsafe(
      `select m.roleid::regrole::text as role, m.member::regrole::text as member,
              m.admin_option, m.inherit_option, m.set_option, m.grantor = 10 as by_bootstrap
         from pg_auth_members m where m.roleid::regrole::text = any($1::text[]) order by 1, 2, 5`,
      [[name('made'), name('makertwo'), name('madetwice'), name('hasselfgrant')]],
    );
    const made = { admin_option: true, inherit_option: false, set_option: false };
    expect(rows).toEqual([
      // Two memberships: the one PostgreSQL made, and the maker's own grant to itself.
      { role: name('hasselfgrant'), member: name('maker'), ...made, by_bootstrap: true },
      {
        role: name('hasselfgrant'),
        member: name('maker'),
        admin_option: false,
        inherit_option: true,
        set_option: true,
        by_bootstrap: false,
      },
      { role: name('made'), member: name('maker'), ...made, by_bootstrap: true },
      { role: name('madetwice'), member: name('makertwo'), ...made, by_bootstrap: true },
      { role: name('makertwo'), member: name('maker'), ...made, by_bootstrap: true },
    ]);
    // The maker cannot give its membership back: the reason the check lets it stand.
    const sql = postgres(
      platformUrlFor('ops', scratch, { name: name('maker'), password: PASSWORD }).toString(),
      { max: 1, onnotice: () => {}, types: JSON_TYPES },
    );
    try {
      await sql.unsafe(`revoke ${name('made')} from ${name('maker')}`);
      await sql.unsafe(`revoke admin option for ${name('made')} from ${name('maker')}`);
    } finally {
      await sql.end({ timeout: 5 });
    }
    expect(await roleAdministrators(superuser(), name('made'))).toEqual([name('maker')]);
    expect(await unsafeRoleReason(superuser(), name('made'), 'ops')).toBeNull();
  });

  it('names the members of a role it refuses too, and never the migrator', async () => {
    expect(await roleAdministrators(superuser(), name('haslogin'))).toEqual([name('login')]);
    expect(await roleAdministrators(superuser(), name('hasbehind'))).toEqual(
      [name('login'), name('makerb')].sort(),
    );
    expect(await roleAdministrators(superuser(), name('nobody'))).toEqual([]);
    expect(await roleAdministrators(superuser(), 'erp_ops')).toEqual([]);
  });

  /**
   * Runs `fn` in a transaction of the superuser that is rolled back: the roles `erp_*` are shared
   * with every other test file, which read their memberships, so nothing about them is committed.
   */
  const undone = async (fn: (tx: postgres.TransactionSql) => Promise<void>) => {
    const undo = new Error('undo');
    await superuser()
      .begin(async (tx) => {
        await fn(tx);
        throw undo;
      })
      .catch((error: unknown) => {
        if (error !== undo) throw error;
      });
  };
  /** The check over `tx`, asked twice: as the superuser, then as the role itself with its own rights. */
  const bothWays = async (tx: postgres.TransactionSql, role: string) => {
    const asked = await unsafeRoleReason(tx, role, 'ops');
    await tx.unsafe(`set local session authorization ${role}`);
    const [me] = await tx.unsafe('select current_user::text as name');
    expect(me?.name).toBe(role);
    const own = await unsafeRoleReason(tx, role, 'ops');
    await tx.unsafe('reset session authorization');
    return [asked, own];
  };

  it.each(['erp_admin', 'erp_client', 'erp_dispatch', 'erp_finder_import'])(
    'refuses %s as a member, in every form of a membership',
    async (app) => {
      const role = name('bare');
      for (const form of [
        ADMIN_ONLY,
        '',
        'with admin false, inherit false, set true',
        'with admin false, inherit true, set false',
        'with admin false, inherit false, set false',
      ]) {
        await undone(async (tx) => {
          await tx.unsafe(`grant ${role} to ${app} ${form}`);
          expect(await bothWays(tx, role), form).toEqual(['has-member', 'has-member']);
        });
      }
      // Behind the role that manages the role: a member of that one reaches it too.
      await undone(async (tx) => {
        await tx.unsafe(`grant ${name('maker')} to ${app} ${ADMIN_ONLY}`);
        expect(await bothWays(tx, name('made'))).toEqual(['has-member', 'has-member']);
      });
      expect(await unsafeRoleReason(superuser(), role, 'ops')).toBeNull();
      expect(await unsafeRoleReason(superuser(), name('made'), 'ops')).toBeNull();
    },
  );

  it('refuses a role of the application by its name, also one that manages roles', async () => {
    // Made and gone in one transaction: no other session ever sees a role named `erp_*` of this file.
    const app = `erp_scratch_ops_${tag}`;
    const other = `scratch_ops_other_${tag}`;
    await undone(async (tx) => {
      await tx.unsafe(`create role ${app} login createrole`);
      await tx.unsafe(`create role ${other} login createrole`);
      await tx.unsafe(`grant ${name('bare')} to ${other} ${ADMIN_ONLY}`);
      expect(await bothWays(tx, name('bare'))).toEqual([null, null]);
      await tx.unsafe(`grant ${name('bare')} to ${app} ${ADMIN_ONLY}`);
      expect(await bothWays(tx, name('bare'))).toEqual(['has-member', 'has-member']);
      expect(await roleAdministrators(tx, name('bare'))).toEqual([app, other].sort());
    });
    expect(await roleAdministrators(superuser(), name('bare'))).toEqual([]);
  });

  it('lets erp_migrator be a member, and who is one only through it', async () => {
    const role = name('bare');
    await undone(async (tx) => {
      await tx.unsafe(`grant ${role} to erp_migrator`);
      expect(await bothWays(tx, role)).toEqual([null, null]);
      await tx.unsafe(`grant erp_migrator to ${name('login')}`);
      expect(await bothWays(tx, role)).toEqual([null, null]);
      expect(await roleAdministrators(tx, role)).toEqual([]);
      await tx.unsafe(`grant ${role} to ${name('login')}`);
      expect(await bothWays(tx, role)).toEqual(['has-member', 'has-member']);
    });
    expect(await unsafeRoleReason(superuser(), role, 'ops')).toBeNull();
  });

  it('refuses the addresses of erp_admin, erp_migrator and a superuser under the OPS_ names', async () => {
    const as = (role: 'admin' | 'migrator') => ({
      ...dbUrlEnv('platform', { url: platformUrlFor(role, scratch).toString() }, 'ops'),
      ...dbUrlEnv('tenant', { url: platformUrlFor(role, scratch).toString() }, 'ops'),
    });
    stub(as('admin'));
    expect(await answer('ops')).toBe('platform-privilege');
    stub(as('migrator'));
    expect(await answer('ops')).toBe('owns-table');
    expect(await unsafeRoleReason(superuser(), LOCAL_SUPERUSER.name, 'ops')).toBe('superuser');
    expect(await unsafeRoleReason(superuser(), name('nobody'), 'ops')).toBe('superuser');
  });

  it('checks every tenant address, not only the first', async () => {
    stub({ OPS_TENANT_DATABASE_URL_ZZ: opsAs(name('owner')).OPS_TENANT_DATABASE_URL ?? '' });
    expect(await answer('ops')).toBe('owns-table');
  });

  it('is rejected with the name of a missing address, before anything is opened', async () => {
    vi.stubEnv('OPS_TENANT_DATABASE_URL', '');
    await expect(assertSafeDbRole('ops')).rejects.toThrow('OPS_TENANT_DATABASE_URL is not set');
  });

  it('asks its further rules of kind ops only: kind admin answers as before', async () => {
    for (const word of [
      'createrole',
      'createdb',
      'replication',
      'ofgroup',
      'haslogin',
      'hasadmin',
      'owner',
    ]) {
      expect(await unsafeRoleReason(superuser(), name(word), 'admin'), word).toBeNull();
    }
    const url = platformUrlFor('admin', scratch, { name: name('createdb'), password: PASSWORD });
    stub({
      ...dbUrlEnv('platform', { url: url.toString() }, 'admin'),
      ...dbUrlEnv('tenant', { url: url.toString() }, 'admin'),
    });
    expect(await answer('admin')).toBe('safe');
  });
});

describe('plainRoleProblem', () => {
  it('answers for any role name, over any connection', async () => {
    for (const role of [
      'erp_ops',
      'erp_admin',
      'erp_client',
      'erp_dispatch',
      'erp_finder_import',
    ]) {
      expect(await plainRoleProblem(superuser(), role), role).toBeNull();
    }
    expect(await plainRoleProblem(superuser(), name('nobody'))).toBe('no-role');
    // As a role without any right of its own: the catalog tells it all the same.
    const sql = postgres(platformUrlFor('ops', scratch).toString(), {
      max: 1,
      onnotice: () => {},
      types: JSON_TYPES,
    });
    try {
      expect(await plainRoleProblem(sql, 'erp_admin')).toBeNull();
      expect(await plainRoleProblem(sql, LOCAL_SUPERUSER.name)).toBe('superuser');
    } finally {
      await sql.end({ timeout: 5 });
    }
  });

  it('finds each flag and a membership, and nothing else', async () => {
    // Who is a member of the role, and what it owns or holds, is not the matter of this function.
    const OTHER = ['has-member', 'owns-table', 'platform-privilege'];
    const plain = CASES.filter((c) => !OTHER.includes(c.reason));
    expect(plain.map((c) => c.word)).toEqual([
      'super',
      'bypass',
      'createrole',
      'createdb',
      'replication',
      'ofgroup',
      'noinherit',
      'ofadmin',
    ]);
    for (const { word, reason } of plain) {
      expect(await plainRoleProblem(superuser(), name(word)), word).toBe(reason);
    }
    for (const { word } of [...CASES.filter((c) => OTHER.includes(c.reason)), ...SAFE]) {
      expect(await plainRoleProblem(superuser(), name(word)), word).toBeNull();
    }
  });
});
