// pnpm kpi:k1:selftest: proves the isolation suite goes red on a leak. It runs the suite once
// without a fault (it must be green) and runs it again per planted leak (each must be red):
//   policy      the policy of the record tables dropped and their row security off, in a scratch
//               copy of the test database (K1_SCRATCH_DATABASE), which is removed afterwards: the
//               table the suite's tenants use (`tenant.records_v2` in the split layout, the default
//               of a run; `tenant.records` under RECORDS_TEST_LAYOUT=legacy) and the other one. The
//               copy's records default is set to the run's layout, and the run must go red on a
//               case of the layout's table, so the planted leak is the one that matters now
//   membership  the membership check skipped (module mock in packages/server/test/isolation/faults.ts)
//   handoff     a hand-off redeemed on the wrong host (module mock in the same file)
//   workspace-host  a session of another host taken on the workspace's host (the same file)
// The run without a fault and the one with `policy` are whole; each other leak runs the files of its
// list (FAULT_CASES); with `--whole` every leak runs the whole suite: before a release, and when a
// file of the suite is added. A last proof runs nothing again: the reading of the green run, recomputed with one more
// expected job that has no case, must fail (K1 requires a case `tenant job <name>:` per job).
// Faults are planted only by this harness: it fails when a product file under apps/ or
// packages/*/src names the variable that selects them.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { psql } from '../db/lib.mjs';
import { expectedCoverage, isolationRun, K1_MIN_CASES, K1_SUITE, k1Reading } from './k1.mjs';
import { isMain, repoRoot } from './lib.mjs';
import { runSuite } from './suite.mjs';

export const FAULT_VARIABLE = 'K1_FAULT';
export const SCRATCH_DATABASE = 'erp_k1_scratch';
/** The tenant tables whose policy the `policy` fault drops: the two record tables of the layouts. */
export const FAULT_TABLES = ['records_v2', 'records'];

/** The records layout of a run of the suite, as packages/db/src/testing.ts reads it. */
export function runLayout(env = process.env) {
  return env.RECORDS_TEST_LAYOUT === 'legacy' ? 'legacy' : 'split';
}

/** The record table the suite's tenants use in a run: `records_v2`, or `records` in legacy. */
export function layoutTable(env = process.env) {
  return runLayout(env) === 'legacy' ? 'records' : 'records_v2';
}

/** The statements that plant the `policy` fault in the scratch copy. */
export function policyFaultSql(env = process.env) {
  const drops = FAULT_TABLES.map(
    (table) => `drop policy tenant_isolation on tenant.${table};
       alter table tenant.${table} no force row level security;
       alter table tenant.${table} disable row level security;`,
  );
  return [
    ...drops,
    `update storage.defaults set value = '${runLayout(env)}' where key = 'records';`,
  ].join('\n');
}

/**
 * The problems of the run with the `policy` fault: it must be red, and red on a case of the
 * table the suite's tenants use (`tenant table <layoutTable>: …`), not only on the other one.
 */
export function policyFaultProblems(run, env = process.env) {
  const table = layoutTable(env);
  if (!run.red) return []; // reported as "stayed green" with every fault
  if (run.failedTitles.some((t) => t.startsWith(`tenant table ${table}:`))) return [];
  return [`the policy fault was not caught on tenant.${table}, the table the suite's tenants use`];
}

/**
 * The cases that are there for each leak, bound to their files: with the leak planted, each must
 * fail in one of its `files` (the generated cases of the procedures change between two files when a
 * procedure is added). Only cases that fail because of the leak itself, whatever ran before them:
 *   membership  a user who is no member of B gets B's identity, configuration, units and groups; a
 *               removed importer's import goes on
 *   handoff     A's token on B's host is redeemed (the leak then ends in an error of the session's
 *               creation, 500, where the refusal is asked for; it is the one case of this leak)
 *   workspace-host  a session of A's own host is taken on the workspace's
 *   policy      a sum of A holds an amount of B; its own table's case is in `policyFaultProblems`
 * A leak runs the files of its list only, but `policy`, which nearly every file names: the whole
 * suite. `--whole` runs every leak whole and turns red when a file names a leak and is neither in
 * its list nor in `LEFT_OUT`.
 */
const PROCEDURES = ['procedures.test.ts', 'procedures-2.test.ts'];
const NO_MEMBER = "a user signed in on B's host who is no member of B";
export const FAULT_CASES = {
  policy: [
    {
      files: ['changes.test.ts'],
      cases: [
        'tenant procedure records.totals: two users of one tenant with the same read rule but different hidden fields never receive each other’s total',
      ],
    },
  ],
  membership: [
    {
      files: PROCEDURES,
      cases: ['me.get', 'config.resolved', 'org.unitsList', 'org.groupsList'].map(
        (path) => `tenant procedure ${path}: ${NO_MEMBER}`,
      ),
    },
    {
      files: ['limits.test.ts'],
      cases: [
        'T06C attack 4: an importer removed during the import stops it (failed), no row after; a tenant in the stage restricted or shut gets no row from a running import',
      ],
    },
  ],
  handoff: [
    {
      files: ['cross-cutting.test.ts'],
      cases: [
        "cross-cutting: A's hand-off token on B's host is refused, sets no cookie and is spent",
      ],
    },
  ],
  'workspace-host': [
    {
      files: ['workspace.test.ts'],
      cases: [
        "part 19 case 11: a session issued on A's own host is refused with 401 on me.get and records.list",
      ],
    },
  ],
};

