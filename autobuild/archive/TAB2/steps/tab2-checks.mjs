// The gate commands of track TAB2 that no package script covers.
//   node autobuild/steps/tab2-checks.mjs tree <mark> …
//     fails unless the files another branch brings are in the tree. Marks: TAB7, or a step of TAB1
//     (`TAB1S08`: the files that step makes). See MARKS below.
//   node autobuild/steps/tab2-checks.mjs report <step> '<Line:>' …
//     fails unless autobuild/reports/<step>.md has a line that starts with each text.
//   node autobuild/steps/tab2-checks.mjs passed <min> <test file or folder> …
//     runs the tests and fails unless at least <min> passed and none was skipped or left as todo.
//   node autobuild/steps/tab2-checks.mjs named '<text>|<text>' <test file or folder> …
//     runs the tests and fails unless a passed case has each text in its full name. `MS01..28` stands
//     for `MS01`, `MS02` … `MS28`, also inside a longer text.
//   node autobuild/steps/tab2-checks.mjs attacks <first> <last> <test file> …
//     runs the files and fails unless each `TAB2 attack <n>:` from first to last has a passed case.
//   node autobuild/steps/tab2-checks.mjs types <file> …
//     checks the types of the test files that no package's typecheck covers (tab2-types.json), and fails
//     unless each named file is among them.
//   node autobuild/steps/tab2-checks.mjs verified <step>
//     fails unless one full `pnpm verify` (tab2-verify.sh) ended with exit 0, the report has its line with
//     the same seconds, and in the build phase the code is the code that run saw (what a review changes is
//     covered by the next full run). It also does what `kept-out` does.
//   node autobuild/steps/tab2-checks.mjs kept-out
//     fails when the step changed a file of track TAB3 or a migration outside 4310 to 4319.
//   node autobuild/steps/tab2-checks.mjs reading <step> KTB4-tick
//     fails unless docs/acceptance/experiments.json holds a complete reading of this code, equal to
//     autobuild/kpi.json and to the report line. A miss or "not measured" with its reason passes.
//     TAB2S12 may use the reading of TAB2S11b as long as no code changed since.
//   node autobuild/steps/tab2-checks.mjs review-f <step>
//     in the review phase of TAB2S10b or TAB2S09: the report names the frozen file and the model it ran on,
//     and a review on opus has its line in autobuild/FABLE_OWED.md.
//   node autobuild/steps/tab2-checks.mjs model <step>
//     prints the model the plan gives the review of that step now.
// For the track session only, while the run is paused and no action is issued (plan.json, notes.session):
//   opus <step>            a sonnet step failed once: its next attempt runs on opus at high
//   fable <step> on        TAB2S10b or TAB2S09 is built and its review is the next action: it runs on fable
//   fable <step> off       that review is over: fable leaves plan.models again, so no other step can reach it
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
process.chdir(root);

const FABLE_REVIEWS = ['TAB2S10b', 'TAB2S09'];
const FROZEN = 'packages/db/test/contract/platform-api.test.ts';
/** What proves that another track's work is in the tree. The files are named by that track's briefs. */
const MARKS = {
  TAB7: ['packages/experiment-rules/src/index.ts', 'packages/experiment-rules/src/verdict.ts'],
  TAB1S04b: [
    'packages/experiments/src/index.ts',
    'packages/db/migrations/platform/4300_experiments.sql',
    'packages/db/migrations/tenant/4301_tenant_experiments.sql',
    'packages/db/migrations/platform/4303_experiments_functions.sql',
    'packages/server/src/experiments/kinds.ts',
  ],
  TAB1S06: [
    'packages/server-admin/src/experiments/store.ts',
    'packages/server/src/experiments/moves.ts',
    'packages/server/src/experiments/row.ts',
    'packages/server/src/experiments/tenant-store.ts',
  ],
  TAB1S07: [
    'packages/server/src/experiments/open.ts',
    'packages/server/src/experiments/units.ts',
    'packages/server/src/experiments/tenant-units.ts',
  ],
  TAB1S08: [
    'packages/server-admin/src/experiments/tick.ts',
    'packages/server/src/experiments/tenant-tick.ts',
    'packages/server/test/isolation-jobs/experiments.ts',
  ],
  TAB1S09: [
    'packages/server-admin/src/procedures/experiments.ts',
    'packages/server-admin/src/experiments/staff-read.ts',
  ],
  TAB1S10: ['tools/kpi/experiments.mjs', 'tools/kpi/experiments-child.ts'],
  TAB1S12: ['docs/acceptance/experiments.json'],
};
/** Files of track TAB3, which is built beside this one. */
const TAB3 =
  /^(packages\/(server|server-admin)\/src\/experiments\/(policy|gate|arm|touch|recheck|apply|watch)\.ts|packages\/db\/migrations\/(platform|tenant)\/432\d_.*)$/;
