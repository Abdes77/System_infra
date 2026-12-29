// The gate commands of track TAB3 that no package script covers (after tab1-checks.mjs of track TAB1).
//   node autobuild/steps/tab3-checks.mjs needs <step>
//     fails unless what the step needs from the tracks TAB1, TAB2 and TAB7 (plan.json, notes.needs_…; TAB1 step by
//     step) is committed on this branch, every required review before the step was made (`reviewed`), and Fable is
//     switched off.
//     The track session asks it before it resumes a paused run; every gate asks it first.
//   … reviewed guard|whole
//     fails unless that required review was applied (state.json), its report names its model, and an Opus one
//     has its recorded reading of the week's Fable usage (70 % or more, or unreadable) and its FABLE_OWED line.
//     `whole` is two steps: each must have its review, and the second report must say what changed in the files of
//     the first since that one was reviewed (`Since TAB3S14a: …`).
//   … same-as-reviewed whole           the code is still the code that the last of those reviews left behind
//   … found <step>                     no open finding of the KPI harness (.tmp/experiments-found), and the report
//     line `Found:` names each closed one
//   … told <home> <groups> <test file>
//     runs the test file and fails unless every story of the groups passed for that home. Titles are
//     `<home> GS<nn>: …` (packages/server-admin/test/experiments/guard, step TAB3S01).
//   … report <step> '<Line:>' …          the report has a line that starts with each text
//   … passed <min> <test file or folder> …   runs the tests: at least <min> passed, none skipped or todo
//   … untouched <path> …                 the uncommitted work changes nothing there (paths may be missing, globs work)
//   … tab2-files <step>
//     every file of track TAB2 (TAB2_FILES below) is as its merge left it, but for those a step of this track repaired
//     and named: a line `TAB2 file: <path>: <why>` in the report of that step or of its review. Looks at the working
//     tree and at every commit of a step since the merge. Only TAB3S13, the two steps of `whole` and a reviewer may.
//   … names <file> <text> …              the file holds each text
//   … attacks <first> <last> <test file> …   each `TAB3 attack <n>:` from first to last has a passed case
//   … verified <step>
//     one full `pnpm verify` (tab3-verify.sh) ended with exit 0, the report has its line with the same seconds,
//     and in the build phase the code is the code that run saw. In the review phase of the two required reviews
//     changed code needs a second full run, `<step>.review`.
//   … reading <step> KTB3|KTB4|KTB4-tick  docs/acceptance/experiments.json holds a complete reading of this step,
//     equal to autobuild/kpi.json and to the report line. A miss with its figures passes, a false verdict does not;
//     KTB4 and KTB4-tick may also say with their reason that they were not measured (15 GB of free disk). While
//     track TAB2 has not built the part `tick`, the report says `KTB4-tick: not built`.
//   … review-f <step>                     in the review phase of a required review: the report names the model it ran on
//   … added-only <base step> <file> …     since the first commit of <base step> only lines were added to the files
// Every step and run named here is one of TAB3: the run files of TAB1 and TAB2 lie in the same folders until those
// tracks close; those of TAB1 are read by `needs` alone, those of TAB2 by nothing.
// Which steps carry the required reviews stands in plan.json, notes.required_reviews: a step that replaces one
// takes its place there.
// For the track session only (TAB3-session.md): `opus <step>`, `fable on <step> <usage %>`,
// `fable skip <step> <usage %>|unreadable`, `fable off <step>`.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
process.chdir(root);

const range = (from, to) =>
  Array.from({ length: to - from + 1 }, (_, i) => `GS${String(from + i).padStart(2, '0')}`);
const GROUPS = {
  list: range(1, 8),
  start: [...range(9, 15), 'GS44'],
  arm: range(16, 26),
  touch: range(27, 32),
  apply: [...range(33, 38), ...range(45, 47)],
  watch: range(39, 43),
};
/** Stories a home does not have: only the platform's kinds confirm amounts, only a tenant can lose the feature. */
const NOT_IN = { memory: [], platform: ['GS43'], tenant: ['GS13', 'GS14'] };
/** From this usage of the week on, the review runs on Opus (COORDINATION.md section 13: "only … under 70 %"). */
const FABLE_CEILING = 70;
/**
 * What is there once a track, or a step of TAB1, is merged: committed files, some with a text in them. `{ not }`: a
 * text that must be gone.
 */
