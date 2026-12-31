// The pieces a document is asked in, and their limits (TIMPU2S02a).
import { describe, expect, it } from 'vitest';
import {
  chosenLines,
  halve,
  linesOf,
  openingLines,
  planPieces,
} from '../../../src/intake/documents/pieces.ts';
import type { DocLine, LinePiece, PiecePlan } from '../../../src/intake/documents/types.ts';

const line = (
  number: number,
  text = `line ${number}`,
  page = 1,
  role: DocLine['role'] = 'text',
): DocLine => ({ line: number, page, role, text });

/** `count` lines numbered from `from`, each `width` characters. */
const run = (count: number, width = 10, page = 1, from = 1): DocLine[] =>
  Array.from({ length: count }, (_, i) => line(from + i, 'x'.repeat(width), page));

const ids = (plan: PiecePlan): string[] => plan.pieces.map((piece) => piece.id);
const plan = (lines: DocLine[], pages: number[] = [1]): PiecePlan => planPieces({ lines }, pages);

/** A piece over all of `lines`. */
const whole = (lines: DocLine[]): LinePiece => {
  const from = lines[0]?.line ?? 0;
  const to = lines.at(-1)?.line ?? 0;
  return { id: `l${from}-${to}`, page: 1, kind: 'lines', from, to };
};

describe('pieces', () => {
  it('pieces: a short document is one piece named after its lines', () => {
    expect(plan(run(3))).toEqual({
      pieces: [{ id: 'l1-3', page: 1, kind: 'lines', from: 1, to: 3 }],
      over: [],
    });
  });

  it('pieces: no lines and no pages give no pieces', () => {
    expect(plan([])).toEqual({ pieces: [], over: [] });
    expect(plan(run(3), [])).toEqual({ pieces: [], over: [] });
  });

  it('pieces: lines are counted, the gaps in their numbers are not', () => {
    const lines = Array.from({ length: 25 }, (_, i) => line(1 + i * 7));
    expect(ids(plan(lines))).toEqual(['l1-134', 'l141-169']);
  });

  it('pieces: a line of 10,000 characters is a piece alone', () => {
    const lines = [line(1), line(2, 'x'.repeat(10_000)), line(3)];
    expect(ids(plan(lines))).toEqual(['l1-1', 'l2-2', 'l3-3']);
  });

  it('pieces: a piece never crosses a page', () => {
    const lines = [...run(2, 10, 1), ...run(2, 10, 2, 3)];
    const result = plan(lines, [1, 2]);
    expect(result.pieces.map((piece) => [piece.id, piece.page])).toEqual([
      ['l1-2', 1],
      ['l3-4', 2],
    ]);
  });

  it('pieces: only the pages asked for are planned, in any order and with repeats', () => {
    const lines = [...run(2, 10, 1), ...run(2, 10, 2, 3), ...run(2, 10, 3, 5)];
    expect(ids(plan(lines, [3, 1, 3, 1]))).toEqual(['l1-2', 'l5-6']);
    expect(chosenLines(lines, [3]).map((l) => l.line)).toEqual([5, 6]);
    expect(plan(lines, [3]).over).toEqual([]);
  });

  it.each([
    [9, ['l1-20', 'l21-30']],
    [10, ['l1-10', 'l11-30']],
    [19, ['l1-19', 'l20-30']],
  ])('pieces: a heading after %i lines', (before, expected) => {
    const lines = run(30);
    lines[before] = line(before + 1, 'Desserts', 1, 'heading');
    expect(ids(plan(lines))).toEqual(expected);
  });

  it('pieces: lines of white space count as lines but make no piece of their own', () => {
    expect(ids(plan([line(1), line(2, ' \t '), line(3)]))).toEqual(['l1-3']);
    expect(ids(plan([line(1, ''), line(2, '  ')]))).toEqual([]);
    const lines = [...run(19), line(20, ' '), line(21)];
    expect(ids(plan(lines))).toEqual(['l1-20', 'l21-21']);
    const blanks = Array.from({ length: 20 }, (_, i) => line(21 + i, ''));
    expect(ids(plan([...run(20), ...blanks, line(41)]))).toEqual(['l1-20', 'l41-41']);
  });

  it('pieces: the lines of a piece are those of its numbers on its page', () => {
    const lines = [line(1), line(4), line(9), line(12)];
    expect(linesOf(whole(lines.slice(1, 3)), lines).map((l) => l.line)).toEqual([4, 9]);
    expect(linesOf({ ...whole(lines), page: 2 }, lines)).toEqual([]);
  });

  it.each([
    [9, null],
    [10, ['l1-5', 'l6-10']],
    [11, ['l1-6', 'l7-11']],
    [20, ['l1-10', 'l11-20']],
  ])('pieces: halving %i lines', (count, expected) => {
    const lines = run(count);
    const halves = halve(whole(lines), lines);
    expect(halves === null ? null : halves.map((half) => half.id)).toEqual(expected);
  });

  it('pieces: halving counts lines, takes the limits and makes no half of white space', () => {
    const lines = Array.from({ length: 4 }, (_, i) => line(10 * (i + 1)));
    expect(halve(whole(lines), lines, { smallestLines: 2 })?.map((h) => h.id)).toEqual([
      'l10-20',
      'l30-40',
    ]);
    const blankEnd = [...run(5), ...Array.from({ length: 5 }, (_, i) => line(6 + i, ' '))];
    expect(halve(whole(blankEnd), blankEnd)).toBeNull();
  });

  it('pieces: the same plan twice', () => {
    const lines = [...run(90, 80, 1), ...run(90, 80, 2, 91)];
    expect(plan(lines, [1, 2])).toEqual(plan(lines, [1, 2]));
  });

  it('pieces: every line once, in 1,000 generated documents', () => {
    let seed = 20261223;
    const next = (below: number): number => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed % below;
    };
    for (let document = 0; document < 1000; document++) {
      const lines: DocLine[] = [];
      let number = 0;
      let page = 1;
      const count = next(120);
      for (let i = 0; i < count; i++) {
        number += 1 + next(4);
        if (next(30) === 0) page += 1;
        const width = [0, 5, 40, 200, 1600][next(next(10) === 0 ? 5 : 4)] as number;
        const role = next(8) === 0 ? 'heading' : 'text';
        lines.push(line(number, 'x'.repeat(width), page, role));
      }
      const pages = [1, 2, 3, 4, 5].filter(() => next(4) > 0);
      const limits = { pagesPerDocument: 3, charsPerDocument: 2_000 + next(8_000) };
      const result = planPieces({ lines }, pages, limits);
      const all = [...result.pieces, ...result.over.map((entry) => entry.piece)];
      expect(new Set(all.map((piece) => piece.id)).size).toBe(all.length);
      const seen = new Map<number, number>();
      for (const piece of all) {
        const own = linesOf(piece, lines);
        expect(own.length).toBeGreaterThan(0);
        expect(own.length).toBeLessThanOrEqual(20);
        if (own.length > 1)
          expect(own.map((l) => l.text).join('').length).toBeLessThanOrEqual(1500);
        for (const l of own) seen.set(l.line, (seen.get(l.line) ?? 0) + 1);
      }
      for (const l of lines) {
        const times = seen.get(l.line) ?? 0;
        if (!pages.includes(l.page)) expect(times).toBe(0);
        else if (l.text === '') expect(times).toBeLessThanOrEqual(1);
        else expect(times).toBe(1);
      }
    }
  });
});

