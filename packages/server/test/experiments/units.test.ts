// Who got which version of a platform test (TAB1S07), where no story tells it: a caller that read
// the test before a new stage began, a version noted instead of the drawn one, names that are
// refused, and a visitor who becomes a person.
import { newId } from '@erp/db/id';
import { drawArm, type OpenTest, type Stage } from '@erp/experiments';
import { afterAll, describe, expect, it } from 'vitest';
import { drawUnit } from '../../src/experiments/units.ts';
import {
  changePlatformTest,
  deletePlatformTests,
  platformUnits,
  storedPlatformTest,
} from './platform-tests.ts';

afterAll(deletePlatformTests);

const now = new Date();
const visitor = () => `visitor:${newId()}`;
const person = () => {
  const userId = newId();
  return { unit: `user:${userId}`, userId };
};
/** A new unit whose own draw is `version` in every stage of `test`. */
function drawnAs(version: 'a' | 'b', test: OpenTest, make = visitor): string {
  for (;;) {
    const unit = make();
    if (test.stages.every((s) => drawArm(test, unit, s.no).version === version)) return unit;
  }
}
/** `test` as it is after a second stage began in the database. */
async function secondStage(test: OpenTest, shares: Stage['shares']): Promise<OpenTest> {
  const stages = [...test.stages, { no: 2, from: new Date().toISOString(), shares }];
  await changePlatformTest(test.id, { stages });
  return { ...test, stages };
}

describe('drawUnit', () => {
  it('answers what is stored, again and again, with the time of the first call', async () => {
    const test = await storedPlatformTest();
    const unit = visitor();
    const first = await drawUnit({ test, unit, now });
    expect(first).toEqual({
      ...drawArm(test, unit),
      counted: true,
      seenAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT.*Z$/),
      added: true,
    });
    // The retry of a caller that never heard the first answer.
    expect(await drawUnit({ test, unit, now })).toEqual({ ...first, added: false });
    expect(await platformUnits(test.id)).toHaveLength(1);
  });

  it('gives one version to callers before and after a stage that begins in between', async () => {
    const old = await storedPlatformTest({
      stages: [{ no: 1, from: now.toISOString(), shares: { a: 10_000, b: 0 } }],
    });
    const [early, late] = [visitor(), visitor()];
    const next = await secondStage(old, { a: 0, b: 10_000 });
    const byOld = await drawUnit({ test: old, unit: early, now });
    expect(byOld).toMatchObject({ version: 'a', stage: 1, share: 10_000, added: true });
    expect(await drawUnit({ test: next, unit: early, now })).toEqual({ ...byOld, added: false });

    const byNext = await drawUnit({ test: next, unit: late, now });
    expect(byNext).toMatchObject({ version: 'b', stage: 2, share: 10_000, added: true });
    expect(await drawUnit({ test: old, unit: late, now })).toEqual({ ...byNext, added: false });

    // And at the same moment.
    const unit = visitor();
    const answers = await Promise.all(
      Array.from({ length: 10 }, (_, i) => drawUnit({ test: i % 2 ? old : next, unit, now })),
    );
    expect(new Set(answers.map((d) => `${d?.version}${d?.stage}${d?.seenAt}`)).size).toBe(1);
    expect(answers.filter((d) => d?.added)).toHaveLength(1);
  });

  it('notes the version `counts` names, with its own share', async () => {
    const test = await storedPlatformTest({
      stages: [{ no: 1, from: now.toISOString(), shares: { a: 9000, b: 1000 } }],
    });
    const unit = drawnAs('b', test);
    const asked: unknown[] = [];
    const noted = await drawUnit({
      test,
      unit,
      counts: (draw) => {
        asked.push(draw);
        return 'a';
      },
      now,
    });
    expect(asked).toEqual([{ version: 'b', stage: 1, share: 1000 }]);
    expect(noted).toMatchObject({ version: 'a', stage: 1, share: 9000, added: true });
    expect(await drawUnit({ test, unit, now })).toEqual({ ...noted, added: false });
  });

  it('lets the refusal of a version without a share through, and stores nothing', async () => {
    const test = await secondStage(await storedPlatformTest(), { a: 10_000, b: 0 });
    const unit = visitor();
    for (const version of ['b', 'c'] as const) {
      await expect(drawUnit({ test, unit, counts: () => version, now })).rejects.toMatchObject({
        code: 'INVALID_DRAW',
      });
    }
    expect(await platformUnits(test.id)).toEqual([]);
  });

  it('is null for a new unit of a test that takes none, never for a unit with a row', async () => {
    const test = await storedPlatformTest();
    const unit = visitor();
    const first = await drawUnit({ test, unit, now });
    await changePlatformTest(test.id, { state: 'waits' });
    expect(await drawUnit({ test, unit: visitor(), now })).toBeNull();
    expect(await drawUnit({ test, unit, now })).toEqual({ ...first, added: false });
    await changePlatformTest(test.id, {
      state: 'ended',
      endedAt: now.toISOString(),
      outcome: 'stopped',
    });
    expect(await drawUnit({ test, unit: visitor(), now })).toBeNull();
    expect(await platformUnits(test.id)).toHaveLength(1);
  });

  it('refuses a test of a tenant', async () => {
    const test: OpenTest = { ...(await storedPlatformTest()), scope: 'tenant' };
    await expect(drawUnit({ test, unit: visitor(), now })).rejects.toThrow(TypeError);
    expect(await platformUnits(test.id)).toEqual([]);
  });
});

