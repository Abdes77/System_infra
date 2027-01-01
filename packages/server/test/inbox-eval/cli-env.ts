// Must be the first import of `cli.ts` (as `../ai-eval/cli-env.ts` is of its command): when
// `cli.ts` is the command being run, not imported by a test, the process environment is made the
// test databases' before any server module loads. Every database URL of the shell is dropped, so
// the evaluation never touches another database.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { testDatabaseEnv } from '../ai-eval/cli-env.ts';

const here = fileURLToPath(new URL('./cli.ts', import.meta.url));
if (process.argv[1] && resolve(process.argv[1]) === here) {
  const file = fileURLToPath(new URL('../../../../.env.test', import.meta.url));
  if (!existsSync(file)) {
    console.error('ai:eval:inbox: .env.test is missing; run pnpm db:setup');
    process.exit(2);
  }
  const next = testDatabaseEnv(
    process.env,
    parseEnv(readFileSync(file, 'utf8')) as Record<string, string>,
  );
  for (const name of Object.keys(process.env)) if (!(name in next)) delete process.env[name];
  Object.assign(process.env, next);
}