const MERGED = {
  TAB7: [
    ['packages/experiment-rules/src/index.ts', 'chooseVersion'],
    ['packages/experiment-rules/src/index.ts', 'nextMove'],
    ['tools/kpi/experiment-rules.mjs'],
  ],
  // Merged at 4d5f72dd1, and its figures connected: the two readers of a verdict answer no longer null for everything.
  TAB2: [
    ['packages/server-admin/src/experiments/report.ts', 'reportOf'],
    ['packages/server/src/experiments/tenant-report.ts', 'tenantReportOf'],
    ['packages/db/migrations/platform/4310_experiment_totals.sql'],
    ['packages/server-admin/src/experiments/verdict.ts', { not: 'async () => null' }],
    ['packages/server/src/experiments/tenant-verdict.ts', { not: 'async () => null' }],
    ['autobuild/reports/TAB3-merge-TAB2.md'],
  ],
  // Everything up to b8be7dfb.
  TAB1S08c: [
    ['packages/experiments/src/index.ts', 'drawArm'],
    ['packages/db/migrations/platform/4303_experiments_functions.sql', 'experiments_open'],
    ['packages/db/migrations/platform/4304_experiments_repairs.sql', 'v_visitor.user_id = p_user'],
    ['packages/db/migrations/tenant/4305_tenant_experiments_repairs.sql'],
    ['packages/server/src/experiments/moves.ts', 'mustHaveSeen'],
    ['packages/server/src/experiments/gates.ts', 'startGate'],
    ['packages/server/src/experiments/units.ts', 'drawUnit'],
    ['packages/server/src/experiments/open.ts', 'openTests'],
    ['packages/server/src/experiments/tenant-store.ts', 'startTenantTest'],
    ['packages/server/src/experiments/tenant-tick.ts', 'TENANT_TICK_STEPS'],
    ['packages/server-admin/src/experiments/store.ts', 'startPlatformTest'],
    ['packages/server-admin/src/experiments/tick.ts', 'PLATFORM_TICK_STEPS'],
    ['tools/checks/experiments-imports.mjs'],
  ],
  TAB1S09a: [
    ['packages/server-admin/src/experiments/staff-read.ts', 'noteStaffRead'],
    ['packages/server/src/experiments/staff-read.ts', 'commitStaffRead'],
  ],
  TAB1S09: [
    ['packages/server-admin/src/procedures/experiments.ts', 'noteStaffRead'],
    ['packages/server-admin/src/procedures/index.ts', 'experimentsSwitch'],
    ['packages/api-contract-admin/src/contract.ts', 'experimentRowSchema'],
    ['packages/api-contract-admin/src/roles.ts', 'experiments.limits'],
    ['packages/db/migrations/platform/4302_experiments_staff_permissions.sql', 'experiments.read'],
    ['packages/server-admin/test/experiments/procedures.test.ts', 'the record of a look'],
  ],
  TAB1S10: [['tools/kpi/experiments.mjs', 'KTB2']],
  TAB1S11: [
    ['packages/server/test/isolation/experiments.test.ts', 'TAB1 attack'],
    ['packages/server-admin/test/experiments/permissions.test.ts', 'TAB1 attack'],
  ],
  TAB1S12: [
    ['tools/kpi/experiments.mjs', 'KTB3'],
    ['tools/kpi/experiments-statements.mjs'],
    ['docs/acceptance/experiments.json', 'KTB4'],
  ],
  // Callers of `fresh` share a read: here the rule stands in kept.ts, so only its report tells that it came.
  TAB1S12b: [['packages/server/src/experiments/kept.ts', 'fresh']],
  TAB1S13: [
    ['docs/ARCHITECTURE.md', '## Tests of everything (track TAB1)'],
    ['docs/HOWTO.md', '## Make a thing testable'],
  ],
};
/**
 * What track TAB2 built and answers for: product files, its frozen stories, its measurement of revenue. Shared lists
 * (index.ts, tick.ts, tenant-tick.ts, moves.ts, both stores, the contract) are not here: both tracks have lines there.
 */
const TAB2_FILES = [
  'packages/server/src/experiments/{baseline,figures,measure,reading,start-forecast,stored-figures}.ts',
  'packages/server/src/experiments/{tenant-baseline,tenant-measure,tenant-report,totals}.ts',
  'packages/server/src/experiments/goals/**',
  'packages/server-admin/src/experiments/{baseline,figures,measure,report,totals}.ts',
  'packages/server-admin/src/revenue/**',
  'packages/server/src/billing/{events,revenue,revenue-amounts,revenue-window}.ts',
  'packages/db/migrations/*/431*',
  'packages/server/test/billing/revenue-stories/**',
  'packages/server-admin/test/experiments/figure-stories/**',
  'tools/kpi/{revenue.mjs,revenue-run.ts,revenue-histories.ts}',
  'tools/billing/revenue.mjs',
];
/** A file whose adding tells which commit brought TAB2 here. */
const TAB2_CAME_WITH = 'packages/server/src/experiments/stored-figures.ts';
/** Where the reports of TAB1 lie: beside ours until its closing commit moves them. */
const TAB1_REPORTS = ['autobuild/reports', 'autobuild/archive/TAB1/reports'];
/** The step of TAB1 whose review the merge of that track needs (TAB1S11.md, "For the reviewer"). */
const TAB1_REVIEWED = 'TAB1S11';

function fail(message) {
  console.error(`tab3-checks: ${message}`);
  process.exit(1);
}

/** The text of `file` as it is committed on this branch, or null. */
function committed(file) {
  const r = spawnSync('git', ['show', `HEAD:${file}`], { encoding: 'utf8', maxBuffer: 1 << 26 });
  return r.status === 0 ? r.stdout : null;
}

