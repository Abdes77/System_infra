// Must be the first import of `cli.ts`: when `cli.ts` is the command being run (not imported by a
// test), the process environment is made the test databases' before any server module loads. The
// settings come from `.env.test`, the file `vitest.config.ts` reads for its projects; every
// database URL of the shell is dropped first, so the evaluation never touches another database.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

/** The environment of the run: no database URL of `env`, then the variables of the file. */
export function testDatabaseEnv(
  env: Record<string, string | undefined>,
  file: Record<string, string>,
): Record<string, string | undefined> {
  const kept = Object.entries(env).filter(([name]) => !name.includes('DATABASE_URL'));
  return { ...Object.fromEntries(kept), ...file };
}

const here = fileURLToPath(new URL('./cli.ts', import.meta.url));
if (process.argv[1] && resolve(process.argv[1]) === here) {
  const root = resolve(fileURLToPath(new URL('../../../..', import.meta.url)));
  const file = resolve(root, '.env.test');
  if (!existsSync(file)) {
    console.error('ai:eval: .env.test is missing; run pnpm db:setup');
    process.exit(2);
  }
  const next = testDatabaseEnv(process.env, parseEnv(readFileSync(file, 'utf8')));
  for (const name of Object.keys(process.env)) if (!(name in next)) delete process.env[name];
  Object.assign(process.env, next);
  // As in a test run: outside one the sign-in library counts the codes sent, and the world signs in
  // more people than one address may ask codes for.
  process.env.NODE_ENV = 'test';
}