const MIGRATION = /^packages\/db\/migrations\/(platform|tenant)\/(\d{4})_/;

function fail(message) {
  console.error(`tab2-checks: ${message}`);
  process.exit(1);
}

function runTests(files) {
  mkdirSync('.tmp/tab2', { recursive: true });
  const out = `.tmp/tab2/tests-${process.pid}.json`;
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
  mkdirSync('.tmp/tab2', { recursive: true });
  const index = join(root, '.tmp', 'tab2', `index-${process.pid}`);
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
const current = () => json('autobuild/state.json')?.current ?? null;
const inReviewOf = (step) => current()?.id === step && current()?.phase === 'review';
const planned = (step) =>
  json('autobuild/plan.json')?.steps.find((x) => x.id === step) ?? fail(`no step ${step}`);

/** What the working tree changes against the last commit, new and deleted files included. */
const changedFiles = (paths = []) =>
  [
    git(['diff', '--name-only', 'HEAD', '--', ...paths]),
    git(['ls-files', '-o', '--exclude-standard', '--', ...paths]),
  ]
    .join('\n')
    .split('\n')
    .filter(Boolean);

/** This track keeps out of TAB3's files and out of every migration number but its own. */
function keptOut() {
  const files = changedFiles(['packages']);
  const bad = files.filter((f) => {
    const nr = Number(MIGRATION.exec(f)?.[2] ?? 4310);
    return TAB3.test(f) || nr < 4310 || nr > 4319;
  });
  if (bad.length > 0) fail(`files of another track were changed:\n  ${bad.join('\n  ')}`);
}

/** The recorded full run `run`, checked against the line of `report`; answers the code it saw. */
function fullRun(run, report) {
  const file = `autobuild/reports/${run}.verify.json`;
  const r = json(file);
  if (!r) fail(`${file} is missing: bash autobuild/steps/tab2-verify.sh start ${run}`);
  if (r.run !== run || r.exit !== 0) fail(`${file}: exit ${r.exit}`);
  if (!(r.testFiles > 1000)) fail(`${file}: ${r.testFiles} test files, so it was no full run`);
  if (r.treeAfter !== r.tree) fail('code changed while the full verify ran: run it again');
  const log = `.tmp/tab2/verify-${run}.log`;
  const end = `VERIFY-END exit 0 in ${r.seconds} s`;
  if (existsSync(log) && !text(log).trimEnd().endsWith(end)) fail(`${log} does not end with "${end}"`);
  const line = /^Verify: exit 0 in ([0-9]+) s/m.exec(text(report));
  if (Number(line?.[1]) !== r.seconds) fail(`${report} lacks "Verify: exit 0 in ${r.seconds} s"`);
  return r.tree;
}

/** What a complete reading of the size run holds, and when it meets its target. */
const READINGS = {
  'KTB4-tick': {
    size: { tenants: 5000, tenantTests: 10_000, platformTests: 200, units: 10_000_000 },
    counts: { platformTicks: 60, tenantTicks: 5000, dueUnits: 10_000, verdictPasses: 5 },
    fields: ['platformMaxMs', 'tenantP95Ms', 'roundMinutes', 'workers'],
    met: (r) =>
      r.value <= 2000 &&
      r.counts.tenantP95Ms <= 1000 &&
      r.counts.roundMinutes <= 15 &&
      r.counts.workers === 2,
  },
};

function checkReading(step, kpi) {
  const want = READINGS[kpi] ?? fail(`no such reading: ${kpi}`);
  const file = 'docs/acceptance/experiments.json';
  const r = json(file)?.[kpi] ?? fail(`${file} has no ${kpi}`);
  const kept = json('autobuild/kpi.json')?.[kpi] ?? fail(`autobuild/kpi.json has no ${kpi}`);
  if (kept.value !== r.value || kept.pass !== r.pass) fail(`${kpi}: kpi.json and ${file} differ`);
  const paths = ['packages', 'apps', 'tools', 'templates', 'package.json', 'pnpm-lock.yaml'];
  if (r.step === step) {
    const late = changedFiles(paths)
      .filter((f) => !f.includes('/test/') && existsSync(f))
      .filter((f) => statSync(f).mtimeMs > Date.parse(r.at));
    if (!Number.isFinite(Date.parse(r.at)) || late.length > 0) {
      fail(`${kpi} was measured before the last change: ${late.join(', ') || 'no time'}`);
    }
  } else if (step === 'TAB2S12' && r.step === 'TAB2S11b') {
    const at = git(['log', '-1', '--format=%H', '--', file]);
    const changed = git(['diff', '--name-only', at, '--', ...paths])
      .split('\n')
      .filter((f) => f && !f.includes('/test/'));
    if (changed.length > 0) {
      fail(`${kpi} must be measured again, code changed since TAB2S11b:\n${changed.join('\n')}`);
    }
  } else fail(`${kpi} was measured by ${r.step}, not ${step}`);
  let verdict;
  if (r.value === null) {
    if (r.pass !== false || String(r.reason ?? '').length < 15) fail(`${kpi}: null needs a reason`);
    verdict = 'not measured';
  } else {
    if (!(Number.isFinite(r.value) && r.value >= 0)) fail(`${kpi}: value ${r.value}`);
    for (const part of ['size', 'counts']) {
      for (const [k, least] of Object.entries(want[part])) {
        if (!(r[part]?.[k] >= least)) fail(`${kpi}: ${part}.${k} is ${r[part]?.[k]}, not ${least}`);
      }
    }
    for (const k of want.fields) if (r.counts[k] === undefined) fail(`${kpi}: counts.${k} is missing`);
    if (r.pass !== want.met(r)) fail(`${kpi}: pass is ${r.pass}, the figures say ${want.met(r)}`);
    verdict = r.pass ? 'target met' : 'target missed';
  }
  const report = `autobuild/reports/${step}.md`;
  const line = text(report)
    .split('\n')
    .find((l) => l.startsWith(`${kpi}: `));
  const starts = r.value === null ? `${kpi}: not measured` : `${kpi}: ${r.value} `;
  if (!line?.startsWith(starts) || !line.includes(verdict)) {
    fail(`${report} needs a line that starts with "${starts.trim()}" and says "${verdict}"`);
  }
  console.log(`tab2-checks: ${kpi} ${r.value ?? 'not measured'}, ${verdict} (${r.step}, ${r.at})`);
}

/** Changes autobuild/plan.json between two actions of a paused run. */
function editPlan(allowed, change) {
  const s = json('autobuild/state.json');
  const c = s?.current;
  if (s?.status !== 'paused') fail('only while the run is paused: node autobuild/ab.mjs pause "<why>"');
  if (c?.issued) fail(`an action of ${c.id} is issued: let it finish and run its gate first`);
  const why = allowed(c);
  if (why) fail(why);
  const plan = json('autobuild/plan.json');
  change(plan);
  writeFileSync('autobuild/plan.json', `${JSON.stringify(plan, null, 2)}\n`);
  const r = spawnSync('node', ['autobuild/ab.mjs', 'validate'], { encoding: 'utf8' });
  if (JSON.parse(r.stdout).result !== 'valid') fail(`the plan is not valid now:\n${r.stdout}`);
  console.log(
    'autobuild/plan.json changed. Now: git add autobuild/plan.json && git commit (with the trailer), then node autobuild/ab.mjs resume',
  );
}

const [command, ...args] = process.argv.slice(2);
if (command === 'tree') {
  if (args.length === 0) fail('usage: tree <mark> …');
  const missing = args.flatMap((mark) =>
    (MARKS[mark] ?? fail(`unknown mark ${mark}`)).filter((f) => !existsSync(f)).map((f) => `${mark}: ${f}`),
  );
  if (missing.length > 0) fail(`another branch is not in the tree yet:\n  ${missing.join('\n  ')}`);
  console.log(`tab2-checks: ${args.join(', ')} in the tree`);
} else if (command === 'report') {
  const [step, ...lines] = args;
  const have = text(`autobuild/reports/${step}.md`).split('\n');
  const missing = lines.filter((l) => !have.some((t) => t.startsWith(l)));
  if (missing.length > 0) fail(`autobuild/reports/${step}.md lacks: ${missing.join(' | ')}`);
  console.log(`tab2-checks: ${lines.length} report lines found`);
} else if (command === 'passed') {
  const [min, ...files] = args;
  if (!(Number(min) > 0) || files.length === 0) fail('usage: passed <min> <test file> …');
  const n = runTests(files).length;
  if (n < Number(min)) fail(`${n} tests passed, at least ${min} asked`);
  console.log(`tab2-checks: ${n} tests passed`);
} else if (command === 'named') {
  const [texts, ...files] = args;
  if (!texts || files.length === 0) fail("usage: named '<text>|<text>' <test file> …");
  const names = runTests(files).map((c) => c.fullName);
  const each = texts.split('|').flatMap((t) => {
    const m = /^(.*?)(\d+)\.\.(\d+)(.*)$/.exec(t);
    if (!m) return [t];
    const [, before, from, to, after] = m;
    return Array.from(
      { length: Number(to) - Number(from) + 1 },
      (_, i) => `${before}${String(Number(from) + i).padStart(from.length, '0')}${after}`,
    );
  });
  const missing = each.filter((t) => !names.some((n) => n.includes(t)));
  if (missing.length > 0) fail(`no passed case with: ${missing.join(' | ')}`);
  console.log(`tab2-checks: ${names.length} tests passed, every asked name among them`);
} else if (command === 'attacks') {
  const [first, last, ...files] = args;
  if (!(Number(first) > 0) || !(Number(last) >= Number(first)) || files.length === 0) {
    fail('usage: attacks <first> <last> <test file> …');
  }
  const titles = runTests(files).map((c) => c.title);
  const missing = [];
  for (let n = Number(first); n <= Number(last); n++) {
    if (!titles.some((t) => t.startsWith(`TAB2 attack ${n}: `))) missing.push(n);
  }
  if (missing.length > 0) fail(`no passed case "TAB2 attack <n>: …" for ${missing.join(', ')}`);
  console.log(`tab2-checks: attacks ${first} to ${last} each have a passed case`);
} else if (command === 'verify-run') {
  const [run] = args;
  const log = `.tmp/tab2/verify-${run}.log`;
  mkdirSync('.tmp/tab2', { recursive: true });
  const record = `autobuild/reports/${run}.verify.json`;
  rmSync(record, { force: true });
  rmSync('.tmp/verify/vitest.json', { force: true });
  spawnSync('pg_ctlcluster', ['16', 'main', 'start']);
  // Not part of the timed run: a packed test database.
  spawnSync('runuser', ['-u', 'postgres', '--', 'vacuumdb', '--full', '--analyze', '-q', '-d', 'erp_test']);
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
} else if (command === 'types') {
  if (args.length === 0) fail('usage: types <file> …');
  const project = ['-p', 'autobuild/steps/tab2-types.json'];
  const listed = spawnSync('pnpm', ['exec', 'tsc', '--listFilesOnly', ...project], { encoding: 'utf8', maxBuffer: 1 << 28 });
  const have = new Set(listed.stdout.split('\n').map((f) => relative(root, f.trim())));
  const missing = args.filter((f) => !have.has(f));
  if (missing.length > 0) fail(`not among the files whose types are checked: ${missing.join(', ')}`);
  const r = spawnSync('pnpm', ['exec', 'tsc', '--noEmit', ...project], { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status !== 0) fail(`types:\n${(r.stdout + r.stderr).slice(-4000)}`);
  console.log(`tab2-checks: the types of ${args.join(', ')} hold`);
} else if (command === 'kept-out') {
  keptOut();
  console.log("tab2-checks: no file of track TAB3 and no other track's migration was changed");
} else if (command === 'verified') {
  const [step] = args;
  keptOut();
  const seen = fullRun(step, `autobuild/reports/${step}.md`);
  const now = codeTree();
  if (now === seen) console.log('tab2-checks: the full verify saw exactly this code');
  else {
    const changed = git(['diff-tree', '-r', '--name-only', seen, now]);
    if (!inReviewOf(step)) fail(`code changed after the full verify, run it again:\n${changed}`);
    console.log(`tab2-checks: changed by the review, covered by the next full run:\n${changed}`);
  }
} else if (command === 'reading') {
  checkReading(...args);
} else if (command === 'model') {
  console.log(planned(args[0]).review?.model ?? 'none');
} else if (command === 'review-f') {
  const [step] = args;
  if (!FABLE_REVIEWS.includes(step)) fail(`${step} has no review of this kind`);
  if (!inReviewOf(step)) console.log(`tab2-checks: not in the review of ${step}`);
  else {
    const report = text(`autobuild/reports/${step}.review.md`);
    if (!report.includes(FROZEN)) fail(`the review report does not name ${FROZEN}`);
    const model = /^Model: (fable|opus)\b/m.exec(report)?.[1];
    if (!model) fail('the review report lacks the line "Model: fable" or "Model: opus"');
    const want = planned(step).review.model;
    if (model !== want) fail(`the report says ${model}, the plan ran the review on ${want}`);
    if (model === 'opus' && !new RegExp(`\\b${step}\\b`).test(text('autobuild/FABLE_OWED.md'))) {
      fail(`the review ran on opus and autobuild/FABLE_OWED.md has no line for ${step}`);
    }
    console.log(`tab2-checks: the review ran on ${model} and names the frozen file`);
  }
} else if (command === 'opus') {
  const [id] = args;
  editPlan(
    (c) => (c?.id === id && c.phase === 'build' && c.attempt > 1 ? '' : `${id} has no failed attempt`),
    (plan) => Object.assign(plan.steps.find((x) => x.id === id), { model: 'opus', effort: 'high' }),
  );
} else if (command === 'fable') {
  const [id, state] = args;
  if (!FABLE_REVIEWS.includes(id) || !['on', 'off'].includes(state)) {
    fail(`usage: fable ${FABLE_REVIEWS.join('|')} on|off`);
  }
  editPlan(
    (c) =>
      state === 'on'
        ? c?.id === id && c.phase === 'review'
          ? ''
          : `only when ${id} is built and its review is the next action`
        : json('autobuild/state.json').steps?.[id]?.status === 'done' && !c
          ? ''
          : `only when ${id} is done and no other step has begun`,
    (plan) => {
      const on = state === 'on';
      plan.models = ['haiku', 'sonnet', 'opus', ...(on ? ['fable'] : [])];
      plan.steps.find((x) => x.id === id).review = { model: on ? 'fable' : 'opus', effort: 'high' };
      if (!on) plan.notes.review_f_ran_on_fable = [...(plan.notes.review_f_ran_on_fable ?? []), id];
    },
  );
} else {
  fail('commands: tree, report, passed, named, attacks, types, verified, kept-out, reading, model, review-f, opus, fable');
}
