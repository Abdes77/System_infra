// The two proofs of track TS7E (ORCHESTRATOR_NOTES.md, "Proofs"; orders 1263, 1214, 1031). Builders do
// not edit files under autobuild/ (autobuild/RULES.md, builder rule 11): `prove` writes the one line into
// the reports of a batch, nothing else does.
//
// <X> is a batch (B to H): one whole run for at most three steps, a full `pnpm verify` here or GitHub's
// run of the track's draft pull request. <S> is a step (TS7ES02a …): its measures, each alone, then
// typecheck, lint and check in one lane and beside it tests of every vitest project. Where the packages a
// step touches and their users would be above 90 % of all tests, these are the tests of `tests` in
// `STEPS`, those of the code the step changed, all of isolation and the contract folders, and the whole
// is owed by the batch; for the steps of `tools` all tests of what they touch and of what uses it.
//
//   node autobuild/steps/ts7e-batch.mjs run <X|S>        starts the run in the background; refuses while
//                                                        another test run or measure is running
//   node autobuild/steps/ts7e-batch.mjs wait <X|S> [s]   waits for its end, at most s seconds (540), and says
//                                                        how it ended; exit 3 while it is still running
//   node autobuild/steps/ts7e-batch.mjs gate <S>         the gate of a step, before and after its review: takes
//                                                        the record of a green run of exactly these files, else
//                                                        makes the run itself, in the foreground
//   node autobuild/steps/ts7e-batch.mjs baseline [f]     from the report of the last whole green run (default
//                                                        .tmp/verify/vitest.json): the tests that may be skipped
//                                                        and the files vitest never collects, by name, into
//                                                        autobuild/steps/ts7e-tests.json. For the orchestrator;
//                                                        without that file nothing here is judged or run.
//        … baseline --rerun <f> [--run <f>]              the whole run may hold red files when each of them ran
//                                                        whole and green in the later report --rerun. This alone
//                                                        takes such a run: it lists names and proves no step
//   node autobuild/steps/ts7e-batch.mjs whole [f]        whether the report of a whole run hides a skipped test
//                                                        or a file that did not run (the acceptance)
//   node autobuild/steps/ts7e-batch.mjs plan <X|S>       what `run` would run; starts nothing
//   node autobuild/steps/ts7e-batch.mjs repaired <X>     the product, test and tool files changed since the last
//                                                        commit, and the hash of the tree a review must name
//   node autobuild/steps/ts7e-batch.mjs github <X> [id]  judges GitHub's run (without a number the newest of
//                                                        the branch) for the batch, writes nothing but .tmp: exit 0 when it proves the batch, 3
//                                                        while it is going on, 1 when it proves nothing
//   node autobuild/steps/ts7e-batch.mjs prove <X>        after a run with exit 0: writes its line into the report
//                                                        of every step of the batch
//        … prove <X> --github <id>                       the same from GitHub's run, whose number, commit and
//                                                        jobs go into autobuild/reports/ts7e-batch-<X>.json
//   node autobuild/steps/ts7e-batch.mjs check <X>        the gate of the batch's last step
//
// A run lies in .tmp/ts7e-batch/<X|S>/: verify.log, exit (the exit code), vitest.json (a copy: every
// `tools/verify.mjs --only` empties .tmp/verify), run.json, and runs.jsonl with every run made.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { dirname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lanesFor, plan as lanePlan, run as runLanes } from '../../tools/verify-run.mjs';

const BATCHES = {
  B: ['TS7ES02a', 'TS7ES02b', 'TS7ES02c'],
  C: ['TS7ES03a', 'TS7ES03b', 'TS7ES03c'],
  D: ['TS7ES04', 'TS7ES05', 'TS7ES06a'],
  E: ['TS7ES06b', 'TS7ES07a', 'TS7ES07d'],
  F: ['TS7ES07b', 'TS7ES07c', 'TS7ES08a'],
  G: ['TS7ES08b', 'TS7ES08c', 'TS7ES09'],
  H: ['TS7ES10a', 'TS7ES10b', 'TS7ES11'],
};
/** The batch after this one: its first step may be built on this one before this one is proven. */
const NEXT = Object.values(BATCHES)[Object.keys(BATCHES).indexOf(process.argv[3]) + 1]?.[0];
/** A whole run has about 3,900 test files on 31 December 2026; fewer than this is not the whole. */
const MIN_FILES = 3_700;

const K1 = 'pnpm kpi:k1 --gate';
const K2 = 'pnpm kpi:k2 --gate';
const K4 = 'K4_STEP=TS7ES03b pnpm kpi:k4 --gate';
const REGIONS = 'pnpm kpi:regions --gate --quick';
const SIGNUP = 'ERP_SLOW_TESTS=1 pnpm test tools/dev/test/regions-signup.slow.test.ts';
/** All of isolation and the contract folders: in every run of a step that has `tests`. */
const ALWAYS = [
  'packages/server/test/isolation',
  ...['db', 'server', 'records', 'permissions', 'config', 'server-admin', 'blocks'].map(
    (name) => `packages/${name}/test/contract`,
  ),
];
const server = (...names) => names.map((name) => `packages/server/test/${name}`);
const DB = 'packages/db/test';
const ADMIN = 'packages/server-admin/test';
const JOBS = 'packages/jobs/test';
/**
 * `first`: measures, each alone, before the tests. `tests`: the folders and files of the code the step
 * changes, beside `ALWAYS`; what it changed without being named here is added (`foldersOf`), and the whole
 * is owed by the batch. `touches`, for a step without `tests`: folders of `packages`, `apps`, and
 * `tools`, which is no package but whose tests load the packages; their users are read from the
 * package.json files at each run.
 */
const STEPS = {
  TS7ES02a: { touches: ['packages/db', 'packages/jobs', 'packages/server', 'tools'] },
  TS7ES02b: { first: [K1], tests: [DB] },
  TS7ES02c: { tests: [DB] },
  TS7ES03a: { tests: [DB, ADMIN, 'tools/standby/test/tables.test.ts'] },
  TS7ES03b: {
    first: [K4, K1],
    tests: [DB, `${ADMIN}/restore/outside.test.ts`, 'tools/standby/test/tables.test.ts'],
  },
  TS7ES03c: { first: [K1], tests: [DB] },
  TS7ES04: {
    tests: [
      ...server('regions', 'background', 'jobs', 'usage-sweep', 'domains', 'billing', 'webhooks', 'feed'),
      ADMIN,
    ],
  },
  TS7ES05: { tests: server('regions', 'request-path', 'front-door', 'routes') },
  TS7ES06a: {
    tests: [
      ...server('provision-tenant.test.ts', 'auth', 'signup', 'regions', 'scim', 'sso', 'tenant-domain'),
      ...server('billing'),
      `${ADMIN}/tenants`,
    ],
  },
  TS7ES06b: {
    first: [SIGNUP, K1],
    tests: [
      ...server('regions', 'signup', 'billing', 'scim', 'tenant-domain', 'provision-tenant.test.ts'),
      DB,
      ADMIN,
      'tools/dev/test/regions-stack.test.ts',
    ],
  },
  TS7ES07a: {
    tests: [
      ...server('regions', 'request-path', 'tenant-domain', 'limits', 'billing', 'usage-sweep'),
      ...server('webhooks', 'connectors', 'inbox/channels', 'billing-stage', 'portal'),
      DB,
    ],
  },
  TS7ES07d: {
    tests: [
      ...server('regions', 'webhooks', 'connectors', 'inbox/channels', 'tenant-payments', 'jobs'),
      ...server('tenant-domain', 'request-path', 'domain-rules.test.ts'),
      JOBS,
    ],
  },
  TS7ES07b: {
    tests: [
      ...server('regions', 'shell', 'personal', 'money/fx-fetch.test.ts', 'money/fx-fetch-hardening.test.ts'),
      DB,
      ADMIN,
      'tools/regions/test',
    ],
  },
  TS7ES07c: {
    tests: [
      ...server('regions', 'signup', 'health', 'request-path'),
      DB,
      JOBS,
      'tools/standby/test/hosting.test.ts',
    ],
  },
  TS7ES08a: {
    first: [K2],
    tests: server('auth', 'regions', 'request-path', 'network', 'portal', 'sso', 'connectors'),
  },
  TS7ES08b: {
    first: [K1, K2],
    tests: [
      ...server('auth', 'regions', 'background', 'domains', 'network', 'notifications', 'portal'),
      ...server('procedures', 'scim', 'sso', 'handoff.test.ts', 'custom-domains-safety.test.ts'),
    ],
  },
  TS7ES08c: {
    tests: [...server('auth', 'regions', 'limits', 'request-path'), DB, 'tools/regions/test'],
  },
  TS7ES09: {
    tests: [
      ...server('regions', 'request-path', 'background', 'jobs', 'usage-sweep', 'domains', 'webhooks'),
      JOBS,
    ],
  },
  TS7ES10a: { touches: ['tools'], first: [REGIONS] },
  TS7ES10b: { touches: ['tools'], first: ['pnpm test:e2e:regions'] },
  TS7ES11: {
    first: [K1, K2, REGIONS],
    tests: [...server('regions', 'auth', 'request-path'), DB, ADMIN, JOBS],
  },
};

