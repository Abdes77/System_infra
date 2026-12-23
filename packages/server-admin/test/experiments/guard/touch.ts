// Stories of an act that a limit refused, and of what it does to the test.
import { expect } from 'vitest';
import type { GuardHome, Shares, TestRead } from './home.ts';
import {
  A,
  asker,
  B,
  C,
  makeKind,
  part,
  type Story,
  saveList,
  settle,
  VALUES,
  version,
} from './kit.ts';

/** Breaks a `never` limit whatever the list says. */
const unseen = version('unseen', { reviewed: false });
const THREE = { state: 'running', shares: { a: 6_000, b: 2_000, c: 2_000 } } as const;

const drops = async (home: GuardHome, id: string) =>
  (await home.events(id)).filter(({ what, version }) => what === 'dropped' && version === 'b');

const shareOf = (stage: Shares | undefined, key: 'a' | 'b' | 'c') => stage?.[key] ?? 0;

/** `b` is out, once: its share went to `a` in one new stage, and nothing else changed. */
async function isDropped(home: GuardHome, id: string, before: TestRead, code: string) {
  const after = await home.read(id);
  expect(after.versions.b?.dropped).toBe(code);
  expect(after.versions.a?.dropped).toBeNull();
  expect(after.versions.c?.dropped ?? null).toBeNull();
  expect(after.state).toBe(before.state);
  expect(after.returnWanted).toBe(false);
  const [old, last] = [before.stages.at(-1), after.stages.at(-1)];
  expect(after.stages).toHaveLength(before.stages.length + 1);
  expect(shareOf(last, 'b')).toBe(0);
  expect(shareOf(last, 'c')).toBe(shareOf(old, 'c'));
  expect(shareOf(last, 'a')).toBe(shareOf(old, 'a') + shareOf(old, 'b'));
  expect(await drops(home, id)).toHaveLength(1);
}

