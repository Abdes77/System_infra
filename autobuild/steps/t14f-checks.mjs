// Checks of track T14F, written with the plan. Each prints what is wrong and exits 1, or one ok line.
//
//   node autobuild/steps/t14f-checks.mjs verify <step id>      runs the full pnpm verify into .tmp/<step id>-verify.log
//   node autobuild/steps/t14f-checks.mjs verified <step id>    that run exited 0 on the source tree as it is now
//   node autobuild/steps/t14f-checks.mjs lines <step id> <line>...   the report holds each line start
//   node autobuild/steps/t14f-checks.mjs record <file> [<step id>]   docs/DECISIONS.md has the step's record line of a frozen file
//   node autobuild/steps/t14f-checks.mjs cases <test file> <prefix>=<least>...   passing cases by title, none failed or skipped
//   node autobuild/steps/t14f-checks.mjs surface               nothing the track must not touch changed
//   node autobuild/steps/t14f-checks.mjs owed <step id>        autobuild/FABLE_OWED.md names the review done on opus
//   node autobuild/steps/t14f-checks.mjs compare <step id> <K3|K6>   the step's reading against the track's start
//   node autobuild/steps/t14f-checks.mjs acceptance            the fresh readings of the acceptance gate
//   node autobuild/steps/t14f-checks.mjs docs                  the documents of T14FS07
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, createWriteStream, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const [cmd, ...args] = process.argv.slice(2);
const STEP = /^T14FS\d\d[a-z]?$/;
/** The commit the track started from. */
const START = '88abd6c86fdc2d9cae31162c3b83dae7a6f71af3';
/** A reading of the acceptance gate is at most this old. */
const FRESH_MS = 8 * 3600 * 1000;

