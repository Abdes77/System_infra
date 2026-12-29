// Tests of the K1 measurement and its self-test harness: the reading of an isolation run, the
// coverage it asks for, and the search for a product switch. The suite itself is not run here:
// the seam of `isolationRun` writes a report.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { configureJobs } from '../../../packages/jobs/src/index.ts';
import { resetJobs } from '../../../packages/jobs/src/testing.ts';
import { currentContracts } from '../../contract/current.mjs';
import {
  casesOf,
  coverageOf,
  expectedCoverage,
  failedLines,
  failuresOf,
  jobNames,
  K1_MIN_CASES,
  K1_SUITE,
  k1Reading,
  measureK1,
} from '../k1.mjs';
import {
  FAULT_TABLES,
  FAULT_VARIABLE,
  layoutTable,
  policyFaultProblems,
  policyFaultSql,
  productSwitches,
  UNCOVERED_JOB,
  uncoveredJobProof,
} from '../k1-selftest.mjs';
import { repoRoot } from '../lib.mjs';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  resetJobs();
  configureJobs({});
});

const expected = { tables: ['records', 'files'], procedures: ['me.get', 'records.get'] };

const titles = [
  'tenant table records: with no tenant set, no row is reached',
  'tenant table files: with no tenant set, no row is reached',
  "tenant procedure me.get: A's session on B's host, with B's ids",
  "tenant procedure records.get: A's member with B's recordId in place of A's recordId",
];
const report = (statuses: string[], extra: string[] = []) => ({
  numTotalTests: statuses.length + extra.length,
  numPassedTests: [...statuses, ...extra.map(() => 'passed')].filter((s) => s === 'passed').length,
  numFailedTests: statuses.filter((s) => s === 'failed').length,
  testResults: [
    {
      name: 'isolation.test.ts',
      status: statuses.includes('failed') ? 'failed' : 'passed',
      assertionResults: [
        ...titles.map((title, i) => ({ title, status: statuses[i] ?? 'passed' })),
        ...extra.map((title) => ({ title, status: 'passed' })),
      ],
    },
  ],
});
const filler = Array.from({ length: K1_MIN_CASES }, (_, i) => `client role: case ${i}`);

