// Checks of track TUP5, written with the plan (from those of T14N). Each prints what is wrong and exits 1, or one ok line.
//
//   node autobuild/steps/tup5-checks.mjs verify <step id>      runs the full pnpm verify into .tmp/<step id>-verify.log
//   node autobuild/steps/tup5-checks.mjs verified <step id> [--docs]  that run exited 0 on the source tree as it is now; what a review
//                                                             changed after it in test files and documents alone is run here instead
//                                                             (--docs: a later step changed documents only)
//   node autobuild/steps/tup5-checks.mjs lines <step id> <line>...   the report holds each line start
//   node autobuild/steps/tup5-checks.mjs record <file> <step id>     docs/DECISIONS.md has the record line of a frozen file
//   node autobuild/steps/tup5-checks.mjs cases <test file> <prefix>=<least>...   passing cases by title, none failed or skipped
//   node autobuild/steps/tup5-checks.mjs surface               this track's own commits touch nothing they must not
//   node autobuild/steps/tup5-checks.mjs reviewed <step id>    the step's own gate: before its review it passes, after it the review must
//                                                             have run the tests, planted faults and followed the callers
//   node autobuild/steps/tup5-checks.mjs reviewed --control <step id>...  every review is there and good; a dropped one is named, and
//                                                             passes only when TUP5S09 reviewed that step itself
//   node autobuild/steps/tup5-checks.mjs sources              the hash of the sources the KPI readings depend on
//   node autobuild/steps/tup5-checks.mjs numbers <KPI id>...   docs/BUILD_REPORT.md has the last row of docs/KPI_LOG.md of each
//   node autobuild/steps/tup5-checks.mjs owed <step id>        autobuild/FABLE_OWED.md names the review done on opus
//   node autobuild/steps/tup5-checks.mjs readings <KPI id>...  autobuild/kpi.json holds a passing reading of each
//   node autobuild/steps/tup5-checks.mjs docs                  the documents of TUP5S09b
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const [cmd, ...args] = process.argv.slice(2);
const STEP = /^TUP5S\d\d[a-z]?$/;
/** The commit of `main` the track starts from. */
const START = '640ee88df9e6f59d4ac883bc0384b78a09e3f355';

