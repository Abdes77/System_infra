// What a reading will take, said before anything is sent (TIMPU2S05).
import type { DocPage } from '@erp/intake-docs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { openingSchema, pieceSchema } from '../../../src/intake/documents/answer.ts';
import {
  ESTIMATE,
  estimateReading,
  requestTokens,
  textTokens,
} from '../../../src/intake/documents/estimate.ts';
import {
  chosenLines,
  linesOf,
  openingLines,
  planPieces,
} from '../../../src/intake/documents/pieces.ts';
import {
  buildExtractRequest,
  buildOpeningRequest,
  OPENING_SYSTEM,
  PIECE_SYSTEM,
} from '../../../src/intake/documents/request.ts';
import type {
  DocLine,
  Estimate,
  FoundTable,
  Limits,
  LinePiece,
  PiecePlan,
  SendSetting,
} from '../../../src/intake/documents/types.ts';

const line = (
  number: number,
  text = `Soup ${number} 45 kr`,
  page = 1,
  role: DocLine['role'] = 'text',
): DocLine => ({ line: number, page, role, text });

const run = (count: number, from = 1, page = 1, text?: string): DocLine[] =>
  Array.from({ length: count }, (_, i) => line(from + i, text, page));

const page = (number: number, kind: DocPage['kind'] = 'text'): DocPage => ({
  page: number,
  kind,
  width: 595,
  height: 842,
});

const pagesOf = (lines: readonly DocLine[]): number[] => [...new Set(lines.map((l) => l.page))];

function estimate(
  lines: DocLine[],
  options: {
    pages?: number[];
    docPages?: DocPage[];
    setting?: SendSetting;
    limits?: Partial<Limits>;
  } = {},
): Estimate {
  const pages = options.pages ?? pagesOf(lines);
  return estimateReading({
    plan: planPieces({ lines }, pages, options.limits),
    document: { lines, pages: options.docPages ?? pages.map((p) => page(p)), tables: [] },
    pages,
    setting: options.setting ?? 'all',
  });
}

/** The input counted the long way: every request built from all chosen lines. */
function inputOf(
  lines: DocLine[],
  pieces: LinePiece[],
  chosen = chosenLines(lines, pagesOf(lines)),
) {
  const opening = buildOpeningRequest({ lines: openingLines(chosen, 0), found: [] });
  return pieces.reduce(
    (sum, piece) =>
      sum +
      requestTokens(buildExtractRequest({ piece, lines: chosen, tables: [] }), 'piece') +
      ESTIMATE.knownTables,
    requestTokens(opening, 'opening'),
  );
}

const pieceOutput = (piece: LinePiece, lines: DocLine[]): number =>
  Math.min(
    4_000,
    ESTIMATE.pieceThinking +
      ESTIMATE.answerPerTextToken *
        textTokens(
          linesOf(piece, lines)
            .map((l) => l.text)
            .join('\n'),
        ),
  );

