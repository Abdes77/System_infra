// Commands of track TPREP1 for builders, reviewers and gates (autobuild/plan.json). Plain Node.
//   both '<command>' ['<after check>'...]   the command (a `pnpm test …`, or K2) beside one lane of typecheck,
//                       lint, check and what is named after it; both run to their end, exit 1 when either fails
//   prune               counts the tenants of the test database, prunes it, vacuums, counts again
//   verify <step id>    prune, then one full `pnpm verify` to its end; log and JSON report kept in .tmp/
//   report <step id> [<line start>...]   the builder's report lines, and the proof of its full verify
//   verified            the full verify of TPREP1S16b, on the committed code
//   e2e <n>/3           one part of the browser suite, its log kept in .tmp/
//   e2e-sum [<step id>] the three parts are the whole suite, all passed, on this code
//   floor               the recorded counts of the browser suites against `minPassed` (raised, never lowered)
//   base                the commit the track is compared with
//   docs [final] | fable
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync, closeSync, copyFileSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const [command, ...args] = process.argv.slice(2);
const bad = [];
const tmp = (name) => join(root, '.tmp', name);
const read = (file) => (existsSync(join(root, file)) ? readFileSync(join(root, file), 'utf8') : '');
const git = (...a) => {
  const r = spawnSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}`);
  return r.stdout;
};
const stop = (line) => {
  console.error(`tprep1-checks: ${line}`);
  process.exit(1);
};

/** The commit the track began at. */
const START = '4117a99956e61cfa7bf91abd0cee2116530bb9b5';
const STEP = /^TPREP1S\d\d[a-z]?$/;
/** What a full verify proves. Not in it: what is written from the run's own result. */
const CODE = [
  'packages', 'apps', 'e2e', 'templates', 'tools', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml',
  'turbo.json', 'biome.json', 'tsconfig.base.json', 'vitest.config.ts', 'playwright.config.ts',
  '.dependency-cruiser.cjs',
];
const NOT_CODE = new Set(['tools/test/count-baseline.json', 'tools/accept/suites.json']);
/** The steps whose review belongs on Fable. */
const OWED = ['S04', 'S07', 'S05', 'S09', 'S10', 'S17'];
/** One test file at least of each part of the track, which must have run and passed in the end. */
const TESTS = [
  'packages/preparation/test/',
  'packages/db/test/checklists-tables.test.ts',
  'packages/server/test/checklists/save.test.ts',
  'packages/server/test/checklists/photos.test.ts',
  'packages/server/test/checklists/erase.test.ts',
  'packages/server/test/checklists/small-pictures.test.ts',
  'packages/server/test/checklists/report.test.ts',
  'packages/server/test/checklists/attacks.test.ts',
  'packages/server/test/checklists/acceptance.test.ts',
  'packages/server/test/files/take.test.ts',
  'packages/server/test/privacy/erasers.test.ts',
  'packages/server/test/jobs/put-off.test.ts',
  'packages/server/test/jobs/after-restore.test.ts',
  'packages/server-admin/test/restore/checklists.test.ts',
  'packages/server-admin/test/restore/preparation-erasures.test.ts',
  'packages/server-admin/test/restore/checklists-after-restore.test.ts',
  'packages/permissions/test/matrix/part-50.test.ts',
  'packages/runtime/test/files/upload.test.ts',
  'packages/runtime/test/checklists/save-queue.test.ts',
  'packages/blocks/test/checklists/fill.test.tsx',
  'packages/blocks/test/checklists/list.test.tsx',
  'apps/client/test/settings-checklists.test.tsx',
  'tools/kpi/test/preparation.test.ts',
];
/** The browser tests of the track. */
const BROWSER = ['checklists-fill.spec.ts', 'checklists-settings.spec.ts', 'a11y/checklists.spec.ts'];

/** A hash of the code as it is in the working tree, committed or not. */
function treeHash() {
  const listed = git('ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...CODE).split('\0');
  const h = createHash('sha256');
  for (const p of [...new Set(listed)].filter((x) => x && !NOT_CODE.has(x)).sort()) {
    let body;
    try {
      body = readFileSync(join(root, p));
    } catch {
      continue; // deleted here: its absence changes the hash
    }
    h.update(`${p}\0${body.length}\0`).update(body);
  }
  return h.digest('hex').slice(0, 16);
}

/** Runs a shell command into a log file; answers its exit code and seconds. */
function run(line, log) {
  const from = Date.now();
  const fd = openSync(log, 'a');
  return new Promise((done) => {
    const child = spawn('sh', ['-c', line], { cwd: root, stdio: ['ignore', fd, fd] });
    const end = (code) => {
      closeSync(fd);
      done({ code: code ?? 1, seconds: Math.round((Date.now() - from) / 1000) });
    };
    child.on('error', () => end(1));
    child.on('close', end);
  });
}
/** The review of this attempt is written: a repair of the reviewer is then the reviewer's to prove. */
function isReviewed(id) {
  const at = (f) => (existsSync(join(root, f)) ? statSync(join(root, f)).mtimeMs : 0);
  const review = at(`autobuild/reports/${id}.review.md`);
  return review > 0 && review >= at(`autobuild/reports/${id}.md`);
}
const tail = (log, n) => readFileSync(log, 'utf8').split('\n').slice(-n).join('\n');

async function prune() {
  const { psql } = await import(join(root, 'tools/db/lib.mjs'));
  const count = () => {
    try {
      return Number(psql('select count(*) from platform.tenants', { db: 'erp_test' }));
    } catch {
      return 0; // a database no test has prepared yet
    }
  };
  const before = count();
  const pruned = spawnSync('pnpm', ['exec', 'tsx', 'tools/db/prune-test-tenants.mjs', '--all'], { cwd: root, encoding: 'utf8' });
  if (pruned.status !== 0) stop(`the prune failed: ${(pruned.stdout + pruned.stderr).trim().slice(-600)}`);
  psql('vacuum analyze', { db: 'erp_test' });
  const line = `Test tenants: before ${before}, after ${count()}`;
  console.log(line);
  return line;
}

async function both([first, ...after]) {
  if (!first) stop("usage: both '<command>' ['<after check>'...]");
  if (!/^pnpm test (?!.*[;&|])/.test(first) && first !== 'pnpm kpi:k2 --gate') {
    stop(`"${first}": only "pnpm test <paths>" and K2 run beside other work; what measures time runs alone`);
  }
  if (first.startsWith('pnpm test ')) {
    // vitest passes over a path that matches nothing when another one matches.
    for (const p of first.split(/\s+/).slice(2)) {
      const at = join(root, p);
      const holds =
        existsSync(at) &&
        (statSync(at).isFile() || readdirSync(at, { recursive: true }).some((f) => /\.test\.tsx?$/.test(f)));
      if (!holds) bad.push(`no test under ${p}`);
    }
    if (bad.length > 0) return;
  }
  mkdirSync(tmp(''), { recursive: true });
  const logs = [tmp('tprep1-both-first.log'), tmp('tprep1-both-static.log')];
  for (const l of logs) rmSync(l, { force: true });
  // Each `--only` begins with this; done once before anything else reads the database.
  if (spawnSync('node', ['tools/db/ensure.mjs'], { cwd: root, stdio: 'inherit' }).status !== 0) stop('no database');
  const lane = async () => {
    const out = [];
    for (const line of [...['typecheck', 'lint', 'check'].map((x) => `node tools/verify.mjs --only ${x}`), ...after]) {
      out.push([line, await run(line, logs[1])]);
    }
    return out;
  };
  const [one, rest] = await Promise.all([run(first, logs[0]), lane()]);
  for (const [i, group] of [[[first, one]], rest].entries()) {
    const failed = group.some(([, r]) => r.code !== 0);
    if (failed) console.log(`--- end of ${logs[i]}\n${tail(logs[i], 70)}`);
  }
  for (const [line, r] of [[first, one], ...rest]) {
    console.log(`exit ${r.code} in ${r.seconds} s: ${line}`);
    if (r.code !== 0) bad.push(`exit ${r.code}: ${line}`);
  }
}

const END = /^exit (\d+) in (\d+) s, started (\d+), tree ([0-9a-f]{16})( changed during the run)?$/;

async function verify([id]) {
  if (!STEP.test(id ?? '')) stop('usage: verify <step id>');
  mkdirSync(tmp(''), { recursive: true });
  const [log, json] = [tmp(`${id}-verify.log`), tmp(`${id}-verify.json`)];
  for (const f of [log, json]) rmSync(f, { force: true });
  appendFileSync(log, `${await prune()}\n`);
  const [started, before] = [Date.now(), treeHash()];
  const { code, seconds } = await run('pnpm verify', log);
  const made = join(root, '.tmp/verify/vitest.json');
  if (existsSync(made)) copyFileSync(made, json);
  const after = treeHash();
  const line = `exit ${code} in ${seconds} s, started ${started}, tree ${after}${after === before ? '' : ' changed during the run'}`;
  appendFileSync(log, `\n${line}\n`);
  console.log(line);
  process.exit(code);
}

/** The proof of a step's full verify: its log, its JSON report, and that the code is still the same. */
function proof(id, { reviewed }) {
  const again = `run "node autobuild/steps/tprep1-checks.mjs verify ${id}" again`;
  const log = read(`.tmp/${id}-verify.log`).trimEnd();
  if (!log) return void bad.push(`.tmp/${id}-verify.log is missing: ${again}`);
  const last = log.split('\n').pop();
  const end = END.exec(last);
  if (!end) return void bad.push(`.tmp/${id}-verify.log ends with "${last.slice(0, 200)}": the run did not end; ${again}`);
  if (end[1] !== '0') bad.push(`the full verify ended with exit ${end[1]}`);
  if (end[5]) bad.push(`the code changed while the full verify ran: ${again}`);
  else if (!reviewed && end[4] !== treeHash()) bad.push(`the code is not the one the full verify saw: ${again}`);
  const text = read(`.tmp/${id}-verify.json`);
  if (!text) return void bad.push(`.tmp/${id}-verify.json is missing: ${again}`);
  let r;
  try {
    r = JSON.parse(text);
  } catch {
    return void bad.push(`.tmp/${id}-verify.json is no JSON: ${again}`);
  }
  if (!r.success || r.numFailedTests || r.numFailedTestSuites) {
    bad.push(`the JSON report of the full verify is red: ${r.numFailedTests} tests, ${r.numFailedTestSuites} suites failed`);
  }
  if (!(r.startTime >= Number(end[3]))) bad.push('the JSON report is older than the full verify');
  const least = Math.floor(0.99 * Object.keys(JSON.parse(read('tools/test/count-baseline.json')).files).length);
  if (!(r.testResults?.length >= least)) bad.push(`no whole run: ${r.testResults?.length} test files of at least ${least}`);
  return { seconds: end[2], json: r };
}

function report([id, ...starts]) {
  if (!STEP.test(id ?? '')) stop('usage: report <step id> [<line start>...]');
  const text = read(`autobuild/reports/${id}.md`);
  const lines = text.split('\n').map((l) => l.replace(/^[-* `]+/, ''));
  const reviewed = isReviewed(id);
  const p = proof(id, { reviewed });
  if (p && !lines.some((l) => l.startsWith(`Verify: exit 0 in ${p.seconds} s`))) {
    bad.push(`${id}: the report has no line "Verify: exit 0 in ${p.seconds} s", as the log ends`);
  }
  if (!lines.some((l) => /^Test tenants: before \d+, after \d+/.test(l))) {
    bad.push(`${id}: the report has no line "Test tenants: before <n>, after <m>"`);
  }
  for (const s of starts) if (!lines.some((l) => l.startsWith(s))) bad.push(`${id}: the report has no line that starts "${s}"`);
}