/** Why the part `part` of another track is not here, or null: its files, and for a step of TAB1 its report. */
function missingPart(part) {
  if (!Object.hasOwn(MERGED, part)) return `the plan names ${part}, which MERGED does not know`;
  for (const [file, has] of MERGED[part]) {
    const content = committed(file);
    if (content === null) return `HEAD has no ${file}`;
    if (has?.not !== undefined) {
      if (content.includes(has.not)) return `HEAD still has "${has.not}" in ${file}`;
    } else if (has && !content.includes(has)) return `HEAD has no ${file} with ${has}`;
  }
  if (!part.startsWith('TAB1')) return null;
  const read = (name) => TAB1_REPORTS.map((dir) => committed(`${dir}/${name}`)).find((t) => t !== null);
  if (!read(`${part}.md`)?.startsWith('STATUS: DONE')) return `no committed report of ${part} says STATUS: DONE`;
  if (part === TAB1_REVIEWED && !/^Model: (fable|opus)\b/m.test(read(`${part}.review.md`) ?? '')) {
    return `the required review of ${part} is not committed`;
  }
  return null;
}

function runTests(files) {
  mkdirSync('.tmp/tab3', { recursive: true });
  const out = `.tmp/tab3/tests-${process.pid}.json`;
  rmSync(out, { force: true });
  const r = spawnSync(
    'pnpm',
    ['test', ...files, '--reporter=default', '--reporter=json', `--outputFile.json=${out}`],
    { encoding: 'utf8', maxBuffer: 1 << 28 },
  );
  if (!existsSync(out)) fail(`the tests wrote no report:\n${(r.stdout + r.stderr).slice(-3000)}`);
  const report = JSON.parse(readFileSync(out, 'utf8'));
  rmSync(out, { force: true });
  const cases = report.testResults.flatMap((f) => f.assertionResults);
  if (r.status !== 0) {
    const bad = cases.filter((c) => c.status === 'failed').map((c) => `  ${c.fullName}`);
    fail(`the tests failed:\n${bad.join('\n') || (r.stdout + r.stderr).slice(-3000)}`);
  }
  const left = cases.filter((c) => c.status !== 'passed').map((c) => `  ${c.fullName}`);
  if (left.length > 0) fail(`tests that did not run:\n${left.join('\n')}`);
  return cases;
}

const git = (args, env) => {
  const r = spawnSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 1 << 28,
    env: { ...process.env, ...env },
  });
  if (r.status !== 0) fail(`git ${args.join(' ')}: ${r.stderr.trim()}`);
  return r.stdout.trim();
};
/** Everything but documents and build files. */
const CODE = [':(top)', ':(top,exclude)autobuild', ':(top,exclude)docs'];
/** The id of the code as it lies in the working tree, new and deleted files included. */
function codeTree() {
  mkdirSync('.tmp/tab3', { recursive: true });
  const index = join(root, '.tmp', 'tab3', `index-${process.pid}`);
  const env = { GIT_INDEX_FILE: index };
  git(['read-tree', 'HEAD'], env);
  git(['add', '-A', '--', ...CODE], env);
  git(['rm', '-r', '-q', '--cached', '--ignore-unmatch', '--', 'autobuild', 'docs'], env);
  const tree = git(['write-tree'], env);
  rmSync(index, { force: true });
  return tree;
}
const json = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null);
const text = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');
const planOf = () => json('autobuild/plan.json') ?? fail('autobuild/plan.json is missing');
/** The reviews that COORDINATION.md section 13 wants on Fable: `{ guard, whole }`, each a list of step ids in order. */
const required = () =>
  Object.fromEntries(Object.entries(planOf().notes.required_reviews).map(([name, ids]) => [name, [ids].flat()]));
const requiredSteps = () => Object.values(required()).flat();
const current = () => json('autobuild/state.json')?.current ?? null;
const inReviewOf = (step) => current()?.id === step && current()?.phase === 'review';

/** Every job that makes GitHub's run a full verify (owner's order 1031 of 29 December 2026). */
const GITHUB_JOBS = [
  'static',
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `tests (${n})`),
  ...[1, 2, 3].map((n) => `browser (${n})`),
  'second-factor',
  'verify',
  'e2e',
];

/** The recorded full run `run`, checked against the line of `report`; answers the code it saw. */
function fullRun(run, report) {
  const file = `autobuild/reports/${run}.verify.json`;
  const r = json(file);
  if (!r) fail(`${file} is missing: bash autobuild/steps/tab3-verify.sh start ${run}`);
  if (r.run !== run || r.exit !== 0) fail(`${file}: exit ${r.exit}`);
  if (r.github) {
    const jobs = r.github.jobs ?? [];
    const lacking = GITHUB_JOBS.filter((n) => !jobs.includes(n));
    if (lacking.length > 0) fail(`${file}: GitHub's run lacks ${lacking.join(', ')}`);
  } else if (!(r.testFiles > 1000)) fail(`${file}: ${r.testFiles} test files, so it was no full run`);
  if (r.treeAfter !== r.tree) fail('code changed while the full verify ran: run it again');
  const log = `.tmp/tab3/verify-${run}.log`;
  const end = `VERIFY-END exit 0 in ${r.seconds} s`;
  if (existsSync(log) && !text(log).trimEnd().endsWith(end)) fail(`${log} does not end with "${end}"`);
  const line = /^Verify: exit 0 in ([0-9]+) s/m.exec(text(report));
  if (Number(line?.[1]) !== r.seconds) fail(`${report} lacks "Verify: exit 0 in ${r.seconds} s"`);
  return r.tree;
}