const bad = [];
const fail = (line) => bad.push(line);
const stop = (line) => {
  console.error(`tup5 ${cmd}: ${line}`);
  process.exit(1);
};
const finish = (line) => {
  if (bad.length > 0) stop(`failed:\n${bad.map((b) => `  ${b}`).join('\n')}`);
  console.log(`tup5 ${cmd}: ${line}`);
};
const read = (path) => (existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8') : '');
const git = (...a) => spawnSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const must = (r) => (r.status === 0 ? r.stdout : stop(`git failed: ${r.stderr}`));
const stepArg = (id) => (STEP.test(id ?? '') ? id : stop('usage: <step id> such as TUP5S02'));

// ---------- what this track changed itself: its first-parent commits without merges, and the working tree ----------

const OWN = ['log', '--first-parent', '--no-merges', '--format=', '--no-renames'];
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

// ---------- the full verify, held to the source tree ----------

/** What the full verify does not judge and what commands of a gate write: not part of the source tree. */
const NOT_SOURCE = [/^\.tmp/, /^autobuild\//, /^docs\/KPI_LOG\.md$/, /^docs\/DECISIONS\.md$/, /^docs\/acceptance\//];

const sha = (body) => createHash('sha256').update(body).digest('hex');

/** Every source file as it is in the working tree, committed or not, with the hash of its content; ignored files are left out. */
function treeOf() {
  const r = git('ls-files', '-z', '--cached', '--others', '--exclude-standard');
  if (r.status !== 0) stop(`git ls-files failed: ${r.stderr}`);
  const paths = [...new Set(r.stdout.split('\0'))].filter((p) => p !== '' && !NOT_SOURCE.some((re) => re.test(p))).sort();
  const files = {};
  for (const p of paths) {
    try {
      files[p] = sha(readFileSync(join(root, p)));
    } catch {
      // deleted in the working tree (or a directory link): its absence changes the hash
    }
  }
  return files;
}
const treeHash = (files) => sha(Object.entries(files).map(([p, h]) => `${p}\0${h}\n`).join('')).slice(0, 16);

const END = /^exit (\d+) in (\d+) s, tree ([0-9a-f]{16})( changed during the run)?$/;

async function verify() {
  const id = stepArg(args[0]);
  const log = join(root, `.tmp/${id}-verify.log`);
  mkdirSync(dirname(log), { recursive: true });
  rmSync(log, { force: true });
  const started = Date.now();
  const before = treeHash(treeOf());
  const out = createWriteStream(log);
  const child = spawn('pnpm', ['verify'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.pipe(out, { end: false });
  child.stderr.pipe(out, { end: false });
  const code = await new Promise((done) => {
    child.on('error', () => done(1));
    child.on('close', (c) => done(c ?? 1));
  });
  await new Promise((done) => out.end(done));
  const files = treeOf();
  const after = treeHash(files);
  writeFileSync(join(root, `.tmp/${id}-verify.tree.json`), JSON.stringify(files));
  const line = `exit ${code} in ${Math.round((Date.now() - started) / 1000)} s, tree ${after}${after === before ? '' : ' changed during the run'}`;
  appendFileSync(log, `\n${line}\n`);
  console.log(line);
  process.exit(code);
}

/** A test file: it changes no other test and nothing that is built. A helper, a fixture and a row file under test/ may do both. */
const TEST_FILE = /(^|\/)test\/(?!contract\/)(.*\/)?[^/]+\.test\.tsx?$/;
const DOCUMENT = /^docs\/.+\.md$/;
/** The tests that read documents: run again when only documents changed after the full verify. */
const READ_DOCUMENTS = [
  'packages/api-contract/test/contract.test.ts', 'packages/db/test/platform/staff-roles.test.ts', 'packages/server/test/network/harden.test.ts',
  'packages/server/test/workflows/leak.test.ts', 'packages/server/test/email/union.test.ts', 'tools/accept/test/accept.test.ts',
  'tools/checks/test/frozen/frozen.test.ts', 'tools/checks/test/migrations-defaults.test.ts',
];

function verified() {
  const id = stepArg(args[0]);
  const later = args[1] === '--docs';
  const again = `run "node autobuild/steps/tup5-checks.mjs verify ${id}" as the brief's gate note says`;
  const now = treeOf();
  const last = read(`.tmp/${id}-verify.log`).trimEnd().split('\n').pop();
  const end = END.exec(last);
  if (last === '') stop(`.tmp/${id}-verify.log is missing: ${again}`);
  if (!end) stop(`the last line of .tmp/${id}-verify.log is "${last}": the run did not end; ${again}`);
  if (end[1] !== '0') stop(`the full verify ended "${last}"`);
  if (end[4]) stop(`source files changed while the full verify ran: ${again}`);
  const review = `autobuild/reports/${id}.review.md`;
  let since = '';
  if (end[3] !== treeHash(now)) {
    const seen = JSON.parse(read(`.tmp/${id}-verify.tree.json`) || '{}');
    if (treeHash(seen) !== end[3]) stop(`source files changed after the full verify (it saw tree ${end[3]}), and its list of files is missing: ${again}`);
    const changed = [...new Set([...Object.keys(seen), ...Object.keys(now)])].filter((p) => seen[p] !== now[p]).sort();
    const fits = (p) => now[p] !== undefined && (DOCUMENT.test(p) || (!later && TEST_FILE.test(p)));
    const others = changed.filter((p) => !fits(p));
    if (others.length > 0) stop(`source files changed after the full verify: ${others.slice(0, 10).join(', ')}: ${again}`);
    // The builder's run counts on after a review only: the builder's own last change is always verified whole.
    if (!later && read(review) === '') stop(`${changed.slice(0, 10).join(', ')} changed after the full verify and there is no ${review}: ${again}`);
    const files = changed.filter((p) => TEST_FILE.test(p));
    for (const f of files) if (!read(review).split('\n').some((l) => l.startsWith('Ran:') && l.includes(f))) stop(`${review}: the line "Ran:" does not name ${f}, which changed after the full verify`);
    if (changed.some((p) => DOCUMENT.test(p))) files.push(...READ_DOCUMENTS);
    const run = [...new Set(files)];
    if (run.length > 0) {
      const r = spawnSync('pnpm', ['exec', 'vitest', 'run', ...run], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, ERP_CONTRACT: '1' } });
      if (r.status !== 0) stop(`tests of files changed after the full verify fail (${run.join(' ')}):\n${`${r.stdout}${r.stderr}`.slice(-3000)}`);
    }
    since = `; ${changed.length} test file(s) or document(s) changed since, ${run.length} test file(s) run here and green`;
  }
  const reports = [`autobuild/reports/${id}.md`, review];
  const want = `Verify: exit 0 in ${end[2]} s`;
  if (!later && !reports.some((r) => read(r).split('\n').includes(want))) stop(`no line "${want}" in ${reports.join(' or ')}`);
  finish(`full pnpm verify exited 0 in ${end[2]} s on source tree ${end[3]}${since}`);
}

// ---------- reports, records, cases ----------

function lines() {
  const id = stepArg(args[0]);
  const report = read(`autobuild/reports/${id}.md`).split('\n');
  for (const want of args.slice(1)) {
    if (!report.some((l) => l.startsWith(want))) fail(`autobuild/reports/${id}.md has no line starting "${want}" (no bullet, no bold)`);
  }
  finish(`${args.length - 1} line(s) in the report of ${id}`);
}

const LABELS = ['Ran:', 'Planted:', 'Callers:', 'Read:'];
/** What a review's report lacks: it says what it ran, planted, followed and read. An empty list is a good report. */
function lacks(report) {
  const out = [];
  for (const label of LABELS) {
    const line = report.split('\n').find((l) => l.startsWith(label));
    if (!line) out.push(`has no line starting "${label}"`);
    else if (line.slice(label.length).trim().length < 20) out.push(`: "${label}" says nothing on its line`);
  }
  return out;
}
/** A review that ran nothing is no review. */
function reviewed() {
  const control = args[0] === '--control';
  const ids = (control ? args.slice(1) : args).map(stepArg);
  if (ids.length === 0 || (!control && ids.length > 1)) stop('usage: reviewed <step id>, or reviewed --control <step id>...');
  const state = JSON.parse(read('autobuild/state.json') || '{}');
  if (!control) {
    const [id] = ids;
    const file = `autobuild/reports/${id}.review.md`;
    const inReview = state.current?.id === id && state.current?.phase === 'review';
    if (!existsSync(join(root, file)) && !inReview) return finish(`${id} has no review yet (its build phase)`);
    if (read(file).trim() === '') stop(`${file} is missing or empty`);
    for (const l of lacks(read(file))) fail(`${file} ${l}: the review is not finished`);
    return finish(`the review of ${id} ran tests, planted faults and followed the callers`);
  }
  const own = read('autobuild/reports/TUP5S09.md').split('\n');
  for (const id of ids) {
    const report = read(`autobuild/reports/${id}.review.md`);
    const why = [];
    if (state.steps?.[id]?.review === 'dropped') why.push('its review was dropped after three tries (autobuild/state.json)');
    if (report.trim() === '') why.push(`autobuild/reports/${id}.review.md is missing`);
    else why.push(...lacks(report).map((l) => `autobuild/reports/${id}.review.md ${l}`));
    if (why.length === 0) continue;
    // The step was not reviewed: TUP5S09 does it, and nobody can review TUP5S09 in its place.
    const line = id === 'TUP5S09' ? undefined : own.find((l) => l.startsWith(`Reviewed here: ${id} `));
    const parts = line && LABELS.map((l, i) => [line.indexOf(l), line.indexOf(LABELS[i + 1] ?? '\0')]);
    const whole = parts?.every(([from, to], i) => from > 0 && line.slice(from + LABELS[i].length, to < 0 ? undefined : to).trim().length >= 20);
    const how =
      id === 'TUP5S09'
        ? 'The independent review of the track is not done: stop, "STATUS: BLOCKED"'
        : `TUP5S09 reviews this step itself and writes one line "Reviewed here: ${id} Ran: ... Planted: ... Callers: ... Read: ..." into its report`;
    if (!whole) fail(`${id}: ${why.join('; ')}. ${how}`);
  }
  finish(`${ids.length} step(s) reviewed by an agent that ran tests, planted faults and followed the callers`);
}

function record() {
  const [file, step] = args;
  const id = stepArg(step);
  const text = read(file);
  if (text === '') stop(`${file} is missing or empty`);
  const line = read('docs/DECISIONS.md')
    .split('\n')
    .find((l) => l.startsWith('- CONTRACT ') && l.includes(`file: \`${file}\``) && l.includes(`autobuild/reports/${id}.review.md`));
  if (!line) stop(`docs/DECISIONS.md has no "- CONTRACT" line for ${file} that names autobuild/reports/${id}.review.md`);
  const now = sha(text);
  const all = read('docs/DECISIONS.md').split('\n').filter((l) => l.startsWith('- CONTRACT ') && l.includes(`file: \`${file}\``));
  if (!all.some((l) => l.includes(now))) stop(`docs/DECISIONS.md has no "- CONTRACT" line for ${file} with sha256 ${now}`);
  finish(`record line of ${file}`);
}

function cases() {
  const [file, ...wanted] = args;
  mkdirSync(join(root, '.tmp'), { recursive: true });
  const out = `.tmp/tup5-cases-${process.pid}.json`;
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

// ---------- the surface of the track ----------

/** The text of `readFingerprint` and `fingerprint` in world.ts: each from its head to the first line `}`, `);` or `};` at column 0. */
const fingerprintOf = (text) => {
  const parts = [
    /\n(?:export )?async function readFingerprint\b[\s\S]*?\n}\n/.exec(text)?.[0],
    /\nexport const fingerprint = [\s\S]*?;\n(?=\n|$)/.exec(text)?.[0],
  ];
  return parts.every(Boolean) ? parts.join('') : null;
};

const SHARED = [
  'docs/ARCHITECTURE.md', 'docs/HOWTO.md', 'docs/BUILD_REPORT.md', 'docs/DECISIONS.md', 'docs/THREAT_MODEL.md', 'docs/KPI_LOG.md',
  'docs/contracts/configuration.md', 'docs/contracts/permissions.md', 'autobuild/FINDINGS.md', 'autobuild/FABLE_OWED.md',
];

function surface() {
  const paths = ownPaths();
  const never = [
    [/^(e2e|templates|\.github)\//, 'the track adds no browser test, no template and no workflow'],
    [/^packages\/[^/]+\/test\/contract\//, 'no frozen test changes; a change the work needs is reported, not made'],
    [/^docs\/contracts\/(?!configuration\.md$|permissions\.md$)/, 'only configuration.md and permissions.md change'],
    [/^tools\/(accept|perf|rehearse)\/|^tools\/verify\.mjs$/, 'no limit, floor or gate is changed'],
    [/^tools\/checks\/(?!personal-tables\.mjs$|index\.json$|fixtures\/personal-tables\/|test\/personal-tables\.test\.ts$)/, 'the one new check is personal-tables'],
    [/^tools\/kpi\/(?!personal\.mjs$|personal\/|test\/personal[^/]*\.test\.ts$)/, "the track's measures stand in tools/kpi/personal.mjs and tools/kpi/personal/"],
    [/(^|\/)(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|biome\.json|vitest\.config\.ts|playwright[^/]*\.config\.ts)$/, 'no dependency and no test setting is changed'],
    [/^packages\/db\/online\//, 'the track has no online step'],
    [/^packages\/db\/migrations\/(?!tenant\/470\d_|platform\/470\d_)/, 'the migrations of the track are 4700 to 4709'],
    [/^autobuild\/(RULES|PLANNING|ORCHESTRATOR|CHAIN|CHAIN_[A-Z]|COORDINATION)\.md$|^autobuild\/(ab|tracks|coord)\.mjs$|^autobuild\/tracks\.json$/, "the build tooling is not the track's"],
    [/^docs\/(REQUIREMENTS|SPEC|OPEN_QUESTIONS)\.md$|^docs\/(plan|design)\//, 'the owner documents, the plan and the designs do not change'],
  ];
  for (const path of paths) {
    if (!existsSync(join(root, path)) && !path.startsWith('autobuild/')) fail(`${path} was deleted`);
    for (const [re, why] of never) if (re.test(path)) fail(`${path}: ${why}`);
  }
  // Of the list of deferred screens TUP5S10 corrects this track's own row, and nothing else.
  const deferred = ownLines('autobuild/UI_DEFERRED.md');
  for (const l of [...deferred.added, ...deferred.removed]) if (!l.startsWith('| TUP5 | ')) fail(`autobuild/UI_DEFERRED.md: only the row of TUP5 may change (TUP5S10): "${l.slice(0, 90)}"`);
  if (paths.includes('autobuild/UI_DEFERRED.md') && read('autobuild/UI_DEFERRED.md').split('\n').filter((l) => l.startsWith('| TUP5 | ')).length !== 1) fail('autobuild/UI_DEFERRED.md: TUP5 has one row, corrected and not deleted');
  // The isolation suite gets entries, never a changed or removed assertion.
  const isolation = paths.filter((p) => p.startsWith('packages/server/test/isolation/'));
  const allowed = ['packages/server/test/isolation/world.ts', 'packages/server/test/isolation/client-functions.test.ts'];
  for (const p of isolation) if (!allowed.includes(p)) fail(`${p}: the isolation suite gets its new entries in ${allowed.join(' and ')} only`);
  for (const p of isolation) {
    for (const l of ownLines(p).removed) if (/\b(expect|it|describe)(\.\w+)*\(/.test(l)) fail(`${p}: an assertion or a case was removed or changed: "${l.trim().slice(0, 100)}"`);
  }
  const world = 'packages/server/test/isolation/world.ts';
  const mine = fingerprintOf(read(world));
  const base = git('merge-base', 'HEAD', 'origin/main').stdout.trim() || START;
  if (mine === null || ![START, base].some((c) => fingerprintOf(git('show', `${c}:${world}`).stdout) === mine)) fail(`${world}: the function fingerprint is not main's, whole`);
  // Tests lose nothing: no skip, no longer limit.
  const tests = ownLines('packages/*/test/*', 'apps/*/test/*', 'tools/checks/test/*', 'tools/kpi/test/*');
  for (const l of tests.added) if (/\b(it|describe|test)\.(skip|only|todo|fails|skipIf|runIf)\b|\bretry:/.test(l)) fail(`a test is skipped or retried: ${l.trim().slice(0, 100)}`);
  // Shared documents get lines; a line of another track is never changed or taken out.
  const shared = ownLines(...SHARED);
  const own = new Set(shared.added);
  for (const l of shared.removed) if (l.trim() !== '' && !own.has(l)) fail(`a line that this track did not write was changed or removed in a shared document (add a new one instead): "${l.slice(0, 90)}"`);
  const code = ownLines('packages/*/src/*', 'apps');
  for (const l of code.added) if (l.includes('process.env')) fail(`a new environment read: ${l.trim()}`);
  finish(`${paths.length} path(s) changed by this track since ${START.slice(0, 9)}: none it must not touch, nothing deleted outside autobuild/, no new environment read`);
}

function owed() {
  const id = stepArg(args[0]);
  const line = read('autobuild/FABLE_OWED.md').split('\n').find((l) => l.startsWith(`| TUP5 | ${id} |`));
  if (!line) stop(`autobuild/FABLE_OWED.md has no row "| TUP5 | ${id} | ... |"`);
  if (!line.includes(`--grep '^TUP5`)) stop(`the row of ${id} does not name the commits (git log --oneline --grep '^TUP5...')`);
  finish(`row of ${id}`);
}

/** What a reading of this track depends on. tools/kpi/personal.mjs builds the same hash by the same rule (brief of TUP5S02). */
const SOURCE_FILES = [
  'packages/db/src/logs.ts', 'packages/db/src/personal.ts', 'packages/server/src/jobs/personal-sweep.ts',
  'packages/server/src/procedures/config.ts', 'packages/server/src/procedures/me.ts', 'tools/kpi/personal.mjs',
];
const SOURCE_FOLDERS = ['packages/config/src/personal', 'packages/records/src/personal', 'packages/server/src/personal', 'tools/kpi/personal'];
function sourcesHash() {
  const walk = (dir) =>
    existsSync(join(root, dir)) ? readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`])) : [];
  const files = [...SOURCE_FILES.filter((p) => existsSync(join(root, p))), ...SOURCE_FOLDERS.flatMap(walk)].sort();
  return sha(files.map((p) => `${p}\0${sha(readFileSync(join(root, p)))}\n`).join('')).slice(0, 16);
}

function readings() {
  if (args.length === 0) stop('usage: readings <KPI id>...');
  const all = JSON.parse(read('autobuild/kpi.json') || '{}');
  const want = `sources ${sourcesHash()}`;
  for (const id of args) {
    if (all[id]?.pass !== true) fail(`${id}: no passing reading in autobuild/kpi.json (${JSON.stringify(all[id] ?? null).slice(0, 160)})`);
    else if (!JSON.stringify(all[id].detail ?? '').includes(want)) fail(`${id}: its reading is not of the sources as they are now ("${want}" is not in its detail): measure again`);
  }
  finish(`${args.join(', ')} pass on these sources (${want})`);
}

/** The text of a KPI's last row in docs/KPI_LOG.md stands in the track's section of docs/BUILD_REPORT.md, with its date. */
function numbers() {
  if (args.length === 0) stop('usage: numbers <KPI id>...');
  const rows = read('docs/KPI_LOG.md').split('\n').map((l) => l.split('|').map((c) => c.trim())).filter((c) => c.length >= 6);
  const report = section('docs/BUILD_REPORT.md', '## Final build, track TUP5');
  for (const id of args) {
    const row = rows.filter((c) => c[3] === id).pop();
    if (!row || !row[2].startsWith('TUP5S09a')) fail(`docs/KPI_LOG.md: the last row of ${id} is not of TUP5S09a (${row ? row.slice(1, 5).join(' | ') : 'no row'})`);
    else if (!report.split('\n').some((l) => l.startsWith('|') && l.split('|').some((c) => c.trim() === id) && l.includes(row[1]) && l.includes(row[4]))) fail(`docs/BUILD_REPORT.md: no table row of ${id} with "${row[4]}" and the date ${row[1]}`);
  }
  finish(`${args.join(', ')} stand in docs/BUILD_REPORT.md as docs/KPI_LOG.md has them`);
}

/** The text of a section: from its head to the next heading of its level or above. */
function section(path, head) {
  const all = read(path).split('\n');
  const at = all.findIndex((l) => l.startsWith(head));
  if (at < 0) return '';
  const level = /^#+/.exec(head)[0].length;
  const end = all.findIndex((l, i) => i > at && /^#+ /.test(l) && /^#+/.exec(l)[0].length <= level);
  return all.slice(at, end < 0 ? undefined : end).join('\n');
}

function docs() {
  const holds = (name, text, words) => {
    if (!text) fail(`${name} is missing`);
    else for (const w of words) if (!text.includes(w)) fail(`${name} lacks "${w}"`);
  };
  holds('docs/ARCHITECTURE.md "## The personal layer (track TUP5"', section('docs/ARCHITECTURE.md', '## The personal layer (track TUP5'), [
    'PersonalUser', 'ownRows', 'ownColumns', 'makers.ts', 'personalCaller', 'personalReader', 'loadPersonal', 'loadOwn', 'PERSONAL_PARTS', 'markPersonal',
    'tenant.personal_users', 'platform.personal_switch', 'personal.sweep', 'forgetPersonal', 'forgetPersonalIn', 'hiddenFromTenant', 'personal-tables', 'offFor', 'keepVisible',
  ]);
  holds('docs/HOWTO.md "## Add a part of the personal layer"', section('docs/HOWTO.md', '## Add a part of the personal layer'), [
    'packages/server/test/personal/rows/', 'ownRows', 'personalCaller', 'PERSONAL_PARTS', 'personal.changed', 'MOVE_POLICIES',
  ]);
  holds('docs/BUILD_REPORT.md "## Final build, track TUP5"', section('docs/BUILD_REPORT.md', '## Final build, track TUP5'), [
    'KUP3', 'KUP4', 'KUP7', 'KUP8', 'KUP13', 'QUIET', 'K1', 'K2', 'FABLE_OWED.md', 'Deploy:', 'Not verified:',
  ]);
  const deploy = read('autobuild/reports/TUP5S09b.md').split('\n').find((l) => l.startsWith('Deploy: '));
  if (!deploy || !deploy.includes('4700') || !deploy.includes('4701')) fail('autobuild/reports/TUP5S09b.md has no line starting "Deploy: " that names the migrations 4700 and 4701');
  else if (!read('docs/BUILD_REPORT.md').split('\n').includes(deploy)) fail('docs/BUILD_REPORT.md does not hold the line "Deploy: " of autobuild/reports/TUP5S09b.md, word for word on a line of its own');
  finish('documents of TUP5');
}

const commands = { verify, verified, lines, reviewed, record, cases, surface, owed, readings, numbers, docs, sources: () => console.log(sourcesHash()) };
if (!commands[cmd]) {
  console.error(`usage: node autobuild/steps/tup5-checks.mjs <${Object.keys(commands).join('|')}>`);
  process.exit(2);
}
await commands[cmd]();
