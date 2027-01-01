// KU2g (TUI02S10): the log row and the "not measured" rules of tools/perf/access-viewers.ts.

import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeConnections, restoreProcessEnv } from '../../../packages/db/src/testing.ts';
import { ku2gRow, MEMBERS, notMeasured, type ViewersAnswer } from '../access-viewers.ts';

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

describe('ku2gRow', () => {
  it('is one table row that says whether the target is met, at exactly 2,000 ms too', () => {
    const row = ku2gRow('2026-12-30', 'TUI02S10', { p50: 400, p95: 512.3 });
    expect(row).toContain('| 2026-12-30 | TUI02S10 | KU2g | p95 512.3 ms | target met; ');
    expect(row.split('|')).toHaveLength(7);
    expect(ku2gRow('d', 't', { p50: 1, p95: 2000 })).toContain('target met');
    expect(ku2gRow('d', 't', { p50: 1, p95: 2000.1 })).toContain('target missed');
  });
});

describe('notMeasured', () => {
  const page = (n: number, visible: (i: number) => boolean | null): ViewersAnswer => ({
    members: Array.from({ length: n }, (_, i) => ({ visible: visible(i), roleIds: [] })),
  });
  it('takes a full page on which the verdicts differ', () => {
    expect(
      notMeasured(
        200,
        page(MEMBERS, (i) => i % 2 === 0),
      ),
    ).toBeNull();
  });
  it('refuses a refusal, a short page and one verdict for everybody', () => {
    expect(notMeasured(404, undefined)).toMatch(/404/);
    expect(
      notMeasured(
        200,
        page(MEMBERS - 1, (i) => i % 2 === 0),
      ),
    ).toMatch(/19 members/);
    for (const v of [true, false, null]) {
      expect(
        notMeasured(
          200,
          page(MEMBERS, () => v),
        ),
      ).toMatch(/one verdict/);
    }
  });
});
