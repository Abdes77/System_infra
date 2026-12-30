// @vitest-environment node
// What keeps the judgement of the letters of a page (D8) from taking for known what is not: pages with
// more than can be looked through, letters that a drawing loses, and what is taken from an outline.
import { Path2D } from '@napi-rs/canvas';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Drawer } from '../src/pdf/drawing.ts';
import {
  type FontGlyph,
  IDENTITY,
  type Matrix,
  type OperatorList,
  type PageFont,
  walk,
} from '../src/pdf/glyphs.ts';
import { inkReader } from '../src/pdf/ink.ts';
import { type OpenPdf, openPdf } from '../src/pdf/open.ts';
import { lookAtPage } from '../src/pdf/runs.ts';
import { shownOn } from '../src/pdf/shown.ts';
import { type PageOptions, PdfWriter, write } from './pdf-write.ts';

const opened: OpenPdf[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(opened.splice(0).map((pdf) => pdf.close()));
});

async function open(
  content: string,
  options: PageOptions | ((writer: PdfWriter) => PageOptions) = {},
) {
  const writer = new PdfWriter();
  const own = typeof options === 'function' ? options(writer) : options;
  const pdf = await openPdf(writer.page(content, own).bytes(), { maxPages: 1, maxPixels: 100 });
  if (typeof pdf === 'string') throw new Error(pdf);
  opened.push(pdf);
  return pdf;
}
async function look(pdf: OpenPdf) {
  const { runs, doubt, why } = await lookAtPage(pdf, 1);
  return {
    texts: runs.map(({ text, maybeHidden }) => (maybeHidden ? `${text}(?)` : text)),
    doubt,
    why: [...why].map(([{ text }]) => text).join(''),
  };
}

const OPEN = 'it cannot be told whether all letters of the page are seen';
const SEEN = write('Seen', 20, 250);
const COVERED = `${write('Quizmark', 100, 100)}1 g 90 95 100 20 re f 0 g\n`;

describe('a page with more than can be looked through for each letter', () => {
  it.each([
    [
      'many shapes',
      Array.from({ length: 2_001 }, (_, i) => `${200 + (i % 100)} ${10 + i / 100} .5 .5 re f\n`),
    ],
    // Each on all the squares of the page that shapes are found by.
    ['large shapes', Array(1_000).fill('0 0 400 300 re f\n')],
  ])('leaves out what does not show all the same: %s', async (_title, shapes) => {
    const pdf = await open(`.9 g ${shapes.join('')}0 g ${SEEN}${COVERED}`);
    expect(await look(pdf)).toEqual({ texts: ['Seen'], doubt: undefined, why: 'Quizmark' });
  });
});

