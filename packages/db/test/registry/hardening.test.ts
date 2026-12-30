// The harden pass of track TS6A (TS6AS11, docs/design/part-30.md 2.2 to 2.4 and 5.1): the failure
// and concurrency cases of the route of a tenant transaction and of the credential path that no
// earlier file covers, and the three repairs of this step.
//
// - A malformed DATABASE_SECRET_KEYS is one `DbEnvError` naming the variable and the entry, before
//   any platform call (repair: the ring is read first), while a database of the environment
//   still serves.
// - The platform database unreachable while the environment names the tenant database: a tenant
//   whose database id is cached is still served, reads and writes.
// - A DATABASE_MISMATCH drops the cached credential of the id (repair), so a corrected registry
//   row takes effect at the next transaction, not after the cache's 5 minutes.
// - `reseal` racing a reader: the reader never waits for it and always gets the same URL.
// - A pool evicted while its transactions run and one more waits for a connection: each ends
//   once, the caller's function ran once each.
//
// Databases of this file's own (copies of the run's scratch template, own id `main`): `P` is the
// platform of the registry cases (and, by its own id `main`, the wrong database of the mismatch
// case), `Q` a tenant database whose own id is set to `q`, `U` the platform made unreachable.
// Every key, password and id is made at run time; nothing touches the shared databases.
import { randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { resealCredentials } from '../../../../tools/db/databases.mjs';
import { type Change, DatabaseMismatchError, SealError } from '../../src/contract.ts';
import { datedPartsByDatabase, datedPartsDatabaseIds } from '../../src/dated-parts.ts';
import { DbEnvError, type Env } from '../../src/env.ts';
import { newId } from '../../src/id.ts';
import { databaseUrl, resetRegistryCaches, tenantDatabaseIds } from '../../src/registry.ts';
import { credentialAad, loadSecretKeys, type RingKey, sealSecret } from '../../src/seal.ts';
import { endTenantPools, openTenantPool, tenantDbFor } from '../../src/tenant-db.ts';
import { closeConnections, tenantDatabases } from '../../src/testing.ts';
import { commitChange } from '../../src/write-path.ts';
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

type Sql = ReturnType<typeof postgres>;

const keyText = (): string => randomBytes(32).toString('base64');
const K1 = `k1:${keyText()}`;
const K2 = `k2:${keyText()}`;
/** The ring of this file: k2 seals, k1 still opens. */
const RING = `${K2},${K1}`;
/** The registry id of `Q` (also its own id) and a second registry id for the reseal case. */
const Q = 'q';
const R = 'r';

let P = '';
let QDB = '';
let U = '';
let migratorP: Sql | undefined;
let migratorU: Sql | undefined;
/** The client's environment on `P`: every URL at `P`, `q` and `r` only through the registry. */
let envP: Env = {};
/** As `envP`, with `q` named by the environment (its URL wins over the registry). */
let envE: Env = {};
/** The client's environment on `U`, `q` named by the environment. */
let envU: Env = {};
/** A tenant of `P` on database `q`, and one of `U` on database `q`. */
let tenantP = '';
let tenantU = '';
const secrets: string[] = [K1.slice(3), K2.slice(3)];

/** The client's URL of database `db`, with an `application_name` of its own (its own pool). */
function clientUrl(db: string, app = 'hardening'): string {
  const url = platformUrlFor('client', db);
  url.searchParams.set('application_name', app);
  return url.toString();
}

/** Seals `url` as the client's credential of `databaseId` in `P` under the first key of `ring`. */
async function sealClient(databaseId: string, url: string, ring: string): Promise<void> {
  const keys: RingKey[] = loadSecretKeys({ DATABASE_SECRET_KEYS: ring });
  await migratorP?.unsafe(
    `insert into platform.database_credentials (database_id, role, sealed, key_id)
     values ($1, 'client', $2, $3)
     on conflict (database_id, role) do update set sealed = excluded.sealed, key_id = excluded.key_id`,
    [databaseId, sealSecret(url, credentialAad(databaseId, 'client'), keys), keys[0]?.kid ?? ''],
  );
}

/** A registry row of `databaseId` (shared, active) and a tenant on it, in the platform `sql`. */
async function tenantOn(sql: Sql | undefined, databaseId: string): Promise<string> {
  const tenantId = newId();
  await sql?.unsafe(
    `insert into platform.databases (id, region, kind, host, state)
     values ($1, 'eu', 'shared', 'local', 'active') on conflict (id) do nothing`,
    [databaseId],
  );
  await sql?.unsafe(
    `insert into platform.plans (key, name) values ('testing', 'Testing') on conflict (key) do nothing`,
  );
  await sql?.unsafe(
    `insert into platform.tenants (id, name, subdomain, status, database_id, plan_key, created_at)
     values ($1::uuid, 'Hardening', $2, 'active', $3, 'testing', now())`,
    [tenantId, `h${tenantId.replaceAll('-', '').slice(-20)}`, databaseId],
  );
  return tenantId;
}

/** A change that counts how often its function runs and writes its audit row and one event. */
function change(counter: { n: number }): Change<string> {
  const request = newId();
  return {
    actor: { userId: null, staffId: null, requestId: request },
    action: 'test.hardening',
    object: { kind: 'test', id: request },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => {
      counter.n += 1;
      return 'written';
    },
    audit: () => ({ request }),
    events: () => [{ topic: 'test.hardening', payload: { request } }],
  };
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

/** Fails when the error's message, stack or JSON names a URL, a password or a key of this file. */
function expectClean(error: Error): void {
  const text = `${error.message}\n${error.stack ?? ''}\n${JSON.stringify(error)}`;
  expect(text).not.toMatch(/postgre(?:s|sql):\/\//i);
  for (const s of secrets) expect(text).not.toContain(s);
}

/** The client's environment with the platform at a closed port (refused at once). */
function offline(env: Env): Env {
  const down = platformUrlFor('client', P);
  down.hostname = '127.0.0.1';
  down.port = '1';
  down.searchParams.set('connect_timeout', '2');
  return { ...env, CLIENT_PLATFORM_DATABASE_URL: down.toString() };
}

beforeAll(async () => {
  [P, QDB, U] = [
    await createScratch('erp_ts6a_harden_'),
    await createScratch('erp_ts6a_harden_'),
    await createScratch('erp_ts6a_harden_'),
  ];
  for (const role of ['client', 'admin', 'migrator'] as const) {
    const { password } = platformUrlFor(role, P);
    if (password) secrets.push(password);
  }
  // Q says it is `q`.
  const owner = postgres(platformUrlFor('migrator', QDB).toString(), {
    max: 1,
    onnotice: () => {},
  });
  try {
    await owner.unsafe(`update hosting.settings set value = $1 where key = 'database_id'`, [Q]);
  } finally {
    await owner.end({ timeout: 5 });
  }
  migratorP = postgres(platformUrlFor('migrator', P).toString(), { max: 1, onnotice: () => {} });
  migratorU = postgres(platformUrlFor('migrator', U).toString(), { max: 1, onnotice: () => {} });
  envP = { ...envFor(P), DATABASE_SECRET_KEYS: RING };
  envE = { ...envP, CLIENT_TENANT_DATABASE_URL_Q: clientUrl(QDB) };
  envU = {
    ...envFor(U),
    DATABASE_SECRET_KEYS: RING,
    CLIENT_TENANT_DATABASE_URL_Q: clientUrl(QDB, 'hardening_u'),
  };
  tenantP = await tenantOn(migratorP, Q);
  tenantU = await tenantOn(migratorU, Q);
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  vi.unstubAllEnvs();
  resetRegistryCaches();
  await endTenantPools();
  await migratorP?.end({ timeout: 5 });
  await migratorU?.end({ timeout: 0 }).catch(() => {});
  dropScratch(P);
  dropScratch(QDB);
  dropScratch(U);
}, SCRATCH_TIMEOUT_MS);

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('a malformed DATABASE_SECRET_KEYS (TS6AS11)', () => {
  const bad = (env: Env): Env => ({ ...env, DATABASE_SECRET_KEYS: `${K1},x` });
  const MESSAGE = 'DATABASE_SECRET_KEYS entry 2 is not <kid>:<base64 of 32 bytes>';

  it('is one DbEnvError naming the variable and the entry, before any platform call', async () => {
    await sealClient(Q, clientUrl(QDB), RING);
    const errors = [
      await rejection(databaseUrl(Q, 'client', bad(envP))),
      // a database without a credential of the role, and the platform unreachable: still the ring
      await rejection(databaseUrl('none', 'client', bad(envP))),
      await rejection(databaseUrl(Q, 'client', bad(offline(envP)))),
      await rejection(tenantDatabaseIds({ role: 'client', env: bad(envP) })),
      await rejection(tenantDbFor(tenantP, 'client', bad(envP)).read(async () => {})),
    ];
    for (const error of errors) {
      expect(error).toBeInstanceOf(DbEnvError);
      expect(error.message).toBe(MESSAGE);
      expectClean(error);
    }
  });

  it('leaves a database the environment names served, reads and writes', async () => {
    const counter = { n: 0 };
    const db = tenantDbFor(tenantP, 'client', bad(envE));
    expect(
      await db.read(async (tx) => (await tx.query('select current_database() as d'))[0]?.d),
    ).toBe(QDB);
    expect(await commitChange(db, change(counter))).toBe('written');
    expect(counter.n).toBe(1);
  });
});

describe('the list of the hourly look at the dated parts under a key ring that does not parse', () => {
  it('names every database all the same, and the ones of the environment when asked for those', async () => {
    // Review of the merge of main: the look (packages/server-admin, parts-tick.ts) took the
    // environment's list on main, which could not fail; with the registry's list a key ring that
    // does not parse stopped the look for every database, also those the environment names. Since
    // T12HS03 the list asks for no credential: `q`, which the ring does not open, is in it, and the
    // reading of its parts is what fails.
    const bad: Env = { ...envE, DATABASE_SECRET_KEYS: `${K1},x` };
    expect(await datedPartsDatabaseIds({ env: bad })).toEqual(
      await datedPartsDatabaseIds({ env: envE }),
    );
    expect(await datedPartsDatabaseIds({ env: bad })).toContain(Q);
    const [status] = await datedPartsByDatabase({ env: bad, databaseIds: [Q] });
    expect(status).toEqual({ databaseId: Q, parts: [], unreached: expect.any(String) });
    expectClean(new Error(status?.unreached ?? ''));
    // The environment's own (`main`, and `b` under `pnpm test:split`), and nothing of the
    // registry: `q` has a client URL only.
    const own = tenantDatabases()
      .map((d) => d.id)
      .sort();
    expect(own).toContain('main');
    expect(own).not.toContain(Q);
    expect(await datedPartsDatabaseIds({ env: bad, registry: false })).toEqual(own);
    expect(await datedPartsDatabaseIds({ env: envE, registry: false })).toEqual(own);
  });
});

describe('the platform database unreachable while the environment names the tenant database', () => {
  it('still serves a tenant whose database id is cached, reads and writes; a new lookup fails cleanly', async () => {
    const counter = { n: 0 };
    const db = tenantDbFor(tenantU, 'client', envU);
    const where = async () =>
      db.read(async (tx) => (await tx.query('select current_database() as d'))[0]?.d);
    expect(await where()).toBe(QDB); // the database id is cached now
    // U goes away: no new connection is accepted and the open ones end.
    superuserSql(
      `alter database "${U}" with allow_connections false;
       select pg_terminate_backend(pid) from pg_stat_activity where datname = '${U}'`,
    );
    expect(await where()).toBe(QDB);
    expect(await commitChange(db, change(counter))).toBe('written');
    expect(counter.n).toBe(1);
    // a tenant not looked up before needs the platform: refused, naming no URL or password
    const refused = await rejection(tenantDbFor(newId(), 'client', envU).read(async () => {}));
    expect(refused).not.toBeInstanceOf(DatabaseMismatchError);
    expectClean(refused);
  });
});

describe('a wrong URL in the registry (DATABASE_MISMATCH)', () => {
  it('drops the cached credential, so the corrected row serves the next transaction at once', async () => {
    resetRegistryCaches();
    // The client's credential of q names P, whose own id is main: a wrong registry URL.
    await sealClient(Q, clientUrl(P), RING);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let calls = 0;
    const read = () =>
      tenantDbFor(tenantP, 'client', envP).read(async (tx) => {
        calls += 1;
        return (await tx.query('select current_database() as d'))[0]?.d;
      });
    const mismatch = await rejection(read());
    expect(mismatch).toBeInstanceOf(DatabaseMismatchError);
    expect(mismatch).toMatchObject({ routedId: Q, ownId: 'main' });
    expectClean(mismatch);
    expect(calls).toBe(0);
    // The operator corrects the row; no clock moves and no cache is reset.
    await sealClient(Q, clientUrl(QDB), RING);
    expect(await read()).toBe(QDB);
    expect(calls).toBe(1);
    // no credential refetch and no other line of the registry: the mismatch is not a 28P01
    expect(warn.mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith('db.'))).toEqual([]);
  });
});

describe('reseal racing a reader', () => {
  it('never holds the reader, which opens the same URL before, during and after it', async () => {
    resetRegistryCaches();
    const url = clientUrl(QDB, 'hardening_r');
    await migratorP?.unsafe(
      `insert into platform.databases (id, region, kind, host, state)
       values ($1, 'eu', 'shared', 'local', 'active') on conflict (id) do nothing`,
      [R],
    );
    await sealClient(R, url, K1); // sealed under the old key only
    const both = { ...envP, DATABASE_SECRET_KEYS: RING };
    const oldOnly = { ...envP, DATABASE_SECRET_KEYS: K1 };
    expect(await databaseUrl(R, 'client', oldOnly)).toBe(url); // a process not yet given k2
    // reseal under k2, held after its updates and before its commit
    let updated = (): void => {};
    const didUpdate = new Promise<void>((resolve) => {
      updated = resolve;
    });
    let release = (): void => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const held = {
      begin: <T>(fn: (tx: Sql) => Promise<T>) =>
        migratorP?.begin(async (tx) => {
          const result = await fn(tx as unknown as Sql);
          updated();
          await gate;
          return result;
        }),
    };
    const resealing = resealCredentials(held, loadSecretKeys({ DATABASE_SECRET_KEYS: RING }));
    await didUpdate;
    // the rows are locked and rewritten, not committed: the reader neither waits nor sees them
    resetRegistryCaches();
    expect(await databaseUrl(R, 'client', both)).toBe(url);
    expect(await databaseUrl(R, 'client', oldOnly)).toBe(url);
    release();
    const result = await resealing;
    expect(result.changed).toEqual({ k1: 1 });
    // committed: a reader with both keys opens the new value; the old process keeps its warm
    // credential, and a fresh lookup without k2 fails as SealError (deploy k2 before reseal)
    expect(await databaseUrl(R, 'client', oldOnly)).toBe(url);
    resetRegistryCaches();
    expect(await databaseUrl(R, 'client', both)).toBe(url);
    const sealed = await rejection(databaseUrl(R, 'client', oldOnly));
    expect(sealed).toBeInstanceOf(SealError);
    expectClean(sealed);
  });
});

describe('a pool evicted while its transactions run (TENANT_POOL_MAX)', () => {
  it('lets every running and waiting transaction end once on it; the function runs once each', async () => {
    vi.stubEnv('TENANT_POOL_MAX', '1');
    const env: Env = { ...envE, CLIENT_TENANT_DATABASE_URL_ZZ: clientUrl(QDB, 'hardening_zz') };
    // Registered, so its region is known (TS7BS12).
    await migratorP?.unsafe(
      `insert into platform.databases (id, region, kind, host, state)
       values ('zz', 'eu', 'shared', 'local', 'active')`,
    );
    const db = tenantDbFor(tenantP, 'client', env);
    await db.read(async () => {}); // q's pool is open and proven
    const pool = await openTenantPool(Q, 'client', env);
    const size = pool.options.max; // 10: every connection is taken below
    let release = (): void => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let running = 0;
    let allRunning = (): void => {};
    const full = new Promise<void>((resolve) => {
      allRunning = resolve;
    });
    const calls: number[] = Array.from({ length: size + 1 }, () => 0);
    const held = calls.slice(0, size).map((_, i) =>
      db.read(async () => {
        calls[i] = (calls[i] ?? 0) + 1;
        running += 1;
        if (running === size) allRunning();
        await gate;
        return i;
      }),
    );
    await full;
    // one more waits for a connection of the same pool
    const waiting = db.read(async () => {
      calls[size] = (calls[size] ?? 0) + 1;
      return size;
    });
    // one turn of the event loop: the waiting read has asked q's pool for its connection
    await new Promise<void>((resolve) => setImmediate(resolve));
    // another database's pool evicts q's (TENANT_POOL_MAX 1)
    const other = await openTenantPool('zz', 'client', env);
    expect(other).not.toBe(pool);
    expect(await openTenantPool(Q, 'client', env)).not.toBe(pool);
    release();
    expect(await Promise.all([...held, waiting])).toEqual(calls.map((_, i) => i));
    expect(calls).toEqual(calls.map(() => 1));
  });
});
