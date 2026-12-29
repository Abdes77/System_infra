// KR2 (TS9AS06): the ratio, the log row and the "not measured" rules of `pnpm perf:csv`.

import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeConnections, restoreProcessEnv } from '../../../packages/db/src/testing.ts';
import { copyProof, differs, kr2Row, notMeasured, overLimit, ratioPercent } from '../csv.ts';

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

describe('ratioPercent', () => {
  it('is the change of the copy against the database, in whole percent', () => {
    expect(ratioPercent(100, 118)).toBe(18);
    expect(ratioPercent(100, 90)).toBe(-10);
    expect(ratioPercent(3, 3.1)).toBe(3);
  });
  it('refuses a zero reading', () => {
    expect(() => ratioPercent(0, 5)).toThrow(/no time/);
  });
});

describe('kr2Row', () => {
  const r = (p50: number) => ({ p50, p95: p50 + 1 });
  it('is one table row with the KR2 id and a met verdict', () => {
    const row = kr2Row('2026-12-18', 'TS9AS06', r(1000), r(1100));
    expect(row).toBe(
      '| 2026-12-18 | TS9AS06 | KR2 | main p50 1000 ms; reporting p50 1100 ms; +10 % | recorded; target at most 20 % slower: met |',
    );
    expect(row.split('|')).toHaveLength(7);
  });
  it('says over 20 % above the limit and met at exactly 20', () => {
    expect(kr2Row('d', 't', r(100), r(121))).toContain('over 20 %');
    expect(kr2Row('d', 't', r(100), r(120))).toContain(': met');
  });
  it('judges the exact medians, not the rounded percent', () => {
    expect(overLimit(100, 120)).toBe(false);
    expect(overLimit(100, 120.4)).toBe(true);
    expect(kr2Row('d', 't', r(100), r(120.4))).toContain(
      '+20 % | recorded; target at most 20 % slower: over 20 %',
    );
  });
  it('writes a minus sign for a faster copy', () => {
    expect(kr2Row('d', 't', r(100), r(90))).toContain('; -10 % |');
  });
});

describe('not measured', () => {
  it('needs the full, untruncated set', () => {
    expect(notMeasured({ csv: 'a', rows: 50000, truncated: false })).toBeNull();
    expect(notMeasured({ csv: 'a', rows: 49999, truncated: false })).toMatch(/49999/);
    expect(notMeasured({ csv: 'a', rows: 50000, truncated: true })).toMatch(/truncated/);
    expect(notMeasured(undefined)).toMatch(/no answer/);
  });
  it('needs the same file from both variants', () => {
    const e = { csv: 'a', rows: 1, truncated: false };
    expect(differs(e, { ...e })).toBeNull();
    expect(differs(e, { ...e, csv: 'b' })).toMatch(/different/);
  });
  it('proves the copy ran, and that the plain export did not', () => {
    expect(copyProof(true, 2000, 1000)).toBeNull();
    expect(copyProof(true, 500, 1000)).toMatch(/did not run on the copy/);
    expect(copyProof(true, null, 1000)).toMatch(/did not run on the copy/);
    expect(copyProof(false, null, 1000)).toBeNull();
    expect(copyProof(false, 500, 1000)).toBeNull();
    expect(copyProof(false, 2000, 1000)).toMatch(/ran on the copy/);
  });
  it('does not take a fallback to the database itself as a run on the copy', () => {
    expect(copyProof(true, 2000, 1000, true)).toMatch(/fell back/);
    expect(copyProof(true, 2000, 1000, false)).toBeNull();
  });
});
