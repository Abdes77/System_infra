// Stories of the staff's list and of the mode (platform only: the kinds of a tenant use the platform's list).
//
// The mode of a family is one row for the whole platform and is never deleted, and files run beside each other. So the
// family `site` belongs to GS03: no other story has a kind of it, and no story stores a mode for another family.
import { expect } from 'vitest';
import type { GuardHome, Values } from './home.ts';
import {
  A,
  B,
  DISCOUNT,
  ENGINE_VALUES,
  FLOOR,
  FLOOR_EACH,
  makeKind,
  OTHER,
  part,
  REVIEWED,
  refused,
  type Story,
  saveList,
  VALUES,
  version,
} from './kit.ts';

const reason = 'agreed with finance';

export const listStories: readonly Story[] = [
  {
    id: 'GS01',
    title: 'without a stored mode the AI applies only a complete kind of the family automation',
    async tell(home) {
      const list = part(home, 'list');
      const automation = await makeKind(home, ['s'], { family: 'automation' });
      expect(await list.mode(automation)).toBe('ai_applies');
      for (const family of ['plan', 'price', 'offer', 'text'] as const) {
        const kind = await makeKind(home, ['s'], { family });
        expect(await list.mode(kind), family).toBe('staff_first');
      }
      const incomplete = await makeKind(home, ['s'], { family: 'automation', complete: false });
      expect(await list.mode(incomplete)).toBe('staff_first');
    },
  },
  {
    id: 'GS02',
    title: 'a stored "the AI applies" holds only while the list is complete',
    async tell(home) {
      const list = part(home, 'list');
      const currencies = ['EUR'];
      const kind = await makeKind(home, ['s'], {
        limits: [FLOOR_EACH],
        currencies: () => currencies,
        complete: false,
      });
      await list.setMode(kind, 'ai_applies');
      expect(await list.mode(kind)).toBe('staff_first');
      await saveList(home, kind, { 'floor_each:EUR': 500 });
      const without = await list.read(kind);
      expect(without.complete, 'without the two limits of the engine').toBe(false);
      expect([...without.missing].sort()).toEqual(Object.keys(ENGINE_VALUES).sort());
      expect(await list.mode(kind)).toBe('staff_first');

      await saveList(home, kind, { 'floor_each:EUR': 500, ...ENGINE_VALUES });
      expect(await list.read(kind)).toMatchObject({ complete: true, missing: [] });
      expect(await list.mode(kind)).toBe('ai_applies');

      currencies.push('SEK');
      expect(await list.read(kind)).toMatchObject({
        complete: false,
        missing: ['floor_each:SEK'],
      });
      expect(await list.mode(kind)).toBe('staff_first');
    },
  },
  {
    id: 'GS03',
    title:
      'the mode of a family removes those of its kinds; a kind that follows uses the other mode',
    async tell(home) {
      const list = part(home, 'list');
      const one = await makeKind(home, ['s'], { family: 'site' });
      const two = await makeKind(home, ['s'], { family: 'site' });
      const outside = await makeKind(home, ['s']);
      await list.setMode(one, 'ai_applies');
      await list.setMode(outside, 'ai_applies');
      expect(await list.mode(one)).toBe('ai_applies');
      await list.setMode('family:site', 'staff_first');
      expect(await list.mode(one)).toBe('staff_first');
      expect(await list.mode(outside), 'a kind of another family').toBe('ai_applies');
      await list.setMode('family:site', 'ai_applies');
      expect(await list.mode(one), 'its own mode is gone, not hidden').toBe('ai_applies');
      expect(await list.mode(two)).toBe('ai_applies');
      await list.setMode(two, 'staff_first');
      expect(await list.mode(two), 'its own mode goes before the family').toBe('staff_first');
      expect(await list.mode(one)).toBe('ai_applies');

      const leader = await makeKind(home, ['s']);
      const follower = await makeKind(home, ['s'], { family: 'automation', follows: leader });
      expect(await list.mode(follower), 'not the default of its own family').toBe('staff_first');
      await list.setMode(leader, 'ai_applies');
      expect(await list.mode(follower)).toBe('ai_applies');
      const unlisted = await makeKind(home, ['s'], { follows: leader, complete: false });
      expect(await list.mode(unlisted), 'its own list is not complete').toBe('staff_first');
      // Of a family whose own default is the other mode, so that falling back to it is seen.
      const plain = await makeKind(home, ['s'], { follows: leader });
      await list.unregister(leader);
      expect(await list.mode(plain), 'the other kind is not registered').toBe('ai_applies');
    },
  },
  {
    id: 'GS04',
    title: 'an unknown code, a wrong type, a value out of bounds and a short reason are refused',
    async tell(home) {
      const list = part(home, 'list');
      const kind = await makeKind(home, ['s']);
      const before = await list.read(kind);
      const history = await list.history(kind);
      const { rev } = before;
      const wrong: [Record<string, string | number>, string][] = [
        [{ ...VALUES, no_such_limit: 1 }, reason],
        [{ ...VALUES, reviewed: 1 }, reason],
        [{ ...VALUES, price_floor: '500' }, reason],
        [{ ...VALUES, price_floor: 0.5 }, reason],
        [{ ...VALUES, price_floor: -1 }, reason],
        [{ ...VALUES, discount_most: 101 }, reason],
        [{ ...VALUES, price_floor: 400 }, 'ok'],
      ];
      for (const [values, why] of wrong) {
        await refused(list.save(kind, values, { rev, reason: why }), 'invalid');
      }
      expect(await list.read(kind)).toEqual(before);
      expect(await list.history(kind)).toEqual(history);
      await list.save(kind, { ...VALUES, price_floor: 400 }, { rev, reason: 'yes' });
      expect((await list.read(kind)).values).toEqual({ ...VALUES, price_floor: 400 });
    },
  },
  {
    id: 'GS05',
    title: 'two staff save the same revision at once: one is saved, the other hears changed_since',
    async tell(home) {
      const list = part(home, 'list');
      const kind = await makeKind(home, ['s']);
      const { rev } = await list.read(kind);
      const rows = (await list.history(kind)).length;
      const wanted = [
        { ...VALUES, price_floor: 400 },
        { ...VALUES, price_floor: 450 },
      ];
      const saves = wanted.map((values) => list.save(kind, values, { rev, reason }));
      const ended = await Promise.allSettled(saves);
      const won = ended.findIndex(({ status }) => status === 'fulfilled');
      expect(won, 'one of them is saved').not.toBe(-1);
      await refused(saves[1 - won] as Promise<void>, 'changed_since');
      const now = await list.read(kind);
      expect(now.values).toEqual(wanted[won]);
      expect(now.rev).not.toBe(rev);
      const history = await list.history(kind);
      expect(history).toHaveLength(rows + 1);
      expect(history).toContainEqual({ values: wanted[won], reason });
    },
  },
  {
    id: 'GS06',
    title: 'a value that something in use breaks, or the old version of a watched test, is refused',
    async tell(home) {
      const list = part(home, 'list');
      const cheap = version('cheap', { price: 550 });
      const values = { ...VALUES, price_floor: 600 };
      /** The save is refused and names `cheap`; after `change` the same save works. */
      const breaksUntil = async (kind: string, change: () => Promise<void>) => {
        const before = await list.read(kind);
        const by = { rev: before.rev, reason };
        const { breaks } = await refused(list.save(kind, values, by), 'in_use_breaks');
        expect(breaks).toEqual([{ subject: 's', ref: 'cheap' }]);
        expect(await list.read(kind)).toEqual(before);
        await change();
        await list.save(kind, values, by);
        expect((await list.read(kind)).values).toEqual(values);
      };

      const inUse = await makeKind(home, ['s', 't'], { inUse: { s: cheap, t: A } });
      await breaksUntil(inUse, () => list.putInUse(inUse, 's', OTHER));

      const winner = await makeKind(home, ['s']);
      const watched = await home.place(
        winner,
        's',
        { a: A, b: cheap },
        { state: 'watching', winner: 'b' },
      );
      await breaksUntil(winner, async () => {
        await home.endPlaced(watched);
        await list.putInUse(winner, 's', OTHER);
      });

      const old = await makeKind(home, ['s'], { inUse: { s: cheap } });
      const back = await home.place(
        old,
        's',
        { a: cheap, b: B },
        { state: 'watching', winner: 'b' },
      );
      await breaksUntil(old, () => home.endPlaced(back));
    },
  },
  {
    id: 'GS07',
    title: 'while a test is open a value can be changed and added, not removed',
    async tell(home) {
      for (const state of ['running', 'waits', 'watching'] as const) await notRemoved(home, state);
    },
  },
  {
    id: 'GS08',
    title:
      'a kind that watches itself and has no limits of staff is complete after one confirmation',
    async tell(home) {
      const list = part(home, 'list');
      const kind = await makeKind(home, ['s'], {
        family: 'automation',
        watchedBy: 'kind',
        limits: [REVIEWED],
        complete: false,
      });
      expect(await list.read(kind)).toMatchObject({ values: {}, complete: false, missing: [] });
      expect(await list.mode(kind)).toBe('staff_first');
      await saveList(home, kind, {});
      expect(await list.read(kind)).toMatchObject({ values: {}, complete: true, missing: [] });
      expect(await list.mode(kind)).toBe('ai_applies');
    },
  },
];

async function notRemoved(home: GuardHome, state: 'running' | 'waits' | 'watching') {
  const list = part(home, 'list');
  const kind = await makeKind(home, ['s'], { limits: [FLOOR, DISCOUNT], complete: false });
  const save = (values: Values) => saveList(home, kind, values);
  await save({ price_floor: 500 });
  const winner = state === 'running' ? {} : { winner: 'b' as const };
  const id = await home.place(kind, 's', { a: A, b: B }, { state, ...winner });

  await save({ price_floor: 600 });
  await save({ price_floor: 600, discount_most: 40 });
  await refused(save({ price_floor: 600 }), 'in_test');
  expect((await list.read(kind)).values, state).toEqual({ price_floor: 600, discount_most: 40 });
  await home.endPlaced(id);
  await save({ price_floor: 600 });
  expect((await list.read(kind)).values, state).toEqual({ price_floor: 600 });
}