const self = fileURLToPath(import.meta.url);
const root = resolve(self, '../../..');
const [cmd, batch, arg] = process.argv.slice(2);
/** The tests that may be skipped and the files vitest never collects (`baseline`). */
const TESTS = join(root, 'autobuild/steps/ts7e-tests.json');
const steps = BATCHES[batch];
const step = STEPS[batch];
/** The batch that owes the whole run for this step. */
const owing = Object.keys(BATCHES).find((x) => BATCHES[x].includes(batch));
const die = (...lines) => {
  for (const l of lines) console.error(`ts7e-batch ${cmd ?? ''} ${batch ?? ''}: ${l}`);
  process.exit(1);
};
if (!steps && !step && !['baseline', 'whole'].includes(cmd)) {
  die(`name a batch (${Object.keys(BATCHES).join(', ')}) or a step (${Object.keys(STEPS).join(', ')})`);
}

const dir = join(root, '.tmp/ts7e-batch', steps || step ? batch : 'baseline');
const at = (name) => join(dir, name);
const text = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : null);
const json = (path) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
};
const report = (id) => join(root, 'autobuild/reports', `${id}.md`);

function git(args, env = {}) {
  const r = spawnSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, ...env },
    maxBuffer: 1 << 28,
  });
  if (r.status !== 0) die(`git ${args[0]} failed: ${r.stderr}`);
  return r.stdout.trim();
}

/** The records of a batch: autobuild/, docs/ without the frozen contracts. The gate checks them itself. */
const batchRecords = (f) => /^(autobuild|docs)\//.test(f) && !f.startsWith('docs/contracts/');
/**
 * What may differ between the run of a step and its gate: the step's own report and review, which
 * `pnpm check` reads, so the plan runs that one at both gates; and the state, which only ab.mjs writes.
 */
const stepRecords = (f) =>
  [`autobuild/reports/${batch}.md`, `autobuild/reports/${batch}.review.md`, 'autobuild/state.json'].includes(f);
/** Besides, the two files a measure writes its reading into. */
const measureRecords = (f) =>
  stepRecords(f) || ['autobuild/kpi.json', 'docs/KPI_LOG.md'].includes(f);

