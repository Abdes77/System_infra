// Runs a generated sequence of moves and reversals through a planner (spec Q16.7, KPI KV1): the
// code of `src` or the slow reference of `reference.ts`, so the two runs can be compared state by
// state. Only `import type`: plain `node` loads this file in `autobuild/checks/t16v-generated.mjs`.
import type { PlanInput, PlanResult, planReversal, StockState } from '../src/index.ts';

export type GenStep =
  | { op: 'move'; move: Omit<PlanInput, 'balances'> }
  | { op: 'reverse'; of: number };
export interface GenSequence {
  start: Record<string, StockState>;
  steps: GenStep[];
}
export interface Planner {
  planMove: (i: PlanInput) => PlanResult;
  planReversal: (i: Parameters<typeof planReversal>[0]) => PlanResult;
}
export interface SequenceRun {
  results: (PlanResult | null)[];
  balances: Record<string, StockState>;
}

const copyState = (s: StockState): StockState => ({ qty: s.qty, value: s.value, rate: s.rate });

function copyBalances(b: Record<string, StockState>): Record<string, StockState> {
  return Object.fromEntries(Object.entries(b).map(([k, s]) => [k, copyState(s)]));
}

/**
 * Plans each step on the balances the earlier accepted steps left. A move with no issue replaces
 * every key of its `balances` and keeps its entries; a `reverse` step turns the kept entries of an
 * earlier accepted, not yet reversed move (null when `of` names no such move).
 */
export function runSequence(seq: GenSequence, p: Planner): SequenceRun {
  let balances = copyBalances(seq.start);
  const results: (PlanResult | null)[] = [];
  const kept = new Map<number, { result: PlanResult; allowNegative: PlanInput['allowNegative'] }>();
  const reversed = new Set<number>();
  const take = (r: PlanResult): void => {
    balances = { ...balances, ...copyBalances(r.balances) };
  };
  seq.steps.forEach((step, i) => {
    if (step.op === 'move') {
      const r = p.planMove({ ...step.move, balances: copyBalances(balances) });
      results.push(r);
      if (r.issues.length === 0) {
        take(r);
        kept.set(i, { result: r, allowNegative: step.move.allowNegative });
      }
      return;
    }
    const move = step.of < i ? kept.get(step.of) : undefined;
    if (!move || reversed.has(step.of)) {
      results.push(null);
      return;
    }
    const r = p.planReversal({
      entries: move.result.entries.map((e) => ({
        line: e.line,
        warehouse: e.warehouse,
        product: e.product,
        qty: e.qty,
        value: e.value,
        type: e.type,
      })),
      balances: copyBalances(balances),
      allowNegative: move.allowNegative,
    });
    results.push(r);
    if (r.issues.length === 0) {
      take(r);
      reversed.add(step.of);
    }
  });
  return { results, balances };
}
