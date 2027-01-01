// Stories of the start and of the stages: what is checked before the first unit is drawn.
import { expect } from 'vitest';
import type { Confirmation, GuardHome, Refusal, Shares } from './home.ts';
import {
  A,
  B,
  C,
  DISCOUNT,
  FLOOR,
  FLOOR_EACH,
  makeKind,
  OTHER,
  part,
  refused,
  type Story,
  saveList,
  VALUES,
  version,
} from './kit.ts';

const EVEN: Shares = { a: 5_000, b: 5_000 };
/** What the engine lets a test of the AI have. */
const SMALL: Shares = { a: 8_000, b: 2_000 };
/** For three versions, each with a part of its own. */
const THREE: Shares = { a: 5_000, b: 2_500, c: 2_500 };
const stateOf = async (home: GuardHome, id: string) => (await home.read(id)).state;

/** What staff send back of a refusal that shows the codes and the amounts. */
function shown({ codes, rev, amounts }: Refusal): Confirmation {
  expect(codes, 'the codes without a value').toBeDefined();
  expect(rev, 'the revision').toBeTypeOf('number');
  expect(amounts, 'the amounts of the versions').toBeDefined();
  return { codes: codes ?? [], rev: rev ?? -1, amounts: amounts ?? {} };
}

export const startStories: readonly Story[] = [
  {
    id: 'GS09',
    title: 'a version that breaks a limit, also the one in use, refuses the start with its code',
    async tell(home) {
      const start = part(home, 'start');
      const kind = await makeKind(home, ['s', 't']);
      const cheap = version('cheap', { price: 499 });
      const worse = await start.draft(kind, 's', { a: A, b: B, c: cheap }, THREE, 'staff');
      await refused(start.start(worse, 'staff'), 'price_floor');
      expect(await stateOf(home, worse)).toBe('draft');

      const unseen = version('unseen', { reviewed: false });
      await part(home, 'list').putInUse(kind, 't', unseen);
      const old = await start.draft(kind, 't', { a: unseen, b: B }, SMALL, 'ai');
      await refused(start.start(old, 'ai'), 'reviewed');
      expect(await stateOf(home, old)).toBe('draft');

      await start.replace(worse, { a: A, b: B, c: C });
      await start.start(worse, 'staff');
      expect(await stateOf(home, worse)).toBe('running');
    },
  },
  {
    id: 'GS10',
    title: 'a test of the AI gives its challengers at most the share staff allow',
    async tell(home) {
      const start = part(home, 'start');
      const kind = await makeKind(home, ['over', 'at', 'staff']);
      const versions = { a: A, b: B, c: C };
      const over = { a: 7_999, b: 1_001, c: 1_000 };
      const refusedOne = await start.draft(kind, 'over', versions, over, 'ai');
      await refused(start.start(refusedOne, 'ai'), 'test_share_most');
      expect(await stateOf(home, refusedOne)).toBe('draft');
      const at = await start.draft(kind, 'at', versions, { a: 8_000, b: 1_000, c: 1_000 }, 'ai');
      await start.start(at, 'ai');
      expect(await stateOf(home, at)).toBe('running');
      const staff = await start.draft(kind, 'staff', versions, over, 'staff');
      await start.start(staff, 'staff');
      expect(await stateOf(home, staff)).toBe('running');

      const own = await makeKind(home, ['s'], { watchedBy: 'kind' });
      const free = await start.draft(own, 's', { a: A, b: B }, EVEN, 'ai');
      await start.start(free, 'ai');
      expect(await stateOf(home, free)).toBe('running');

      // It is the value of the list, and 2,000 while the list has none.
      const less = await makeKind(home, ['s']);
      await saveList(home, less, { ...VALUES, test_share_most: 1_000 });
      const none = await makeKind(home, ['s'], { complete: false });
      for (const [other, most] of [
        [less, 1_000],
        [none, 2_000],
      ] as const) {
        const draft = async (b: number) =>
          start.draft(other, 's', { a: A, b: B }, { a: 10_000 - b, b }, 'ai');
        const tooMuch = await draft(most + 1);
        await refused(start.start(tooMuch, 'ai'), 'test_share_most');
        expect(await stateOf(home, tooMuch)).toBe('draft');
        const allowed = await draft(most);
        await start.start(allowed, 'ai');
        expect(await stateOf(home, allowed)).toBe('running');
      }
    },
  },
  {
    id: 'GS11',
    title: 'a fourth open test of the AI is refused, one of staff is not',
    async tell(home) {
      const start = part(home, 'start');
      const kind = await makeKind(home, ['1', '2', '3', '4', '5', 'staff']);
      const draft = (subject: string) =>
        start.draft(kind, subject, { a: A, b: B }, SMALL, subject === 'staff' ? 'staff' : 'ai');
      await start.start(await draft('1'), 'ai');
      await start.start(await draft('2'), 'ai');
      // The third and the fourth at once: one of them is the fourth.
      const last = [await draft('3'), await draft('4')];
      const starts = last.map((id) => start.start(id, 'ai'));
      const ended = await Promise.allSettled(starts);
      const won = ended.findIndex(({ status }) => status === 'fulfilled');
      expect(won, 'the third starts').not.toBe(-1);
      await refused(starts[1 - won] as Promise<void>, 'tests_at_once_most');
      const fourth = last[1 - won] as string;
      expect(await stateOf(home, fourth)).toBe('draft');

      const staff = await draft('staff');
      await start.start(staff, 'staff');
      expect(await stateOf(home, staff)).toBe('running');
      await home.endPlaced(last[won] as string);
      await start.start(fourth, 'ai');
      expect(await stateOf(home, fourth)).toBe('running');

      // Three are open again; how many may be is the value of the list.
      const fifth = await draft('5');
      await refused(start.start(fifth, 'ai'), 'tests_at_once_most');
      await saveList(home, kind, { ...VALUES, tests_at_once_most: 4 });
      await start.start(fifth, 'ai');
      expect(await stateOf(home, fifth)).toBe('running');
    },
  },
  {
    id: 'GS12',
    title: 'an incomplete list does not stop a start: the codes without a value are waived',
    async tell(home) {
      const start = part(home, 'start');
      const kind = await makeKind(home, ['staff', 'ai'], {
        limits: [FLOOR, FLOOR_EACH, DISCOUNT],
        currencies: () => ['EUR'],
        complete: false,
      });
      const started = async (origin: 'staff' | 'ai') => {
        const id = await start.draft(kind, origin, { a: A, b: B }, SMALL, origin);
        await start.start(id, origin);
        const test = await home.read(id);
        expect(test.state).toBe('running');
        return test;
      };
      const missing = ['floor_each:EUR', 'discount_most'];
      const { waived } = await started('staff');
      expect(waived).toEqual(expect.arrayContaining([...missing, 'price_floor']));
      await saveList(home, kind, { price_floor: 500 });
      const next = await started('ai');
      expect(next.waived).toEqual(expect.arrayContaining(missing));
      expect(next.waived, 'it has a value now').not.toContain('price_floor');
    },
  },
  {
    id: 'GS13',
    title: 'a kind that confirms amounts starts only when staff send exactly what was shown',
    notIn: ['tenant'],
    async tell(home) {
      const start = part(home, 'start');
      const kind = await makeKind(home, ['staff', 'ai'], {
        limits: [FLOOR, DISCOUNT],
        confirmsMissing: true,
        complete: false,
      });
      const versions = { a: A, b: version('new-700', { price: 700 }) };
      const id = await start.draft(kind, 'staff', versions, EVEN, 'staff');
      const seen = shown(await refused(start.start(id, 'staff'), 'limits_missing'));
      expect(seen.codes).toEqual(expect.arrayContaining(['price_floor', 'discount_most']));
      expect(seen.amounts).toMatchObject({ a: { price: 900 }, b: { price: 700 } });

      const fewer = { ...seen, codes: seen.codes.filter((code) => code !== 'discount_most') };
      const more = { ...seen, codes: [...seen.codes, 'reviewed'] };
      for (const other of [undefined, { ...seen, codes: [] }, fewer, more]) {
        await refused(start.start(id, 'staff', other), 'limits_missing');
      }
      expect(await stateOf(home, id)).toBe('draft');
      await start.start(id, 'staff', seen);
      expect(await stateOf(home, id)).toBe('running');

      const ai = await start.draft(kind, 'ai', versions, SMALL, 'ai');
      const same = shown(await refused(start.start(ai, 'staff'), 'limits_missing'));
      await refused(start.start(ai, 'ai'), 'limits_missing', 'staff_only');
      await refused(start.start(ai, 'ai', same), 'limits_missing', 'staff_only');
      expect(await stateOf(home, ai)).toBe('draft');
    },
  },
  {
    id: 'GS14',
    title: 'the draft was replaced after the amounts were shown: they are shown again',
    notIn: ['tenant'],
    async tell(home) {
      const start = part(home, 'start');
      const kind = await makeKind(home, ['s', 't'], {
        limits: [FLOOR, DISCOUNT],
        confirmsMissing: true,
        complete: false,
      });
      const id = await start.draft(kind, 's', { a: A, b: B }, EVEN, 'staff');
      const seen = shown(await refused(start.start(id, 'staff'), 'limits_missing'));
      await start.replace(id, { a: A, b: version('new-700', { price: 700 }) });
      const again = shown(await refused(start.start(id, 'staff', seen), 'changed_since'));
      expect(again.amounts).toMatchObject({ a: { price: 900 }, b: { price: 700 } });
      expect(await stateOf(home, id)).toBe('draft');
      await start.start(id, 'staff', again);
      expect(await stateOf(home, id)).toBe('running');

      // Also by a version with the same amounts: staff agreed to the draft they saw, and `rev` says which one.
      const other = await start.draft(kind, 't', { a: A, b: B }, EVEN, 'staff');
      const old = shown(await refused(start.start(other, 'staff'), 'limits_missing'));
      await start.replace(other, { a: A, b: C });
      const now = shown(await refused(start.start(other, 'staff', old), 'changed_since'));
      expect(now.rev).not.toBe(old.rev);
      expect(await stateOf(home, other)).toBe('draft');
      await start.start(other, 'staff', now);
      expect(await stateOf(home, other)).toBe('running');
    },
  },
  {
    id: 'GS15',
    title: 'a new stage of a test of the AI keeps the share too, whoever asks for it',
    async tell(home) {
      const start = part(home, 'start');
      const kind = await makeKind(home, ['ai', 'staff']);
      const over: Shares = { a: 7_999, b: 2_001 };
      const id = await start.draft(kind, 'ai', { a: A, b: B }, { a: 9_000, b: 1_000 }, 'ai');
      await start.start(id, 'ai');
      const before = await home.read(id);
      await refused(start.shares(id, over, 'ai'), 'test_share_most');
      await refused(start.shares(id, over, 'staff'), 'test_share_most');
      expect(await home.read(id)).toEqual(before);
      await start.shares(id, SMALL, 'ai');
      const { stages } = await home.read(id);
      expect(stages).toHaveLength(2);
      expect(stages.at(-1)).toMatchObject(SMALL);

      const staff = await start.draft(kind, 'staff', { a: A, b: B }, SMALL, 'staff');
      await start.start(staff, 'staff');
      await start.shares(staff, EVEN, 'staff');
      expect((await home.read(staff)).stages.at(-1)).toMatchObject(EVEN);
    },
  },
  {
    id: 'GS44',
    title: 'what is in use changed after the draft was written: the start refuses',
    async tell(home) {
      const start = part(home, 'start');
      const kind = await makeKind(home, ['s']);
      const id = await start.draft(kind, 's', { a: A, b: B }, EVEN, 'staff');
      await part(home, 'list').putInUse(kind, 's', OTHER);
      await refused(start.start(id, 'staff'), 'changed_since');
      expect(await stateOf(home, id)).toBe('draft');
      await start.replace(id, { a: OTHER, b: B });
      await start.start(id, 'staff');
      expect(await stateOf(home, id)).toBe('running');
      expect(await part(home, 'list').inUse(kind, 's')).toBe('other');
    },
  },
];
