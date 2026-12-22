// @vitest-environment node
// Timing probes of @erp/stock (T16VS06): a large move and its reversal finish well within a
// loose bound (2,000 ms each; they take a few milliseconds), so a posting of 1,000 lines never
// waits on the planner. The edge cases themselves are in `edge.test.ts`.
import { describe, expect, it } from 'vitest';
import { type PlanLine, type PlanResult, planMove, planReversal } from '../src/index.ts';

const U = 1_000_000n; // one unit of quantity
const PRODUCTS = 50;
const LINES = 1000;

// 1,000 adjustment lines on 50 products: 20 per product, alternating +3 units at 7 minor units
// per unit and −1 unit at the average, each line on the state the earlier ones left.
const lines: PlanLine[] = Array.from({ length: LINES }, (_, i) => ({
  key: `l${i}`,
  product: `p${i % PRODUCTS}`,
  qty: Math.floor(i / PRODUCTS) % 2 === 0 ? 3n * U : -U,
  unitCost: 7n,
}));

let plan: PlanResult | null = null;

describe('planMove and planReversal timing', () => {
  it('plans 1,000 lines on 50 products in under 2,000 ms', () => {
    const start = performance.now();
    plan = planMove({
      kind: 'adjustment',
      warehouse: 'w',
      lines,
      balances: {},
      allowNegative: {},
      fallbackRate: {},
    });
    const ms = performance.now() - start;
    expect(ms).toBeLessThan(2000);
    expect(plan.issues).toEqual([]);
    expect(plan.entries).toHaveLength(LINES);
    // per product: 10 × (+3) and 10 × (−1) = 20 units
    expect(Object.keys(plan.balances)).toHaveLength(PRODUCTS);
    for (const s of Object.values(plan.balances)) expect(s.qty).toBe(20n * U);
  });

  it('reverses those entries in under 2,000 ms, back to quantity and value 0', () => {
    const p = plan as PlanResult;
    const start = performance.now();
    const r = planReversal({ entries: p.entries, balances: p.balances, allowNegative: {} });
    const ms = performance.now() - start;
    expect(ms).toBeLessThan(2000);
    expect(r.issues).toEqual([]);
    expect(r.total).toBe(-p.total);
    expect(Object.keys(r.balances)).toHaveLength(PRODUCTS);
    for (const s of Object.values(r.balances)) {
      expect(s.qty).toBe(0n);
      expect(s.value).toBe(0n);
    }
  });
});
