// Stories of a winner that is put into use, and of the way back.
import type { Origin } from '@erp/experiment-rules';
import { expect } from 'vitest';
import type { GuardHome, KindSpec, PlaceOptions } from './home.ts';
import {
  A,
  B,
  B_WINS,
  C,
  makeKind,
  OTHER,
  part,
  refused,
  type Story,
  saveList,
  VALUES,
  version,
} from './kit.ts';

const RUNNING = { state: 'running' } as const;
const WAITS = { state: 'waits', winner: 'b' } as const;

/** A test of `b` and `c` about the subject `s` of a kind of its own; the figures name `b`. */
async function withWinner(
  home: GuardHome,
  options: PlaceOptions = RUNNING,
  spec: Partial<KindSpec> = {},
) {
  const [apply, list] = [part(home, 'apply'), part(home, 'list')];
  const kind = await makeKind(home, ['s'], spec);
  const id = await home.place(kind, 's', { a: A, b: B, c: C }, options);
  await apply.verdict(id, B_WINS);
  return {
    kind,
    id,
    use: (by: Origin, key: 'b' | 'c' = 'b') =>
      apply.apply({ id, kind, subject: 's', version: key, by }),
    inUse: () => list.inUse(kind, 's'),
    records: () => apply.records(kind, 's'),
    /** Everything a call could have changed. */
    all: async () => ({
      test: await home.read(id),
      inUse: await list.inUse(kind, 's'),
      records: await apply.records(kind, 's'),
      calls: await apply.calls(kind),
    }),
  };
}

/** `b` is in use and watched. */
async function isApplied(test: Awaited<ReturnType<typeof withWinner>>, by: Origin) {
  const { test: row, inUse, records } = await test.all();
  expect(row).toMatchObject({ state: 'watching', winner: 'b', outcome: null, returnWanted: false });
  const last = row.stages.at(-1);
  expect([last?.a, last?.b, last?.c ?? 0]).toEqual([1_000, 9_000, 0]);
  expect(inUse).toBe(B.ref);
  expect(records).toEqual([{ id: expect.any(String), ref: B.ref, by, undone: false }]);
}

