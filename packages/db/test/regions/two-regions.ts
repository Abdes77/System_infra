// Two regions behind one platform database (track TS7B, step TS7BS10), as in production: tenant
// database `main` of region `eu` in the platform's own database, and `na1` of region `na` in a
// second one, which is reached only through its sealed credentials. `twoRegions()` copies the run's
// scratch template (or migrates empty databases without one, as `regionScratch` does); it shares
// the registration and the variables with the local target `regions` (tools/db/regions-target.mjs).
// Call it from a hook with `SCRATCH_TIMEOUT_MS` and `drop()` it in `afterAll`. Tests of other
// packages import this file by its path: they may not name the connection variables (`pnpm check`,
// db-access), so `stub` holds them for `vi.stubEnv`.
//
// Every URL is a local one (`localDbEnv`), never one of the environment of the run. The names are
// `erp_tworeg_<unix seconds>_<random>_<region>`; databases older than 15 minutes (a killed run) are
// dropped first.
import { randomBytes } from 'node:crypto';
import postgres from 'postgres';
import {
  localUrl,
  openRegion,
  regionVars,
  registerRegionDatabase,
} from '../../../../tools/db/regions-target.mjs';
import type { TestTenant } from '../../src/contract.ts';
import type { Env } from '../../src/env.ts';
import { newId } from '../../src/id.ts';
import { migrate } from '../../src/migrate.ts';
import { resetRegistryCaches } from '../../src/registry.ts';
import { configuredDomains } from '../../src/resolve-tenant.ts';
import { loadSecretKeys } from '../../src/seal.ts';
import { endTenantPools } from '../../src/tenant-db.ts';
import { createFromScratchTemplate, testRecordLayout } from '../../src/testing.ts';
import { psql, SCRATCH_TIMEOUT_MS } from '../dated/scratch.ts';

export { SCRATCH_TIMEOUT_MS };

/** A region with a deployment of its own. */
export type DeployedRegion = 'eu' | 'na';
/** The tenant database of each region; `ca` has one and is served by `na`. */
const DATABASE_OF = { eu: 'main', na: 'na1', ca: 'ca1' } as const;
type Region = keyof typeof DATABASE_OF;

export interface TwoRegions {
  /**
   * The variables of a deployment of `region`, for `vi.stubEnv` one by one: a name that must not be
   * set is there as `undefined`, which removes it.
   */
  stub(region: DeployedRegion): Record<string, string | undefined>;
  /**
   * `stub(region)`, and beside it the URLs of the staff side, the migrator and the dispatcher to every
   * database by its id: what the tests' own helpers need (`withConn`, `createTestTenant({ database
   * })`, a read as the admin). The client's variables are those of `stub`, so the client's code
   * runs as in the deployment.
   */
  stubWithHelpers(region: DeployedRegion): Record<string, string | undefined>;
  /** The same variables for a function that takes an environment, without the removed names. */
  env(region: DeployedRegion): Env;
  /**
   * An active tenant of `region` in that region's database, with its domain and its records state
   * row, as `createTestTenant` makes one. The first `ca` adds the database `ca1`.
   */
  createTenant(region: Region): Promise<TestTenant>;
  /** The PostgreSQL name of `na1`. */
  naDatabase: string;
  /** The PostgreSQL name of `main`, which is the platform database too. */
  euDatabase: string;
  /**
   * One statement as the migrator. Each `where` keeps one connection, so `begin` and `commit` sent
   * through it hold a transaction open in between.
   */
  sql<T extends object = Record<string, unknown>>(
    where: 'platform' | DeployedRegion,
    text: string,
    params?: unknown[],
  ): Promise<T[]>;
  /** Closes the connections and drops the databases; safe to call twice. */
  drop(): Promise<void>;
}

const PREFIX = 'erp_tworeg_';
const STALE_AFTER_SECONDS = 900;
/** The plan of the tenants; created when missing (`createTestTenant` uses the same). */
const PLAN = 'testing';

const dropDatabase = (name: string): void => {
  psql(`drop database if exists "${name}" with (force)`);
};

function dropStale(): void {
  const stale = psql(
    `select datname from pg_database
      where datname ~ '^${PREFIX}[0-9]+_[0-9a-f]+_[a-z]+$'
        and split_part(datname, '_', 3)::bigint < extract(epoch from now()) - ${STALE_AFTER_SECONDS}`,
  );
  for (const name of stale.split('\n').filter(Boolean)) dropDatabase(name);
}

