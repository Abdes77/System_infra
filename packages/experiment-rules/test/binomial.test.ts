// @vitest-environment node
// The binomial tail against the examples of rules section 9, `simple-statistics`, whole-number arithmetic (exact)
// and a second way to sum it that needs no logarithm, for counts up to a million.
import * as fc from 'fast-check';
import { binomialDistribution } from 'simple-statistics';
import { describe, expect, it } from 'vitest';
import { binomialTail } from '../src/binomial.ts';

/** `got` is `expected` up to a relative error of 1e-9, also where both are tiny. */
function expectNear(got: number, expected: number): void {
  if (expected === 0) expect(got).toBe(0);
  else expect(Math.abs(got / expected - 1), `${got} for ${expected}`).toBeLessThan(1e-9);
}

/** The logarithm (base 2) of P(X ≥ k) with chance `parts` / 1024, summed in whole numbers. */
function exactLog2(n: number, parts: number, k: number): number {
  let sum = 0n;
  let ways = 1n;
  for (let i = n; i >= k; i -= 1) {
    sum += ways * BigInt(parts) ** BigInt(i) * BigInt(1024 - parts) ** BigInt(n - i);
    ways = (ways * BigInt(i)) / BigInt(n - i + 1);
  }
  const cut = Math.max(0, sum.toString(2).length - 60);
  return Math.log2(Number(sum >> BigInt(cut))) + cut - 10 * n;
}

/** Every term as a multiple of the largest one; what is asked for divided by all of them. */
function byRatios(n: number, p: number, k: number): number {
  const q = 1 - p;
  const top = Math.min(n, Math.floor((n + 1) * p));
  let all = 1;
  let tail = top >= k ? 1 : 0;
  for (let i = top + 1, term = 1; i <= n && term > 0; i += 1) {
    term *= ((n - i + 1) / i) * (p / q);
    all += term;
    if (i >= k) tail += term;
  }
  for (let i = top - 1, term = 1; i >= 0 && term > 0; i -= 1) {
    term *= ((i + 1) / (n - i)) * (q / p);
    all += term;
    if (i >= k) tail += term;
  }
  return tail / all;
}

describe('binomialTail', () => {
  it('gives the examples of the rules', () => {
    expectNear(binomialTail(9, 0.5, 9), 2 ** -9); // 0.00195
    expectNear(binomialTail(10, 0.5, 10), 2 ** -10); // 0.000977
    expect(binomialTail(65, 0.9, 65)).toBeCloseTo(0.00106, 5);
    expect(binomialTail(66, 0.9, 66)).toBeCloseTo(0.000955, 6);
  });

  it('is certain, impossible and the edge between', () => {
    expect(binomialTail(5, 0.3, 0)).toBe(1);
    expect(binomialTail(0, 0.3, 0)).toBe(1);
    expect(binomialTail(5, 0.3, 6)).toBe(0);
    expect(binomialTail(5, 0, 1)).toBe(0);
    expect(binomialTail(5, 1, 5)).toBe(1);
  });

  it.each([
    [1, 0.4],
    [12, 0.5],
    [40, 0.03],
    [200, 0.7],
  ])('agrees with simple-statistics for %d tries with chance %d', (n, p) => {
    // It leaves out the last ten-thousandth, so the terms it has are compared one by one.
    const terms = binomialDistribution(n, p) as number[];
    let below = 0;
    for (const [k, term] of terms.entries()) {
      expect(Math.abs(binomialTail(n, p, k) - (1 - below))).toBeLessThan(1e-12);
      below += term;
    }
    expect(below).toBeGreaterThan(0.999);
  });

  it('agrees with whole-number arithmetic, down to chances of 1e-300', () => {
    let smallest = 0;
    for (const n of [1, 2, 7, 16, 17, 60, 400, 1000]) {
      for (const parts of [1, 100, 512, 1000, 1023]) {
        for (let k = 1; k <= n; k += Math.ceil(n / 25)) {
          const exact = exactLog2(n, parts, k);
          if (exact < -1000) continue;
          smallest = Math.min(smallest, exact);
          const off = Math.log2(binomialTail(n, parts / 1024, k)) - exact;
          expect(Math.abs(off), `${n}, ${parts}/1024, ${k}`).toBeLessThan(1e-9);
        }
      }
    }
    expect(smallest).toBeLessThan(Math.log2(1e-295));
  });

  it('agrees with the sum by ratios for any small number of tries', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 300 }),
        fc.integer({ min: 1, max: 999 }),
        fc.nat(300),
        (n, parts, k) => {
          const expected = byRatios(n, parts / 1000, k);
          if (expected === 0 || expected > 1e-290) {
            expectNear(binomialTail(n, parts / 1000, k), expected);
          }
        },
      ),
      { seed: 705, numRuns: 10_000 },
    );
  });

  it.each([
    [0.5, 500_001],
    [0.5, 501_546],
    [0.5, 518_000],
    [0.1, 99_000],
    [0.1, 111_000],
    [0.9, 911_000],
    [1e-6, 1],
    [1e-6, 100],
    [1 - 1e-6, 999_999],
    [1 - 1e-6, 1_000_000],
  ])('a million tries with chance %d, at least %d', (p, k) => {
    expectNear(binomialTail(1_000_000, p, k), byRatios(1_000_000, p, k));
  });

  it('a million tries with a chance next to 0 or 1, without overflow', () => {
    expectNear(binomialTail(1_000_000, 1e-300, 1), 1e-294);
    expect(binomialTail(1_000_000, 1 - 2 ** -53, 1)).toBe(1);
    expectNear(binomialTail(1_000_000, 1 - 2 ** -53, 1_000_000), 1 - 1e6 * 2 ** -53);
    expect(binomialTail(1_000_000, 0.5, 1_000_000)).toBe(0);
  });
});
