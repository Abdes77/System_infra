// The estimate of a reading with pictures (TIMPU3S03A).
import type { Band, DocPage } from '@erp/intake-docs';
import { describe, expect, it } from 'vitest';
import { pictureTokens } from '../../../src/adapters/model-files.ts';
import {
  ESTIMATE,
  estimateReading,
  requestTokens,
} from '../../../src/intake/documents/estimate.ts';
import {
  buildPictureOpening,
  buildPicturePiece,
} from '../../../src/intake/documents/picture-request.ts';
import { bandPiece, bandStrips } from '../../../src/intake/documents/pictures.ts';
import { planPieces } from '../../../src/intake/documents/pieces.ts';
import type { DocLine, SendSetting } from '../../../src/intake/documents/types.ts';

const picture = (page: number, width = 595, height = 842): DocPage => ({
  page,
  kind: 'picture',
  width,
  height,
});

const lines = (count: number, page = 1): DocLine[] =>
  Array.from({ length: count }, (_, i) => ({
    line: i + 1,
    page,
    role: 'text',
    text: `Soup ${i + 1} 45 kr`,
  }));

function estimate(
  docPages: DocPage[],
  options: { text?: DocLine[]; setting?: SendSetting; pictures?: boolean; pages?: number[] } = {},
) {
  const text = options.text ?? [];
  const pages = options.pages ?? docPages.map((p) => p.page);
  return estimateReading({
    plan: planPieces({ lines: text }, pages),
    document: { lines: text, pages: docPages, tables: [] },
    pages,
    setting: options.setting ?? 'all',
    ...(options.pictures === false ? {} : { pictures: true }),
  });
}

/** A4 at 1,344 wide is 1,902 rows: three bands. */
const BANDS = 3;

describe('the estimate with pictures', () => {
  it('estimate: a picture page is a look and its bands, counted on the real requests', () => {
    const width = 1_344;
    const height = Math.ceil((842 * width) / 595);
    const blank = (rows: number): Band => ({
      id: '',
      page: 1,
      turn: 0,
      jpeg: new Uint8Array(),
      width,
      height: rows,
      toPage: (box) => box,
    });
    const look = buildPictureOpening({ picture: blank(896), tables: [], found: [] });
    let tokensIn = requestTokens(look, 'look') + pictureTokens(blank(896));
    for (const strip of bandStrips(height)) {
      const band = blank(Math.round(strip.share * height));
      const piece = bandPiece(1, 0, strip, height);
      const request = buildPicturePiece({ picture: band, piece, height, tables: [] });
      tokensIn += requestTokens(request, 'picture') + pictureTokens(band) + ESTIMATE.knownTables;
    }
    const tokensOut = ESTIMATE.openingOutput + BANDS * ESTIMATE.pictureOutput;
    expect(estimate([picture(1)])).toEqual({
      pages: [1],
      picturePages: [1],
      lines: 0,
      characters: 0,
      turns: 1 + BANDS,
      tokensIn,
      tokensOut,
      tokens: tokensIn + tokensOut,
      minutes: 1,
      over: 0,
      hiddenLines: 0,
    });
  });

  it('estimate: one look for the document, and the bands follow from the size of each page', () => {
    // 1,344 x 896 is one band; 1,344 x 5,000 is seven.
    expect(estimate([picture(1, 1_344, 896), picture(2, 1_344, 5_000)])).toMatchObject({
      pages: [1, 2],
      turns: 1 + 1 + 7,
      minutes: 1,
    });
  });

  it('estimate: turns, tokens and minutes join those of the text', () => {
    const docPages = [{ ...picture(1), kind: 'text' as const }, picture(2)];
    const text = lines(400);
    const alone = estimate(docPages, { text, pictures: false });
    const only = estimate([picture(2)]);
    const both = estimate(docPages, { text });
    expect(both).toMatchObject({
      pages: [1, 2],
      lines: 400,
      turns: alone.turns + only.turns,
      tokensIn: alone.tokensIn + only.tokensIn,
      tokensOut: alone.tokensOut + only.tokensOut,
    });
    // Two openings, then 23 turns four side by side: 8 rounds of 12 seconds.
    expect(both.minutes).toBe(2);
  });

  it('estimate: without pictures every figure is as before', () => {
    const docPages = [{ ...picture(1), kind: 'text' as const }, picture(2)];
    const text = lines(5);
    expect(estimate(docPages, { text, pictures: false })).toMatchObject({
      pages: [1],
      picturePages: [2],
      turns: 2,
    });
    expect(estimate([picture(1)], { pictures: false })).toMatchObject({
      pages: [],
      picturePages: [1],
      turns: 0,
      tokens: 0,
      minutes: 0,
    });
  });

  it('estimate: the settings text and none send no picture', () => {
    const text = estimate([picture(1)], { setting: 'text' });
    expect(text).toMatchObject({ pages: [], picturePages: [1], turns: 0, tokens: 0 });
    const none = estimate([picture(1)], { setting: 'none' });
    expect(none).toMatchObject({ pages: [], picturePages: [], turns: 0, tokens: 0 });
  });

  it('estimate: a page that cannot be drawn and a page past the limit cost nothing', () => {
    expect(estimate([picture(1, 800, 20_000)])).toMatchObject({
      pages: [],
      picturePages: [1],
      turns: 0,
    });
    const many = Array.from({ length: 52 }, (_, i) => picture(i + 1, 1_344, 896));
    const made = estimate(many);
    expect(made.pages).toHaveLength(50);
    expect(made.picturePages).toHaveLength(52);
    expect(made.turns).toBe(51);
  });

  it('estimate: no more than 400 turns are counted with the text', () => {
    // 50 tall pages of 11 bands each.
    const tall = Array.from({ length: 50 }, (_, i) => picture(i + 1, 1_344, 8_900));
    const made = estimate(tall);
    expect(made.turns).toBe(400);
    expect(made.tokensOut).toBe(ESTIMATE.openingOutput + 399 * ESTIMATE.pictureOutput);
  });
});
