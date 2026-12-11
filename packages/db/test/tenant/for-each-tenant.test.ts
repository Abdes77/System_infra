// ctx.forEachTenant (docs/contracts/tenancy.md §8): every active tenant in id order, and an
// interrupted step continues after the last tenant it finished; with `{ all: true }` every tenant
// of `platform.tenants` whatever its status (T02BS07).
//
// The walks run on a scratch database that this file creates, migrates (platform files) and drops
// (T02BS21e): the shared test database holds the tenants of every earlier run (tens of thousands,
// closed ones too), so a walk there grows with every run. Here the walk reaches exactly the
// tenants this file made, from the first to the last, and each case asserts the whole walk, not a
// filtered part.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OnlineStep } from '../../src/contract.ts';
import { localDbEnv } from '../../src/env.ts';
import { newId } from '../../src/id.ts';
import { defaultMigrationsDir, migrate } from '../../src/migrate.ts';
import { runOnline } from '../../src/online.ts';

/** Scratch databases of this file: `erp_t02b_each_<unix seconds>_<random>`. */
const PREFIX = 'erp_t02b_each_';
/** A scratch database a killed run left is dropped by the next run after this long. */
const STALE_MINUTES = 15;
/** Tenants of the scratch database: over two pages of the `{ all: true }` walk (100 each). */
const TENANT_COUNT = 205;

/** Runs one statement with psql as the local superuser (as `tools/db/lib.mjs` does). */
function psql(sql: string): string {
  const args = ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-At', '-d', 'postgres', '-c', sql];
  const asRoot = process.getuid?.() === 0;
  const hasRunuser =
    spawnSync('sh', ['-c', 'command -v runuser'], { stdio: 'ignore' }).status === 0;
  const [cmd, cmdArgs] =
    asRoot && hasRunuser ? ['runuser', ['-u', 'postgres', '--', 'psql', ...args]] : ['psql', args];
  const r = spawnSync(cmd, cmdArgs, { cwd: '/', encoding: 'utf8' });
  if (r.error || r.status !== 0) {
    throw new Error(`psql failed: ${r.error ? r.error.message : r.stderr.trim()}`);
  }
  return r.stdout.trim();
}

/** Drops the scratch databases of this file that killed runs left behind. */
function dropStale(): void {
  const cutoff = Math.floor(Date.now() / 1000) - STALE_MINUTES * 60;
  const like = PREFIX.replaceAll('_', '\\_');
  const names = psql(`select datname from pg_database where datname like '${like}%'`)
    .split('\n')
    .filter(Boolean);
  for (const old of names) {
    const m = /^erp_t02b_each_(\d+)_[0-9a-f]+$/.exec(old);
    if (m && Number(m[1]) < cutoff) psql(`drop database if exists "${old}" with (force)`);
  }
}

const name = `${PREFIX}${Math.floor(Date.now() / 1000)}_${randomBytes(4).toString('hex')}`;
/** The connection variables of every role, pointed at the scratch database only. */
const env: Record<string, string> = {};
for (const [key, value] of Object.entries(localDbEnv('test'))) {
  if (!key.endsWith('URL') || typeof value !== 'string') continue;
  const url = new URL(value);
  url.pathname = `/${name}`;
  env[key] = url.toString();
}

/** The tenants of the scratch database, in id order (ids from `newId` grow with time). */
const tenants: { id: string; status: 'active' | 'closed' }[] = [];
const ids = () => tenants.map((t) => t.id);
/**
 * A migrations folder with the platform files only: the walk reads `platform.tenants` and the
 * job cursors of the platform API, never a tenant table, so the scratch database needs no tenant
 * schema (which keeps the setup well under a second).
 */
const migrationsDir = mkdtempSync(join(tmpdir(), 'erp-each-'));
symlinkSync(join(defaultMigrationsDir, 'platform'), join(migrationsDir, 'platform'));
mkdirSync(join(migrationsDir, 'tenant'));

const activeIds = () => tenants.filter((t) => t.status === 'active').map((t) => t.id);
const closedIds = () => tenants.filter((t) => t.status === 'closed').map((t) => t.id);