const bad = [];
const fail = (line) => bad.push(line);
const stop = (line) => {
  console.error(`t14f ${cmd}: ${line}`);
  process.exit(1);
};
const finish = (line) => {
  if (bad.length > 0) stop(`failed:\n${bad.map((b) => `  ${b}`).join('\n')}`);
  console.log(`t14f ${cmd}: ${line}`);
};
const read = (path) => (existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8') : '');
const git = (...a) => spawnSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const stepArg = (id) => (STEP.test(id ?? '') ? id : stop('usage: <step id> such as T14FS02'));

/**
 * What the branch is compared with: the start with `main`, as last merged, on top. The start holds
 * chain C's own records, which `main` does not have, so the start never becomes part of `main` and
 * neither of the two alone is right after a merge of `main` (the result is a tree, not a commit).
 */
function base() {
  const m = git('merge-base', 'HEAD', 'origin/main').stdout.trim();
  if (!m) return START;
  const merged = git('merge-tree', '--write-tree', START, m);
  if (merged.status !== 0) stop(`the start and main ${m.slice(0, 9)} do not merge cleanly`);
  return merged.stdout.split('\n')[0].trim();
}

/** What the full verify does not judge and what commands of a gate write: not part of the source tree. */
const NOT_SOURCE = [/^autobuild\//, /^docs\/KPI_LOG\.md$/, /^docs\/DECISIONS\.md$/, /^docs\/acceptance\//];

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

function verified() {
  const id = stepArg(args[0]);
  const log = read(`.tmp/${id}-verify.log`);
  const again = `run "node autobuild/steps/t14f-checks.mjs verify ${id}" as the brief's gate note says`;
  if (log === '') stop(`.tmp/${id}-verify.log is missing: ${again}`);
  const last = log.trimEnd().split('\n').pop();
  const end = END.exec(last);
  if (!end) stop(`the last line of .tmp/${id}-verify.log is "${last}": the run did not end; ${again}`);
  if (end[1] !== '0') stop(`the full verify ended "${last}"`);
  if (end[4]) stop(`source files changed while the full verify ran: ${again}`);
  if (end[3] !== treeHash()) stop(`source files changed after the full verify (it saw tree ${end[3]}): ${again}`);
  const reports = [`autobuild/reports/${id}.md`, `autobuild/reports/${id}.review.md`];
  const want = `Verify: exit 0 in ${end[2]} s`;
  if (!reports.some((r) => read(r).split('\n').includes(want))) stop(`no line "${want}" in ${reports.join(' or ')}`);
  finish(`full pnpm verify exited 0 in ${end[2]} s on this source tree (${end[3]})`);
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
  const out = `.tmp/t14f-cases-${process.pid}.json`;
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

function surface() {
  const from = base();
  const changed = git('diff', '--name-status', '--no-renames', from, '--').stdout.split('\n').filter(Boolean);
  const untracked = git('ls-files', '--others', '--exclude-standard').stdout.split('\n').filter(Boolean);
  const paths = [...changed.map((l) => l.split('\t')), ...untracked.map((p) => ['A', p])];
  const never = [
    [/^packages\/db\/(migrations|online)\//, 'the track has no migration and no online step'],
    [/^(e2e|apps|templates)\//, 'the track adds no screen, no browser test and no template'],
    [/^tools\/(accept|verify|kpi|checks)/, 'no limit, floor or check is changed'],
    [/(^|\/)(package\.json|pnpm-lock\.yaml|vitest\.config\.ts|playwright[^/]*\.config\.ts)$/, 'no dependency and no test setting is changed'],
    [/^packages\/records\/test\/contract\/(store-cases|expr-cases)\.json$/, 'the store and expression cases stay as they are'],
    [/^packages\/records\/src\/testing\.ts$/, 'sampleSchema() stays as it is'],
    [/^autobuild\/(RULES|PLANNING|ORCHESTRATOR|CHAIN|CHAIN_C)\.md$|^autobuild\/(ab|tracks)\.mjs$|^autobuild\/tracks\.json$/, 'the build tooling is not the track\'s'],
  ];
  for (const [status, path] of paths) {
    if (status === 'D' && !path.startsWith('autobuild/archive/')) fail(`${path} was deleted`);
    for (const [re, why] of never) if (re.test(path)) fail(`${path}: ${why}`);
  }
  const added = git('diff', '-U0', from, '--', 'packages/*/src', 'apps', 'tools').stdout.split('\n');
  for (const l of added) if (l.startsWith('+') && l.includes('process.env')) fail(`a new environment read: ${l.trim()}`);
  finish(`${paths.length} changed path(s) against ${from.slice(0, 9)}: none the track must not touch, nothing deleted, no new environment read`);
}

function owed() {
  const id = stepArg(args[0]);
  const line = read('autobuild/FABLE_OWED.md').split('\n').find((l) => l.startsWith(`| T14F | ${id} |`));
  if (!line) stop(`autobuild/FABLE_OWED.md has no row "| T14F | ${id} | ... |"`);
  finish(`row of ${id}`);
}

const suiteIds = (list) => (Array.isArray(list) ? list : list.suites).filter((s) => s.extras !== true).map((s) => s.id);

/** The commit that holds the plan of this track, and with it the start readings. */
function planCommit() {
  const list = git('log', '--first-parent', '--diff-filter=A', '--format=%H', '--', 'autobuild/plan.json').stdout.split('\n').filter(Boolean);
  const own = list.find((c) => {
    try {
      return JSON.parse(git('show', `${c}:autobuild/plan.json`).stdout).project === 'erp-final-T14F';
    } catch {
      return false;
    }
  });
  return own ?? stop('no commit on this branch added the plan of T14F (autobuild/plan.json)');
}

/**
 * How much a reading may be over the start before the report must explain it. From the rows of
 * docs/KPI_LOG.md for unchanged code: K3 list p95 34.1 to 47.7 ms and total 495.4 to 553.3 ms on one
 * day, 28 to 68 ms and 483 to 855 ms over containers; K6 navigation 51.2 to 91.1 ms at one shell size.
 * The shell itself repeats to 0.01 kB: 1.0 kB is T14E's room for the few texts and lines a track adds.
 */
const COMPARED = {
  K3: { start: 'manual', re: /list p95 ([\d.]+) ms; total ([\d.]+) ms/, names: ['list p95', 'grouped total'], unit: ['ms', 'ms'], room: [20, 100] },
  K6: { start: 'T14F-start', re: /navigation p95 ([\d.]+) ms; shell ([\d.]+) kB/, names: ['navigation p95', 'shell'], unit: ['ms', 'kB'], room: [40, 1] },
};
function reading(text, tag, kpi) {
  const row = text.split('\n').filter((l) => l.includes(`| ${tag} | ${kpi} |`)).map((l) => COMPARED[kpi].re.exec(l)).filter(Boolean).pop();
  return row ? [Number(row[1]), Number(row[2])] : null;
}
/** The comparison of one KPI as lines; `over` holds what is over the room. */
function compared(id, kpi) {
  const c = COMPARED[kpi];
  const from = planCommit();
  const start = reading(git('show', `${from}:docs/KPI_LOG.md`).stdout, c.start, kpi);
  if (!start) stop(`docs/KPI_LOG.md at ${from.slice(0, 9)} has no ${kpi} row tagged ${c.start}`);
  const now = reading(read('docs/KPI_LOG.md'), id, kpi);
  if (!now) stop(`docs/KPI_LOG.md has no ${kpi} row tagged ${id}`);
  const texts = c.names.map((n, i) => `${n} ${now[i]} ${c.unit[i]} (start ${start[i]}, room ${c.room[i]})`);
  return { text: `${kpi}: ${texts.join(', ')}`, over: c.names.filter((_, i) => now[i] > start[i] + c.room[i]) };
}
function compare() {
  const id = stepArg(args[0]);
  const kpi = COMPARED[args[1]] ? args[1] : stop('usage: compare <step id> <K3|K6>');
  const { text, over } = compared(id, kpi);
  if (over.length > 0 && !new RegExp(`^${kpi} over the start: \\S.{20,}`, 'm').test(read(`autobuild/reports/${id}.md`))) {
    fail(`${text}: ${over.join(' and ')} worse than the start by more than the room. Find the cause (node tools/kpi/k3-compare.mjs for K3); if it is not this track's, explain it in the report on a line starting "${kpi} over the start: "`);
  }
  finish(text);
}

async function acceptance() {
  const now = JSON.parse(read('docs/acceptance/suites.json'));
  const fresh = (at) => Date.now() - Date.parse(at) < FRESH_MS;
  for (const id of ['test:e2e', 'test:a11y', 'check:selftest', 'frozen:reviewed', 'e2e-gate:reviewed', 'kpi:k1', 'kpi:k2', 'kpi:k5', 'kpi:k6', 'kpi:k7']) {
    const e = now.find((x) => x.id === id);
    if (!e || e.result !== 'pass' || !fresh(e.at)) fail(`${id}: no fresh pass in docs/acceptance/suites.json`);
  }
  const kpi = JSON.parse(read('autobuild/kpi.json'));
  for (const k of ['K1', 'K2', 'K3', 'K5', 'K6', 'K7']) if (kpi[k]?.pass !== true) fail(`${k} does not pass in autobuild/kpi.json`);
  const log = read('docs/KPI_LOG.md').split('\n');
  for (const k of ['K3', 'K6']) if (!log.some((l) => l.includes(`| T14FS06 | ${k} |`))) fail(`docs/KPI_LOG.md has no row "| T14FS06 | ${k} |"`);
  // `accept:run --check` was already red at the start: suites of other tracks without an entry.
  // This track is held to adding none, never to closing theirs.
  const from = base();
  const at = (path) => JSON.parse(git('show', `${from}:${path}`).stdout);
  const had = new Set(at('docs/acceptance/suites.json').map((e) => e.id));
  const missingThen = new Set(suiteIds(at('tools/accept/suites.json')).filter((id) => !had.has(id)));
  const r = spawnSync('node', ['tools/accept/run.mjs', '--check'], { cwd: root, encoding: 'utf8' });
  const problems = `${r.stdout}${r.stderr}`.split('\n').filter((l) => l.startsWith('  ')).map((l) => l.trim());
  if (r.status !== 0 && problems.length === 0) fail('accept --check failed without naming a problem');
  for (const p of problems) {
    const id = /^no entry for suite (.+)$/.exec(p)?.[1];
    if (id === undefined || !missingThen.has(id)) fail(`accept --check: ${p} (not so at ${from.slice(0, 9)})`);
  }
  finish(`fresh readings; accept --check names ${problems.length} suite(s), all without an entry at ${from.slice(0, 9)} too`);
}

function docs() {
  const from = base();
  for (const l of git('diff', '--numstat', from, '--', 'docs/BUILD_REPORT.md', 'docs/DECISIONS.md', 'docs/HUMAN_TODO.md').stdout.split('\n').filter(Boolean)) {
    const [, removed, f] = l.split('\t');
    if (removed !== '0') fail(`${f}: ${removed} line(s) removed or changed; this track only adds lines`);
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
  const field = entities === null ? null : section(entities, '### The field type `legalEntity` (track T14F)');
  holds('docs/ARCHITECTURE.md "### The field type `legalEntity` (track T14F)" inside the section of T14E', field, [
    'entity-values.ts', 'fillDefaultEntity', 'checkEntityValues', 'unknown_entity', 'archived_entity',
    'money.entities', 'draftApply', 'orgUnit', 'printValue', 'money:unknownEntity', 'csv', 'legal_entity_id', 'v_id', 'T14N',
  ]);
  const report = section(read('docs/BUILD_REPORT.md'), '## Final build, track T14F');
  const k3 = read('docs/KPI_LOG.md').split('\n').filter((l) => l.includes('| T14FS06 | K3 |')).pop() ?? '';
  const k6 = read('docs/KPI_LOG.md').split('\n').filter((l) => l.includes('| T14FS06 | K6 |')).pop() ?? '';
  const readings = [...k3.matchAll(/([\d.]+ ms)/g), ...k6.matchAll(/([\d.]+ (?:ms|kB))/g)].slice(0, 4).map((m) => m[1]);
  holds('docs/BUILD_REPORT.md "## Final build, track T14F"', report, [
    'K1', 'K2', 'K3', 'K5', 'K6', 'K7', 'KA', ...['1', '2', '3', '4', '5', '6', '7'].map((n) => `T14FS0${n}`),
    'Not verified:', 'UI_DEFERRED.md', 'signin:takeover', 'FABLE_OWED.md', ...readings,
  ]);
  const deploy = read('autobuild/reports/T14FS06.md').split('\n').find((l) => l.startsWith('Deploy: '));
  if (!deploy) fail('autobuild/reports/T14FS06.md has no line starting "Deploy: "');
  else if (report !== null && !report.split('\n').includes(deploy)) fail(`the T14F section of docs/BUILD_REPORT.md lacks the line of the T14FS06 report: "${deploy}"`);
  const dec = section(read('docs/DECISIONS.md'), '## Final build, track T14F');
  if (dec === null) fail('docs/DECISIONS.md "## Final build, track T14F" is missing');
  else if (dec.split('\n').filter((l) => l.startsWith('- T14FS')).length < 6) fail('the T14F section of docs/DECISIONS.md has fewer than 6 "- T14FS" lines');
  finish('documents of T14F');
}

const commands = { verify, verified, compare, lines, record, cases, surface, owed, acceptance, docs };
if (!commands[cmd]) {
  console.error(`usage: node autobuild/steps/t14f-checks.mjs <${Object.keys(commands).join('|')}>`);
  process.exit(2);
}
await commands[cmd]();
