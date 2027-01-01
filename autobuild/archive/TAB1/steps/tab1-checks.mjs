// The gate commands of track TAB1 that no package script covers.
//   node autobuild/steps/tab1-checks.mjs told <home> <groups> <test file>
//     runs the test file and fails unless every story of the groups passed for that home. Titles are
//     `<home> ST<nn>: …` (packages/server-admin/test/experiments/stories, step TAB1S02).
//   node autobuild/steps/tab1-checks.mjs report <step> '<Line:>' …
//     fails unless autobuild/reports/<step>.md has a line that starts with each text.
//   node autobuild/steps/tab1-checks.mjs passed <min> <test file or folder> …
//     runs the tests and fails unless at least <min> passed and none was skipped or left as todo.
//   node autobuild/steps/tab1-checks.mjs draw [module]
//     asks `drawArm` for eight points computed by two other programs (brief of TAB1S01).
//   node autobuild/steps/tab1-checks.mjs verified <step>
//     fails unless one full `pnpm verify` (tab1-verify.sh) ended with exit 0, the report has its line with
//     the same seconds, and in the build phase the code is the code that run saw. In the review phase of
//     TAB1S11 changed code needs a second full run, `TAB1S11.review`.
//   node autobuild/steps/tab1-checks.mjs reading <step> KTB3|KTB4
//     fails unless docs/acceptance/experiments.json holds a complete reading of this code, equal to
//     autobuild/kpi.json and to the report line. A miss or "not measured" with its reason passes.
//   node autobuild/steps/tab1-checks.mjs attacks <first> <last> <test file> …
//     runs the files and fails unless each `TAB1 attack <n>:` from first to last has a passed case.
//   node autobuild/steps/tab1-checks.mjs review-f
//     in the review phase of TAB1S11: the report names the frozen file and the model it ran on.
// For the track session only (plan.json, notes.models): `opus <step>`, `fable on`, `fable off`.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
process.chdir(root);

const range = (from, to) =>
  Array.from({ length: to - from + 1 }, (_, i) => `ST${String(from + i).padStart(2, '0')}`);
const GROUPS = { life: range(1, 20), index: range(21, 22), units: range(23, 30) };
/** Stories that a home does not have: a tenant's units are never taken over (no person row). */
const NOT_IN = { tenant: ['ST29', 'ST30'], platform: ['ST21', 'ST22'], memory: [] };

function fail(message) {
  console.error(`tab1-checks: ${message}`);
  process.exit(1);
}

