// Who gets which version, and that it stays so.
import { setTimeout as wait } from 'node:timers/promises';
import { newId } from '@erp/db/id';
import { type Draw, drawArm, type VersionKey } from '@erp/experiments';
import { expect } from 'vitest';
import { ago, DAY, drawOf, HOUR, having, read, running, STOPPED, unitWhere } from './helpers.ts';
import type { Story, StoryHome } from './home.ts';
import { testInput } from './input.ts';

type UnitHome = StoryHome & Required<Pick<StoryHome, 'note' | 'unitRow'>>;
type NoteOptions = Parameters<UnitHome['note']>[2];

const visitor = (): string => `visitor:${newId()}`;

/** Notes `unit` and answers its draw; the test must be open for it. */
async function noted(home: UnitHome, id: string, unit: string, o?: NoteOptions): Promise<Draw> {
  const draw = await home.note(id, unit, o);
  expect(draw, `a draw for ${unit}`).not.toBeNull();
  return drawOf(draw as Draw);
}

/** Notes many units, ten at a time. */
async function notedAll(home: UnitHome, id: string, units: readonly string[]): Promise<Draw[]> {
  const draws: Draw[] = [];
  for (let i = 0; i < units.length; i += 10) {
    const ten = units.slice(i, i + 10).map((unit) => noted(home, id, unit));
    draws.push(...(await Promise.all(ten)));
  }
  return draws;
}

async function rowIs(
  home: UnitHome,
  id: string,
  unit: string,
  draw: Draw,
  counted = true,
  userId: string | null = null,
): Promise<void> {
  const row = await home.unitRow(id, unit);
  expect(row, `the row of ${unit}`).toMatchObject({ ...draw, counted, userId });
}

async function takesNoNewUnit(home: UnitHome, id: string): Promise<void> {
  const unit = visitor();
  expect(await home.note(id, unit), 'closed for new units').toBeNull();
  expect(await home.unitRow(id, unit)).toBeNull();
}

/** The version of a stage that `draw` did not get. */
async function otherDraw(home: UnitHome, id: string, draw: Draw): Promise<Draw> {
  const stage = (await read(home, id)).stages.find((s) => s.no === draw.stage);
  const version: VersionKey = draw.version === 'a' ? 'b' : 'a';
  return { version, stage: draw.stage, share: stage?.shares[version] ?? 0 };
}

/**
 * A test that is about to close for new units, with a unit that was still taken. On a machine that is
 * too slow for the first short time the next one is longer.
 */
async function closingTest(home: UnitHome) {
  for (const left of [1_500, 8_000, 40_000]) {
    const start = ago(DAY - left);
    const ends = start.getTime() + DAY;
    const id = await running(home, { minDays: 1, maxDays: 1 }, start);
    const unit = visitor();
    const draw = await home.note(id, unit);
    if (draw) return { id, unit, draw: drawOf(draw), ends };
    expect(Date.now(), 'closed before its last day had ended').toBeGreaterThan(ends - 500);
  }
  throw new Error('the machine is too slow to note a unit within 40 s');
}

/** Two stages; a visitor and later persons whose own draw would be another version than the visitor's. */
async function visitorOfStage1(home: UnitHome) {
  const id = await running(home, { shares: { a: 6000, b: 4000 } }, ago(2 * HOUR));
  const unit = visitor();
  const draw = await noted(home, id, unit);
  await rowIs(home, id, unit, draw);
  await home.setShares(id, { a: 5000, b: 5000 }, ago(HOUR));
  const test = await read(home, id);
  const person = () => {
    const user = unitWhere('user', (u) =>
      [1, 2].every((stage) => drawArm(test, u, stage).version !== draw.version),
    );
    return { unit: user, userId: user.slice('user:'.length) };
  };
  return { id, test, unit, draw, person };
}

function units(
  id: string,
  title: string,
  tell: (home: UnitHome) => Promise<void>,
  not?: Story['not'],
): Story {
  return {
    id,
    group: 'units',
    title,
    ...(not && { not }),
    run: (home) => tell(having(home, 'note', 'unitRow')),
  };
}