describe('limits', () => {
  it.each([
    [1499, 1],
    [1500, 1],
    [1501, 2],
  ])('limit: %i characters in a piece', (characters, pieces) => {
    const lines = [line(1, 'x'.repeat(1000)), line(2, 'x'.repeat(characters - 1000))];
    expect(plan(lines).pieces).toHaveLength(pieces);
  });

  it.each([
    [19, 1],
    [20, 1],
    [21, 2],
  ])('limit: %i lines in a piece', (count, pieces) => {
    expect(plan(run(count)).pieces).toHaveLength(pieces);
  });

  it.each([
    [59, 59],
    [60, 60],
    [61, 60],
  ])('limit: an opening of %i lines', (count, shown) => {
    expect(openingLines(run(count), 0)).toHaveLength(shown);
  });

  it.each([
    [5999, 2],
    [6000, 2],
    [6001, 1],
  ])('limit: an opening of %i characters', (characters, shown) => {
    const lines = [line(1, 'x'.repeat(3000)), line(2, 'x'.repeat(characters - 3000))];
    expect(openingLines(lines, 0)).toHaveLength(shown);
  });

  it('limit: an opening has at least one line and its second try the first half', () => {
    expect(openingLines([line(1, 'x'.repeat(10_000)), line(2)], 0)).toHaveLength(1);
    expect(openingLines([line(1, 'x'.repeat(10_000))], 1)).toHaveLength(1);
    expect(openingLines([], 0)).toEqual([]);
    expect(openingLines(run(100), 1)).toEqual(run(30));
    expect(openingLines(run(7), 1)).toEqual(run(4));
  });

  it.each([
    [49, 0],
    [50, 0],
    [51, 1],
  ])('limit: %i pages asked for', (count, over) => {
    const lines = Array.from({ length: 51 }, (_, i) => line(i + 1, 'x', i + 1));
    const pages = Array.from({ length: count }, (_, i) => count - i);
    const result = plan(lines, pages);
    expect(result.pieces).toHaveLength(count - over);
    expect(result.over).toEqual(
      over === 0
        ? []
        : [{ piece: { id: 'l51-51', page: 51, kind: 'lines', from: 51, to: 51 }, why: 'pages' }],
    );
    expect(chosenLines(lines, pages)).toHaveLength(count - over);
  });

  it.each([
    [199_999, 0],
    [200_000, 0],
    [200_001, 1],
  ])('limit: %i characters in a document', (characters, over) => {
    const lines = run(199, 1000);
    lines.push(line(200, 'x'.repeat(characters - 199_000)));
    const result = plan(lines);
    expect(result.over).toHaveLength(over);
    expect(result.over.every((entry) => entry.why === 'text')).toBe(true);
    expect(chosenLines(lines, [1])).toHaveLength(200 - over);
  });

  it('limit: past the characters everything later is over, and later pages stay pages', () => {
    const lines = [line(1, 'abc'), line(2, 'abcdef'), line(3, 'a'), line(4, 'a', 2)];
    const limits = { charsPerDocument: 5, pagesPerDocument: 1 };
    const result = planPieces({ lines }, [1, 2], limits);
    expect(ids(result)).toEqual(['l1-1']);
    expect(result.over.map((e) => [e.piece.id, e.why])).toEqual([
      ['l2-3', 'text'],
      ['l4-4', 'pages'],
    ]);
  });

  it('limit: 200,000 characters in 200,000 lines are planned in under 1 s', () => {
    const lines = run(200_000, 1);
    const start = performance.now();
    const result = plan(lines);
    const took = performance.now() - start;
    expect(result.pieces).toHaveLength(10_000);
    expect(took).toBeLessThan(1000);
  });
});
