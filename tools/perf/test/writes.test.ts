// KS4 (T02BS19): the percentile rule and the text of the log rows of `pnpm perf:writes`.
import { describe, expect, it } from 'vitest';
import { ks4Row, readingOf, readingText } from '../writes.ts';

const readings = {
  '0': { p50: 1.2, p95: 3.4 },
  '3': { p50: 2, p95: 4.5 },
  '6': { p50: 3.1, p95: 6 },
};

describe('readingOf', () => {
  it('takes the value at rank ceil(q × n), to a tenth of a millisecond', () => {
    const ms = Array.from({ length: 200 }, (_, i) => (i + 1) / 10 + 0.04);
    expect(readingOf(ms)).toEqual({ p50: 10, p95: 19 });
  });
  it('does not depend on the order of the timings', () => {
    expect(readingOf([5, 1, 3, 2, 4])).toEqual({ p50: 3, p95: 5 });
  });
  it('refuses an empty list', () => {
    expect(() => readingOf([])).toThrow(/no timings/);
  });
});

describe('log rows', () => {
  it('names the layout and the three counts', () => {
    expect(readingText('legacy', readings)).toBe(
      'legacy: 0 fields p50 1.2 ms / p95 3.4 ms; 3 fields p50 2 ms / p95 4.5 ms; 6 fields p50 3.1 ms / p95 6 ms',
    );
  });
  it('is one table row with the KS4 id and no target', () => {
    const row = ks4Row('2026-12-10', 'T02BS19', 'split', readings);
    expect(row.startsWith('| 2026-12-10 | T02BS19 | KS4 | split: 0 fields')).toBe(true);
    expect(row.endsWith(' | recorded, no target |')).toBe(true);
    expect(row.split('|')).toHaveLength(7);
  });
  it('refuses a missing count', () => {
    expect(() => readingText('split', { '0': { p50: 1, p95: 1 } })).toThrow(/no reading for 3/);
  });
});