export const UNITS: readonly Story[] = [
  units('ST23', 'a unit noted twice has one row and one answer', async (home) => {
    const id = await running(home, { shares: { a: 5000, b: 5000 } });
    const test = await read(home, id);
    for (const key of ['a', 'b']) {
      const unit = unitWhere('visitor', (u) => drawArm(test, u).version === key);
      expect(await home.unitRow(id, unit)).toBeNull();
      const draw = await noted(home, id, unit);
      expect(draw).toEqual({ version: key, stage: 1, share: 5000 });
      await rowIs(home, id, unit, draw);
      expect(await noted(home, id, unit)).toEqual(draw);
      await rowIs(home, id, unit, draw);
    }

    // One visitor meets many tests: each test has a row and an answer of its own.
    const second = await running(home, { shares: { a: 5000, b: 5000 } });
    const secondTest = await read(home, second);
    const both = unitWhere(
      'visitor',
      (u) => drawArm(test, u).version !== drawArm(secondTest, u).version,
    );
    const inFirst = await noted(home, id, both);
    expect(inFirst).toEqual(drawArm(test, both));
    expect(await home.unitRow(second, both)).toBeNull();
    const inSecond = await noted(home, second, both);
    expect(inSecond).toEqual(drawArm(secondTest, both));
    await rowIs(home, second, both, inSecond);
    await rowIs(home, id, both, inFirst);
    expect(await noted(home, id, both)).toEqual(inFirst);
  }),

  units('ST24', 'the stored row wins over another draw', async (home) => {
    const id = await running(home);
    const drawnFirst = visitor();
    const draw = await noted(home, id, drawnFirst);
    const other = await otherDraw(home, id, draw);
    expect(await noted(home, id, drawnFirst, { draw: other })).toEqual(draw);
    await rowIs(home, id, drawnFirst, draw);

    // The other way round: what was forced first wins over the draw of the test.
    const forcedFirst = visitor();
    const forced = await otherDraw(home, id, drawArm(await read(home, id), forcedFirst));
    expect(await noted(home, id, forcedFirst, { draw: forced })).toEqual(forced);
    expect(await noted(home, id, forcedFirst)).toEqual(forced);
    await rowIs(home, id, forcedFirst, forced);
  }),

  units('ST25', '300 units keep their version while the shares grow', async (home) => {
    const id = await running(home, { shares: { a: 9000, b: 1000 } });
    const all: string[] = [];
    const answers: Draw[] = [];
    const newOnes = async (n: number, stage: number) => {
      const test = await read(home, id);
      const fresh = Array.from({ length: n }, visitor);
      const draws = await notedAll(home, id, fresh);
      expect(draws).toEqual(fresh.map((unit) => drawArm(test, unit)));
      expect(draws.every((d) => d.stage === stage)).toBe(true);
      all.push(...fresh);
      answers.push(...draws);
    };
    await newOnes(300, 1);
    for (const [i, shares] of [
      { a: 7000, b: 3000 },
      { a: 5000, b: 5000 },
    ].entries()) {
      expect(await home.setShares(id, shares, new Date())).toBe(2 + i);
      expect(await notedAll(home, id, all)).toEqual(answers);
      await newOnes(50, 2 + i);
    }
    expect(await notedAll(home, id, all)).toEqual(answers);
  }),

  units('ST26', 'a unit drawn in stage 1 and noted in stage 2 is of stage 1', async (home) => {
    const id = await running(home, { shares: { a: 6000, b: 4000 } });
    await home.setShares(id, { a: 5000, b: 5000 }, new Date());
    const test = await read(home, id);
    const differs = () =>
      unitWhere('visitor', (u) => drawArm(test, u, 1).version !== drawArm(test, u, 2).version);

    const named = differs();
    const ofNamed = drawArm(test, named, 1);
    expect(await noted(home, id, named, { stage: 1 })).toEqual(ofNamed);
    await rowIs(home, id, named, ofNamed);

    const brought = differs();
    const ofBrought = drawArm(test, brought, 1);
    expect(await noted(home, id, brought, { draw: ofBrought })).toEqual(ofBrought);
    await rowIs(home, id, brought, ofBrought);
    expect(await noted(home, id, brought)).toEqual(ofBrought);
  }),

  units('ST27', 'one unit noted ten times at once has one row and one answer', async (home) => {
    const id = await running(home);
    for (let round = 0; round < 3; round += 1) {
      const unit = visitor();
      const own = drawArm(await read(home, id), unit);
      const other = await otherDraw(home, id, own);
      const answers = await Promise.all(
        Array.from({ length: 10 }, (_, i) =>
          noted(home, id, unit, i % 2 === 0 ? {} : { draw: other }),
        ),
      );
      const [first] = answers as [Draw];
      expect([own, other]).toContainEqual(first);
      expect(answers).toEqual(Array(10).fill(first));
      await rowIs(home, id, unit, first);
      expect(await noted(home, id, unit)).toEqual(first);
    }
  }),

  units('ST28', 'only a running test within its days takes a new unit', async (home) => {
    await takesNoNewUnit(home, await home.create(testInput(home.kind)));
    await takesNoNewUnit(home, await running(home, { minDays: 1, maxDays: 1 }, ago(2 * DAY)));

    const ended = await running(home);
    await noted(home, ended, visitor());
    await home.stop(ended, STOPPED, new Date());
    await takesNoNewUnit(home, ended);

    const { id, unit, draw, ends } = await closingTest(home);
    let open = true;
    while (open) {
      open = (await home.note(id, visitor())) !== null;
      if (open) expect(Date.now(), 'still open after its last day').toBeLessThan(ends + 10_000);
      if (open) await wait(100);
    }
    expect(Date.now(), 'closed before its last day had ended').toBeGreaterThan(ends - 500);
    expect((await read(home, id)).state).toBe('running');
    expect(await noted(home, id, unit)).toEqual(draw);
    await rowIs(home, id, unit, draw);
  }),

  units(
    'ST29',
    'the person of a visitor keeps the version of the visitor',
    async (home) => {
      const { id, unit, draw, person } = await visitorOfStage1(home);
      const { unit: user, userId } = person();
      // Twice: the second time finds the visitor already taken over.
      for (let i = 0; i < 2; i += 1) {
        expect(await noted(home, id, user, { before: unit, userId })).toEqual(draw);
        await rowIs(home, id, user, draw, true, userId);
        await rowIs(home, id, unit, draw, false, userId);
      }
    },
    ['tenant'],
  ),

  units(
    'ST30',
    'a second person with the same visitor is drawn anew',
    async (home) => {
      const { id, test, unit, draw, person } = await visitorOfStage1(home);
      const first = person();
      await noted(home, id, first.unit, { before: unit, userId: first.userId });
      const second = person();
      const own = drawArm(test, second.unit);
      expect(own.stage).toBe(2);
      const o = { before: unit, userId: second.userId };
      expect(await noted(home, id, second.unit, o)).toEqual(own);
      await rowIs(home, id, second.unit, own, true, second.userId);
      await rowIs(home, id, unit, draw, false, first.userId);
      await rowIs(home, id, first.unit, draw, true, first.userId);
    },
    ['tenant'],
  ),
];
