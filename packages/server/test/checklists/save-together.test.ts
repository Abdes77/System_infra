// Saves of one checklist at the same time (step TPREP1S05; docs/design/part-50.md 6.2 and 12,
// "Together"), with real locks: whatever the order they get, every answer is the stored one, the one
// beside it or in the history, and each save is judged by what the one before it left.
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { holdChecklist } from '../../src/checklists/index.ts';
import {
  at,
  damageOf,
  issuesOf,
  PEOPLE,
  rowsOf,
  type SaveOffice,
  saveAs,
  saveByLink,
  saveOffice,
  says,
  trailOf,
  trailText,
} from './save-support.ts';
import { blockedBy, inChange } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let office: SaveOffice;
beforeAll(async () => {
  office = await saveOffice();
}, 60_000);

/** Holds the checklist, starts `run`, and lets go once somebody waits for it. */
async function whileHeld<T>(id: string, run: () => Promise<T>): Promise<T> {
  const { owner } = office.callers;
  let waiting: Promise<T> | undefined;
  await inChange(owner, async ({ tx, actor }) => {
    await holdChecklist(tx, { actor, access: owner.access }, id, 'change');
    waiting = run();
    // A refusal is looked at by the test, after the change.
    waiting.catch(() => {});
    await blockedBy(tx);
  });
  return waiting as Promise<T>;
}

/** Every note that is stored, beside it or past, sorted. */
async function notesOf(id: string): Promise<(string | null)[]> {
  const { answers, past } = await rowsOf(office.tenantId, id);
  const now = answers.flatMap(({ note, rival }) => (rival ? [note, rival.note] : [note]));
  return [...now, ...past.map(({ note }) => note)].sort();
}

// Every note of the two first cases is `answer <n>`.
afterAll(async () => {
  expect(await trailText(office.tenantId)).not.toMatch(/answer \d/);
});

describe('saves at once', () => {
  it('eight by three people lose no answer', async () => {
    const id = await office.begin();
    const notes = Array.from({ length: 8 }, (_, n) => `answer ${n}`);
    const saved = await whileHeld(id, () =>
      Promise.all(
        notes.map((note, n) => {
          const who = PEOPLE[n % PEOPLE.length] as (typeof PEOPLE)[number];
          return saveAs(office, who, id, { answers: [says(note, { answeredAt: at(n) })] });
        }),
      ),
    );
    expect(await notesOf(id)).toEqual(notes);
    // One number for each save, none twice.
    expect(saved.map(({ version }) => version).sort()).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
    const { version, answers, past } = await rowsOf(office.tenantId, id);
    expect([version, answers.length, past.length]).toEqual([9, 1, 6]);
    expect(answers[0]?.rival).not.toBeNull();
    // The two that stand are of two people.
    expect(answers[0]?.rival?.by).not.toBe(answers[0]?.by);
    expect((await trailOf(office.tenantId, id)).audit).toHaveLength(8);
  });

  it('people and links together lose none either', async () => {
    const id = await office.begin();
    const [one, two] = [newId(), newId()];
    const notes = Array.from({ length: 6 }, (_, n) => `answer ${n}`);
    const input = (n: number) => ({ answers: [says(`answer ${n}`, { answeredAt: at(n) })] });
    await whileHeld(id, () =>
      Promise.all<unknown>([
        saveAs(office, 'owner', id, input(0)),
        saveByLink(office, one, id, input(1)),
        saveAs(office, 'viewer', id, input(2)),
        saveByLink(office, two, id, input(3)),
        saveByLink(office, one, id, input(4)),
        saveAs(office, 'owner', id, input(5)),
      ]),
    );
    expect(await notesOf(id)).toEqual(notes);
    expect((await rowsOf(office.tenantId, id)).version).toBe(7);
  });

  it('two that saw the same answer: the second does not write over the first', async () => {
    const id = await office.begin();
    await saveAs(office, 'viewer', id, { answers: [says('seen')] });
    const saves = await whileHeld(id, () =>
      Promise.all(
        (['owner', 'seller'] as const).map((who) =>
          saveAs(office, who, id, { answers: [says(who, { base: 2 })] }),
        ),
      ),
    );
    expect(saves.map(({ items }) => items[0]?.outcome).sort()).toEqual(['rival', 'stored']);
    expect(await notesOf(id)).toEqual(['owner', 'seen', 'seller']);
  });

  it('one command twice has one effect', async () => {
    const id = await office.begin();
    const commandId = newId();
    const send = () => saveAs(office, 'owner', id, { answers: [says('A')] }, commandId);
    const both = await Promise.all([send(), send()]);
    expect(both.map(({ repeated }) => repeated).sort()).toEqual([false, true]);
    for (const { version, items } of both) {
      expect([version, items[0]?.version]).toEqual([2, 2]);
    }
    expect((await trailOf(office.tenantId, id)).audit).toHaveLength(1);
  });

  it('one that waited while another completed it is refused, and is not lost in silence', async () => {
    const id = await office.begin();
    const all = [says('A'), says(null, { itemKey: 'keys' })];
    await saveAs(office, 'owner', id, { answers: all });
    const [first, second] = [
      saveAs(office, 'owner', id, { complete: true }),
      saveAs(office, 'seller', id, { answers: [says('B')] }),
    ];
    const outcomes = await Promise.allSettled([first, second]);
    const { state } = await rowsOf(office.tenantId, id);
    if (outcomes[1].status === 'rejected') {
      // The end came first.
      expect(await issuesOf(second)).toEqual([{ path: 'id', code: 'complete' }]);
      expect([(await first).complete, state]).toEqual([true, 'complete']);
      expect(await damageOf(office.tenantId, id)).toMatchObject({ rival: null });
    } else {
      expect(await first).toMatchObject({ complete: false, reason: 'two_answers' });
      expect(state).toBe('draft');
    }
  });
});
