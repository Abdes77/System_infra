// The decisions of `pnpm rehearse:tenant-restore` that need no database: the exit code (a measured
// miss fails only with `--gate`) and the KR1 comparison of two fingerprints.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeConnections, restoreProcessEnv } from '../../../packages/db/src/testing.ts';
import { compare, exitCode, type Fingerprint } from '../tenant-restore.ts';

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

describe('rehearse:tenant-restore exit code', () => {
  it('exits 0 when every reading met its target', () => {
    expect(exitCode({ failed: false, gate: true, met: true })).toBe(0);
    expect(exitCode({ failed: false, gate: false, met: true })).toBe(0);
  });

  it('exits 1 on a missed reading only with --gate', () => {
    expect(exitCode({ failed: false, gate: true, met: false })).toBe(1);
    expect(exitCode({ failed: false, gate: false, met: false })).toBe(0);
  });

  it('exits 1 when the rehearsal itself failed, with or without --gate', () => {
    expect(exitCode({ failed: true, gate: false, met: true })).toBe(1);
    expect(exitCode({ failed: true, gate: true, met: true })).toBe(1);
  });
});

describe('rehearse:tenant-restore KR1 comparison', () => {
  const print = (table: string, p: string, isA = false) => ({ table, print: p, isA });

  it('ignores A rows and counts new rows of the allowed tables apart', () => {
    const then: Fingerprint = new Map([
      ['tenant.records|["b",1]', print('tenant.records', 'x1')],
      ['tenant.records|["a",1]', print('tenant.records', 'y1', true)],
    ]);
    const now: Fingerprint = new Map([
      ['tenant.records|["b",1]', print('tenant.records', 'x1')],
      ['tenant.records|["a",2]', print('tenant.records', 'y2', true)],
      ['platform.staff_audit|["s1"]', print('platform.staff_audit', 'z')],
      ['platform.tenant_restore_runs|["r1"]', print('platform.tenant_restore_runs', 'z')],
    ]);
    expect(compare(then, now)).toEqual({
      violations: [],
      allowed: { 'platform.staff_audit': 1, 'platform.tenant_restore_runs': 1 },
    });
  });

  it('reports a changed, removed or added row of another tenant', () => {
    const then: Fingerprint = new Map([
      ['tenant.records|["b",1]', print('tenant.records', 'x1')],
      ['tenant.records|["b",2]', print('tenant.records', 'x2')],
    ]);
    const now: Fingerprint = new Map([
      ['tenant.records|["b",1]', print('tenant.records', 'changed')],
      ['tenant.records|["b",3]', print('tenant.records', 'x3')],
    ]);
    expect(compare(then, now).violations).toEqual([
      'added tenant.records|["b",3]',
      'changed tenant.records|["b",1]',
      'removed tenant.records|["b",2]',
    ]);
  });
});