describe('the patterns of a page', () => {
  it('are looked through once each, however often they are set', async () => {
    const { OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    let looks = 0;
    /** Sets a pattern with these operators twice. */
    const twice = (own: OperatorList): OperatorList => ({
      get fnArray() {
        looks++;
        return [OPS.setFillColorN, OPS.setStrokeColorN];
      },
      argsArray: Array(2).fill(['TilingPattern', null, own]),
    });
    const tiledOver = (last: number) => {
      let list: OperatorList = { fnArray: [last], argsArray: [[]] };
      for (let i = 0; i < 16; i++) list = twice(list);
      looks = 0;
      return walk(list, {
        OPS,
        base: IDENTITY,
        page: { x0: 0, y0: 0, x1: 100, y1: 100 },
        fontOf: () => undefined,
        layerOn: () => true,
      }).tiled;
    };
    expect(tiledOver(OPS.fill)).toBe(false);
    expect(looks).toBeLessThan(100);
    expect(tiledOver(OPS.paintImageXObject)).toBe(true);
  });
});

describe('a page on which it stays open for one letter', () => {
  it('is so when an outline is not known', async () => {
    // A picture that is drawn later, somewhere else.
    const words = write('Quizmark', 100, 100).replace('/F', '/T');
    const pdf = await open(`${SEEN}${words}q 20 0 0 20 300 20 cm /P Do Q`, (writer) => ({
      fonts: { F: writer.font(), T: writer.font({}, 'Times-Roman') },
      resources: `/XObject << /P ${writer.picture([9, 9, 9])} >>`,
    }));
    const page = await pdf.document.getPage(1);
    const { argsArray, fnArray } = await page.getOperatorList();
    const { OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const [name] = argsArray[fnArray.lastIndexOf(OPS.setFont)] as [string];
    (page.commonObjs.get(name) as PageFont).getPathGenerator = () => undefined;
    vi.spyOn(page.commonObjs, 'has').mockImplementation((id) => !String(id).includes('_path_'));
    expect(await look(pdf)).toEqual({ texts: ['Seen(?)', 'Quizmark(?)'], doubt: OPEN, why: '' });
  });

  it('is so when drawing does not end as many texts as the walk', async () => {
    const pdf = await open(`${SEEN}${COVERED}BT ET`);
    const page = await pdf.document.getPage(1);
    const getOperatorList = page.getOperatorList.bind(page);
    const { OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    page.getOperatorList = async (options) => {
      const list = await getOperatorList(options);
      const at = list.fnArray.lastIndexOf(OPS.endText);
      const without = <T>(all: T[]) => all.filter((_, i) => i !== at);
      return { ...list, fnArray: without(list.fnArray), argsArray: without(list.argsArray) };
    };
    expect(await look(pdf)).toMatchObject({ texts: ['Seen(?)', 'Quizmark(?)'], doubt: OPEN });
  });

  it('is so when a picture is drawn whose size is not known', async () => {
    const pdf = await open(`${SEEN}${COVERED}q 20 0 0 20 300 20 cm /P Do Q`, (writer) => ({
      resources: `/XObject << /P ${writer.picture([9, 9, 9])} >>`,
    }));
    const page = await pdf.document.getPage(1);
    const getOperatorList = page.getOperatorList.bind(page);
    const { OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    page.getOperatorList = async (options) => {
      const list = await getOperatorList(options);
      const isKept = (_: unknown, i: number) => list.fnArray[i] !== OPS.paintImageXObject;
      const [fnArray, argsArray] = [list.fnArray.filter(isKept), list.argsArray.filter(isKept)];
      return { ...list, fnArray, argsArray };
    };
    expect(await look(pdf)).toMatchObject({ texts: ['Seen(?)', 'Quizmark(?)'], doubt: OPEN });
  });

  /** What the walk finds on a page, and its letters as if the ink of each were but the lower part. */
  async function shrunk(content: string) {
    const page = await (await open(content)).document.getPage(1);
    const { OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const { width, height, transform } = page.getViewport({ scale: 1 });
    const drawn = walk(await page.getOperatorList(), {
      OPS,
      base: transform as Matrix,
      page: { x0: 0, y0: 0, x1: width, y1: height },
      fontOf: (id) => page.commonObjs.get(id) as PageFont,
      layerOn: () => true,
      inkOf: await inkReader(page, () => false),
    });
    const glyphs = drawn.glyphs.map((glyph) => ({
      ...glyph,
      ink: glyph.ink && { ...glyph.ink, y0: glyph.ink.y1 - 5 },
    }));
    return { page, drawn, glyphs };
  }
  it('is so when a letter paints where none stands', async () => {
    const { page, drawn, glyphs } = await shrunk(write('Quizmark', 100, 100, '0 g', 40));
    // Also when it is under something, so that the page is the same without it.
    const covered = await shrunk(`${write('Quizmark', 100, 100, '0 g', 40)}0 g 0 0 400 300 re f`);
    const isLate = () => false;
    await expect(shownOn(covered.page, covered.drawn, covered.glyphs, isLate)).rejects.toThrow(
      OPEN,
    );
    // And when only the page tells it.
    vi.spyOn(Drawer.prototype, 'alone').mockImplementation(async function (this: Drawer) {
      const { width, height } = await this.without([]);
      return { width, height, data: new Uint8ClampedArray(4 * width * height) };
    });
    await expect(shownOn(page, drawn, glyphs, isLate)).rejects.toThrow(OPEN);
  });

  // Letters that let a little through are looked at, and a drawing of both words has few pixels a point.
  const NEARLY = '/ExtGState << /Most << /ca .9 /CA .9 >> >>';
  it.each<[string, string, PageOptions | ((writer: PdfWriter) => PageOptions)]>([
    [
      'a point is too small in the drawing',
      `/Most gs ${write('Seen', 20, 6_400, '0 g', 40)}${write('7.50', 6_400, 40, '.3 g', 10.2)}`,
      { box: [0, 0, 6_500, 6_500], resources: NEARLY },
    ],
    [
      'small letters are too small in the drawing',
      write('Low', 5, 5, '.93 g', 2.05) +
        write('Low', 1_390, 1_393, '.93 g', 2.05) +
        '0 0 100 30 re f 1300 1370 100 30 re f',
      { box: [0, 0, 1_400, 1_400] },
    ],
    [
      'a thin outline is too faint in the drawing',
      `/Most gs ${write('Seen', 20, 6_400, '1 Tr .2 w', 40)}${write('Quiz', 6_400, 40, '1 Tr .2 w', 40)}`,
      { box: [0, 0, 6_500, 6_500], resources: NEARLY },
    ],
  ])('is so when %s', async (_title, content, options) => {
    const { texts, doubt } = await look(await open(content, options));
    expect({ texts, doubt }).toEqual({
      texts: texts.filter((one) => one.endsWith('(?)')),
      doubt: OPEN,
    });
    expect(texts.length).toBeGreaterThan(0);
  });

  it('is so when no font of the machine has the letters', async () => {
    const pdf = await open(
      `${SEEN}BT /N 12 Tf 100 100 Td (AB) Tj ET 1 g 90 95 100 20 re f`,
      (writer) => ({
        fonts: {
          F: writer.font(),
          N: writer.add(
            '<< /Type /Font /Subtype /TrueType /BaseFont /NoSuchFont /Encoding /WinAnsiEncoding >>',
          ),
        },
      }),
    );
    // This one draws something in their place.
    vi.spyOn(Drawer.prototype, 'alone').mockImplementation(async function (this: Drawer) {
      const { width, height } = await this.without([]);
      return { width, height, data: new Uint8ClampedArray(4 * width * height) };
    });
    expect(await look(pdf)).toEqual({ texts: ['Seen(?)', 'AB(?)'], doubt: OPEN, why: '' });
  });
});

describe('a letter is judged by all of it', () => {
  it('is read by its inner lines, when its edge ends in its ground', async () => {
    const pdf = await open(
      `${SEEN}.5 g 90 90 100 40 re f BT /T 24 Tf 100 100 Td (AA) Tj ET`,
      (writer) => ({
        fonts: {
          F: writer.font(),
          T: writer.type3({
            A: '600 0 d0 .5 g 0 0 500 700 re f 1 g 100 100 300 60 re f 100 300 300 60 re f 100 500 300 60 re f',
          }),
        },
      }),
    );
    expect(await look(pdf)).toMatchObject({ texts: ['Seen', 'AA'], why: '' });
  });

  it.each<[string, (writer: PdfWriter, body: string) => PageOptions]>([
    [
      'the box of a form',
      (writer, body) => {
        const form = '/Type /XObject /Subtype /Form /BBox [0 0 200 12]';
        return {
          resources: `/XObject << /X ${writer.stream(`${form} /Resources << /Font << /F ${writer.font()} >> >>`, body)} >>`,
        };
      },
    ],
    [
      'the box of a note',
      (writer, body) => {
        const form = '/Type /XObject /Subtype /Form /BBox [0 0 200 12]';
        const look = writer.stream(
          `${form} /Resources << /Font << /F ${writer.font()} >> >>`,
          body,
        );
        return {
          entries: `/Annots [${writer.add(`<< /Type /Annot /Subtype /Stamp /F 4 /Rect [100 100 300 112] /AP << /N ${look} >> >>`)}]`,
        };
      },
    ],
  ])('is left out when less than half of it is in %s', async (_title, inBox) => {
    // The lower 12 of 29 points.
    const body = 'BT /F 40 Tf 0 0 Td (HHH) Tj ET';
    const pdf = await open(`${SEEN}q 1 0 0 1 100 100 cm /X Do Q`, (writer) => inBox(writer, body));
    expect(await look(pdf)).toMatchObject({ texts: ['Seen'], why: 'HHH' });
  });
});

describe('the outline of a letter', () => {
  /** A font whose characters are boxes, 500 wide and 700 high, and marks above them. */
  const boxes: Record<string, [number, number, number, number]> = {
    e: [0, 0, 0.5, 0.7],
    '\u00b4': [0, 0, 0.2, 0.1],
  };
  const fontOf = (more: Partial<PageFont> = {}): PageFont => ({
    loadedName: 'f',
    fontMatrix: [0.001, 0, 0, 0.001, 0, 0],
    getPathGenerator: (_objects, character) => {
      const box = boxes[character];
      if (!box) return undefined;
      const path = new Path2D();
      path.rect(...box);
      return path;
    },
    ...more,
  });
  const inkOf = async (font: PageFont, glyph: FontGlyph) => {
    const page = { commonObjs: { has: () => false } } as unknown as Parameters<typeof inkReader>[0];
    return (await inkReader(page, () => false))(font, { isInFont: true, ...glyph });
  };
  const accent = { fontChar: '\u00b4', offset: { x: 0.1, y: 0.75 } };

  it('is that of its mark too', async () => {
    const outline = await inkOf(fontOf(), { fontChar: 'e', accent });
    expect(outline?.box?.y0).toBeCloseTo(0);
    expect(outline?.box?.y1).toBeCloseTo(0.85);
    expect(outline?.area).toBeCloseTo(0.35 + 0.02, 2);
  });
  it('is not known when that of its mark is not', async () => {
    const lost = { ...accent, fontChar: '`' };
    expect(await inkOf(fontOf(), { fontChar: 'e', accent: lost })).toBeUndefined();
    expect(await inkOf(fontOf(), { fontChar: '?' })).toBeUndefined();
  });
  it('stands under its place, in the middle, in text from top to bottom', async () => {
    const vmetric = [-1_000, 250, 880];
    const outline = await inkOf(fontOf({ vertical: true }), { fontChar: 'e', vmetric });
    expect(outline?.box?.x0).toBeCloseTo(-0.25);
    expect(outline?.box?.y0).toBeCloseTo(-0.88);
    expect(outline?.box?.x1).toBeCloseTo(0.25);
    expect(outline?.box?.y1).toBeCloseTo(-0.18);
  });
  it('is somewhere around its place when it is turned there', async () => {
    const outline = await inkOf(fontOf({ vertical: true }), { fontChar: 'e', isRotated: true });
    expect(outline?.box).toEqual({ x0: -1.5, y0: -2, x1: 1.5, y1: 1 });
  });
});
