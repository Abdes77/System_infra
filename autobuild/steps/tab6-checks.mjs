// The gate commands of track TAB6 that no package script covers (after tab3-checks.mjs of track TAB3).
//   node autobuild/steps/tab6-checks.mjs phases
//     `ensure` alone, then typecheck, lint and check side by side; every exit code counts. Two checks of a
//     step may not run it at once with `pnpm verify`.
//   … verify start <step>    one full `pnpm verify` to its end, in the background; returns at once
//   … verify wait <step>     waits up to 9 minutes; call it again until it prints `VERIFY-END exit <code> in <n> s`
//     The run is recorded in autobuild/reports/<step>.verify.json. A test database over 1 GB is packed before.
//   … verified <step>        that run ended with exit 0, the report has `Verify: exit 0 in <n> s` with the same
//     seconds, and in the build phase the code (all but docs/ and autobuild/) is the code that run saw. What a
//     reviewer changed is covered by the next step's full run.
//   … report <step> '<Line:>' …    the report has a line that starts with each text
//   … browser <seconds> <spec> …   runs the browser tests; their times together are at most <seconds>
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url);
const root = join(dirname(self), '..', '..');
process.chdir(root);
const TMP = '.tmp/tab6';
mkdirSync(TMP, { recursive: true });

function fail(message) {
  console.error(`tab6-checks: ${message}`);
  process.exit(1);
}
const text = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');
const json = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null);
const tail = (file, n = 40) => text(file).trimEnd().split('\n').slice(-n).join('\n');
const stepOf = (id) => (/^TAB6S[0-9]{2}[a-z]?$/.test(id ?? '') ? id : fail(`not a step of TAB6: "${id ?? ''}"`));
const seconds = (since) => Math.round((Date.now() - since) / 1000);

const git = (args, env) => {
  const r = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, ...env } });
  if (r.status !== 0) fail(`git ${args.join(' ')}: ${r.stderr.trim()}`);
  return r.stdout.trim();
};
/** The id of the code as it lies in the working tree, new and deleted files included, without docs/ and autobuild/. */
function codeTree() {
  const index = join(root, TMP, `index-${process.pid}`);
  const env = { GIT_INDEX_FILE: index };
  git(['read-tree', 'HEAD'], env);
  git(['add', '-A', '--', ':(top)', ':(top,exclude)autobuild', ':(top,exclude)docs'], env);
  git(['rm', '-r', '-q', '--cached', '--ignore-unmatch', '--', 'autobuild', 'docs'], env);
  const tree = git(['write-tree'], env);
  rmSync(index, { force: true });
  return tree;
}

async function phases() {
  const ensure = spawnSync('node', ['tools/verify.mjs', '--only', 'ensure'], { encoding: 'utf8' });
  if (ensure.status !== 0) fail(`ensure failed:\n${ensure.stdout}${ensure.stderr}`);
  const started = Date.now();
  const run = (name) =>
    new Promise((done) => {
      const log = `${TMP}/${name}.log`;
      const out = openSync(log, 'w');
      spawn('pnpm', [name], { stdio: ['ignore', out, out] }).on('close', (code) => {
        console.log(`${name}: exit ${code} after ${seconds(started)} s`);
        done(code === 0 ? null : `---- ${name}, the end of ${log}\n${tail(log)}`);
      });
    });
  const bad = (await Promise.all(['typecheck', 'lint', 'check'].map(run))).filter(Boolean);
  if (bad.length > 0) fail(`${bad.length} of 3 phases failed\n${bad.join('\n')}`);
}

