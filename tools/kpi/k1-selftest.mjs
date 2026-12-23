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
// list (FAULT_CASES). A last proof runs nothing again: the reading of the green run, recomputed with one more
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
 * The files each leak of the request path is caught in, and in each the cases that must go red. A
 * run with such a leak runs these files only: in a whole run of the suite (23 December 2026, 2,915
 * cases) they were every file that named the leak, and every case that did, but for the generated
 * cases of the procedures (346 and 189), of which some stand for all. `faultCaseProblems` turns
 * red when a file or a case of the list is gone or no longer names the leak, so the list cannot
 * go stale unseen. `policy` has no list: nearly every file names it, and its run stays whole.
 */
export const FAULT_CASES = {
  membership: {
    'cross-cutting.test.ts': [
      'signin: 12. an enrolment-only session: SIGNIN_REQUIRED on every tenant procedure; refused on /organization/accept-invitation',
      "network: 1. A's list never blocks B, not even for a member of both from one address",
      "network: 2. B's session on A's host from outside A's list: 401, not 403",
      "network: 3. signin.networkSet on A leaves B's row and B's cached policy as they were",
      "network: 4. a B session or a member of both cannot read or set A's list from B's host",
      "network: 6. a portal user of A works from outside A's list",
    ],
    'limits.test.ts': [
      'T06C attack 4: an importer removed during the import stops it (failed), no row after; a tenant in the stage restricted or shut gets no row from a running import',
    ],
    'procedures-2.test.ts': [
      "tenant procedure records.get: A's member with B's recordId in place of A's recordId",
      "tenant procedure records.get: A's member with B's typeId in place of A's sharedTypeId",
      "tenant procedure records.get: A's session on B's host, with B's ids",
      "tenant procedure records.get: a user signed in on B's host who is no member of B",
    ],
    'procedures.test.ts': [
      "tenant procedure me.get: A's member, with no id to swap, makes the valid call (200) and gets nothing of B",
      "tenant procedure me.get: A's session on B's host, with B's ids",
      "tenant procedure me.get: a user signed in on B's host who is no member of B",
    ],
  },
  handoff: {
    'cross-cutting.test.ts': [
      "cross-cutting: A's hand-off token on B's host is refused, sets no cookie and is spent",
      "signin: 6. a hand-off whose carried methods or sign-in time A's policy refuses: 4xx, no cookie, no session, token spent",
      'signin: 9. a next of //evil.example, https://evil.example, /\\evil.example or 600 characters redirects to /',
      "network: 5. A's list does not change a sign-in or a hand-off redemption on B",
    ],
    'offline.test.ts': [
      'T21B 4: enroll in a support session, in a preview, with offline use off, or with a role outside roleIds is FORBIDDEN with its reason and writes nothing; the same member enrols once eligible',
      'T21B 8: the settings procedures without customize, and the settings writes in a support session, are FORBIDDEN and write nothing',
    ],
  },
  'workspace-host': {
    'workspace.test.ts': [
      "part 19 case 11: a session issued on A's own host is refused with 401 on me.get and records.list",
    ],
  },
};

/** The paths of the files of a fault's list, or the whole suite for a fault without one. */
export const faultPaths = (name) =>
  FAULT_CASES[name]
    ? Object.keys(FAULT_CASES[name]).map((file) => `${K1_SUITE}/${file}`)
    : [K1_SUITE];

/**
 * What is wrong with the run of a fault that has a list: a file of the list that is gone or named
 * nothing, a case of the list that did not fail. `[]` for a fault without a list.
 */
export function faultCaseProblems(name, run, root = repoRoot) {
  const problems = [];
  for (const [file, titles] of Object.entries(FAULT_CASES[name] ?? {})) {
    const path = `${K1_SUITE}/${file}`;
    if (!existsSync(join(root, path))) {
      problems.push(`the fault "${name}" lists ${path}, which does not exist`);
      continue;
    }
    if (!run.failures.some((f) => f.includes(`${path}: `))) {
      problems.push(`no case of ${path} named the fault "${name}"`);
    }
    for (const title of titles) {
      if (!run.failedTitles.includes(title)) {
        problems.push(`the fault "${name}" was not named by "${title}" of ${path}`);
      }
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

export async function selftest() {
  const problems = [];
  const switches = productSwitches();
  for (const file of switches) problems.push(`${file} names ${FAULT_VARIABLE}`);

  const results = [];
  const green = runOnce({});
  results.push(['no fault', green]);
  if (green.red) problems.push('the suite is red without a fault');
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
    ['membership', () => runOnce({ [FAULT_VARIABLE]: 'membership' }, faultPaths('membership'))],
    ['handoff', () => runOnce({ [FAULT_VARIABLE]: 'handoff' }, faultPaths('handoff'))],
    [
      'workspace-host',
      () => runOnce({ [FAULT_VARIABLE]: 'workspace-host' }, faultPaths('workspace-host')),
    ],
  ];
  for (const [name, plant] of faults) {
    const result = plant();
    results.push([name, result]);
    if (!result.red) problems.push(`the suite stayed green with the fault "${name}"`);
    if (name === 'policy') problems.push(...policyFaultProblems(result));
    problems.push(...faultCaseProblems(name, result));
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
    problems = await selftest();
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
