// `pnpm ai:eval:inbox` (TEVL2S05, Q37.117): measures the inbox's replies. Plain node, as
// `run.mjs` is: it checks the arguments first (a bad one exits 2 with one line; `--live` without
// its settings is skipped with one line and exit 0, both before the database is touched), prepares
// the test database, then runs `packages/server/test/inbox-eval/cli.ts` with tsx and exits with
// its code. No database URL of the shell is passed on.
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tsImport } from 'tsx/esm/api';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const cli = 'packages/server/test/inbox-eval/cli.ts';
const argv = process.argv.slice(2);

const { parseInboxEvalArgs, liveSkipLine, ArgError } = await tsImport(
  pathToFileURL(join(root, 'packages/server/test/inbox-eval/args.ts')).href,
  import.meta.url,
);
let options;
try {
  options = parseInboxEvalArgs(argv);
} catch (error) {
  if (!(error instanceof ArgError)) throw error;
  console.error(`ai:eval:inbox: ${error.message}`);
  process.exit(2);
}
const skipped = liveSkipLine(options, process.env);
if (skipped !== null) {
  console.log(skipped);
  process.exit(0);
}

const env = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.includes('DATABASE_URL')),
);
const run = (cmd, args) => spawnSync(cmd, args, { cwd: root, stdio: 'inherit', env });
for (const [cmd, args] of [
  ['node', ['tools/db/ensure.mjs']],
  ['pnpm', ['db:migrate', '--target', 'test']],
]) {
  const r = run(cmd, args);
  if (r.status !== 0) {
    console.error(`ai:eval:inbox: ${cmd} ${args.join(' ')} failed`);
    process.exit(3);
  }
}
const r = run('pnpm', ['exec', 'tsx', '--tsconfig', 'packages/server/tsconfig.json', cli, ...argv]);
process.exit(r.status ?? 3);