/** Files that go red with a leak planted but not because of it, and why they are not in its list. */
export const LEFT_OUT = {
  membership: {
    'cross-cutting.test.ts':
      'the mock takes the whole session check away: the enrolment and the network list are not asked either',
  },
  handoff: {
    'offline.test.ts':
      "the mock redeems no hand-off of a support session, so the case's own setup fails",
  },
};

/** The leaks whose run is the whole suite. */
const WHOLE = ['policy'];

const listedFiles = (name) => [...new Set((FAULT_CASES[name] ?? []).flatMap((e) => e.files))];

/** The paths a fault's run takes: the files of its list, or the whole suite. */
export const faultPaths = (name, whole = false) =>
  whole || WHOLE.includes(name)
    ? [K1_SUITE]
    : listedFiles(name).map((file) => `${K1_SUITE}/${file}`);

/** Whether `failures` (`failuresOf`: `<file>: <title>` and the error) has a case of `file`. */
const failedIn = (failures, file, title = null) =>
  failures.some((f) => {
    const line = f.split('\n')[0];
    return title === null
      ? line.includes(`${K1_SUITE}/${file}: `)
      : line.endsWith(`${K1_SUITE}/${file}: ${title}`);
  });

/**
 * What is wrong with the run of a fault against its list: a file that is gone or named nothing, a
 * case that did not fail in its file. With `whole`, also a file that named the leak without being
 * listed or left out for a reason.
 */
export function faultCaseProblems(name, run, { root = repoRoot, whole = false } = {}) {
  const problems = [];
  for (const file of listedFiles(name)) {
    const path = `${K1_SUITE}/${file}`;
    if (!existsSync(join(root, path))) {
      problems.push(`the fault "${name}" lists ${path}, which does not exist`);
    } else if (!failedIn(run.failures, file)) {
      problems.push(`no case of ${path} named the fault "${name}"`);
    }
  }
  for (const { files, cases } of FAULT_CASES[name] ?? []) {
    for (const title of cases) {
      if (files.some((file) => failedIn(run.failures, file, title))) continue;
      problems.push(`the fault "${name}" was not named by "${title}" of ${files.join(' or ')}`);
    }
  }
  if (whole && !WHOLE.includes(name)) {
    const known = [...listedFiles(name), ...Object.keys(LEFT_OUT[name] ?? {})];
    const named = new Set(
      run.failures.map((f) => f.split('\n')[0].split(`${K1_SUITE}/`)[1]?.split(': ')[0]),
    );
    for (const file of named) {
      if (file === undefined || known.includes(file)) continue;
      problems.push(`${file} names the fault "${name}": list it or say in LEFT_OUT why not`);
    }
  }
  return problems;
}
/** The job the fourth proof adds to the expected ones: no case names it. */
export const UNCOVERED_JOB = 'k1selftest.no-case';

const SKIP = new Set(['node_modules', 'dist', '.turbo', 'coverage', '.vite', 'build', '.vercel']);
const TEXT = /\.(c|m)?(j|t)sx?$|\.json$|\.sql$|\.html$|\.css$/;

/** Product files that name the fault variable: under apps/ and every packages/<name>/src. */
export function productSwitches(root = repoRoot) {
  const hits = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, e.name);
      if (e.isSymbolicLink() || SKIP.has(e.name)) continue;
      if (e.isDirectory()) walk(full);
      else if (TEXT.test(e.name) && readFileSync(full, 'utf8').includes(FAULT_VARIABLE)) {
        hits.push(relative(root, full).split('\\').join('/'));
      }
    }
  };
  if (existsSync(join(root, 'apps'))) walk(join(root, 'apps'));
  const packages = join(root, 'packages');
  if (existsSync(packages)) {
    for (const name of readdirSync(packages)) {
      const src = join(packages, name, 'src');
      if (existsSync(src) && statSync(src).isDirectory()) walk(src);
    }
  }
  return hits.sort();
}

/**
 * One run of the suite, or of the files of `paths`, with the given environment: its summary and the
 * titles that failed. Only a whole run must have K1's least number of cases; what a run of a list
 * must hold, `faultCaseProblems` says case by case.
 */
function runOnce(env, paths = [K1_SUITE]) {
  const { run, seen } = isolationRun(env);
  const whole = paths.length === 1 && paths[0] === K1_SUITE;
  const summary = runSuite(paths, { minCases: whole ? K1_MIN_CASES : 1, run });
  const failedTitles = seen.cases.filter((c) => c.status === 'failed').map((c) => c.title);
  const red = summary.failed > 0 || seen.failedFiles.length > 0;
  const { failedFiles, failures } = seen;
  return { ...summary, summary, seen, failedFiles, failures, failedTitles, red };
}