/** The files one brace pattern of TAB2_FILES stands for: git globs know no braces. */
const spread = (path) => {
  const [, before, names, after] = /^(.*)\{([^}]*)\}(.*)$/.exec(path) ?? [];
  return names === undefined ? [path] : names.split(',').map((name) => `${before}${name}${after}`);
};

/** What steps of this track changed in the files of TAB2 since its merge, each with the report that has to name it. */
function checkTab2Files(step) {
  const paths = TAB2_FILES.flatMap(spread).map((p) => `:(top,glob)${p}`);
  const lines = (out) => out.split('\n').filter(Boolean);
  const [came] = lines(
    git(['log', '--first-parent', '-m', '--diff-filter=A', '--format=%H', 'HEAD', '--', TAB2_CAME_WITH]),
  );
  if (!came) fail('track TAB2 is not merged');
  const changes = [];
  for (const hash of lines(git(['rev-list', '--first-parent', '--no-merges', `${came}..HEAD`]))) {
    const by = /^(TAB3S[0-9]{2}[a-z]?): /.exec(git(['show', '-s', '--format=%s', hash]))?.[1];
    if (!by) continue;
    const files = lines(git(['diff-tree', '-r', '--no-commit-id', '--name-only', hash, '--', ...paths]));
    changes.push(...files.map((file) => ({ by, file })));
  }
  const now = [
    ...lines(git(['diff', '--name-only', '--no-renames', 'HEAD', '--', ...paths])),
    ...lines(git(['ls-files', '--others', '--exclude-standard', '--', ...paths])),
  ];
  if (now.length > 0 && !inReviewOf(step) && !['TAB3S13', ...required().whole].includes(step)) {
    fail(`files of track TAB2, which ${step} may not change (a real fault there is STATUS: BLOCKED):\n${now.join('\n')}`);
  }
  changes.push(...now.map((file) => ({ by: step, file })));
  const silent = changes.filter(({ by, file }) => {
    const told = text(`autobuild/reports/${by}.md`) + '\n' + text(`autobuild/reports/${by}.review.md`);
    return !told.split('\n').some((l) => l.startsWith(`TAB2 file: ${file}: `) && l.length > file.length + 25);
  });
  if (silent.length > 0) {
    fail(
      `changed without a line "TAB2 file: <path>: <why>" in the report of the step:\n${silent.map(({ by, file }) => `${by} ${file}`).join('\n')}`,
    );
  }
  console.log(`tab3-checks: the files of TAB2 are as merged, but for ${changes.length} repairs, each named`);
}

/** What is wrong with the figures of a reading, or null; the limits are those of tools/kpi/experiments.mjs. */
const READINGS = {
  KTB3: {
    most: 1.05,
    fault: ({ counts = {} }) => {
      const { statementsNone, statementsOpen, plantedImportFound, importsOutside } = counts;
      if (statementsNone === undefined || statementsOpen === undefined) return 'no statement counts';
      if (statementsNone !== statementsOpen) return `a page makes ${statementsOpen} statements, not ${statementsNone}`;
      return plantedImportFound !== true || importsOutside !== 0 ? 'the import check did not hold' : null;
    },
  },
  KTB4: {
    most: 10,
    mayBeUnmeasured: true,
    fault: ({ size = {}, counts = {} }) => {
      const least = { tenants: 5000, tenantTests: 10_000, platformTests: 200, units: 10_000_000 };
      const calls = { cachedCalls: 5000, freshCalls: 5000, tenantCalls: 1000 };
      const short = [...Object.entries(least).filter(([k, n]) => !(size[k] >= n)), ...Object.entries(calls).filter(([k, n]) => !(counts[k] >= n))];
      return short.length > 0 ? `less than ${short.map(([k, n]) => `${n} ${k}`).join(', ')}` : null;
    },
  },
  // Built and judged by track TAB2 (its step TAB2S11): the verdict of the record stands, here it is only compared.
  'KTB4-tick': { mayBeUnmeasured: true, notBuilt: /later: \{[^}]*tick/, fault: () => null },
};

/** A reading of KTB 3 or KTB 4 by tools/kpi/experiments.mjs (docs/acceptance/experiments.json). */
function checkReading(step, kpi) {
  if (!Object.hasOwn(READINGS, kpi)) fail(`no such reading: ${kpi}`);
  const { most, mayBeUnmeasured = false, notBuilt, fault } = READINGS[kpi];
  const lines = text(`autobuild/reports/${step}.md`).split('\n');
  if (notBuilt?.test(text('tools/kpi/experiments.mjs'))) {
    if (!lines.some((l) => l.startsWith(`${kpi}: not built`))) fail(`the report needs a line "${kpi}: not built …"`);
    console.log(`tab3-checks: ${kpi} is not built yet`);
    return;
  }
  const file = 'docs/acceptance/experiments.json';
  const r = json(file)?.[kpi] ?? fail(`${file} has no ${kpi}`);
  const kept = json('autobuild/kpi.json')?.[kpi] ?? fail(`autobuild/kpi.json has no ${kpi}`);
  if (kept.value !== r.value || kept.pass !== r.pass) fail(`${kpi}: kpi.json and ${file} differ`);
  if (r.step !== step) fail(`${kpi} was measured by ${r.step}, not ${step}: KTB_STEP=${step}`);
  if (mayBeUnmeasured && r.value === null) {
    if (r.pass !== false || String(r.reason ?? '').length < 15) fail(`${kpi}: not measured, and no reason`);
    if (!lines.some((l) => l.startsWith(`${kpi}: not measured`))) fail(`the report needs a line "${kpi}: not measured …"`);
    console.log(`tab3-checks: ${kpi} not measured: ${r.reason} (${r.at})`);
    return;
  }
  if (!(Number.isFinite(r.value) && r.value > 0)) fail(`${kpi}: not measured (${r.reason ?? r.value})`);
  const wrong = fault(r);
  if (wrong) fail(`${kpi}: ${wrong}`);
  if (most !== undefined && r.pass !== r.value <= most) fail(`${kpi}: pass is ${r.pass} at ${r.value}`);
  const verdict = r.pass ? 'target met' : 'target missed';
  const line = lines.find((l) => l.startsWith(`${kpi}: ${r.value} `));
  if (!line?.includes(verdict)) fail(`the report needs a line "${kpi}: ${r.value} …" that says "${verdict}"`);
  console.log(`tab3-checks: ${kpi} ${r.value}, ${verdict} (${r.at})`);
}

