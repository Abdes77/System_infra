// @vitest-environment node
// Q41.1110: lists with pages.
import { describe, expect, it } from 'vitest';
import { type PagesResult, readPages } from '../../src/advertising/sync/pages.ts';
import type { Paged } from '../../src/advertising/wire.ts';

/** A list of `length` pages: page n holds the item n and its cursor is `c<n>`. */
function list(
  length: number,
  change: (n: number, call: number) => Paged<number> | null = () => null,
) {
  const read: (string | null)[] = [];
  const taken: number[] = [];
  let stored: string | null = null;
  return {
    read,
    taken,
    stored: () => stored,
    run: (from: Pick<PagesResult, 'cursor' | 'pages'>, more: () => boolean = () => true) =>
      readPages<number>({
        cursor: from.cursor,
        pages: from.pages,
        read: async (cursor) => {
          read.push(cursor);
          const n = cursor === null ? 0 : Number(cursor.slice(1));
          return (
            change(n, read.length) ?? {
              items: [n],
              nextCursor: n + 1 < length ? `c${n + 1}` : null,
            }
          );
        },
        take: async (items, cursor) => {
          taken.push(...items);
          stored = cursor;
        },
        more,
      }),
  };
}

const start = { cursor: null, pages: 0 };
const numbers = (length: number) => Array.from({ length }, (_, n) => n);

describe('readPages', () => {
  it('reads to the end, which is a null cursor only', async () => {
    const pages = list(3, (n) => (n === 1 ? { items: [], nextCursor: 'c2' } : null));
    await expect(pages.run(start)).resolves.toEqual({
      state: 'complete',
      cursor: null,
      pages: 3,
      afterMs: 0,
    });
    expect(pages.read).toEqual([null, 'c1', 'c2']);
    expect(pages.taken).toEqual([0, 2]);
  });

  it('waits for the same cursor and takes its page only when it is ready', async () => {
    // The first two answers for `c1` give the same cursor back, with items.
    const pages = list(3, (n, call) =>
      n === 1 && call < 4 ? { items: [1], nextCursor: 'c1' } : null,
    );
    const first = await pages.run(start);
    expect(first).toEqual({ state: 'again', cursor: 'c1', pages: 2, afterMs: 5_000 });
    expect(pages.taken).toEqual([0]);
    expect(pages.stored()).toBe('c1');
    const second = await pages.run(first);
    expect(second).toEqual({ state: 'again', cursor: 'c1', pages: 3, afterMs: 5_000 });
    await expect(pages.run(second)).resolves.toMatchObject({ state: 'complete', pages: 5 });
    expect(pages.taken).toEqual([0, 1, 2]);
  });

  it('stops after 200 pages in a run and after 5,000 in a list', async () => {
    const pages = list(6_000);
    let result = await pages.run(start);
    expect(result).toEqual({ state: 'again', cursor: 'c200', pages: 200, afterMs: 0 });
    let runs = 1;
    while (result.state === 'again') {
      result = await pages.run(result);
      runs += 1;
    }
    expect(result).toEqual({ state: 'too_large', cursor: 'c5000', pages: 5_000, afterMs: 0 });
    expect(runs).toBe(25);
    expect(pages.taken).toEqual(numbers(5_000));
    // Asked again, nothing more is read.
    await expect(pages.run(result)).resolves.toEqual(result);
    expect(pages.read).toHaveLength(5_000);
  });

  it('is complete when page 5,000 is the last, and too_large when it is not ready', async () => {
    const at = { cursor: 'c4999', pages: 4_999 };
    await expect(list(5_000).run(at)).resolves.toMatchObject({ state: 'complete', pages: 5_000 });
    const stuck = list(6_000, () => ({ items: [], nextCursor: 'c4999' }));
    await expect(stuck.run(at)).resolves.toMatchObject({ state: 'too_large', afterMs: 0 });
    expect(stuck.taken).toEqual([]);
  });

  it('goes on in a later run when time is up, and takes no page twice', async () => {
    const pages = list(5);
    let result = await pages.run(start, () => false);
    expect(result).toEqual({ state: 'again', cursor: 'c1', pages: 1, afterMs: 0 });
    let left = 2;
    result = await pages.run(result, () => --left > 0);
    expect(result).toEqual({ state: 'again', cursor: 'c3', pages: 3, afterMs: 0 });
    await expect(pages.run(result)).resolves.toMatchObject({ state: 'complete', pages: 5 });
    expect(pages.taken).toEqual(numbers(5));
  });

  it('keeps the old cursor when take or read throws', async () => {
    const stored: (string | null)[] = ['c1'];
    const failing = (fail: 'read' | 'take') =>
      readPages<number>({
        cursor: 'c1',
        pages: 1,
        read: async (cursor) => {
          if (fail === 'read' && cursor === 'c2') throw new Error('read failed');
          return { items: [1], nextCursor: cursor === 'c1' ? 'c2' : null };
        },
        take: async (_items, cursor) => {
          if (fail === 'take') throw new Error('take failed');
          stored.push(cursor);
        },
        more: () => true,
      });
    await expect(failing('take')).rejects.toThrow('take failed');
    expect(stored).toEqual(['c1']);
    await expect(failing('read')).rejects.toThrow('read failed');
    expect(stored).toEqual(['c1', 'c2']);
  });
});
