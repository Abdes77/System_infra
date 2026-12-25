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
import { unsafeRoleReason } from '../../src/role-safety.ts';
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

/** A role of its own for each refusal: what is planted, and the reason the check answers. */
const CASES: {
  word: string;
  attrs?: string;
  plant?: (role: string) => string[];
  reason: string;
}[] = [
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
  { word: 'haslogin', plant: (r) => [`grant ${r} to ${name('login')}`], reason: 'has-member' },
  // The holder of the ADMIN option alone can give itself the rest.
  {
    word: 'hasadmin',
    plant: (r) => [`grant ${r} to ${name('login')} with admin true, inherit false, set false`],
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
/** Roles that are safe although something is near them. */
const SAFE: { word: string; plant?: (role: string) => string[] }[] = [
  { word: 'bare' },
  // A group nobody signs in through.
  { word: 'togroup', plant: (r) => [`grant ${r} to ${name('empty')}`] },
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
  for (const c of [...CASES, ...SAFE] as typeof CASES) {
    await run(`create role ${name(c.word)} login ${c.attrs ?? ''} password '${PASSWORD}'`);
    for (const statement of c.plant?.(name(c.word)) ?? []) await run(statement);
  }
}, SCRATCH_TIMEOUT_MS);

afterEach(() => {
  vi.unstubAllEnvs();
  resetRegistryCaches();
});

afterAll(async () => {
  await admin?.end({ timeout: 5 });
  dropScratch(scratch);
  // With its database gone, nothing is owned by or granted to a role of this file any more.
  const left = superuserSql(
    `select rolname from pg_roles where rolname like 'scratch\\_ops\\_%\\_${tag}'`,
  );
  for (const role of left.split('\n').filter(Boolean)) superuserSql(`drop role ${role}`);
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

  it.each(SAFE)('passes a role: $word, in both forms', async ({ word }) => {
    expect(await unsafeRoleReason(superuser(), name(word), 'ops')).toBeNull();
    stub(opsAs(name(word)));
    expect(await answer('ops')).toBe('safe');
  });

  it('lets erp_migrator be a member, and who is one only through it', async () => {
    // In a transaction that is rolled back: erp_migrator is shared with every other test file.
    const undo = new Error('undo');
    const role = name('bare');
    await superuser()
      .begin(async (tx) => {
        await tx.unsafe(`grant ${role} to erp_migrator`);
        expect(await unsafeRoleReason(tx, role, 'ops')).toBeNull();
        await tx.unsafe(`grant erp_migrator to ${name('login')}`);
        expect(await unsafeRoleReason(tx, role, 'ops')).toBeNull();
        await tx.unsafe(`grant ${role} to ${name('login')}`);
        expect(await unsafeRoleReason(tx, role, 'ops')).toBe('has-member');
        throw undo;
      })
      .catch((error: unknown) => {
        if (error !== undo) throw error;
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
    for (const word of ['createrole', 'createdb', 'replication', 'ofgroup', 'haslogin', 'owner']) {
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
    const PLAIN_REASONS = CASES.slice(0, 7);
    for (const { word, reason } of PLAIN_REASONS) {
      expect(await plainRoleProblem(superuser(), name(word)), word).toBe(reason);
    }
    for (const { word } of [...CASES.slice(7), ...SAFE]) {
      expect(await plainRoleProblem(superuser(), name(word)), word).toBeNull();
    }
  });
});