/** The hash of every file but `left`, of the working tree or of a commit. */
function tree(commit = null, left = steps ? batchRecords : stepRecords) {
  const tmp = mkdtempSync(join(tmpdir(), 'ts7e-tree-'));
  const env = { GIT_INDEX_FILE: join(tmp, 'index') };
  try {
    // From the commit, never from the index of the checkout: that one may hide a changed file
    // (`update-index --assume-unchanged`).
    git(['read-tree', commit ?? 'HEAD'], env);
    if (!commit) git(['add', '-A', '--', '.'], env);
    const records = git(['ls-files', '-z', '--', 'autobuild', 'docs'], env)
      .split('\0')
      .filter((f) => f && left(f));
    const r = spawnSync('git', ['update-index', '--force-remove', '-z', '--stdin'], {
      cwd: root,
      input: records.join('\0'),
      encoding: 'utf8',
      env: { ...process.env, ...env },
    });
    if (r.status !== 0) die(`git update-index failed: ${r.stderr}`);
    return git(['write-tree'], env);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
/** Since the batch's last step began, so that a repair committed for GitHub's run still counts as one. */
const changed = () => {
  const current = json(join(root, 'autobuild/state.json'))?.current;
  const from = current?.base && current.id === lastStep() ? current.base : 'HEAD';
  return git(['diff-tree', '-r', '--name-only', tree(from), tree()]).split('\n').filter(Boolean);
};
/**
 * What a run is bound to: the tree, and the two ignored files the programs read, by their hash alone.
 * No content of them is ever written down.
 */
function stamp(left) {
  const h = createHash('sha256').update(left ? tree(null, left) : tree());
  for (const name of ['.env', '.env.local']) {
    const file = join(root, name);
    h.update(`\0${name}\0`).update(existsSync(file) ? readFileSync(file) : 'none');
  }
  return h.digest('hex');
}

/** The lists of `baseline`; nothing is judged without them. */
function known() {
  const lists = json(TESTS);
  if (!lists?.skipped || !lists.notCollected) {
    die('autobuild/steps/ts7e-tests.json is missing: the orchestrator makes it with `ts7e-batch.mjs baseline`');
  }
  return lists;
}
const fileOf = (f) => f.name.replace(`${root}/`, '');
/** The tests of a report that neither passed nor failed: `{ [file]: { [name]: { count, reason } } }`. */
function skippedOf(v) {
  const out = {};
  for (const f of v.testResults ?? []) {
    for (const a of f.assertionResults ?? []) {
      if (a.status === 'passed' || a.status === 'failed') continue;
      out[fileOf(f)] ??= {};
      out[fileOf(f)][a.fullName] ??= { count: 0, reason: a.meta?.reason ?? a.note ?? null };
      out[fileOf(f)][a.fullName].count += 1;
    }
  }
  return out;
}
const countOf = (skipped) =>
  Object.values(skipped)
    .flatMap((names) => Object.values(names))
    .reduce((n, { count }) => n + count, 0);
/** What a green report hides: a test skipped that the baseline does not know, a file that did not run. */
function hidden(v, wanted) {
  const lists = known();
  const bad = [];
  const fresh = Object.entries(skippedOf(v)).flatMap(([file, names]) =>
    Object.entries(names)
      .filter(([name, { count }]) => count > (lists.skipped[file]?.[name]?.count ?? 0))
      .map(([name]) => `${file}: ${name}`),
  );
  if (fresh.length) bad.push(`${fresh.length} tests skipped that no earlier run skipped: ${fresh.slice(0, 8).join('; ')}`);
  const ran = new Set((v.testResults ?? []).map(fileOf));
  const silent = wanted.filter((f) => !ran.has(f) && !lists.notCollected.includes(f));
  if (silent.length) bad.push(`${silent.length} test files did not run: ${silent.slice(0, 8).join(', ')}`);
  if (wanted.length === 0) bad.push('no test file was to run');
  return bad;
}

/** Why the last run proves nothing, or an empty list; `run` is its record. */
function judge() {
  const run = json(at('run.json'));
  if (!run) return { bad: ['there is no finished run (.tmp/ts7e-batch)'] };
  const bad = [];
  const v = json(at('vitest.json'));
  if (run.exit !== 0 || text(at('exit'))?.trim() !== '0') bad.push(`the run ended with exit ${run.exit}`);
  if (!v) bad.push('the run left no vitest report');
  else {
    if (v.success !== true) bad.push('its vitest report does not say success');
    if (v.numFailedTests !== 0 || v.numFailedTestSuites !== 0) {
      bad.push(`${v.numFailedTests} tests and ${v.numFailedTestSuites} suites failed`);
    }
    if (v.numPassedTests !== run.passed) bad.push('its vitest report is of another run');
    if ((v.testResults ?? []).length < MIN_FILES) {
      bad.push(`only ${(v.testResults ?? []).length} test files ran: not the whole suite`);
    }
    bad.push(...hidden(v, testFiles(EVERYWHERE)));
  }
  if (run.tree !== run.treeAfter) bad.push('files changed while it ran');
  return { bad, run };
}

/** Every package by its name: its folder and the names of ours it uses. */
function packages() {
  const known = new Map();
  for (const side of ['packages', 'apps']) {
    for (const name of readdirSync(join(root, side))) {
      const j = json(join(root, side, name, 'package.json'));
      if (!j) continue;
      const uses = Object.keys({
        ...j.dependencies,
        ...j.devDependencies,
        ...j.peerDependencies,
        ...j.optionalDependencies,
      });
      known.set(j.name, { dir: `${side}/${name}`, uses });
    }
  }
  return known;
}

/** The files the step changed since it began, also those of its review; none while it is not running. */
function changedByStep() {
  const current = json(join(root, 'autobuild/state.json'))?.current;
  if (current?.id !== batch || !current.base) return [];
  return git(['diff-tree', '-r', '--name-only', tree(current.base), tree()]).split('\n').filter(Boolean);
}

const CODE = /\.(ts|tsx|mts|mjs|js|json)$/;
/** A relative path in quotes, and in a test also one from the root: `'../../server/src/x.ts'`. */
const RELATIVE = /['"`]((?:\.\.?\/)+[^'"`\s]*)['"`]/g;
const FROM_ROOT = /['"]((?:packages|apps|tools)\/[^'"\s]+)['"]/g;
/**
 * The packages with a file that imports or reads one of `dirs`, or one of the changed files of `tools`,
 * by its path: no package.json says so. Their own users are not followed.
 */
function readersOf(dirs, changedFiles) {
  const tools = new Set(changedFiles.filter((f) => f.startsWith('tools/')));
  const found = new Set();
  for (const file of git(['ls-files', '-co', '--exclude-standard', '--', 'packages', 'apps']).split('\n')) {
    const own = file.split('/').slice(0, 2).join('/');
    if (!CODE.test(file) || found.has(own) || dirs.has(own)) continue;
    const code = text(join(root, file));
    if (code === null) continue;
    const paths = [...code.matchAll(RELATIVE)].map((m) => normalize(join(dirname(file), m[1])));
    if (/(^|\/)test\/|\.test\./.test(file)) paths.push(...[...code.matchAll(FROM_ROOT)].map((m) => m[1]));
    if (paths.some((p) => tools.has(p) || (!p.startsWith('tools/') && dirs.has(p.split('/').slice(0, 2).join('/'))))) {
      found.add(own);
    }
  }
  return found;
}

/** The test folders and test files of the changed files, and those files no folder is known for. */
function testsOf(files) {
  const found = new Set();
  const unknown = [];
  for (const f of files) {
    const [side, name, , ...rest] = f.split('/');
    const code = /^(packages|apps)\/[^/]+\/src\//.test(f);
    const own = side === 'tools' ? `tools/${name}/test` : `${side}/${name}/test`;
    let hit = [];
    if (testFiles([f]).length) hit = [f];
    else if (/(^|\/)test\//.test(f)) hit = [dirname(f)];
    else if (code && `${side}/${name}` === 'packages/server') {
      // Its tests are a third of the repository: the folder or the file of the same name.
      const last = rest.at(-1).replace(/\.tsx?$/, '');
      const names = rest.length > 1 ? [rest[0], last] : [last];
      hit = names.flatMap((n) => [`${own}/${n}`, `${own}/${n}.test.ts`]);
    } else if (code || side === 'tools') hit = [own];
    hit = hit.filter((h) => testFiles([h]).length);
    for (const h of hit) found.add(h);
    if (!hit.length && (code || (side === 'tools' && /\.(mjs|ts|js)$/.test(f)))) unknown.push(f);
  }
  return { found, unknown };
}

/** The folders and files whose tests the step runs. */
function foldersOf() {
  const files = changedByStep();
  if (step.tests) {
    const named = [...step.tests, ...ALWAYS];
    const empty = step.tests.filter((d) => !testFiles([d]).length);
    if (empty.length) die(`no test lies in ${empty.join(', ')}: a folder moved, or the step did not write it`);
    const all = new Set([...named, ...testsOf(files).found]);
    return [...all].filter((d) => ![...all].some((o) => d !== o && d.startsWith(`${o}/`))).sort();
  }
  const known = packages();
  const dirs = new Set(step.touches);
  for (const f of files) {
    const [side, name] = f.split('/');
    if (side === 'tools') dirs.add('tools');
    if ((side === 'packages' || side === 'apps') && existsSync(join(root, side, name, 'package.json'))) {
      dirs.add(`${side}/${name}`);
    }
  }
  for (let size = -1; size !== dirs.size; ) {
    size = dirs.size;
    for (const { dir: at, uses } of known.values()) {
      if (uses.some((u) => dirs.has(known.get(u)?.dir))) dirs.add(at);
    }
  }
  for (const at of readersOf(dirs, files)) dirs.add(at);
  return [...dirs].sort();
}

const EVERYWHERE = ['packages', 'apps', 'tools'];
const isTest = (f) => /\.test\.tsx?$/.test(f) && !/\.(slow|replica)\.test\.tsx?$/.test(f);
/** The test files under `dirs` that a run collects: without the slow ones and those of the standby. */
const testFiles = (dirs) =>
  git(['ls-files', '-co', '--exclude-standard', '--', ...dirs])
    .split('\n')
    .filter(isTest);

/** Why the step's last run does not stand for the files of now, or an empty list. */
function judgeStep() {
  const run = json(at('run.json'));
  if (!run) return { bad: ['no run of this step has ended'] };
  const bad = [];
  if (run.exit !== 0) bad.push(`the run ended with exit ${run.exit}${run.stopped ? ` (${run.stopped})` : ''}`);
  if (run.tree !== run.treeAfter) bad.push('files changed while it ran');
  if (run.tree !== stamp()) bad.push('files changed since the run');
  const missing = foldersOf().filter((d) => !run.folders?.includes(d));
  if (missing.length) bad.push(`the run left out ${missing.join(', ')}`);
  const without = (step.first ?? []).filter((c) => !run.first?.includes(c));
  if (without.length) bad.push(`the run left out ${without.join('; ')}`);
  const v = json(at('vitest.json'));
  if (!v) bad.push('the run left no vitest report');
  else {
    if (v.success !== true || v.numFailedTests !== 0 || v.numFailedTestSuites !== 0) {
      bad.push('its vitest report does not say success');
    }
    if (v.numPassedTests !== run.passed) bad.push('its vitest report is of another run');
    bad.push(...hidden(v, testFiles(run.folders ?? [])));
  }
  return { bad, run };
}

/** Changed code without a test folder of its own name: the builder runs its tests by hand and says which. */
const unknownOf = () => (step.tests ? testsOf(changedByStep()).unknown : []);
/** Why the report does not say which tests were run by hand for that code, or an empty list. */
function byHand() {
  const unknown = unknownOf();
  if (!unknown.length) return [];
  const lines = (text(report(batch)) ?? '').split('\n').filter((l) => l.startsWith('By hand:'));
  const files = /^By hand: (.+), exit 0$/.exec(lines[0] ?? '')?.[1].split(/[\s,`]+/).filter(Boolean) ?? [];
  const wrong = files.filter((f) => !/^(packages|apps|tools)\/\S+\.test\.tsx?$/.test(f) || !existsSync(join(root, f)));
  if (lines.length === 1 && files.length && !wrong.length) return [];
  return [
    `no test folder has the name of ${unknown.join(', ')}: the report needs one line "By hand: <their test files, from the root>, exit 0"${wrong.length ? ` (no test file: ${wrong.join(', ')})` : ''}`,
  ];
}

