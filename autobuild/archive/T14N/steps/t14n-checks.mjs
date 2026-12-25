// Checks of track T14N, written with the plan (from those of T14F). Each prints what is wrong and exits 1, or one ok line.
//
//   node autobuild/steps/t14n-checks.mjs verify <step id>      runs the full pnpm verify into .tmp/<step id>-verify.log
//   node autobuild/steps/t14n-checks.mjs verified <step id>    that run exited 0 on the source tree as it is now
//   node autobuild/steps/t14n-checks.mjs lines <step id> <line>...   the report holds each line start
//   node autobuild/steps/t14n-checks.mjs record <file> [<step id>]   docs/DECISIONS.md has the step's record line of a frozen file
//   node autobuild/steps/t14n-checks.mjs cases <test file> <prefix>=<least>...   passing cases by title, none failed or skipped
//   node autobuild/steps/t14n-checks.mjs surface               this track's own commits touch nothing they must not
//   node autobuild/steps/t14n-checks.mjs owed <step id>        autobuild/FABLE_OWED.md names the review done on opus
//   node autobuild/steps/t14n-checks.mjs waits <T14F step>[+review]...   those steps of T14F are merged into this branch
//   node autobuild/steps/t14n-checks.mjs titles <step id> <test file>   the step lost no case title and no expect of that file
//   node autobuild/steps/t14n-checks.mjs k1 <step id>            K1 through accept:run; over its cap only, a complete run
//   node autobuild/steps/t14n-checks.mjs measure <step id> <K3|K6>   the reading against the start, a second one when it is over
//   node autobuild/steps/t14n-checks.mjs acceptance            the fresh readings of the acceptance gate
//   node autobuild/steps/t14n-checks.mjs docs                  the documents of T14NS05
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const [cmd, ...args] = process.argv.slice(2);
const STEP = /^T14NS\d\d[a-z]?$/;
/** The merge the track started from: the head of T14F after T14FS04 with main. */
const START = '5e8f64f4d301467858dcacd63b52bb1e033c036e';
/** A reading of the acceptance gate is at most this old. */
const FRESH_MS = 8 * 3600 * 1000;