/** Why the review of `step`, the second or later one of its list, does not close the gap to the one before; or null. */
function sinceFault(step) {
  const ids = Object.values(required()).find((list) => list.includes(step)) ?? [];
  const before = ids[ids.indexOf(step) - 1];
  if (!before) return null;
  const told = new RegExp(`^Since ${before}: .{20,}`, 'm').test(text(`autobuild/reports/${step}.review.md`));
  return told ? null : `autobuild/reports/${step}.review.md lacks the line "Since ${before}: <what changed in the files it reviewed, and whether that is right>"`;
}
/** Why the required review of `step` does not stand, or null. */
function reviewFault(step) {
  const x = json('autobuild/state.json')?.steps?.[step];
  if (x?.status !== 'done') return `${step} is not done`;
  if (x.review !== 'applied') return `the required review of ${step} was not made (state.json says "${x.review}")`;
  const model = /^Model: (fable|opus)\b/m.exec(text(`autobuild/reports/${step}.review.md`))?.[1];
  if (!model) return `autobuild/reports/${step}.review.md has no line "Model: …"`;
  const gap = sinceFault(step);
  if (gap) return gap;
  return model === 'opus' ? opusFault(step) : null;
}
/** Why Opus may not stand in for Fable in the review of `step`, or null. */
function opusFault(step) {
  const usage = planOf().notes.models.fable_usage?.[step];
  if (usage !== 'unreadable' && !(Number(usage) >= FABLE_CEILING)) {
    return `the review of ${step} ran on opus without a recorded reading of ${FABLE_CEILING} % or more: tab3-checks.mjs fable skip ${step} <usage %>|unreadable, or run it on fable`;
  }
  return text('autobuild/FABLE_OWED.md').includes(step) ? null : `autobuild/FABLE_OWED.md has no line for ${step}`;
}

const GUARD = 'autobuild/logs/guard.json';
/** The working tree as ab.mjs hashes it (treeHash), to tell whether an agent did anything. */
function workTree() {
  const index = join(root, 'autobuild', 'logs', 'tab3.index');
  rmSync(index, { force: true });
  const env = { GIT_INDEX_FILE: index };
  git(['read-tree', 'HEAD'], env);
  git(['add', '-A', '--', ':(top)', ':(top,exclude)autobuild/state.json'], env);
  const tree = git(['write-tree'], env);
  rmSync(index, { force: true });
  return tree;
}

/**
 * Changes autobuild/plan.json between two actions of a paused run. `idle`: also while an action is issued whose
 * agent never did anything (a call refused for usage); then ab.mjs is told that the new plan is no agent's work.
 */
function editPlan(allowed, change, idle = false) {
  const s = json('autobuild/state.json');
  const c = s?.current;
  if (s?.status !== 'paused') fail('only while the run is paused: node autobuild/ab.mjs pause "<why>"');
  const guard = c?.issued ? json(GUARD) : null;
  if (c?.issued && !(idle && guard?.tree === workTree())) {
    fail(`an action of ${c.id} is issued and its agent may have worked: let it finish and run its gate first`);
  }
  const why = allowed(c);
  if (why) fail(why);
  const plan = planOf();
  change(plan);
  writeFileSync('autobuild/plan.json', `${JSON.stringify(plan, null, 2)}\n`);
  const r = spawnSync('node', ['autobuild/ab.mjs', 'validate'], { encoding: 'utf8' });
  if (JSON.parse(r.stdout).result !== 'valid') fail(`the plan is not valid now:\n${r.stdout}`);
  if (guard) {
    guard.files['autobuild/plan.json'] = createHash('sha256').update(text('autobuild/plan.json')).digest('hex');
    guard.tree = workTree();
    writeFileSync(GUARD, `${JSON.stringify(guard, null, 2)}\n`);
  }
  console.log(
    'autobuild/plan.json changed. Now: git commit autobuild/plan.json (with the trailer), then node autobuild/ab.mjs resume',
  );
}