beforeAll(async () => {
  dropStale();
  psql(`create database "${name}" owner erp_migrator`);
  await migrate({ env, migrationsDir, log: () => {}, retryPauseMs: 50 });
  // Active and closed tenants alternating in id order, so a walk that skipped or reordered them
  // would show. More than two pages of the walk (100 tenants each) and more than one page of
  // active tenants, so both walks continue across pages as they did on the shared database
  // (T02BS21e review).
  const statuses = Array.from({ length: TENANT_COUNT }, (_, i) =>
    i % 2 === 0 ? ('active' as const) : ('closed' as const),
  );
  const sql = postgres(env.MIGRATOR_PLATFORM_DATABASE_URL as string, {
    max: 1,
    onnotice: () => {},
  });
  try {
    await sql.unsafe(
      `insert into platform.plans (key, name) values ('testing', 'Testing') on conflict (key) do nothing`,
    );
    for (const status of statuses) tenants.push({ id: newId(), status });
    await sql.unsafe(
      `insert into platform.tenants
         (id, name, subdomain, status, region, database_id, plan_key, created_at, closed_at)
       select t.id, 't' || replace(t.id::text, '-', ''), 't' || replace(t.id::text, '-', ''),
              t.status, d.region, d.id, 'testing', now(),
              case when t.status = 'closed' then now() end
         from unnest($1::uuid[], $2::text[]) as t(id, status)
         join platform.databases d on d.id = 'main'`,
      [tenants.map((t) => t.id), tenants.map((t) => t.status)],
    );
    // The order of the fixture is the order of the platform table.
    const rows = await sql.unsafe(`select id::text as id from platform.tenants order by id`);
    expect(rows.map((r) => String(r.id))).toEqual(ids());
  } finally {
    await sql.end({ timeout: 5 });
  }
});

afterAll(() => {
  psql(`drop database if exists "${name}" with (force)`);
  rmSync(migrationsDir, { recursive: true, force: true });
});

/** Bookkeeping of one case, in a schema of its own in the scratch database. */
const metaSchema = () => `meta_t_${randomBytes(4).toString('hex')}`;

describe('ctx.forEachTenant', () => {
  it('visits every tenant in id order and resumes after the last finished one', async () => {
    const mine = activeIds();
    // More than one page of the walk of active tenants (100 each).
    expect(mine.length).toBeGreaterThan(100);
    const visited: string[] = [];
    let crash = true;
    const step: OnlineStep = {
      id: '0001_each_tenant',
      async run(ctx) {
        await ctx.forEachTenant(async (db, tenantId) => {
          expect(db.tenantId).toBe(tenantId);
          if (crash && tenantId === mine[2]) throw new Error('interrupted');
          visited.push(tenantId);
        });
      },
    };
    const options = { env, schema: metaSchema(), steps: [step], log: () => {} };
    await expect(runOnline(options)).rejects.toThrow('interrupted');
    expect(visited).toEqual(mine.slice(0, 2));

    crash = false;
    await runOnline(options);
    // The third tenant did not finish before the interruption, so it is visited now; the first
    // two are not visited again. The closed tenants are never visited.
    expect(visited).toEqual(mine);
  });

  it('with { all: true } visits every tenant whatever its status, in id order, and resumes too', async () => {
    const mine = ids();
    expect(mine).toHaveLength(TENANT_COUNT);
    expect(closedIds().length).toBeGreaterThan(100);
    const every: string[] = [];
    const activeOnly: string[] = [];
    let visits = 0;
    let crash = true;
    const step: OnlineStep = {
      id: '0001_every_tenant',
      async run(ctx) {
        await ctx.forEachTenant(
          async (db, tenantId) => {
            expect(db.tenantId).toBe(tenantId);
            visits += 1;
            if (crash && tenantId === mine[2]) throw new Error('interrupted');
            every.push(tenantId);
          },
          { all: true },
        );
        await ctx.forEachTenant(async (_db, tenantId) => {
          activeOnly.push(tenantId);
        });
      },
    };
    const options = { env, schema: metaSchema(), steps: [step], log: () => {} };
    await expect(runOnline(options)).rejects.toThrow('interrupted');
    expect(every).toEqual(mine.slice(0, 2));
    // The walk started at the first tenant of the table: two finished, the third interrupted.
    expect(visits).toBe(3);
    const before = visits;

    crash = false;
    await runOnline(options);
    // Closed tenants are visited, in id order, continuing after the last finished tenant; the
    // walk without the option still takes the active tenants only.
    expect(every).toEqual(mine);
    expect(every.filter((id) => closedIds().includes(id))).toEqual(closedIds());
    expect(activeOnly).toEqual(activeIds());
    expect(visits).toBeGreaterThan(before);
    // The resumed walk took the interrupted tenant and the ones after it, nothing before.
    expect(visits - before).toBe(mine.length - 2);
  }, 120_000);
});
