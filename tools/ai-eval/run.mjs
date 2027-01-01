// `pnpm ai:eval` (design part 13, 2.20 and 4.2): measures a model and effort for an AI task on the
// evaluation set and writes `docs/ai-eval/<YYYY-MM-DD>-<task>.json`. Plain node: it checks the
// arguments first (a bad one, or `--live` without a key, exits 2 with one line before anything
// starts), prepares the test database as `tools/db/global-setup.mjs` does, then runs
// `packages/server/test/ai-eval/cli.ts` with tsx and exits with its code. The server's tsconfig is
// passed on: it gives the e-mail templates their JSX setting, which the repository root lacks.
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tsImport } from 'tsx/esm/api';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const cli = 'packages/server/test/ai-eval/cli.ts';
const argv = process.argv.slice(2);

const { parseEvalArgs, ArgError } = await tsImport(
  pathToFileURL(join(root, 'packages/server/test/ai-eval/args.ts')).href,
  import.meta.url,
);
let options;
try {
  options = parseEvalArgs(argv);
} catch (error) {
  if (!(error instanceof ArgError)) throw error;
  console.error(`ai:eval: ${error.message}`);
  process.exit(2);
}
const needsModel = options.models.includes('default');
if (options.live && (!process.env.ANTHROPIC_API_KEY || (needsModel && !process.env.AI_MODEL))) {
  console.error('ai:eval: not live: --live needs ANTHROPIC_API_KEY and AI_MODEL; nothing was run');
  process.exit(2);
}

const run = (cmd, args) => spawnSync(cmd, args, { cwd: root, stdio: 'inherit' });
for (const [cmd, args] of [
  ['node', ['tools/db/ensure.mjs']],
  ['pnpm', ['db:migrate', '--target', 'test']],
]) {
  const r = run(cmd, args);
  if (r.status !== 0) {
    console.error(`ai:eval: ${cmd} ${args.join(' ')} failed`);
    process.exit(r.status ?? 1);
  }
}
const r = run('pnpm', ['exec', 'tsx', '--tsconfig', 'packages/server/tsconfig.json', cli, ...argv]);
process.exit(r.status ?? 1);
