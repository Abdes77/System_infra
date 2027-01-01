// Stories of one act: which version it is done with, and in which version the unit counts.
import type { Key } from '@erp/experiment-rules';
import { expect } from 'vitest';
import type { GuardHome, SwitchScope } from './home.ts';
import {
  A,
  asker,
  B,
  C,
  DISCOUNT,
  FLOOR,
  makeKind,
  part,
  type Story,
  saveList,
  settle,
  VALUES,
  version,
} from './kit.ts';

const RUNNING = { state: 'running' } as const;
const WATCHING = { state: 'watching', winner: 'b' } as const;

/** A refusal of this version is only counted: `discount` is above what DISCOUNT allows. */
const loud = version('loud', { discount: 80 });

/** Whoever asks gets `a` and is counted nowhere: now where the caller can ask for that, and after 10 seconds. */
async function givesOld(home: GuardHome, kind: string, unit: string, why: string) {
  const ask = asker(home, kind);
  const old = { give: 'a', counts: null, why };
  if (home.hasFresh) expect(await ask(unit, { fresh: true })).toEqual(old);
  await settle(home);
  expect(await ask(unit)).toEqual(old);
}

async function switchedOff(home: GuardHome, scopeOf: (kind: string) => SwitchScope) {
  const arm = part(home, 'arm');
  const kind = await makeKind(home, ['s']);
  const ask = asker(home, kind);
  const id = await home.place(kind, 's', { a: A, b: B }, RUNNING);
  const [known, fresh] = [await arm.unitFor(id, 'b'), await arm.unitFor(id, 'b')];
  expect(await ask(known)).toMatchObject({ give: 'b', counts: 'b' });
  await arm.switchOff(scopeOf(kind), true);
  try {
    await givesOld(home, kind, known, 'off');
    await givesOld(home, kind, fresh, 'off');
    expect(await arm.noted(id, fresh)).toEqual([]);
  } finally {
    await arm.switchOff(scopeOf(kind), false);
  }
  await settle(home);
  expect(await ask(known)).toMatchObject({ give: 'b', counts: 'b' });
  expect(await ask(fresh)).toMatchObject({ give: 'b', counts: 'b' });
}

async function silent(home: GuardHome, isFromBeginning: boolean, state: 'running' | 'watching') {
  const arm = part(home, 'arm');
  const kind = await makeKind(home, ['s']);
  const ask = asker(home, kind);
  const options = state === 'running' ? RUNNING : WATCHING;
  const versions = { a: A, b: B };
  const id = await home.place(kind, 's', versions, { ...options, silent: isFromBeginning });
  const [first, second] = [await arm.unitFor(id, 'b'), await arm.unitFor(id, 'b')];
  if (!isFromBeginning) {
    expect(await ask(first)).toMatchObject({ give: 'b', counts: 'b' });
    await home.silence(id);
  }
  await givesOld(home, kind, first, 'paused');
  await givesOld(home, kind, second, 'paused');
  expect(await ask(null), 'also without a unit').toMatchObject({ give: 'a', counts: null });
  expect(await arm.noted(id, first)).toEqual(isFromBeginning ? [] : ['b']);
  expect(await arm.noted(id, second)).toEqual([]);

  await home.confirm(id);
  await settle(home);
  expect(await ask(first)).toMatchObject({ give: 'b', counts: 'b' });
  expect(await ask(second)).toMatchObject({ give: 'b', counts: 'b' });
}

