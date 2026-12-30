// The proof that one full `pnpm verify` ran for a step, and the check of a step's own tests (track TADY; it leaves with
// the archive). Plain Node, used by the briefs' gate note and by every gate of autobuild/plan.json. No step edits it.
//
//   node autobuild/steps/verify-proof.mjs run <step id>
//       runs `pnpm verify` to its end and keeps .tmp/tady-<id>.log, .tmp/tady-<id>.json (vitest's report) and .tmp/tady-<id>.exit ("exit <code> in <s> s, started <ms>").
//       About 20 minutes: start it in the background.
//   node autobuild/steps/verify-proof.mjs check <step id> [<test file that must be in the report>]
//       passes when the report line is there, the run was full, green, and started after the last change of a source file. In a new
//       container (.tmp is not in git) it passes on the step's own commit with its committed report, while no source file differs from it.
//   node autobuild/steps/verify-proof.mjs tests <step id> '<describe>|<describe>' <path>...
//       runs the paths with `pnpm test`: all green, every named `*.test.ts` file present, every named describe with cases that all
//       passed; a `*.live.test.ts` file present with every case skipped.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
process.chdir(root);
/** A full run has 48,700 tests and more (T14U, 21 December 2026); a partial run has far fewer. */
const FULL = 48_000;
const SOURCE = ['packages', 'apps', 'tools', 'templates', 'e2e', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'vitest.config.ts'];
const LINE = /^[\s>*_`-]*Verify:[\s*_`]*exit 0 in [0-9.,]+/m;

const [mode, id, ...rest] = process.argv.slice(2);
if (!mode || !/^[A-Za-z0-9]+$/.test(id ?? '')) {
  console.error('usage: verify-proof.mjs run|check|tests <step id> ...');
  process.exit(2);
}
const file = (ext) => join('.tmp', `tady-${id}.${ext}`);
const git = (...args) => spawnSync('git', args, { encoding: 'utf8' }).stdout ?? '';
const lines = (text) => text.split('\n').filter(Boolean);
const fail = (problems) => {
  console.error(`verify-proof ${mode} ${id}:\n- ${problems.join('\n- ')}`);
  process.exit(1);
};
const json = (path) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
};

/** Source files that differ from HEAD, new ones too, with the time of their last change (a deleted file: its folder's). */
function changed() {
  const names = new Set([
    ...lines(git('diff', '--name-only', 'HEAD', '--', ...SOURCE)),
    ...lines(git('ls-files', '-o', '--exclude-standard', '--', ...SOURCE)),
  ]);
  return [...names].map((name) => {
    let path = name;
    while (!existsSync(path)) path = dirname(path);
    return { name, at: statSync(path).mtimeMs };
  });
}

if (mode === 'run') {
  mkdirSync('.tmp', { recursive: true });
  for (const ext of ['exit', 'json', 'log']) rmSync(file(ext), { force: true });
  const out = openSync(file('log'), 'w');
  const go = (...args) => spawnSync('pnpm', args, { stdio: ['ignore', out, out] }).status ?? 1;
  const started = Date.now();
  const code = go('verify');
  if (existsSync('.tmp/verify/vitest.json')) copyFileSync('.tmp/verify/vitest.json', file('json'));
  const line = `exit ${code} in ${Math.round((Date.now() - started) / 1000)} s, started ${started}`;
  writeFileSync(file('exit'), `${line}\n`);
  console.log(line);
  process.exit(code);
}

if (mode === 'check') {
  const problems = [];
  const report = join('autobuild', 'reports', `${id}.md`);
  const text = existsSync(report) ? readFileSync(report, 'utf8') : '';
  if (!LINE.test(text)) problems.push(`${report} has no line "Verify: exit 0 in <s> s"`);
  const touched = changed();
  const again = 'run the full verify again (verify-proof.mjs run)';
  if (!existsSync(file('exit')) && !existsSync(file('json'))) {
    const commit = lines(git('log', '-1', '-E', '--format=%H', `--grep=^${id}: `))[0];
    const kept = commit && LINE.test(git('show', `${commit}:${report}`));
    const same = commit && touched.length === 0 && lines(git('diff', '--name-only', commit, '--', ...SOURCE)).length === 0;
    if (!kept || !same) problems.push(`no run is kept in .tmp for ${id}, and its commit does not stand for one: ${again}`);
  } else {
    const run = /^exit (\d+) in \d+ s, started (\d+)$/m.exec(existsSync(file('exit')) ? readFileSync(file('exit'), 'utf8') : '');
    if (run?.[1] !== '0') problems.push(`${file('exit')} does not say "exit 0": ${again}`);
    const j = json(file('json'));
    if (!j) problems.push(`${file('json')} is missing or no JSON: ${again}`);
    else {
      if (j.success !== true || j.numFailedTests !== 0 || j.numFailedTestSuites !== 0) problems.push(`${j.numFailedTests} tests failed`);
      if (!(j.numTotalTests >= FULL)) problems.push(`${j.numTotalTests} tests are no full run (at least ${FULL})`);
      const want = rest[0];
      if (want && !j.testResults.some((r) => String(r.name).endsWith(want) && r.status === 'passed')) problems.push(`the run has no passing ${want}`);
    }
    const late = run ? touched.filter((f) => f.at > Number(run[2])) : [];
    if (late.length > 0) problems.push(`changed after the run started: ${late.slice(0, 8).map((f) => f.name).join(', ')}: ${again}`);
  }
  if (problems.length > 0) fail(problems);
  console.log(`verify-proof check ${id}: ok`);
  process.exit(0);
}

if (mode === 'tests') {
  const [titles, ...paths] = rest;
  const report = join('.tmp', `tady-${id}-tests.json`);
  mkdirSync('.tmp', { recursive: true });
  rmSync(report, { force: true });
  const run = spawnSync('pnpm', ['test', ...paths, '--reporter=default', '--reporter=json', `--outputFile.json=${report}`], { stdio: 'inherit' });
  const j = json(report);
  if (!j) fail(['vitest wrote no report']);
  const problems = [];
  if (run.status !== 0 || j.success !== true) problems.push(`vitest: exit ${run.status}, ${j.numFailedTests} tests failed`);
  const of = (path) => j.testResults.find((r) => String(r.name).endsWith(path));
  for (const path of paths.filter((p) => /\.test\.tsx?$/.test(p))) {
    const found = of(path);
    if (!found || found.assertionResults.length === 0) problems.push(`${path} did not run`);
    else if (path.includes('.live.test.') && found.assertionResults.some((a) => a.status === 'passed' || a.status === 'failed')) problems.push(`${path}: a live case ran`);
  }
  const cases = j.testResults.flatMap((r) => r.assertionResults);
  for (const title of titles.split('|').filter(Boolean)) {
    const mine = cases.filter((a) => a.ancestorTitles.includes(title));
    if (mine.length === 0) problems.push(`no case in describe "${title}"`);
    for (const a of mine) if (a.status !== 'passed') problems.push(`${title} > ${a.title}: ${a.status}`);
  }
  if (problems.length > 0) fail(problems.slice(0, 30));
  process.exit(0);
}
fail([`unknown mode ${mode}`]);