function verified() {
  if (git('status', '--porcelain', '--', ...CODE.filter((p) => existsSync(join(root, p))))
    .split('\n').some((l) => l && !NOT_CODE.has(l.slice(3)))) bad.push('the code is not as committed');
  const p = proof('TPREP1S16b', { reviewed: false });
  if (!p) return;
  for (const file of TESTS) {
    const own = p.json.testResults.filter((t) => t.name.includes(`/${file}`));
    const ran = own.some((t) => t.assertionResults.some((a) => a.status === 'passed'));
    if (!ran || own.some((t) => t.status !== 'passed')) bad.push(`${file} did not run and pass`);
  }
}

const PARTS = 3;
const partLog = (n) => `.tmp/tprep1-e2e-${n}.txt`;
const PART_END = /^part (\d)\/3: exit (\d+) in (\d+) s, tree ([0-9a-f]{16})$/;

async function e2e([part]) {
  const n = Number(/^([1-3])\/3$/.exec(part ?? '')?.[1]);
  if (!n) stop('usage: e2e <n>/3');
  mkdirSync(tmp(''), { recursive: true });
  const log = join(root, partLog(n));
  rmSync(log, { force: true });
  const tree = treeHash();
  const { code, seconds } = await run(`node tools/e2e/shard.mjs ${n}/${PARTS}`, log);
  const line = `part ${n}/${PARTS}: exit ${code} in ${seconds} s, tree ${tree}`;
  appendFileSync(log, `\n${line}\n`);
  console.log(readFileSync(log, 'utf8').split('\n').filter((l) => !l.includes('[WebServer]')).slice(-60).join('\n'));
  process.exit(code);
}