export const touchStories: readonly Story[] = [
  {
    id: 'GS27',
    title: 'a touch of a "never" limit drops the version, the other challenger goes on',
    async tell(home) {
      const arm = part(home, 'arm');
      const kind = await makeKind(home, ['s']);
      const ask = asker(home, kind);
      const id = await home.place(kind, 's', { a: A, b: unseen, c: C }, THREE);
      const before = await home.read(id);
      const [unit, later] = [await arm.unitFor(id, 'b'), await arm.unitFor(id, 'b')];
      const ofC = await arm.unitFor(id, 'c');
      expect(await ask(ofC)).toMatchObject({ give: 'c', counts: 'c' });
      expect(await ask(unit)).toEqual({ give: 'a', counts: 'b', why: 'refused' });
      await isDropped(home, id, before, 'reviewed');
      expect(await arm.touches(id)).toEqual([{ version: 'b', code: 'reviewed', count: 1 }]);

      await settle(home);
      expect(await ask(unit)).toEqual({ give: 'a', counts: 'b', why: 'dropped' });
      // Nobody noted it before the drop, so it is drawn in the new stage: into `a` or `c`, wherever a home's draw says.
      const drawn = await ask(later);
      expect(['a', 'c']).toContain(drawn.give);
      expect(drawn).toEqual({ give: drawn.give, counts: drawn.give, why: 'drawn' });
      expect(await ask(ofC)).toEqual({ give: 'c', counts: 'c', why: 'drawn' });
      expect(await ask(await arm.unitFor(id, 'c'))).toMatchObject({ give: 'c', counts: 'c' });
      const once = [{ version: 'b', code: 'reviewed', count: 1 }];
      expect(await arm.touches(id), 'a dropped version is not tried again').toEqual(once);
    },
  },
  {
    id: 'GS28',
    title: 'a touch while the winner is watched: a return is wanted, and the old version is given',
    async tell(home) {
      const arm = part(home, 'arm');
      const kind = await makeKind(home, ['s']);
      const ask = asker(home, kind);
      const versions = { a: A, b: unseen };
      const id = await home.place(kind, 's', versions, { state: 'watching', winner: 'b' });
      expect((await home.read(id)).returnWanted).toBe(false);
      const [unit, other] = [await arm.unitFor(id, 'b'), await arm.unitFor(id, 'b')];
      expect(await ask(unit)).toMatchObject({ give: 'a' });
      expect(await home.read(id)).toMatchObject({ returnWanted: true, state: 'watching' });
      const old = { give: 'a', counts: null, why: 'returning' };
      if (home.hasFresh) expect(await ask(unit, { fresh: true })).toEqual(old);
      await settle(home);
      for (const one of [unit, other, null]) expect(await ask(one)).toEqual(old);
      expect(await arm.noted(id, other)).toEqual([]);
    },
  },
  {
    id: 'GS29',
    title: 'two processes report the same touch at once: one drop, one new stage, two counts',
    async tell(home) {
      const arm = part(home, 'arm');
      const kind = await makeKind(home, ['s']);
      const id = await home.place(kind, 's', { a: A, b: unseen, c: C }, THREE);
      const before = await home.read(id);
      const units = [await arm.unitFor(id, 'b'), await arm.unitFor(id, 'b')];
      const answers = await arm.askTogether(
        units.map((unit) => ({ kind, subject: 's', unit, act: 'use' })),
      );
      const each = { give: 'a', counts: 'b', why: 'refused' };
      expect(answers).toEqual([each, each]);
      await isDropped(home, id, before, 'reviewed');
      expect(await arm.touches(id)).toEqual([{ version: 'b', code: 'reviewed', count: 2 }]);
    },
  },
  {
    id: 'GS30',
    title: 'the report of a touch fails: the act is refused all the same',
    async tell(home) {
      const arm = part(home, 'arm');
      const kind = await makeKind(home, ['s']);
      const ask = asker(home, kind);
      const id = await home.place(kind, 's', { a: A, b: unseen, c: C }, THREE);
      const before = await home.read(id);
      const unit = await arm.unitFor(id, 'b');
      await arm.reportFails(async () => {
        expect(await ask(unit)).toMatchObject({ give: 'a' });
        await settle(home);
        expect(await ask(unit)).toMatchObject({ give: 'a' });
      });
      await settle(home);
      expect(await ask(unit)).toMatchObject({ give: 'a' });
      await isDropped(home, id, before, 'reviewed');
    },
  },
  {
    id: 'GS31',
    title: 'a new list that a version breaks drops it before the test counts as checked',
    async tell(home) {
      const arm = part(home, 'arm');
      const kind = await makeKind(home, ['s']);
      const ask = asker(home, kind);
      const cheap = version('cheap', { price: 700 });
      const id = await home.place(kind, 's', { a: A, b: cheap, c: C }, THREE);
      const before = await home.read(id);
      const [ofB, ofC] = [await arm.unitFor(id, 'b'), await arm.unitFor(id, 'c')];
      expect(await ask(ofB)).toMatchObject({ give: 'b', counts: 'b' });
      expect(await ask(ofC)).toMatchObject({ give: 'c', counts: 'c' });
      await saveList(home, kind, { ...VALUES, price_floor: 800 });

      let isDone = false;
      const recheck = home.recheck().finally(() => {
        isDone = true;
      });
      // Whoever looks while it is checked never sees the new revision with `b` still in.
      while (!isDone) {
        const seen = await home.read(id);
        if (seen.limitsRev !== before.limitsRev) expect(seen.versions.b?.dropped).not.toBeNull();
      }
      await recheck;
      await isDropped(home, id, before, 'price_floor');
      expect((await home.read(id)).limitsRev).not.toBe(before.limitsRev);
      await settle(home);
      expect(await ask(ofB)).toEqual({ give: 'a', counts: 'b', why: 'dropped' });
      expect(await ask(ofC)).toEqual({ give: 'c', counts: 'c', why: 'drawn' });
    },
  },
  {
    id: 'GS32',
    title: 'a touch while the winner waits for staff drops it, and the test goes on waiting',
    async tell(home) {
      const arm = part(home, 'arm');
      const kind = await makeKind(home, ['s']);
      const ask = asker(home, kind);
      const versions = { a: A, b: unseen, c: B };
      const id = await home.place(kind, 's', versions, { ...THREE, state: 'waits', winner: 'b' });
      const before = await home.read(id);
      const unit = await arm.unitFor(id, 'b');
      expect(await ask(unit)).toMatchObject({ give: 'a', counts: 'b' });
      await isDropped(home, id, before, 'reviewed');
      expect((await home.read(id)).state).toBe('waits');
      await settle(home);
      expect(await ask(unit)).toEqual({ give: 'a', counts: 'b', why: 'dropped' });
    },
  },
];
