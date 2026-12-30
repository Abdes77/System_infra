// The seam for pictures (TIMPU3S03A): the check of what comes back, the choice of pages and how wide
// they are drawn. No page is drawn here: that is page-source.test.ts.
import type { Band, Box, DocPage, Turn } from '@erp/intake-docs';
import { describe, expect, it } from 'vitest';
import { MAX_FILE_BYTES } from '../../../src/adapters/model-files.ts';
import { drawnWidth, isTall, pictureChoice } from '../../../src/intake/documents/picture-pages.ts';
import {
  bandPiece,
  bandStrips,
  checkDrawn,
  type DrawInput,
  type DrawnPieces,
  halveBand,
  NoPictureError,
  type Strip,
  wholePiece,
} from '../../../src/intake/documents/pictures.ts';
import { LIMITS, type SendSetting } from '../../../src/intake/documents/types.ts';

/** The header of a baseline JPEG of this size, which is what the adapter reads of one. */
function jpeg(width: number, height: number): Uint8Array {
  const two = (n: number) => [n >> 8, n & 255];
  const frame = [0xff, 0xc0, 0, 17, 8, ...two(height), ...two(width), 3, 1, 34, 0, 2, 17, 1];
  return Uint8Array.from([0xff, 0xd8, ...frame, 3, 17, 1, 0xff, 0xd9]);
}

/** Where a strip of the drawn and turned page lies on the upright page. */
function placeOf(turn: Turn, { from, share }: Strip): Box {
  const to = from + share;
  if (turn === 0) return { x0: 0, y0: from, x1: 1, y1: to };
  if (turn === 90) return { x0: from, y0: 0, x1: to, y1: 1 };
  if (turn === 180) return { x0: 0, y0: 1 - to, x1: 1, y1: 1 - from };
  return { x0: 1 - to, y0: 0, x1: 1 - from, y1: 1 };
}

function band(page: number, turn: Turn, strip: Strip, width: number, rows: number): Band {
  const height = Math.round(strip.share * rows);
  return {
    id: 'x',
    page,
    turn,
    width,
    height,
    jpeg: jpeg(width, height),
    toPage: () => placeOf(turn, strip),
  };
}

const ROWS = 1_901;
const asked: DrawInput = { page: 2, turn: 0, width: 1_344, cut: 'bands' };

function drawn(input: DrawInput = asked, rows = ROWS): DrawnPieces {
  const { page, turn, width, cut } = input;
  let strips: Strip[];
  if (cut === 'bands') strips = bandStrips(rows);
  else strips = cut === 'whole' ? [{ from: 0, share: 1 }] : cut.strips;
  const pieces = strips.map((strip) => band(page, turn, strip, width, rows));
  return { page, turn, width, height: rows, pieces };
}

/** As `drawn`, with the first piece changed. */
function withFirst(change: Partial<Band>): DrawnPieces {
  const all = drawn();
  const [first, ...rest] = all.pieces as [Band, ...Band[]];
  return { ...all, pieces: [{ ...first, ...change }, ...rest] };
}

const docPage = (
  page: number,
  kind: DocPage['kind'] = 'picture',
  width = 595,
  height = 842,
): DocPage => ({ page, kind, width, height });

const choose = (pages: number[], docPages: DocPage[], setting: SendSetting = 'all') =>
  pictureChoice({ pages, docPages, setting });