/** One run of the step, from its measures to its tests; writes the record and answers the exit code. */
async function runStep() {
  mkdirSync(dir, { recursive: true });
  for (const f of ['exit', 'run.json', 'vitest.json']) rmSync(at(f), { force: true });
  spawnSync('pg_ctlcluster', ['16', 'main', 'start'], { stdio: 'ignore' });
  const started = new Date();
  const folders = foldersOf();
  const first = step.first ?? [];
  const measured = stamp(measureRecords);
  const sh = (command, args) =>
    spawnSync(command, args, { cwd: root, stdio: 'inherit' }).status ?? 1;
  let exit = 0;
  let stopped = null;
  for (const command of first) {
    console.log(`\nts7e-batch ${batch}: ${command}`);
    exit = sh('sh', ['-c', command]);
    if (exit !== 0) {
      stopped = command;
      break;
    }
  }
  const before = stamp();
  if (exit === 0 && stamp(measureRecords) !== measured) {
    exit = 1;
    stopped = 'files changed while the measures ran';
  }
  if (exit === 0) {
    console.log(`\nts7e-batch ${batch}: all tests of ${folders.join(' ')}`);
    const pnpm = (...args) => ({ label: `pnpm ${args[0]}`, command: 'pnpm', args });
    // A filter of vitest is a part of a path: the closing slash keeps server/ apart from server-admin/.
    const test = pnpm(
      'test:contract',
      '--allowOnly=false',
      '--reporter=default',
      '--reporter=json',
      `--outputFile.json=${at('vitest.json')}`,
      ...folders.map((d) => (/\.test\.tsx?$/.test(d) ? d : `${d}/`)),
    );
    const phases = {
      ensure: { label: 'ensure', command: 'node', args: ['tools/db/ensure.mjs'], stream: true },
      typecheck: pnpm('typecheck'),
      lint: pnpm('lint'),
      check: pnpm('check'),
      test: { ...test, stream: true },
    };
    const planned = lanePlan(phases, lanesFor(availableParallelism()));
    exit = (await runLanes(planned, { cwd: root, inherit: true })).status;
  }
  const v = json(at('vitest.json'));
  const run = {
    step: batch,
    sha: git(['rev-parse', '--short=10', 'HEAD']),
    tree: before,
    treeAfter: stamp(),
    started: started.toISOString(),
    seconds: Math.round((Date.now() - started) / 1000),
    exit,
    stopped,
    first,
    folders,
    unknown: unknownOf(),
    files: v?.testResults?.length ?? 0,
    passed: v?.numPassedTests ?? 0,
    failed: v?.numFailedTests ?? null,
    skipped: v ? countOf(skippedOf(v)) : null,
    failedTests: redOf(v),
  };
  writeFileSync(at('exit'), `${run.exit}\n`);
  appendFileSync(at('runs.jsonl'), `${JSON.stringify(run)}\n`);
  writeFileSync(at('run.json'), `${JSON.stringify(run, null, 2)}\n`);
  return run.exit;
}

/** The red tests of a vitest report, by file and name. */
const redOf = (v) =>
  (v?.testResults ?? []).flatMap((f) => {
    const red = (f.assertionResults ?? []).filter((a) => a.status === 'failed');
    const name = f.name.replace(`${root}/`, '');
    if (red.length) return red.map((a) => `${name}: ${a.fullName}`);
    return f.status === 'failed' ? [`${name}: the file did not run`] : [];
  });
const told = (run) =>
  `${step.tests ? 'Selection' : 'Packages'}: exit 0 in ${run.seconds} s (${run.files} test files, ${run.passed} passed, ${run.skipped} skipped, none new; ${[...run.first, run.folders.join(' ')].join('; ')}); by hand, no folder of their name: ${run.unknown?.join(' ') || 'none'}; whole run owed by batch ${owing}`;

// ---------- GitHub's run of the draft pull request ----------

const REPO = 'repos/abdes77/system_infra';
const WORKFLOW = '.github/workflows/ci.yml';
/** What a landing pull request needs of it on 1 January 2027; main has `portal` since, read from the file. */
const JOBS_OF_PR = [
  'static',
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `tests (${n})`),
  'verify',
  ...[1, 2, 3].map((n) => `browser (${n})`),
  'second-factor',
  'e2e',
];
/** The record that is committed: the run, its commit, its jobs. */
const RECORD = join(root, 'autobuild/reports', `ts7e-batch-${batch}.json`);

function api(path, raw = false) {
  const r = spawnSync('gh', ['api', `${REPO}/${path}`], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status !== 0) die(`GitHub gave no answer to ${path}: ${(r.stderr || String(r.error ?? '')).trim().slice(0, 300)}`);
  if (raw) return r.stdout;
  try {
    return JSON.parse(r.stdout);
  } catch {
    return die(`GitHub's answer to ${path} is no JSON`);
  }
}

/** The jobs of ci.yml as it was at `sha`: those a pull request runs, and those of a push to main alone. */
function jobsAt(sha) {
  const yml = git(['show', `${sha}:${WORKFLOW}`]);
  const parts = yml.slice(yml.search(/^jobs:$/m)).split(/^ {2}(?=[\w-]+:$)/m).slice(1);
  const wanted = [];
  const main = [];
  for (const part of parts) {
    const name = /^[\w-]+/.exec(part)[0];
    if (/^ {4}name:/m.test(part)) die(`${WORKFLOW}: the job ${name} has a name of its own; teach this script`);
    const on = /^ {4}if: (.*)$/m.exec(part)?.[1];
    if (on?.includes("github.event_name == 'push'")) {
      main.push(name);
      continue;
    }
    if (on && on !== 'always()') die(`${WORKFLOW}: the job ${name} has a condition this script does not know`);
    const shards = /^ {6}matrix:\n {8}shard: \[([\d, ]+)\]\n/m.exec(part)?.[1];
    if (/^ {6}matrix:/m.test(part) && !shards) die(`${WORKFLOW}: the matrix of ${name} is new; teach this script`);
    wanted.push(...(shards ? shards.split(',').map((n) => `${name} (${n.trim()})`) : [name]));
  }
  const lost = JOBS_OF_PR.filter((n) => !wanted.includes(n));
  if (lost.length) die(`${WORKFLOW} at ${sha.slice(0, 10)} no longer has ${lost.join(', ')}`);
  return { wanted, main };
}

