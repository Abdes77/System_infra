// Commands of track TPREP1 for builders, reviewers and gates (autobuild/plan.json). Plain Node.
//   both '<command>' ['<after check>'...]   the command (a `pnpm test …`, or K2) beside one lane of typecheck,
//                       lint, check and what is named after it; both run to their end, exit 1 when either fails
//   prune               counts the tenants of the test database, prunes it, vacuums, counts again
//   verify <step id>    begins the whole gate of `pnpm verify` in its eleven parts, after a prune; begun again,
//                       it runs only the parts that are not green on this code
//   wait <step id>      starts the parts that are due, one after another, and waits for them, 570 s at most;
//                       exit 0 all green, 1 red, 3 still running (call it again), 4 a part died
//   verify-stop <step id>   ends what of it still runs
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
  appendFileSync, closeSync, copyFileSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync,
  statSync, writeFileSync, writeSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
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

// ---------- the whole gate in parts ----------
//
// `pnpm verify` in one go outlives the 7,200 s after which this environment ends a process tree, so
// its eleven parts run on their own (docs/HOWTO.md, "Keep pnpm verify under its limit"; GitHub's jobs
// `static` and `tests` run the same). `verify` begins a run, `wait` begins the parts of it that are
// due and ends within ten minutes; each part is a detached process of its own. As in `pnpm verify`,
// typecheck, lint and check run in turn beside the tests; the shards run one after another: they share
// `erp_test`, `erp_multi_*`, `erp_moved_*` and `.tmp/verify`, and two workers already bring cases to
// their 5 s limit here.
//
// .tmp/<step id>-verify/ keeps every run: `run-<n>.json` (its code), `<part>.<n>.log` (first line: the
// process; last line: END) and `<part>.<n>.json` (vitest's report of a shard). Nothing there is
// overwritten or deleted. .tmp/<step id>-verify.log and .json are made of them when a run has ended.
const SHARDS = 8;
const STATIC = ['typecheck', 'lint', 'check'];
const TEST_PARTS = Array.from({ length: SHARDS }, (_, i) => `test-${i + 1}`);
const WHOLE = [...STATIC, ...TEST_PARTS];
const END = /^exit (\d+) in (\d+) s, started (\d+), tree ([0-9a-f]{16})( changed during the run)?$/;
const HEAD = /^part ([\w-]+), run (\d+), process (\d+) (\d+)$/;
const TENANTS = /^Test tenants: before \d+, after \d+$/m;
const SELF = fileURLToPath(import.meta.url);
/** In the environment of a part and of everything it starts: how its leftovers are known. */
const MARK = 'TPREP1_VERIFY';
const me = 'node autobuild/steps/tprep1-checks.mjs';
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const lineOf = (part) => {
  // The database is there and set up before two parts begin at the same time, as in `pnpm verify`.
  if (part === 'prune') return `sh -c 'node tools/db/ensure.mjs && ${me} prune'`;
  const shard = /^test-(\d)$/.exec(part)?.[1];
  return `node tools/verify.mjs --only ${shard ? `test --shard ${shard}/${SHARDS}` : part}`;
};
const kept = (id, name = '') => tmp(join(`${id}-verify`, name));
const plain = (text) => text.replace(/\x1b\[[0-9;]*m/g, '');
/** Written under another name first, so that nobody reads half of it. */
const writeWhole = (file, text) => {
  writeFileSync(`${file}.${process.pid}`, text);
  renameSync(`${file}.${process.pid}`, file);
};

/** When a process began (clock ticks since boot): with its number it names one process for good. */
function bornAt(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    return fields[0] === 'Z' ? null : fields[19];
  } catch {
    return null;
  }
}

/** The processes this step's parts started that still live. Never another user's: PostgreSQL stays. */
function leftovers(id) {
  return readdirSync('/proc').filter((pid) => {
    if (!/^\d+$/.test(pid) || Number(pid) === process.pid) return false;
    try {
      return (
        statSync(`/proc/${pid}`).uid === process.getuid() && bornAt(pid) !== null &&
        readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').includes(`${MARK}=${id}`)
      );
    } catch {
      return false; // ended meanwhile
    }
  }).map(Number);
}

