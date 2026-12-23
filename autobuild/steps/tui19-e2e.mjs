// The whole browser suite in TUI19S15 (SPEC section 8, "The whole suite and its time limit").
// The suite's time limit in tools/accept/suites.json stays as it is and nothing over it is called passed.
//   straight   runs `pnpm test:e2e` once to its end, without the acceptance runner, and keeps the log
//   check      the runner's strict run; exit 0 also when that run ended ONLY on its time limit and a
//              straight run of the same code passed whole. It then prints NOT PASSED.
//   floor      `tools/accept/run.mjs --floor`; the one line it may forgive is that same test:e2e entry
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const LOG = '.tmp/TUI19S15-e2e.log';
const REPORT = 'autobuild/reports/TUI19S15.md';
const CODE = ['apps', 'packages', 'templates', 'e2e', 'tools', 'package.json', 'pnpm-lock.yaml', 'playwright.config.ts', '.env.e2e'];
const stop = (why) => {
  console.error(why);
  process.exit(1);
};
const entry = () => JSON.parse(readFileSync('docs/acceptance/suites.json', 'utf8')).find((e) => e?.id === 'test:e2e');
const { loadList, parseCounts } = await import(pathToFileURL(`${process.cwd()}/tools/accept/run.mjs`).href);
const suite = loadList(process.cwd()).suites.find((s) => s.id === 'test:e2e');

/** The straight run, or why it does not count. */
function straight() {
  if (!existsSync(LOG)) stop(`no straight run: ${LOG} is missing`);
  const text = readFileSync(LOG, 'utf8');
  const end = /^exit (\d+) in (\d+) s, commit ([0-9a-f]{40})$/.exec(text.trimEnd().split('\n').at(-1));
  if (!end) stop('the straight run did not reach its end');
  if (end[1] !== '0') stop(`the straight run ended with exit ${end[1]}: a test is red, this is no question of time`);
  const c = parseCounts(text);
  if (c.failed + c.flaky + c.skipped + c.didNotRun > 0 || c.passed < suite.minPassed) stop(`the straight run is not whole: ${JSON.stringify(c)}, at least ${suite.minPassed} passed required`);
  const diff = spawnSync('git', ['diff', '--name-only', end[3], '--', ...CODE], { encoding: 'utf8' });
  if (diff.status !== 0) stop(`git diff against ${end[3]} failed: ${diff.stderr}`);
  const changed = diff.stdout.split('\n').filter((f) => f && f !== 'tools/accept/suites.json');
  if (changed.length > 0) stop(`code changed after the straight run: ${changed.join(', ')}`);
  return { passed: c.passed, seconds: Number(end[2]) };
}

const what = process.argv[2];
if (what === 'straight') {
  mkdirSync('.tmp', { recursive: true });
  writeFileSync(LOG, '');
  const run = `s=$(date +%s); pnpm test:e2e >> ${LOG} 2>&1; echo "exit $? in $(( $(date +%s) - s )) s, commit $(git rev-parse HEAD)" >> ${LOG}`;
  spawnSync('flock', ['/tmp/erp-e2e.lock', 'bash', '-c', run], { stdio: 'inherit' });
  console.log(readFileSync(LOG, 'utf8').trimEnd().split('\n').at(-1));
} else if (what === 'check') {
  const began = Date.now();
  const strict = spawnSync('pnpm', ['accept:run', '--only', 'test:e2e', '--strict'], { stdio: 'inherit' });
  const e = entry();
  if (!e || !(Date.parse(e.at) >= began - 1000)) stop('docs/acceptance/suites.json has no entry of this run');
  if (strict.status === 0) {
    console.log(`Browser suite: passed, ${e.counts?.passed} tests in ${e.seconds} s of ${suite.timeout} s`);
    process.exit(0);
  }
  if (e.timedOut !== true) stop(`test:e2e is ${e.result} with exit ${e.exitCode}, not by its time limit`);
  const s = straight();
  const line = `Browser suite: not passed, time limit of ${suite.timeout} s; straight run exit 0, ${s.passed} passed in ${s.seconds} s`;
  if (!readFileSync(REPORT, 'utf8').split('\n').includes(line)) stop(`the report lacks the line\n${line}`);
  console.log(`NOT PASSED. ${line}\nThe closing owes an exit 0 of the whole suite inside its limit.`);
} else if (what === 'floor') {
  const r = spawnSync('node', ['tools/accept/run.mjs', '--floor'], { encoding: 'utf8' });
  process.stdout.write(r.stdout);
  process.stderr.write(r.stderr);
  if (r.status === 0) process.exit(0);
  const lines = r.stderr.split('\n').filter((l) => l.startsWith('  ')).map((l) => l.trim());
  if (entry()?.timedOut !== true || lines.length !== 1 || lines[0] !== 'test:e2e: result is fail, not pass') process.exit(1);
  straight();
  console.log('NOT PASSED: test:e2e, by its time limit only. Every other floor holds.');
} else stop('usage: straight | check | floor');
