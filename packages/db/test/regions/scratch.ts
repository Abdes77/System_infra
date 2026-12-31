// A database of its own for the tests that open a region (track TS7B): the shared test database
// stays with `eu` open only. `regionScratch()` copies the run's scratch template (fully migrated,
// one database for the platform and the tenant schemas); without a template (a run without the
// global setup) it migrates an empty one. Call it from a hook with `SCRATCH_TIMEOUT_MS` and
// `drop()` it in `afterAll`. Tests of other packages import this file by its path: they may not
// name the connection variables (`pnpm check`, db-access), so `stub` holds them for `vi.stubEnv`.
import { randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { commandEnv, type Env } from '../../src/env.ts';
import { migrate } from '../../src/migrate.ts';
import { createFromScratchTemplate } from '../../src/testing.ts';
import { psql, SCRATCH_TIMEOUT_MS } from '../dated/scratch.ts';

export { SCRATCH_TIMEOUT_MS };

export interface RegionScratch {
  /** The connection variables of every role, for `platformApi(role, env)`. */
  env: Env;
  /**
   * The same variables for `vi.stubEnv`, one by one; the URL of a further tenant database (`_B`
   * of `pnpm test:split`) is empty, which counts as unset, so nothing reaches the shared databases.
   */
  stub: Record<string, string>;
  /**
   * One statement as the migrator. Every call uses the same connection, so `begin` and `commit`
   * sent through it hold a transaction open in between.
   */
  sql<T extends object = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  /** Closes the connection and drops the database; safe to call twice. */
  drop(): Promise<void>;
}

const URL_NAME = /^(?:[A-Z]+_)?(?:PLATFORM|TENANT)_DATABASE_URL(_[A-Z0-9_]+)?$/;

/** The connection variables of this run, each naming the database `name`. */
function urlsFor(name: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(commandEnv(undefined))) {
    const match = URL_NAME.exec(key);
    if (!match || !value) continue;
    if (match[1]) {
      out[key] = '';
      continue;
    }
    const url = new URL(value);
    url.pathname = `/${name}`;
    out[key] = url.toString();
  }
  return out;
}

export async function regionScratch(): Promise<RegionScratch> {
  const name = `erp_regions_${randomBytes(4).toString('hex')}`;
  const stub = urlsFor(name);
  const dropDatabase = () => psql(`drop database if exists "${name}" with (force)`);
  try {
    if (!createFromScratchTemplate(name, (text) => psql(text))) {
      psql(`create database "${name}" owner erp_migrator`);
      await migrate({ env: stub, log: () => {} });
    }
  } catch (error) {
    dropDatabase();
    throw error;
  }
  const url = stub.MIGRATOR_PLATFORM_DATABASE_URL ?? stub.PLATFORM_DATABASE_URL;
  if (!url) throw new Error('no platform URL of the migrator in the environment of the run');
  const conn = postgres(url, { max: 1, onnotice: () => {} });
  return {
    env: { ...stub },
    stub,
    async sql<T extends object = Record<string, unknown>>(text: string, params: unknown[] = []) {
      const rows = await conn.unsafe(text, params as never[]);
      return rows.map((row) => ({ ...row })) as unknown as T[];
    },
    async drop() {
      await conn.end({ timeout: 5 });
      dropDatabase();
    },
  };
}