async function endAll(id) {
  for (const [signal, seconds] of [['SIGTERM', 20], ['SIGKILL', 5]]) {
    for (const pid of leftovers(id)) {
      try {
        process.kill(pid, signal);
      } catch {
        // ended meanwhile
      }
    }
    for (let i = 0; i < seconds * 5 && leftovers(id).length > 0; i++) await sleep(200);
  }
  if (leftovers(id).length > 0) stop(`processes of ${id} cannot be ended: ${leftovers(id).join(', ')}`);
}

/** A Vitest that runs now, whoever started it: all of them share the test databases. */
function vitestRuns() {
  return readdirSync('/proc').some((pid) => {
    if (!/^\d+$/.test(pid) || bornAt(pid) === null) return false;
    try {
      const [program, ...rest] = readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0');
      return /(^|\/)node\b/.test(program) && /vitest/.test(`${program} ${rest.slice(0, 2).join(' ')}`);
    } catch {
      return false;
    }
  });
}

/** Every run of every part of a step, the oldest first. */
function partRuns(id) {
  if (!existsSync(kept(id))) return [];
  const out = [];
  for (const name of readdirSync(kept(id))) {
    const [, part, n] = /^(prune|typecheck|lint|check|test-[1-8])\.(\d+)\.log$/.exec(name) ?? [];
    if (!part) continue;
    const text = readFileSync(kept(id, name), 'utf8');
    const head = HEAD.exec(text.split('\n', 1)[0]);
    const end = END.exec(text.trimEnd().split('\n').pop());
    out.push({
      part, n: Number(n), text, log: `.tmp/${id}-verify/${name}`, json: kept(id, `${part}.${n}.json`),
      alive: !end && head !== null && bornAt(head[3]) === head[4],
      end: end && { code: Number(end[1]), seconds: Number(end[2]), started: Number(end[3]), tree: end[4], changed: Boolean(end[5]) },
    });
  }
  return out.sort((a, b) => a.n - b.n);
}
const isGreen = (r, tree) => r.end !== null && r.end.code === 0 && !r.end.changed && r.end.tree === tree;
const isRed = (r) => (r.end ? r.end.code !== 0 : !r.alive);
const greenOf = (runs, part, tree) => runs.filter((r) => r.part === part && isGreen(r, tree)).pop();

/** The red tests of a part: `{ file, test }` from its report, or from its log when it left none. */
function redTests(r) {
  if (!r.part.startsWith('test-')) return [];
  const out = [];
  try {
    for (const t of JSON.parse(readFileSync(r.json, 'utf8')).testResults) {
      const file = relative(root, t.name);
      const failed = t.assertionResults.filter((a) => a.status === 'failed');
      for (const a of failed) out.push({ file, test: [...a.ancestorTitles, a.title].join(' > ') });
      if (failed.length === 0 && t.status === 'failed') out.push({ file, test: 'the file itself' });
    }
    return out;
  } catch {
    out.length = 0;
  }
  let file = null;
  for (const l of plain(r.text).split('\n')) {
    const at = /^\s*[❯×]\s+(?:\|[\w-]+\|\s+)?(\S+\.test\.tsx?) \((.*)\)/.exec(l);
    if (at) {
      file = /failed/.test(at[2]) ? at[1] : null;
      if (file) out.push({ file, test: null });
    } else if (/^\s*✓/.test(l) && l.includes('.test.ts')) file = null;
    else if (file && /^\s+×\s/.test(l)) out.push({ file, test: l.replace(/^\s+×\s+/, '').replace(/ \d+ms$/, '') });
  }
  return out.filter((x) => x.test !== null || !out.some((y) => y.file === x.file && y.test !== null))
    .map((x) => ({ file: x.file, test: x.test ?? 'the file itself' }));
}
const redStart = (r) => `Red run: ${r.part}, run ${r.n}, ${r.end ? `exit ${r.end.code}` : 'did not end'}`;
/** The line of a run that was red or did not end; it goes into the builder's report as it is. */
function redLine(r) {
  const tests = redTests(r).map((t) => `${t.file} > ${t.test}`.replace(/\s+/g, ' '));
  return `${redStart(r)}${r.end ? `, tree ${r.end.tree}` : ''}: ${tests.join('; ') || r.log}`;
}

