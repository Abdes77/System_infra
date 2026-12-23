// How probable it is that an item got so few leads by chance (spec Q41.206).
import { finiteAt, LIMIT, objectAt, paramsAt, wholeAt } from './check.ts';
import { round6 } from './number.ts';
import type { WasteInput } from './types.ts';

/** A term this small next to the most likely one, which is 1, changes no digit of the result. */
const NEGLIGIBLE = 1e-30;

/**
 * P(Poisson(lambda) ≤ n) without `Math.exp`, whose last digit may differ between machines: the
 * terms are ratios of neighbours, the one at the most likely count m being 1, and their sum up to n
 * is divided by the sum of all. The work grows with the square root of `lambda`. The order of the
 * operations is part of the result and stays as the spec writes it.
 */
function atMost(lambda: number, n: number): number {
  const m = Math.floor(lambda);
  let all = 1;
  let low = m <= n ? 1 : 0;
  let w = 1;
  for (let k = m; k >= 1; k -= 1) {
    w = (w * k) / lambda;
    if (w < NEGLIGIBLE) break;
    all += w;
    if (k - 1 <= n) low += w;
  }
  w = 1;
  for (let k = m + 1; ; k += 1) {
    w = (w * lambda) / k;
    if (w < NEGLIGIBLE) break;
    all += w;
    if (k <= n) low += w;
  }
  return low / all;
}

export function waste(
  input: WasteInput,
  p?: { alpha: number; tolerance: number; minSpendMinor: number },
): { wasteful: boolean; probability: number; expected: number } {
  const fn = 'waste';
  const given = objectAt(fn, 'input', input);
  const spend = wholeAt(fn, 'input.spendMinor', given.spendMinor, 0, LIMIT);
  const leads = finiteAt(fn, 'input.leads', given.leads, 0, LIMIT);
  const target = wholeAt(fn, 'input.targetCostMinor', given.targetCostMinor, 1, LIMIT);
  const { alpha, tolerance, minSpendMinor } = paramsAt(fn, p);

  const lambda = spend / (target * tolerance);
  // Parts of a lead do not count for the sum: 3.9 leads are at most 3.
  const probability = round6(atMost(lambda, Math.floor(leads)));
  return {
    wasteful: spend >= minSpendMinor && probability < round6(alpha),
    probability,
    expected: round6(lambda),
  };
}
