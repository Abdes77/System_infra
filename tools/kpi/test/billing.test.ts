// Tests of the KB1 to KB3 verdicts of `pnpm kpi:billing` (tools/kpi/billing.mjs): a duplicate mail
// for one notice key and recipient, a mail for a notice before the migration, a notice left unsent,
// a run with fewer than five landed kills, a KB1 time over 60 s and a KB2 file that failed to load
// each fail the gate (or are refused as too small to judge); one complete run passes. The
// measurement itself (the database, the stand-in, worker processes) is not run here.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { localDbEnv } from '../../../packages/db/src/env.ts';
import { closeConnections, restoreProcessEnv } from '../../../packages/db/src/testing.ts';
import {
  billingDbEnv,
  CASES,
  casesFor,
  claimsQuery,
  DATABASE,
  KB2_FILES,
  KILLS,
  kb1Reading,
  kb2Reading,
  kb3Reading,
  mailKey,
  openEventsQuery,
  SWEEPS,
  statementsFrom,
  TENANTS,
  trialReading,
  wavesOf,
} from '../billing.mjs';
import { CASES as WORKER_CASES } from '../billing-worker.ts';
import { record } from '../lib.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

type Notice = {
  tenantId: string;
  key: string;
  kind: string;
  past: boolean;
  claims: number;
  attempts: number;
  sent: boolean;
};
type Mail = { tenantId: string; key: string | null; to: string };

const landed = (n = KILLS) =>
  Array.from({ length: n }, (_, i) => ({ pid: 2000 + i, gone: true, done: 4, left: 30 }));

/** A run that passes: three tenants, a claimed notice each mailed once, one past notice, one skipped day. */
function passingRun() {
  const notices: Notice[] = [
    {
      tenantId: 't1',
      key: 'past_due:2026-12-18:d0',
      kind: 'payment_failed',
      past: false,
      claims: 1,
      attempts: 1,
      sent: true,
    },
    {
      tenantId: 't2',
      key: 'trial:2026-12-25:b7',
      kind: 'trial_ending',
      past: false,
      claims: 1,
      attempts: 1,
      sent: true,
    },
    {
      tenantId: 't3',
      key: 'restricted:2026-12-01',
      kind: 'restricted',
      past: true,
      claims: 0,
      attempts: 1,
      sent: true,
    },
    {
      tenantId: 't1',
      key: 'past_due:2026-12-18:d3',
      kind: 'payment_failed',
      past: false,
      claims: 0,
      attempts: 1,
      sent: true,
    },
  ];
  const recipients = { t1: ['a@x.test'], t2: ['b@x.test'], t3: ['c@x.test'] };
  const mails: Mail[] = [
    { tenantId: 't1', key: 'past_due:2026-12-18:d0', to: 'a@x.test' },
    { tenantId: 't2', key: 'trial:2026-12-25:b7', to: 'b@x.test' },
  ];
  return { tenants: TENANTS, sweeps: SWEEPS, kills: landed(), notices, recipients, mails };
}