/** Why the run and its jobs, as GitHub gives them, are not the green run of `sha`. */
function judgeJobs(run, jobs) {
  const bad = [];
  const branch = json(join(root, 'autobuild/plan.json'))?.branch;
  if (run.path !== WORKFLOW) bad.push(`it is a run of ${run.path}`);
  if (run.event !== 'pull_request') bad.push(`it is a run of the event ${run.event}`);
  if (run.head_branch !== branch) bad.push(`it is a run of the branch ${run.head_branch}`);
  if (run.status !== 'completed' || run.conclusion !== 'success') bad.push(`it ended with ${run.conclusion ?? run.status}`);
  // A second attempt may hold jobs of the first: only a run that was green at once is a proof.
  if (run.run_attempt !== 1) bad.push(`it is attempt ${run.run_attempt}: start a new run instead`);
  const { wanted, main } = jobsAt(run.head_sha);
  for (const name of wanted) {
    const all = jobs.filter((j) => j.name === name);
    if (all.length !== 1) bad.push(`the job ${name} is there ${all.length} times`);
    else if (all[0].conclusion !== 'success') bad.push(`the job ${name}: ${all[0].conclusion ?? all[0].status}`);
  }
  for (const j of jobs) {
    if (j.head_sha !== run.head_sha) bad.push(`the job ${j.name} ran on ${j.head_sha}`);
    if (!wanted.includes(j.name) && !(main.includes(j.name) && j.conclusion === 'skipped')) {
      bad.push(`the job ${j.name} is not one of ${WORKFLOW}: ${j.conclusion ?? j.status}`);
    }
  }
  return bad;
}

const jobsOf = (run) => {
  const { total_count: total, jobs } = api(`actions/runs/${run.id}/jobs?filter=latest&per_page=100`);
  if (total !== jobs.length) die(`GitHub gave ${jobs.length} of ${total} jobs`);
  return jobs;
};

const PLAIN = /\x1b\[[0-9;]*m/g;
/** Why a job did not test exactly the files of `sha`: GitHub tests a pull request joined with its base. */
function judgeJoin(name, log, sha) {
  const [, head, base] = /HEAD is now at [0-9a-f]+ Merge ([0-9a-f]{40}) into ([0-9a-f]{40})\b/.exec(log) ?? [];
  if (head !== sha) return [`${name}: its log does not say that it tested ${sha.slice(0, 10)} (${head ?? 'no merge line'})`];
  const inside = spawnSync('git', ['merge-base', '--is-ancestor', base, sha], { cwd: root });
  if (inside.status === 0) return [];
  return [`${name}: it tested the commit joined with ${base.slice(0, 10)}, which it does not hold: other files than ours`];
}

/** One line per test file in a log of vitest: ` ✓  node  packages/x/test/a.test.ts (12 tests | 1 skipped) 8 ms`. */
const FILE_LINE =
  /^(?:\S+Z )? ([^\sA-Za-z0-9])\s+(?:\|?[\w-]+\|?\s+)?((?:packages|apps|tools)\/\S+\.test\.tsx?) \((\d+) tests?([^)]*)\)/;
const SUM_LINE = (word) => new RegExp(`^(?:\\S+Z )?\\s+${word}  (.*)\\((\\d+)\\)\\s*$`, 'm');
/** The test files of the shards against the lists of `baseline`. GitHub names no skipped test, only how many. */
function judgeTests(logs, sha) {
  const lists = known();
  const bad = [];
  const files = new Map();
  let passed = 0;
  let skipped = 0;
  for (const [name, log] of logs) {
    let seen = 0;
    let tests = 0;
    for (const line of log.split(/\r?\n/)) {
      const m = FILE_LINE.exec(line);
      if (!m) continue;
      seen += 1;
      tests += Number(m[3]);
      if (files.has(m[2])) bad.push(`${name}: ${m[2]} ran twice`);
      files.set(m[2], ['skipped', 'todo'].reduce((n, w) => n + Number(new RegExp(`(\\d+) ${w}`).exec(m[4])?.[1] ?? 0), 0));
    }
    const ofFiles = SUM_LINE('Test Files').exec(log);
    const ofTests = SUM_LINE('Tests').exec(log);
    if (!ofFiles || !ofTests) {
      bad.push(`${name}: its log has no sum of vitest`);
      continue;
    }
    if (Number(ofFiles[2]) !== seen || Number(ofTests[2]) !== tests) {
      bad.push(`${name}: its log names ${seen} files and ${tests} tests, its sum says ${ofFiles[2]} and ${ofTests[2]}`);
    }
    if (/failed/.test(ofFiles[1] + ofTests[1])) bad.push(`${name}: its sum names failed tests`);
    passed += Number(/(\d+) passed/.exec(ofTests[1])?.[1] ?? 0);
    skipped += ['skipped', 'todo'].reduce((n, w) => n + Number(new RegExp(`(\\d+) ${w}`).exec(ofTests[1])?.[1] ?? 0), 0);
  }
  if (files.size < MIN_FILES) bad.push(`only ${files.size} test files ran: not the whole suite`);
  const wanted = git(['ls-tree', '-r', '--name-only', sha, '--', ...EVERYWHERE]).split('\n').filter(isTest);
  const silent = wanted.filter((f) => !files.has(f) && !lists.notCollected.includes(f));
  if (silent.length) bad.push(`${silent.length} test files did not run: ${silent.slice(0, 8).join(', ')}`);
  const may = (f) => countOf({ [f]: lists.skipped[f] ?? {} });
  const fresh = [...files].filter(([f, n]) => n > may(f));
  if (fresh.length) {
    bad.push(`more tests skipped than in any earlier run: ${fresh.slice(0, 8).map(([f, n]) => `${f} (${n}, was ${may(f)})`).join('; ')}`);
  }
  return { bad, files: files.size, passed, skipped };
}

/** The files but the records that differ between two commits. */
const between = (a, b) =>
  git(['diff-tree', '-r', '--name-only', a, b]).split('\n').filter((f) => f && !batchRecords(f));
const subject = (sha) => git(['log', '-1', '--format=%s', sha]);

/**
 * Why a run on `sha` does not stand for this batch and the files of now. It must hold every step of the
 * batch as its gate left it. On top of them there may be the first step of the next batch alone, and a
 * repair of this one when the run was made after it; a merge or anything else makes it a run of other files.
 */
function judgeCommit(sha) {
  const bad = [];
  const inside = spawnSync('git', ['merge-base', '--is-ancestor', sha, 'HEAD'], { cwd: root });
  if (inside.status !== 0) return [`its commit ${sha.slice(0, 10)} is not in this branch`];
  const state = JSON.parse(git(['show', `${sha}:autobuild/state.json`]));
  for (const id of steps) if (state.steps?.[id]?.status !== 'done') bad.push(`${id} was not through its gates at ${sha.slice(0, 10)}`);
  if (bad.length) return bad;
  const [mine, repair] = [new RegExp(`^(${steps.join('|')}):`), lastStep()];
  const commits = git(['log', '--first-parent', '--format=%H%x09%s', 'HEAD']).split('\n').map((l) => l.split('\t'));
  const last = commits.find(([, title]) => mine.test(title))?.[0];
  if (!last) return ['this branch has no commit of a step of the batch'];
  if (spawnSync('git', ['merge-base', '--is-ancestor', last, sha], { cwd: root }).status !== 0) {
    return [`its commit ${sha.slice(0, 10)} is older than the batch's last commit ${last.slice(0, 10)}`];
  }
  const walk = (from, to, ids) => {
    for (const c of git(['rev-list', `${from}..${to}`]).split('\n').filter(Boolean)) {
      if (git(['rev-list', '--parents', '-1', c]).split(' ').length > 2) bad.push(`${c.slice(0, 10)} is a merge`);
      else if (between(`${c}^`, c).length && !ids.some((id) => subject(c).startsWith(`${id}:`))) {
        bad.push(`${c.slice(0, 10)} "${subject(c)}" changes files and belongs neither to the batch nor to ${NEXT ?? 'a next step'}`);
      }
    }
  };
  walk(last, sha, [NEXT, repair].filter(Boolean));
  const repaired = changed();
  if (repaired.length) {
    const other = git(['diff-tree', '-r', '--name-only', tree(sha), tree()]).split('\n').filter(Boolean);
    if (other.length) bad.push(`it ran without the repair, or something changed after it: ${other.slice(0, 8).join(', ')}`);
  } else walk(sha, 'HEAD', [NEXT].filter(Boolean));
  return bad;
}

