// What the tests of the rights of erp_ops share (T12HS02a): migrate runs over one scratch database
// (both sides in one) or two, more files after those of the checkout, what a role holds, and a private
// cluster for the cases that change a role itself.
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, vi } from 'vitest';
import { envOf, startCluster } from '../../../../tools/standby/pg-local.mjs';
import type { Change, SqlRunner } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { JSON_TYPES } from '../../src/json-types.ts';
import {
  defaultMigrationsDir,
  type MigrateOptions,
  type MigrateResult,
  migrate,
} from '../../src/migrate.ts';
import {
  type ReachDifference,
  type ReachState,
  reachDifference,
  reachState,
  stateBProblems,
} from '../../src/ops-reach.ts';
import { type ScratchInState, scratchInState } from '../../src/testing.ts';
import { rightsOf } from '../finder-import.ts';

export type Env = Record<string, string>;

/** A connection to `url`; the caller ends it. */
export const open = (url: string) =>
  postgres(url, { max: 1, onnotice: () => {}, types: JSON_TYPES });

/** `fn` on one connection to `url`. */
export async function on<T>(url: string, fn: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = open(url);
  try {
    return await fn(sql);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

const runner = (sql: postgres.ISql): SqlRunner => ({
  query: async (text, params = []) => [...(await sql.unsafe(text, params as never[]))] as never[],
});

/** The sides whose schemas `erp_ops` does not get from `erp_admin`. */
const PLATFORM_SIDE = / (schema )?(platform|platform_api|staff|auth)([.]|$)/;

/** What `role` holds in effect outside the platform side; what names it by oid is left out. */
export const tenantRights = async (sql: postgres.ISql, role: string): Promise<string[]> =>
  (await rightsOf(runner(sql), role)).filter(
    (r) => !PLATFORM_SIDE.test(r) && !r.startsWith('named in ') && !r.startsWith('default '),
  );

/** What `role` holds in effect on the platform side. */
export const platformRights = async (sql: postgres.ISql, role: string): Promise<string[]> =>
  (await rightsOf(runner(sql), role)).filter((r) => PLATFORM_SIDE.test(r));

/** Each policy that names `role`, and each default privilege of the migrator for it. */
export async function namedFor(sql: postgres.ISql, role: string): Promise<string[]> {
  const rows = await sql.unsafe(
    `select 'policy ' || p.polname || ' on ' || p.polrelid::regclass as line
       from pg_policy p where $1::regrole = any (p.polroles)
     union all
     select 'default ' || a.privilege_type || ' on ' || d.defaclobjtype::text || ' in ' || n.nspname
       from pg_default_acl d join pg_namespace n on n.oid = d.defaclnamespace,
            aclexplode(d.defaclacl) a
      where a.grantee = $1::regrole and d.defaclrole = 'erp_migrator'::regrole
        and n.nspname not in ('platform', 'platform_api', 'staff', 'auth')
     order by 1`,
    [role],
  );
  return rows.map((row) => String(row.line));
}

/** Everything the comparison of the two roles is about, of one role. */
export const reachOf = async (sql: postgres.ISql, role: string): Promise<string[]> => [
  ...(await tenantRights(sql, role)),
  ...(await namedFor(sql, role)),
];

/** The version of every catalog row that holds a right, and of the record: equal, nothing was written. */
export async function written(sql: postgres.ISql): Promise<string[]> {
  const rows = await sql.unsafe(
    `select 'class ' || oid::regclass || ' ' || xmin || ' ' || ctid as line from pg_class
      where relnamespace::regnamespace::text !~ '^pg_' and relkind in ('r', 'p', 'v', 'S')
     union all select 'function ' || oid || ' ' || xmin || ' ' || ctid from pg_proc where oid > 16383
     union all select 'schema ' || nspname || ' ' || xmin || ' ' || ctid from pg_namespace
     union all select 'column ' || attrelid || ' ' || attname || ' ' || xmin from pg_attribute
                where attacl is not null
     union all select 'policy ' || oid || ' ' || xmin || ' ' || ctid from pg_policy
     union all select 'default ' || oid || ' ' || xmin || ' ' || ctid from pg_default_acl
     union all select 'record ' || xmin || ' ' || ctid from staff_reach.record
     order by 1`,
  );
  return rows.map((row) => String(row.line));
}

export const tenantUrl = (env: Env, role: 'MIGRATOR' | 'CLIENT' | 'ADMIN' | 'OPS' = 'MIGRATOR') =>
  env[`${role}_TENANT_DATABASE_URL`] ?? '';
export const platformUrl = (env: Env, role: 'MIGRATOR' | 'OPS' = 'MIGRATOR') =>
  env[`${role}_PLATFORM_DATABASE_URL`] ?? '';

/** `env` with the addresses of these roles only. */
export const only = (
  env: Env,
  ...roles: ('ADMIN' | 'OPS' | 'CLIENT' | 'MIGRATOR' | 'DISPATCH')[]
): Env =>
  Object.fromEntries(Object.entries(env).filter(([name]) => roles.some((r) => name.startsWith(r))));

/**
 * `env` as a process of the staff side has it that nobody gave an address of `erp_ops`: the plain
 * names and `ADMIN_*`, both of `erp_admin`.
 */
export const adminOnly = (env: Env): Env => ({
  ...only(env, 'ADMIN'),
  PLATFORM_DATABASE_URL: env.ADMIN_PLATFORM_DATABASE_URL ?? '',
  TENANT_DATABASE_URL: tenantUrl(env, 'ADMIN'),
});

/**
 * Makes `env` the environment of the process, until `vi.unstubAllEnvs()`: every database address is
 * one of it.
 */
export function processEnv(env: Env): void {
  for (const name of Object.keys(process.env)) {
    if (/_DATABASE_URL(_[A-Z0-9_]+)?$/.test(name)) vi.stubEnv(name, undefined);
  }
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
}

/**
 * Makes the database addresses of `env` those of the process and answers the undo. For a whole file: not
 * by `vi.stubEnv`, whose stubs a case of the file may end.
 */
export function leadProcess(env: Env): () => void {
  const addresses = () =>
    Object.entries(process.env).filter(([name]) => /_DATABASE_URL(_[A-Z0-9_]+)?$/.test(name));
  const lead = (next: NodeJS.ProcessEnv): void => {
    for (const [name] of addresses()) delete process.env[name];
    Object.assign(process.env, next);
  };
  const before = Object.fromEntries(addresses());
  lead(env);
  return () => lead(before);
}

/** The URL of the dispatcher, which alone sees every pointer and every job. */
export const dispatchUrl = (env: Env): string => env.DISPATCH_TENANT_DATABASE_URL ?? '';

export const differences = (env: Env): Promise<ReachDifference[]> =>
  on(tenantUrl(env), reachDifference);

export interface Ran extends MigrateResult {
  lines: string[];
}

/** A migrate run over `env`, its lines kept. */
export async function run(env: Env, options: MigrateOptions = {}): Promise<Ran> {
  const lines: string[] = [];
  const result = await migrate({
    env,
    generated: 'skip',
    retryPauseMs: 50,
    log: (line) => lines.push(line),
    ...options,
  });
  return { ...result, lines };
}

/** Tenant files after those of the checkout, by name and SQL (`extraFiles` of `migrate`). */
export function tenantFiles(): (files: Record<string, string>) => MigrateOptions['extraFiles'] {
  const dir = mkdtempSync(join(tmpdir(), 'erp-t12h-reach-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  return (files) =>
    Object.entries(files).map(([name, sql]) => {
      writeFileSync(join(dir, name), sql);
      return { kind: 'tenant' as const, path: join(dir, name) };
    });
}

/**
 * A migrate run with the platform files and those tenant files of the checkout that `keep` takes, for
 * files that arrive later than others: the names of the tenant files it applied, and its lines.
 */
export function someTenantFiles(): (
  env: Env,
  keep: (name: string) => boolean,
) => Promise<{ applied: string[]; lines: string[] }> {
  const folders: string[] = [];
  afterAll(() => {
    for (const dir of folders) rmSync(dir, { recursive: true, force: true });
  });
  return async (env, keep) => {
    const dir = mkdtempSync(join(tmpdir(), 'erp-t12h-some-'));
    folders.push(dir);
    symlinkSync(join(defaultMigrationsDir, 'platform'), join(dir, 'platform'));
    mkdirSync(join(dir, 'tenant'));
    for (const name of readdirSync(join(defaultMigrationsDir, 'tenant'))) {
      if (name.endsWith('.sql') && keep(name)) {
        copyFileSync(join(defaultMigrationsDir, 'tenant', name), join(dir, 'tenant', name));
      }
    }
    const { applied, lines } = await run(env, { migrationsDir: dir });
    return { applied: applied.filter((a) => a.kind === 'tenant').map((a) => a.name), lines };
  };
}

/** A tenant of a scratch database that holds both sides, by a connection of the migrator. */
export async function tenantIn(sql: postgres.Sql): Promise<string> {
  const id = newId();
  await sql.unsafe(
    `insert into platform.plans (key, name) values ('testing', 'Testing') on conflict (key) do nothing`,
  );
  await sql.unsafe(
    `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
     select $1::uuid, 'Reach', $2, 'active', d.region, d.id, 'testing'
       from platform.databases d where d.id = 'main'`,
    [id, `r${id.replaceAll('-', '').slice(-14)}`],
  );
  return id;
}

/** A tenant with a record type that waits for its generated table. */
export async function generatedType(
  sql: postgres.Sql,
): Promise<{ tenantId: string; typeId: string }> {
  const tenantId = await tenantIn(sql);
  const typeId = newId();
  await sql.begin(async (tx) => {
    await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await tx.unsafe(
      `insert into tenant.record_type_placements
         (tenant_id, type_id, state, plan, flagged_at, planned_at)
       values ($1, $2, 'planned', $3::jsonb, now(), now())`,
      [tenantId, typeId, { v: 1, typeId, columns: [] }],
    );
  });
  await sql.unsafe(
    `insert into platform.record_type_moves (tenant_id, type_id, state, ddl_pending)
     values ($1, $2, 'planned', true)`,
    [tenantId, typeId],
  );
  return { tenantId, typeId };
}

/** A change that writes no row of its own: what every write does beside it (audit, outbox, feed). */
export function change(): Change<string> {
  const request = newId();
  return {
    actor: { userId: null, staffId: null, requestId: request },
    action: 'test.reach',
    object: { kind: 'test', id: request },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => 'written',
    audit: () => ({ request }),
    events: () => [{ topic: 'test.reach', payload: { request } }],
  };
}

/** `scratchInState`, whose databases are dropped after the file. */
export function statesOfFile(): (state: ReachState) => Promise<ScratchInState> {
  const made: ScratchInState[] = [];
  afterAll(() => Promise.all(made.splice(0).map((db) => db.drop())));
  return async (state) => {
    const db = await scratchInState(state);
    made.push(db);
    return db;
  };
}

/**
 * The state of a database, when it is whole: in A both roles hold the same, in B `erp_admin` holds
 * nothing and `erp_ops` its list. Else what is wrong.
 */
export async function cleanState(sql: postgres.Sql): Promise<ReachState | string[] | null> {
  const state = await reachState(sql);
  const wrong =
    state === 'B'
      ? Object.values(await stateBProblems(sql)).flat()
      : (await reachDifference(sql)).map((d) => `${d.change} ${d.right} on ${d.object}`);
  return wrong.length === 0 ? state : wrong;
}

type Cluster = Awaited<ReturnType<typeof startCluster>>;

export interface RoleCluster {
  /** Statements as the superuser, one after another, in the database `postgres`. */
  sql(...statements: string[]): Promise<void>;
  /** The server itself. */
  cluster: Cluster;
  /** A database migrated while `erp_ops` did not exist, as every hosted database is today. */
  migrated(name: string): Promise<Env>;
  /** An empty database. */
  empty(name: string): Promise<Env>;
  stop(): Promise<void>;
}

/** `create role erp_ops` as `pnpm db:setup` makes it, with more attributes. */
export const makeOps = (attrs = '') =>
  `create role erp_ops login ${attrs} password 'erp_ops_local'`;

/** A cluster of its own, whose role `erp_ops` is dropped before anything is migrated. */
export async function roleCluster(): Promise<RoleCluster & { base: Ran }> {
  const cluster: Cluster = await startCluster();
  const sql = async (...statements: string[]) => {
    for (const statement of statements) await cluster.query('postgres', statement);
  };
  await sql('drop role erp_ops');
  const empty = async (name: string): Promise<Env> => {
    await cluster.createDatabase(name);
    return envOf(cluster, name) as Env;
  };
  const base = await run(await empty('base'));
  return {
    base,
    cluster,
    sql,
    empty,
    // A copy takes the privileges of the database not over by itself (`createFromScratchTemplate`).
    migrated: async (name) => {
      await sql(`create database ${name} template base owner erp_migrator`);
      await sql(`update pg_database set datacl = (select datacl from pg_database where datname = 'base')
                  where datname = '${name}'`);
      return envOf(cluster, name) as Env;
    },
    stop: () => cluster.stop(),
  };
}