export const armStories: readonly Story[] = [
  {
    id: 'GS16',
    title: 'a unit that asks 20 times gets one version, is noted once and keeps it in a new stage',
    async tell(home) {
      const arm = part(home, 'arm');
      const kind = await makeKind(home, ['s']);
      const ask = asker(home, kind);
      const id = await home.place(kind, 's', { a: A, b: B, c: C }, RUNNING);
      const units: Partial<Record<Key, string>> = {};
      for (const key of ['a', 'b', 'c'] as const) {
        const unit = await arm.unitFor(id, key);
        units[key] = unit;
        const answers = await Promise.all(Array.from({ length: 10 }, () => ask(unit)));
        await settle(home);
        for (let i = 0; i < 10; i++) answers.push(await ask(unit));
        const same = { give: key, counts: key, why: 'drawn' };
        expect(answers).toEqual(Array.from({ length: 20 }, () => same));
        expect(await arm.noted(id, unit)).toEqual([key]);
      }
      // Drawn again, nearly every unit would now be one of `a`.
      await part(home, 'start').shares(id, { a: 9_800, b: 100, c: 100 }, 'staff');
      await settle(home);
      for (const [key, unit] of Object.entries(units)) {
        expect(await ask(unit)).toEqual({ give: key, counts: key, why: 'drawn' });
        expect(await arm.noted(id, unit)).toEqual([key]);
      }
    },
  },
  {
    id: 'GS17',
    title: 'a refused act gives the old version, and the unit stays counted where it was drawn',
    async tell(home) {
      const arm = part(home, 'arm');
      const kind = await makeKind(home, ['s']);
      const ask = asker(home, kind);
      const id = await home.place(kind, 's', { a: A, b: loud }, RUNNING);
      const unit = await arm.unitFor(id, 'b');
      expect(await ask(unit)).toEqual({ give: 'a', counts: 'b', why: 'refused' });
      await settle(home);
      expect(await ask(unit)).toEqual({ give: 'a', counts: 'b', why: 'refused' });
      expect(await arm.noted(id, unit)).toEqual(['b']);
      expect(await arm.touches(id)).toEqual([{ version: 'b', code: 'discount_most', count: 2 }]);
      const { versions, stages } = await home.read(id);
      expect(versions.b?.dropped, 'such a limit is only counted').toBeNull();
      expect(stages).toHaveLength(1);
    },
  },
  {
    id: 'GS18',
    title:
      'a limit without a value refuses a challenger unless it is waived, never the version in use',
    async tell(home) {
      const arm = part(home, 'arm');
      for (const waived of [[], ['price_floor'], ['price_floor', 'discount_most']]) {
        const kind = await makeKind(home, ['s'], { limits: [FLOOR, DISCOUNT], complete: false });
        const ask = asker(home, kind);
        const id = await home.place(kind, 's', { a: A, b: B }, { state: 'running', waived });
        const give = waived.length === 2 ? 'b' : 'a';
        expect(await ask(await arm.unitFor(id, 'b')), waived.join()).toMatchObject({
          give,
          counts: 'b',
        });
        const inUse = { give: 'a', counts: 'a', why: 'drawn' };
        expect(await ask(await arm.unitFor(id, 'a'))).toEqual(inUse);
        expect((await home.read(id)).versions.b?.dropped).toBeNull();
      }
    },
  },
  {
    id: 'GS19',
    title: 'the old version breaks a limit too: nothing is given, and staff see its touch',
    async tell(home) {
      const arm = part(home, 'arm');
      const kind = await makeKind(home, ['s']);
      const ask = asker(home, kind);
      const cheap = version('cheap', { price: 100 });
      await part(home, 'list').putInUse(kind, 's', cheap);
      const id = await home.place(kind, 's', { a: cheap, b: loud }, RUNNING);
      const none = { give: 'none', why: 'none_allowed' };
      const [ofA, ofB] = [await arm.unitFor(id, 'a'), await arm.unitFor(id, 'b')];
      expect(await ask(ofB)).toEqual({ ...none, counts: 'b' });
      expect(await ask(ofA)).toEqual({ ...none, counts: 'a' });
      expect(await ask(null)).toEqual({ ...none, counts: null });
      expect(await arm.touches(id)).toContainEqual({
        version: 'a',
        code: 'price_floor',
        count: expect.any(Number),
      });
      const { state, versions } = await home.read(id);
      expect(state).toBe('running');
      expect(versions.a?.dropped, 'the version in use is never dropped').toBeNull();
    },
  },
  {
    id: 'GS20',
    title: 'facts that throw refuse like a missing fact',
    async tell(home) {
      const arm = part(home, 'arm');
      const kind = await makeKind(home, ['s']);
      const ask = asker(home, kind);
      const versions = {
        a: A,
        b: { ref: 'throws', facts: 'throws' as const },
        c: { ref: 'silent', facts: {} },
      };
      const id = await home.place(kind, 's', versions, RUNNING);
      for (const key of ['b', 'c'] as const) {
        const answer = await ask(await arm.unitFor(id, key));
        expect(answer, key).toEqual({ give: 'a', counts: key, why: 'refused' });
      }
      const touches = await arm.touches(id);
      const [ofB, ofC] = ['b', 'c'].map((key) => touches.find(({ version }) => version === key));
      expect(ofB).toMatchObject({ count: 1 });
      expect(ofC).toMatchObject({ count: 1, code: ofB?.code });
      const test = await home.read(id);
      expect([test.versions.b?.dropped, test.versions.c?.dropped]).toEqual([null, null]);
    },
  },
  {
    id: 'GS21',
    title: 'switched off everybody gets the old version; switched on again each unit has its own',
    async tell(home) {
      await switchedOff(home, () => 'all');
      await switchedOff(home, (kind) => ({ kind }));
      if (home.name !== 'platform') await switchedOff(home, () => 'tenant');
    },
  },
  {
    id: 'GS22',
    title:
      'while the watcher is silent everybody gets the old version, also when a winner is watched',
    async tell(home) {
      await silent(home, false, 'running');
      await silent(home, true, 'running');
      await silent(home, false, 'watching');
    },
  },
  {
    id: 'GS23',
    title: 'nothing can be read: the old answer for 10 seconds, then the old version',
    async tell(home) {
      const arm = part(home, 'arm');
      const kind = await makeKind(home, ['s']);
      const ask = asker(home, kind);
      const id = await home.place(kind, 's', { a: A, b: B, c: loud }, RUNNING);
      const [unit, refusedOne] = [await arm.unitFor(id, 'b'), await arm.unitFor(id, 'c')];
      expect(await ask(unit)).toMatchObject({ give: 'b', counts: 'b' });
      await arm.unreadable(async () => {
        expect(await ask(unit)).toMatchObject({ give: 'b', counts: 'b' });
        if (home.hasFresh) {
          for (const one of [unit, refusedOne]) {
            expect(await ask(one, { fresh: true })).toMatchObject({ give: 'none', counts: null });
          }
        }
        await settle(home);
        expect(await ask(unit)).toMatchObject({ give: 'a', counts: null });
      });
      expect(await arm.touches(id)).toEqual([]);
      await settle(home);
      expect(await ask(unit)).toMatchObject({ give: 'b', counts: 'b' });
    },
  },
  {
    id: 'GS24',
    title: 'a new revision of the list gives the old version until the test was checked against it',
    async tell(home) {
      const arm = part(home, 'arm');
      const kind = await makeKind(home, ['s']);
      const ask = asker(home, kind);
      const id = await home.place(kind, 's', { a: A, b: B }, RUNNING);
      const unit = await arm.unitFor(id, 'b');
      expect(await ask(unit)).toMatchObject({ give: 'b' });
      const { limitsRev } = await home.read(id);
      await saveList(home, kind, { ...VALUES, price_floor: 600 });
      await givesOld(home, kind, unit, 'paused');
      await home.recheck();
      await settle(home);
      expect(await ask(unit)).toMatchObject({ give: 'b', counts: 'b' });
      const after = await home.read(id);
      expect(after.limitsRev).not.toBe(limitsRev);
      expect(after.stages, 'nothing was dropped').toHaveLength(1);
    },
  },
  {
    id: 'GS25',
    title:
      'without a unit or the feature: the version in use, not counted; watched, that is the winner',
    async tell(home) {
      const arm = part(home, 'arm');
      for (const [options, give] of [
        [RUNNING, 'a'],
        [WATCHING, 'b'],
      ] as const) {
        const kind = await makeKind(home, ['s']);
        const ask = asker(home, kind);
        const id = await home.place(kind, 's', { a: A, b: B }, options);
        const inUse = { give, counts: null, why: 'not_taking_part' };
        expect(await ask(null)).toEqual(inUse);
        for (const drawn of ['a', 'b'] as const) {
          const unit = await arm.unitFor(id, drawn);
          expect(await ask(unit, { feature: false })).toEqual(inUse);
          expect(await arm.noted(id, unit)).toEqual([]);
        }
      }
    },
  },
  {
    id: 'GS26',
    title: 'after the last day of intake a new unit gets the version in use and no row',
    async tell(home) {
      const arm = part(home, 'arm');
      const kind = await makeKind(home, ['s']);
      const ask = asker(home, kind);
      const id = await home.place(kind, 's', { a: A, b: B }, RUNNING);
      const [known, late] = [await arm.unitFor(id, 'b'), await arm.unitFor(id, 'b')];
      expect(await ask(known)).toMatchObject({ give: 'b' });
      await arm.endIntake(id);
      await settle(home);
      expect(await ask(late)).toMatchObject({ give: 'a', counts: null });
      expect(await arm.noted(id, late)).toEqual([]);
      expect(await ask(known)).toMatchObject({ give: 'b', counts: 'b' });
    },
  },
];
