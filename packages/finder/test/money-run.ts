// Registers the tests of the money model: every step and view of `money.cases.ts`, and the edges
// the cases leave out. `money.test.ts` (happy-dom) and `money.node.test.ts` (node) both call it.
import { beforeEach, describe, expect, it } from 'vitest';
import { emptyShare, guardView, shareStep } from '../src/money.ts';
import type { ShareEvent, ShareHold, ShareState } from '../src/types.ts';
import { facts, row, STEP_CASES, VIEW_CASES } from './money.cases.ts';

/** A state nobody can change: a write to it throws. */
function frozen(state: ShareState): ShareState {
  for (const hold of state.holds) Object.freeze(hold);
  Object.freeze(state.holds);
  return Object.freeze(state);
}

const amountsOf = (s: ShareState) => [
  s.plannedMinor,
  s.wantedMinor,
  s.grantedMinor,
  s.reservedMinor,
  s.chargedMinor,
  s.bookedMinor,
];
const sumOf = (state: ShareState, kind: ShareHold['state']) =>
  state.holds.filter((hold) => hold.state === kind).reduce((sum, hold) => sum + hold.minor, 0);

/** The refusal of one event, after checking that a refused one gives back the same object. */
function refusalOf(state: ShareState, event: ShareEvent) {
  const result = shareStep(frozen(state), event);
  if (result.refused) expect(result.state).toBe(state);
  return result.refused;
}

const MOST = Number.MAX_SAFE_INTEGER;
const JAN = '2026-01';

export function registerMoneyTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  describe('shareStep', () => {
    it.each(STEP_CASES)('$name', ({ start, steps }) => {
      let state = frozen(start);
      for (const [at, step] of steps.entries()) {
        const next = shareStep(state, step.event);
        const { phase } = next.state;
        const where = `step ${at + 1} (${step.event.type})`;
        expect({ where, refused: next.refused, phase, after: amountsOf(next.state) }).toEqual({
          ...{ where, refused: step.refused, phase: step.phase, after: [...step.after] },
        });
        if (next.refused) expect(next.state).toBe(state);
        expect(next.state.month).toBe(start.month);
        expect(sumOf(next.state, 'reserved')).toBe(next.state.reservedMinor);
        expect(sumOf(next.state, 'charged')).toBe(next.state.chargedMinor);
        state = frozen(next.state);
      }
    });

    it('starts with an empty open row', () => {
      expect(emptyShare(JAN)).toEqual(row(JAN, [0, 0, 0, 0, 0, 0]));
      expect(emptyShare(JAN).holds).not.toBe(emptyShare(JAN).holds);
    });

    it('keeps one hold for each approach, with its last price and state', () => {
      let state = row(JAN, [400, 400, 400, 0, 0, 0]);
      for (const event of [
        { type: 'hold', approachId: 'a', priceMinor: 50, paidDays: 1 },
        { type: 'release', approachId: 'a' },
        { type: 'hold', approachId: 'a', priceMinor: 60, paidDays: 1 },
        { type: 'charge', approachId: 'a' },
      ] satisfies ShareEvent[]) {
        state = shareStep(frozen(state), event).state;
      }
      expect(state.holds).toEqual([{ approachId: 'a', minor: 60, state: 'charged' }]);
    });

    it('a price below 1 is not set, whatever it is', () => {
      const open = row(JAN, [400, 400, 400, 0, 0, 0]);
      for (const priceMinor of [0.5, -0.5, -(2 ** 53), Number.NEGATIVE_INFINITY]) {
        const event = { type: 'hold', approachId: 'a', priceMinor, paidDays: 1 } as const;
        expect(refusalOf(open, event)).toBe('price_not_set');
      }
    });

    it('a closed row has no hold to release or lose', () => {
      const holds: ShareHold[] = [
        { approachId: 'c', minor: 30, state: 'charged' },
        { approachId: 'l', minor: 5, state: 'lost' },
      ];
      const closed = { ...row(JAN, [30, 30, 30, 0, 30, 30], 'closed'), holds };
      expect(refusalOf(closed, { type: 'release', approachId: 'c' })).toBe('no_hold');
      expect(refusalOf(closed, { type: 'lose', approachId: 'c' })).toBe('no_hold');
      expect(refusalOf(closed, { type: 'release', approachId: 'l' })).toBe('no_hold');
      expect(refusalOf(closed, { type: 'lose', approachId: 'l' })).toBeNull();
    });

    it('paid days that are no days count as an unpaid month', () => {
      const open = row(JAN, [400, 400, 400, 0, 0, 0]);
      for (const paidDays of [0, -1, Number.NaN]) {
        const hold = { type: 'hold', approachId: 'a', priceMinor: 1, paidDays } as const;
        expect(refusalOf(open, hold)).toBe('not_paid');
        expect(refusalOf(open, { type: 'grant', facts: facts({ paidDays }) })).toBe('not_paid');
        const fell = shareStep(open, { type: 'funds_fell', facts: facts({ paidDays }) });
        expect(fell.state.grantedMinor).toBe(0);
        expect(guardView([open], [JAN], { [JAN]: paidDays }, true).openMinor).toBe(0);
      }
    });

    it.each(['grant', 'funds_fell', 'budget_fell', 'ceiling_fell'] as const)(
      '%s refuses a sum that is no safe integer, before anything else',
      (type) => {
        const base = facts({ accountsMinor: 0, committedMinor: 0, receivedMinor: MOST });
        for (const phase of ['open', 'stopped', 'closing', 'closed'] as const) {
          const state = row(JAN, [100, 100, 100, 0, 100, 1], phase);
          const none = row(JAN, [100, 100, 100, 0, 100, 0], phase);
          for (const part of [
            {}, // booked 1 + received
            { paidDays: 0, accountsMinor: null, committedMinor: null },
            { receivedMinor: 0, committedMinor: MOST, othersOpenMinor: 1 },
            { receivedMinor: -MOST, committedMinor: 2 },
          ]) {
            const event = { type, facts: { ...base, ...part } };
            expect(refusalOf(state, event)).toBe('bad_amount');
          }
          expect(refusalOf(none, { type, facts: base })).not.toBe('bad_amount');
        }
      },
    );
  });

  describe('guardView', () => {
    it.each(VIEW_CASES)('$name', ({ states, months, paidDays, isOn, claimedMinor, openMinor }) => {
      const rows = Object.freeze(states.map(frozen));
      const expected = { claimedMinor, openMinor };
      expect(guardView(rows, months, paidDays, isOn)).toEqual(expected);
      // The database knows only `open` and `closed`.
      const stored = rows.map((s) => (s.phase === 'closed' ? s : { ...s, phase: 'open' as const }));
      expect(guardView(stored, months, paidDays, isOn)).toEqual(expected);
    });

    it('a sum that is no safe integer is refused by the grant that is asked with it', () => {
      const rows = [JAN, '2026-02'].map((month) => row(month, [MOST, 0, 0, 0, 0, 0]));
      const { openMinor } = guardView(rows, [], { [JAN]: 31, '2026-02': 28 }, true);
      const grant = { type: 'grant', facts: facts({ othersOpenMinor: openMinor }) } as const;
      expect(refusalOf(emptyShare('2026-03'), grant)).toBe('bad_amount');
    });
  });
}
