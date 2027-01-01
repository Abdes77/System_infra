// Checks of track TUP1, written with the plan (from those of TUP5). Each prints what is wrong and exits 1, or one ok line.
//
//   node autobuild/steps/tup1-checks.mjs lines <step id> <start>...   the report has a line with each start
//   node autobuild/steps/tup1-checks.mjs surface <step id>            the step changed its own paths only (OWNS below), or named the other
//                                                                     path on a line "Also changed: <path>: <why>" of a report
//   node autobuild/steps/tup1-checks.mjs surface track                the same for every commit of the track, against all steps together
//   node autobuild/steps/tup1-checks.mjs reviewed <step id>           passes before the review; after it the review must have run the
//                                                                     tests, planted faults and followed the callers
//   node autobuild/steps/tup1-checks.mjs reviewed --control <id>...   the reviews of these steps are there and good
//   node autobuild/steps/tup1-checks.mjs cases <test file> <name>=<n>...  the cases "<name> 1: ..." to "<name> <n>: ..." ran and passed,
//                                                                     and no case of the file failed or was skipped
//   node autobuild/steps/tup1-checks.mjs shell                        builds the client; its shell is at most 2 kB gzip above that of the
//                                                                     commit the track starts from, or of the main it merged last
//   node autobuild/steps/tup1-checks.mjs readings [<step id>] <KPI id>...  autobuild/kpi.json holds a passing reading of each; with a step
//                                                                     id it passes before that step's review, which the measures follow
//   node autobuild/steps/tup1-checks.mjs whole <group> <step id>      the gate of that step: after its review the proof of the group's whole
//                                                                     run must be there and green; starts nothing, waits for nothing
//   node autobuild/steps/tup1-checks.mjs measured                     the same for the measures of the acceptance
//   node autobuild/steps/tup1-checks.mjs owed                         autobuild/FABLE_OWED.md names the independent review
//   node autobuild/steps/tup1-checks.mjs docs                         the documents of the last step
//
// Of the track session, never of a builder or a reviewer (autobuild/steps/TRACK_SESSION.md says when). A group has the name of the
// step that closes it: see GROUPS.
//   node autobuild/steps/tup1-checks.mjs remote <group>               reads GitHub's run and writes autobuild/reports/<group>.verify.md
//   node autobuild/steps/tup1-checks.mjs verify <group>               the local stand-in, started detached; writes the same file
//   node autobuild/steps/tup1-checks.mjs measure                      the measures of the acceptance, started detached; writes
//                                                                     autobuild/reports/TUP1S12.measures.md
//   node autobuild/steps/tup1-checks.mjs reading <KPI id>...          runs the KPIs that are test files and records them (used by measure)
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const [cmd, ...args] = process.argv.slice(2);
/** The commit of `main` the track starts from. */
const START = '44b7b2e62c';

const bad = [];
const fail = (line) => bad.push(line);
const stop = (line) => {
  console.error(`tup1 ${cmd}: ${line}`);
  process.exit(1);
};
const finish = (line) => {
  if (bad.length > 0) stop(`failed:\n${bad.map((b) => `  ${b}`).join('\n')}`);
  console.log(`tup1 ${cmd}: ${line}`);
};
const at = (path) => join(root, path);
const read = (path) => (existsSync(at(path)) ? readFileSync(at(path), 'utf8') : '');
const run = (bin, a, more = {}) => spawnSync(bin, a, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...more });
const git = (...a) => {
  const r = run('git', a);
  return r.status === 0 ? r.stdout : stop(`git ${a[0]} failed: ${r.stderr}`);
};
const names = (text) => text.split('\0').map((p) => p.trim()).filter(Boolean);
const stepArg = (id) => (/^TUP1S\d\d[a-z]?$/.test(id ?? '') ? id : stop('usage: <step id> such as TUP1S02'));
const reportOf = (id) => `autobuild/reports/${id}.md`;
const reviewOf = (id) => `autobuild/reports/${id}.review.md`;
const sha = (body) => createHash('sha256').update(body).digest('hex');

/** Whether the step is still in its build phase: no review was written and none is under way. */
function building(id) {
  const { current } = JSON.parse(read('autobuild/state.json') || '{}');
  return !existsSync(at(reviewOf(id))) && !(current?.id === id && current?.phase === 'review');
}

// ---------- whose paths ----------