async function e2eSum([id]) {
  const { parseCounts } = await import(join(root, 'tools/accept/run.mjs'));
  const reviewed = id !== undefined && isReviewed(id);
  const sum = { passed: 0, failed: 0, flaky: 0, skipped: 0, didNotRun: 0 };
  let [listed, own] = [0, 0];
  const tree = treeHash();
  for (let n = 1; n <= PARTS; n++) {
    const text = read(partLog(n)).trimEnd();
    const end = PART_END.exec(text.split('\n').pop());
    if (!end || Number(end[1]) !== n) {
      bad.push(`${partLog(n)} is missing or did not end`);
      continue;
    }
    if (end[2] !== '0') bad.push(`part ${n} ended with exit ${end[2]}`);
    if (end[4] !== tree && !reviewed) bad.push(`part ${n} ran on other code`);
    const counts = parseCounts(text);
    for (const k of Object.keys(sum)) sum[k] += counts[k];
    const list = spawnSync('node', ['tools/e2e/shard.mjs', `${n}/${PARTS}`, '--list'], { cwd: root, encoding: 'utf8' });
    const total = /^Total: (\d+) tests? in/m.exec(list.stdout ?? '');
    if (!total) bad.push(`the tests of part ${n} cannot be listed`);
    listed += Number(total?.[1] ?? 0);
    own += (list.stdout ?? '').split('\n').filter((l) => BROWSER.some((f) => l.includes(`› ${f}:`))).length;
  }
  for (const k of ['failed', 'flaky', 'skipped', 'didNotRun']) if (sum[k]) bad.push(`${sum[k]} browser tests ${k}`);
  // 217 is the suite's `minPassed` where the track began.
  const least = Math.max(217 + own, JSON.parse(read('tools/accept/suites.json')).suites.find((s) => s.id === 'test:e2e').minPassed);
  if (own < BROWSER.length) bad.push(`only ${own} browser tests of this track are listed`);
  if (sum.passed < least) bad.push(`${sum.passed} browser tests passed, at least ${least} are asked for`);
  if (sum.passed !== listed) bad.push(`${sum.passed} browser tests passed of ${listed} in the suite`);
  console.log(`browser suite in ${PARTS} parts: ${sum.passed} passed of ${listed}, ${own} of this track`);
}