const MARK = (sha) => sha.slice(0, 10);
const lineOfGithub = (r) => `Verify: exit 0 by GitHub's run ${r.run} (batch ${batch}, ${MARK(r.sha)}, ${r.passed} passed)`;

/** Judges the run `id` whole, its logs too. Ends the command with 3 while the run is going on. */
function judgeGithub(id) {
  if (!/^\d+$/.test(id ?? '')) die("name the number of GitHub's run");
  const run = api(`actions/runs/${id}`);
  const jobs = jobsOf(run);
  if (run.status !== 'completed') {
    const waiting = jobs.filter((j) => ['queued', 'waiting', 'pending'].includes(j.status));
    const since = Math.max(0, ...waiting.map((j) => Math.round((Date.now() - Date.parse(j.created_at)) / 60_000)));
    const red = jobs.filter((j) => j.conclusion && !['success', 'skipped'].includes(j.conclusion));
    console.log(`still going on: ${jobs.filter((j) => j.status === 'completed').length} of ${jobs.length} jobs ended, ${waiting.length} wait for a machine`);
    for (const j of red) console.log(`  ${j.name}: ${j.conclusion}`);
    if (since > 20) console.log(`  waiting for ${since} minutes: cancel it and make the run here (order 1031)`);
    process.exit(3);
  }
  if (spawnSync('git', ['cat-file', '-e', `${run.head_sha}^{commit}`], { cwd: root }).status !== 0) {
    die(`its commit ${run.head_sha} is not in this checkout`);
  }
  const bad = [...judgeCommit(run.head_sha), ...judgeJobs(run, jobs)];
  const record = {
    batch,
    run: run.id,
    sha: run.head_sha,
    branch: run.head_branch,
    url: run.html_url,
    started: run.run_started_at,
    ended: run.updated_at,
    conclusion: run.conclusion,
    jobs: Object.fromEntries(jobs.map((j) => [j.name, j.conclusion])),
  };
  if (!bad.length) {
    const read = jobs.filter((j) => /^(static|tests \(\d+\))$/.test(j.name));
    const logs = read.map((j) => [j.name, api(`actions/jobs/${j.id}/logs`, true).replace(PLAIN, '')]);
    for (const [name, log] of logs) bad.push(...judgeJoin(name, log, run.head_sha));
    const t = judgeTests(logs.filter(([name]) => name !== 'static'), run.head_sha);
    bad.push(...t.bad);
    Object.assign(record, { files: t.files, passed: t.passed, skipped: t.skipped });
  }
  mkdirSync(dir, { recursive: true });
  const log = (text(at('runs.jsonl')) ?? '').split('\n').filter(Boolean);
  if (!log.some((l) => JSON.parse(l).run === run.id)) {
    appendFileSync(at('runs.jsonl'), `${JSON.stringify({ ...record, bad })}\n`);
  }
  return { bad, record };
}

const lineOf = (run) => `Verify: exit 0 (batch ${batch}, ${run.sha}, ${run.passed} passed)`;
const OWED = `Full verify: owed by batch ${batch}`;

/** The step of the plan whose gate calls `check` for this batch: it has another id after a replan. */
function lastStep() {
  const plan = json(join(root, 'autobuild/plan.json'));
  const mine = (plan?.steps ?? []).filter((s) =>
    (s.checks ?? []).some((c) => String(c.cmd ?? c).includes(`ts7e-batch.mjs check ${batch}`)),
  );
  return mine.at(-1)?.id ?? `TS7ESV${batch}`;
}

/** A vitest report for `baseline`, its files named by this checkout; `name` says which one it was. */
function readReport(path) {
  const from = resolve(root, path);
  const v = json(from);
  if (!v?.testResults?.length) die(`no vitest report at ${from}`);
  if (!Number.isFinite(v.startTime)) die(`${path} does not say when it began`);
  const other = /^(.*?)\/(?:packages|apps|tools)\//.exec(v.testResults[0].name)?.[1];
  for (const f of v.testResults) f.name = f.name.replace(`${other}/`, `${root}/`);
  const sha256 = createHash('sha256').update(readFileSync(from)).digest('hex');
  return { v, name: { report: path, began: new Date(v.startTime).toISOString(), sha256 } };
}

/** Refuses when a file but the records changed since `began`: committed, not committed, or .env. */
function unchangedSince(began) {
  const last = git([
    'log', '-1', '--full-history', '--format=%ct %h', '--', '.', ':!autobuild', ':!docs', 'docs/contracts',
  ]).split(' ');
  if (Number(last[0]) * 1000 >= began) die(`the run is older than the last change (${last[1]})`);
  if (tree('HEAD', batchRecords) !== tree(null, batchRecords)) die('files are changed and not committed');
  for (const name of ['.env', '.env.local']) {
    const file = join(root, name);
    if (existsSync(file) && statSync(file).mtimeMs >= began) die(`${name} changed since the run`);
  }
}

/** Why the rerun does not stand for the red files of the run, or an empty list. */
function notRepeated(red, v, again) {
  const bad = [];
  if (again.success !== true || again.numFailedTests !== 0 || again.numFailedTestSuites !== 0) {
    bad.push(`the rerun is not green: ${again.numFailedTests} failed`);
  }
  if (again.startTime <= v.startTime) bad.push('the rerun is older than the run');
  const names = (f, only = () => true) => {
    const out = new Map();
    for (const a of f.assertionResults) if (only(a)) out.set(a.fullName, (out.get(a.fullName) ?? 0) + 1);
    return out;
  };
  const passed = (a) => a.status === 'passed';
  const skips = (a) => a.status !== 'passed' && a.status !== 'failed';
  const less = (one, other) => [...one].filter(([name, n]) => n > (other.get(name) ?? 0)).map(([name]) => name);
  for (const f of red) {
    const file = fileOf(f);
    const g = again.testResults.find((x) => fileOf(x) === file);
    if (!f.assertionResults.length) bad.push(`${file}: the run names none of its tests`);
    if (!g) {
      bad.push(`${file}: not in the rerun`);
      continue;
    }
    if (g.status !== 'passed') bad.push(`${file}: not green in the rerun`);
    const missing = less(names(f), names(g));
    if (missing.length) bad.push(`${file}: missing in the rerun: ${missing.slice(0, 5).join('; ')}`);
    const fresh = less(names(g, skips), names(f, skips));
    if (fresh.length) bad.push(`${file}: newly skipped in the rerun: ${fresh.slice(0, 5).join('; ')}`);
    const failed = less(names(f, (a) => !skips(a)), names(g, passed));
    if (failed.length) bad.push(`${file}: not passed in the rerun: ${failed.slice(0, 5).join('; ')}`);
    if (g.assertionResults.filter(passed).length < f.assertionResults.filter(passed).length) {
      bad.push(`${file}: fewer tests passed in the rerun`);
    }
  }
  return bad;
}

