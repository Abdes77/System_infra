// @vitest-environment node
// `tenantOrder`: a permutation, every place equally likely, and the same on every machine.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { tenantOrder } from '../src/index.ts';

const IDS = Array.from({ length: 20 }, (_, i) => `tenant-${i}`);

/** How far the counts of `ids` by place are from equal: the largest distance, and chi-square. */
function spread(trials: number, trialId: (n: number) => string, first: string | null) {
  const ids = first === null ? IDS : IDS.filter((id) => id !== first);
  const at = new Map(ids.map((id, i) => [id, i]));
  const counts = ids.map(() => new Array<number>(ids.length).fill(0));
  for (let n = 0; n < trials; n++) {
    const order = tenantOrder(trialId(n), IDS, first);
    const drawn = first === null ? order : order.slice(1);
    for (const [place, id] of drawn.entries()) {
      const row = counts[at.get(id) ?? -1] as number[];
      row[place] = (row[place] ?? 0) + 1;
    }
  }
  const mean = trials / ids.length;
  const away = counts.flat().map((count) => count - mean);
  return {
    largest: Math.max(...away.map(Math.abs)) / Math.sqrt(mean * (1 - 1 / ids.length)),
    chi2: away.reduce((sum, x) => sum + (x * x) / mean, 0),
  };
}

describe('tenantOrder', () => {
  it('is a permutation with `first` in front, whatever the order of the input', async () => {
    await fc.assert(
      fc.property(
        fc.string(),
        fc.uniqueArray(fc.string({ unit: 'binary' }), { maxLength: 60 }),
        fc.nat(),
        (trialId, ids, n) => {
          const before = [...ids];
          const order = tenantOrder(trialId, ids, null);
          expect(ids).toEqual(before);
          expect([...order].sort()).toEqual([...ids].sort());
          expect(tenantOrder(trialId, [...ids].reverse(), null)).toEqual(order);
          expect(tenantOrder(trialId, ids, 'not in the list, for it is too long')).toEqual(order);
          const first = ids[n % Math.max(1, ids.length)];
          if (first === undefined) return;
          const led = tenantOrder(trialId, ids, first);
          expect(led[0]).toBe(first);
          expect([...led].sort()).toEqual([...ids].sort());
        },
      ),
      { seed: 44107, numRuns: 1000 },
    );
  });

  // Ids that differ in their last digits only: the worst a generator filled from a text can get.
  const uuid = (n: number) => `0193f1a0-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
  it.each([
    ['ids that count up', uuid, null],
    ['ids that differ at the beginning', (n: number) => `${n}-trial`, null],
    ['tenant number one in front', uuid, 'tenant-7'],
  ])('puts each of 20 ids in each place about equally often: %s', (_say, trialId, first) => {
    const { largest, chi2 } = spread(20_000, trialId, first);
    // In deviations: of 400 counts the largest is about 3 by chance, above 5 once in 4,000 tests.
    expect(largest).toBeLessThan(5);
    // Mean 19² = 361 and deviation 27 (18² = 324 with a first one): neither uneven nor too even.
    expect(chi2).toBeGreaterThan(200);
    expect(chi2).toBeLessThan(500);
  });

  it('gives the stored order for a fixed id', () => {
    const ids = ['t10', 't9', 't8', 't7', 't6', 't5', 't4', 't3', 't2', 't1'];
    const trialId = '0193f1a0-0000-7000-8000-000000000001';
    expect(tenantOrder(trialId, ids, null).join(' ')).toBe('t6 t10 t8 t1 t4 t2 t9 t5 t7 t3');
    expect(tenantOrder(trialId, ids, 't3').join(' ')).toBe('t3 t6 t10 t9 t5 t1 t4 t8 t2 t7');
  });

  it('refuses an id that is there twice, and orders none and one', () => {
    expect(() => tenantOrder('trial', ['a', 'b', 'a'], null)).toThrow(TypeError);
    expect(() => tenantOrder('trial', ['a', 'a'], 'a')).toThrow(TypeError);
    expect(tenantOrder('trial', [], null)).toEqual([]);
    expect(tenantOrder('trial', [], 'a')).toEqual([]);
    expect(tenantOrder('trial', ['a'], 'a')).toEqual(['a']);
  });
});
