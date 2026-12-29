// Tests of KLF1, model half: the histories of @erp/finder reach what they should and name a faulty
// money model, and the command refuses to stand for the database half. Nothing is recorded here.
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { shareStep } from '../../../packages/finder/src/money.ts';
import { runHistories, type Step } from '../../../packages/finder/test/histories.ts';
import { HISTORIES, readingOf, refusalOf, rowOf, SEED, TARGET } from '../finder-money.mjs';

/** The model with a fault: `event` of these types gives what `fault` makes of the right answer. */
const faulty =
  (types: string, fault: (...args: [...Parameters<Step>, ReturnType<Step>]) => object): Step =>
  (state, event) => {
    const right = shareStep(state, event);
    const isHit = types.split(' ').includes(event.type) && right.refused === null;
    return isHit
      ? { refused: null, state: { ...right.state, ...fault(state, event, right) } }
      : right;
  };

/** A grant as an addition to what is granted, not as a whole amount. */
const ADDITION = faulty('grant', (state, _, right) => ({
  grantedMinor: Math.min(state.wantedMinor, state.grantedMinor + right.state.grantedMinor),
}));

describe('the histories', () => {
  it('hold with the model as it is, and reach every event, refusal and phase', () => {
    const seen = { changed: new Set(), refused: new Set(), phases: new Set() };
    const bounded = { byWish: 0, byMoneyOrBudget: 0 };
    const watched: Step = (state, event) => {
      const answer = shareStep(state, event);
      if (answer.refused) seen.refused.add(answer.refused);
      else if (answer.state !== state) seen.changed.add(event.type);
      seen.phases.add(answer.state.phase);
      if (event.type === 'grant' && !answer.refused) {
        const isWhole = answer.state.grantedMinor === state.wantedMinor;
        bounded[isWhole ? 'byWish' : 'byMoneyOrBudget'] += 1;
      }
      return answer;
    };
    const { histories, events, refused, broken } = runHistories(SEED, 3_000, watched);
    expect(broken).toEqual([]);
    expect(histories).toBe(3_000);
    expect(events / histories).toBeGreaterThan(20);
    for (let seed = SEED; seed < SEED + 300; seed += 1) {
      expect(runHistories(seed, 1).events).toBeLessThanOrEqual(40);
    }
    expect(refused).toBeGreaterThan(histories);
    expect(seen.changed.size).toBe(15);
    expect(seen.refused.size).toBe(11);
    expect(seen.phases.size).toBe(4);
    // Both sides want the same money: else the two sums would hold by themselves.
    expect(bounded.byWish).toBeGreaterThan(histories);
    expect(bounded.byMoneyOrBudget).toBeGreaterThan(histories);
  });

  it('names a grant that is taken as an addition, whole and to be played again', () => {
    const { broken } = runHistories(SEED, 200, ADDITION);
    const [first] = broken;
    if (!first) throw new Error('not found');
    // The others are `repeat`: an addition made twice is not made once.
    expect(first.name).toBe('grant');
    expect(first.why).toMatch(/^\d+, not \d+$/);
    expect(first.events.at(-1)).toMatchObject([expect.any(String), { type: 'grant' }]);
    expect(runHistories(first.seed, 1, ADDITION).broken).toEqual([first]);
    expect(runHistories(first.seed, 1).broken).toEqual([]);
  });

  it.each<[rule: string, fault: string, step: Step]>([
    ['money', 'money that went back lowers nothing', faulty('funds_fell', (state) => state)],
    ['budget', 'a lower budget lowers nothing', faulty('budget_fell ceiling_fell', (s) => s)],
    [
      'room',
      'a release gives its room back',
      faulty('release', (state) =>
        state.phase === 'open' ? { grantedMinor: state.grantedMinor } : {},
      ),
    ],
    [
      'holds',
      'a charge is not taken from what is held',
      faulty('charge', (s) => ({ reservedMinor: s.reservedMinor })),
    ],
    ['order', 'more is booked than charged', faulty('close', () => ({ bookedMinor: 5_000 }))],
    ['amounts', 'half an amount', faulty('want', () => ({ wantedMinor: 0.5 }))],
    [
      'phase',
      'a stop that leaves the plan',
      faulty('stop', (s) => ({ plannedMinor: s.plannedMinor + 1 })),
    ],
    [
      'repeat',
      'a second `lose` takes more',
      faulty('lose', (s) => ({ plannedMinor: s.plannedMinor + 1 })),
    ],
    [
      'refused',
      'a refusal makes a new row',
      (state, event) => ({
        ...shareStep(state, event),
        ...(event.type === 'hold' && { state: { ...state }, refused: 'share_used' as const }),
      }),
    ],
    [
      'thrown',
      'an exception',
      () => {
        throw new TypeError('no');
      },
    ],
  ])('name the rule %s: %s', (rule, _, step) => {
    const { broken } = runHistories(SEED, 3_000, step);
    expect(broken.map((one) => one.name)).toContain(rule);
  });
});

describe('the command', () => {
  it('stands for one half only', () => {
    expect(refusalOf(['--only', 'model', '--gate'])).toBeNull();
    expect(refusalOf(['--only', 'database'])).toContain('not known');
    expect(refusalOf(['--fast'])).toContain('--fast');
    const { status, stderr } = spawnSync(
      process.execPath,
      ['tools/kpi/finder-money.mjs', '--gate'],
      {
        encoding: 'utf8',
      },
    );
    expect(status).toBe(2);
    expect(stderr).toContain('the database half comes with TLFM');
  });

  it('passes only when all histories were played and none is broken', () => {
    const good = { histories: HISTORIES, events: 3 * HISTORIES, refused: 7, broken: [] };
    const reading = readingOf(good, 12.34);
    expect(reading).toMatchObject({ value: 0, target: TARGET, pass: true });
    expect(reading.detail).toMatch(/^model half: 0 of 100000 histories broken; 300000 events, 7 /);
    expect(rowOf('2026-12-24', 'TLFKS14', reading)).toBe(
      `| 2026-12-24 | TLFKS14 | KLF1 | ${reading.detail} | target met; node tools/kpi/finder-money.mjs --only model |`,
    );
    expect(readingOf({ ...good, histories: 10 }, 1).pass).toBe(false);
    expect(readingOf({ ...good, events: 0 }, 1).pass).toBe(false);
    const { broken } = runHistories(SEED, 200, ADDITION);
    const missed = readingOf({ ...good, broken }, 1);
    expect(missed).toMatchObject({ value: broken.length, pass: false });
    expect(missed.detail).toContain(`(grant, repeat; first seed ${broken[0]?.seed})`);
    expect(rowOf('2026-12-24', 'TLFKS14', missed)).toContain('| target missed;');
  });
});
