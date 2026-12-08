// K1: leaks found by the isolation suite (packages/server/test/isolation). Runs the suite with
// With `--gate` the command exits 1 when the target is missed; without it, it exits 0 once measured.
// `runSuite` (at least 40 cases) and records the failed cases as the value; `detail` names the
// total, and how many tenant tables (from the catalog of the test database) and tenant
// procedures (from the contract) have cases. It passes only with no failed case, no test file
// that failed to load, and every tenant table and every tenant procedure covered.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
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

/** Runs the suite through `pnpm test:contract` with the JSON reporter and extra environment. */
const spawnSuite = (env) => (paths, outFile) => {
  spawnSync('pnpm', ['test:contract', ...paths, '--reporter=json', `--outputFile=${outFile}`], {
    cwd: repoRoot,
    stdio: ['ignore', 'inherit', 'inherit'],
    env: { ...process.env, ...env },
  });
};

/**
 * A run of the suite for `runSuite`, with extra environment (the self-test's K1_FAULT). The
 * cases it saw are kept in `seen`, as `runSuite` removes the report afterwards. `exec` is a seam
 * for the tests: it receives the paths and the report file to write.
 */
export function isolationRun(env = {}, exec = spawnSuite(env)) {
  const seen = { cases: [], failedFiles: [] };
  const run = (paths, outFile) => {
    exec(paths, outFile);
    if (existsSync(outFile)) {
      Object.assign(seen, casesOf(JSON.parse(readFileSync(outFile, 'utf8'))));
    }
  };
  return { run, seen };
}

/** Which of the expected tables and procedures have at least one case. */
export function coverageOf(cases, { tables, procedures }) {
  const has = (prefix, name) => cases.some((c) => c.title.startsWith(`${prefix} ${name}:`));
  return {
    tables: tables.filter((t) => has('tenant table', t)),
    procedures: procedures.filter((p) => has('tenant procedure', p)),
    missing: [
      ...tables.filter((t) => !has('tenant table', t)).map((t) => `table ${t}`),
      ...procedures.filter((p) => !has('tenant procedure', p)).map((p) => `procedure ${p}`),
    ],
  };
}

/** The tables of schema `tenant` in the test database and the procedures of the tenant contract. */
export async function expectedCoverage(root = repoRoot) {
  const tables = psql(
    `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'tenant' and c.relkind in ('r', 'p') order by 1`,
    { db: 'erp_test' },
  )
    .split('\n')
    .filter(Boolean);
  const { tenant } = await currentContracts(root);
  return { tables, procedures: tenant.procedures.map((p) => p.path) };
}

/** The reading of one run. */
export function k1Reading(summary, seen, expected) {
  const coverage = coverageOf(seen.cases, expected);
  const failed = summary.failed + seen.failedFiles.length;
  const detail = [
    `${summary.total} cases, ${summary.failed} failed`,
    ...(seen.failedFiles.length > 0 ? [`${seen.failedFiles.length} test files failed to run`] : []),
    `tenant tables covered ${coverage.tables.length} of ${expected.tables.length}`,
    `tenant procedures covered ${coverage.procedures.length} of ${expected.procedures.length}`,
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

export async function measureK1({ exec, expected } = {}) {
  const { run, seen } = isolationRun({}, exec);
  const summary = runSuite([K1_SUITE], { minCases: K1_MIN_CASES, run });
  return k1Reading(summary, seen, expected ?? (await expectedCoverage()));
}

if (isMain(import.meta.url)) {
  try {
    const { entry, exitCode } = record('K1', await measureK1());
    console.log(`K1: ${entry.value} leaks (${entry.detail})`);
    process.exitCode = exitCode;
  } catch (e) {
    // No reading could be taken (no report, or too few cases): record that and fail.
    writeReading('K1', { value: null, pass: false, detail: String(e?.message ?? e) });
    console.error(`K1: not measured: ${e?.message ?? e}`);
    process.exit(1);
  }
}
