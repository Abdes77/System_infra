// The work of the largest picture document (TIMPU3S03B): counted, never timed, so that it is seen
// how it grows (tools/test/work.ts). `today` is what each took when it was written, in millions; the
// test allows less than twice that.
import type { Band } from '@erp/intake-docs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { overTwice, type Room, WorkCounter } from '../../../../../tools/test/work.ts';
import { joinPictures } from '../../../src/intake/documents/join.ts';
import { checkPicturePiece } from '../../../src/intake/documents/picture-answer.ts';
import { PICTURE_PIECE_SYSTEM } from '../../../src/intake/documents/picture-request.ts';
import type { BandPiece, ExtractedRow, ExtractTable } from '../../../src/intake/documents/types.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(() => {
  vi.resetModules();
});

const ROWS = 20_000;
const read = (id: string, at: NonNullable<ExtractedRow['at']>, dish: string): ExtractedRow => ({
  id,
  table: 't1',
  cells: { Dish: dish },
  places: { Dish: { place: { page: 1 }, from: 'picture' } },
  at,
});

describe('the work of the largest picture document', () => {
  const counter = new WorkCounter();
  const plain = { joinPictures, checkPicturePiece };
  let counted: typeof plain;
  beforeAll(async () => {
    counter.start();
    vi.resetModules();
    const { joinPictures } = await import('../../../src/intake/documents/join.ts');
    const { checkPicturePiece } = await import('../../../src/intake/documents/picture-answer.ts');
    counted = { joinPictures, checkPicturePiece };
  });
  afterAll(() => counter.stop());

  /** What `run` gives, and its work in the four counts. */
  const work = <T>(name: string, run: (parts: typeof plain) => T): { made: T; done: Room } => {
    const { result, ...done } = counter.countLarge(
      () => run(counted),
      () => run(plain),
      1e9,
    );
    process.stdout.write(`work, pictures: ${name} ${JSON.stringify(done)}\n`);
    return { made: result, done };
  };

  it('work: 20,000 rows on overlapping bands are joined in little work', () => {
    // 20 pages of 10 bands of 100 rows, each 8 pixel rows high: 10 of a band are in the next too.
    const rows: ExtractedRow[] = [];
    for (let page = 20; page > 0; page--) {
      for (let band = 9; band >= 0; band--) {
        const top = band * 810;
        for (let n = 0; n < 100; n++) {
          const y0 = top + n * 9;
          const id = `b${page}-0-${top}-${top + 900}.${n + 1}`;
          const row = read(id, { x0: 50, y0, x1: 1_300, y1: y0 + 8 }, `page ${page}, ${y0}`);
          rows.push(n < 20 && band > 0 ? { ...row, above: ['Group'] } : row);
        }
      }
    }
    expect(rows).toHaveLength(ROWS);
    const { made, done } = work('20,000 rows on overlapping bands', (parts) =>
      parts.joinPictures(rows).map(({ cells }) => cells.Dish),
    );
    const today = { code: 52, matching: 1.9, builtIn: 1, memory: 58 };
    expect(overTwice(done, today)).toEqual({});
    expect(made).toHaveLength(ROWS - 20 * 9 * 10);
    expect(new Set(made).size).toBe(made.length);
  });

  it('work: also when all rows of a band stand at the same height', () => {
    // Side by side, and each a pixel row lower in the other band.
    const wide = 1_344 / (ROWS / 2);
    const rows = ['b1-0-0-896', 'b1-0-812-1708'].flatMap((id, band) =>
      Array.from({ length: ROWS / 2 }, (_, n) => {
        const [x0, y0] = [n * wide, 840 + band];
        return read(`${id}.${n + 1}`, { x0, y0, x1: x0 + wide, y1: y0 + 30 }, `entry ${n}`);
      }),
    );
    const { made, done } = work('20,000 rows at one height', (parts) =>
      parts.joinPictures(rows).map(({ cells }) => cells.Dish),
    );
    const today = { code: 72, matching: 1.8, builtIn: 1.3, memory: 86 };
    expect(overTwice(done, today)).toEqual({});
    expect(made).toEqual(Array.from({ length: ROWS / 2 }, (_, n) => `entry ${n}`));
  });

  /** A table of so many rows and columns that a band gave, and its check. */
  function answerOf(count: number, width: number) {
    const names = Array.from({ length: width }, (_, c) => `Column ${c}`);
    const tables: ExtractTable[] = [{ id: 't1', name: 'Wide', columns: names }];
    const piece: BandPiece = { id: 'b1-0-0-896', page: 1, kind: 'band', turn: 0, y0: 0, y1: 1 };
    const picture: Band = {
      ...{ id: '1-0-1', page: 1, turn: 0, jpeg: new Uint8Array(), width: 1_344, height: 896 },
      toPage: (box) => box,
    };
    const ours = PICTURE_PIECE_SYSTEM.split('\n')[0] as string;
    // One column of long texts, which are compared with each sentence; ours in each hundredth.
    const long = (r: number): string =>
      r % 100 === 0 ? ours : `A dish of the house number ${r}, with bread and a small salad`;
    const object = {
      tables: [
        {
          table: 't1',
          columns: names.map((name, c) => ({ name, left: c * 26, right: c * 26 + 20 })),
          rows: Array.from({ length: count }, (_, r) => ({
            box: [0, (r % 400) * 2, 1_300, (r % 400) * 2 + 2],
            cells: names.map((_, c) => (c === 1 ? long(r) : `${c === 0 ? r : c}`)),
            unsure: [],
          })),
        },
      ],
    };
    return (parts: typeof plain) => {
      const result = parts.checkPicturePiece({ piece, object, picture, height: 896, tables });
      return result.ok ? { rows: result.rows.length, notices: result.notices } : null;
    };
  }

  // The largest answer, 5,000 rows of 50 cells, takes the counter about four seconds: too near a
  // limit of time. So it is counted in two smaller ones, one with many rows and one with as many
  // columns. Work that grows with the square of the rows shows better so: in the largest answer it
  // is hidden behind twenty times the cells.
  it('work: many rows are checked against the sentences of our instructions', () => {
    const { made, done } = work('2,500 rows of 5 cells', answerOf(2_500, 5));
    expect(made).toEqual({ rows: 2_500, notices: { value_not_in_document: 25 } });
    const today = { code: 36, matching: 1.6, builtIn: 31, memory: 50 };
    expect(overTwice(done, today)).toEqual({});
  });

  it('work: rows of 50 cells are checked against them too', () => {
    const { made, done } = work('500 rows of 50 cells', answerOf(500, 50));
    expect(made).toEqual({ rows: 500, notices: { value_not_in_document: 5 } });
    const today = { code: 42, matching: 0.7, builtIn: 7, memory: 58 };
    expect(overTwice(done, today)).toEqual({});
  });

  it('work: the largest answer, 5,000 rows of 50 cells, is checked whole', () => {
    expect(answerOf(5_000, 50)(plain)).toEqual({
      rows: 5_000,
      notices: { value_not_in_document: 50 },
    });
  });
});
