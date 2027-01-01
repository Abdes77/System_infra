// Pools by registry entry (TS6AS04b, docs/design/part-30.md 2.3): one pool per URL, at most
// `TENANT_POOL_MAX` of them with the least recently used ended first; the size of a pool by the
// kind of its database; an id of the environment opens without the registry; `tenantPool` stays
// synchronous and answers from the warm credential cache only; an authentication failure
// (SQLSTATE 28P01) of a sealed URL drops the pool and the credential and fetches it once more.
// Pools are proven with `openTenantPool` and a raw `select 1`, not with tenant transactions; the
// one transaction case only shows that the caller's function never runs twice. Registry rows live
// in a platform database of this file's own (a copy of the scratch template), and every sealed URL
// points at that database. No password of a shared role is ever changed: the rotation case
// creates a login role of its own and drops it. Every key, password and id is made at run time.
import { randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { isDbUnavailable, raisedInTransaction } from '../../src/connection-failure.ts';
import { UnknownDatabaseError } from '../../src/contract.ts';
import type { Env } from '../../src/env.ts';
import { newId } from '../../src/id.ts';
import { closeTenantUnless } from '../../src/purge.ts';
import { queueReader, readinessFigures } from '../../src/queue-figures.ts';
import {
  databaseUrl,
  listDatabases,
  resetRegistryCaches,
  tenantDatabaseIds,
} from '../../src/registry.ts';
import { credentialAad, loadSecretKeys, type RingKey, sealSecret } from '../../src/seal.ts';
import {
  endTenantPools,
  openTenantPool,
  reportingPool,
  type Sql,
  tenantDbFor,
  tenantPool,
  tenantStatement,
} from '../../src/tenant-db.ts';
import { closeConnections } from '../../src/testing.ts';
import {
  createScratch,
  dropScratch,
  envFor,
  platformUrlFor,
  SCRATCH_TIMEOUT_MS,
  superuserSql,
} from './scratch.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const SCRATCH_PREFIX = 'erp_ts6a_pools_';
const run = `r${randomBytes(4).toString('hex')}`;
const id = (suffix: string): string => `${run}${suffix}`;
const secret = (): string => randomBytes(12).toString('hex');

// Databases the client's environment names, without a credential.
const EA = id('ea');
const EB = id('eb');
const EC = id('ec');
// Registry databases with a sealed credential of the client.
const SH = id('sh'); // shared
const DE = id('de'); // dedicated
const RE = id('re'); // restore
const W = id('w'); // shared: its credential is sealed with a wrong password, then corrected
const ROT = id('rot'); // shared: reached as a login role of this file, whose password rotates

/**
 * The login role of the rotation case: `<prefix><unix seconds>_<random>`, dropped at the end. Never
 * `erp_…`: roles belong to the whole server, and `probeIsolation` and grants.test.ts, which run
 * beside this file, take every `erp_` login role for one of the platform's (a member of
 * erp_client is a defect there).
 */
const ROLE_PREFIX = 'ts6a_pools_';
const loginRole = (): string =>
  `${ROLE_PREFIX}${Math.floor(Date.now() / 1000)}_${randomBytes(4).toString('hex')}`;
/** One for each app role whose credential rotates here. */
const rotRoles = { client: loginRole(), admin: loginRole() };

let scratch = '';
let env: Env = {};
let keys: RingKey[] = [];
let migrator: ReturnType<typeof postgres> | undefined;
/** Every password this file made; none may appear in an error. */
const secrets: string[] = [];

/**
 * A URL of the scratch database as the client (or `as`), told apart from the others by its
 * `application_name`, so each opens a pool of its own.
 */
function scratchUrl(app: string, as?: { name: string; password: string }): string {
  const url = platformUrlFor('client', scratch, as);
  url.searchParams.set('application_name', `pools_${app}`);
  return url.toString();
}

/** The client's URL of the scratch database with a password made now, which nothing accepts. */
function wrongUrl(app: string): string {
  const url = new URL(scratchUrl(app));
  url.password = secret();
  secrets.push(url.password);
  return url.toString();
}

async function seal(
  databaseId: string,
  url: string,
  role: 'client' | 'admin' = 'client',
): Promise<void> {
  await migrator?.unsafe(
    `insert into platform.database_credentials (database_id, role, sealed, key_id)
     values ($1, $4, $2, $3)
     on conflict (database_id, role) do update set sealed = excluded.sealed`,
    [databaseId, sealSecret(url, credentialAad(databaseId, role), keys), keys[0]?.kid ?? '', role],
  );
}

/** The error a promise rejects with; fails when it resolves. */
async function rejection(promise: Promise<unknown>): Promise<Error & { code?: string }> {
  try {
    await promise;
  } catch (error) {
    return error as Error & { code?: string };
  }
  throw new Error('expected a rejection');
}

/** One turn of the event loop: an evicted pool's `end` has started by then. */
const turn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

const one = async (sql: Sql): Promise<number> =>
  Number((await sql.unsafe('select 1 as one'))[0]?.one);

/** The `db.credential_refetch` lines written while `fn` ran, and its outcome. */
async function refetches<T>(
  fn: () => Promise<T>,
): Promise<{ outcome: PromiseSettledResult<T>; lines: string[] }> {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const [outcome] = await Promise.allSettled([fn()]);
    const lines = warn.mock.calls
      .map((call) => String(call[0]))
      .filter((line) => line.startsWith('db.credential_refetch '));
    return { outcome: outcome as PromiseSettledResult<T>, lines };
  } finally {
    vi.restoreAllMocks();
  }
}