export const applyStories: readonly Story[] = [
  {
    id: 'GS33',
    title: 'only staff put a winner into use unless the AI applies and the list is complete',
    async tell(home) {
      const list = part(home, 'list');
      const waived = Object.keys(VALUES);
      for (const by of ['ai', 'kind', 'watch', 'staff'] as const) {
        const watchedBy = by === 'kind' ? 'kind' : 'engine';
        const first = await withWinner(home, RUNNING, { watchedBy });
        await list.setMode(first.kind, 'staff_first');
        const incomplete = await withWinner(
          home,
          { ...RUNNING, waived },
          { watchedBy, complete: false },
        );
        await list.setMode(incomplete.kind, 'ai_applies');
        for (const test of [first, incomplete]) {
          if (by !== 'staff') {
            const before = await test.all();
            await refused(test.use(by), 'staff_first');
            expect(await test.all(), by).toEqual(before);
          } else {
            await test.use(by);
            await isApplied(test, by);
          }
        }
        const allowed = await withWinner(home, RUNNING, { watchedBy });
        await list.setMode(allowed.kind, 'ai_applies');
        if (by === 'ai' || by === 'watch') await refused(allowed.use(by, 'c'), 'no_winner');
        await allowed.use(by);
        await isApplied(allowed, by);
      }

      // Without a test there is no winner, and nobody, staff included, passes a limit.
      const apply = part(home, 'apply');
      const kind = await makeKind(home, ['s']);
      await list.setMode(kind, 'ai_applies');
      const other = { kind, subject: 's', version: OTHER };
      await refused(apply.apply({ ...other, by: 'ai' }), 'staff_only');
      const cheap = version('cheap', { price: 100 });
      const versions = { a: A, b: cheap };
      const id = await home.place(kind, 's', versions, RUNNING);
      await apply.verdict(id, B_WINS);
      const breaking = apply.apply({ id, kind, subject: 's', version: 'b', by: 'staff' });
      await refused(breaking, 'price_floor');
      expect(await list.inUse(kind, 's')).toBe(A.ref);
    },
  },
  {
    id: 'GS34',
    title: 'using a version is one transaction: killed in it, nothing of it is there',
    async tell(home) {
      const apply = part(home, 'apply');
      const test = await withWinner(home);
      const { calls: _, ...before } = await test.all();
      await apply.killedAfterFirstWrite(() => test.use('staff'));
      const { calls: __, ...after } = await test.all();
      expect(after).toEqual(before);

      const applyId = await test.use('staff');
      await isApplied(test, 'staff');
      expect((await test.records())[0]?.id).toBe(applyId);
      const calls = await apply.calls(test.kind);
      expect(calls.at(-1)).toEqual({ what: 'apply', subject: 's', ref: B.ref });

      // Killed after the first transaction all of it is there: no second one was needed.
      const other = await withWinner(home);
      await apply.killedAfterFirstCommit(() => other.use('staff'));
      await isApplied(other, 'staff');
    },
  },
  {
    id: 'GS35',
    title: 'two staff decide at once: one apply; the same call again changes nothing',
    async tell(home) {
      const apply = part(home, 'apply');
      const test = await withWinner(home, WAITS);
      const staff = ['anna', 'ben'];
      const decisions = staff.map((name) => apply.decide(test.id, 'b', name));
      const ended = await Promise.allSettled(decisions);
      const won = ended.findIndex(({ status }) => status === 'fulfilled');
      expect(won, 'one of them decides').not.toBe(-1);
      const late = ['changed_since', 'wrong_state'];
      await refused(decisions[1 - won] as Promise<void>, ...late);
      await isApplied(test, 'staff');
      const before = await test.all();
      expect(before.calls.filter(({ what }) => what === 'apply')).toHaveLength(1);
      const [again] = await Promise.allSettled([apply.decide(test.id, 'b', staff[won] as string)]);
      if (again?.status === 'rejected') expect(late).toContain(again.reason.code);
      expect(await test.all()).toEqual(before);
    },
  },
  {
    id: 'GS36',
    title: 'an undo puts back what was in use, or is refused when something else is in use by now',
    async tell(home) {
      const apply = part(home, 'apply');
      const test = await withWinner(home);
      await apply.undo(await test.use('staff'), 'staff');
      const undone = await test.all();
      expect(undone.inUse).toBe(A.ref);
      expect(undone.test).toMatchObject({ state: 'ended', outcome: 'returned' });
      expect(undone.records).toMatchObject([{ ref: B.ref, undone: true }]);
      expect(undone.calls.at(-1)).toEqual({ what: 'undo', subject: 's', ref: A.ref });
      const notes = async (kind: string) =>
        (await apply.told()).filter((note) => note.kind === kind);
      expect(await notes(test.kind)).toEqual([]);

      const changed = await withWinner(home);
      const applyId = await changed.use('staff');
      await part(home, 'list').putInUse(changed.kind, 's', OTHER);
      const { calls: _, ...before } = await changed.all();
      await refused(apply.undo(applyId, 'staff'), 'changed_since');
      const { calls: __, ...after } = await changed.all();
      expect(after).toEqual(before);
      expect(after.inUse).toBe(OTHER.ref);
      const told = { what: 'undo_refused', kind: changed.kind, subject: 's' };
      expect(await notes(changed.kind)).toEqual([told]);
    },
  },
  {
    id: 'GS37',
    title: 'when the two leads of the winner differ, only staff put it into use',
    async tell(home) {
      const test = await withWinner(home);
      await part(home, 'list').setMode(test.kind, 'ai_applies');
      await part(home, 'apply').verdict(test.id, { ...B_WINS, leadsDiffer: true });
      const before = await test.all();
      for (const by of ['ai', 'watch'] as const) await refused(test.use(by), 'leads_differ');
      expect(await test.all()).toEqual(before);
      await test.use('staff');
      await isApplied(test, 'staff');
    },
  },
  {
    id: 'GS38',
    title: 'the mode changes while a winner waits: it goes on waiting, and staff decide',
    async tell(home) {
      const test = await withWinner(home, WAITS);
      const before = await test.all();
      await part(home, 'list').setMode(test.kind, 'ai_applies');
      await home.recheck();
      // The mode would let them now, but this winner was given to staff.
      for (const by of ['ai', 'watch'] as const) {
        await refused(test.use(by), 'wrong_state', 'staff_first');
      }
      expect(await test.all()).toEqual(before);
      await part(home, 'apply').decide(test.id, 'b', 'anna');
      await isApplied(test, 'staff');
    },
  },
  {
    id: 'GS45',
    title: 'staff stop a test whose winner is watched: the version before is in use again',
    async tell(home) {
      const apply = part(home, 'apply');
      const test = await withWinner(home);
      await test.use('staff');
      await apply.stop(test.id, 'anna');
      const stopped = { state: 'ended', outcome: 'stopped' };
      expect(await home.read(test.id)).toMatchObject(stopped);
      expect(await test.inUse()).toBe(A.ref);
      expect(await test.records()).toMatchObject([{ undone: true }]);

      const changed = await withWinner(home);
      await changed.use('staff');
      await part(home, 'list').putInUse(changed.kind, 's', OTHER);
      await apply.stop(changed.id, 'anna');
      expect(await home.read(changed.id)).toMatchObject(stopped);
      expect(await changed.inUse()).toBe(OTHER.ref);
      expect(await changed.records()).toMatchObject([{ undone: false }]);
    },
  },
  {
    id: 'GS46',
    title: 'while a test is open nothing else about its subject is applied or undone',
    async tell(home) {
      const apply = part(home, 'apply');
      const list = part(home, 'list');
      const kind = await makeKind(home, ['s', 't']);
      const use = (subject: string, ref: typeof A) =>
        apply.apply({ kind, subject, version: ref, by: 'staff' });
      const old = await use('s', OTHER);
      expect(await list.inUse(kind, 's')).toBe(OTHER.ref);
      const id = await home.place(kind, 's', { a: OTHER, b: B }, RUNNING);
      await refused(use('s', C), 'in_test');
      await refused(apply.undo(old, 'staff'), 'in_test');
      expect(await list.inUse(kind, 's')).toBe(OTHER.ref);
      expect((await home.read(id)).state).toBe('running');
      expect(await apply.records(kind, 's')).toMatchObject([{ id: old, undone: false }]);
      await use('t', C);
      expect(await list.inUse(kind, 't'), 'another subject').toBe(C.ref);

      await home.endPlaced(id);
      await apply.undo(old, 'staff');
      expect(await list.inUse(kind, 's')).toBe(A.ref);
      await use('s', C);
      expect(await list.inUse(kind, 's')).toBe(C.ref);
    },
  },
  {
    id: 'GS47',
    title: 'a winner that was dropped while it waited is used by nobody; keep ends the test',
    async tell(home) {
      const [apply, list] = [part(home, 'apply'), part(home, 'list')];
      const kind = await makeKind(home, ['s']);
      const cheap = version('cheap', { price: 700 });
      const id = await home.place(kind, 's', { a: A, b: cheap }, WAITS);
      await apply.verdict(id, B_WINS);
      // Dropped for a list that staff took back since: no limit speaks against it any more.
      for (const floor of [800, 500]) {
        await saveList(home, kind, { ...VALUES, price_floor: floor });
        await home.recheck();
        expect((await home.read(id)).versions.b?.dropped).toBe('price_floor');
      }
      await refused(apply.decide(id, 'b', 'anna'), 'version_dropped');
      const past = apply.apply({ id, kind, subject: 's', version: 'b', by: 'staff' });
      await refused(past, 'version_dropped', 'wrong_state');
      expect((await home.read(id)).state).toBe('waits');
      expect(await list.inUse(kind, 's')).toBe(A.ref);
      await apply.decide(id, 'keep', 'anna');
      expect(await home.read(id)).toMatchObject({ state: 'ended', outcome: 'declined' });
      expect(await list.inUse(kind, 's')).toBe(A.ref);
      expect(await apply.records(kind, 's')).toEqual([]);
    },
  },
];