/** What each step may change, as the briefs say under "Owns". A step cut out of another (TUP1S05a) has the paths of that one. */
const OWNS = {
  TUP1S01: [/^packages\/config\/src\/personal\/lists\.ts$/, /^packages\/config\/src\/index\.ts$/, /^packages\/(config|blocks)\/test\/personal-lists\.test\.ts$/],
  TUP1S02: [/^packages\/config\/src\/personal\/(layout|places|apply)\.ts$/, /^packages\/config\/src\/index\.ts$/, /^packages\/config\/test\/personal-apply\.test\.ts$/, /^packages\/config\/test\/personal-support\.ts$/],
  TUP1S03: [/^packages\/config\/src\/personal\/(layout|places|apply|ops|stay)\.ts$/, /^packages\/config\/src\/index\.ts$/, /^packages\/config\/test\/personal-(ops\.test|apply\.test|support)\.ts$/],
  TUP1S04: [/^packages\/config\/test\/personal-((never-widens|follows|lists|apply|ops)\.test|gen|support)\.ts$/, /^packages\/config\/src\/personal\//],
  TUP1S05: [
    /^packages\/db\/migrations\/tenant\/4710_personal_layouts\.sql$/, /^packages\/db\/src\/(personal|tenant-tables|schema\/tenant)\.ts$/,
    /^packages\/db\/test\/(personal-layouts-table\.test|personal-users-table\.test|tenant-tables\.test|tenant-rows)\.ts$/, /^packages\/db\/test\/client-role\.extras\.json$/,
    /^packages\/server\/src\/personal\/(layouts|keep|load|parts\/layout)\.ts$/, /^packages\/server\/test\/personal\/(layout-part\.test|sweep\.test|load\.test|support)\.ts$/,
    /^packages\/server\/test\/isolation\/world\.ts$/, /^packages\/server-admin\/src\/(restore\/versions|lifecycle\/export)\.ts$/,
    /^packages\/server-admin\/test\/restore\/(swap-support|record-version\.test)\.ts$/, /^packages\/server-admin\/test\/export-delete\/(export-delete|personal-layer)\.test\.ts$/,
    // The clause of `keep` in the contract, recorded with `pnpm contract:record`.
    /^docs\/contracts\/configuration\.md$/, /^tools\/contract-frozen\.json$/,
  ],
  TUP1S06: [
    /^packages\/api-contract\/src\/contract\/(personal\/(index|layout)|index)\.ts$/, /^packages\/api-contract\/src\/(schemas\/personal|index)\.ts$/,
    /^packages\/server\/src\/procedures\/(personal\/(index|layout)|index)\.ts$/, /^packages\/server\/src\/personal\/(layout-change|layouts)\.ts$/,
    /^packages\/server\/src\/assistant\/(card|rules\/personal|rules\/index)\.ts$/, /^packages\/server\/src\/assistant\/locales\/en\.json$/, /^packages\/i18n\/locales\/(en|ar-XB)\.json$/,
    /^packages\/server\/test\/personal\/(rows\/(TUP1|types)|layout\.test|matrix\.test|support)\.ts$/, /^packages\/server\/test\/isolation-inputs\/personal\.ts$/,
    /^packages\/server\/test\/assistant\/(rules|card)\.test\.ts$/, /^tools\/checks\/assistant-actions\.mjs$/, /^docs\/(ARCHITECTURE|HOWTO)\.md$/,
  ],
  TUP1S06a: [
    /^packages\/api-contract\/src\/contract\/personal\/(index|admin)\.ts$/, /^packages\/api-contract\/src\/schemas\/personal\.ts$/,
    /^packages\/server\/src\/procedures\/personal\/(index|admin)\.ts$/, /^packages\/server\/src\/personal\/(layouts|makers)\.ts$/,
    /^packages\/server\/src\/assistant\/(card|rules\/personal)\.ts$/, /^packages\/server\/src\/assistant\/locales\/en\.json$/, /^packages\/i18n\/locales\/(en|ar-XB)\.json$/,
    /^packages\/server\/test\/personal\/(rows\/TUP1|admin-reset\.test|support)\.ts$/, /^packages\/server\/test\/isolation-inputs\/personal\.ts$/,
    /^packages\/server\/test\/assistant\/(rules|card)\.test\.ts$/, /^tools\/checks\/personal-tables\.mjs$/, /^tools\/checks\/test\/personal-tables\.test\.ts$/, /^docs\/ARCHITECTURE\.md$/,
  ],
  TUP1S07: [
    /^packages\/runtime\/src\/personal\//, /^packages\/runtime\/src\/(AppRuntime\.tsx|index\.ts)$/, /^packages\/runtime\/src\/nav\/(RuntimeShell\.tsx|menu\.ts|prefetch\.ts)$/, /^packages\/runtime\/test\/nav\//,
    /^packages\/runtime\/src\/render\/(context|PageView|DrawerHost|ModalHost)\.tsx$/, /^packages\/runtime\/test\/personal\//, /^packages\/runtime\/test\/render\/helpers\.tsx$/,
    /^apps\/client\/src\/(views\/shell\.tsx|page-data\.ts)$/, /^apps\/client\/test\/personal-layout\.test\.tsx$/, /^apps\/client\/test\/personal-answer\.json$/, /^packages\/server\/test\/personal\/layout-feed\.test\.ts$/,
  ],
  TUP1S08: [/^packages\/server\/test\/personal\/layout-path\.test\.ts$/, /^tools\/kpi\/personal\/(kup4|kup5)\.mjs$/, /^tools\/kpi\/personal\/(api-child|layout-child)\.ts$/, /^tools\/kpi\/test\/personal(-measures)?\.test\.ts$/,
    // What a missed measure may make faster.
    /^packages\/server\/src\/personal\/(load|layouts|keep|parts\/layout)\.ts$/, /^packages\/config\/src\/personal\/(lists|places|apply|ops|stay)\.ts$/],
  TUP1S09: [/^packages\/server\/test\/personal\/layout-attacks\.test\.ts$/, /^docs\/THREAT_MODEL\.md$/, /^autobuild\/(FINDINGS|FABLE_OWED)\.md$/],
  TUP1S10: [/^docs\/(ARCHITECTURE|HOWTO|HUMAN_TODO)\.md$/, /^autobuild\/(UI_DEFERRED|FINDINGS)\.md$/],
  TUP1S11: [/^packages\/server\/src\/auth\/instance\.ts$/, /^packages\/server\/src\/personal\//, /^packages\/server-admin\/src\/auth\/tenant-restore\.ts$/, /^packages\/server\/test\/personal\/return\.test\.ts$/, /^docs\/(ARCHITECTURE|THREAT_MODEL)\.md$/, /^autobuild\/FINDINGS\.md$/],
  TUP1S12: [/^packages\/server\/(src|test)\/personal\//, /^docs\/(ARCHITECTURE|HOWTO)\.md$/],
};
/** The independent review repairs what it finds, in any path of the track. */
OWNS.TUP1S09.push(...Object.entries(OWNS).filter(([id]) => id < 'TUP1S09').flatMap(([, list]) => list));
// The step that joins the track with TUP3 repairs what the merge left, in any path of the track.
OWNS.TUP1S12.push(...OWNS.TUP1S09);
/** Written by every step, by the orchestrator or by a measurement. */
const ALWAYS = [/^docs\/(DECISIONS|KPI_LOG)\.md$/, /^docs\/acceptance\//, /^autobuild\/(reports|failed|steps|archive|specs)\//, /^autobuild\/(state|kpi|plan)\.json$/, /^autobuild\/(SPEC|PLAN_REVIEW)\.md$/];
/** No reason in a report opens these. */
const NEVER = [
  [/^(e2e|templates|\.github)\//, 'the track adds no browser test, no template and no workflow'],
  [/^packages\/[^/]+\/test\/contract\//, 'no frozen test changes; a change the work needs is reported, not made'],
  [/^docs\/(contracts\/(?!configuration\.md$)|design\/|plan\/)|^docs\/(REQUIREMENTS|SPEC|OPEN_QUESTIONS)\.md$/, 'contracts, designs, the plan and the owner documents do not change'],
  [/^tools\/(accept|perf|rehearse)\/|^tools\/verify\.mjs$|^tools\/checks\/(lib|run|frozen|e2e-gate)\.mjs$/, 'no limit, floor or gate is changed'],
  [/(^|\/)(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|biome\.json|vitest\.config\.ts|playwright[^/]*\.config\.ts)$/, 'no dependency and no test setting is changed'],
  [/^packages\/db\/online\/|^packages\/db\/migrations\/(?!tenant\/4710_)/, 'the one migration of the track is 4710'],
  [/^autobuild\/(RULES|PLANNING|ORCHESTRATOR|CHAIN|CHAIN_[A-Z]|COORDINATION)\.md$|^autobuild\/(ab|tracks|coord)\.mjs$|^CLAUDE\.md$|^\.claude\//, "the build tooling is not the track's"],
];
/** An assertion or a title of an existing test that a step changes on purpose, with the reason in its brief. */
const CHANGED_ON_PURPOSE = [
  ['packages/db/test/tenant-tables.test.ts', /^it\('has \d+ restore, |^expect\(of\('restore'\)\)\.toHaveLength\(\d+\);$/],
  ['packages/server/test/personal/load.test.ts', /keep/],
  // The three rows of class `write` this track added (TUP1-F3): these two old counts and no other line.
  ['packages/server/test/assistant/run.test.ts', /^expect\(writes\)\.toHaveLength\(9\);$|^expect\(uncovered\)\.toHaveLength\(7\);$/],
  // Where the tests of TUP1 and TUP3 meet (TUP1S12.md, point 1): these lines and no other.
  ['packages/server/test/assistant/rules.test.ts', /^it\('of the personal layer are found by none|^expect\(\[\.\.\.wordsOf\('personal'\)\]|^expect\(wordsOf\('personal'\)|^expect\(titles\)\.toHaveLength\(4\);$/],
  ['apps/client/test/personal-layout.test.tsx', /^expect\(menu\(\)\)\.toEqual\(ROLE_MENU\);$/],
  ['packages/db/test/personal-users-table.test.ts', /^it\('personal_users two parts: |^expect\(.*(gone|swept)/],
];
/** Only lines are added here, whoever writes. */
const APPEND_ONLY = ['docs/DECISIONS.md', 'docs/KPI_LOG.md', 'autobuild/FINDINGS.md', 'autobuild/FABLE_OWED.md'];
const TESTS = ['packages/*/test/*', 'apps/*/test/*', 'apps/*/src/*.test.ts', 'apps/*/src/*.test.tsx', 'tools/*/test/*'];

const untracked = (...paths) => names(git('ls-files', '--others', '--exclude-standard', '-z', '--', ...paths));
/** The added and removed lines of `paths`: of the working tree, or of the track's own commits too. */
function changed(track, ...paths) {
  const log = track ? git('log', '--first-parent', '--no-merges', '--format=', '--no-renames', '-p', '-U0', `${START}..HEAD`, '--', ...paths) : '';
  const out = { added: [], removed: [] };
  let file = '';
  let hunk = false;
  for (const l of `${log}\n${git('diff', '-U0', '--no-renames', 'HEAD', '--', ...paths)}`.split('\n')) {
    if (l.startsWith('diff --git ')) [file, hunk] = [l.slice(l.lastIndexOf(' b/') + 3), false];
    else if (l.startsWith('@@')) hunk = true;
    else if (hunk && l.startsWith('+')) out.added.push([file, l.slice(1).trim()]);
    else if (hunk && l.startsWith('-')) out.removed.push([file, l.slice(1).trim()]);
  }
  for (const p of untracked(...paths)) out.added.push(...read(p).split('\n').map((l) => [p, l.trim()]));
  return out;
}

function surface() {
  const track = args[0] === 'track';
  const id = track ? null : stepArg(args[0]);
  const list = track ? Object.values(OWNS).flat() : (OWNS[id] ?? OWNS[id.slice(0, 7)]);
  if (!list) stop(`${id} has no paths in OWNS of this file`);
  const own = track ? names(git('log', '--first-parent', '--no-merges', '--format=', '--no-renames', '--name-only', '-z', `${START}..HEAD`)) : [];
  const paths = [...new Set([...own, ...names(git('diff', '--name-only', '--no-renames', '-z', 'HEAD')), ...untracked('.')])].sort();
  const said = (track ? readdirSync(at('autobuild/reports')).filter((f) => f.startsWith('TUP1S')).map((f) => `autobuild/reports/${f}`) : [reportOf(id), reviewOf(id)])
    .flatMap((f) => read(f).split('\n'))
    .filter((l) => l.startsWith('Also changed: '));
  for (const p of paths) {
    const no = NEVER.find(([re]) => re.test(p));
    if (no) fail(`${p}: ${no[1]}`);
    else if (![...list, ...ALWAYS].some((re) => re.test(p)) && !said.some((l) => l.startsWith(`Also changed: ${p}: `) && l.length > p.length + 40)) {
      fail(`${p}: not a path of ${id ?? 'the track'}; take the change back, or say why it is needed on a line "Also changed: ${p}: <why>" of the report`);
    }
    if (!existsSync(at(p)) && !p.startsWith('autobuild/') && run('git', ['cat-file', '-e', `${track ? START : 'HEAD'}:${p}`]).status === 0) fail(`${p} was deleted`);
  }
  const tests = changed(track, ...TESTS);
  const kept = new Set(tests.added.map(([, l]) => l));
  for (const [p, l] of tests.added) if (/\b(it|describe|test)\.(skip|only|todo|fails|skipIf|runIf)\b|\bretry:/.test(l)) fail(`${p}: a test is skipped or retried: ${l.slice(0, 100)}`);
  for (const [p, l] of tests.removed) {
    // A line that a step of this track wrote itself is its own to change: only what `main` has is held.
    if (!/\b(expect|it|describe|test)(\.\w+)*\(/.test(l) || kept.has(l) || CHANGED_ON_PURPOSE.some(([f, re]) => f === p && re.test(l))) continue;
    if (run('git', ['show', `${START}:${p}`]).stdout.split('\n').some((m) => m.trim() === l)) fail(`${p}: an assertion or a case of main was changed or removed: "${l.slice(0, 100)}"`);
  }
  for (const [p, l] of changed(track, ...APPEND_ONLY).removed) if (l !== '') fail(`${p}: a line was changed or removed (add a new one instead): "${l.slice(0, 90)}"`);
  for (const [p, l] of changed(track, 'packages/*/src/*', 'apps').added) if (l.includes('process.env')) fail(`${p}: a new environment read: ${l.slice(0, 100)}`);
  finish(`${paths.length} path(s) changed by ${id ?? 'the track'}, none it must not touch; no test loosened, no new environment read`);
}

// ---------- reports, reviews, cases ----------

function lines() {
  const id = stepArg(args[0]);
  const report = read(reportOf(id)).split('\n');
  for (const want of args.slice(1)) {
    const line = report.find((l) => l.startsWith(want));
    if (!line) fail(`${reportOf(id)} has no line starting "${want}" (no bullet, no bold)`);
    else if (line.slice(want.length).trim() === '') fail(`${reportOf(id)}: "${want}" says nothing on its line`);
  }
  finish(`${args.length - 1} line(s) in the report of ${id}`);
}

/** What a review's report lacks: it says what it ran, planted, followed and read. */
const lacks = (report) =>
  ['Ran:', 'Planted:', 'Callers:', 'Read:'].filter((label) => (report.split('\n').find((l) => l.startsWith(label)) ?? '').slice(label.length).trim().length < 20);

function reviewed() {
  const control = args[0] === '--control';
  const ids = (control ? args.slice(1) : args.slice(0, 1)).map(stepArg);
  if (ids.length === 0) stop('usage: reviewed <step id>, or reviewed --control <step id>...');
  if (!control && building(ids[0])) return finish(`${ids[0]} has no review yet (its build phase)`);
  const state = JSON.parse(read('autobuild/state.json') || '{}');
  for (const id of ids) {
    if (control && state.steps?.[id]?.review === 'dropped') fail(`${id}: its review was dropped after three tries (autobuild/state.json)`);
    if (read(reviewOf(id)).trim() === '') fail(`${reviewOf(id)} is missing or empty`);
    else for (const label of lacks(read(reviewOf(id)))) fail(`${reviewOf(id)}: no line starting "${label}" that says something: a review that ran nothing is no review`);
  }
  finish(`${ids.join(' ')} reviewed by an agent that ran tests, planted faults and followed the callers`);
}

/** Runs a test file: its cases, and what is wrong with them. `<name>=<n>`: "<name> 1: .." to "<name> <n>: .."; `<name>:=<n>`: at least n that start so. */
function casesOf(file, wanted) {
  mkdirSync(at('.tmp'), { recursive: true });
  const out = `.tmp/tup1-cases-${process.pid}.json`;
  const r = run('pnpm', ['exec', 'vitest', 'run', file, '--reporter=json', `--outputFile=${out}`], { env: { ...process.env, ERP_CONTRACT: '1' } });
  if (!existsSync(at(out))) stop(`no report from vitest:\n${(r.stdout + r.stderr).slice(-2000)}`);
  const all = (JSON.parse(read(out)).testResults ?? []).flatMap((f) => f.assertionResults ?? []);
  rmSync(at(out), { force: true });
  const wrong = all.filter((a) => a.status !== 'passed').map((a) => `${a.status}: ${a.title}`);
  if (all.length === 0 || r.status !== 0) wrong.push(`vitest exited ${r.status} with ${all.length} case(s)`);
  const passed = (start) => all.filter((a) => a.status === 'passed' && a.title.startsWith(start)).length;
  for (const w of wanted) {
    const [name, n] = [w.slice(0, w.lastIndexOf('=')), Number(w.slice(w.lastIndexOf('=') + 1))];
    if (name.endsWith(':')) {
      if (passed(name) < n) wrong.push(`${passed(name)} passing case(s) "${name} ..", want ${n}`);
    } else for (let i = 1; i <= n; i++) if (passed(`${name} ${i}: `) === 0) wrong.push(`no passing case "${name} ${i}: ..."`);
  }
  return { all, wrong };
}

function cases() {
  const [file, ...wanted] = args;
  if (!file || wanted.length === 0 || wanted.some((w) => !/^.+=\d+$/.test(w))) stop('usage: cases <test file> <name>=<n>...');
  const { all, wrong } = casesOf(file, wanted);
  for (const w of wrong) fail(w);
  finish(`${all.length} cases of ${file} passed; ${wanted.join(', ')}`);
}

// ---------- the shell ----------

const BEFORE = 'autobuild/reports/TUP1.shell.json';
/** The commit the shell is compared with: where the track starts, or the `main` it merged last. */
function baseCommit() {
  const merged = git('log', '--first-parent', '--merges', '--format=%P', `${START}..HEAD`).split('\n')[0];
  return merged ? merged.split(' ')[1] : git('rev-parse', START).trim();
}
/** The size `pnpm bundle:report` writes for a checkout; the command exits 1 for what must never be in the shell. */
function shellKbOf(dir) {
  const r = run('pnpm', ['bundle:report'], { cwd: dir });
  const file = join(dir, 'apps/client/dist/bundle-report.json');
  if (r.status !== 0 || !existsSync(file)) stop(`pnpm bundle:report failed in ${dir}:\n${(r.stdout + r.stderr).slice(-1500)}`);
  return JSON.parse(readFileSync(file, 'utf8')).shellKb;
}

function shell() {
  const commit = baseCommit();
  let before = JSON.parse(read(BEFORE) || '{}');
  if (before.commit !== commit) {
    const dir = '.tmp/tup1-shell';
    rmSync(at(dir), { recursive: true, force: true });
    mkdirSync(at('.tmp'), { recursive: true });
    git('clone', '-q', '--shared', '--no-checkout', '.', dir);
    const made = [['git', ['checkout', '-q', commit]], ['pnpm', ['install', '--frozen-lockfile', '--prefer-offline']]].map(([bin, a]) => run(bin, a, { cwd: at(dir) }));
    const broken = made.find((r) => r.status !== 0);
    if (broken) stop(`no checkout of ${commit} to compare with:\n${(broken.stdout + broken.stderr).slice(-1500)}`);
    before = { commit, shellKb: shellKbOf(at(dir)) };
    rmSync(at(dir), { recursive: true, force: true });
    writeFileSync(at(BEFORE), `${JSON.stringify(before)}\n`);
  }
  const now = shellKbOf(root);
  if (now - before.shellKb > 2) fail(`the shell grew by ${(now - before.shellKb).toFixed(2)} kB gzip since ${commit.slice(0, 10)}; at most 2 kB`);
  finish(`the shell went from ${before.shellKb} kB (${commit.slice(0, 10)}) to ${now} kB gzip`);
}

// ---------- the whole run ----------

/** What the whole run does not judge and what the measurements write. */
const NOT_SOURCE = [/^\.tmp/, /^autobuild\//, /^docs\/(KPI_LOG|DECISIONS)\.md$/, /^docs\/acceptance\//];
/** One hash of every source file: of the working tree, committed or not, or of a commit. Links are left out. */
function treeHash(commit = null, skip = NOT_SOURCE) {
  const source = (p) => !skip.some((re) => re.test(p));
  let blobs;
  if (commit) blobs = names(git('ls-tree', '-r', '-z', commit)).flatMap((l) => (l.startsWith('120000') ? [] : [[l.split('\t')[1], l.split('\t')[0].split(' ')[2]]])).filter(([p]) => source(p));
  else {
    const links = new Set(names(git('ls-files', '-s', '-z')).filter((l) => l.startsWith('120000')).map((l) => l.split('\t')[1]));
    const paths = [...new Set(names(git('ls-files', '-z', '--cached', '--others', '--exclude-standard')))].filter((p) => source(p) && !links.has(p) && existsSync(at(p)));
    const r = run('git', ['hash-object', '--stdin-paths'], { input: `${paths.join('\n')}\n` });
    if (r.status !== 0) stop(`git hash-object failed: ${r.stderr}`);
    const ids = r.stdout.trim().split('\n');
    blobs = paths.map((p, i) => [p, ids[i]]);
  }
  return sha(blobs.map(([p, id]) => `${p}\0${id}\n`).sort().join('')).slice(0, 16);
}

/**
 * The groups of steps that share one whole run, by the step that closes them. `commits`: the subjects of the group's own
 * commits; a repair of the group is a commit of the same form (TUP1S06b: ..). `local`: what stands in for GitHub's run.
 */
const VERIFY = ['Verify', 'pnpm verify'];
const GROUPS = {
  TUP1S01: { of: 'TUP1S01', commits: /^TUP1S01[a-z]?: /, local: [VERIFY] },
  TUP1S02: { of: 'TUP1S02', commits: /^TUP1S02[a-z]?: /, local: [VERIFY] },
  TUP1S03: { of: 'TUP1S03', commits: /^TUP1S03[a-z]?: /, local: [VERIFY] },
  TUP1S05: { of: 'TUP1S04 and TUP1S05', commits: /^TUP1S0[45][a-z]?: /, local: [VERIFY] },
  // Steps that stand on each other, one run on the last commit that holds them (board order 1214).
  TUP1S08: { of: 'TUP1S06, TUP1S06a, TUP1S07 and TUP1S08', commits: /^TUP1S0[678][a-z]?: /, local: [VERIFY] },
  TUP1S10: { of: 'the whole track on the merged main', commits: /^TUP1S10[a-z]?: /, local: [VERIFY, ['E2E', 'pnpm accept:run --only test:e2e --strict']], last: true },
  // Two steps asked for after the acceptance; the head that is merged is the one after TUP1S12.
  TUP1S12: { of: 'the whole track on main with TUP3', commits: /^TUP1S1[12][a-z]?: /, local: [VERIFY, ['E2E', 'pnpm accept:run --only test:e2e --strict']], last: true },
};
const groupOf = (id) => GROUPS[id] ?? stop(`"${id}" closes no group; these do: ${Object.keys(GROUPS).join(', ')}`);
const verifyOf = (id) => `autobuild/reports/${id}.verify.md`;
const DONE = (label) => new RegExp(`^${label}: exit 0 in \\d+ s$`);
const REPO = 'Abdes77/System_infra';

/** The first-parent commits from the one that closed the group to HEAD, newest first; the last one closed it. */
function commitsOf(id) {
  const { of, commits, last } = groupOf(id);
  const { steps = {}, current } = JSON.parse(read('autobuild/state.json') || '{}');
  const closed = steps[id]?.status === 'done' || (last && current?.id === id && current?.phase === 'review');
  if (!closed) stop(`${id} is not ${last ? 'built' : 'closed'} yet (autobuild/state.json), so there is no commit that holds ${of}`);
  const all = git('log', '--first-parent', '--format=%H %s', `${START}..HEAD`).split('\n').filter(Boolean).map((l) => [l.slice(0, 40), l.slice(41)]);
  const closing = all.findIndex(([, subject]) => commits.test(subject));
  return closing < 0 ? stop(`no commit of ${of} since ${START}`) : all.slice(0, closing + 1).map(([commit]) => commit);
}

/** The jobs of .github/workflows/ci.yml, as that commit has it, that a pull request runs: a job with shards once for each. */
function wantedJobs(commit) {
  const jobs = git('show', `${commit}:.github/workflows/ci.yml`).split(/^jobs:$/m)[1]?.split(/^(?= {2}[\w-]+:$)/m) ?? [];
  const wanted = jobs.flatMap((text) => {
    const name = /^ {2}([\w-]+):$/m.exec(text)?.[1];
    if (!name || /^ {4}if: .*github\.ref == 'refs\/heads\/main'/m.test(text)) return []; // migrate, deploy: main only
    const shards = /^ {8}shard: \[([\d, ]+)\]$/m.exec(text)?.[1].split(',').map((n) => n.trim());
    return shards ? shards.map((n) => `${name} (${n})`) : [name];
  });
  for (const name of ['static', 'tests (1)', 'verify', 'browser (1)', 'second-factor', 'e2e']) if (!wanted.includes(name)) stop(`.github/workflows/ci.yml has another form than this helper reads: no job "${name}"`);
  return wanted;
}

/** The newest run of each job GitHub ran for the commit; null when GitHub does not know the commit. */
function jobsOf(commit) {
  const newest = new Map();
  for (let page = 1, seen = 0; ; page += 1) {
    const r = run('gh', ['api', `repos/${REPO}/commits/${commit}/check-runs?per_page=100&page=${page}`]);
    if (r.error) stop(`gh does not start: ${r.error.message}`);
    if (r.status !== 0) return /HTTP 4(04|22)/.test(r.stderr) ? null : stop(`GitHub did not answer: ${r.stderr.trim()}`);
    const { total_count: total, check_runs: runs } = JSON.parse(r.stdout);
    for (const j of runs) if (j.app?.slug === 'github-actions' && !(newest.get(j.name)?.id > j.id)) newest.set(j.name, j);
    seen += runs.length;
    if (runs.length === 0 || seen >= total) return newest;
  }
}

/** Reads GitHub's run of the newest commit that holds the group and has one, and writes what it read. Exit 0 only when all is green. */
function remote() {
  const [id] = args;
  const { of } = groupOf(id);
  let found;
  for (const commit of commitsOf(id)) {
    const wanted = wantedJobs(commit);
    const jobs = jobsOf(commit);
    if (!jobs || !wanted.some((name) => jobs.has(name))) continue;
    found = { commit, wanted, jobs };
    break;
  }
  if (!found) stop(`GitHub ran nothing for a commit that holds ${of}: push it and open the track's draft pull request (autobuild/steps/TRACK_SESSION.md)`);
  const { commit, wanted, jobs } = found;
  const open = wanted.filter((name) => jobs.get(name)?.status !== 'completed');
  if (open.length > 0) stop(`GitHub's run of ${commit.slice(0, 10)} has not ended (${open.join(', ')}); nothing was written`);
  const said = wanted.map((name) => {
    const { conclusion, completed_at: when, details_url: url } = jobs.get(name);
    return `Job: ${name}: ${conclusion} at ${when}${conclusion === 'success' ? '' : ` ${url}`}`;
  });
  const green = said.every((l) => /: success at \S+$/.test(l));
  writeFileSync(at(verifyOf(id)), [`# Whole run of ${of}`, '', `Commit: ${commit}`, ...said, green ? 'Ended: all green' : 'Ended: not green', ''].join('\n'));
  console.log(read(verifyOf(id)));
  process.exit(green ? 0 : 1);
}

/** Runs the commands one after the other and writes `file` as it goes; what exited 0 on the same tree is not repeated. */
function runAll({ file, head, list, skip }) {
  const pid = `.tmp/${file.split('/').pop()}.pid`;
  const old = read(pid).trim();
  if (old !== '' && existsSync(`/proc/${old}/cmdline`) && readFileSync(`/proc/${old}/cmdline`, 'utf8').includes('tup1-checks')) stop(`it is under way already (process ${old})`);
  mkdirSync(at('.tmp'), { recursive: true });
  writeFileSync(at(pid), String(process.pid));
  const tree = treeHash(null, skip);
  const before = read(file).split('\n');
  const good = before.includes(`Tree: ${tree}`) ? before.filter((l) => list.some(([label]) => DONE(label).test(l))) : [];
  const said = [];
  const write = (last) => writeFileSync(at(file), [`# ${head}`, '', `Tree: ${tree}`, ...said, last, ''].join('\n'));
  let code = 0;
  for (const [label, command] of list) {
    const had = good.find((l) => DONE(label).test(l));
    if (had) {
      said.push(had);
      continue;
    }
    write(`Running: ${command}`);
    const from = Date.now();
    const log = `.tmp/tup1-${label.toLowerCase()}.log`;
    // By file, not by pipe: the output of a whole run is long.
    const status = run('bash', ['-c', `${command} > ${log} 2>&1`]).status ?? 1;
    said.push(`${label}: exit ${status} in ${Math.round((Date.now() - from) / 1000)} s`);
    if (status === 0) continue;
    code = 1;
    said.push(`  (${command}; the end of ${log} says why)`);
    if (label === 'Verify') break;
  }
  if (treeHash(null, skip) !== tree) {
    code = 1;
    said.push('Source files changed during the run: it counts for nothing.');
  }
  write(code === 0 ? 'Ended: all green' : 'Ended: not green');
  rmSync(at(pid), { force: true });
  console.log(read(file));
  process.exit(code);
}

/** The local stand-in for GitHub's run. */
function verify() {
  const [id] = args;
  const { of, local } = groupOf(id);
  runAll({ file: verifyOf(id), head: `Whole run of ${of}`, list: local, skip: NOT_SOURCE });
}

/** The check of the gate: the proof is there, green, and of code that holds the group. It starts nothing and waits for nothing. */
function whole() {
  const [id, asking] = args;
  const { of, local, last } = groupOf(id);
  if (building(stepArg(asking))) return finish(`${asking} is not reviewed yet: its last gate asks for the whole run of ${of}`);
  const todo = 'the track session gets it as autobuild/steps/TRACK_SESSION.md says, before it calls this gate';
  const text = read(verifyOf(id)).split('\n');
  if (text.join('') === '') stop(`the proof of the whole run of ${of} is missing (${verifyOf(id)}): ${todo}`);
  const red = text.filter((l) => /^Job: /.test(l) && !/: success at \S+$/.test(l)).concat(text.filter((l) => /: exit [1-9]\d* in \d+ s$/.test(l)));
  if (red.length > 0 || !text.includes('Ended: all green')) stop(`the whole run of ${of} is not green. Repair the cause with a case, name each path outside this step on a line "Also changed:":\n  ${red.join('\n  ') || 'it did not end'}`);
  const commit = text.find((l) => l.startsWith('Commit: '))?.slice(8);
  const commits = commitsOf(id);
  if (commit) {
    if (!commits.includes(commit)) stop(`${verifyOf(id)} is of commit ${commit.slice(0, 10)}, which does not hold ${of} as it is now: ${todo}`);
    for (const name of wantedJobs(commit)) if (!text.some((l) => l.startsWith(`Job: ${name}: success at `))) fail(`${verifyOf(id)} has no green job "${name}"`);
    // The last group is judged on what will be merged: beside that commit only documents may differ, which the gate checks itself.
    const later = last ? [...names(git('diff', '--name-only', '--no-renames', '-z', commit)), ...untracked('.')].filter((p) => !/^(docs|autobuild)\//.test(p)) : [];
    if (later.length > 0) fail(`changed since the run of ${commit.slice(0, 10)}: ${later.slice(0, 5).join(', ')}: ${todo}`);
  } else {
    const tree = text.find((l) => l.startsWith('Tree: '))?.slice(6);
    if (tree !== treeHash() && (last || !commits.some((c) => treeHash(c) === tree))) fail(`${verifyOf(id)} is of another source tree: ${todo}`);
    for (const [label] of local) if (!text.some((l) => DONE(label).test(l))) fail(`${verifyOf(id)}: no line "${label}: exit 0 in <n> s"`);
  }
  finish(`the whole run of ${of} is green (${commit ? `GitHub, ${commit.slice(0, 10)}` : 'on this machine'})`);
}

// ---------- the measures of the acceptance ----------

const MATRIX = ['matrix other tenant:=1', 'matrix colleague:=1', 'matrix support session:=2', 'matrix preview:=3', 'matrix part off:=4', 'matrix offFor:=2', 'matrix stop:=4', 'matrix coverage:=5'];
/** The KPIs that are test files: what the file must hold, and the reading its passing gives. */
const PROOFS = {
  KUP1: { file: 'packages/config/test/personal-never-widens.test.ts', wanted: ['never wider=6'], value: 0, target: '10,000 generated apps, roles and layers: 0 members too many, 0 blocks that fail their schema, 0 exceptions', detail: '0 of 10,000 generated cases' },
  KUP3: { file: 'packages/server/test/personal/matrix.test.ts', wanted: MATRIX, value: 100, target: '100 % refused as designed, every procedure of the group personal', detail: 'every procedure of the group in each case of the matrix' },
  KUP9: { file: 'packages/config/test/personal-follows.test.ts', wanted: ['follows=5'], value: 100, target: '5,000 generated pairs: new things visible, nothing hidden back, the order of the user kept', detail: '5,000 of 5,000 generated pairs' },
};
/** Runs the test file of a KPI and records what it says, as tools/kpi/personal.mjs records its own. */
async function reading() {
  const { sourcesHash } = await import(at('tools/kpi/personal.mjs'));
  const { writeReading } = await import(at('tools/kpi/lib.mjs'));
  const { logRow, stepTag } = await import(at('tools/kpi/k3.mjs'));
  const { readingRow } = await import(at('tools/kpi/sites.mjs'));
  for (const id of args) {
    const { file, wanted, value, target, detail: what } = PROOFS[id] ?? stop(`no KPI that is a test file: ${id}`);
    const { all, wrong } = casesOf(file, wanted);
    const pass = wrong.length === 0;
    const detail = `${pass ? what : wrong[0]}; ${all.length} cases of ${file}; sources ${sourcesHash()}`;
    writeReading(id, { value: pass ? value : wrong.length, target, pass, detail });
    logRow(root, readingRow(new Date().toISOString().slice(0, 10), stepTag(root), id, { pass, reading: detail, detail: target }));
    for (const w of wrong) fail(`${id}: ${w}`);
  }
  finish(`${args.join(', ')} recorded`);
}

const MEASURES = {
  file: 'autobuild/reports/TUP1S12.measures.md',
  head: 'The measures of the acceptance',
  // Documents are not measured, so a correction of their text does not ask for the measures again.
  skip: [...NOT_SOURCE, /^docs\//],
  list: [
    ['Proofs', 'node autobuild/steps/tup1-checks.mjs reading KUP1 KUP3 KUP9'],
    ['KUP4-KUP5', 'node tools/kpi/personal.mjs --only KUP4,KUP5 --gate'],
    ['K1', 'pnpm kpi:k1 --gate'],
    ['K2', 'pnpm kpi:k2 --gate'],
    ['K3', 'pnpm kpi:k3 --gate'],
    ['K5', 'pnpm kpi:k5 --gate'],
    ['K6', 'pnpm kpi:k6 --gate'],
    ['Shell', 'node autobuild/steps/tup1-checks.mjs shell'],
    ['Restore', 'pnpm rehearse:restore'],
  ],
};
const measure = () => runAll(MEASURES);
function measured() {
  if (building('TUP1S12')) return finish('TUP1S12 is not reviewed yet: the measures come after its review');
  const text = read(MEASURES.file).split('\n');
  const todo = 'the track session runs them as autobuild/steps/TRACK_SESSION.md says, before it calls this gate';
  if (text.join('') === '') stop(`${MEASURES.file} is missing: ${todo}`);
  if (!text.includes(`Tree: ${treeHash(null, MEASURES.skip)}`)) stop(`${MEASURES.file} is of another source tree: ${todo}`);
  for (const [label, command] of MEASURES.list) if (!text.some((l) => DONE(label).test(l))) fail(`${label} is not met (${command}). Repair the cause with a case, name each path outside this step on a line "Also changed:"`);
  if (!text.includes('Ended: all green')) fail(`${MEASURES.file}: the run did not end green`);
  finish(`${MEASURES.list.map(([label]) => label).join(', ')} met on this source tree`);
}

// ---------- readings and documents ----------

/** The hash tools/kpi/personal.mjs puts into the readings of the personal layer, asked of that file. */
async function readings() {
  const id = /^TUP1S/.test(args[0] ?? '') ? stepArg(args.shift()) : null;
  if (args.length === 0) stop('usage: readings [<step id>] <KPI id>...');
  if (id && building(id)) return finish(`${id} is not reviewed yet: the measures come after its review`);
  const { sourcesHash } = await import(at('tools/kpi/personal.mjs'));
  const all = JSON.parse(read('autobuild/kpi.json') || '{}');
  const want = `sources ${sourcesHash()}`;
  for (const id of args) {
    const reading = JSON.stringify(all[id] ?? null);
    if (all[id]?.pass !== true) fail(`${id}: no passing reading in autobuild/kpi.json (${reading.slice(0, 160)})`);
    else if (id.startsWith('KUP') && !reading.includes(want)) fail(`${id}: its reading is not of the sources as they are now ("${want}"): measure again`);
  }
  finish(`${args.join(', ')} pass`);
}

function owed() {
  const row = read('autobuild/FABLE_OWED.md').split('\n').find((l) => l.startsWith('| TUP1 | TUP1S09 '));
  if (!row) fail('autobuild/FABLE_OWED.md has no row "| TUP1 | TUP1S09 (review) | ... |"');
  else if (!row.includes("--grep '^TUP1")) fail("the row of TUP1S09 does not name the commits (git log --oneline --grep '^TUP1S')");
  finish('the independent review stands in autobuild/FABLE_OWED.md');
}

function docs() {
  const holds = (path, head, words) => {
    const all = read(path).split('\n');
    const from = all.findIndex((l) => l.startsWith(head));
    const level = /^#*/.exec(head)[0].length;
    const to = all.findIndex((l, i) => i > from && /^#+ /.test(l) && /^#+/.exec(l)[0].length <= level);
    const text = from < 0 ? '' : all.slice(from, to < 0 ? undefined : to).join('\n');
    if (text === '') fail(`${path} has no section "${head}"`);
    for (const w of words) if (text !== '' && !text.includes(w)) fail(`${path} "${head}" lacks "${w}"`);
  };
  holds('docs/ARCHITECTURE.md', '## Order and hiding over the role', [
    'tenant.personal_layouts', 'PERSONAL_LISTS', 'applyPersonalNav', 'applyPersonalPage', 'applyPersonalOps', 'reconcileLayout', 'personal.layout.change',
    'personal.layout.undo', 'personal.layout.reset', 'personal.admin.reset', 'personalRoot', 'openablePages', 'markPersonal', 'gone_since', 'keepVisible',
  ]);
  if (/resetUser.*nobody yet/.test(read('docs/ARCHITECTURE.md') + read('packages/server/src/personal/makers.ts'))) fail('a table still says that nobody uses resetUser');
  if (!read('docs/DECISIONS.md').split('\n').some((l) => l.startsWith('- TUP1S'))) fail('docs/DECISIONS.md has no line "- TUP1S.."');
  const rows = read('autobuild/UI_DEFERRED.md').split('\n').filter((l) => l.startsWith('| TUP1 |'));
  if (rows.length !== 2) fail(`autobuild/UI_DEFERRED.md has ${rows.length} rows of TUP1, want the two it had, brought up to date`);
  for (const w of ['personal.layout.change', 'personal.admin.reset', 'entries of modules', 'home page']) if (!rows.some((r) => r.includes(w))) fail(`autobuild/UI_DEFERRED.md: no row of TUP1 names "${w}"`);
  if (!/^- TUP5-F6, .*(REPAIRED|repaired).*TUP1/m.test(read('autobuild/FINDINGS.md'))) fail('autobuild/FINDINGS.md has no new line "- TUP5-F6, <date> (TUP1S05; REPAIRED ...)"');
  finish('documents of TUP1');
}

const commands = { lines, surface, reviewed, cases, shell, remote, verify, whole, reading, readings, measure, measured, owed, docs };
if (!commands[cmd]) {
  console.error(`usage: node autobuild/steps/tup1-checks.mjs <${Object.keys(commands).join('|')}>`);
  process.exit(2);
}
await commands[cmd]();
