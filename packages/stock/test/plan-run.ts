// Registers the tests of `plan.ts` (design part 16, section 4.1, rules 1 to 6; spec Q16.5 to Q16.7):
// one test per fixed case of `plan-cases.ts`, each asserting the whole plan, then the rules that
// hold for every input (inputs never mutated, results fresh, two lines with one key refused).
// `plan.test.ts` (happy-dom) and `plan.node.test.ts` (node) both call it, so the two environments
// run the same cases; each test first asserts its environment.
import { beforeEach, describe, expect, it } from 'vitest';
import { type PlanInput, planMove, planReversal } from '../src/index.ts';
import { PLAN_CASES, type PlanCase } from './plan-cases.ts';

const U = 1_000_000n; // one unit of quantity

function run(c: PlanCase) {
  return 'move' in c ? planMove(c.move) : planReversal(c.reversal);
}

function input(c: PlanCase): unknown {
  return 'move' in c ? c.move : c.reversal;
}

/** `typeof window` is `'object'` under happy-dom and `'undefined'` under node. */
export function registerPlanTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  describe('fixed plan cases', () => {
    for (const c of PLAN_CASES) {
      it(c.name, () => {
        expect(run(c)).toEqual(c.expected);
      });
    }
  });

  describe('plan inputs and results', () => {
    it('never mutates an input, for every fixed case', () => {
      // a deep copy taken before the plan equals the input after it
      for (const c of PLAN_CASES) {
        const before = structuredClone(input(c));
        run(c);
        expect(input(c), c.name).toEqual(before);
      }
    });

    it('returns fresh balances, never the objects it was given', () => {
      // a count equal to the stock lists its key unchanged, as a new object
      const s = { qty: 3n * U, value: 1000n, rate: 333_333_333_333_333n };
      const move: PlanInput = {
        kind: 'count',
        warehouse: 'W',
        lines: [{ key: 'l1', product: 'P', counted: 3n * U }],
        balances: { 'W|P': s },
        allowNegative: {},
        fallbackRate: {},
      };
      const a = planMove(move);
      expect(a.balances['W|P']).toEqual(s);
      expect(a.balances['W|P']).not.toBe(s);
      expect(a.balances).not.toBe(move.balances);
      const b = planReversal({ entries: [], balances: move.balances, allowNegative: {} });
      expect(b.balances).not.toBe(move.balances);
    });

    it('gives an equal but separate result on a second call', () => {
      // the same input twice: equal plans, no object shared between them
      for (const c of PLAN_CASES) {
        const a = run(c);
        const b = run(c);
        expect(b, c.name).toEqual(a);
        expect(b).not.toBe(a);
        expect(b.entries).not.toBe(a.entries);
        expect(b.issues).not.toBe(a.issues);
      }
    });

    it('counts null as absent for qty, value and counted (T16VS04 "Line input issues")', () => {
      // a caller reading stored lines may hand `null` where the field is missing; the types
      // allow it only for `unitCost`, so the cast stands for that caller
      const absent = null as unknown as bigint;
      const base = { warehouse: 'W', balances: {}, allowNegative: {}, fallbackRate: {} };
      // receipt: l1 qty null → quantity_required, l2 value null → cost_required, l3 planned:
      // (0, 0) + (1, 10) = (1, 10), rate 10 per unit
      expect(
        planMove({
          ...base,
          kind: 'receipt',
          lines: [
            { key: 'l1', product: 'P', qty: absent, value: 1n },
            { key: 'l2', product: 'P', qty: U, value: absent },
            { key: 'l3', product: 'P', qty: U, value: 10n },
          ],
        }),
      ).toEqual({
        entries: [
          {
            line: 'l3',
            warehouse: 'W',
            product: 'P',
            qty: U,
            value: 10n,
            type: 'move',
            qtyAfter: U,
            valueAfter: 10n,
          },
        ],
        balances: { 'W|P': { qty: U, value: 10n, rate: 10_000_000_000_000n } },
        lines: { l3: { delta: U, value: 10n } },
        total: 10n,
        issues: [
          { line: 'l1', code: 'quantity_required' },
          { line: 'l2', code: 'cost_required' },
        ],
      });
      // issue, transfer, adjustment: qty null → quantity_required; count: counted null →
      // counted_required; nothing planned
      const only = (kind: PlanInput['kind'], line: PlanInput['lines'][number], extra = {}) =>
        planMove({ ...base, ...extra, kind, lines: [line] });
      const none = { entries: [], balances: {}, lines: {}, total: 0n };
      const required = { ...none, issues: [{ line: 'l1', code: 'quantity_required' }] };
      expect(only('issue', { key: 'l1', product: 'P', qty: absent })).toEqual(required);
      expect(
        only('transfer', { key: 'l1', product: 'P', qty: absent }, { toWarehouse: 'X' }),
      ).toEqual(required);
      expect(only('adjustment', { key: 'l1', product: 'P', qty: absent, unitCost: 1n })).toEqual(
        required,
      );
      expect(only('count', { key: 'l1', product: 'P', counted: absent, unitCost: 1n })).toEqual({
        ...none,
        issues: [{ line: 'l1', code: 'counted_required' }],
      });
    });

    it('throws RangeError for two lines with one key, whatever the kind and the issues', () => {
      // a receipt of two good lines keyed l1
      const base = { warehouse: 'W', balances: {}, allowNegative: {}, fallbackRate: {} };
      expect(() =>
        planMove({
          ...base,
          kind: 'receipt',
          lines: [
            { key: 'l1', product: 'P', qty: U, value: 1n },
            { key: 'l1', product: 'P2', qty: U, value: 1n },
          ],
        }),
      ).toThrow(RangeError);
      // a count whose lines have input issues
      expect(() =>
        planMove({
          ...base,
          kind: 'count',
          lines: [
            { key: 'l1', product: 'P' },
            { key: 'l2', product: 'P', counted: 0n },
            { key: 'l1', product: 'P', counted: -1n },
          ],
        }),
      ).toThrow(RangeError);
      // a transfer that also has a move issue (no destination)
      expect(() =>
        planMove({
          ...base,
          kind: 'transfer',
          lines: [
            { key: 'l1', product: 'P', qty: U },
            { key: 'l1', product: 'P', qty: U },
          ],
        }),
      ).toThrow(RangeError);
    });
  });
}