const bad = [];
const fail = (line) => bad.push(line);
const stop = (line) => {
  console.error(`t14n ${cmd}: ${line}`);
  process.exit(1);
};
const finish = (line) => {
  if (bad.length > 0) stop(`failed:\n${bad.map((b) => `  ${b}`).join('\n')}`);
  console.log(`t14n ${cmd}: ${line}`);
};
const read = (path) => (existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8') : '');
const git = (...a) => spawnSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const stepArg = (id) => (STEP.test(id ?? '') ? id : stop('usage: <step id> such as T14NS02'));

/**
 * This track's own commits only: the later steps of T14F and `main` reach this branch by merges, and what they
 * change is not this track's. So the first-parent commits after START without merges, and the working tree.
 */
const OWN = ['log', '--first-parent', '--no-merges', '--format=', '--no-renames'];
const must = (r) => (r.status === 0 ? r.stdout : stop(`git failed: ${r.stderr}`));
function ownPaths() {
  const listed = [
    must(git(...OWN, '--name-only', '-z', `${START}..HEAD`)),
    must(git('diff', '--name-only', '--no-renames', '-z', 'HEAD')),
    must(git('ls-files', '--others', '--exclude-standard', '-z')),
  ].flatMap((t) => t.split('\0').map((p) => p.trim()));
  // A path that is back to what it was at the start is not a change.
  return [...new Set(listed.filter(Boolean))].sort().filter((p) => {
    const was = git('rev-parse', '--verify', '--quiet', `${START}:${p}`).stdout.trim();
    if (!existsSync(join(root, p))) return was !== '';
    return git('hash-object', '--', p).stdout.trim() !== was;
  });
}
/** The lines this track's own commits and the working tree added to and removed from `paths`. */
function ownLines(...paths) {
  const patch = [
    must(git(...OWN, '-p', '-U0', `${START}..HEAD`, '--', ...paths)),
    must(git('diff', '-U0', '--no-renames', 'HEAD', '--', ...paths)),
  ].join('\n');
  const added = [];
  const removed = [];
  let inHunk = false;
  for (const l of patch.split('\n')) {
    if (l.startsWith('diff --git ')) inHunk = false;
    else if (l.startsWith('@@')) inHunk = true;
    else if (inHunk && l.startsWith('+')) added.push(l.slice(1));
    else if (inHunk && l.startsWith('-')) removed.push(l.slice(1));
  }
  // A new file is not in the diff until it is committed.
  for (const p of must(git('ls-files', '--others', '--exclude-standard', '-z', '--', ...paths)).split('\0').filter(Boolean)) {
    added.push(...read(p).split('\n'));
  }
  return { added, removed };
}

/** What the full verify does not judge and what commands of a gate write: not part of the source tree. */
const NOT_SOURCE = [/^\.tmp/, /^autobuild\//, /^docs\/KPI_LOG\.md$/, /^docs\/DECISIONS\.md$/, /^docs\/acceptance\//];

/** A hash of every source file as it is in the working tree, committed or not; ignored files are left out. */
function treeHash() {
  const r = git('ls-files', '-z', '--cached', '--others', '--exclude-standard');
  if (r.status !== 0) stop(`git ls-files failed: ${r.stderr}`);
  const paths = [...new Set(r.stdout.split('\0'))].filter((p) => p !== '' && !NOT_SOURCE.some((re) => re.test(p))).sort();
  const h = createHash('sha256');
  for (const p of paths) {
    let body;
    try {
      body = readFileSync(join(root, p));
    } catch {
      continue; // deleted in the working tree (or a directory link): its absence changes the hash
    }
    h.update(`${p}\0${body.length}\0`).update(body);
  }
  return h.digest('hex').slice(0, 16);
}

const END = /^exit (\d+) in (\d+) s, tree ([0-9a-f]{16})( changed during the run)?$/;

async function verify() {
  const id = stepArg(args[0]);
  const log = join(root, `.tmp/${id}-verify.log`);
  mkdirSync(dirname(log), { recursive: true });
  rmSync(log, { force: true });
  const started = Date.now();
  const before = treeHash();
  const out = createWriteStream(log);
  const child = spawn('pnpm', ['verify'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.pipe(out, { end: false });
  child.stderr.pipe(out, { end: false });
  const code = await new Promise((done) => {
    child.on('error', () => done(1));
    child.on('close', (c) => done(c ?? 1));
  });
  await new Promise((done) => out.end(done));
  const after = treeHash();
  const line = `exit ${code} in ${Math.round((Date.now() - started) / 1000)} s, tree ${after}${after === before ? '' : ' changed during the run'}`;
  appendFileSync(log, `\n${line}\n`);
  console.log(line);
  process.exit(code);
}

/**
 * The end line of the last full verify of `id`; for the acceptance step also of the step before it: when no source
 * file changed since, that run saw this very tree and holds.
 */
function lastRun(id) {
  const tree = treeHash();
  const ends = [id, ...(id === 'T14NS04' ? ['T14NS03'] : [])].map((step) => {
    const last = read(`.tmp/${step}-verify.log`).trimEnd().split('\n').pop();
    return { step, last, end: END.exec(last) };
  });
  return { tree, run: ends.find((e) => e.end && e.end[1] === '0' && !e.end[4] && e.end[3] === tree) ?? ends[0] };
}
function verified() {
  const id = stepArg(args[0]);
  const again = `run "node autobuild/steps/t14n-checks.mjs verify ${id}" as the brief's gate note says`;
  const { tree, run } = lastRun(id);
  const { step, last, end } = run;
  if (last === '') stop(`.tmp/${id}-verify.log is missing: ${again}`);
  if (!end) stop(`the last line of .tmp/${step}-verify.log is "${last}": the run did not end; ${again}`);
  if (end[1] !== '0') stop(`the full verify ended "${last}"`);
  if (end[4]) stop(`source files changed while the full verify ran: ${again}`);
  if (end[3] !== tree) stop(`source files changed after the full verify (it saw tree ${end[3]}): ${again}`);
  const reports = [`autobuild/reports/${id}.md`, `autobuild/reports/${id}.review.md`];
  const want = `Verify: exit 0 in ${end[2]} s`;
  if (!reports.some((r) => read(r).split('\n').includes(want))) stop(`no line "${want}" in ${reports.join(' or ')}`);
  finish(`full pnpm verify exited 0 in ${end[2]} s on this source tree (${end[3]}; run of ${step})`);
}

function lines() {
  const id = stepArg(args[0]);
  const report = read(`autobuild/reports/${id}.md`).split('\n');
  for (const want of args.slice(1)) {
    if (!report.some((l) => l.startsWith(want))) fail(`autobuild/reports/${id}.md has no line starting "${want}" (no bullet, no bold)`);
  }
  finish(`${args.length - 1} line(s) in the report of ${id}`);
}

function record() {
  const [file, step] = args;
  const text = read(file);
  if (text === '') stop(`${file} is missing or empty`);
  const sha = createHash('sha256').update(text).digest('hex');
  const line = read('docs/DECISIONS.md')
    .split('\n')
    .find((l) => l.startsWith('- CONTRACT ') && l.includes(`file: \`${file}\``) && l.includes(sha));
  if (!line) stop(`docs/DECISIONS.md has no "- CONTRACT" line for ${file} with sha256 ${sha}`);
  if (step && !line.includes(`autobuild/reports/${step}.review.md`)) {
    stop(`the record line of ${file} does not name autobuild/reports/${step}.review.md`);
  }
  finish(`record line of ${file}`);
}

function cases() {
  const [file, ...wanted] = args;
  mkdirSync(join(root, '.tmp'), { recursive: true });
  const out = `.tmp/t14n-cases-${process.pid}.json`;
  const r = spawnSync('pnpm', ['exec', 'vitest', 'run', file, '--reporter=json', `--outputFile=${out}`], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, ERP_CONTRACT: '1' },
  });
  if (!existsSync(join(root, out))) stop(`no report from vitest:\n${(r.stdout + r.stderr).slice(-2000)}`);
  const report = JSON.parse(read(out));
  rmSync(join(root, out), { force: true });
  const all = (report.testResults ?? []).flatMap((f) => f.assertionResults ?? []);
  for (const a of all) if (a.status !== 'passed') fail(`${a.status}: ${a.title}`);
  if (all.length === 0 || r.status !== 0) fail(`vitest exited ${r.status} with ${all.length} case(s)`);
  for (const w of wanted) {
    const at = w.lastIndexOf('=');
    const prefix = w.slice(0, at);
    const least = Number(w.slice(at + 1));
    const n = all.filter((a) => a.status === 'passed' && a.title.startsWith(prefix)).length;
    if (n < least) fail(`${n} passing case(s) start with "${prefix}", want at least ${least}`);
  }
  finish(`${all.length} cases of ${file} passed; ${wanted.join(', ')}`);
}

/** The one dependency the track adds: `@erp/money` for the record store (`fiscalYearOf`, `localDay`). */
const DEPENDENCY = {
  'packages/records/package.json': ['"@erp/money": "workspace:*",'],
  'pnpm-lock.yaml': ["'@erp/money':", 'specifier: workspace:*', 'version: link:../money'],
};
function surface() {
  const paths = ownPaths();
  const never = [
    [/^packages\/db\/(migrations|online)\//, 'the track has no migration and no online step'],
    [/^(e2e|apps|templates)\//, 'the track adds no screen, no browser test and no template'],
    [/^tools\/(accept|verify|kpi|checks|perf)/, 'no limit, floor or check is changed'],
    [/(^|\/)(package\.json|pnpm-lock\.yaml|vitest\.config\.ts|playwright[^/]*\.config\.ts)$/, 'no other dependency and no test setting is changed'],
    [/^packages\/records\/test\/contract\//, 'no frozen test of the record store changes'],
    [/^packages\/records\/test\/store\/numbers\.test\.ts$|^packages\/records\/test\/numbering\//, 'the number tests of T07D and T03 pass unchanged'],
    [/^packages\/records\/src\/testing\.ts$/, 'sampleSchema() stays as it is'],
    [/^packages\/permissions\/test\/matrix\/part-14\.test\.ts$/, "the K2 file of T14E and T14F is not this track's; it has a file of its own"],
    [/^autobuild\/(RULES|PLANNING|ORCHESTRATOR|CHAIN|CHAIN_C)\.md$|^autobuild\/(ab|tracks)\.mjs$|^autobuild\/tracks\.json$/, "the build tooling is not the track's"],
  ];
  for (const path of paths) {
    if (!existsSync(join(root, path)) && !path.startsWith('autobuild/')) fail(`${path} was deleted`);
    if (DEPENDENCY[path]) {
      const { added, removed } = ownLines(path);
      const strange = [...added, ...removed].filter((l) => !DEPENDENCY[path].includes(l.trim()));
      if (strange.length > 0) fail(`${path}: only the dependency on @erp/money may be added, not "${strange[0].trim()}"`);
      continue;
    }
    for (const [re, why] of never) if (re.test(path)) fail(`${path}: ${why}`);
  }
  const code = ownLines('packages/*/src/*', 'apps', 'tools');
  for (const l of code.added) if (l.includes('process.env')) fail(`a new environment read: ${l.trim()}`);
  finish(`${paths.length} path(s) changed by this track since ${START.slice(0, 9)}: none it must not touch, nothing deleted outside autobuild/, no new environment read`);
}

function owed() {
  const id = stepArg(args[0]);
  const line = read('autobuild/FABLE_OWED.md').split('\n').find((l) => l.startsWith(`| T14N | ${id} |`));
  if (!line) stop(`autobuild/FABLE_OWED.md has no row "| T14N | ${id} | ... |"`);
  finish(`row of ${id}`);
}

/**
 * The commits of T14F's open steps are on this branch (the track session merges them). A guard only. A rescued step has a
 * letter after its id (T14FS06a); a "blocked" commit is no built step.
 */
function waits() {
  if (args.length === 0 || args.some((a) => !/^T14FS\d\d(\+review)?$/.test(a))) stop('usage: waits <T14F step>[+review]..., such as T14FS05+review');
  const subjects = must(git('log', '--format=%s', `${START}..HEAD`)).split('\n');
  for (const want of args) {
    const [id, review] = want.split('+');
    const re = new RegExp(`^${id}[a-z]?: (?!blocked)${review ? 'review' : ''}`);
    if (!subjects.some((x) => re.test(x))) fail(`no commit of ${id}${review ? ' with its review' : ''} since ${START.slice(0, 9)}: not merged into this branch yet (the track session merges it, autobuild/PLAN_REVIEW.md)`);
  }
  finish(`merged from T14F: ${args.join(', ')}`);
}

/** The case titles of a test file, collected without running it. */
function titlesOf(file) {
  const out = `.tmp/t14n-titles-${process.pid}.json`;
  mkdirSync(join(root, '.tmp'), { recursive: true });
  const r = spawnSync('pnpm', ['exec', 'vitest', 'list', file, '--staticParse=false', `--json=${out}`], {
    cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, ERP_CONTRACT: '1' },
  });
  const text = read(out);
  rmSync(join(root, out), { force: true });
  if (r.status !== 0 || text === '') stop(`vitest list failed for ${file}:\n${(r.stdout + r.stderr).slice(-1500)}`);
  return JSON.parse(text).map((t) => t.name).sort();
}
/** `file` as the step found it (the newest commit on it that is not the step's own) against `file` now. */
function titles() {
  const id = stepArg(args[0]);
  const file = args[1];
  if (!/\.test\.ts$/.test(file ?? '') || !existsSync(join(root, file))) stop('usage: titles <step id> <test file>');
  const log = must(git('log', '--format=%H %s', '--', file)).split('\n').filter(Boolean);
  const from = log.find((l) => !l.slice(41).startsWith(id))?.slice(0, 40) ?? stop(`no commit before ${id} holds ${file}`);
  const old = must(git('show', `${from}:${file}`));
  // Beside the file, so that its relative imports hold; collected only, never run.
  const copy = file.replace(/\.test\.ts$/, `.before-${process.pid}.test.ts`);
  let before;
  try {
    writeFileSync(join(root, copy), old);
    before = titlesOf(copy);
  } finally {
    rmSync(join(root, copy), { force: true });
  }
  const left = titlesOf(file);
  for (const t of before) {
    const at = left.indexOf(t);
    if (at < 0) fail(`case title lost: ${t}`);
    else left.splice(at, 1);
  }
  const expects = (text) => (text.match(/\bexpect\(/g) ?? []).length;
  const [had, has] = [expects(old), expects(read(file))];
  if (has < had) fail(`${file} has ${has} "expect(", it had ${had}`);
  for (const word of [/\b(it|describe)\.(skip|only|todo|fails|skipIf|runIf)\b/, /\bretry:/]) if (word.test(read(file)) && !word.test(old)) fail(`${file} now holds ${word}`);
  finish(`${before.length} case titles of ${file} at ${from.slice(0, 9)} are all there (${left.length} added); expect( ${had} -> ${has}`);
}

/** A record of what a gate command measured, valid for this source tree and as long as a reading is fresh. */
function recordOf(name) {
  try {
    const r = JSON.parse(read(`.tmp/${name}.json`));
    return r.tree === treeHash() && Date.now() - Date.parse(r.at) < FRESH_MS ? r : null;
  } catch {
    return null;
  }
}
function keep(name, r) {
  mkdirSync(join(root, '.tmp'), { recursive: true });
  writeFileSync(join(root, `.tmp/${name}.json`), `${JSON.stringify({ ...r, tree: treeHash(), at: new Date().toISOString() }, null, 2)}\n`);
}
const run = (command, env = {}) => {
  const started = Date.now();
  const r = spawnSync('bash', ['-c', command], { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } });
  return { exit: r.status ?? 1, seconds: Math.round((Date.now() - started) / 1000) };
};
const k1Cap = () => JSON.parse(read('tools/accept/suites.json')).suites.find((x) => x.id === 'kpi:k1').timeout;
const k1Line = (r) => `K1 over its cap: ${r.seconds} s of ${k1Cap()} s, 0 failed`;
/**
 * K1 through `accept:run`, whose cap stays. Stopped by the cap and by nothing else, one complete run with 0 failed counts
 * for the gate, and the report says on a fixed line that the cap was missed. No other suite has this rule.
 */
function k1() {
  const id = stepArg(args[0]);
  let r = recordOf(`${id}-k1`);
  if (!r) {
    const capped = run('pnpm accept:run --only kpi:k1 --strict');
    const entry = JSON.parse(read('docs/acceptance/suites.json')).find((x) => x.id === 'kpi:k1');
    if (capped.exit === 0) r = { overCap: false, seconds: Math.round(entry.seconds) };
    else if (entry?.timedOut !== true) stop('K1 failed, and not on its cap: see the output above');
    else {
      const full = run('pnpm kpi:k1 --gate');
      if (full.exit !== 0) stop(`the complete K1 run exited ${full.exit}`);
      r = { overCap: true, seconds: full.seconds };
    }
    keep(`${id}-k1`, r);
  }
  if (!r.overCap) return finish(`K1 passed within its cap: ${r.seconds} s of ${k1Cap()} s`);
  if (!read(`autobuild/reports/${id}.md`).split('\n').includes(k1Line(r))) fail(`the report needs this line of its own: "${k1Line(r)}"`);
  finish(`${k1Line(r)}; the cap is missed, the complete run counts for the gate`);
}

const suiteIds = (list) => (Array.isArray(list) ? list : list.suites).filter((s) => s.extras !== true).map((s) => s.id);

/**
 * How much a reading may be over the start before the report must explain it. From the rows of
 * docs/KPI_LOG.md for unchanged code: K3 list p95 34.1 to 47.7 ms and total 495.4 to 553.3 ms on one
 * day, 28 to 68 ms and 483 to 855 ms over containers; K6 navigation 51.2 to 91.1 ms at one shell size.
 * The shell itself repeats to 0.01 kB: 1.0 kB is T14E's room for the few texts and lines a track adds.
 */
const COMPARED = {
  K3: { start: 'T14N-start', re: /list p95 ([\d.]+) ms; total ([\d.]+) ms/, names: ['list p95', 'grouped total'], unit: ['ms', 'ms'], room: [20, 100] },
  K6: { start: 'T14N-start', re: /navigation p95 ([\d.]+) ms; shell ([\d.]+) kB/, names: ['navigation p95', 'shell'], unit: ['ms', 'kB'], room: [40, 1] },
};
function reading(text, tag, kpi) {
  const row = text.split('\n').filter((l) => l.includes(`| ${tag} | ${kpi} |`)).map((l) => COMPARED[kpi].re.exec(l)).filter(Boolean).pop();
  return row ? [Number(row[1]), Number(row[2])] : null;
}
const COMMAND = { K3: 'pnpm kpi:k3 --gate', K6: 'pnpm kpi:k6 --gate' };
/** Every reading of the step, oldest first, in the order they were taken; a second one is taken here when the first is over. */
function measure() {
  const id = stepArg(args[0]);
  const kpi = COMPARED[args[1]] ? args[1] : stop('usage: measure <step id> <K3|K6>');
  const c = COMPARED[kpi];
  const name = `${id}-${kpi}`;
  const start = reading(read('docs/KPI_LOG.md'), c.start, kpi);
  if (!start) stop(`docs/KPI_LOG.md has no ${kpi} row tagged ${c.start}`);
  const over = (now) => c.names.filter((_, i) => now[i] > start[i] + c.room[i]);
  const text = (now) => c.names.map((n, i) => `${n} ${now[i]} ${c.unit[i]}`).join(', ');
  const take = () => {
    const r = run(COMMAND[kpi], { [`${kpi}_STEP`]: id });
    if (r.exit !== 0) stop(`${COMMAND[kpi]} exited ${r.exit}`);
    return reading(read('docs/KPI_LOG.md'), id, kpi) ?? stop(`docs/KPI_LOG.md has no ${kpi} row tagged ${id}`);
  };
  const taken = recordOf(name)?.taken ?? [];
  // K6 was just read by `accept:run` in the check before this one; K3 is read here.
  if (taken.length === 0) taken.push(kpi === 'K6' ? (reading(read('docs/KPI_LOG.md'), id, kpi) ?? take()) : take());
  if (taken.length === 1 && over(taken[0]).length > 0) taken.push(take());
  keep(name, { taken });
  const last = taken[taken.length - 1];
  const from = `start: ${text(start)}; room: ${c.room.map((x, i) => `${x} ${c.unit[i]}`).join(', ')}`;
  if (over(last).length > 0) {
    const line = read(`autobuild/reports/${id}.md`).split('\n').find((l) => l.startsWith(`${kpi} over the start: `)) ?? '';
    const numbers = taken.flatMap((t) => c.names.map((n, i) => (over(last).includes(n) ? String(t[i]) : null))).filter(Boolean);
    if (line.length < 80 || numbers.some((n) => !line.includes(n))) {
      fail(`${kpi} is over the start in two readings (${taken.map(text).join(' | ')}; ${from}). Find the cause (node tools/kpi/k3-compare.mjs for K3) and write it in the report on one line starting "${kpi} over the start: " that holds ${numbers.join(' and ')}; the review of T14NS05 rules on it`);
    }
  }
  finish(`${kpi}: ${taken.map(text).join(' | second reading: ')} (${from})${over(last).length > 0 ? '; over, explained in the report, for the review of T14NS05 to rule on' : ''}`);
}

async function acceptance() {
  const now = JSON.parse(read('docs/acceptance/suites.json'));
  const fresh = (at) => Date.now() - Date.parse(at) < FRESH_MS;
  for (const id of ['test:e2e', 'test:a11y', 'check:selftest', 'frozen:reviewed', 'e2e-gate:reviewed', 'kpi:k2', 'kpi:k5', 'kpi:k6', 'kpi:k7']) {
    const e = now.find((x) => x.id === id);
    if (!e || e.result !== 'pass' || !fresh(e.at)) fail(`${id}: no fresh pass in docs/acceptance/suites.json`);
  }
  const e1 = now.find((x) => x.id === 'kpi:k1');
  const complete = recordOf('T14NS04-k1');
  const passed = e1?.result === 'pass' && fresh(e1.at);
  const capped = e1?.timedOut === true && fresh(e1.at) && complete?.overCap === true && read('autobuild/reports/T14NS04.md').split('\n').includes(k1Line(complete));
  if (!passed && !capped) fail('kpi:k1: neither a fresh pass nor, stopped by its cap only, a fresh complete run with its report line');
  const kpi = JSON.parse(read('autobuild/kpi.json'));
  for (const k of ['K1', 'K2', 'K3', 'K5', 'K6', 'K7']) if (kpi[k]?.pass !== true) fail(`${k} does not pass in autobuild/kpi.json`);
  const log = read('docs/KPI_LOG.md').split('\n');
  for (const k of ['K3', 'K6']) if (!log.some((l) => l.includes(`| T14NS04 | ${k} |`))) fail(`docs/KPI_LOG.md has no row "| T14NS04 | ${k} |"`);
  // `accept:run --check` was already red at the start: suites of other tracks without an entry.
  // This track is held to adding none, never to closing theirs.
  // `main` may have added a suite since: what is missing at the point of `main` this branch holds counts too.
  const missingThen = new Set();
  const main = git('merge-base', 'HEAD', 'origin/main').stdout.trim();
  for (const from of [START, main].filter(Boolean)) {
    const at = (path) => JSON.parse(must(git('show', `${from}:${path}`)));
    const had = new Set(at('docs/acceptance/suites.json').map((e) => e.id));
    for (const id of suiteIds(at('tools/accept/suites.json'))) if (!had.has(id)) missingThen.add(id);
  }
  const r = spawnSync('node', ['tools/accept/run.mjs', '--check'], { cwd: root, encoding: 'utf8' });
  const problems = `${r.stdout}${r.stderr}`.split('\n').filter((l) => l.startsWith('  ')).map((l) => l.trim());
  if (r.status !== 0 && problems.length === 0) fail('accept --check failed without naming a problem');
  for (const p of problems) {
    if (capped && p.includes('kpi:k1')) continue;
    const id = /^no entry for suite (.+)$/.exec(p)?.[1];
    if (id === undefined || !missingThen.has(id)) fail(`accept --check: ${p} (not so at the start or on main)`);
  }
  finish(`fresh readings; accept --check names ${problems.length} suite(s), all without an entry at the start or on main too`);
}

function docs() {
  for (const f of ['docs/BUILD_REPORT.md', 'docs/DECISIONS.md', 'docs/HUMAN_TODO.md']) {
    // A line this track wrote itself may be reworded; every other line stays.
    const { added, removed } = ownLines(f);
    const own = new Set(added);
    const now = new Set(read(f).split('\n'));
    for (const l of removed) if (l.trim() !== '' && !own.has(l) && !now.has(l)) fail(`${f}: a line of another track was removed or changed: "${l.slice(0, 80)}"`);
  }
  const section = (text, head) => {
    const all = text.split('\n');
    const at = all.indexOf(head);
    if (at < 0) return null;
    const level = /^#+/.exec(head)[0].length;
    const end = all.findIndex((l, i) => i > at && /^#+ /.test(l) && /^#+/.exec(l)[0].length <= level);
    return all.slice(at, end < 0 ? undefined : end).join('\n');
  };
  const holds = (name, body, words) => {
    if (body === null) fail(`${name} is missing`);
    else for (const w of words) if (!body.includes(w)) fail(`${name} lacks "${w}"`);
  };
  const entities = section(read('docs/ARCHITECTURE.md'), '## Legal entities, currencies and rates (track T14E)');
  const HEAD10 = '### Numbering per entity and fiscal year (track T14N)';
  holds(`docs/ARCHITECTURE.md "${HEAD10}" inside the section of T14E`, entities === null ? null : section(entities, HEAD10), [
    '{ENTITY}', '{FY}', '{FYY}', 'perFieldId', 'invalid_setting', 'fiscalYearOf', 'localDay', 'timeZone', 'record_counter_scopes', 'record_counters',
    'numbering.ts', 'listCounters', 'raiseCounter', 'money.numbering.list', 'money.numbering.setNext', 'money.counter.raise', 'money.counter.raised',
    'not_higher', 'invalid_scope', 'fiscalYearStartMonth', 'locked', 'for key share', 'restore', 'draftApply', 'records.number.fill', 'UI_DEFERRED.md',
  ]);
  const howto = read('docs/HOWTO.md').split('\n').filter((l) => l.includes('{ENTITY}') && l.includes('{FYY}'));
  if (howto.length === 0) fail('docs/HOWTO.md: no line names the tokens {ENTITY} and {FYY}');
  if (!read('docs/HOWTO.md').includes('money.numbering.setNext')) fail('docs/HOWTO.md does not warn about changing {YYYY} to {FY} (money.numbering.setNext)');
  const pattern = section(read('docs/ARCHITECTURE.md'), '### 24.7a Number patterns (track T07D, step T07DS11)');
  if (!pattern?.includes('`legalEntity`')) fail('docs/ARCHITECTURE.md 24.7a does not say that `perFieldId` may be a `legalEntity` field');
  const report = section(read('docs/BUILD_REPORT.md'), '## Final build, track T14N');
  const k3 = read('docs/KPI_LOG.md').split('\n').filter((l) => l.includes('| T14NS04 | K3 |')).pop() ?? '';
  const k6 = read('docs/KPI_LOG.md').split('\n').filter((l) => l.includes('| T14NS04 | K6 |')).pop() ?? '';
  const readings = [...k3.matchAll(/([\d.]+ ms)/g), ...k6.matchAll(/([\d.]+ (?:ms|kB))/g)].slice(0, 4).map((m) => m[1]);
  holds('docs/BUILD_REPORT.md "## Final build, track T14N"', report, [
    'K1', 'K2', 'K3', 'K5', 'K6', 'K7', 'KA', 'KN1', ...['1', '2', '3', '4', '5'].map((n) => `T14NS0${n}`),
    'Not verified:', 'UI_DEFERRED.md', 'signin:takeover', 'FABLE_OWED.md', ...readings,
  ]);
  const deploy = read('autobuild/reports/T14NS04.md').split('\n').find((l) => l.startsWith('Deploy: '));
  if (!deploy) fail('autobuild/reports/T14NS04.md has no line starting "Deploy: "');
  else if (report !== null && !report.split('\n').includes(deploy)) fail(`the T14N section of docs/BUILD_REPORT.md lacks the line of the T14NS04 report: "${deploy}"`);
  const quoted = read('autobuild/reports/T14NS04.md').split('\n').filter((l) => /^K1 over its cap: |^K[36] over the start: /.test(l));
  for (const l of quoted) if (report !== null && !report.includes(l)) fail(`the T14N section of docs/BUILD_REPORT.md lacks the line of the T14NS04 report: "${l}"`);
  const dec = section(read('docs/DECISIONS.md'), '## Final build, track T14N');
  if (dec === null) fail('docs/DECISIONS.md "## Final build, track T14N" is missing');
  else if (dec.split('\n').filter((l) => l.startsWith('- T14NS')).length < 5) fail('the T14N section of docs/DECISIONS.md has fewer than 5 "- T14NS" lines');
  finish('documents of T14N');
}

const commands = { verify, verified, lines, record, cases, surface, owed, waits, titles, k1, measure, acceptance, docs };
if (!commands[cmd]) {
  console.error(`usage: node autobuild/steps/t14n-checks.mjs <${Object.keys(commands).join('|')}>`);
  process.exit(2);
}
await commands[cmd]();
