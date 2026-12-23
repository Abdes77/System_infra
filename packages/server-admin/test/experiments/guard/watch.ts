// Stories of the clock: a winner in use is watched, returns by itself, or stays.
import { expect } from 'vitest';
import type { GuardHome } from './home.ts';
import {
  A,
  asker,
  B,
  B_WINS,
  B_WORSE,
  DAY,
  makeKind,
  OTHER,
  part,
  type Story,
  settle,
  version,
} from './kit.ts';

const HOUR = DAY / 24;

/** `b` won and was put into use by the AI or by staff; the figures then say nothing against it. */
async function applied(home: GuardHome, by: 'ai' | 'staff') {
  const [apply, list] = [part(home, 'apply'), part(home, 'list')];
  const kind = await makeKind(home, ['s']);
  await list.setMode(kind, 'ai_applies');
  const id = await home.place(kind, 's', { a: A, b: B }, { state: 'running', origin: by });
  await apply.verdict(id, B_WINS);
  await apply.apply({ id, kind, subject: 's', version: 'b', by });
  await apply.verdict(id, { ...B_WINS, state: 'undecided', winner: null });
  return { kind, id };
}

/** `b` is in use, and a touch of a `never` limit asks for its return. */
async function returnWanted(home: GuardHome) {
  const kind = await makeKind(home, ['s']);
  const versions = { a: A, b: version('unseen', { reviewed: false }) };
  const id = await home.place(kind, 's', versions, { state: 'watching', winner: 'b' });
  await asker(home, kind)(await part(home, 'arm').unitFor(id, 'b'));
  expect(await home.read(id)).toMatchObject({ state: 'watching', returnWanted: true });
  expect(await part(home, 'list').inUse(kind, 's')).toBe('unseen');
  return { kind, id };
}

/** `a` is in use again and the test has ended, once. */
async function isReturned(home: GuardHome, kind: string, id: string) {
  expect(await home.read(id)).toMatchObject({ state: 'ended', outcome: 'returned' });
  expect(await part(home, 'list').inUse(kind, 's')).toBe(A.ref);
  expect(await part(home, 'apply').records(kind, 's')).toMatchObject([{ undone: true }]);
  expect((await home.events(id)).filter(({ what }) => what === 'ended')).toHaveLength(1);
}

export const watchStories: readonly Story[] = [
  {
    id: 'GS39',
    title: 'a wanted return is done in the next tick, also when the figures of the tick fail',
    async tell(home) {
      const watch = part(home, 'watch');
      const { kind, id } = await returnWanted(home);
      // Whether a tick whose figures fail also reports that as an error is the home's matter.
      await watch.figuresFail(() => watch.tick().catch(() => undefined));
      await isReturned(home, kind, id);
    },
  },
  {
    id: 'GS40',
    title: 'a winner that turns worse returns when the AI applied it, else staff are warned',
    async tell(home) {
      const [apply, watch, list] = [part(home, 'apply'), part(home, 'watch'), part(home, 'list')];
      const notes = async (kind: string) =>
        (await apply.told()).filter((note) => note.kind === kind);
      const ofAi = await applied(home, 'ai');
      const ofStaff = await applied(home, 'staff');
      await watch.tick();
      for (const { kind, id } of [ofAi, ofStaff]) {
        expect((await home.read(id)).state, 'nothing speaks against it').toBe('watching');
        expect(await notes(kind)).toEqual([]);
        await apply.verdict(id, B_WORSE);
      }
      await watch.tick();
      await isReturned(home, ofAi.kind, ofAi.id);
      expect(await home.read(ofStaff.id)).toMatchObject({ state: 'watching', winner: 'b' });
      expect(await list.inUse(ofStaff.kind, 's')).toBe(B.ref);
      const warning = { what: 'worse', kind: ofStaff.kind, subject: 's' };
      expect(await notes(ofStaff.kind)).toContainEqual(warning);
    },
  },
  {
    id: 'GS41',
    title: 'after 14 days the winner stays; time that testing was switched off does not count',
    async tell(home) {
      const [arm, watch] = [part(home, 'arm'), part(home, 'watch')];
      const { kind, id } = await applied(home, 'ai');
      const finished = async () =>
        (await part(home, 'apply').calls(kind)).filter(({ what }) => what === 'finish').length;
      const stateAfter = async (ms: number) => {
        await home.pass(ms);
        await watch.tick();
        return (await home.read(id)).state;
      };
      expect(await stateAfter(13 * DAY)).toBe('watching');
      await arm.switchOff({ kind }, true);
      try {
        expect(await stateAfter(0)).toBe('watching');
        expect(await stateAfter(2 * DAY)).toBe('watching');
      } finally {
        await arm.switchOff({ kind }, false);
      }
      expect(await stateAfter(0), '13 days count').toBe('watching');
      expect(await finished()).toBe(0);
      expect(await stateAfter(DAY + 2 * HOUR)).toBe('ended');
      expect(await stateAfter(HOUR)).toBe('ended');
      expect(await home.read(id)).toMatchObject({ outcome: 'applied', winner: 'b' });
      expect(await finished()).toBe(1);
      expect(await part(home, 'list').inUse(kind, 's')).toBe(B.ref);
      const records = await part(home, 'apply').records(kind, 's');
      expect(records).toMatchObject([{ undone: false }]);
    },
  },
  {
    id: 'GS42',
    title: 'killed between two moves of a return: the next tick completes it, once',
    async tell(home) {
      const [apply, watch, list] = [part(home, 'apply'), part(home, 'watch'), part(home, 'list')];
      for (const killed of [apply.killedAfterFirstWrite, apply.killedAfterFirstCommit]) {
        const { kind, id } = await returnWanted(home);
        await killed(() => watch.tick());
        await settle(home);
        expect(await asker(home, kind)(null), 'whatever was done').toMatchObject({ give: 'a' });
        await watch.tick();
        await isReturned(home, kind, id);

        const undos = async () => (await apply.calls(kind)).filter(({ what }) => what === 'undo');
        const before = await undos();
        await list.putInUse(kind, 's', OTHER);
        await watch.tick();
        expect(await list.inUse(kind, 's'), 'it is not undone again').toBe(OTHER.ref);
        expect(await undos()).toEqual(before);
      }
    },
  },
  {
    id: 'GS43',
    title: 'the tenant loses the feature while a winner is watched: it is undone',
    notIn: ['platform'],
    async tell(home) {
      const watch = part(home, 'watch');
      const { kind, id } = await applied(home, 'ai');
      await watch.loseFeature();
      await watch.tick();
      const end = { state: 'ended', outcome: 'stopped', code: 'feature_off' };
      expect(await home.read(id)).toMatchObject(end);
      expect(await part(home, 'list').inUse(kind, 's')).toBe(A.ref);
      expect(await part(home, 'apply').records(kind, 's')).toMatchObject([{ undone: true }]);
    },
  },
];