export async function twoRegions(): Promise<TwoRegions> {
  dropStale();
  const run = `${PREFIX}${Math.floor(Date.now() / 1000)}_${randomBytes(4).toString('hex')}`;
  const nameOf = (region: Region): string => `${run}_${region}`;
  const euDatabase = nameOf('eu');
  const naDatabase = nameOf('na');
  const ring = `k1:${randomBytes(32).toString('base64')}`;
  const keys = loadSecretKeys({ DATABASE_SECRET_KEYS: ring });
  const names = { platform: euDatabase, main: euDatabase, na1: naDatabase };
  const created: string[] = [];
  const connections = new Map<string, postgres.Sql>();

  const stub = (region: DeployedRegion) => regionVars(region, names, ring);
  const stubWithHelpers = (region: DeployedRegion) => {
    const vars = stub(region);
    for (const role of ['admin', 'ops', 'migrator', 'dispatch'] as const) {
      const name = `${role.toUpperCase()}_TENANT_DATABASE_URL`;
      vars[name] = localUrl(role, euDatabase);
      for (const at of ['na', 'ca'] as const) {
        if (!created.includes(nameOf(at))) continue;
        vars[`${name}_${DATABASE_OF[at].toUpperCase()}`] = localUrl(role, nameOf(at));
      }
    }
    return vars;
  };
  const env = (region: DeployedRegion): Env =>
    Object.fromEntries(Object.entries(stub(region)).filter(([, value]) => value !== undefined));

  /** One statement as the migrator on the connection `key`, opened to the database `name`. */
  async function on<T extends object = Record<string, unknown>>(
    key: string,
    name: string,
    text: string,
    params: unknown[] = [],
  ): Promise<T[]> {
    let conn = connections.get(key);
    if (!conn) {
      conn = postgres(localUrl('migrator', name), { max: 1, onnotice: () => {} });
      connections.set(key, conn);
    }
    const rows = await conn.unsafe(text, params as never[]);
    return rows.map((row) => ({ ...row })) as unknown as T[];
  }
  const sql: TwoRegions['sql'] = (where, text, params) =>
    on(where, where === 'na' ? naDatabase : euDatabase, text, params);
  /** The fixture's own statements: a transaction a test holds open through `sql` never sees them. */
  const own = <T extends object>(region: Region, text: string, params?: unknown[]): Promise<T[]> =>
    on<T>(`own ${region}`, nameOf(region), text, params);
  /** The platform database for the functions of tools/db/databases.mjs. */
  const registry = { unsafe: (text: string, params?: unknown[]) => own('eu', text, params) };

  /** A fully migrated database of `region`; the template says its own id is `main`. */
  async function addCopy(region: Region): Promise<void> {
    const name = nameOf(region);
    created.push(name);
    if (!createFromScratchTemplate(name, (text) => psql(text))) {
      psql(`create database "${name}" owner erp_migrator`);
      const url = localUrl('migrator', name);
      await migrate({
        env: { MIGRATOR_PLATFORM_DATABASE_URL: url, MIGRATOR_TENANT_DATABASE_URL: url },
        log: () => {},
      });
    }
  }
  /** Gives the copy its own id, as `pnpm db:migrate` writes it, and registers it. */
  async function register(region: 'na' | 'ca'): Promise<void> {
    const id = DATABASE_OF[region];
    const name = nameOf(region);
    await own(region, `update hosting.settings set value = $1 where key = 'database_id'`, [id]);
    // The same id for the staff side, which never uses a database that says it is another one.
    await own(region, 'update staff_reach.record set database_id = $1', [id]);
    await registerRegionDatabase(registry, { id, region, name, vars: env('eu'), keys });
  }

  let ca: Promise<void> | undefined;
  async function addCa(): Promise<void> {
    await addCopy('ca');
    await register('ca');
    // A list of databases this process read before does not name it.
    resetRegistryCaches();
  }

  async function createTenant(region: Region): Promise<TestTenant> {
    if (region === 'ca') {
      ca ??= addCa();
      await ca;
    }
    const databaseId = DATABASE_OF[region];
    const tenantId = newId();
    const subdomain = `t${tenantId.replaceAll('-', '').slice(-14)}`;
    const host = `${subdomain}.${configuredDomains().tenant || 'erp.test'}`;
    // One statement each, so calls made at the same time never share a transaction.
    await own(
      'eu',
      `insert into platform.plans (key, name) values ($1, 'Testing') on conflict (key) do nothing`,
      [PLAN],
    );
    const [placed] = await own<{ database_id: string }>(
      'eu',
      `with t as (
         insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
         values ($1::uuid, $2, $3, 'active', $4, $5, $6)
         returning id, database_id
       ), d as (
         insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
         select $7, t.id, 'subdomain', 'active', now() from t
       )
       select database_id from t`,
      [tenantId, `Test ${subdomain}`, subdomain, region, databaseId, PLAN, host],
    );
    // The placement trigger moves a tenant off a database a test has closed.
    if (placed?.database_id !== databaseId) {
      throw new Error(`twoRegions: the tenant was placed in "${placed?.database_id}"`);
    }
    await own(
      region,
      `with s as materialized (select set_config('app.tenant_id', $1::text, true))
       insert into tenant.storage_state (tenant_id, key, value, updated_at)
       select $1::uuid, 'records', $2, now() from s
       on conflict (tenant_id, key) do update set value = excluded.value, updated_at = now()`,
      [tenantId, testRecordLayout()],
    );
    return {
      tenantId,
      subdomain,
      host,
      databaseId,
      target: databaseId === 'main' ? 'tenant' : `tenant:${databaseId}`,
    };
  }

  async function drop(): Promise<void> {
    // Before the databases go: a pool of this process to one of them would lose its connections.
    await endTenantPools();
    const open = [...connections.values()];
    connections.clear();
    await Promise.all(open.map((conn) => conn.end({ timeout: 5 })));
    for (const name of created.splice(0)) dropDatabase(name);
  }

  try {
    await addCopy('eu');
    await addCopy('na');
    await register('na');
    await openRegion(registry, 'na');
  } catch (error) {
    await drop();
    throw error;
  }
  return { stub, stubWithHelpers, env, createTenant, naDatabase, euDatabase, sql, drop };
}
