// @vitest-environment node
// The generated cases (spec Q16.7, KPI KV1): 5,000 seeded sequences of moves and reversals, each
// run through `planMove`/`planReversal` of `src` and through the slow exact-fraction reference;
// the two runs must agree on every result and every state. On the code's run the invariants hold:
// per key of every accepted step Σ entries = end − start (quantity and value), quantity 0 implies
// value 0 in every balance, and an accepted reversal right after its move returns every key the
// move touched to its quantity and value before the move.
import { describe, expect, it } from 'vitest';
import { type PlanResult, planMove, planReversal, type StockState } from '../src/index.ts';
import { GENERATED_COUNT, GENERATED_SEED, generateSequences } from './generate.ts';
import { refPlanMove, refPlanReversal } from './reference.ts';
import { type GenSequence, runSequence } from './sequence.ts';

const EMPTY: StockState = { qty: 0n, value: 0n, rate: null };

/** The invariant failures of the code's run of `seq` (empty when every invariant holds). */
function invariantFailures(seq: GenSequence, results: (PlanResult | null)[]): string[] {
  const failures: string[] = [];
  let current: Record<string, StockState> = { ...seq.start };
  const before: Record<string, StockState>[] = [];
  seq.steps.forEach((step, i) => {
    before.push(current);
    const r = results[i];
    if (!r || r.issues.length > 0) return;
    const next = { ...current, ...r.balances };
    // every key an entry touches is listed in balances, so the sums below cover every key
    for (const e of r.entries) {
      const key = `${e.warehouse}|${e.product}`;
      if (!Object.hasOwn(r.balances, key)) failures.push(`step ${i} ${key}: entry key not listed`);
    }
    for (const [key, end] of Object.entries(r.balances)) {
      const was = current[key] ?? EMPTY;
      const mine = r.entries.filter((e) => `${e.warehouse}|${e.product}` === key);
      const dq = mine.reduce((x, e) => x + e.qty, 0n);
      const dv = mine.reduce((x, e) => x + e.value, 0n);
      if (dq !== end.qty - was.qty)
        failures.push(`step ${i} ${key}: Σ qty ${dq} ≠ ${end.qty - was.qty}`);
      if (dv !== end.value - was.value) {
        failures.push(`step ${i} ${key}: Σ value ${dv} ≠ ${end.value - was.value}`);
      }
    }
    for (const [key, b] of Object.entries(next)) {
      if (b.qty === 0n && b.value !== 0n)
        failures.push(`step ${i} ${key}: quantity 0, value ${b.value}`);
    }
    if (step.op === 'reverse' && step.of === i - 1) {
      for (const key of Object.keys(results[i - 1]?.balances ?? {})) {
        const was = before[i - 1]?.[key] ?? EMPTY;
        const now = next[key] ?? EMPTY;
        if (now.qty !== was.qty || now.value !== was.value) {
          failures.push(
            `step ${i} ${key}: not restored (${now.qty}, ${now.value}) ≠ (${was.qty}, ${was.value})`,
          );
        }
      }
    }
    current = next;
  });
  return failures;
}

const sequences = generateSequences();

describe(`generated sequences (seed ${GENERATED_SEED})`, () => {
  it('has the planned count', () => {
    expect(sequences).toHaveLength(GENERATED_COUNT);
  });

  sequences.forEach((seq, n) => {
    it(`sequence ${n}`, () => {
      const code = runSequence(seq, { planMove, planReversal });
      const reference = runSequence(seq, { planMove: refPlanMove, planReversal: refPlanReversal });
      expect(code).toEqual(reference);
      expect(invariantFailures(seq, code.results)).toEqual([]);
    });
  });
});
