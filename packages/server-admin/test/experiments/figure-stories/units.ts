// How a unit gets into the totals: when it is asked for, what is added, and that it is added once.

import { expect } from 'vitest';
import type { FigureStory } from './home.ts';
import {
  at,
  crowd,
  evenly,
  goal,
  iso,
  money,
  type PlannedUnit,
  planned,
  settles,
  stage,
  totalsAre,
  unitIs,
} from './home.ts';

const story = (id: string, title: string, run: FigureStory['run']): FigureStory => ({
  id,
  group: 'units',
  title,
  run,
});

export const UNITS: readonly FigureStory[] = [
  story('FS01', 'three goals at 24, 24 and 72 hours are read in order', async (home) => {
    const first = planned('a', iso(0));
    const second = planned('b', iso(2, 1));
    const id = await home.open({
      ...evenly,
      // The one of 72 hours stands first, and the two of 24 not in the order of the alphabet.
      goals: [
        goal('third_3d', { afterHours: 72, role: 'guard' }),
        goal('zeta_1d'),
        goal('alpha_1d', { role: 'shown' }),
      ],
      units: [second, first],
    });
    const asked: string[] = [];
    home.answers(id, (key, unit) => {
      asked.push(`${key} ${unit === first.unit ? 'first' : 'second'}`);
      return key === 'alpha_1d' ? 0 : 1;
    });

    // Seen on day 0 at 00:00, so due on day 1 at 00:00 and not a minute before.
    await unitIs(home, id, first, 0, iso(1));
    expect(await home.measureOnce(id, at(0, 23, 59))).toBe(0);
    expect(asked).toEqual([]);
    // One goal a slice. The next one is due 24 hours after the unit was seen too: at once.
    expect(await home.measureOnce(id, at(1))).toBe(1);
    await unitIs(home, id, first, 1, iso(1));
    expect(await home.measureOnce(id, at(1))).toBe(1);
    // 72 hours after day 0 at 00:00.
    await unitIs(home, id, first, 2, iso(3));
    expect(await home.measureOnce(id, at(2, 23, 59))).toBe(0);

    // On day 3 at 01:00 the first unit waits for its third goal since 00:00, and the second one, seen on day 2
    // at 01:00, for its first since now. A slice asks for one goal: that of the unit that waits longest.
    await settles(home, id, at(3, 1), 3);
    await unitIs(home, id, first, 3, null);
    // 72 hours after day 2 at 01:00.
    await unitIs(home, id, second, 2, iso(5, 1));
    expect(asked).toEqual([
      'zeta_1d first',
      'alpha_1d first',
      'third_3d first',
      'zeta_1d second',
      'alpha_1d second',
    ]);
    await totalsAre(home, id, [
      ['zeta_1d', 1, 'a', 'units', 1, 1, 1, 1],
      ['zeta_1d', 1, 'b', 'units', 1, 1, 1, 1],
      // The value 0 is a result: the unit counts, and is no hit.
      ['alpha_1d', 1, 'a', 'units', 1, 0, 0, 0],
      ['alpha_1d', 1, 'b', 'units', 1, 0, 0, 0],
      ['third_3d', 1, 'a', 'units', 1, 1, 1, 1],
    ]);
  }),

  story(
    'FS02',
    'an amount is cut at capMinor, and at uncutCapMinor in a second total',
    async (home) => {
      // Cut at 10,000 and at 50,000.
      const values = [0, 4_000, 10_000, 12_000, 60_000];
      const units = crowd('aaaaa', 1, { from: at(0) });
      const id = await home.open({ ...evenly, goals: [money('paid_1d')], units });
      home.answers(id, (_goal, unit) => values[units.findIndex((u) => u.unit === unit)]);
      await settles(home, id, at(2), 5);
      await totalsAre(home, id, [
        // 0 + 4,000 + 10,000 + 10,000 + 10,000 = 34,000; the squares 0 + 16 + 100 + 100 + 100 = 316 million.
        ['paid_1d', 1, 'a', 'units', 5, 34_000, 316_000_000, 4],
        // 0 + 4,000 + 10,000 + 12,000 + 50,000 = 76,000; 0 + 16 + 100 + 144 + 2,500 = 2,760 million.
        ['paid_1d:uncut', 1, 'a', 'units', 5, 76_000, 2_760_000_000, 4],
      ]);
    },
  ),

  story('FS03', 'null, or what no value can be, is asked again after 6 hours', async (home) => {
    const units = crowd('ab'.repeat(3), 1, { from: at(0), step: 0 });
    // No value, not named, no number, no share, below 0; the sixth has its value at once.
    const early = [null, undefined, Number.NaN, 0.5, -1, 1];
    const id = await home.open({ ...evenly, goals: [goal('chosen_1d')], units });
    home.answers(id, (_goal, unit) => early[units.findIndex((u) => u.unit === unit)]);
    // Asked half an hour after they were due.
    expect(await home.measureOnce(id, at(1, 0, 30))).toBe(1);
    await totalsAre(home, id, [['chosen_1d', 1, 'b', 'units', 1, 1, 1, 1]]);
    // 6 hours after they were asked, not after they were due.
    for (const unit of units.slice(0, 5)) await unitIs(home, id, unit, 0, iso(1, 6, 30));

    home.answers(id, () => 1);
    expect(await home.measureOnce(id, at(1, 6, 29))).toBe(0);
    await settles(home, id, at(1, 6, 30), 5);
    for (const unit of units) await unitIs(home, id, unit, 1, null);
    // 3 of each version, each with the value 1.
    await totalsAre(home, id, [
      ['chosen_1d', 1, 'a', 'units', 3, 3, 3, 3],
      ['chosen_1d', 1, 'b', 'units', 3, 3, 3, 3],
    ]);

    // An amount is a whole number of cents, and never below 0.
    const [half, below] = [planned('a', iso(1)), planned('a', iso(1))];
    const paid = await home.open({ ...evenly, goals: [money('paid_1d')], units: [half, below] });
    home.answers(paid, (_goal, unit) => (unit === half.unit ? 10.5 : -700));
    expect(await home.measureOnce(paid, at(2))).toBe(0);
    for (const unit of [half, below]) await unitIs(home, paid, unit, 0, iso(2, 6));
    await totalsAre(home, paid, []);
  }),

  story('FS04', 'null for 7 days is missing, and the next goal is still read', async (home) => {
    const never = planned('a', iso(0));
    const late = planned('b', iso(0));
    // What the answer does not name, and what no value can be, is missing in the end like null.
    const unnamed = planned('a', iso(0));
    const wrong = planned('a', iso(0));
    const id = await home.open({
      ...evenly,
      goals: [money('paid_1d'), goal('stayed_2d', { afterHours: 48, role: 'guard' })],
      units: [never, late, unnamed, wrong],
    });
    const noValue = (unit: string) =>
      unit === unnamed.unit ? undefined : unit === wrong.unit ? 0.5 : null;
    home.answers(id, (key, unit) => (key === 'paid_1d' ? noValue(unit) : 1));
    expect(await home.measureOnce(id, at(1))).toBe(0);
    // The time of the goal is day 1 at 00:00, so its 7 days are over on day 8 at 00:00.
    expect(await home.measureOnce(id, at(7, 23, 59))).toBe(0);
    await unitIs(home, id, never, 0, iso(8, 5, 59));
    await totalsAre(home, id, []);

    // After the 7 days a value is still a value; only what has none is missing.
    home.answers(id, (key, unit) =>
      key === 'stayed_2d' ? 1 : unit === late.unit ? 700 : noValue(unit),
    );
    expect(await home.measureOnce(id, at(8, 5, 59))).toBe(4);
    // The next goal is due since day 2.
    for (const unit of [never, unnamed, wrong]) await unitIs(home, id, unit, 1, iso(2));
    await settles(home, id, at(8, 6), 4);
    await unitIs(home, id, never, 2, null);
    await totalsAre(home, id, [
      // Nothing of the three is in the goal's own totals: no row for `a`, in neither of the two.
      ['paid_1d:missing', 1, 'a', 'units', 3, 0, 0, 0],
      // 700² = 490,000.
      ['paid_1d', 1, 'b', 'units', 1, 700, 490_000, 1],
      ['paid_1d:uncut', 1, 'b', 'units', 1, 700, 490_000, 1],
      ['stayed_2d', 1, 'a', 'units', 3, 3, 3, 3],
      ['stayed_2d', 1, 'b', 'units', 1, 1, 1, 1],
    ]);
  }),

  story('FS05', 'two slices at once and a killed one count each unit once', async (home) => {
    const units = crowd('ab', 20, { from: at(0) });
    // Both goals at 24 hours: after the first one a unit is due as before, only for another goal.
    const id = await home.open({
      ...evenly,
      goals: [money('paid_1d'), goal('stayed_1d', { role: 'guard' })],
      units,
    });
    home.answers(id, (key) => (key === 'paid_1d' ? 3_000 : 1));
    const all = async (goalsDone: number, due: boolean) => {
      for (const unit of units) {
        const seen = Date.parse(unit.seenAt);
        const next = due ? new Date(seen + 86_400_000).toISOString() : null;
        await unitIs(home, id, unit, goalsDone, next);
      }
    };

    // Killed after its first write: nothing of it is there.
    await home.killedMeasure(id, at(2));
    await totalsAre(home, id, []);
    await all(0, true);

    await home.measureTwice(id, at(2));
    // 20 units of each version: 20 × 3,000 = 60,000 and 20 × 9,000,000 = 180,000,000.
    const paid = [
      ['paid_1d', 1, 'a', 'units', 20, 60_000, 180_000_000, 20],
      ['paid_1d', 1, 'b', 'units', 20, 60_000, 180_000_000, 20],
      ['paid_1d:uncut', 1, 'a', 'units', 20, 60_000, 180_000_000, 20],
      ['paid_1d:uncut', 1, 'b', 'units', 20, 60_000, 180_000_000, 20],
    ] as const;
    await totalsAre(home, id, paid);
    await all(1, true);

    await home.killedMeasure(id, at(2));
    await totalsAre(home, id, paid);
    await all(1, true);

    await home.measureTwice(id, at(2));
    await all(2, false);
    await totalsAre(home, id, [
      ...paid,
      ['stayed_1d', 1, 'a', 'units', 20, 20, 20, 20],
      ['stayed_1d', 1, 'b', 'units', 20, 20, 20, 20],
    ]);
    expect(await home.measureOnce(id, at(2))).toBe(0);
  }),

  story(
    'FS06',
    'a unit not counted is not measured, and a dropped version keeps its results',
    async (home) => {
      const visitor = planned('b', iso(0), { counted: false });
      // Seen before `b` was dropped on day 2; its result comes after.
      const ofDropped = planned('b', iso(1, 12));
      const ofLater = planned('c', iso(2, 12), { stage: 2 });
      // A test that waits for staff is measured like one that runs.
      const id = await home.open({
        ...evenly,
        stages: [
          stage(1, 0, { a: 4000, b: 3000, c: 3000 }),
          stage(2, 2, { a: 5000, b: 0, c: 5000 }),
        ],
        goals: [goal('chosen_1d')],
        units: [visitor, ofDropped, ofLater],
        state: 'waits',
        winner: 'c',
        dropped: [{ key: 'b', at: iso(2) }],
      });
      const asked: string[] = [];
      home.answers(id, (_goal, unit) => {
        asked.push(unit);
        return 1;
      });
      await settles(home, id, at(4), 2);
      expect(asked).toEqual([ofDropped.unit, ofLater.unit]);
      expect((await home.unit(id, visitor.unit))?.goalsDone).toBe(0);
      // Each in the stage and the version of its row.
      await totalsAre(home, id, [
        ['chosen_1d', 1, 'b', 'units', 1, 1, 1, 1],
        ['chosen_1d', 2, 'c', 'units', 1, 1, 1, 1],
      ]);
    },
  ),

  story('FS07', '501 due units are measured in two slices, the oldest first', async (home) => {
    // 251 of `a` and 250 of `b`, one a minute; told to the home from the last to the first.
    const units = [...crowd('ab', 250, { from: at(0) }), planned('a', iso(0, 8, 20))];
    const id = await home.open({
      ...evenly,
      goals: [goal('chosen_1d')],
      units: [...units].reverse(),
    });
    home.answers(id, () => 1);
    expect(await home.measureOnce(id, at(2))).toBe(500);
    // The newest is left: seen 500 minutes, which is 8 hours and 20 minutes, after day 0 at 00:00.
    await unitIs(home, id, units[500] as PlannedUnit, 0, iso(1, 8, 20));
    await totalsAre(home, id, [
      ['chosen_1d', 1, 'a', 'units', 250, 250, 250, 250],
      ['chosen_1d', 1, 'b', 'units', 250, 250, 250, 250],
    ]);
    expect(await home.measureOnce(id, at(2))).toBe(1);
    expect(await home.measureOnce(id, at(2))).toBe(0);
    await totalsAre(home, id, [
      ['chosen_1d', 1, 'a', 'units', 251, 251, 251, 251],
      ['chosen_1d', 1, 'b', 'units', 250, 250, 250, 250],
    ]);
  }),
];
