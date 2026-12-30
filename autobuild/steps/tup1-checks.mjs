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
//   node autobuild/steps/tup1-checks.mjs shell <step id>              "Shell after:" is at most 2 kB above "Shell before:" in the report
//   node autobuild/steps/tup1-checks.mjs readings [<step id>] <KPI id>...  autobuild/kpi.json holds a passing reading of each; with a step
//                                                                     id it passes before that step's review, which the measures follow
//   node autobuild/steps/tup1-checks.mjs owed                         autobuild/FABLE_OWED.md names the independent review
//   node autobuild/steps/tup1-checks.mjs docs                         the documents of the last step
//
// Of the track session, never of a builder or a reviewer:
//   node autobuild/steps/tup1-checks.mjs verify <step id>             the whole run that closes a group of steps, started detached after
//                                                                     the review; writes autobuild/reports/<step id>.verify.md as it goes,
//                                                                     and, started again on the same source tree, repeats only what is missing
//   node autobuild/steps/tup1-checks.mjs whole <step id>              (a check of the gate) passes before the review; after it that file
//                                                                     must say exit 0 on the source tree as it is; waits for a run under way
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
  TUP1S03: [/^packages\/config\/src\/personal\/(layout|places|apply|ops|stay)\.ts$/, /^packages\/config\/src\/index\.ts$/, /^packages\/config\/test\/personal-(ops|support)(\.test)?\.ts$/],
  TUP1S04: [/^packages\/config\/test\/personal-(never-widens\.test|follows\.test|gen|support)\.ts$/, /^packages\/config\/src\/personal\//],
  TUP1S05: [
    /^packages\/db\/migrations\/tenant\/4710_personal_layouts\.sql$/, /^packages\/db\/src\/(personal|tenant-tables|schema\/tenant)\.ts$/,
    /^packages\/db\/test\/(personal-layouts-table\.test|personal-users-table\.test|tenant-tables\.test|tenant-rows)\.ts$/, /^packages\/db\/test\/client-role\.extras\.json$/,
    /^packages\/server\/src\/personal\/(layouts|keep|load|parts\/layout)\.ts$/, /^packages\/server\/test\/personal\/(layout-part\.test|sweep\.test|load\.test|support)\.ts$/,
    /^packages\/server\/test\/isolation\/world\.ts$/, /^packages\/server-admin\/src\/restore\/versions\.ts$/,
    /^packages\/server-admin\/test\/restore\/(swap-support|record-version\.test)\.ts$/, /^packages\/server-admin\/test\/export-delete\/(export-delete|personal-layer)\.test\.ts$/,
  ],
  TUP1S06: [
    /^packages\/api-contract\/src\/contract\/(personal\/(index|layout|admin)|index)\.ts$/, /^packages\/api-contract\/src\/(schemas\/personal|index)\.ts$/,
    /^packages\/server\/src\/procedures\/(personal\/(index|layout|admin)|index)\.ts$/, /^packages\/server\/src\/personal\/(layout-change|layouts|makers)\.ts$/,
    /^packages\/server\/src\/assistant\/(card|rules\/personal|rules\/index)\.ts$/, /^packages\/server\/src\/assistant\/locales\/en\.json$/, /^packages\/i18n\/locales\/(en|ar-XB)\.json$/,
    /^packages\/server\/test\/personal\/(rows\/TUP1|layout\.test|admin-reset\.test|support)\.ts$/, /^packages\/server\/test\/isolation-inputs\/personal\.ts$/,
    /^packages\/server\/test\/assistant\/rules\.test\.ts$/, /^tools\/checks\/(personal-tables|assistant-actions)\.mjs$/, /^tools\/checks\/test\/personal-tables\.test\.ts$/,
    /^docs\/(ARCHITECTURE|HOWTO)\.md$/,
  ],
  TUP1S07: [
    /^packages\/runtime\/src\/personal\//, /^packages\/runtime\/src\/(AppRuntime\.tsx|index\.ts)$/, /^packages\/runtime\/src\/nav\/RuntimeShell\.tsx$/,
    /^packages\/runtime\/src\/render\/(context|PageView|DrawerHost|ModalHost)\.tsx$/, /^packages\/runtime\/test\/personal\//, /^packages\/runtime\/test\/render\/helpers\.tsx$/,
    /^apps\/client\/src\/views\/shell\.tsx$/, /^apps\/client\/test\/personal-layout\.test\.tsx$/, /^packages\/server\/test\/personal\/layout-feed\.test\.ts$/,
  ],
  TUP1S08: [/^packages\/server\/test\/personal\/layout-path\.test\.ts$/, /^tools\/kpi\/personal\/(kup4|kup5)\.mjs$/, /^tools\/kpi\/personal\/(api-child|layout-child)\.ts$/, /^tools\/kpi\/test\/personal(-measures)?\.test\.ts$/],
  TUP1S09: [/^packages\/server\/test\/personal\/layout-attacks\.test\.ts$/, /^docs\/THREAT_MODEL\.md$/, /^autobuild\/(FINDINGS|FABLE_OWED)\.md$/],
  TUP1S10: [/^docs\/(ARCHITECTURE|HOWTO|HUMAN_TODO)\.md$/, /^autobuild\/(UI_DEFERRED|FINDINGS)\.md$/],
};
/** The independent review repairs what it finds, in any path of the track. */
OWNS.TUP1S09.push(...Object.entries(OWNS).filter(([id]) => id < 'TUP1S09').flatMap(([, list]) => list));
/** Written by every step, by the orchestrator or by a measurement. */
const ALWAYS = [/^docs\/(DECISIONS|KPI_LOG)\.md$/, /^docs\/acceptance\//, /^autobuild\/(reports|failed|steps|archive|specs)\//, /^autobuild\/(state|kpi|plan)\.json$/, /^autobuild\/(SPEC|PLAN_REVIEW)\.md$/];
/** No reason in a report opens these. */
const NEVER = [
  [/^(e2e|templates|\.github)\//, 'the track adds no browser test, no template and no workflow'],
  [/^packages\/[^/]+\/test\/contract\//, 'no frozen test changes; a change the work needs is reported, not made'],
  [/^docs\/(contracts|design|plan)\/|^docs\/(REQUIREMENTS|SPEC|OPEN_QUESTIONS)\.md$/, 'contracts, designs, the plan and the owner documents do not change'],
  [/^tools\/(accept|perf|rehearse)\/|^tools\/verify\.mjs$|^tools\/checks\/(lib|run|frozen|e2e-gate)\.mjs$/, 'no limit, floor or gate is changed'],
  [/(^|\/)(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|biome\.json|vitest\.config\.ts|playwright[^/]*\.config\.ts)$/, 'no dependency and no test setting is changed'],
  [/^packages\/db\/online\/|^packages\/db\/migrations\/(?!tenant\/4710_)/, 'the one migration of the track is 4710'],
  [/^autobuild\/(RULES|PLANNING|ORCHESTRATOR|CHAIN|CHAIN_[A-Z]|COORDINATION)\.md$|^autobuild\/(ab|tracks|coord)\.mjs$|^CLAUDE\.md$|^\.claude\//, "the build tooling is not the track's"],
];
/** An assertion or a title of an existing test that a step changes on purpose, with the reason in its brief. */
const CHANGED_ON_PURPOSE = [
  ['packages/db/test/tenant-tables.test.ts', /^it\('has \d+ restore, |^expect\(of\('restore'\)\)\.toHaveLength\(\d+\);$/],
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
  const list = track ? Object.values(OWNS).flat() : OWNS[id.slice(0, 7)];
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

function cases() {
  const [file, ...wanted] = args;
  if (!file || wanted.length === 0 || wanted.some((w) => !/^.+=\d+$/.test(w))) stop('usage: cases <test file> <name>=<n>...');
  mkdirSync(at('.tmp'), { recursive: true });
  const out = `.tmp/tup1-cases-${process.pid}.json`;
  const r = run('pnpm', ['exec', 'vitest', 'run', file, '--reporter=json', `--outputFile=${out}`], { env: { ...process.env, ERP_CONTRACT: '1' } });
  if (!existsSync(at(out))) stop(`no report from vitest:\n${(r.stdout + r.stderr).slice(-2000)}`);
  const all = (JSON.parse(read(out)).testResults ?? []).flatMap((f) => f.assertionResults ?? []);
  rmSync(at(out), { force: true });
  for (const a of all) if (a.status !== 'passed') fail(`${a.status}: ${a.title}`);
  if (all.length === 0 || r.status !== 0) fail(`vitest exited ${r.status} with ${all.length} case(s)`);
  for (const w of wanted) {
    const [name, n] = [w.slice(0, w.lastIndexOf('=')), Number(w.slice(w.lastIndexOf('=') + 1))];
    for (let i = 1; i <= n; i++) if (!all.some((a) => a.status === 'passed' && a.title.startsWith(`${name} ${i}: `))) fail(`no passing case "${name} ${i}: ..."`);
  }
  finish(`${all.length} cases of ${file} passed; ${wanted.join(', ')}`);
}

function shell() {
  const id = stepArg(args[0]);
  const [before, after] = ['Shell before:', 'Shell after:'].map((label) => {
    const n = new RegExp(`^${label} ([0-9]+(?:\\.[0-9]+)?) kB`, 'm').exec(read(reportOf(id)))?.[1];
    return n === undefined ? stop(`${reportOf(id)} has no line "${label} <n> kB"`) : Number(n);
  });
  if (after - before > 2) fail(`the shell grew by ${(after - before).toFixed(2)} kB gzip; at most 2 kB`);
  finish(`the shell went from ${before} to ${after} kB gzip`);
}

// ---------- the whole run ----------

/** What the whole run does not judge and what the measurements write. */
const NOT_SOURCE = [/^\.tmp/, /^autobuild\//, /^docs\/(KPI_LOG|DECISIONS)\.md$/, /^docs\/acceptance\//];
/** One hash of every source file as it is in the working tree, committed or not. */
function treeHash() {
  const paths = [...new Set(names(git('ls-files', '-z', '--cached', '--others', '--exclude-standard')))].filter((p) => !NOT_SOURCE.some((re) => re.test(p))).sort();
  return sha(
    paths
      .map((p) => {
        try {
          return `${p}\0${sha(readFileSync(at(p)))}\n`;
        } catch {
          return ''; // deleted in the working tree, or a link to a folder
        }
      })
      .join(''),
  ).slice(0, 16);
}

/** The steps that close a group: what runs, and which steps it answers for. */
const VERIFY = ['Verify', 'pnpm verify'];
const WHOLE = {
  TUP1S04: { of: 'TUP1S01 to TUP1S04', run: [VERIFY] },
  TUP1S06: { of: 'TUP1S05 and TUP1S06', run: [VERIFY] },
  TUP1S07: { of: 'TUP1S07', run: [VERIFY] },
  TUP1S10: {
    of: 'the track, TUP1S08 and TUP1S09 included',
    run: [
      VERIFY,
      ['E2E', 'pnpm accept:run --only test:e2e --strict'],
      ['K1', 'pnpm kpi:k1 --gate'],
      ['K2', 'pnpm kpi:k2 --gate'],
      ['KUP4 and KUP5', 'node tools/kpi/personal.mjs --only KUP4,KUP5 --gate'],
      ['K3', 'pnpm kpi:k3 --gate'],
      ['K5', 'pnpm kpi:k5 --gate'],
      ['K6', 'pnpm kpi:k6 --gate'],
      ['Bundle', 'pnpm bundle:report'],
      ['Restore', 'pnpm rehearse:restore'],
    ],
  },
};
const closing = (id) => WHOLE[stepArg(id)] ?? stop(`${id} closes no group; these do: ${Object.keys(WHOLE).join(', ')}`);
const verifyOf = (id) => `autobuild/reports/${id}.verify.md`;
const pidOf = (id) => `.tmp/${id}-verify.pid`;
const DONE = (label) => new RegExp(`^${label}: exit 0 in \\d+ s$`);

function verify() {
  const [id] = args;
  const { of, run: list } = closing(id);
  if (underWay(id)) stop(`a run of ${id} is under way (process ${read(pidOf(id))})`);
  mkdirSync(at('.tmp'), { recursive: true });
  writeFileSync(at(pidOf(id)), String(process.pid));
  const tree = treeHash();
  const before = read(verifyOf(id)).split('\n');
  const good = before.includes(`Tree: ${tree}`) ? before.filter((l) => list.some(([label]) => DONE(label).test(l))) : [];
  const said = [];
  const write = (last) => writeFileSync(at(verifyOf(id)), [`# Whole run of ${of}`, '', `Tree: ${tree}`, ...said, ...(last ? [last] : []), ''].join('\n'));
  let code = 0;
  for (const [label, command] of list) {
    const had = good.find((l) => DONE(label).test(l));
    if (had) {
      said.push(had);
      continue;
    }
    write(`Running: ${command}`);
    const from = Date.now();
    const log = `.tmp/${id}-${label.toLowerCase().replaceAll(' ', '-')}.log`;
    // By file, not by pipe: the output of a whole run is long.
    const r = run('bash', ['-c', `${command} > ${log} 2>&1`]);
    const status = r.status ?? 1;
    said.push(`${label}: exit ${status} in ${Math.round((Date.now() - from) / 1000)} s`);
    if (status !== 0) {
      code = 1;
      said.push(`  (${command}; the end of ${log} says why)`);
    }
    write();
    if (status !== 0 && label === 'Verify') break;
  }
  if (treeHash() !== tree) {
    code = 1;
    said.push('Source files changed during the run: it counts for nothing.');
  }
  write(code === 0 ? 'Ended: all green' : 'Ended: not green');
  rmSync(at(pidOf(id)), { force: true });
  console.log(read(verifyOf(id)));
  process.exit(code);
}

/** Whether the process that runs `verify <id>` lives. */
function underWay(id) {
  const pid = read(pidOf(id)).trim();
  return pid !== '' && existsSync(`/proc/${pid}`) && readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes('tup1-checks.mjs');
}

async function whole() {
  const [id] = args;
  const { of, run: list } = closing(id);
  if (building(id)) return finish(`${id} is not reviewed yet: the whole run of ${of} comes after its review`);
  while (underWay(id)) await new Promise((done) => setTimeout(done, 5000));
  const how = `the track session starts it detached: setsid nohup node autobuild/steps/tup1-checks.mjs verify ${id} >/dev/null 2>&1 &`;
  const text = read(verifyOf(id)).split('\n');
  if (text.join('') === '') stop(`${verifyOf(id)} is missing: ${how}`);
  if (!text.includes(`Tree: ${treeHash()}`)) stop(`${verifyOf(id)} is of another source tree (now ${treeHash()}): ${how}`);
  for (const [label] of list) if (!text.some((l) => DONE(label).test(l))) fail(`${verifyOf(id)}: no line "${label}: exit 0 in <n> s"`);
  if (!text.includes('Ended: all green')) fail(`${verifyOf(id)}: the run did not end green`);
  finish(`${list.map(([label]) => label).join(', ')} exited 0 for ${of} on this source tree`);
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
  for (const w of ['personal.layout.change', 'personal.admin.reset', 'entries of modules']) if (!rows.some((r) => r.includes(w))) fail(`autobuild/UI_DEFERRED.md: no row of TUP1 names "${w}"`);
  if (!/^- TUP5-F6, .*(REPAIRED|repaired).*TUP1/m.test(read('autobuild/FINDINGS.md'))) fail('autobuild/FINDINGS.md has no new line "- TUP5-F6, <date> (TUP1S05; REPAIRED ...)"');
  finish('documents of TUP1');
}

const commands = { lines, surface, reviewed, cases, shell, verify, whole, readings, owed, docs };
if (!commands[cmd]) {
  console.error(`usage: node autobuild/steps/tup1-checks.mjs <${Object.keys(commands).join('|')}>`);
  process.exit(2);
}
await commands[cmd]();
