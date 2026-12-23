// @vitest-environment node
// The table of money cases itself: that it is whole, and that no expected row breaks what is always
// true. It works no event out: what a case expects is compared with the code in the money tests.
import { describe, expect, it } from 'vitest';
import type { ShareState } from '../src/types.ts';
import {
  type Amounts,
  EVENT_TYPES,
  facts,
  PHASES,
  REFUSALS,
  row,
  STEP_CASES,
  type StepCase,
  VIEW_CASES,
} from './money.cases.ts';

const amountsOf = (s: ShareState): Amounts => [
  s.plannedMinor,
  s.wantedMinor,
  s.grantedMinor,
  s.reservedMinor,
  s.chargedMinor,
  s.bookedMinor,
];

/** What is wrong with the amounts of a row in this phase; the empty text: nothing. */
function wrong([P, W, G, R, C, B]: Amounts, phase: ShareState['phase']): string {
  const used = R + C;
  if (![P, W, G, R, C, B].every((n) => Number.isSafeInteger(n) && n >= 0)) return 'no amount';
  if (B > C) return 'B above C';
  if (used > G || G > W || W > P) return 'not R + C <= G <= W <= P';
  if (phase !== 'open' && P !== used) return 'an ended row keeps more than is used';
  if (phase === 'closed' && (R > 0 || B < C)) return 'closed with something open';
  if (phase === 'closing' && R === 0 && B === C) return 'closing with nothing open';
  return '';
}

/** Every fault of one history: wrong amounts, a refusal that changes something, new room. */
function faults({ start, steps }: StepCase): string[] {
  const found: string[] = [];
  let before = amountsOf(start);
  let phase = start.phase;
  for (const [at, step] of steps.entries()) {
    const say = (what: string) => found.push(`step ${at + 1} (${step.event.type}): ${what}`);
    const bad = wrong(step.after, step.phase);
    if (bad) say(bad);
    const same = String(step.after) === String(before) && step.phase === phase;
    if (step.refused && !same) say('refused and changed');
    const room = ([, , G, R, C]: Amounts) => G - R - C;
    if (step.event.type !== 'grant' && room(step.after) > room(before)) say('more room');
    before = step.after;
    phase = step.phase;
  }
  return found;
}

const steps = STEP_CASES.flatMap((c) => c.steps);

describe('the money cases', () => {
  it('are at least 60, with unique names, each history with a step', () => {
    const names = [...STEP_CASES, ...VIEW_CASES].map((c) => c.name);
    expect(names.length).toBeGreaterThanOrEqual(60);
    expect(names.filter((name, at) => names.indexOf(name) !== at)).toEqual([]);
    expect(STEP_CASES.filter((c) => c.steps.length === 0)).toEqual([]);
  });

  it('hold all 16 worked examples', () => {
    const names = [...STEP_CASES, ...VIEW_CASES].map((c) => c.name).join('\n');
    const missing = Array.from({ length: 16 }, (_, at) => at + 1).filter(
      (n) => !new RegExp(`example ${n}\\b`).test(names),
    );
    expect(missing).toEqual([]);
  });

  it('meet every event type in every phase', () => {
    const met = new Set<string>();
    for (const { start, steps: own } of STEP_CASES) {
      let phase = start.phase;
      for (const step of own) {
        met.add(`${step.event.type} in ${phase}`);
        phase = step.phase;
      }
    }
    const wanted = EVENT_TYPES.flatMap((type) => PHASES.map((phase) => `${type} in ${phase}`));
    expect(wanted).toHaveLength(60);
    expect(wanted.filter((one) => !met.has(one))).toEqual([]);
  });

  it('meet every refusal and end in every phase', () => {
    expect(REFUSALS).toHaveLength(11);
    expect(REFUSALS.filter((refusal) => !steps.some((s) => s.refused === refusal))).toEqual([]);
    expect(PHASES.filter((phase) => !steps.some((s) => s.phase === phase))).toEqual([]);
    const viewed = VIEW_CASES.flatMap((c) => c.states.map((s) => s.phase));
    expect(PHASES.filter((phase) => !viewed.includes(phase))).toEqual([]);
  });

  it.each(STEP_CASES)('$name', (one) => {
    expect(wrong(amountsOf(one.start), one.start.phase)).toBe('');
    expect(faults(one)).toEqual([]);
  });

  it.each(VIEW_CASES)('view: $name', ({ states, paidDays, claimedMinor, openMinor }) => {
    expect(states.map((s) => wrong(amountsOf(s), s.phase)).join('')).toBe('');
    const months = states.map((s) => s.month);
    expect(new Set(months).size).toBe(months.length);
    // The caller names the days of every month whose row is not closed.
    const open = states.filter((s) => s.phase !== 'closed').map((s) => s.month);
    expect(open.filter((month) => paidDays[month] === undefined)).toEqual([]);
    for (const minor of [claimedMinor, openMinor]) {
      expect(Number.isSafeInteger(minor) && minor >= 0).toBe(true);
    }
  });

  it('row and facts are those the cases are worked out with', () => {
    const made = row('2026-01', [9, 8, 7, 3, 2, 1]);
    expect(made).toMatchObject({ month: '2026-01', phase: 'open' });
    expect(amountsOf(made)).toEqual([9, 8, 7, 3, 2, 1]);
    expect(made.holds).toEqual([
      { approachId: 'r', minor: 3, state: 'reserved' },
      { approachId: 'c', minor: 2, state: 'charged' },
    ]);
    expect(row('2026-01', [0, 0, 0, 0, 0, 0], 'closed')).toMatchObject({
      holds: [],
      phase: 'closed',
    });
    const base = { paidDays: 30, budgetMinor: 1000, ceilingMinor: null, accountsMinor: 500 };
    const rest = { receivedMinor: 1000, committedMinor: 500, othersOpenMinor: 0 };
    expect(facts()).toEqual({ ...base, ...rest });
    expect(facts({ paidDays: 0 })).toEqual({ ...base, ...rest, paidDays: 0 });
  });

  it('the rules bite', () => {
    expect(wrong([4, 4, 4, 1, 2, 3], 'open')).toBe('B above C');
    expect(wrong([4, 4, 2, 1, 2, 0], 'open')).toContain('R + C');
    expect(wrong([4, 3, 4, 1, 2, 0], 'open')).toContain('R + C');
    expect(wrong([3, 4, 4, 1, 2, 0], 'open')).toContain('R + C');
    expect(wrong([4, 4, 4, -1, 2, 0], 'open')).toBe('no amount');
    expect(wrong([4, 3, 3, 1, 2, 0], 'stopped')).toContain('more than is used');
    expect(wrong([3, 3, 3, 0, 3, 2], 'closed')).toContain('something open');
    expect(wrong([3, 3, 3, 0, 3, 3], 'closing')).toContain('nothing open');
    const start = row('2026-01', [4, 4, 3, 1, 0, 0]);
    const stop = { type: 'stop' } as const;
    const one = (refused: 'closed' | null, after: Amounts, phase: ShareState['phase'] = 'open') =>
      faults({ name: '', start, steps: [{ event: stop, refused, after, phase }] });
    expect(one('closed', [4, 4, 3, 1, 0, 0])).toEqual([]);
    expect(one('closed', [4, 4, 2, 1, 0, 0])).toEqual(['step 1 (stop): refused and changed']);
    expect(one('closed', [1, 1, 1, 1, 0, 0], 'stopped')).toHaveLength(1);
    expect(one(null, [4, 4, 4, 1, 0, 0])).toEqual(['step 1 (stop): more room']);
  });
});
