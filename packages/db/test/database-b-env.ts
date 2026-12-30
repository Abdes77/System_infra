// The connections of tenant database `b` for a test in an ordinary run, which has database `main`
// alone. Here, because only packages/db names the connection variables (tools/checks/db-access.mjs).
import type { Env } from '../src/env.ts';

/**
 * The variables of database `b` that `env` lacks, each with the URL of `main` for the same role;
 * none under `pnpm test:split`, which has a real `b`. Set them with `vi.stubEnv`: two scratch
 * queues then belong to two databases, each in a schema of its own.
 */
export function databaseBEnv(env: Env = process.env): Record<string, string> {
  const out: Record<string, string> = {};
  for (const role of ['MIGRATOR', 'CLIENT', 'ADMIN', 'DISPATCH']) {
    const main = env[`${role}_TENANT_DATABASE_URL`];
    const name = `${role}_TENANT_DATABASE_URL_B`;
    if (main && !env[name]) out[name] = main;
  }
  return out;
}