const logOf = (step) => `${TMP}/verify-${step}.log`;
const PID = `${TMP}/verify.pid`;
const isRunning = () => {
  const pid = Number(text(PID));
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

function verifyRun(step) {
  const log = logOf(step);
  const record = `autobuild/reports/${step}.verify.json`;
  mkdirSync('autobuild/reports', { recursive: true });
  rmSync(record, { force: true });
  rmSync('.tmp/verify/vitest.json', { force: true });
  spawnSync('pg_ctlcluster', ['16', 'main', 'start']);
  const sql = "select datname from pg_database where datname like 'erp_test%' and pg_database_size(datname) > 1e9";
  const big = spawnSync('runuser', ['-u', 'postgres', '--', 'psql', '-X', '-Atc', sql], { encoding: 'utf8' });
  for (const db of (big.stdout ?? '').split('\n').filter(Boolean)) {
    spawnSync('runuser', ['-u', 'postgres', '--', 'vacuumdb', '--full', '--analyze', '-d', db]);
  }
  const tree = codeTree();
  const started = Date.now();
  const r = spawnSync('sh', ['-c', `pnpm verify > ${log} 2>&1`]);
  const took = seconds(started);
  const exit = r.status ?? 1;
  const tests = json('.tmp/verify/vitest.json');
  const entry = {
    step,
    started: new Date(started).toISOString(),
    seconds: took,
    exit,
    testFiles: tests?.testResults?.length ?? 0,
    tests: tests?.numTotalTests ?? 0,
    tree,
    treeAfter: codeTree(),
  };
  writeFileSync(record, `${JSON.stringify(entry, null, 1)}\n`);
  writeFileSync(log, `${text(log).trimEnd()}\nVERIFY-END exit ${exit} in ${took} s\n`);
}

function verifyStart(step) {
  if (isRunning()) fail('a full verify is running already; two at once spoil each other');
  rmSync(logOf(step), { force: true });
  const child = spawn('node', [self, 'verify-run', step], { detached: true, stdio: 'ignore' });
  writeFileSync(PID, String(child.pid));
  child.unref();
  console.log(`started; log: ${logOf(step)}`);
}

async function verifyWait(step) {
  const end = () => /^VERIFY-END .*$/m.exec(text(logOf(step)))?.[0];
  for (let i = 0; i < 54 && !end() && isRunning(); i++) await new Promise((go) => setTimeout(go, 10_000));
  if (end()) console.log(end());
  else if (isRunning()) console.log(`still running:\n${tail(logOf(step), 3)}`);
  else fail('the run is gone without an end: start it again');
}

function verified(step) {
  const file = `autobuild/reports/${step}.verify.json`;
  const r = json(file) ?? fail(`${file} is missing: node autobuild/steps/tab6-checks.mjs verify start ${step}`);
  if (r.step !== step || r.exit !== 0) fail(`${file}: exit ${r.exit}`);
  if (!(r.testFiles > 1000)) fail(`${file}: ${r.testFiles} test files, so it was no full run`);
  if (r.treeAfter !== r.tree) fail('code changed while the full verify ran: run it again');
  const line = /^Verify: exit 0 in ([0-9]+) s/m.exec(text(`autobuild/reports/${step}.md`));
  if (Number(line?.[1]) !== r.seconds) fail(`autobuild/reports/${step}.md lacks "Verify: exit 0 in ${r.seconds} s"`);
  const now = codeTree();
  if (now === r.tree) return console.log('tab6-checks: the full verify saw exactly this code');
  const changed = git(['diff-tree', '-r', '--name-only', r.tree, now]);
  const at = json('autobuild/state.json')?.current;
  if (at?.id !== step || at?.phase !== 'review') fail(`code changed after the full verify, run it again:\n${changed}`);
  console.log(`tab6-checks: changed by the review, covered by the next full run:\n${changed}`);
}

function report(step, lines) {
  const have = text(`autobuild/reports/${step}.md`).split('\n');
  const missing = lines.filter((l) => !have.some((h) => h.startsWith(l)));
  if (lines.length === 0 || missing.length > 0) fail(`autobuild/reports/${step}.md lacks: ${missing.join(' | ')}`);
  console.log(`tab6-checks: ${lines.length} report lines found`);
}

function browser(most, specs) {
  if (!(Number(most) > 0) || specs.length === 0) fail('usage: browser <seconds> <spec> …');
  const file = `${TMP}/browser.json`;
  rmSync(file, { force: true });
  const env = { ...process.env, PLAYWRIGHT_JSON_OUTPUT_FILE: file };
  const r = spawnSync('pnpm', ['test:e2e', ...specs, '--reporter=list,json'], { stdio: 'inherit', env });
  if (r.status !== 0) fail(`the browser tests ended with ${r.status}`);
  let ms = 0;
  let n = 0;
  const walk = (suite) => {
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests) for (const one of t.results) { ms += one.duration; n += 1; }
    }
    for (const inner of suite.suites ?? []) walk(inner);
  };
  for (const suite of json(file)?.suites ?? []) walk(suite);
  const s = Math.ceil(ms / 1000);
  console.log(`Browser time: ${s} s in ${n} tests (at most ${most} s)`);
  if (n === 0 || s > Number(most)) fail(`${n} tests took ${s} s, allowed are ${most} s`);
}

const [command, ...args] = process.argv.slice(2);
if (command === 'phases') await phases();
else if (command === 'verify' && args[0] === 'start') verifyStart(stepOf(args[1]));
else if (command === 'verify' && args[0] === 'wait') await verifyWait(stepOf(args[1]));
else if (command === 'verify-run') verifyRun(stepOf(args[0]));
else if (command === 'verified') verified(stepOf(args[0]));
else if (command === 'report') report(stepOf(args[0]), args.slice(1));
else if (command === 'browser') browser(args[0], args.slice(1));
else fail('commands: phases, verify start|wait <step>, verified <step>, report <step> <line>…, browser <seconds> <spec>…');