/**
 * The fourth proof: the reading of a run, recomputed with `expected` plus a job no case names,
 * fails and names that job. Runs nothing; returns the reading and the problems found.
 */
export function uncoveredJobProof(run, expected) {
  const more = { ...expected, jobs: [...(expected.jobs ?? []), UNCOVERED_JOB] };
  const reading = k1Reading(run.summary, run.seen, more);
  const problems = [];
  if (reading.pass) {
    problems.push(`the reading passed with the job "${UNCOVERED_JOB}" without a case`);
  }
  if (!reading.detail.includes(`job ${UNCOVERED_JOB}`)) {
    problems.push(`the reading does not name the job "${UNCOVERED_JOB}" as not covered`);
  }
  return { reading, problems };
}

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * The scratch copy starts without the records of earlier runs. With the leak every tenant sees them
 * all: thousands of old meetings left no free slot for a new one, so the worlds failed and nine
 * files skipped their cases instead of naming the leak. Every case makes the rows it looks for.
 */
const SCRATCH_ROWS_SQL = `truncate ${FAULT_TABLES.map((table) => `tenant.${table}`).join(', ')};`;

/** Runs `fn` with a scratch copy of the test database whose record tables have no policy. */
function withScratchCopy(fn) {
  psql(`drop database if exists ${SCRATCH_DATABASE} with (force)`);
  // The copy needs the test database without other connections: the run before has just ended.
  for (let attempt = 1; ; attempt += 1) {
    try {
      // The owner of erp_test owns the copy too: a file that needs to create in its database (the
      // scratch queues of the jobs) did not run at all, and its cases named nothing.
      psql(`create database ${SCRATCH_DATABASE} template erp_test owner erp_migrator`);
      break;
    } catch (error) {
      if (attempt >= 20) throw error;
      sleep(500);
    }
  }
  try {
    psql(SCRATCH_ROWS_SQL, { db: SCRATCH_DATABASE });
    psql(policyFaultSql(), { db: SCRATCH_DATABASE });
    return fn();
  } finally {
    psql(`drop database if exists ${SCRATCH_DATABASE} with (force)`);
  }
}

/** `whole`: every leak runs the whole suite (`--whole`; far over the time limit of the suite). */
export async function selftest({ whole = false } = {}) {
  const problems = [];
  const switches = productSwitches();
  for (const file of switches) problems.push(`${file} names ${FAULT_VARIABLE}`);

  const results = [];
  const green = runOnce({});
  results.push(['no fault', green]);
  if (green.red) problems.push('the suite is red without a fault');
  if (green.seen.runner) problems.push(`without a fault, ${green.seen.runner}`);
  const expected = await expectedCoverage();
  const proof = uncoveredJobProof(green, expected);
  problems.push(...proof.problems);

  const faults = [
    [
      'policy',
      () =>
        withScratchCopy(() =>
          runOnce({ [FAULT_VARIABLE]: 'policy', K1_SCRATCH_DATABASE: SCRATCH_DATABASE }),
        ),
    ],
    [
      'membership',
      () => runOnce({ [FAULT_VARIABLE]: 'membership' }, faultPaths('membership', whole)),
    ],
    ['handoff', () => runOnce({ [FAULT_VARIABLE]: 'handoff' }, faultPaths('handoff', whole))],
    [
      'workspace-host',
      () => runOnce({ [FAULT_VARIABLE]: 'workspace-host' }, faultPaths('workspace-host', whole)),
    ],
  ];
  for (const [name, plant] of faults) {
    const result = plant();
    results.push([name, result]);
    if (!result.red) problems.push(`the suite stayed green with the fault "${name}"`);
    if (name === 'policy') problems.push(...policyFaultProblems(result));
    problems.push(...faultCaseProblems(name, result, { whole }));
  }

  for (const [name, r] of results) {
    console.log(
      `k1-selftest: ${name}: ${r.total} cases, ${r.failed} failed${r.failedFiles.length ? `, ${r.failedFiles.length} files failed to run` : ''} -> ${r.red ? 'red' : 'green'}`,
    );
    for (const title of r.failedTitles.slice(0, 5)) console.log(`    ${title}`);
  }
  console.log(
    `k1-selftest: job without a case: the green run's reading with "${UNCOVERED_JOB}" expected -> ${proof.reading.pass ? 'green' : 'red'} (${proof.reading.detail})`,
  );
  return problems;
}

if (isMain(import.meta.url)) {
  let problems;
  try {
    problems = await selftest({ whole: process.argv.includes('--whole') });
  } catch (e) {
    problems = [String(e?.message ?? e)];
  }
  if (problems.length > 0) {
    console.error(`k1-selftest failed:\n${problems.map((p) => `  ${p}`).join('\n')}`);
    process.exit(1);
  }
  console.log(
    'k1-selftest ok: green without a fault, red for each of the four, and for a job without a case',
  );
}