function gate(id: string, reading: { value: unknown; pass: boolean; detail: string }) {
  const root = mkdtempSync(join(tmpdir(), 'kpi-billing-'));
  try {
    return record(id, reading, ['node', 'billing.mjs', '--gate'], root).exitCode;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('the database and the cases', () => {
  it('the children use the jobs URLs pattern with the measurement database', () => {
    const env = billingDbEnv();
    const jobs = localDbEnv('jobs');
    for (const name of Object.keys(jobs)) {
      expect(env[name]).toBe(String(jobs[name]).replace('erp_jobs_kpi', DATABASE));
    }
    expect(DATABASE).toMatch(/^erp_.*billing/);
  });

  it('the harness and the worker know the same cases; the waves keep every tenant once', () => {
    expect(CASES).toEqual([...WORKER_CASES]);
    const cases = casesFor(160, 7);
    expect(new Set(cases)).toEqual(new Set(CASES));
    const waves = wavesOf(cases, 40);
    expect(waves).toHaveLength(40);
    expect(waves.flat().sort()).toEqual([...cases].sort());
  });

  it('takes the existing-tenant statements from the migration files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kpi-billing-sql-'));
    try {
      const file = join(dir, 'm.sql');
      writeFileSync(file, 'create table a();\n-- Existing tenants: x\nupdate a set b = 1;\n');
      expect(statementsFrom(file, '-- Existing tenants:')).toBe(
        '-- Existing tenants: x\nupdate a set b = 1;\n',
      );
      expect(() => statementsFrom(file, '-- Notices for the past:')).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reads the claims and the open events from both log tables (a fresh database writes v2)', () => {
    const ids = "array['t']::uuid[]";
    const claims = claimsQuery(ids);
    expect(claims).toMatch(/from tenant\.audit_log_v2\b/);
    expect(claims).toMatch(
      /from tenant\.audit_log o\s+where not exists \(select from tenant\.audit_log_v2/,
    );
    expect(claims).toContain("a.action = 'billing.notice'");
    expect(claims).toContain(`a.tenant_id = any(${ids})`);
    const open = openEventsQuery(ids, "'c'");
    expect(open).toMatch(/from tenant\.outbox_v2\b/);
    expect(open).toMatch(/from tenant\.outbox\)/);
    expect(open).toContain("o.topic = 'billing.notice' and o.processed_at is null");
    expect(open).toContain("o.tenant_id::text not in ('c')");
    expect(openEventsQuery(ids)).not.toContain('not in');
  });

  it('the mail key is the one of billing.notice', () => {
    expect(mailKey('t', 'restricted:2026-12-01', 'u')).toBe(
      'billing-notice:t:restricted:2026-12-01:u',
    );
  });
});

describe('KB1', () => {
  it('passes within 60 s and takes the larger time', () => {
    const r = kb1Reading({ changeMs: 31_200, webhookMs: 29_800 });
    expect(r).toMatchObject({ value: 31.2, pass: true });
    expect(gate('KB1', r)).toBe(0);
  });

  it('fails over 60 s', () => {
    const r = kb1Reading({ changeMs: 12_000, webhookMs: 61_500 });
    expect(r).toMatchObject({ value: 61.5, pass: false });
    expect(gate('KB1', r)).toBe(1);
  });

  it('fails when the features never showed', () => {
    const r = kb1Reading({ changeMs: null, webhookMs: 5_000, waitedMs: 90_000 });
    expect(r.pass).toBe(false);
    expect(r.value).toBe(90);
    expect(gate('KB1', r)).toBe(1);
  });

  it('refuses a run without both times', () => {
    expect(() => kb1Reading({ changeMs: 1000 })).toThrow(/not measured/);
  });
});

describe('KB2', () => {
  const file = (name: string, statuses: string[], status = 'passed') => ({
    name: `/repo/${name}`,
    status,
    assertionResults: statuses.map((s, i) => ({ title: `case ${i}`, status: s })),
  });
  const allPass = () => ({
    testResults: KB2_FILES.map((f) => file(f, ['passed', 'passed', 'passed'])),
  });

  it('passes at 100 % with the counts per file and the K2 line', () => {
    const r = kb2Reading({ report: allPass(), k2: { value: 100 } });
    expect(r).toMatchObject({ value: 100, pass: true });
    expect(r.detail).toContain('packages/server-admin/test/staff-roles/matrix.test.ts 3/3');
    expect(r.detail).toContain('K2: record matrices 100 % + track rows 18/18');
    expect(gate('KB2', r)).toBe(0);
  });

  it('a file that failed to load counts as a failed case', () => {
    const report = allPass();
    report.testResults[2] = file(KB2_FILES[2] as string, [], 'failed');
    const r = kb2Reading({ report, k2: { value: 100 } });
    expect(r.pass).toBe(false);
    expect(r.detail).toContain('0/1 (failed to load)');
    expect(r.value).toBeCloseTo((15 / 16) * 100, 1);
    expect(gate('KB2', r)).toBe(1);
  });

  it('a file missing from the report, a failed and a skipped case fail', () => {
    const missing = allPass();
    missing.testResults.pop();
    expect(kb2Reading({ report: missing, k2: undefined }).pass).toBe(false);
    const failed = allPass();
    failed.testResults[0] = file(KB2_FILES[0] as string, ['passed', 'failed']);
    expect(kb2Reading({ report: failed, k2: undefined }).pass).toBe(false);
    const skipped = allPass();
    skipped.testResults[0] = file(KB2_FILES[0] as string, ['passed', 'skipped']);
    expect(kb2Reading({ report: skipped, k2: undefined }).pass).toBe(false);
  });

  it('refuses a run without a report', () => {
    expect(() => kb2Reading({ report: null, k2: undefined })).toThrow(/no test report/);
  });
});