function runTests(files) {
  mkdirSync('.tmp/tab1', { recursive: true });
  const out = `.tmp/tab1/tests-${process.pid}.json`;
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
  mkdirSync('.tmp/tab1', { recursive: true });
  const index = join(root, '.tmp', 'tab1', `index-${process.pid}`);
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

/** The recorded full run `run`, checked against the line of `report`; answers the code it saw. */
function fullRun(run, report) {
  const file = `autobuild/reports/${run}.verify.json`;
  const r = json(file);
  if (!r) fail(`${file} is missing: bash autobuild/steps/tab1-verify.sh start ${run}`);
  if (r.run !== run || r.exit !== 0) fail(`${file}: exit ${r.exit}`);
  if (!(r.testFiles > 1000)) fail(`${file}: ${r.testFiles} test files, so it was no full run`);
  if (r.treeAfter !== r.tree) fail('code changed while the full verify ran: run it again');
  const log = `.tmp/tab1/verify-${run}.log`;
  const end = `VERIFY-END exit 0 in ${r.seconds} s`;
  if (existsSync(log) && !text(log).trimEnd().endsWith(end)) fail(`${log} does not end with "${end}"`);
  const line = /^Verify: exit 0 in ([0-9]+) s/m.exec(text(report));
  if (Number(line?.[1]) !== r.seconds) fail(`${report} lacks "Verify: exit 0 in ${r.seconds} s"`);
  return r.tree;
}

/** What a complete reading of KTB 3 and KTB 4 holds, and when it meets its target. */
const READINGS = {
  KTB3: {
    size: { deals: 5000, platformTests: 200, tenantTests: 20, blocks: 10 },
    counts: { listCallsNone: 1000, listCallsOpen: 1000, homeCallsNone: 1000, homeCallsOpen: 1000 },
    fields: ['statementsNone', 'statementsOpen', 'plantedImportFound', 'importsOutside'],
    met: (r) =>
      r.value <= 1.05 &&
      r.counts.statementsNone === r.counts.statementsOpen &&
      r.counts.plantedImportFound === true &&
      r.counts.importsOutside === 0,
  },
  KTB4: {
    size: { tenants: 5000, tenantTests: 10_000, platformTests: 200, units: 10_000_000 },
    counts: { cachedCalls: 5000, freshCalls: 5000, tenantCalls: 1000 },
    fields: ['tenantP95Ms'],
    met: (r) => r.value <= 10,
  },
};

function checkReading(step, kpi) {
  const want = READINGS[kpi] ?? fail(`no such reading: ${kpi}`);
  const file = 'docs/acceptance/experiments.json';
  const r = json(file)?.[kpi] ?? fail(`${file} has no ${kpi}`);
  const kept = json('autobuild/kpi.json')?.[kpi] ?? fail(`autobuild/kpi.json has no ${kpi}`);
  if (kept.value !== r.value || kept.pass !== r.pass) fail(`${kpi}: kpi.json and ${file} differ`);
  // Fresh: measured in this step after its last change, or in TAB1S12 or its repair TAB1S12b on the code that stands now.
  const paths = ['packages', 'apps', 'tools', 'templates', 'package.json', 'pnpm-lock.yaml'];
  if (r.step === step) {
    const names = [
      git(['diff', '--name-only', 'HEAD', '--', ...paths]),
      git(['ls-files', '-o', '--exclude-standard', '--', ...paths]),
    ].join('\n');
    const late = names
      .split('\n')
      .filter((f) => f && !f.includes('/test/') && existsSync(f))
      .filter((f) => statSync(f).mtimeMs > Date.parse(r.at));
    if (!Number.isFinite(Date.parse(r.at)) || late.length > 0) {
      fail(`${kpi} was measured before the last change: ${late.join(', ') || 'no time'}`);
    }
  } else if (step === 'TAB1S13' && ['TAB1S12', 'TAB1S12b'].includes(r.step)) {
    const at = git(['log', '-1', '--format=%H', '--', file]);
    const changed = git(['diff', '--name-only', at, '--', ...paths]);
    if (changed) fail(`${kpi} must be measured again, code changed since ${r.step}:\n${changed}`);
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
  console.log(`tab1-checks: ${kpi} ${r.value ?? 'not measured'}, ${verdict} (${r.step}, ${r.at})`);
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
if (command === 'told') {
  const [home, groups, file] = args;
  if (!(home in NOT_IN) || !groups || !file) fail('usage: told <home> <groups> <test file>');
  const want = groups
    .split(',')
    .flatMap((g) => GROUPS[g] ?? fail(`unknown group ${g}`))
    .filter((id) => !NOT_IN[home].includes(id));
  const titles = runTests([file]).map((c) => c.fullName);
  const missing = want.filter((id) => !titles.some((t) => t.includes(`${home} ${id}: `)));
  if (missing.length > 0) fail(`no passed story ${missing.join(', ')} for the home ${home}`);
  console.log(`tab1-checks: ${want.length} stories passed for ${home}`);
} else if (command === 'report') {
  const [step, ...lines] = args;
  const have = text(`autobuild/reports/${step}.md`).split('\n');
  const missing = lines.filter((l) => !have.some((t) => t.startsWith(l)));
  if (missing.length > 0) fail(`autobuild/reports/${step}.md lacks: ${missing.join(' | ')}`);
  console.log(`tab1-checks: ${lines.length} report lines found`);
} else if (command === 'passed') {
  const [min, ...files] = args;
  if (!(Number(min) > 0) || files.length === 0) fail('usage: passed <min> <test file> …');
  const n = runTests(files).length;
  if (n < Number(min)) fail(`${n} tests passed, at least ${min} asked`);
  console.log(`tab1-checks: ${n} tests passed`);
} else if (command === 'draw') {
  const { drawArm } = await import(
    pathToFileURL(join(root, args[0] ?? 'packages/experiments/src/index.ts')).href
  );
  const A = '0190f200-0000-7000-8000-00000000ab01';
  const B = '0190f200-0000-7000-8000-00000000ab02';
  const P = 'user:0190f200-0000-7000-8000-000000000001';
  const points = [
    [A, 1, P, 9801],
    [A, 2, P, 118],
    [A, 3, P, 9950],
    [B, 1, P, 3383],
    [A, 1, '1', 4819],
    [A, 1, '2', 3789],
    [A, 1, '', 773],
    [A, 1, 'visitor:Zoë-東京-🙂', 8326],
  ];
  for (const [id, no, unit, point] of points) {
    // The point is the first of `b` when `a` holds exactly `point` parts, the last of `a` with one more.
    for (const [a, want] of [
      [point, 'b'],
      [point + 1, 'a'],
    ]) {
      const stages = [1, 2, 3].map((n) => ({
        no: n,
        from: '2026-12-23T00:00:00.000Z',
        shares: n === no ? { a, b: 10_000 - a } : { a: 5000, b: 5000 },
      }));
      const got = drawArm({ id, stages }, unit, no);
      if (got.version !== want || got.stage !== no || got.share !== (want === 'a' ? a : 10_000 - a)) {
        fail(`drawArm(${id}, ${unit}, ${no}) with a=${a}: ${JSON.stringify(got)}, not ${want}`);
      }
    }
  }
  console.log(`tab1-checks: ${points.length} fixed points of the draw hold`);
} else if (command === 'attacks') {
  const [first, last, ...files] = args;
  if (!(Number(first) > 0) || !(Number(last) >= Number(first)) || files.length === 0) {
    fail('usage: attacks <first> <last> <test file> …');
  }
  const titles = runTests(files).map((c) => c.title);
  const missing = [];
  for (let n = Number(first); n <= Number(last); n++) {
    if (!titles.some((t) => t.startsWith(`TAB1 attack ${n}: `))) missing.push(n);
  }
  if (missing.length > 0) fail(`no passed case "TAB1 attack <n>: …" for ${missing.join(', ')}`);
  console.log(`tab1-checks: attacks ${first} to ${last} each have a passed case`);
} else if (command === 'verify-run') {
  const [run] = args;
  const log = `.tmp/tab1/verify-${run}.log`;
  mkdirSync('.tmp/tab1', { recursive: true });
  const record = `autobuild/reports/${run}.verify.json`;
  rmSync(record, { force: true });
  rmSync('.tmp/verify/vitest.json', { force: true });
  spawnSync('pg_ctlcluster', ['16', 'main', 'start']);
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
} else if (command === 'verified') {
  const [step] = args;
  const seen = fullRun(step, `autobuild/reports/${step}.md`);
  const now = codeTree();
  if (now === seen) console.log('tab1-checks: the full verify saw exactly this code');
  else {
    const changed = git(['diff-tree', '-r', '--name-only', seen, now]);
    if (!inReviewOf(step)) fail(`code changed after the full verify, run it again:\n${changed}`);
    if (step !== 'TAB1S11') {
      console.log(`tab1-checks: changed by the review, covered by the next full run:\n${changed}`);
    } else if (fullRun('TAB1S11.review', 'autobuild/reports/TAB1S11.review.md') !== now) {
      fail(`code changed after the full verify of the review, run it again:\n${changed}`);
    } else console.log('tab1-checks: the full verify of the review saw exactly this code');
  }
} else if (command === 'reading') {
  checkReading(...args);
} else if (command === 'review-f') {
  if (!inReviewOf('TAB1S11')) console.log('tab1-checks: not in the review of TAB1S11');
  else {
    const report = text('autobuild/reports/TAB1S11.review.md');
    const frozen = 'packages/db/test/contract/platform-api.test.ts';
    if (!report.includes(frozen)) fail(`the review report does not name ${frozen}`);
    const model = /^Model: (fable|opus)\b/m.exec(report)?.[1];
    if (!model) fail('the review report lacks the line "Model: fable" or "Model: opus"');
    const planned = json('autobuild/plan.json').steps.find((x) => x.id === 'TAB1S11').review.model;
    if (model !== planned) fail(`the report says ${model}, the plan ran the review on ${planned}`);
    if (model === 'opus' && !/\bTAB1S11\b/.test(text('autobuild/FABLE_OWED.md'))) {
      fail('the review ran on opus and autobuild/FABLE_OWED.md has no line for TAB1S11');
    }
    console.log(`tab1-checks: the review ran on ${model} and names the frozen file`);
  }
} else if (command === 'opus') {
  const [id] = args;
  editPlan(
    (c) => (c?.id === id && c.phase === 'build' && c.attempt > 1 ? '' : `${id} has no failed attempt`),
    (plan) => Object.assign(plan.steps.find((x) => x.id === id), { model: 'opus', effort: 'high' }),
  );
} else if (command === 'fable') {
  const on = args[0] === 'on';
  if (!on && args[0] !== 'off') fail('usage: fable on|off');
  editPlan(
    (c) =>
      on
        ? c?.id === 'TAB1S11' && c.phase === 'review'
          ? ''
          : 'only when TAB1S11 is built and its review is the next action'
        : json('autobuild/state.json').steps?.TAB1S11?.status === 'done' && !c
          ? ''
          : 'only when TAB1S11 is done and no other step has begun',
    (plan) => {
      plan.models = ['haiku', 'sonnet', 'opus', ...(on ? ['fable'] : [])];
      plan.steps.find((x) => x.id === 'TAB1S11').review = { model: on ? 'fable' : 'opus', effort: 'high' };
      if (!on) plan.notes.review_f_ran_on = 'fable, high';
    },
  );
} else {
  fail('commands: told, report, passed, draw, attacks, verified, reading, review-f, opus, fable');
}