const going = () => existsSync(at('running')) && alive(text(at('running')));
function refuseBeside() {
  const ps = spawnSync('ps', ['-eo', 'pid=,args='], { encoding: 'utf8' }).stdout;
  const heavy = ps
    .split('\n')
    .filter((l) => /\bvitest\b|tools\/verify\.mjs|\bplaywright test\b|tools\/kpi\/|tools\/accept\/run/.test(l))
    .filter((l) => !/\b(ps|grep|tail|less) /.test(l) && !l.includes('ts7e-batch.mjs'));
  if (heavy.length) {
    die('nothing heavy may run beside it, and this does:', ...heavy.map((l) => l.trim().slice(0, 160)));
  }
}

const commands = {
  baseline() {
    const given = { run: '.tmp/verify/vitest.json', rerun: null };
    const args = process.argv.slice(3);
    if (args.length === 1 && !args[0].startsWith('--')) given.run = args[0];
    else {
      for (let i = 0; i < args.length; i += 2) {
        const name = args[i].replace(/^--/, '');
        if (!['--run', '--rerun'].includes(args[i]) || !args[i + 1] || args[i + 1].startsWith('--')) {
          die('usage: baseline [report] | baseline --rerun <report> [--run <report>]');
        }
        given[name] = args[i + 1];
      }
    }
    const run = readReport(given.run);
    const { v } = run;
    const files = v.testResults.length;
    if (files < MIN_FILES) die(`not a whole run: ${files} files`);
    const red = v.testResults.filter(
      (f) => f.status !== 'passed' || f.assertionResults.some((a) => a.status === 'failed'),
    );
    const green = v.success === true && v.numFailedTests === 0 && v.numFailedTestSuites === 0;
    if (green !== (red.length === 0)) die('the report contradicts itself about what failed');
    if (red.length && !given.rerun) {
      die(`not a green run: ${v.numFailedTests} failed in ${red.map(fileOf).join(', ')}`);
    }
    if (!red.length && given.rerun) die('the run is green: --rerun is for a run with red files');
    unchangedSince(v.startTime);
    const skipped = skippedOf(v);
    let rerun = null;
    if (red.length) {
      rerun = readReport(given.rerun);
      const bad = notRepeated(red, v, rerun.v);
      if (bad.length) die(...bad);
      // What a red file skips is read where it was green: a failed hook skips the cases behind it.
      const again = skippedOf(rerun.v);
      for (const f of red.map(fileOf)) {
        delete skipped[f];
        if (again[f]) skipped[f] = again[f];
      }
    }
    const ran = new Set(v.testResults.map(fileOf));
    const notCollected = testFiles(EVERYWHERE).filter((f) => !ran.has(f));
    const lists = {
      taken: new Date(v.startTime).toISOString(),
      files,
      passed: v.numPassedTests,
      run: run.name,
      ...(rerun
        ? {
            red: red.map((f) => ({
              file: fileOf(f),
              failed: f.assertionResults.filter((a) => a.status === 'failed').map((a) => a.fullName),
            })),
            rerun: rerun.name,
          }
        : {}),
      skippedTests: countOf(skipped),
      notCollected,
      skipped,
    };
    writeFileSync(TESTS, `${JSON.stringify(lists, null, 2)}\n`);
    console.log(`${files} files, ${lists.passed} passed; ${lists.skippedTests} skipped in ${Object.keys(skipped).length} files:`);
    for (const f of Object.keys(skipped)) console.log(`  ${f}`);
    for (const f of red) console.log(`red in the run, green in the rerun: ${fileOf(f)}`);
    console.log(`never collected, ${notCollected.length}: look at each`);
    for (const f of notCollected) console.log(`  ${f}`);
  },
  whole() {
    const from = resolve(root, batch ?? '.tmp/verify/vitest.json');
    const v = json(from);
    if (!v) die(`no vitest report at ${from}`);
    const bad = hidden(v, testFiles(EVERYWHERE));
    if (v.success !== true) bad.push('it does not say success');
    if (bad.length) die(...bad);
    console.log(`${v.testResults.length} files, ${v.numPassedTests} passed, ${countOf(skippedOf(v))} skipped, none new`);
  },
  run() {
    known();
    if (going()) die('a run of it is going on');
    refuseBeside();
    mkdirSync(dir, { recursive: true });
    for (const f of ['exit', 'run.json', 'vitest.json', 'verify.log', 'running']) rmSync(at(f), { force: true });
    const fd = openSync(at('verify.log'), 'a');
    const child = spawn(process.execPath, [self, '_run', batch], {
      cwd: root,
      detached: true,
      stdio: ['ignore', fd, fd],
    });
    writeRunning(child.pid);
    child.unref();
    console.log(`started; log ${at('verify.log')}. Now: node autobuild/steps/ts7e-batch.mjs wait ${batch}`);
  },
  async _run() {
    if (step) {
      try {
        await runStep();
      } finally {
        rmSync(at('running'), { force: true });
      }
      return;
    }
    // The report of an earlier run must never stand for this one.
    rmSync(join(root, '.tmp/verify/vitest.json'), { force: true });
    const before = stamp();
    const started = new Date();
    const child = spawn('pnpm', ['verify'], {
      cwd: root,
      stdio: 'inherit',
      // As on GitHub: vitest then refuses a `.only`.
      env: { ...process.env, CI: 'true' },
    });
    let ended = false;
    const done = (code) => {
      if (ended) return;
      ended = true;
      const from = join(root, '.tmp/verify/vitest.json');
      if (existsSync(from)) copyFileSync(from, at('vitest.json'));
      const v = json(at('vitest.json'));
      const run = {
        batch,
        sha: git(['rev-parse', '--short=10', 'HEAD']),
        tree: before,
        treeAfter: stamp(),
        started: started.toISOString(),
        seconds: Math.round((Date.now() - started) / 1000),
        exit: code ?? 1,
        passed: v?.numPassedTests ?? 0,
        failed: v?.numFailedTests ?? null,
        skipped: v ? countOf(skippedOf(v)) : null,
        failedTests: redOf(v),
      };
      writeFileSync(at('exit'), `${run.exit}\n`);
      appendFileSync(at('runs.jsonl'), `${JSON.stringify(run)}\n`);
      writeFileSync(at('run.json'), `${JSON.stringify(run, null, 2)}\n`);
      rmSync(at('running'), { force: true });
    };
    child.on('error', () => done(127));
    child.on('close', done);
  },
  async wait() {
    const until = Date.now() + (Number(arg) || 540) * 1000;
    while (!existsSync(at('run.json'))) {
      if (!alive(text(at('running')))) {
        await new Promise((r) => setTimeout(r, 1000));
        if (existsSync(at('run.json'))) break;
        die('no run is going on, and none has ended: it was stopped, start it again');
      }
      if (Date.now() > until) {
        console.log('still running');
        process.exit(3);
      }
      await new Promise((r) => setTimeout(r, 2000));
    }
    if (step) {
      const { bad, run } = judgeStep();
      const red = run.stopped ? `, stopped at ${run.stopped}` : '';
      console.log(`exit ${run.exit} after ${run.seconds} s, ${run.passed} passed, ${run.failed} failed, ${run.skipped} skipped${red}`);
      for (const t of run.failedTests) console.log(`  ${t}`);
      for (const b of bad) console.log(`  proves nothing: ${b}`);
      if (!bad.length) console.log(told(run));
      for (const b of byHand()) console.log(`  before the gate: ${b}`);
      return;
    }
    const { bad, run } = judge();
    console.log(`exit ${run.exit} after ${run.seconds} s, ${run.passed} passed, ${run.failed} failed, ${run.skipped} skipped`);
    for (const t of run.failedTests) console.log(`  ${t}`);
    for (const b of bad) console.log(`  proves nothing: ${b}`);
  },
  async gate() {
    if (!step) die('a gate of this kind is of a step; a batch has `check`');
    known();
    while (going()) await new Promise((r) => setTimeout(r, 2000));
    const unsaid = byHand();
    if (unsaid.length) die(...unsaid);
    const { bad, run } = judgeStep();
    if (!bad.length) {
      console.log(`taken from the record of ${run.started}: ${told(run)}`);
      return;
    }
    console.log(`the run is made now: ${bad.join('; ')}`);
    refuseBeside();
    writeRunning(process.pid);
    try {
      await runStep();
    } finally {
      rmSync(at('running'), { force: true });
    }
    const now = judgeStep();
    if (now.bad.length) die(...now.bad, ...now.run.failedTests);
    console.log(told(now.run));
  },
  plan() {
    if (steps) return console.log(`pnpm verify, for ${steps.join(', ')}`);
    const dirs = foldersOf();
    for (const c of step.first ?? []) console.log(c);
    console.log(`typecheck, lint, check; beside them ${testFiles(dirs).length} test files of: ${dirs.join(' ')}`);
    const unknown = unknownOf();
    if (unknown.length) console.log(`by hand, no test folder has their name: ${unknown.join(', ')}`);
    console.log(`whole run owed by batch ${owing}`);
  },
  repaired() {
    console.log(`Tree: ${stamp()}`);
    const files = changed();
    console.log(files.length ? files.join('\n') : 'none');
  },
  github() {
    let id = arg;
    if (!id) {
      const branch = json(join(root, 'autobuild/plan.json'))?.branch;
      const last = api(`actions/runs?branch=${encodeURIComponent(branch)}&event=pull_request&per_page=1`).workflow_runs?.[0];
      if (!last) die(`GitHub has no run of a pull request of ${branch}`);
      id = String(last.id);
      console.log(`the newest run of the branch: ${id}, on ${last.head_sha.slice(0, 10)}`);
    }
    const { bad, record } = judgeGithub(id);
    if (bad.length) die(...bad);
    console.log(`it proves batch ${batch}: ${lineOfGithub(record)}, ${record.files} test files, ${record.skipped} skipped`);
    console.log(`Now, in ${lastStep()}: node autobuild/steps/ts7e-batch.mjs prove ${batch} --github ${record.run}`);
  },
  prove() {
    const current = json(join(root, 'autobuild/state.json'))?.current;
    if (current && current.id !== lastStep()) {
      die(`${current.id} is in progress: its run would no longer count when other reports change. ${lastStep()} does this`);
    }
    let line;
    if (arg === '--github') {
      const { bad, record } = judgeGithub(process.argv[5]);
      if (bad.length) die(...bad);
      line = lineOfGithub(record);
      writeReports(line);
      writeFileSync(RECORD, `${JSON.stringify(record, null, 2)}\n`);
      return;
    }
    if (arg) die('usage: prove <X> [--github <run id>]');
    const { bad, run } = judge();
    if (bad.length) die(...bad);
    if (stamp() !== run.tree) die('files changed since the run: it proves another tree');
    line = lineOf(run);
    writeReports(line);
    rmSync(RECORD, { force: true });
  },
  check() {
    const now = stamp();
    const record = json(RECORD);
    let bad;
    let line;
    if (existsSync(RECORD)) {
      // The record is a file anybody can write: the run is judged again whole, its logs too, as by `prove`.
      if (record?.batch !== batch || !record.run) die(`${RECORD} is no record of this batch`);
      const judged = judgeGithub(String(record.run));
      bad = judged.bad;
      if (judged.record.sha !== record.sha) bad.push(`GitHub's run ${record.run} is of ${judged.record.sha}, the record says ${record.sha}`);
      if (bad.length) die(...bad);
      line = lineOfGithub(judged.record);
    } else {
      const judged = judge();
      if (!judged.run) die(...judged.bad);
      bad = judged.bad;
      if (now !== judged.run.tree) bad.push('the tree is not the one the run proved');
      line = lineOf(judged.run);
    }
    const state = json(join(root, 'autobuild/state.json'));
    const last = lastStep();
    for (const id of steps) {
      if (state?.steps?.[id]?.status !== 'done') bad.push(`${id} is not done`);
    }
    for (const id of [...steps, last]) {
      const lines = (text(report(id)) ?? '').split('\n');
      const said = lines.filter((l) => l.startsWith('Verify:'));
      if (said.length !== 1 || said[0] !== line) bad.push(`${id}: its report must have one line "${line}"`);
      if (lines.some((l) => l.startsWith('Full verify: owed'))) bad.push(`${id}: its report still says "owed"`);
    }
    const files = changed();
    const own = text(report(last)) ?? '';
    const runs = (text(at('runs.jsonl')) ?? '').split('\n').filter(Boolean).length;
    if (!own.split('\n').includes(`Runs: ${runs}`)) bad.push(`${last}: its report must have the line "Runs: ${runs}"`);
    if (own.split('\n').includes('Repaired: none') !== (files.length === 0)) {
      bad.push(`${last}: "Repaired: none" stands there when, and only when, no file changed (${files.length} did)`);
    }
    if (files.length) {
      const rev = (text(join(root, 'autobuild/reports', `${last}.review.md`)) ?? '').split('\n');
      if (rev[0] !== 'REVIEW: PASS' || !rev.includes(`Tree: ${now}`)) {
        bad.push(
          `it repaired code, so autobuild/reports/${last}.review.md must begin with "REVIEW: PASS" and have the line "Tree: ${now}" (ORCHESTRATOR_NOTES.md, "Proofs"): ${files.slice(0, 8).join(', ')}`,
        );
      }
    }
    if (bad.length) die(...bad);
    console.log(`batch ${batch} proven: ${line}`);
  },
};

/** The line of the proof into the report of every step of the batch, in place of what it owed. */
function writeReports(line) {
  const texts = steps.map((id) => [id, text(report(id))]);
  const missing = texts.filter(([, t]) => !/^STATUS: DONE$/m.test(t ?? '')).map(([id]) => id);
  if (missing.length) die(`no report with STATUS: DONE: ${missing.join(', ')}`);
  for (const [id, t] of texts) {
    const lines = t.split('\n').filter((l) => !l.startsWith('Verify:'));
    const i = lines.indexOf(OWED);
    if (i < 0) lines.push('', line);
    else lines.splice(i, 1, line);
    writeFileSync(report(id), `${lines.join('\n').trimEnd()}\n`);
    console.log(`${id}: ${line}`);
  }
}
function writeRunning(pid) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(at('running'), String(pid));
}
function alive(pid) {
  try {
    process.kill(Number(pid) || die('no run is going on'), 0);
    return true;
  } catch {
    return false;
  }
}

if (!commands[cmd]) die('commands: baseline, whole, run, wait, gate, plan, repaired, github, prove, check');
if (step && ['repaired', 'github', 'prove', 'check'].includes(cmd)) die('this command is of a batch');
await commands[cmd]();