const [command, ...args] = process.argv.slice(2);
// The plans, reports and records of TAB1 and TAB2 may lie in the same folders: nothing of them is ever taken for ours.
if (
  ['needs', 'report', 'verify-run', 'github-run', 'verified', 'reading', 'review-f', 'added-only', 'tab2-files', 'opus', 'found'].includes(command) &&
  !/^TAB3S[0-9]{2}[a-z]?(\.review)?$/.test(args[0] ?? '')
) {
  fail(`${command} is asked for a step of TAB3, not for "${args[0] ?? ''}"`);
}
if (command === 'needs') {
  const [step] = args;
  const { notes, steps } = planOf();
  if (!steps.some((s) => s.id === step)) fail(`no step ${step}`);
  const place = (id) => steps.findIndex((s) => s.id === id);
  for (const id of requiredSteps()) {
    if (place(id) < 0) fail(`notes.required_reviews names ${id}, which is no step`);
    const fault = place(id) < place(step) ? reviewFault(id) : null;
    if (fault) fail(`${step} may not be built yet: ${fault}`);
  }
  const c = current();
  const isDue = c?.phase === 'review' && requiredSteps().includes(c.id);
  if (planOf().models.includes('fable') && !isDue) fail('Fable is still switched on: tab3-checks.mjs fable off <step>');
  const wants = [
    ...(Object.hasOwn(notes.needs_tab7, step) ? ['TAB7'] : []),
    ...(Object.hasOwn(notes.needs_tab1, step) ? notes.needs_tab1[step].steps : []),
    ...(Object.hasOwn(notes.needs_tab2, step) ? ['TAB2'] : []),
  ];
  if (wants.length === 0 && !Object.hasOwn(notes.early_steps, step)) fail(`the plan does not say what ${step} needs`);
  for (const part of wants) {
    const fault = missingPart(part);
    if (fault) fail(`${step} needs ${part}, which is not merged: ${fault}`);
  }
  console.log(`tab3-checks: ${step} has what it needs (${wants.join(', ') || 'nothing'})`);
} else if (command === 'told') {
  const [home, groups, file] = args;
  if (!(home in NOT_IN) || !groups || !file) fail('usage: told <home> <groups> <test file>');
  const want = groups
    .split(',')
    .flatMap((g) => GROUPS[g] ?? fail(`unknown group ${g}`))
    .filter((id) => !NOT_IN[home].includes(id));
  const titles = runTests([file]).map((c) => c.fullName);
  const missing = want.filter((id) => !titles.some((t) => t.includes(`${home} ${id}: `)));
  if (missing.length > 0) fail(`no passed story ${missing.join(', ')} for the home ${home}`);
  console.log(`tab3-checks: ${want.length} stories passed for ${home}`);
} else if (command === 'report') {
  const [step, ...lines] = args;
  const have = text(`autobuild/reports/${step}.md`).split('\n');
  const missing = lines.filter((l) => !have.some((t) => t.startsWith(l)));
  if (missing.length > 0) fail(`autobuild/reports/${step}.md lacks: ${missing.join(' | ')}`);
  console.log(`tab3-checks: ${lines.length} report lines found`);
} else if (command === 'passed') {
  const [min, ...files] = args;
  if (!(Number(min) > 0) || files.length === 0) fail('usage: passed <min> <test file> …');
  const n = runTests(files).length;
  if (n < Number(min)) fail(`${n} tests passed, at least ${min} asked`);
  console.log(`tab3-checks: ${n} tests passed`);
} else if (command === 'untouched') {
  if (args.length === 0) fail('usage: untouched <path> …');
  const changed = git(['status', '--porcelain', '-uall', '--', ...args.map((p) => `:(top,glob)${p}`)]);
  if (changed) fail(`not a file of this step:\n${changed}`);
  console.log(`tab3-checks: nothing changed under ${args.length} paths of others`);
} else if (command === 'tab2-files') {
  checkTab2Files(args[0]);
} else if (command === 'names') {
  const [file, ...words] = args;
  const have = text(file);
  const missing = words.filter((w) => !have.includes(w));
  if (words.length === 0 || missing.length > 0) fail(`${file} lacks: ${missing.join(' | ') || 'nothing asked'}`);
  console.log(`tab3-checks: ${file} has ${words.length} texts`);
} else if (command === 'attacks') {
  const [first, last, ...files] = args;
  if (!(Number(first) > 0) || !(Number(last) >= Number(first)) || files.length === 0) {
    fail('usage: attacks <first> <last> <test file> …');
  }
  const titles = runTests(files).map((c) => c.title);
  const missing = [];
  for (let n = Number(first); n <= Number(last); n++) {
    if (!titles.some((t) => t.startsWith(`TAB3 attack ${n}: `))) missing.push(n);
  }
  if (missing.length > 0) fail(`no passed case "TAB3 attack <n>: …" for ${missing.join(', ')}`);
  console.log(`tab3-checks: attacks ${first} to ${last} each have a passed case`);
} else if (command === 'verify-run') {
  const [run] = args;
  const log = `.tmp/tab3/verify-${run}.log`;
  mkdirSync('.tmp/tab3', { recursive: true });
  const record = `autobuild/reports/${run}.verify.json`;
  rmSync(record, { force: true });
  rmSync('.tmp/verify/vitest.json', { force: true });
  spawnSync('pg_ctlcluster', ['16', 'main', 'start']);
  const sql = "select datname from pg_database where datname like 'erp_test%' and pg_database_size(datname) > 1e9";
  const big = spawnSync('runuser', ['-u', 'postgres', '--', 'psql', '-X', '-Atc', sql], { encoding: 'utf8' });
  for (const db of (big.stdout ?? '').split('\n').filter(Boolean)) {
    spawnSync('runuser', ['-u', 'postgres', '--', 'vacuumdb', '--full', '--analyze', '-d', db]);
  }
  const tree = codeTree();
  const started = new Date();
  const r = spawnSync('sh', ['-c', `pnpm verify > ${log} 2>&1`]);
  const seconds = Math.round((Date.now() - started.getTime()) / 1000);
  const exit = r.status ?? 1;
  const tests = json('.tmp/verify/vitest.json');
  const entry = {
    run,
    started: started.toISOString(),
    seconds,
    exit,
    testFiles: tests?.testResults?.length ?? 0,
    tests: tests?.numTotalTests ?? 0,
    tree,
    treeAfter: codeTree(),
  };
  mkdirSync('autobuild/reports', { recursive: true });
  writeFileSync(record, `${JSON.stringify(entry, null, 1)}\n`);
  writeFileSync(log, `${text(log).trimEnd()}\nVERIFY-END exit ${exit} in ${seconds} s\n`);
} else if (command === 'github-run') {
  // github-run <run> <GitHub's run id>: records GitHub's run on the pushed head in place of a local one.
  const [run, id] = args;
  if (!/^[0-9]+$/.test(id ?? '')) fail('usage: github-run <run> <run id>');
  const ask = (path) => {
    const r = spawnSync('gh', ['api', `repos/Abdes77/System_infra/actions/runs/${id}${path}`], {
      encoding: 'utf8',
      maxBuffer: 1 << 26,
    });
    if (r.status !== 0) fail(`gh api: ${r.stderr}`);
    return JSON.parse(r.stdout);
  };
  const about = ask('');
  const sha = about.head_sha;
  if (about.head_branch !== planOf().branch) fail(`the run is of ${about.head_branch}`);
  if (about.status !== 'completed' || about.conclusion !== 'success') fail(`${about.status}, ${about.conclusion}`);
  const jobs = ask('/jobs?per_page=100').jobs;
  const green = GITHUB_JOBS.filter((n) => {
    const same = jobs.filter((j) => j.name === n);
    return same.length > 0 && same.every((j) => j.conclusion === 'success');
  });
  const lacking = GITHUB_JOBS.filter((n) => !green.includes(n));
  if (lacking.length > 0) fail(`not green: ${lacking.join(', ')}`);
  const other = [
    git(['diff', '--name-only', sha, '--', ...CODE.slice(0, 2)]),
    git(['ls-files', '--others', '--exclude-standard', '--', ...CODE.slice(0, 2)]),
  ].join('\n').trim();
  if (other) fail(`GitHub's run did not see these files as they are now:\n${other}`);
  const seconds = Math.round((Date.parse(about.updated_at) - Date.parse(about.run_started_at)) / 1000);
  const tree = codeTree();
  const entry = { run, started: about.run_started_at, seconds, exit: 0, tree, treeAfter: tree };
  entry.github = { id: Number(id), head: sha, jobs: green };
  rmSync(`.tmp/tab3/verify-${run}.log`, { force: true });
  writeFileSync(`autobuild/reports/${run}.verify.json`, `${JSON.stringify(entry, null, 1)}\n`);
  console.log(`Verify: exit 0 in ${seconds} s (GitHub's run ${id} on ${sha})`);
} else if (command === 'verified') {
  const [step] = args;
  const seen = fullRun(step, `autobuild/reports/${step}.md`);
  const now = codeTree();
  if (now === seen) console.log('tab3-checks: the full verify saw exactly this code');
  else {
    const changed = git(['diff-tree', '-r', '--name-only', seen, now]);
    if (!inReviewOf(step)) fail(`code changed after the full verify, run it again:\n${changed}`);
    if (!requiredSteps().includes(step)) {
      console.log(`tab3-checks: changed by the review, covered by the next full run:\n${changed}`);
    } else if (fullRun(`${step}.review`, `autobuild/reports/${step}.review.md`) !== now) {
      fail(`code changed after the full verify of the review, run it again:\n${changed}`);
    } else console.log('tab3-checks: the full verify of the review saw exactly this code');
  }
} else if (command === 'reading') {
  checkReading(...args);
} else if (command === 'review-f') {
  const [step] = args;
  if (!requiredSteps().includes(step)) fail(`${step} has no required review`);
  if (!inReviewOf(step)) console.log(`tab3-checks: not in the review of ${step}`);
  else {
    const report = text(`autobuild/reports/${step}.review.md`);
    for (const frozen of ['packages/db/test/contract/platform-api.test.ts', 'docs/contracts/tenancy.md']) {
      if (required().guard.includes(step) && !report.includes(frozen)) fail(`the review report does not name ${frozen}`);
    }
    if (!/^Own fault: .{20,}/m.test(report)) fail('the review report lacks "Own fault: <what was planted, what saw it>"');
    const model = /^Model: (fable|opus)\b/m.exec(report)?.[1];
    if (!model) fail('the review report lacks the line "Model: fable" or "Model: opus"');
    const gap = sinceFault(step);
    if (gap) fail(gap);
    const planned = planOf().steps.find((x) => x.id === step).review.model;
    if (model !== planned) fail(`the report says ${model}, the plan ran the review on ${planned}`);
    const fault = model === 'opus' ? opusFault(step) : null;
    if (fault) fail(fault);
    console.log(`tab3-checks: the review of ${step} ran on ${model}`);
  }
} else if (command === 'added-only') {
  const [step, ...files] = args;
  const base = git(['log', '--reverse', '--format=%H', '-E', `--grep=^${step}: `]).split('\n')[0];
  if (!base) fail(`no commit of ${step}`);
  const removed = git(['diff', '--numstat', base, '--', ...files])
    .split('\n')
    .filter((l) => l && l.split('\t')[1] !== '0');
  if (removed.length > 0) fail(`lines were removed:\n${removed.join('\n')}`);
  console.log(`tab3-checks: only lines added to ${files.length} files since ${step}`);
} else if (command === 'opus') {
  const [id] = args;
  editPlan(
    (c) => (c?.id === id && c.phase === 'build' && c.attempt > 1 ? '' : `${id} has no failed attempt`),
    (plan) => Object.assign(plan.steps.find((x) => x.id === id), { model: 'opus', effort: 'high' }),
  );
} else if (command === 'reviewed') {
  const steps = required()[args[0]] ?? fail(`usage: reviewed ${Object.keys(required()).join('|')}`);
  for (const step of steps) {
    const fault = reviewFault(step);
    if (fault) fail(fault);
  }
  console.log(`tab3-checks: the required review of ${steps.join(' and ')} was made`);
} else if (command === 'same-as-reviewed') {
  const steps = required()[args[0]] ?? fail(`usage: same-as-reviewed ${Object.keys(required()).join('|')}`);
  // The last one read what had changed since the one before it (`sinceFault`).
  const step = steps.at(-1);
  const seen = [`${step}.review`, step].map((run) => json(`autobuild/reports/${run}.verify.json`)?.tree);
  const now = codeTree();
  if (!seen.includes(now)) {
    const changed = git(['diff-tree', '-r', '--name-only', seen.find(Boolean) ?? fail(`no full verify of ${step}`), now]);
    fail(`code changed after the required review of ${step}, so that review is due again (TAB3-session.md):\n${changed}`);
  }
  console.log(`tab3-checks: the code is the code that the review of ${step} left`);
} else if (command === 'found') {
  const dir = '.tmp/experiments-found';
  const all = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')) : [];
  const open = all.filter((f) => !json(`${dir}/${f}`).closed);
  if (open.length > 0) fail(`the KPI harness holds open findings: ${open.join(', ')}`);
  const line = /^Found: .*$/m.exec(text(`autobuild/reports/${args[0]}.md`))?.[0] ?? fail('the report lacks the line "Found: …"');
  const silent = all.map((f) => f.slice(0, -5)).filter((id) => json(`${dir}/${id}.json`).step === args[0] && !line.includes(id));
  if (silent.length > 0) fail(`the line "Found:" does not name ${silent.join(', ')}`);
  console.log(`tab3-checks: ${all.length} findings, none open`);
} else if (command === 'fable') {
  const [way, step, usage] = args;
  const isReading = /^[0-9]{1,3}(\.[0-9]+)?$/.test(usage ?? '');
  if (!['on', 'skip', 'off'].includes(way) || !requiredSteps().includes(step)) {
    fail(`usage: fable on|skip|off ${requiredSteps().join('|')} [usage %|unreadable]`);
  }
  if (way === 'on' && !(isReading && Number(usage) < FABLE_CEILING)) fail(`fable on needs a reading under ${FABLE_CEILING}`);
  if (way === 'skip' && usage !== 'unreadable' && !(isReading && Number(usage) >= FABLE_CEILING)) {
    fail(`fable skip needs a reading of ${FABLE_CEILING} or more, or "unreadable"`);
  }
  const s = json('autobuild/state.json');
  const isReview = (c) => c?.id === step && c.phase === 'review';
  editPlan(
    (c) =>
      isReview(c) || (way === 'off' && s.steps?.[step]?.status === 'done' && !c)
        ? ''
        : `only when the review of ${step} is the next action${way === 'off' ? ', or is done and no other step has begun' : ''}`,
    (plan) => {
      plan.models = ['haiku', 'sonnet', 'opus', ...(way === 'on' ? ['fable'] : [])];
      const review = plan.steps.find((x) => x.id === step).review;
      review.model = way === 'on' ? 'fable' : 'opus';
      const { models } = plan.notes;
      if (way !== 'off') models.fable_usage = { ...models.fable_usage, [step]: usage === 'unreadable' ? usage : Number(usage) };
      else if (s.steps?.[step]?.status !== 'done') console.log(`the review of ${step} now runs on opus: record why with "fable skip ${step} <usage %>|unreadable"`);
    },
    way !== 'on',
  );
} else {
  fail(
    'commands: needs, reviewed, same-as-reviewed, found, told, report, passed, untouched, tab2-files, names, attacks, verified, reading, review-f, added-only, opus, fable',
  );
}