/** The test files Vitest would run now. */
function listFiles() {
  const r = spawnSync('npx', ['vitest', 'list', '--filesOnly'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
  const files = (r.stdout ?? '').split('\n').map((l) => /^\[[\w-]+\] (.+)$/.exec(l.trim())?.[1]).filter(Boolean);
  if (r.status !== 0 || files.length === 0) stop(`vitest cannot list its files: ${(r.stderr ?? '').slice(-400)}`);
  return files.sort();
}

/** Seconds in which at least one of the runs ran: what they took, without the pauses between them. */
function secondsOf(runs) {
  let [sum, upTo] = [0, 0];
  for (const { started, seconds } of runs.map((r) => r.end).sort((a, b) => a.started - b.started)) {
    const to = started + seconds * 1000;
    sum += Math.max(0, to - Math.max(started, upTo));
    upTo = Math.max(upTo, to);
  }
  return Math.round(sum / 1000);
}

/** Judges the whole of one tree: its eleven green runs, their reports made one, and what is wrong. */
function judge(id, tree, files) {
  const wrong = [];
  const runs = partRuns(id);
  if (runs.some((r) => r.alive)) wrong.push('a part still runs');
  const counted = [];
  for (const part of WHOLE) {
    const green = greenOf(runs, part, tree);
    if (green) counted.push(green);
    else wrong.push(`part ${part} has no green run on this code (${tree})`);
  }
  const whole = { success: true, startTime: Infinity, testResults: [] };
  for (const r of counted.filter((x) => x.part.startsWith('test-'))) {
    let one;
    try {
      one = JSON.parse(readFileSync(r.json, 'utf8'));
    } catch {
      wrong.push(`the JSON report of ${r.part} is missing or broken`);
      continue;
    }
    if (one.success !== true || one.numFailedTests || one.numFailedTestSuites) wrong.push(`the JSON report of ${r.part} is red`);
    if (!(one.startTime >= r.end.started)) wrong.push(`the JSON report of ${r.part} is older than its run`);
    for (const [k, v] of Object.entries(one)) if (/^num[A-Z]/.test(k)) whole[k] = (whole[k] ?? 0) + v;
    whole.success &&= one.success === true;
    whole.startTime = Math.min(whole.startTime, one.startTime);
    for (const t of one.testResults ?? []) whole.testResults.push(t);
  }
  const times = new Map(files.map((f) => [f, 0]));
  for (const t of whole.testResults) {
    const f = relative(root, t.name);
    if (times.has(f)) times.set(f, times.get(f) + 1);
    else wrong.push(`${f} is in a report and not in Vitest's list`);
  }
  const [none, twice] = [[...times].filter(([, n]) => n === 0), [...times].filter(([, n]) => n > 1)];
  const say = (list) => `${list.slice(0, 5).map(([f]) => f).join(', ')}${list.length > 5 ? ' …' : ''}`;
  if (none.length > 0) wrong.push(`${none.length} test files are in no report: ${say(none)}`);
  if (twice.length > 0) wrong.push(`${twice.length} test files are in two reports: ${say(twice)}`);
  return {
    wrong, counted, whole, seconds: secondsOf(counted), started: Math.min(...counted.map((r) => r.end.started)),
    reds: runs.filter(isRed), prune: greenOf(runs, 'prune', tree),
  };
}

/** The run of a step begun last: `{ n, tree }`. */
function lastRun(id) {
  const names = existsSync(kept(id)) ? readdirSync(kept(id)) : [];
  const n = Math.max(0, ...names.map((f) => Number(/^run-(\d+)\.json$/.exec(f)?.[1] ?? 0)));
  return n === 0 ? null : { n, ...JSON.parse(readFileSync(kept(id, `run-${n}.json`), 'utf8')) };
}

/** Writes the log and the report of the whole; answers the exit code. */
function finish(id, { n, tree }) {
  const runs = partRuns(id);
  const mine = runs.filter((r) => r.n === n && r.end && WHOLE.includes(r.part));
  const all = WHOLE.every((part) => greenOf(runs, part, tree));
  const lines = [TENANTS.exec(runs.filter((r) => r.part === 'prune').pop()?.text ?? '')?.[0] ?? 'Test tenants: not counted'];
  const said = (r) => `${r.part}, run ${r.n}: exit ${r.end.code} in ${r.end.seconds} s, started ${r.end.started}, tree ${r.end.tree}`;
  let [code, seconds, started] = [1, secondsOf(mine), Math.min(Date.now(), ...mine.map((r) => r.end.started))];
  let text = null;
  if (all) {
    const files = listFiles();
    writeWhole(kept(id, `files-${tree}.json`), JSON.stringify(files));
    const j = judge(id, tree, files);
    ({ seconds, started } = j);
    lines.push(...j.counted.map(said), ...j.wrong.map((w) => `not whole: ${w}`));
    if (j.wrong.length === 0) {
      code = 0;
      text = JSON.stringify(j.whole);
      lines.push(`the 8 reports hold all ${files.length} test files, each once`);
    }
  } else lines.push(...mine.map(said));
  lines.push(...runs.filter(isRed).map(redLine));
  if (text !== null) writeWhole(tmp(`${id}-verify.json`), text);
  const end = `exit ${code} in ${seconds} s, started ${started}, tree ${tree}`;
  writeWhole(tmp(`${id}-verify.log`), `${lines.join('\n')}\n\n${end}\n`);
  console.log(`${lines.join('\n')}\n${end}`);
  return code;
}

/** Starts one part as a process of its own, whose parent is init before this returns. */
async function launch(id, n, part) {
  const fd = openSync(kept(id, 'launch.log'), 'a');
  const env = { ...process.env, [MARK]: id };
  spawnSync('setsid', ['-f', process.execPath, SELF, 'part', id, part, String(n)], { cwd: root, env, stdio: ['ignore', fd, fd] });
  closeSync(fd);
  for (let i = 0; i < 150; i++) {
    if (partRuns(id).some((r) => r.part === part && r.n === n)) return console.log(`${part}, run ${n}: started`);
    await sleep(100);
  }
  stop(`${part} did not start: .tmp/${id}-verify/launch.log`);
}

/** One part, to its end (called by `launch` alone). */
async function part([id, name, n]) {
  const log = kept(id, `${name}.${n}.log`);
  let fd;
  try {
    fd = openSync(log, 'ax');
  } catch {
    return; // a second `wait` started it at the same moment
  }
  writeSync(fd, `part ${name}, run ${n}, process ${process.pid} ${bornAt(process.pid)}\n`);
  const { tree } = JSON.parse(readFileSync(kept(id, `run-${n}.json`), 'utf8'));
  const started = Date.now();
  const child = spawn('sh', ['-c', `exec ${lineOf(name)}`], { cwd: root, stdio: ['ignore', fd, fd] });
  let ended = null;
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
    process.on(signal, () => {
      ended ??= signal;
      child.kill('SIGTERM');
    });
  }
  let code = await new Promise((done) => {
    child.on('error', () => done(127));
    child.on('close', (c) => done(c ?? 1));
  });
  const seconds = Math.round((Date.now() - started) / 1000);
  if (ended) {
    writeSync(fd, `\nended by ${ended} after ${seconds} s\n`);
    process.exit(1);
  }
  if (name.startsWith('test-')) {
    const made = join(root, '.tmp/verify/vitest.json');
    if (existsSync(made)) copyFileSync(made, kept(id, `${name}.${n}.json`));
    else {
      writeSync(fd, '\nthe JSON report is missing\n');
      code ||= 1;
    }
  }
  const after = treeHash();
  writeSync(fd, `\nexit ${code} in ${seconds} s, started ${started}, tree ${after}${after === tree ? '' : ' changed during the run'}\n`);
}

/**
 * Starts what is due in the run and says where it stands: `null` while something runs, else the exit
 * code. Every part that is not green on this code runs once; a red one stops none of the others.
 */
async function goOn(id, run, said) {
  const say = (key, line) => {
    if (!said.has(key)) console.log(line);
    said.add(key);
  };
  const runs = partRuns(id);
  const mine = runs.filter((r) => r.n === run.n);
  for (const r of mine) {
    if (r.end && isRed(r)) say(`${r.part} red`, redLine(r));
    else if (r.end) say(r.part, `${r.part}, run ${r.n}: exit 0 in ${r.end.seconds} s`);
    else if (!r.alive) say(r.part, redLine(r));
  }
  const running = mine.filter((r) => r.alive);
  const prune = greenOf(runs, 'prune', run.tree);
  // Not green and not run yet in this run.
  const due = (part) => !greenOf(runs, part, run.tree) && !mine.some((r) => r.part === part);
  const dead = mine.some((r) => !r.end && !r.alive);
  const next = [];
  if (!dead && !prune) next.push(...['prune'].filter(due));
  if (!dead && prune) {
    const [test, still] = [TEST_PARTS.find(due), STATIC.find(due)];
    const testRuns = running.some((r) => r.part.startsWith('test-'));
    if (test && !testRuns) {
      if (vitestRuns()) {
        say('vitest', 'another Vitest runs on the test databases: the tests wait for its end');
        return null;
      }
      next.push(test);
    }
    // Every part empties .tmp/verify as it starts: none starts between a shard's report and its copy.
    const reported = testRuns && existsSync(join(root, '.tmp/verify/vitest.json'));
    if (still && !reported && !running.some((r) => STATIC.includes(r.part))) next.unshift(still);
  }
  if (next.length > 0) {
    if (treeHash() === run.tree) {
      for (const p of next) await launch(id, run.n, p);
      return null;
    }
    say('changed', `the code changed since run ${run.n} began: no further part starts; run "${me} verify ${id}" again`);
    return running.length > 0 ? null : 1;
  }
  if (running.length > 0) return null;
  if (!dead && treeHash() !== run.tree) {
    console.log(`the code changed since run ${run.n} began: run "${me} verify ${id}" again`);
    return 1;
  }
  if (dead) {
    console.log(`run ${run.n} died before its end: run "${me} verify ${id}" again; what is green stays green`);
    return 4;
  }
  return finish(id, run);
}

async function verify([id]) {
  if (!STEP.test(id ?? '')) stop('usage: verify <step id>');
  mkdirSync(kept(id), { recursive: true });
  const runs = partRuns(id);
  const waiting = `wait for it with "${me} wait ${id}"`;
  if (runs.some((r) => r.alive)) stop(`a part of ${id} still runs: ${waiting}`);
  await endAll(id);
  const tree = treeHash();
  const missing = WHOLE.filter((p) => !greenOf(runs, p, tree));
  for (const p of missing) {
    const red = runs.filter((r) => r.part === p && r.end && isRed(r) && r.end.tree === tree);
    if (red.length > 1) stop(`${p} was red twice on this code: repair the cause, it is not run until it is green\n${red.map(redLine).join('\n')}`);
  }
  if (missing.length > 0 && vitestRuns()) stop('another Vitest runs on the test databases: wait for its end');
  const run = { n: (lastRun(id)?.n ?? 0) + 1, tree };
  for (const f of ['log', 'json']) rmSync(tmp(`${id}-verify.${f}`), { force: true });
  writeFileSync(kept(id, `run-${run.n}.json`), JSON.stringify({ tree }), { flag: 'wx' });
  console.log(`run ${run.n} of ${id}, tree ${tree}: ${WHOLE.length - missing.length} parts are green, to run: ${missing.join(', ') || 'none'}`);
  const code = await goOn(id, run, new Set());
  if (code !== null) process.exit(code);
  console.log(waiting);
}

/** 0 green, 1 red or the code changed, 3 still running (call it again), 4 a part died without its end. */
async function wait([id, seconds = '570']) {
  if (!STEP.test(id ?? '') || !/^\d+$/.test(seconds)) stop('usage: wait <step id> [<seconds>]');
  const until = Date.now() + Number(seconds) * 1000;
  const run = lastRun(id);
  if (!run) stop(`no full verify of ${id} was started: "${me} verify ${id}"`);
  const ended = read(`.tmp/${id}-verify.log`).trimEnd().split('\n').pop();
  if (END.test(ended)) {
    console.log(ended);
    process.exit(ended.startsWith('exit 0 ') ? 0 : 1);
  }
  const said = new Set();
  for (;;) {
    const code = await goOn(id, run, said);
    if (code !== null) process.exit(code);
    if (Date.now() + 3000 > until) break;
    await sleep(3000);
  }
  const runs = partRuns(id);
  const now = runs.filter((r) => r.alive).map((r) => r.part);
  const done = WHOLE.filter((p) => greenOf(runs, p, run.tree)).length;
  console.log(`still running: ${now.join(', ') || 'the next part starts with the next call'}; ${done} of ${WHOLE.length} parts green; call this command again`);
  process.exit(3);
}

/** Ends the parts of a step that run: what is green stays green, what ran counts as not ended. */
async function verifyStop([id]) {
  if (!STEP.test(id ?? '')) stop('usage: verify-stop <step id>');
  await endAll(id);
  console.log(`nothing of the full verify of ${id} runs any more`);
}

/** The proof of a step's full verify: every part of it, their reports, and that the code is still the same. */
function proof(id, { reviewed }) {
  const again = `run "${me} verify ${id}" again`;
  const log = read(`.tmp/${id}-verify.log`).trimEnd();
  if (!log) return void bad.push(`.tmp/${id}-verify.log is missing: ${again}`);
  const last = log.split('\n').pop();
  const end = END.exec(last);
  if (!end) return void bad.push(`.tmp/${id}-verify.log ends with "${last.slice(0, 200)}": the run did not end; ${again}`);
  if (end[1] !== '0') return void bad.push(`the full verify ended with exit ${end[1]}`);
  const tree = end[4];
  const same = tree === treeHash();
  if (!same && !reviewed) bad.push(`the code is not the one the full verify saw: ${again}`);
  // After a repair of the reviewer the list is the one taken when the run ended.
  const list = same ? listFiles() : JSON.parse(read(`.tmp/${id}-verify/files-${tree}.json`) || '[]');
  const j = judge(id, tree, list);
  bad.push(...j.wrong.map((w) => `${w}: ${again}`));
  if (j.wrong.length > 0) return;
  if (Number(end[2]) !== j.seconds) bad.push(`.tmp/${id}-verify.log says ${end[2]} s, its parts took ${j.seconds} s: ${again}`);
  if (read(`.tmp/${id}-verify.json`) !== JSON.stringify(j.whole)) bad.push(`.tmp/${id}-verify.json is not the report of the 8 shards: ${again}`);
  const least = Math.floor(0.99 * Object.keys(JSON.parse(read('tools/test/count-baseline.json')).files).length);
  if (!(j.whole.testResults.length >= least)) bad.push(`no whole run: ${j.whole.testResults.length} test files of at least ${least}`);
  return { seconds: j.seconds, json: j.whole, reds: j.reds };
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
  // A red run is never hidden: each stands in the report, with the test files that failed.
  for (const run of p?.reds ?? []) {
    const line = lines.find((l) => l.startsWith(redStart(run)));
    const lacks = [...new Set(redTests(run).map((t) => t.file))].filter((f) => !line?.includes(f));
    if (!line || lacks.length > 0) bad.push(`${id}: the report does not name this run (its line in .tmp/${id}-verify.log): ${redLine(run)}`);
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
  both, prune, verify, wait, 'verify-stop': verifyStop, part, report, verified, e2e, 'e2e-sum': e2eSum, floor, docs, fable, base: () => console.log(base()),
};
const chosen = COMMANDS[command];
if (!chosen) {
  console.error(`tprep1-checks: ${Object.keys(COMMANDS).join(' | ')}`);
  process.exit(2);
}
await chosen(args);
for (const line of bad) console.error(`tprep1-checks: ${line}`);
process.exit(bad.length > 0 ? 1 : 0);
