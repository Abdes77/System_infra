// The life of a test, in every home.
import { newId } from '@erp/db/id';
import { drawArm, type TestInput } from '@erp/experiments';
import { expect } from 'vitest';
import {
  ago,
  type Code,
  count,
  DAY,
  eventNames,
  everyMove,
  HOUR,
  holds,
  isDraft,
  isMoment,
  killed,
  parts,
  read,
  refused,
  refusedWith,
  remember,
  running,
  STOPPED,
} from './helpers.ts';
import type { Story } from './home.ts';
import { goal, testInput, version } from './input.ts';

/** How often a story lets two calls race: one round may go well by luck. */
const ROUNDS = 3;

/** Another content than `testInput` in every field. */
const otherInput = (kind: string): TestInput =>
  testInput(kind, {
    name: 'Another test',
    versions: [version('third'), version('fourth'), version('fifth')],
    shares: { a: 5000, b: 3000, c: 2000 },
    goals: [
      goal('revenue_60d', {
        measure: 'amount',
        afterHours: 1440,
        baseline: 5000,
        capMinor: 100_000,
        uncutCapMinor: 900_000,
        uncutBaseline: 6000,
        currency: 'EUR',
      }),
      goal('complaints_7d', { role: 'guard', better: 'less', afterHours: 168, tolerance: 0.2 }),
    ],
    minDays: 7,
    maxDays: 30,
  });

const threeVersions = {
  versions: [version('first'), version('second'), version('third')],
  shares: { a: 5000, b: 2000, c: 3000 },
};

/** One call went through; the others were refused with one of the codes. */
function oneThrough(results: readonly PromiseSettledResult<unknown>[], ...codes: Code[]): void {
  for (const r of results) if (r.status === 'rejected') refusedWith(r.reason, ...codes);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
}

async function eachRound(tell: () => Promise<void>): Promise<void> {
  for (let i = 0; i < ROUNDS; i += 1) await tell();
}

const life = (id: string, title: string, run: Story['run']): Story => ({
  id,
  group: 'life',
  title,
  run,
});

