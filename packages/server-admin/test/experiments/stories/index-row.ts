// The index row of a test that is kept elsewhere: a copy that may be behind, never ahead or wrong
// for good.
import { expect } from 'vitest';
import { during, everyMove, having, read, running, STOPPED } from './helpers.ts';
import type { Story, StoryHome } from './home.ts';
import { testInput } from './input.ts';

/** The row is what the test itself says. */
async function rowIsTrue(home: StoryHome, id: string, rev: number): Promise<void> {
  const { state, outcome, rev: stored } = await read(home, id);
  expect(stored).toBe(rev);
  expect(await having(home, 'indexRow').indexRow(id)).toEqual({ state, outcome, rev });
}

export const INDEX: readonly Story[] = [
  {
    id: 'ST21',
    group: 'index',
    title: 'after each move the index row says what the test says',
    not: ['platform'],
    async run(home) {
      await everyMove(home, (id, rev) => rowIsTrue(home, id, rev));
    },
  },
  {
    id: 'ST22',
    group: 'index',
    title: 'a move stands without its index row, and an old rev never wins',
    not: ['platform'],
    async run(plain) {
      const home = having(plain, 'indexRow', 'withoutIndex', 'repairIndex', 'putIndexRow');
      let id = '';
      const moves = [
        async () => {
          id = await home.create(testInput(home.kind));
        },
        () => home.start(id, 1, new Date()),
        () => home.stop(id, STOPPED, new Date()),
      ];
      let row: Awaited<ReturnType<typeof home.indexRow>> = null;
      for (const [i, move] of moves.entries()) {
        const ended = await during(
          (fn) => home.withoutIndex(fn),
          async () => {
            await move();
            expect(await home.indexRow(id), 'the row could not be written').toEqual(row);
          },
        );
        if (ended.status === 'rejected') throw ended.reason;
        expect((await read(home, id)).rev).toBe(1 + i);
        await home.repairIndex();
        await rowIsTrue(home, id, 1 + i);
        row = await home.indexRow(id);
      }

      const open = await running(home);
      await home.putIndexRow(open, 'draft', 1);
      await rowIsTrue(home, open, 2);
      await home.putIndexRow(open, 'waits', 3);
      expect(await home.indexRow(open)).toMatchObject({ state: 'waits', rev: 3 });
      await home.putIndexRow(open, 'running', 2);
      expect(await home.indexRow(open)).toMatchObject({ state: 'waits', rev: 3 });
    },
  },
];