describe('the name of a unit', () => {
  it.each([
    ['an e-mail address', 'visitor:someone@example.com'],
    ['121 characters', 'x'.repeat(121)],
    ['no character', ''],
    ['a NUL', 'visitor:\u0000'],
    ['half a surrogate pair', 'visitor:\ud83d'],
    ['no text', 7 as unknown as string],
  ])('%s is refused before anything is written, and not repeated', async (_what, name) => {
    const test = await storedPlatformTest();
    const seen = visitor();
    await drawUnit({ test, unit: seen, now });
    const was = await platformUnits(test.id);
    for (const input of [{ unit: name }, { ...person(), before: name }]) {
      const [result] = await Promise.allSettled([drawUnit({ test, ...input, now })]);
      expect(result).toMatchObject({ status: 'rejected', reason: expect.any(TypeError) });
      expect(String((result as PromiseRejectedResult).reason)).not.toContain('someone');
    }
    expect(await platformUnits(test.id)).toEqual(was);
  });

  it('may have 120 characters of any script', async () => {
    const test = await storedPlatformTest();
    for (const unit of ['x'.repeat(120), '🙂'.repeat(120)]) {
      expect(await drawUnit({ test, unit, now })).toMatchObject({ added: true });
    }
  });
});

describe('a visitor who becomes a person', () => {
  it('needs the person: `before` without `userId` is refused', async () => {
    const test = await storedPlatformTest();
    const before = visitor();
    await drawUnit({ test, unit: before, now });
    const was = await platformUnits(test.id);
    for (const without of [{}, { userId: '' }]) {
      await expect(
        drawUnit({ test, unit: person().unit, before, ...without, now }),
      ).rejects.toThrow(TypeError);
    }
    expect(await platformUnits(test.id)).toEqual(was);
  });

  it('twice at once and again later: the visitor’s version, once counted', async () => {
    const test = await storedPlatformTest();
    const before = drawnAs('b', test);
    const seen = await drawUnit({ test, unit: before, now });
    const p = person();
    const twice = await Promise.all([1, 2].map(() => drawUnit({ test, ...p, before, now })));
    twice.push(await drawUnit({ test, ...p, before, now }), await drawUnit({ test, ...p, now }));
    for (const answer of twice) expect(answer).toEqual({ ...seen, added: answer?.added });
    expect(twice.filter((d) => d?.added)).toHaveLength(1);
    const rows = await platformUnits(test.id);
    expect(rows.map((r) => [r.unit, r.version, r.counted, r.user_id])).toEqual([
      [p.unit, 'b', true, p.userId],
      [before, 'b', false, p.userId],
    ]);
  });
});