async function floor() {
  // `test:e2e` runs in parts here (its one run is stopped at 2,400 s), so its entry is not judged:
  // `e2e-sum` does that. Every other recorded suite is, and only a suite that passed is raised.
  const accept = await import(join(root, 'tools/accept/run.mjs'));
  for (const l of accept.floor()) if (!l.startsWith('test:e2e: ')) bad.push(l);
  if (bad.length === 0) console.log(JSON.stringify(accept.raiseFloor()));
}

/** Main as the branch last took it in, else the commit the track began at; no `origin/main` needed. */
function base() {
  const merges = git('log', '--first-parent', '--merges', '-1', '--format=%P', `${START}..HEAD`).trim();
  return merges ? merges.split(' ')[1] : START;
}

/** The text under a heading, to the next heading of the same or a higher level. */
function section(text, heading) {
  const lines = text.split('\n');
  const from = lines.indexOf(heading);
  if (from < 0) return null;
  const level = heading.indexOf(' ');
  const next = lines.findIndex((l, i) => i > from && /^#+ /.test(l) && l.indexOf(' ') <= level);
  return lines.slice(from + 1, next < 0 ? undefined : next).join('\n');
}

function docs([final]) {
  const needs = [
    ['docs/ARCHITECTURE.md', '## Checklists on any record (track TPREP1)', 3000,
      ['access.ts', 'can.ts', 'takeFiles', 'answer_version', 'small_file_id', 'checklist_reports', 'put-off.ts', 'after-restore.ts']],
    ['docs/HOWTO.md', '## Keep a file outside a record', 700, ['takeFiles', 'releaseFiles', 'registerFileHolder']],
    ['docs/HOWTO.md', '## Use a checklist from a module', 1200,
      ['ensureChecklistTemplate', 'startChecklist', 'registerChecklistHolder', 'lockChecklist', 'attachChecklists', 'eraseChecklists', 'ChecklistFill', 'WAITING_JOBS']],
    ['docs/THREAT_MODEL.md', '## Checklists and files outside a record (track TPREP1)', 600, ['takeFiles', 'erp.checklist_removal']],
    ['docs/BLOCKS.md', null, 0, ['checklist_list']],
    ['docs/BUILD_REPORT.md', '## Final build, track TPREP1', 1200, ['NOT FROM BLOCKS', 'Deploy', 'checklists.core']],
    ['docs/DECISIONS.md', '## Final build, track TPREP1', 1500, ['Q50.116', 'Q50.117', 'Q50.118', 'Q50.119', 'Q50.120', 'Decision']],
  ];
  for (const [file, heading, least, words] of needs) {
    const text = heading === null ? read(file) : section(read(file), heading);
    if (text === null) {
      bad.push(`${file} has no "${heading}"`);
      continue;
    }
    if (text.trim().length < least) bad.push(`${file}, "${heading}": ${text.trim().length} characters, too few to say it`);
    for (const w of words) if (!text.includes(w)) bad.push(`${file}${heading ? `, "${heading}"` : ''}: no "${w}"`);
  }
  if (final !== undefined && read('docs/BUILD_REPORT.md').includes('reading: TPREP1S16b')) {
    bad.push('docs/BUILD_REPORT.md still has a place marked "reading: TPREP1S16b"');
  }
}

function fable() {
  const lines = read('autobuild/FABLE_OWED.md').split('\n');
  for (const s of OWED) {
    if (!lines.some((l) => new RegExp(`\\bTPREP1${s}\\b`).test(l))) bad.push(`autobuild/FABLE_OWED.md has no line of TPREP1${s}`);
  }
}

const COMMANDS = {
  both, prune, verify, report, verified, e2e, 'e2e-sum': e2eSum, floor, docs, fable, base: () => console.log(base()),
};
const chosen = COMMANDS[command];
if (!chosen) {
  console.error(`tprep1-checks: ${Object.keys(COMMANDS).join(' | ')}`);
  process.exit(2);
}
await chosen(args);
for (const line of bad) console.error(`tprep1-checks: ${line}`);
process.exit(bad.length > 0 ? 1 : 0);
