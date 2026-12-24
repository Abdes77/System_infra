// K1: leaks found by the isolation suite (packages/server/test/isolation). Runs the suite with
// With `--gate` the command exits 1 when the target is missed; without it, it exits 0 once measured.
// `runSuite` (at least 40 cases) and records the failed cases as the value; `detail` names the
// total, and how many tenant tables (from the catalog of the test database), tenant procedures
// (from the tenant contract, and the portal contract's by their path, `portal.me`) and jobs (from `registerServerJobs()` and `registerStaffJobs()`, through
// `job-names.ts`) have cases. It passes only with no failed case, no test file that failed to
// load, a runner that ended well (no unhandled error), and every tenant table, every tenant procedure and every job covered (a job only by a
// case that ran).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tsImport } from 'tsx/esm/api';
import { currentContracts } from '../contract/current.mjs';
import { psql } from '../db/lib.mjs';
import { isMain, record, repoRoot, writeReading } from './lib.mjs';
import { runSuite } from './suite.mjs';

export const K1_SUITE = 'packages/server/test/isolation';
export const K1_MIN_CASES = 40;

/** The cases of a Vitest JSON report: title and status, and the files that failed to run. */
export function casesOf(report) {
  const cases = [];
  const failedFiles = [];
  for (const file of report.testResults ?? []) {
    const results = file.assertionResults ?? [];
    for (const a of results) cases.push({ title: a.title, status: a.status });
    if (file.status === 'failed' && results.every((a) => a.status !== 'failed')) {
      failedFiles.push(file.name);
    }
  }
  return { cases, failedFiles };
}

/**
 * What failed, one text per failed case (file, title and the start of its error) and per file that
 * failed to run. `runSuite` removes the report, so without this a case that fails now and then
 * leaves only a count behind and nobody can name it.
 */
export function failuresOf(report) {
  const start = (text) =>
    String(text ?? '')
      .trim()
      .slice(0, 1200);
  const out = [];
  for (const file of report.testResults ?? []) {
    const failed = (file.assertionResults ?? []).filter((a) => a.status === 'failed');
    for (const a of failed) out.push(`${file.name}: ${a.title}\n${start(a.failureMessages?.[0])}`);
    if (file.status === 'failed' && failed.length === 0) {
      out.push(`${file.name}: the file failed to run\n${start(file.message)}`);
    }
  }
  return out;
}

/** One line per failed case, its title and the first line of its failure: a red reading names it. */
export function failedLines(report) {
  return (report.testResults ?? []).flatMap((file) =>
    (file.assertionResults ?? [])
      .filter((a) => a.status === 'failed')
      .map((a) => `${a.title}: ${String(a.failureMessages?.[0] ?? '').split('\n')[0]}`),
  );
}

/** The Vitest configuration of the suite's runs: one process per worker, fresh modules per file. */
export const K1_CONFIG = 'tools/kpi/k1.vitest.config.ts';

/** Runs the suite, contract tests included, with the JSON reporter and extra environment. */
const spawnSuite = (env) => (paths, outFile) => {
  const args = ['exec', 'vitest', 'run', `--config=${K1_CONFIG}`, ...paths];
  return spawnSync('pnpm', [...args, '--reporter=json', `--outputFile=${outFile}`], {
    cwd: repoRoot,
    stdio: ['ignore', 'inherit', 'inherit'],
    env: { ...process.env, ERP_CONTRACT: '1', ...env },
  });
};

/**
 * What the end of the runner says that its report does not, or null. An error outside every test
 * (an unhandled rejection) and a runner that stops early leave a report without a failed case; only
 * the exit code tells. With a failed case or file in the report, exit code 1 says nothing more.
 */
export function runnerProblem(ended, seen) {
  const { status, signal, error } = ended ?? {};
  if (status === 0) return null;
  if (error) return `the test runner did not start: ${error.message}`;
  if (signal) return `the test runner was ended by ${signal}`;
  const explained = seen.failedFiles.length > 0 || seen.cases.some((c) => c.status === 'failed');
  if (status === 1 && explained) return null;
  return `the test runner ended with exit code ${status} (an error outside the cases)`;
}

/**
 * A run of the suite for `runSuite`, with extra environment (the self-test's K1_FAULT). The
 * cases it saw are kept in `seen`, as `runSuite` removes the report afterwards. `exec` is a seam
 * for the tests: it receives the paths and the report file to write, and answers how the runner
 * ended, as `spawnSync` does.
 */
export function isolationRun(env = {}, exec = spawnSuite(env)) {
  const seen = { cases: [], failedFiles: [], failures: [], runner: null };
  const run = (paths, outFile) => {
    const ended = exec(paths, outFile);
    if (existsSync(outFile)) {
      const report = JSON.parse(readFileSync(outFile, 'utf8'));
      Object.assign(seen, casesOf(report), { failures: failuresOf(report) });
      for (const line of failedLines(report)) console.error(`K1 failed case: ${line}`);
    }
    seen.runner = runnerProblem(ended, seen);
    if (seen.runner) seen.failures.push(seen.runner);
  };
  return { run, seen };
}

/**
 * The title of the failing case a generator writes for a job without an entry in its registry
 * (`tenant job <name>: has an entry in packages/server/test/isolation-jobs`): it is no case of
 * the job.
 */