describe('KB3', () => {
  it('passes when every notice is claimed and mailed once, none for the past, none unsent', () => {
    const r = kb3Reading(passingRun());
    expect(r.value).toEqual({
      notices: 2,
      twice: 0,
      duplicates: 0,
      past: 0,
      unsent: 0,
      missing: 0,
      stray: 0,
    });
    expect(r.pass).toBe(true);
    expect(gate('KB3', r)).toBe(0);
  });

  it('fails on a duplicate mail for one notice key and recipient', () => {
    const run = passingRun();
    run.mails.push({ tenantId: 't1', key: 'past_due:2026-12-18:d0', to: 'A@x.test' });
    const r = kb3Reading(run);
    expect(r.value.duplicates).toBe(1);
    expect(r.pass).toBe(false);
    expect(gate('KB3', r)).toBe(1);
  });

  it('fails on a mail for a notice before the migration', () => {
    const run = passingRun();
    run.mails.push({ tenantId: 't3', key: 'restricted:2026-12-01', to: 'c@x.test' });
    const r = kb3Reading(run);
    expect(r.value.past).toBe(1);
    expect(r.pass).toBe(false);
    expect(gate('KB3', r)).toBe(1);
  });

  it('fails on a notice left unsent', () => {
    const run = passingRun();
    (run.notices[1] as Notice).sent = false;
    const r = kb3Reading(run);
    expect(r.value.unsent).toBe(1);
    expect(gate('KB3', r)).toBe(1);
  });

  it('fails on a notice claimed twice, a recipient without mail and a mail of no claimed notice', () => {
    const twice = passingRun();
    (twice.notices[0] as Notice).claims = 2;
    expect(kb3Reading(twice).value.twice).toBe(1);
    expect(kb3Reading(twice).pass).toBe(false);
    const missing = passingRun();
    missing.mails.pop();
    expect(kb3Reading(missing).value.missing).toBe(1);
    expect(kb3Reading(missing).pass).toBe(false);
    const stray = passingRun();
    stray.mails.push({ tenantId: 't2', key: null, to: 'b@x.test' });
    stray.mails.push({ tenantId: 't1', key: 'past_due:2026-12-18:d3', to: 'a@x.test' });
    expect(kb3Reading(stray).value.stray).toBe(2);
    expect(kb3Reading(stray).pass).toBe(false);
  });

  it('refuses a run with fewer than five landed kills, tenants or sweeps', () => {
    const fewKills = passingRun();
    fewKills.kills = [
      ...landed(KILLS - 1),
      { pid: 1, gone: true, done: 0, left: 10 },
      { pid: 2, gone: true, done: 3, left: 0 },
      { pid: 3, gone: false, done: 3, left: 10 },
    ];
    expect(() => kb3Reading(fewKills)).toThrow(/landed 4 kills/);
    expect(() => kb3Reading({ ...passingRun(), tenants: TENANTS - 1 })).toThrow(/tenants/);
    expect(() => kb3Reading({ ...passingRun(), sweeps: SWEEPS - 1 })).toThrow(/sweep/);
    const nothing = passingRun();
    for (const n of nothing.notices) n.claims = 0;
    expect(() => kb3Reading(nothing)).toThrow(/no notice/);
  });
});

describe('the trial signup', () => {
  it("is compared with K5's targets", () => {
    expect(trialReading({ signupMs: 4200, provisionMs: 900 }).pass).toBe(true);
    expect(trialReading({ signupMs: 61_000, provisionMs: 900 }).pass).toBe(false);
    expect(trialReading({ signupMs: 4200, provisionMs: 5100 }).pass).toBe(false);
  });
});