describe('the check of what was drawn', () => {
  it('fits: bands, a whole page and strips, turned any way, whatever it says of hidden text', () => {
    for (const turn of [0, 90, 180, 270] as const) {
      const strips = [
        { from: 0.25, share: 0.5 },
        { from: 0, share: 100 / ROWS },
      ];
      for (const cut of ['bands', 'whole', { strips }] as const) {
        const input = { ...asked, turn, cut };
        for (const hiddenText of [undefined, 'none', 'some', 'unknown'] as const) {
          const got = { ...drawn(input), ...(hiddenText && { hiddenText }) };
          expect(checkDrawn(input, got)).toBe('fits');
        }
        expect(checkDrawn({ ...input, height: ROWS }, drawn(input))).toBe('fits');
      }
    }
    // Narrower than asked, and a whole picture of any size.
    expect(checkDrawn(asked, drawn({ ...asked, width: 900 }))).toBe('fits');
    const whole = { ...asked, cut: 'whole' as const };
    const all = drawn(whole);
    const small = { ...(all.pieces[0] as Band), width: 100, height: 142, jpeg: jpeg(100, 142) };
    expect(checkDrawn(whole, { ...all, pieces: [small] })).toBe('fits');
  });

  it('fits: another page or another turn is other', () => {
    expect(checkDrawn({ ...asked, page: 3 }, drawn())).toBe('other');
    expect(checkDrawn({ ...asked, turn: 180 }, drawn())).toBe('other');
  });

  it('fits: a piece of another page or turn is other', () => {
    expect(checkDrawn(asked, withFirst({ page: 1 }))).toBe('other');
    expect(checkDrawn(asked, withFirst({ turn: 180 }))).toBe('other');
  });

  it('fits: a width over the one asked, or no whole number, is other', () => {
    for (const width of [1_345, 0, -1, 900.5, Number.NaN]) {
      expect(checkDrawn(asked, { ...drawn(), width })).toBe('other');
    }
  });

  it('fits: a height over the limit of pixels, or no whole number, is other', () => {
    const most = Math.floor(LIMITS.drawnPixels / 1_344);
    expect(checkDrawn(asked, drawn(asked, most))).toBe('fits');
    expect(checkDrawn(asked, drawn(asked, most + 1))).toBe('other');
    expect(checkDrawn(asked, { ...drawn(), height: ROWS + 0.5 })).toBe('other');
    expect(checkDrawn(asked, { ...drawn(), height: 0 })).toBe('other');
  });

  it('fits: a page drawn otherwise than in an earlier run is other', () => {
    expect(checkDrawn({ ...asked, height: ROWS + 1 }, drawn())).toBe('other');
  });

  it('fits: more or fewer pieces than asked are other', () => {
    const all = drawn();
    expect(checkDrawn(asked, { ...all, pieces: all.pieces.slice(1) })).toBe('other');
    const twice = [...all.pieces, all.pieces[0] as Band];
    expect(checkDrawn(asked, { ...all, pieces: twice })).toBe('other');
    expect(checkDrawn({ ...asked, cut: 'whole' }, all)).toBe('other');
  });

  it('fits: pieces in another order or at another place are other', () => {
    const all = drawn();
    expect(checkDrawn(asked, { ...all, pieces: [...all.pieces].reverse() })).toBe('other');
    const moved = placeOf(0, { from: 2 / ROWS, share: 896 / ROWS });
    expect(checkDrawn(asked, withFirst({ toPage: () => moved }))).toBe('other');
    // Turned the other way than it says: the place of a band of a page drawn at 180.
    const turned = placeOf(180, bandStrips(ROWS)[0] as Strip);
    expect(checkDrawn(asked, withFirst({ toPage: () => turned }))).toBe('other');
  });

  it('fits: a piece that is not as wide or as high as its place is other', () => {
    expect(checkDrawn(asked, withFirst({ width: 1_343 }))).toBe('other');
    expect(checkDrawn(asked, withFirst({ height: 895 }))).toBe('other');
    expect(checkDrawn(asked, withFirst({ height: 898 }))).toBe('other');
  });

  it('fits: a piece one row too low is other at every height of the page', () => {
    // The fractions of some heights come back a little under a whole row.
    const fitting: number[] = [];
    for (let rows = 897; rows <= 8_928; rows += 1) {
      const all = drawn(asked, rows);
      const [first, ...rest] = all.pieces as [Band, ...Band[]];
      const last = rest.at(-1) as Band;
      const low = { ...last, height: last.height - 1, jpeg: jpeg(1_344, last.height - 1) };
      const pieces = [first, ...rest.slice(0, -1), low];
      if (checkDrawn(asked, all) !== 'fits') fitting.push(-rows);
      if (checkDrawn(asked, { ...all, pieces }) !== 'other') fitting.push(rows);
    }
    expect(fitting).toEqual([]);
  });

  it('fits: a size of a piece that is no whole number is other, also of a whole page', () => {
    const whole = { ...asked, cut: 'whole' as const };
    const all = drawn(whole);
    for (const height of [0, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const piece = { ...(all.pieces[0] as Band), height };
      expect(checkDrawn(whole, { ...all, pieces: [piece] })).toBe('other');
    }
    expect(checkDrawn(asked, withFirst({ height: 895.5 }))).toBe('other');
  });

  it('fits: a picture of another size than its piece states is other', () => {
    expect(checkDrawn(asked, withFirst({ jpeg: jpeg(1_344, 895) }))).toBe('other');
    const whole = { ...asked, cut: 'whole' as const };
    const all = drawn(whole);
    const large = { ...(all.pieces[0] as Band), jpeg: jpeg(9_000, 9_000) };
    expect(checkDrawn(whole, { ...all, pieces: [large] })).toBe('other');
  });

  it('fits: a piece the adapter would not take is refused', () => {
    expect(checkDrawn(asked, withFirst({ jpeg: new Uint8Array() }))).toBe('refused');
    expect(checkDrawn(asked, withFirst({ jpeg: Uint8Array.of(1, 2, 3) }))).toBe('refused');
    const large = new Uint8Array(MAX_FILE_BYTES + 1);
    large.set(jpeg(1_344, 896));
    expect(checkDrawn(asked, withFirst({ jpeg: large }))).toBe('refused');
  });

  it('fits: nonsense is answered and nothing is thrown', () => {
    const throws = () => {
      throw new Error('no place');
    };
    const nonsense: unknown[] = [
      null,
      undefined,
      7,
      'drawn',
      {},
      { ...drawn(), pieces: null },
      { ...drawn(), pieces: [null, null, null] },
      withFirst({ toPage: throws }),
      withFirst({ toPage: () => null as unknown as Box }),
      withFirst({ toPage: () => ({ x0: 0, y0: Number.NaN, x1: 1, y1: 1 }) }),
      { ...drawn(), height: Number.POSITIVE_INFINITY },
    ];
    for (const one of nonsense) expect(checkDrawn(asked, one as DrawnPieces)).toBe('other');
    const none = withFirst({ jpeg: null as unknown as Uint8Array });
    expect(checkDrawn(asked, none)).toBe('refused');
  });

  it('fits: the error of a page without a picture says whether to try again', () => {
    expect(new NoPictureError('again')).toMatchObject({ name: 'NoPictureError', how: 'again' });
    expect(new NoPictureError('never').how).toBe('never');
  });
});

describe('the bands and pieces of a drawn page', () => {
  const rows = (strips: Strip[], height: number) =>
    strips.map(({ from, share }) => [from * height, (from + share) * height].map(Math.round));

  it('chooses: bands of 896 rows, each 84 over the one before, the last one shorter', () => {
    expect(rows(bandStrips(ROWS), ROWS)).toEqual([
      [0, 896],
      [812, 1_708],
      [1_624, 1_901],
    ]);
    expect(bandStrips(896)).toEqual([{ from: 0, share: 1 }]);
    expect(bandStrips(897)).toHaveLength(2);
    expect(bandStrips(0)).toEqual([]);
  });

  it('chooses: ids of pieces are whole rows of the drawn page', () => {
    const strip = bandStrips(ROWS)[1] as Strip;
    const piece = bandPiece(3, 90, strip, ROWS);
    expect(piece).toEqual({
      id: 'b3-90-812-1708',
      page: 3,
      kind: 'band',
      turn: 90,
      y0: strip.from,
      y1: strip.from + strip.share,
    });
    expect(wholePiece(3, 90)).toEqual({ id: 'w3-90', page: 3, kind: 'whole', turn: 90 });
  });

  it('chooses: a band is halved until a half would have under 280 rows', () => {
    const band896 = bandPiece(1, 0, { from: 812 / ROWS, share: 896 / ROWS }, ROWS);
    const halves = halveBand(band896, ROWS);
    expect(halves?.map((h) => h.id)).toEqual(['b1-0-812-1302', 'b1-0-1218-1708']);
    const quarters = halveBand(halves?.[0] as NonNullable<typeof halves>[0], ROWS);
    expect(quarters?.map((h) => h.id)).toEqual(['b1-0-812-1099', 'b1-0-1015-1302']);
    expect(halveBand(quarters?.[0] as NonNullable<typeof quarters>[0], ROWS)).toBeNull();
    // A half of exactly the smallest rows is made.
    const smallest = bandPiece(1, 0, { from: 0, share: 476 / ROWS }, ROWS);
    expect(halveBand(smallest, ROWS)).not.toBeNull();
    const under = bandPiece(1, 0, { from: 0, share: 474 / ROWS }, ROWS);
    expect(halveBand(under, ROWS)).toBeNull();
  });
});

describe('the choice of pages', () => {
  const docPages = [docPage(1), docPage(2, 'text'), docPage(3), docPage(4, 'empty'), docPage(5)];

  it('chooses: only asked picture pages, ascending, each once', () => {
    expect(choose([5, 4, 3, 2, 3, 9], docPages)).toEqual({ ask: [3, 5], notSent: [], over: [] });
  });

  it('chooses: the setting text sends none, and none says nothing', () => {
    expect(choose([1, 2, 3], docPages, 'text')).toEqual({ ask: [], notSent: [1, 3], over: [] });
    expect(choose([1, 2, 3], docPages, 'none')).toEqual({ ask: [], notSent: [], over: [] });
  });

  it('chooses: at most 50 pages of all asked ones, whatever their kind', () => {
    const all = Array.from({ length: 52 }, (_, i) => docPage(i + 1, i < 2 ? 'text' : 'picture'));
    const pages = all.map((p) => p.page);
    const made = choose(pages, all);
    expect(made.ask).toEqual(pages.slice(2, 50));
    expect(made.over).toEqual([51, 52]);
    expect(choose(pages.slice(0, 50), all).over).toEqual([]);
    expect(
      pictureChoice({ pages, docPages: all, setting: 'all', limits: { pagesPerDocument: 3 } }),
    ).toMatchObject({ ask: [3] });
  });

  const at = (width: number, height: number, turn: Turn = 0) =>
    drawnWidth(docPage(1, 'picture', width, height), turn);

  it('chooses: 1,344 wide, or as much less as the pixels need', () => {
    expect(at(595, 842)).toBe(1_344);
    expect(at(1_080, 9_000)).toBe(1_200);
    // At, over and under the limit of pixels at 1,344 wide: 8,928 rows are the most.
    expect(at(1_344, 8_928)).toBe(1_344);
    expect(at(1_344, 8_929) as number).toBeLessThan(1_344);
    expect(at(1_344, 8_000)).toBe(1_344);
    for (const height of [8_929, 9_999, 12_345, 17_000]) {
      const width = at(1_000, height) ?? 0;
      expect(width * Math.ceil((height * width) / 1_000)).toBeLessThanOrEqual(12_000_000);
      expect((width + 1) * Math.ceil((height * (width + 1)) / 1_000)).toBeGreaterThan(12_000_000);
    }
  });

  it('chooses: below 800 wide a page cannot be read', () => {
    expect(at(800, 15_000)).toBe(800);
    expect(at(800, 15_001)).toBeNull();
    expect(at(0, 100)).toBeNull();
    expect(at(100, 0)).toBeNull();
  });

  it('chooses: the sides change places at 90 and 270', () => {
    expect(at(9_000, 1_080, 90)).toBe(1_200);
    expect(at(9_000, 1_080, 270)).toBe(1_200);
    expect(at(9_000, 1_080, 180)).toBe(1_344);
  });

  it('chooses: a page more than 2.5 times as high as wide is tall', () => {
    expect(isTall(docPage(1, 'picture', 100, 250), 0)).toBe(false);
    expect(isTall(docPage(1, 'picture', 100, 251), 0)).toBe(true);
    expect(isTall(docPage(1, 'picture', 251, 100), 90)).toBe(true);
    expect(isTall(docPage(1, 'picture', 251, 100), 0)).toBe(false);
  });
});