export const LIFE: readonly Story[] = [
  life('ST01', 'a new test is a draft with rev 1, one event and one stage', async (home) => {
    const input = otherInput(home.kind);
    const id = await home.create(input);
    const test = await read(home, id);
    expect(test.id).toBe(id);
    isDraft(test, 1);
    holds(test, input);
    expect(await eventNames(home, id)).toEqual(['created']);
    expect(await home.read(newId())).toBeNull();
  }),

  life('ST02', 'a second create with one key answers the first test', async (home) => {
    const key = newId();
    const input = testInput(home.kind, { key });
    const id = await home.create(input);
    const unchanged = await remember(home, id);
    expect(await home.create({ ...otherInput(home.kind), key })).toBe(id);
    await unchanged();
    holds(await read(home, id), input);

    await home.start(id, 1, new Date());
    const stillUnchanged = await remember(home, id);
    expect(await home.create({ ...otherInput(home.kind), key })).toBe(id);
    await stillUnchanged();
  }),

  life('ST03', 'two creates at once with one key make one test', async (home) => {
    await eachRound(async () => {
      const key = newId();
      const inputs = [testInput(home.kind, { key }), { ...otherInput(home.kind), key }] as const;
      const [one, two] = await Promise.all(inputs.map((input) => home.create(input)));
      expect(two).toBe(one);
      const test = await read(home, one as string);
      isDraft(test, 1);
      holds(test, test.name === inputs[0].name ? inputs[0] : inputs[1]);
      expect(await eventNames(home, test.id)).toEqual(['created']);
    });
  }),

  life('ST04', 'a draft is replaced as a whole', async (home) => {
    const id = await home.create(otherInput(home.kind));
    const input = testInput(home.kindWatchedByKind);
    await home.replace(id, 1, input);
    const test = await read(home, id);
    expect(test.id).toBe(id);
    isDraft(test, 2);
    holds(test, input);
    expect(await eventNames(home, id)).toEqual(['created', 'replaced']);
  }),

  life('ST05', 'a replace with an old rev changes nothing', async (home) => {
    const id = await home.create(testInput(home.kind));
    await home.replace(id, 1, testInput(home.kind, { name: 'Seen by nobody else' }));
    const unchanged = await remember(home, id);
    await refused(home.replace(id, 1, otherInput(home.kind)), 'changed_since');
    await unchanged();
  }),

  life('ST06', 'the start with the rev that was seen makes it run', async (home) => {
    const input = testInput(home.kind);
    const id = await home.create(input);
    // Not the present moment: a home that asks its own clock is found out.
    const now = ago(HOUR);
    await home.start(id, 1, now);
    const test = await read(home, id);
    expect(test).toMatchObject({ state: 'running', rev: 2, outcome: null, endedAt: null });
    holds(test, input);
    isMoment(test.startedAt, now);
    isMoment(test.stages[0]?.from, now);
    isMoment(test.intakeUntil, new Date(now.getTime() + input.maxDays * DAY));
    expect((await eventNames(home, id)).sort()).toEqual(['created', 'started']);
  }),

  life('ST07', 'a draft replaced between the look and the start stays a draft', async (home) => {
    const id = await home.create(testInput(home.kind));
    await home.replace(id, 1, testInput(home.kind));
    const unchanged = await remember(home, id);
    await refused(home.start(id, 1, new Date()), 'changed_since');
    await unchanged();
    isDraft(await read(home, id), 2);
  }),

  life('ST08', 'two starts at once start it once', async (home) => {
    await eachRound(async () => {
      const id = await home.create(testInput(home.kind));
      const now = new Date();
      oneThrough(
        await Promise.allSettled([home.start(id, 1, now), home.start(id, 1, now)]),
        'changed_since',
        'wrong_state',
      );
      expect(await read(home, id)).toMatchObject({ state: 'running', rev: 2 });
      expect(await eventNames(home, id)).toEqual(['created', 'started']);
    });
  }),

  life('ST09', 'a subject has one open test at a time', async (home) => {
    const subject = newId();
    const first = await running(home, { subject });
    const second = await home.create(testInput(home.kind, { subject }));
    const unchanged = await remember(home, second);
    await refused(home.start(second, 1, new Date()), 'subject_busy');
    await unchanged();
    await home.stop(first, STOPPED, new Date());
    await home.start(second, 1, new Date());
    expect(await read(home, second)).toMatchObject({ state: 'running', rev: 2 });
    expect(await read(home, first)).toMatchObject({ state: 'ended', rev: 3 });
  }),

  life('ST10', 'of two tests of one subject started at once one runs', async (home) => {
    await eachRound(async () => {
      const subject = newId();
      const ids = [
        await home.create(testInput(home.kind, { subject })),
        await home.create(testInput(home.kind, { subject })),
      ];
      const now = new Date();
      const results = await Promise.allSettled(ids.map((id) => home.start(id, 1, now)));
      oneThrough(results, 'subject_busy');
      for (const [i, id] of ids.entries()) {
        const test = await read(home, id);
        if (results[i]?.status === 'fulfilled') {
          expect(test).toMatchObject({ state: 'running', rev: 2 });
          expect(await eventNames(home, id)).toEqual(['created', 'started']);
        } else {
          isDraft(test, 1);
          expect(await eventNames(home, id)).toEqual(['created']);
        }
      }
    });
  }),

  life('ST11', 'after the start nobody changes what is tested', async (home) => {
    const id = await running(home);
    const unchanged = await remember(home, id);
    await refused(home.replace(id, 2, otherInput(home.kind)), 'wrong_state');
    // Nor starts it again, also not with the rev it has now.
    await refused(home.start(id, 2, new Date()), 'wrong_state');
    await unchanged();
    for (const what of ['kind', 'subject', 'goals', 'ref', 'content'] as const) {
      expect(await home.tamper(id, what), what).toBe('refused');
      await unchanged();
    }
  }),

  life('ST12', 'a grown share is a new stage and the old one stays', async (home) => {
    const id = await running(home, {}, ago(2 * HOUR));
    const before = await read(home, id);
    const units = Array.from({ length: 50 }, () => `visitor:${newId()}`);
    const drawn = units.map((unit) => drawArm(before, unit));

    const now = ago(HOUR);
    expect(await home.setShares(id, { a: 6000, b: 4000 }, now)).toBe(2);
    const after = await read(home, id);
    expect(after).toMatchObject({ state: 'running', rev: 3 });
    expect(after.stages).toHaveLength(2);
    expect(after.stages[0]).toEqual(before.stages[0]);
    expect(after.stages[1]?.no).toBe(2);
    expect(parts(after.stages[1]?.shares)).toEqual({ a: 6000, b: 4000 });
    isMoment(after.stages[1]?.from, now);
    expect(after.versions).toEqual(before.versions);
    expect(after.intakeUntil).toBe(before.intakeUntil);
    expect((await eventNames(home, id)).sort()).toEqual(['created', 'stage', 'started']);
    expect(units.map((unit) => drawArm(after, unit, 1))).toEqual(drawn);
  }),

  life('ST13', 'shares that break a rule make no stage', async (home) => {
    const id = await running(home);
    const unchanged = await remember(home, id);
    const wrong = {
      'a sum below 10,000': { a: 8000, b: 1000 },
      'a sum above 10,000': { a: 8000, b: 3000 },
      'a challenger above a': { a: 4000, b: 6000 },
      'a version that is not there': { a: 6000, b: 3000, c: 1000 },
    };
    for (const [what, shares] of Object.entries(wrong)) {
      await refused(home.setShares(id, shares, new Date()), 'invalid');
      await unchanged();
      if (what === 'a challenger above a') continue;
      await refused(home.create(testInput(home.kind, { shares })), 'invalid');
      const draft = await home.create(testInput(home.kind));
      const draftUnchanged = await remember(home, draft);
      await refused(home.replace(draft, 1, testInput(home.kind, { shares })), 'invalid');
      await draftUnchanged();
    }
    expect(await home.setShares(id, { a: 5000, b: 5000 }, new Date())).toBe(2);

    // A home may refuse this at the create or at the start; it never runs.
    const above = testInput(home.kind, { shares: { a: 4000, b: 6000 } });
    const createAndStart = async () => home.start(await home.create(above), 1, new Date());
    await refused(createAndStart(), 'invalid');

    const free = await running(home, {}, new Date(), home.kindWatchedByKind);
    const freeUnchanged = await remember(home, free);
    await refused(home.setShares(free, { a: 999, b: 9001 }, new Date()), 'invalid');
    await freeUnchanged();
    expect(await home.setShares(free, { a: 2000, b: 8000 }, new Date())).toBe(2);
    expect(parts((await read(home, free)).stages[1]?.shares)).toEqual({ a: 2000, b: 8000 });
  }),

  life('ST14', 'a version without a share is dropped for good', async (home) => {
    const id = await running(home, threeVersions, ago(3 * HOUR));
    const dropped = ago(2 * HOUR);
    expect(await home.setShares(id, { a: 7000, b: 0, c: 3000 }, dropped)).toBe(2);
    const isDropped = async () => {
      const { versions } = await read(home, id);
      isMoment(versions[1]?.droppedAt, dropped);
      expect([versions[0]?.droppedAt, versions[2]?.droppedAt]).toEqual([null, null]);
    };
    await isDropped();
    expect(parts((await read(home, id)).stages[1]?.shares)).toEqual({ a: 7000, c: 3000 });

    const unchanged = await remember(home, id);
    await refused(home.setShares(id, { a: 5000, b: 2000, c: 3000 }, ago(HOUR)), 'version_dropped');
    await unchanged();
    expect(await home.setShares(id, { a: 6000, b: 0, c: 4000 }, ago(HOUR))).toBe(3);
    await isDropped();
  }),

  life('ST15', 'two new stages at once get numbers without gap or double', async (home) => {
    await eachRound(async () => {
      const id = await running(home);
      const wanted = [
        { a: 8000, b: 2000 },
        { a: 7000, b: 3000 },
      ];
      const now = new Date();
      const results = await Promise.allSettled(wanted.map((s) => home.setShares(id, s, now)));
      const test = await read(home, id);
      let stood = 0;
      for (const [i, r] of results.entries()) {
        if (r.status === 'rejected') {
          refusedWith(r.reason, 'changed_since');
          continue;
        }
        stood += 1;
        expect(parts(test.stages.find((s) => s.no === r.value)?.shares)).toEqual(wanted[i]);
      }
      expect(stood).toBeGreaterThanOrEqual(1);
      expect(test.stages.map((s) => s.no)).toEqual([1, 2, 3].slice(0, 1 + stood));
      expect(test.rev).toBe(2 + stood);
      const names = await eventNames(home, id);
      expect(names).toEqual(['created', 'started', ...Array(stood).fill('stage')]);
    });
  }),

  life('ST16', 'a stop ends an open test once', async (home) => {
    const id = await running(home, {}, ago(2 * HOUR));
    const before = await read(home, id);
    const now = ago(HOUR);
    await home.stop(id, STOPPED, now);
    const test = await read(home, id);
    isMoment(test.endedAt, now);
    expect(test).toEqual({
      ...before,
      state: 'ended',
      rev: 3,
      outcome: 'stopped',
      outcomeCode: 'by_hand',
      endedAt: test.endedAt,
    });
    expect((await eventNames(home, id)).sort()).toEqual(['created', 'started', 'stopped']);

    const unchanged = await remember(home, id);
    await refused(home.stop(id, { ...STOPPED, code: 'again' }, new Date()), 'wrong_state');
    await refused(home.setShares(id, { a: 8000, b: 2000 }, new Date()), 'wrong_state');
    // Ended is for good, also for a caller who saw the newest rev.
    await refused(home.start(id, 3, new Date()), 'wrong_state');
    await refused(home.replace(id, 3, testInput(home.kind)), 'wrong_state');
    await unchanged();

    const draft = await home.create(testInput(home.kind));
    const draftUnchanged = await remember(home, draft);
    await refused(home.stop(draft, STOPPED, new Date()), 'wrong_state');
    await refused(home.setShares(draft, { a: 8000, b: 2000 }, new Date()), 'wrong_state');
    await draftUnchanged();
  }),

  life('ST17', 'a stop cannot say that a version was applied', async (home) => {
    const id = await running(home);
    const unchanged = await remember(home, id);
    const applied = { outcome: 'applied', code: 'by_hand' } as const;
    await refused(home.stop(id, applied, new Date()), 'no_apply');
    await unchanged();
  }),

  life('ST18', 'an unknown kind and a kind without a gate are refused', async (home) => {
    const key = newId();
    await refused(home.create(testInput(`nobody_${newId()}`, { key })), 'unknown_kind');
    // The refused call left nothing behind under its key.
    const id = await home.create(testInput(home.kindWithoutGate, { key }));
    isDraft(await read(home, id), 1);
    const unchanged = await remember(home, id);
    await refused(home.replace(id, 1, testInput(`nobody_${newId()}`)), 'unknown_kind');
    await refused(home.start(id, 1, new Date()), 'no_guard');
    await unchanged();
  }),

  life('ST19', 'a move killed after its first write never happened', async (home) => {
    const id = await home.create(testInput(home.kind));
    const now = new Date();
    const moves: [string, () => Promise<unknown>][] = [
      ['started', () => home.start(id, 1, now)],
      ['stage', () => home.setShares(id, { a: 8000, b: 2000 }, now)],
      ['stopped', () => home.stop(id, STOPPED, now)],
    ];
    for (const [i, [event, move]] of moves.entries()) {
      const unchanged = await remember(home, id);
      await killed(home, move);
      await unchanged();
      await move();
      expect((await read(home, id)).rev).toBe(2 + i);
      expect(count(await eventNames(home, id), event)).toBe(1);
    }
    const test = await read(home, id);
    expect(test.state).toBe('ended');
    expect(test.stages.map((s) => s.no)).toEqual([1, 2]);
  }),

  life('ST20', 'events stay as they were written', async (home) => {
    const id = await everyMove(home);
    const events = await home.events(id);
    expect(events.map((e) => e.event)).toEqual([
      'created',
      'replaced',
      'started',
      'stage',
      'stopped',
    ]);
    for (const { event, origin } of events) {
      expect(origin, `the origin of ${event}`).toEqual(expect.stringMatching(/\S/));
    }
    const unchanged = await remember(home, id);
    expect(await home.tamper(id, 'event_update')).toBe('refused');
    expect(await home.tamper(id, 'event_delete')).toBe('refused');
    await unchanged();
  }),
];
