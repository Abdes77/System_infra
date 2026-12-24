// A database of its own for a test or a measurement of the import: which release is in use and the
// lock of the import are one for a whole database, and `erp_test` is shared by every test file.
import { randomBytes } from 'node:crypto';
import { localDbEnv } from '../../../packages/db/src/env.ts';
import { defaultMigrationsDir, migrate } from '../../../packages/db/src/migrate.ts';
import { createFromScratchTemplate } from '../../../packages/db/src/testing.ts';
import { psql, roles } from '../../db/lib.mjs';

/** For the hook that calls `ownDatabase`: without the template every migration runs. */
export const DATABASE_TIMEOUT_MS = 180_000;

export interface OwnDatabase {
  name: string;
  /** Signs in as the owner of the tables; for `connect` of `@erp/db`. */
  url: string;
  /** The same database as `erp_finder_import`, the role of a hosted import. */
  importUrl: string;
  /** Ends every connection to the database and removes it. Safe to call again. */
  drop(): void;
}

/** A migrated database: a copy of the run's scratch template, else a new one migrated here. */
export async function ownDatabase(): Promise<OwnDatabase> {
  const name = `erp_finder_${randomBytes(6).toString('hex')}`;
  const drop = () => {
    psql(`drop database if exists "${name}" with (force)`);
  };
  try {
    const copied = createFromScratchTemplate(name, (sql) => psql(sql));
    if (!copied) psql(`create database "${name}" owner erp_migrator`);
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(localDbEnv('test'))) {
      if (!key.endsWith('URL') || typeof value !== 'string') continue;
      const url = new URL(value);
      url.pathname = `/${name}`;
      env[key] = url.toString();
    }
    if (!copied)
      await migrate({ env, migrationsDir: defaultMigrationsDir, log: () => {}, retryPauseMs: 50 });
    const url = env.MIGRATOR_PLATFORM_DATABASE_URL as string;
    const importUrl = new URL(url);
    importUrl.username = 'erp_finder_import';
    importUrl.password = roles.erp_finder_import;
    return { name, url, importUrl: importUrl.toString(), drop };
  } catch (error) {
    drop();
    throw error;
  }
}