const ENTRY_MISSING = /\bhas an entry in\b/;

/**
 * The statuses of a case that ran. A case of a job that was skipped, is a todo or was left out by
 * an `only` elsewhere proves nothing of the job: it is no case of it.
 */
const RAN = new Set(['passed', 'failed']);

/**
 * Which of the expected tables, procedures and jobs have at least one case that ran (a failed one
 * makes the reading red by itself; a skipped one covers nothing).
 */
export function coverageOf(cases, { tables, procedures, jobs = [] }) {
  const has = (prefix, name) =>
    cases.some((c) => c.title.startsWith(`${prefix} ${name}:`) && RAN.has(c.status));
  const hasJob = (name) =>
    cases.some(
      (c) =>
        c.title.startsWith(`tenant job ${name}:`) &&
        !ENTRY_MISSING.test(c.title) &&
        RAN.has(c.status),
    );
  return {
    tables: tables.filter((t) => has('tenant table', t)),
    procedures: procedures.filter((p) => has('tenant procedure', p)),
    jobs: jobs.filter((j) => hasJob(j)),
    missing: [
      ...tables.filter((t) => !has('tenant table', t)).map((t) => `table ${t}`),
      ...procedures.filter((p) => !has('tenant procedure', p)).map((p) => `procedure ${p}`),
      ...jobs.filter((j) => !hasJob(j)).map((j) => `job ${j}`),
    ],
  };
}

/** The names of every job of `registerServerJobs()` and `registerStaffJobs()`. */
export async function jobNames(root = repoRoot) {
  const url = pathToFileURL(join(root, 'tools/kpi/job-names.ts')).href;
  const mod = await tsImport(url, import.meta.url);
  return mod.jobNames();
}

/**
 * The tables of schema `tenant` in the test database, the procedures of the tenant contract and of
 * the portal contract (by their path, `portal.me`: each needs a case `tenant procedure <path>:`
 * like a tenant procedure, docs/design/part-20.md 5.2) and the registered jobs.
 */
export async function expectedCoverage(root = repoRoot) {
  const tables = psql(
    `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'tenant' and c.relkind in ('r', 'p') order by 1`,
    { db: 'erp_test' },
  )
    .split('\n')
    .filter(Boolean);
  const { tenant, portal } = await currentContracts(root);
  return {
    tables,
    procedures: [...tenant.procedures, ...portal.procedures].map((p) => p.path),
    jobs: await jobNames(root),
  };
}

/** The reading of one run. Any number of jobs, none included, may be expected. */
export function k1Reading(summary, seen, expected) {
  const coverage = coverageOf(seen.cases, expected);
  const jobs = expected.jobs ?? [];
  const failed = summary.failed + seen.failedFiles.length + (seen.runner ? 1 : 0);
  const detail = [
    `${summary.total} cases, ${summary.failed} failed`,
    ...(seen.failedFiles.length > 0 ? [`${seen.failedFiles.length} test files failed to run`] : []),
    ...(seen.runner ? [seen.runner] : []),
    `tenant tables covered ${coverage.tables.length} of ${expected.tables.length}`,
    `tenant procedures covered ${coverage.procedures.length} of ${expected.procedures.length}`,
    `tenant jobs covered ${coverage.jobs.length} of ${jobs.length}`,
    ...(coverage.missing.length > 0 ? [`not covered: ${coverage.missing.join(', ')}`] : []),
  ].join('; ');
  return {
    value: failed,
    pass:
      failed === 0 &&
      summary.total >= K1_MIN_CASES &&
      expected.tables.length > 0 &&
      expected.procedures.length > 0 &&
      coverage.missing.length === 0,
    detail,
  };
}

export async function measureK1({ exec, expected, log = console.error } = {}) {
  const { run, seen } = isolationRun({}, exec);
  let summary;
  try {
    summary = runSuite([K1_SUITE], { minCases: K1_MIN_CASES, run });
  } finally {
    // also when no reading can be taken: too few cases may mean files that failed to load
    for (const failure of seen.failures) log(`K1 failed: ${failure}`);
  }
  return k1Reading(summary, seen, expected ?? (await expectedCoverage()));
}

/**
 * What the command prints of a recorded reading. The last line of a red one says so, and that the
 * exit code does not when it is 0 (without `--gate`): a caller that reads only the end or only the
 * exit code of a run with files that failed to load took it for a green one.
 */
export function readingLines({ entry, verdict, exitCode }) {
  const lines = [`K1: ${entry.value} leaks (${entry.detail})`];
  if (verdict !== 'pass') {
    lines.push(
      exitCode === 0
        ? 'K1 IS RED. The exit code is 0 all the same and does not say so: `pnpm kpi:k1 --gate` exits 1.'
        : `K1 IS RED (exit code ${exitCode}).`,
    );
  }
  return lines;
}

if (isMain(import.meta.url)) {
  try {
    const recorded = record('K1', await measureK1());
    for (const line of readingLines(recorded)) console.log(line);
    process.exitCode = recorded.exitCode;
  } catch (e) {
    // No reading could be taken (no report, or too few cases): record that and fail.
    writeReading('K1', { value: null, pass: false, detail: String(e?.message ?? e) });
    console.error(`K1: not measured: ${e?.message ?? e}`);
    process.exit(1);
  }
}