describe('estimate', () => {
  it('estimate: a text is counted by its kinds of characters, rounded up', () => {
    expect(textTokens('')).toBe(0);
    expect(textTokens('a')).toBe(1);
    expect(textTokens('abcd efg')).toBe(2);
    expect(textTokens('ab\ncd\r\nef')).toBe(3);
    expect(textTokens('12,50-+%')).toBe(4);
    expect(textTokens('€—…١')).toBe(2);
    expect(textTokens('åéßñ')).toBe(2);
    expect(textTokens('αβгдשלمن')).toBe(4);
    expect(textTokens('漢字かなไทย')).toBe(7);
    expect(textTokens('😀✅')).toBe(2);
    expect(textTokens('ქარ')).toBe(3);
  });

  it('estimate: the input of a turn is its texts, its schema and the overhead', () => {
    const lines = run(3);
    const request = buildOpeningRequest({ lines, found: [] });
    const piece = planPieces({ lines }, [1]).pieces[0] as LinePiece;
    const asked = buildExtractRequest({ piece, lines, tables: [] });
    for (const [kind, one, system, schema] of [
      ['opening', request, OPENING_SYSTEM, openingSchema],
      ['piece', asked, PIECE_SYSTEM, pieceSchema],
    ] as const) {
      expect(requestTokens(one, kind)).toBe(
        textTokens(system) +
          textTokens(one.user) +
          textTokens(JSON.stringify(z.toJSONSchema(schema))) +
          ESTIMATE.formatOverhead,
      );
    }
  });

  it('estimate: pages, lines, characters and turns are those of the pieces', () => {
    const lines = [...run(30), ...run(3, 31, 3)];
    const made = estimate(lines);
    expect(made).toMatchObject({
      pages: [1, 3],
      picturePages: [],
      lines: 33,
      characters: lines.reduce((sum, l) => sum + l.text.length, 0),
      turns: 4,
      over: 0,
    });
    expect(made.tokens).toBe(made.tokensIn + made.tokensOut);
  });

  it('estimate: the input is that of the real requests, with headings and context', () => {
    const lines = [
      line(1, 'Menu', 1, 'heading'),
      ...run(45, 2),
      ...run(30, 50, 2),
      line(80, 'x'.repeat(400), 2),
      line(81, 'Drinks', 2, 'heading'),
      ...run(25, 82, 2),
    ];
    const { pieces } = planPieces({ lines }, [1, 2]);
    expect(pieces.length).toBeGreaterThan(4);
    expect(estimate(lines).tokensIn).toBe(inputOf(lines, pieces));
  });

  it('estimate: the found tables the opening is told of are in its input', () => {
    const lines = run(5);
    const columns = Array.from({ length: 20 }, (_, i) => `Column ${i}`);
    const tables: FoundTable[] = [
      { number: 1, page: 1, table: { name: 'table_1', columns, rows: [] }, places: [] },
    ];
    const asked = (found: FoundTable[]): number =>
      requestTokens(buildOpeningRequest({ lines, found }), 'opening');
    const made = estimateReading({
      plan: planPieces({ lines }, [1]),
      document: { lines, pages: [page(1)], tables },
      pages: [1],
      setting: 'all',
    });
    expect(asked(tables)).toBeGreaterThan(asked([]));
    expect(made.tokensIn - estimate(lines).tokensIn).toBe(asked(tables) - asked([]));
  });

  it('estimate: the output is the opening and what each piece is likely to answer', () => {
    const lines = run(50);
    const { pieces } = planPieces({ lines }, [1]);
    expect(estimate(lines).tokensOut).toBe(
      pieces.reduce<number>((sum, p) => sum + pieceOutput(p, lines), ESTIMATE.openingOutput),
    );
    const long = [line(1, '字'.repeat(3_000))];
    expect(estimate(long).tokensOut).toBe(ESTIMATE.openingOutput + 4_000);
  });

  it('estimate: turns after the opening go four side by side, twelve seconds each', () => {
    // 1 + 16 pieces: 5 rounds, one minute; 1 + 20 pieces: 6 rounds, a second minute begins.
    expect(estimate(run(320))).toMatchObject({ turns: 17, minutes: 1 });
    expect(estimate(run(400))).toMatchObject({ turns: 21, minutes: 2 });
  });

  it('estimate: no more than 400 turns are counted', () => {
    const lines = run(9_000);
    const limits = { charsPerDocument: 1_000_000 };
    const { pieces } = planPieces({ lines }, [1], limits);
    expect(pieces.length).toBe(450);
    const made = estimate(lines, { limits });
    expect(made).toMatchObject({ turns: 400, lines: 9_000, minutes: 21 });
    expect(made.tokensIn).toBe(inputOf(lines, pieces.slice(0, 399), lines));
  });

  it('estimate: lines past a limit are counted and not paid for', () => {
    const lines = [...run(20), ...run(10, 21, 2), ...run(5, 31, 3)];
    const made = estimate(lines, { limits: { pagesPerDocument: 2 } });
    expect(made).toMatchObject({ pages: [1, 2], lines: 30, over: 5, turns: 3 });
    expect(made.tokens).toBe(estimate(lines.slice(0, 30)).tokens);
  });

  it('estimate: a plan with a raised limit of pages is estimated in full', () => {
    const lines = Array.from({ length: 60 }, (_, i) => line(i + 1, undefined, i + 1));
    const made = estimate(lines, { limits: { pagesPerDocument: 60 } });
    expect(made).toMatchObject({ turns: 61, lines: 60, over: 0 });
  });

  it('estimate: chosen picture pages are named and cost nothing', () => {
    const lines = run(5);
    const docPages = [page(1), page(2, 'picture'), page(3, 'picture'), page(4, 'empty')];
    const made = estimate(lines, { pages: [4, 3, 1], docPages });
    expect(made).toMatchObject({ pages: [1], picturePages: [3] });
    expect(made.tokens).toBe(estimate(lines).tokens);
  });

  it('estimate: without pieces there is no turn, no token and no minute', () => {
    expect(estimate([], { pages: [2], docPages: [page(2, 'picture')] })).toEqual({
      pages: [],
      picturePages: [2],
      lines: 0,
      characters: 0,
      turns: 0,
      tokensIn: 0,
      tokensOut: 0,
      tokens: 0,
      minutes: 0,
      over: 0,
      hiddenLines: 0,
    });
  });

  it('estimate: the setting none gives all zero and no pages, text is as all', () => {
    const lines = run(50);
    const docPages = [page(1), page(2, 'picture')];
    const options = { pages: [1, 2], docPages };
    const nothing = estimate(lines, { ...options, setting: 'none' });
    expect(Object.values(nothing).flat()).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(nothing.pages).toEqual([]);
    expect(nothing.picturePages).toEqual([]);
    expect(estimate(lines, { ...options, setting: 'text' })).toEqual(estimate(lines, options));
  });

  const words = {
    English: 'Tomato soup with basil and bread, served warm ',
    Swedish: 'Gräddstuvad svamp på rågbröd med färska örter ',
    Arabic: 'شوربة العدس مع الخبز الطازج والأعشاب البرية ',
  };
  for (const [language, sentence] of Object.entries(words)) {
    it(`estimate: full pieces in ${language} are neither under nor far over the real request`, () => {
      const text = (length: number): string => sentence.repeat(30).slice(0, length);
      // 1,500 characters in 10 lines, and 20 lines.
      for (const lines of [run(10, 1, 1, text(150)), run(20, 1, 1, text(70))]) {
        const { pieces } = planPieces({ lines }, [1]);
        expect(pieces).toHaveLength(1);
        const piece = pieces[0] as LinePiece;
        const opening = buildOpeningRequest({ lines: openingLines(lines, 0), found: [] });
        const input = estimate(lines).tokensIn - requestTokens(opening, 'opening');
        const columns = ['Dish', 'Description', 'Price', 'Currency', 'Allergens', 'Section'];
        const real = requestTokens(
          buildExtractRequest({ piece, lines, tables: [{ id: 't1', name: 'Menu', columns }] }),
          'piece',
        );
        expect(input).toBeGreaterThanOrEqual(real);
        expect(input).toBeLessThanOrEqual(real * 1.5);
      }
    });
  }

  it('estimate: twice the estimate holds every turn and one at its output limit', () => {
    let seed = 11;
    const next = (below: number): number => {
      seed = (seed * 48271) % 2147483647;
      return seed % below;
    };
    for (let runs = 0; runs < 1_000; runs++) {
      let number = 0;
      let at = 1;
      const long = next(20) === 0;
      // Every fourth document is a single line, the smallest plan there is.
      const count = runs % 4 === 0 ? 1 : 1 + next(60);
      const lines = Array.from({ length: count }, () => {
        number += 1 + next(3);
        if (next(15) === 0) at += 1;
        const text = 'abc 12,'.repeat(long ? 100 + next(200) : 1 + next(12)).slice(next(6));
        return line(number, text, at, next(8) === 0 ? 'heading' : 'text');
      });
      const plan: PiecePlan = planPieces({ lines }, pagesOf(lines));
      const made = estimate(lines);
      expect(plan.pieces.length).toBeGreaterThan(0);
      const smallest = Math.min(
        ESTIMATE.openingOutput,
        ...plan.pieces.map((p) => pieceOutput(p, lines)),
      );
      // All at their estimate, and the one that gains most, the opening too, at 4,000 instead.
      expect(2 * made.tokens).toBeGreaterThanOrEqual(made.tokens - smallest + 4_000);
    }
  });
});