function expectClean(error: Error): void {
  const text = `${error.message}\n${error.stack ?? ''}`;
  expect(text).not.toMatch(/postgres(ql)?:\/\//);
  for (const s of secrets) expect(text).not.toContain(s);
}

beforeAll(async () => {
  scratch = await createScratch(SCRATCH_PREFIX);
  const ring = `k1:${randomBytes(32).toString('base64')}`;
  keys = loadSecretKeys({ DATABASE_SECRET_KEYS: ring });
  env = { ...envFor(scratch), DATABASE_SECRET_KEYS: ring };
  for (const envId of [EA, EB, EC]) {
    env[`CLIENT_TENANT_DATABASE_URL_${envId.toUpperCase()}`] = scratchUrl(envId);
  }
  migrator = postgres(platformUrlFor('migrator', scratch).toString(), {
    max: 1,
    onnotice: () => {},
  });
  await migrator.unsafe(
    `insert into platform.databases (id, region, kind, host, state)
     values ($1, 'eu', 'shared', 'local', 'active'), ($2, 'eu', 'dedicated', 'local', 'active'),
            ($3, 'eu', 'restore', 'local', 'active'), ($4, 'eu', 'shared', 'local', 'active'),
            ($5, 'eu', 'shared', 'local', 'active'), ($6, 'eu', 'shared', 'local', 'active'),
            ($7, 'eu', 'shared', 'local', 'active'), ($8, 'eu', 'shared', 'local', 'active')`,
    [SH, DE, RE, W, ROT, EA, EB, EC],
  );
  for (const db of [SH, DE, RE]) await seal(db, scratchUrl(db));
  await seal(W, wrongUrl(W));
  // Roles of this file left by a killed run (older than 15 minutes) go first.
  const stale = superuserSql(
    `select rolname from pg_roles
      where rolname ~ '^${ROLE_PREFIX}[0-9]+_[0-9a-f]+$'
        and split_part(rolname, '_', 3)::bigint < extract(epoch from now()) - 900`,
  )
    .split('\n')
    .filter(Boolean);
  for (const name of stale) superuserSql(`drop role if exists "${name}"`);
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  vi.unstubAllEnvs();
  resetRegistryCaches();
  await endTenantPools();
  await migrator?.end({ timeout: 5 });
  dropScratch(scratch);
  for (const name of Object.values(rotRoles)) superuserSql(`drop role if exists "${name}"`);
}, SCRATCH_TIMEOUT_MS);

beforeEach(async () => {
  resetRegistryCaches();
  await endTenantPools();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('the pool limit', () => {
  it('ends the least recently used pool beyond TENANT_POOL_MAX, read at call time', async () => {
    vi.stubEnv('TENANT_POOL_MAX', '2');
    const a = await openTenantPool(EA, 'client', env);
    const b = await openTenantPool(EB, 'client', env);
    expect(await openTenantPool(EA, 'client', env)).toBe(a); // a is now the most recent
    const c = await openTenantPool(EC, 'client', env);
    await turn();
    const ended = await rejection(one(b));
    expect(ended.code).toBe('CONNECTION_ENDED');
    expect(await one(a)).toBe(1);
    expect(await one(c)).toBe(1);
    // b comes back as a new pool and ends a, now the least recently used
    const b2 = await openTenantPool(EB, 'client', env);
    expect(b2).not.toBe(b);
    expect(await one(b2)).toBe(1);
    await turn();
    expect((await rejection(one(a))).code).toBe('CONNECTION_ENDED');
    // a larger limit set now keeps every pool
    vi.stubEnv('TENANT_POOL_MAX', '3');
    const a2 = await openTenantPool(EA, 'client', env);
    expect(await one(a2)).toBe(1);
    expect(await one(c)).toBe(1);
    expect(await one(b2)).toBe(1);
  });

  it('keeps 50 pools when TENANT_POOL_MAX is unset or not a positive integer', async () => {
    vi.stubEnv('TENANT_POOL_MAX', '0');
    const first = await openTenantPool(EA, 'client', env);
    await openTenantPool(EB, 'client', env);
    await openTenantPool(EC, 'client', env);
    expect(await openTenantPool(EA, 'client', env)).toBe(first);
    expect(await one(first)).toBe(1);
  });
});

describe('pool sizes', () => {
  it('sizes a pool by the kind of its registry database; an environment id is shared', async () => {
    expect((await openTenantPool(SH, 'client', env)).options.max).toBe(10);
    expect((await openTenantPool(DE, 'client', env)).options.max).toBe(3);
    expect((await openTenantPool(RE, 'client', env)).options.max).toBe(2);
    expect((await openTenantPool(EA, 'client', env)).options.max).toBe(10);
    expect(await one(await openTenantPool(DE, 'client', env))).toBe(1);
  });
});

describe('openTenantPool', () => {
  it('opens an id of the environment with the platform unreachable, without waiting', async () => {
    const down = new URL(platformUrlFor('client', scratch).toString());
    down.hostname = '127.0.0.1';
    down.port = '1';
    down.searchParams.set('connect_timeout', '2');
    secrets.push(down.password);
    // As the admin: the role `client` needs the database's region first (TS7BS12, the case below).
    const offline: Env = {
      ...env,
      CLIENT_PLATFORM_DATABASE_URL: down.toString(),
      ADMIN_PLATFORM_DATABASE_URL: down.toString(),
      [`ADMIN_TENANT_DATABASE_URL_${EA.toUpperCase()}`]: scratchUrl(EA),
    };
    const started = performance.now();
    const sql = await openTenantPool(EA, 'admin', offline);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(await one(sql)).toBe(1);
    // a registry id needs the platform: it is refused, and the error names no URL or password
    const refused = await rejection(openTenantPool(SH, 'client', offline));
    expect(refused).not.toBeInstanceOf(UnknownDatabaseError);
    expectClean(refused);
  });

  it('refuses the client an id of the environment while its region cannot be read, without a connection', async () => {
    const down = new URL(platformUrlFor('client', scratch).toString());
    down.hostname = '127.0.0.1';
    down.port = '1';
    down.searchParams.set('connect_timeout', '2');
    secrets.push(down.password);
    const app = `offline_${EA}`;
    const offline: Env = {
      ...env,
      CLIENT_PLATFORM_DATABASE_URL: down.toString(),
      [`CLIENT_TENANT_DATABASE_URL_${EA.toUpperCase()}`]: scratchUrl(app),
    };
    const connections = async () =>
      Number(
        (
          await migrator?.unsafe(
            'select count(*)::int as n from pg_stat_activity where application_name = $1',
            [`pools_${app}`],
          )
        )?.[0]?.n,
      );
    const refused = await rejection(openTenantPool(EA, 'client', offline));
    expect(refused).not.toBeInstanceOf(UnknownDatabaseError);
    expect(refused.code).toBe('ECONNREFUSED');
    expectClean(refused);
    expect(await connections()).toBe(0);
    // The probe sees the connection the same URL makes once the region can be read.
    const online = { ...offline, CLIENT_PLATFORM_DATABASE_URL: env.CLIENT_PLATFORM_DATABASE_URL };
    expect(await one(await openTenantPool(EA, 'client', online))).toBe(1);
    expect(await connections()).toBe(1);
  });

  it('rejects an id that neither the environment nor the registry knows', async () => {
    const unknown = await rejection(openTenantPool(id('none'), 'client', env));
    expect(unknown).toBeInstanceOf(UnknownDatabaseError);
  });
});

describe('tenantPool', () => {
  it('is unknown for a sealed id before the cache is warm, and synchronous after', async () => {
    expect(() => tenantPool(SH, 'client', env)).toThrow(UnknownDatabaseError);
    const ids = await tenantDatabaseIds({ role: 'client', env });
    expect(ids).toEqual(expect.arrayContaining([SH, DE, EA]));
    const sql = tenantPool(SH, 'client', env);
    expect(typeof sql).toBe('function');
    expect(sql).not.toBeInstanceOf(Promise);
    expect(await one(sql)).toBe(1);
    // sized by the kind the warm list names
    expect(tenantPool(DE, 'client', env).options.max).toBe(3);
    // the pool openTenantPool hands out for the same URL is that one
    expect(await openTenantPool(SH, 'client', env)).toBe(sql);
    // an environment id answers without any registry call
    expect(tenantPool(EA, 'client', env).options.max).toBe(10);
  });
});

describe('an authentication failure (28P01) of a sealed URL', () => {
  it('fetches the credential once more and fails cleanly when it is still wrong', async () => {
    await seal(W, wrongUrl(W));
    const { outcome, lines } = await refetches(() => openTenantPool(W, 'client', env));
    expect(outcome.status).toBe('rejected');
    const error = (outcome as PromiseRejectedResult).reason as Error & { code?: string };
    expect(error.code).toBe('28P01');
    expectClean(error);
    expect(lines).toEqual([
      `db.credential_refetch ${JSON.stringify({ databaseId: W, role: 'client' })}`,
    ]);
  });

  it('succeeds after exactly one refetch once the row is corrected', async () => {
    await seal(W, wrongUrl(W));
    await databaseUrl(W, 'client', env); // the wrong credential is cached
    await seal(W, scratchUrl(W));
    const { outcome, lines } = await refetches(async () =>
      one(await openTenantPool(W, 'client', env)),
    );
    expect(outcome).toEqual({ status: 'fulfilled', value: 1 });
    expect(lines).toHaveLength(1);
    // the proven pool is kept: no further refetch
    const again = await refetches(async () => one(await openTenantPool(W, 'client', env)));
    expect(again.outcome).toEqual({ status: 'fulfilled', value: 1 });
    expect(again.lines).toHaveLength(0);
  });

  it('drops a pool tenantPool opened from a stale credential before handing it out', async () => {
    await seal(W, wrongUrl(W));
    await databaseUrl(W, 'client', env);
    await listDatabases({ role: 'client', env }); // `tenantPool` needs the database's region too
    const stale = tenantPool(W, 'client', env); // opened without a connection
    await seal(W, scratchUrl(W));
    const { outcome, lines } = await refetches(() => openTenantPool(W, 'client', env));
    expect(outcome.status).toBe('fulfilled');
    const sql = (outcome as PromiseFulfilledResult<Sql>).value;
    expect(sql).not.toBe(stale);
    expect(await one(sql)).toBe(1);
    expect(lines).toHaveLength(1);
    expect(tenantPool(W, 'client', env)).toBe(sql);
  });

  it("refetches a rotated password of a warm pool once and never reruns the caller's function", async () => {
    const rotRole = rotRoles.client;
    const before = secret();
    const after = secret();
    secrets.push(before, after);
    superuserSql(
      `create role "${rotRole}" login password '${before}' in role erp_client;
       grant connect on database "${scratch}" to "${rotRole}"`,
    );
    await seal(ROT, scratchUrl(ROT, { name: rotRole, password: before }));
    const tenantId = newId();
    await migrator?.unsafe(
      `insert into platform.plans (key, name) values ('testing', 'Testing') on conflict (key) do nothing`,
    );
    await migrator?.unsafe(
      `insert into platform.tenants (id, name, subdomain, status, database_id, plan_key, created_at)
       values ($1::uuid, 'Pools', $2, 'active', $3, 'testing', now())`,
      [tenantId, `p${tenantId.replaceAll('-', '').slice(-20)}`, ROT],
    );
    const warm = await openTenantPool(ROT, 'client', env);
    expect(await one(warm)).toBe(1);
    // the password rotates and the row follows; the pool's connections close (as when idle)
    superuserSql(`alter role "${rotRole}" password '${after}'`);
    await seal(ROT, scratchUrl(ROT, { name: rotRole, password: after }));
    await warm.close();
    let calls = 0;
    const { outcome, lines } = await refetches(() =>
      tenantDbFor(tenantId, 'client', env).read(async () => {
        calls += 1;
        return 'read';
      }),
    );
    expect(lines).toHaveLength(1);
    expect(calls).toBeLessThanOrEqual(1);
    if (outcome.status === 'fulfilled') {
      expect(outcome.value).toBe('read');
      expect(calls).toBe(1);
    } else {
      // a later step may refuse this database for the tenant: never for the password, and the
      // caller's function has not run
      expect(calls).toBe(0);
      expect((outcome.reason as { code?: string }).code).not.toBe('28P01');
      expectClean(outcome.reason as Error);
    }
    const now = await openTenantPool(ROT, 'client', env);
    expect(now).not.toBe(warm);
    expect(await one(now)).toBe(1);
  });
});

/** Gives the login role of `role` `password` (made on first use) and seals ROT's URL with it. */
async function rotateTo(password: string, role: 'client' | 'admin' = 'client'): Promise<void> {
  const rotRole = rotRoles[role];
  secrets.push(password);
  superuserSql(
    `do $$ begin
       if exists (select from pg_roles where rolname = '${rotRole}') then
         execute format('alter role %I password %L', '${rotRole}', '${password}');
       else
         execute format('create role %I login password %L in role erp_${role}', '${rotRole}', '${password}');
       end if;
     end $$;
     grant connect on database "${scratch}" to "${rotRole}"`,
  );
  await seal(ROT, scratchUrl(ROT, { name: rotRole, password }), role);
}

/** A new tenant of the database ROT. */
async function rotTenant(): Promise<string> {
  const tenantId = newId();
  await migrator?.unsafe(
    `insert into platform.plans (key, name) values ('testing', 'Testing') on conflict (key) do nothing`,
  );
  await migrator?.unsafe(
    `insert into platform.tenants (id, name, subdomain, status, database_id, plan_key, created_at)
     values ($1::uuid, 'Pools', $2, 'active', $3, 'testing', now())`,
    [tenantId, `p${tenantId.replaceAll('-', '').slice(-20)}`, ROT],
  );
  return tenantId;
}

/**
 * A warm, proven pool of ROT whose password then rotates; its connections close (as when idle).
 * With `reportingFirst` the reporting copy, configured at the very same URL, opened the pool.
 */
async function rotatedWarmPool(
  role: 'client' | 'admin' = 'client',
  reportingFirst = false,
): Promise<Sql> {
  await rotateTo(secret(), role);
  let first: Sql | undefined;
  if (reportingFirst) {
    const url = await databaseUrl(ROT, 'client', env);
    first = await reportingPool(ROT, {
      ...env,
      [`REPORTING_TENANT_DATABASE_URL_${ROT.toUpperCase()}`]: url,
    });
  }
  const warm = await openTenantPool(ROT, role, env);
  if (first) expect(warm).toBe(first);
  expect(await one(warm)).toBe(1);
  await rotateTo(secret(), role);
  await warm.close();
  return warm;
}

describe('a rotated password of a warm sealed pool (review)', () => {
  it("the reader of the queue's figures asks once more on the refetched credential (TS6BS14c)", async () => {
    // The login that rotates here is a member of `erp_client`, not `erp_client` itself, so the figures
    // are refused by its name. The name comes from the function's answer, so it was asked and answered
    // on the refetched credential; a password still refused would end as 28P01.
    const roles = [
      ['client', () => readinessFigures(ROT, { env }), 'QUEUE_FIGURES_LOGIN'],
      ['admin', () => queueReader(ROT, { env }).failures.openCounts([newId()]), null],
    ] as const;
    for (const [role, read, refusal] of roles) {
      const warm = await rotatedWarmPool(role);
      const { outcome, lines } = await refetches<unknown>(read);
      if (refusal === null) expect(outcome.status, role).toBe('fulfilled');
      else expect(outcome, role).toMatchObject({ status: 'rejected', reason: { code: refusal } });
      expect(lines).toEqual([`db.credential_refetch ${JSON.stringify({ databaseId: ROT, role })}`]);
      expect(await openTenantPool(ROT, role, env)).not.toBe(warm);
    }
  });

  it('lets every concurrent transaction refused with 28P01 run once on the refetched credential', async () => {
    const tenantId = await rotTenant();
    const warm = await rotatedWarmPool();
    const calls = [0, 0, 0];
    const { outcome, lines } = await refetches(() =>
      Promise.allSettled(
        calls.map((_, i) =>
          tenantDbFor(tenantId, 'client', env).read(async () => {
            calls[i] = (calls[i] ?? 0) + 1;
            return i;
          }),
        ),
      ),
    );
    expect(outcome.status).toBe('fulfilled');
    const results = (outcome as PromiseFulfilledResult<PromiseSettledResult<number>[]>).value;
    expect(lines).toHaveLength(1);
    results.forEach((result, i) => {
      expect(calls[i]).toBeLessThanOrEqual(1);
      if (result.status === 'fulfilled') {
        expect(result.value).toBe(i);
        expect(calls[i]).toBe(1);
      } else {
        // a later step may refuse this database for the tenant: never for the password
        expect(calls[i]).toBe(0);
        expect((result.reason as { code?: string }).code).not.toBe('28P01');
        expectClean(result.reason as Error);
      }
    });
    expect(await openTenantPool(ROT, 'client', env)).not.toBe(warm);
  });

  // Independent review of the merge of TS6A and TS7A: the attempt on the refetched credential marks
  // its failures like the first one (`markInTransaction`, docs/design/part-31.md 2.10).
  it('marks a connection lost inside the transaction on the refetched credential', async () => {
    // The scratch database is a copy whose own id is `main`; without the id it serves ROT too.
    await migrator?.unsafe(`delete from hosting.settings where key = 'database_id'`);
    try {
      const tenantId = await rotTenant();
      await rotatedWarmPool();
      let calls = 0;
      const { outcome, lines } = await refetches(() =>
        tenantDbFor(tenantId, 'client', env).read(async (tx) => {
          calls += 1;
          await tx.query('select pg_terminate_backend(pg_backend_pid())');
        }),
      );
      expect(lines).toHaveLength(1);
      expect(calls).toBe(1);
      expect(outcome.status).toBe('rejected');
      const lost = (outcome as PromiseRejectedResult).reason as Error & { code?: string };
      expect(lost.code).not.toBe('28P01');
      expect(raisedInTransaction(lost)).toBe(true);
      expect(isDbUnavailable(lost)).toBe(false);
      expectClean(lost);
    } finally {
      await migrator?.unsafe(
        `insert into hosting.settings (key, value) values ('database_id', 'main')
         on conflict (key) do nothing`,
      );
    }
  });

  it('closes a tenant once on the refetched credential of the admin role (closeTenantUnless)', async () => {
    // As above: without its own id the scratch database serves ROT too.
    await migrator?.unsafe(`delete from hosting.settings where key = 'database_id'`);
    try {
      const tenantId = await rotTenant();
      const warm = await rotatedWarmPool('admin');
      let asked = 0;
      const { outcome, lines } = await refetches(() =>
        closeTenantUnless(
          tenantId,
          async () => {
            asked += 1;
            return false;
          },
          env,
        ),
      );
      expect(outcome).toEqual({ status: 'fulfilled', value: true });
      expect(lines).toHaveLength(1);
      expect(asked).toBe(1);
      expect(await openTenantPool(ROT, 'admin', env)).not.toBe(warm);
    } finally {
      await migrator?.unsafe(
        `insert into hosting.settings (key, value) values ('database_id', 'main')
         on conflict (key) do nothing`,
      );
    }
  });

  it('drops the pool and refetches for a single statement on it (tenantStatement)', async () => {
    const warm = await rotatedWarmPool();
    const { outcome, lines } = await refetches(() =>
      tenantStatement(warm, ROT, 'client', env, 'select $1::int as one', [1]),
    );
    expect(outcome).toEqual({ status: 'fulfilled', value: [{ one: 1 }] });
    expect(lines).toHaveLength(1);
    const now = await openTenantPool(ROT, 'client', env);
    expect(now).not.toBe(warm);
    expect(await one(now)).toBe(1);
  });

  // The merge of TS7C and TS9A: pools are kept by URL, so a reporting copy and a sealed credential
  // that name the same URL share one pool, whichever opened it.
  it('refetches for a pool the reporting copy at the same URL opened first', async () => {
    const before = await rotatedWarmPool('client', true);
    const { outcome, lines } = await refetches(() =>
      tenantStatement(before, ROT, 'client', env, 'select $1::int as one', [1]),
    );
    expect(outcome).toEqual({ status: 'fulfilled', value: [{ one: 1 }] });
    expect(lines).toHaveLength(1);
    expect(await openTenantPool(ROT, 'client', env)).not.toBe(before);
  });
});
