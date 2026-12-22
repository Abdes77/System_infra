// The US state list is a JSON data file imported with { type: 'json' } (design part 14, P3),
// here under happy-dom. `json-form.node.test.ts` and `json-form.test.ts` run the same checks.
import { describe, expect, it } from 'vitest';
import { US_REGIONS } from '../src/index.ts';

describe('US_REGIONS from a JSON data file (happy-dom)', () => {
  it('runs in the happy-dom environment', () => {
    expect(typeof window).toBe('object');
  });

  it('has 52 unique codes with DC and PR', () => {
    expect(US_REGIONS).toHaveLength(52);
    const codes = US_REGIONS.map((r) => r.code);
    expect(new Set(codes).size).toBe(52);
    expect(codes).toContain('DC');
    expect(codes).toContain('PR');
    expect(codes).toEqual([...codes].sort());
    expect(US_REGIONS.find((r) => r.code === 'WY')?.name).toBe('Wyoming');
  });

  it('is frozen, array and elements', () => {
    expect(Object.isFrozen(US_REGIONS)).toBe(true);
    for (const r of US_REGIONS) expect(Object.isFrozen(r)).toBe(true);
  });
});