describe('K1', () => {
  it('reads the cases and the files that failed to run from a report', () => {
    const { cases, failedFiles } = casesOf({
      testResults: [
        { name: 'a.test.ts', status: 'failed', assertionResults: [] },
        {
          name: 'b.test.ts',
          status: 'passed',
          assertionResults: [{ title: 't', status: 'passed' }],
        },
      ],
    });
    expect(cases).toEqual([{ title: 't', status: 'passed' }]);
    expect(failedFiles).toEqual(['a.test.ts']);
  });

  it('names every failed case with its file and error, and a file that failed to run', () => {
    const failures = failuresOf({
      testResults: [
        {
          name: 'a.test.ts',
          status: 'failed',
          assertionResults: [
            { title: 'one', status: 'passed' },
            { title: 'two', status: 'failed', failureMessages: ['Error: timed out in 5000ms'] },
          ],
        },
        { name: 'b.test.ts', status: 'failed', message: 'no such module', assertionResults: [] },
        { name: 'c.test.ts', status: 'passed', assertionResults: [] },
      ],
    });
    expect(failures).toEqual([
      'a.test.ts: two\nError: timed out in 5000ms',
      'b.test.ts: the file failed to run\nno such module',
    ]);
  });

  it('names each failed case with the first line of its failure', () => {
    const passed = { title: 'fine', status: 'passed' };
    const failed = { title: 'slow', status: 'failed', failureMessages: ['Test timed out\n  at x'] };
    expect(failedLines({ testResults: [{ assertionResults: [passed, failed] }] })).toEqual([
      'slow: Test timed out',
    ]);
  });

  it('counts a table or procedure covered when a case names it', () => {
    const cases = titles.slice(0, 3).map((title) => ({ title, status: 'passed' }));
    expect(coverageOf(cases, expected)).toEqual({
      tables: ['records', 'files'],
      procedures: ['me.get'],
      jobs: [],
      missing: ['procedure records.get'],
    });
  });

  it('counts a job covered only by a case "tenant job <name>:" that is not "has an entry in …"', () => {
    const jobs = ['auth.invitation.email', 'on.records.*', 'staff.x'];
    const cases = [
      ...titles,
      "tenant job auth.invitation.email: A's invitation is mailed with A's data only",
      'tenant job on.records.*: has an entry in packages/server/test/isolation-jobs',
      // Another job's name as a prefix, and the name without the colon, cover nothing.
      'tenant job staff.xy: runs for A',
      'tenant job staff.x runs for A',
    ].map((title) => ({ title, status: 'passed' }));
    expect(coverageOf(cases, { ...expected, jobs })).toEqual({
      tables: ['records', 'files'],
      procedures: ['me.get', 'records.get'],
      jobs: ['auth.invitation.email'],
      missing: ['job on.records.*', 'job staff.x'],
    });
  });

  it('counts a job covered only by a case that ran: a skipped, todo or pending case covers nothing, and the reading fails', () => {
    const jobs = ['auth.invitation.email'];
    const title = 'tenant job auth.invitation.email: runs for A only';
    const others = titles.map((t) => ({ title: t, status: 'passed' }));
    const summary = { total: 45, passed: 44, failed: 0 };
    // The statuses of Vitest's JSON report for a case that did not run (`it.skip`, `it.todo`,
    // a case left out by an `only` elsewhere).
    for (const status of ['skipped', 'todo', 'pending', 'disabled']) {
      const cases = [...others, { title, status }];
      expect(coverageOf(cases, { ...expected, jobs }), status).toMatchObject({
        jobs: [],
        missing: ['job auth.invitation.email'],
      });
      const reading = k1Reading(summary, { cases, failedFiles: [] }, { ...expected, jobs });
      expect(reading, status).toMatchObject({ value: 0, pass: false });
      expect(reading.detail, status).toContain('tenant jobs covered 0 of 1');
      expect(reading.detail, status).toContain('not covered: job auth.invitation.email');
      // The same title once skipped and once run is a case.
      const both = [...cases, { title, status: 'passed' }];
      expect(coverageOf(both, { ...expected, jobs }).missing, status).toEqual([]);
    }
    // A case that ran and failed is a case of the job; the reading is red for the failure.
    const failed = [...others, { title, status: 'failed' }];
    expect(coverageOf(failed, { ...expected, jobs }).missing).toEqual([]);
    expect(
      k1Reading(
        { total: 45, passed: 44, failed: 1 },
        { cases: failed, failedFiles: [] },
        {
          ...expected,
          jobs,
        },
      ),
    ).toMatchObject({ value: 1, pass: false });
  });

  it('fails the reading for a job without a case and names it; a reading without any job passes', () => {
    const all = [...titles, 'tenant job auth.invitation.email: runs for A only'].map((title) => ({
      title,
      status: 'passed',
    }));
    const seen = { cases: all, failedFiles: [] as string[] };
    const summary = { total: 45, passed: 45, failed: 0 };
    const covered = k1Reading(summary, seen, { ...expected, jobs: ['auth.invitation.email'] });
    expect(covered).toMatchObject({ value: 0, pass: true });
    expect(covered.detail).toContain('tenant jobs covered 1 of 1');

    const uncovered = k1Reading(summary, seen, {
      ...expected,
      jobs: ['auth.invitation.email', 'on.x.created'],
    });
    expect(uncovered).toMatchObject({ value: 0, pass: false });
    expect(uncovered.detail).toContain('tenant jobs covered 1 of 2');
    expect(uncovered.detail).toContain('not covered: job on.x.created');

    // Only the "has an entry in …" case of a job: not covered.
    const entryOnly = {
      cases: [
        ...all,
        {
          title: 'tenant job on.x.created: has an entry in packages/server/test/isolation-jobs',
          status: 'failed',
        },
      ],
      failedFiles: [] as string[],
    };
    const missing = k1Reading({ total: 46, passed: 45, failed: 1 }, entryOnly, {
      ...expected,
      jobs: ['on.x.created'],
    });
    expect(missing.pass).toBe(false);
    expect(missing.detail).toContain('not covered: job on.x.created');

    // No job registered at all: the jobs ask for nothing.
    for (const none of [{ ...expected, jobs: [] }, expected]) {
      const reading = k1Reading(summary, seen, none);
      expect(reading).toMatchObject({ value: 0, pass: true });
      expect(reading.detail).toContain('tenant jobs covered 0 of 0');
    }
  });

  it('the fourth self-test proof turns the green reading red with one more job without a case', () => {
    const all = [...titles, 'tenant job auth.invitation.email: runs for A only'].map((title) => ({
      title,
      status: 'passed',
    }));
    const run = {
      summary: { total: 45, passed: 45, failed: 0 },
      seen: { cases: all, failedFiles: [] as string[] },
    };
    const real = { ...expected, jobs: ['auth.invitation.email'] };
    expect(k1Reading(run.summary, run.seen, real).pass).toBe(true);
    const proof = uncoveredJobProof(run, real);
    expect(proof.problems).toEqual([]);
    expect(proof.reading.pass).toBe(false);
    expect(proof.reading.detail).toContain(`not covered: job ${UNCOVERED_JOB}`);
    // A run whose cases did name the job would not be red: the proof says so.
    const named = {
      ...run,
      seen: {
        ...run.seen,
        cases: [...all, { title: `tenant job ${UNCOVERED_JOB}: x`, status: 'passed' }],
      },
    };
    expect(uncoveredJobProof(named, real).problems).toHaveLength(2);
  });

  it('knows the jobs of registerServerJobs() and registerStaffJobs()', async () => {
    const names = await jobNames();
    expect(names).toContain('auth.invitation.email');
    expect(names).toEqual([...names].sort());
    expect(new Set(names).size).toBe(names.length);
    const all = await expectedCoverage();
    expect(all.jobs).toEqual(names);
    expect(all.tables).toContain('jobs_done');
    expect(all.procedures.length).toBeGreaterThan(0);
  }, 60_000);

  it('expects every procedure of the portal contract by its path, besides the tenant procedures', async () => {
    const all = await expectedCoverage();
    const { tenant, portal } = await currentContracts(repoRoot);
    const portalPaths = portal.procedures.map((p: { path: string }) => p.path);
    expect(portalPaths).toEqual(expect.arrayContaining(['portal.me', 'portal.profileSet']));
    expect(all.procedures).toEqual([
      ...tenant.procedures.map((p: { path: string }) => p.path),
      ...portalPaths,
    ]);
    // The five tables of the portal (T20A's four, migration 2000, and T20D's `portal_links`,
    // migration 2001) are tenant tables K1 asks a case for.
    expect(all.tables).toEqual(
      expect.arrayContaining([
        'portal_settings',
        'portal_users',
        'portal_codes',
        'portal_sessions',
        'portal_links',
      ]),
    );
  }, 60_000);

  it('fails the reading for a portal procedure without a case "tenant procedure portal.<name>:" and names it', () => {
    const withPortal = {
      ...expected,
      procedures: [...expected.procedures, 'portal.me', 'portal.profileSet'],
    };
    const covered = [
      ...titles,
      "tenant procedure portal.me: A's portal session on B's portal host 401",
      // A title that names the procedure elsewhere is no case of it.
      "tenant portal: portal.profileSet answers 401 with A's member cookie",
    ];
    const seen = { cases: covered.map((title) => ({ title, status: 'passed' })), failedFiles: [] };
    const reading = k1Reading({ total: 44, passed: 44, failed: 0 }, seen, withPortal);
    expect(reading.pass).toBe(false);
    expect(reading.detail).toContain('tenant procedures covered 3 of 4');
    expect(reading.detail).toContain('not covered: procedure portal.profileSet');
    const all = [
      ...seen.cases,
      {
        title: 'tenant procedure portal.profileSet: the valid call as A answers 200',
        status: 'passed',
      },
    ];
    expect(
      k1Reading({ total: 44, passed: 44, failed: 0 }, { ...seen, cases: all }, withPortal),
    ).toMatchObject({ value: 0, pass: true });
  });

  it('passes only with no failed case, no failed file, 40 cases and full coverage', () => {
    const all = titles.map((title) => ({ title, status: 'passed' }));
    const seen = { cases: all, failedFiles: [] as string[] };
    const ok = k1Reading({ total: 44, passed: 44, failed: 0 }, seen, expected);
    expect(ok).toMatchObject({ value: 0, pass: true });
    expect(ok.detail).toBe(
      '44 cases, 0 failed; tenant tables covered 2 of 2; tenant procedures covered 2 of 2; tenant jobs covered 0 of 0',
    );
    expect(k1Reading({ total: 44, passed: 43, failed: 1 }, seen, expected)).toMatchObject({
      value: 1,
      pass: false,
    });
    expect(
      k1Reading({ total: 44, passed: 44, failed: 0 }, { ...seen, failedFiles: ['x'] }, expected),
    ).toMatchObject({ value: 1, pass: false });
    expect(k1Reading({ total: 39, passed: 39, failed: 0 }, seen, expected).pass).toBe(false);
    const partial = { cases: all.slice(1), failedFiles: [] };
    const short = k1Reading({ total: 44, passed: 44, failed: 0 }, partial, expected);
    expect(short.pass).toBe(false);
    expect(short.detail).toContain('not covered: table records');
  });

  it('runs the isolation suite and refuses fewer than 40 cases', async () => {
    const seen: string[][] = [];
    const exec = (statuses: string[], extra: string[]) => (paths: string[], outFile: string) => {
      seen.push(paths);
      writeFileSync(outFile, JSON.stringify(report(statuses, extra)));
      return { status: statuses.includes('failed') ? 1 : 0 };
    };
    const lines: string[] = [];
    const reading = await measureK1({
      exec: exec(['passed', 'passed', 'passed', 'failed'], filler),
      expected,
      log: (line: string) => lines.push(line),
    });
    // the failed case is named: the report itself is gone after the run
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(`isolation.test.ts: ${titles[3]}`);
    expect(seen).toEqual([[K1_SUITE]]);
    expect(reading).toMatchObject({ value: 1, pass: false });
    await expect(measureK1({ exec: exec([], []), expected })).rejects.toThrow(/at least 40/);
  });

  it('is red when the runner ends badly although no case failed', async () => {
    const measure = async (ended: object | undefined, statuses = ['passed']) => {
      const lines: string[] = [];
      const reading = await measureK1({
        exec: (_paths: string[], outFile: string) => {
          writeFileSync(outFile, JSON.stringify(report(statuses, filler)));
          return ended;
        },
        expected,
        log: (line: string) => lines.push(line),
      });
      return { ...reading, lines };
    };
    expect(await measure({ status: 0 })).toMatchObject({ value: 0, pass: true, lines: [] });
    // an unhandled error outside the cases: the report is green, the exit code is not
    const unhandled = await measure({ status: 1 });
    expect(unhandled).toMatchObject({ value: 1, pass: false });
    expect(unhandled.detail).toContain('exit code 1');
    expect(unhandled.lines).toHaveLength(1);
    expect(await measure({ status: null, signal: 'SIGKILL' })).toMatchObject({ pass: false });
    expect(await measure({ status: null, error: new Error('ENOENT') })).toMatchObject({
      pass: false,
    });
    expect(await measure(undefined)).toMatchObject({ pass: false });
    // a failed case explains exit code 1: it is counted once
    expect(await measure({ status: 1 }, ['failed'])).toMatchObject({ value: 1, pass: false });
    expect(await measure({ status: 134 }, ['failed'])).toMatchObject({ value: 2, pass: false });
  });

  it('finds the fault variable in product files only', () => {
    const root = mkdtempSync(join(tmpdir(), 'k1-switch-'));
    try {
      for (const dir of ['apps/client/src', 'packages/db/src', 'packages/db/test']) {
        mkdirSync(join(root, dir), { recursive: true });
      }
      writeFileSync(join(root, 'packages/db/test/x.ts'), `process.env.${FAULT_VARIABLE}`);
      expect(productSwitches(root)).toEqual([]);
      writeFileSync(join(root, 'packages/db/src/y.ts'), `process.env.${FAULT_VARIABLE}`);
      writeFileSync(join(root, 'apps/client/src/z.tsx'), `const f = '${FAULT_VARIABLE}';`);
      expect(productSwitches(root)).toEqual(['apps/client/src/z.tsx', 'packages/db/src/y.ts']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('finds no product switch in this repository', () => {
    expect(productSwitches()).toEqual([]);
  });
});

describe('the policy fault of the K1 self-test', () => {
  const split = {};
  const legacy = { RECORDS_TEST_LAYOUT: 'legacy' };

  it('hits the record table the suite uses in each layout, and the other one too', () => {
    expect(layoutTable(split)).toBe('records_v2');
    expect(layoutTable(legacy)).toBe('records');
    expect(FAULT_TABLES).toEqual(['records_v2', 'records']);
    for (const env of [split, legacy]) {
      const sql = policyFaultSql(env);
      for (const table of FAULT_TABLES) {
        expect(sql).toContain(`drop policy tenant_isolation on tenant.${table};`);
        expect(sql).toContain(`alter table tenant.${table} disable row level security;`);
        expect(sql).toContain(`alter table tenant.${table} no force row level security;`);
      }
    }
    expect(policyFaultSql(split)).toContain(`set value = 'split' where key = 'records'`);
    expect(policyFaultSql(legacy)).toContain(`set value = 'legacy' where key = 'records'`);
  });

  it("asks for a red case of the layout's table, not only of the other one", () => {
    const run = (failedTitles: string[]) => ({ red: failedTitles.length > 0, failedTitles });
    const v2 = 'tenant table records_v2: with no tenant set, no row is reached';
    const old = 'tenant table records: with no tenant set, no row is reached';
    expect(policyFaultProblems(run([v2, old]), split)).toEqual([]);
    expect(policyFaultProblems(run([old]), split)).toEqual([
      "the policy fault was not caught on tenant.records_v2, the table the suite's tenants use",
    ]);
    expect(policyFaultProblems(run([old]), legacy)).toEqual([]);
    expect(policyFaultProblems(run([v2]), legacy)).toHaveLength(1);
    // A green run is reported by the harness as green; nothing more here.
    expect(policyFaultProblems(run([]), split)).toEqual([]);
  });
});
