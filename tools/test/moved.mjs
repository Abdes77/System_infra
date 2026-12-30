// pnpm test:moved [paths]: runs the suites of the record store with the sample json type of every
// test tenant in a generated table (docs/design/part-33.md 2.15; docs/contracts/tenancy.md §9). Without a
// path: the record store, the frozen permission contract, the permission matrix and the isolation
// suite, then the two contract folders again with every sample field indexed. With paths: only those.
//
// It leaves a proof of the run, .tmp/test-moved.json (another file with --proof=<path>), with
// Vitest's own reports in the folder of the same name; autobuild/steps/ts10b-proof.mjs judges it.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

// The closing slash keeps packages/records apart from a package whose name goes on.
const CONTRACTS = ['packages/records/test/contract/', 'packages/permissions/test/contract/'];
const FOLDERS = [
  'packages/records/',
  'packages/permissions/test/contract/',
  'packages/permissions/test/matrix/',
  'packages/server/test/isolation/',
];

/** One hash over every file that can change what a run does, as ts10b-proof.mjs computes it. */
const CODE =
  'git ls-files -co --exclude-standard -- apps packages templates tools package.json vitest.config.ts' +
  ' | LC_ALL=C sort | xargs sha256sum | sha256sum | cut -c1-64';
export const codeHash = () =>
  execFileSync('bash', ['-c', CODE], { cwd: root, encoding: 'utf8' }).trim();

/**
 * The environment of a run: `env` with the moved placement and without what would lead it
 * elsewhere, the other record layout and every database URL (`.env.test.moved` names them all).
 */
export function movedRunEnv(env, indexed) {
  const own = Object.entries(env).filter(
    ([name]) =>
      !name.includes('DATABASE_URL') &&
      name !== 'RECORDS_TEST_LAYOUT' &&
      name !== 'SAMPLE_FORCE_INDEXED',
  );
  return {
    ...Object.fromEntries(own),
    ERP_TEST_ENV: 'moved',
    RECORDS_TEST_PLACEMENT: 'moved',
    ERP_CONTRACT: '1',
    ...(indexed ? { SAMPLE_FORCE_INDEXED: '1' } : {}),
  };
}

/** The Vitest runs of a command line: its paths, else the whole suite. */
export function runsOf(paths, env = process.env) {
  if (paths.length > 0) return [{ paths, indexed: env.SAMPLE_FORCE_INDEXED === '1' }];
  return [
    { paths: FOLDERS, indexed: false },
    { paths: CONTRACTS, indexed: true },
  ];
}

function main(argv) {
  const option = '--proof=';
  const proof =
    argv.find((a) => a.startsWith(option))?.slice(option.length) || '.tmp/test-moved.json';
  const paths = argv.filter((a) => !a.startsWith(option));
  const strange = paths.find((a) => a.startsWith('-'));
  if (strange !== undefined || !proof.endsWith('.json')) {
    console.error('usage: pnpm test:moved [paths] [--proof=<file>.json]');
    return 2;
  }
  const reports = proof.slice(0, -'.json'.length);
  rmSync(join(root, proof), { force: true });
  mkdirSync(join(root, reports), { recursive: true });

  const code = codeHash();
  const started = Date.now();
  let exitCode = 0;
  const runs = runsOf(paths).map(({ paths: wanted, indexed }, i) => {
    const report = `${reports}/${i + 1}.json`;
    rmSync(join(root, report), { force: true });
    const { status } = spawnSync(
      'pnpm',
      [
        'exec',
        'vitest',
        'run',
        ...wanted,
        '--reporter=default',
        '--reporter=json',
        `--outputFile.json=${report}`,
      ],
      { cwd: root, stdio: 'inherit', env: movedRunEnv(process.env, indexed) },
    );
    exitCode ||= status ?? 1;
    return { report, indexed };
  });
  const seconds = Math.round((Date.now() - started) / 1000);
  if (codeHash() !== code) {
    console.error('test:moved: files changed during the run, so it leaves no proof');
    return exitCode;
  }
  const at = new Date().toISOString();
  writeFileSync(
    join(root, proof),
    `${JSON.stringify({ at, code, exitCode, seconds, runs }, null, 2)}\n`,
  );
  return exitCode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main(process.argv.slice(2)));
}
