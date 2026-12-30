// Whether the drawing of a page of a PDF shows text that a person may not see (Q40.715). Which text
// that is, the code tells that reading uses (D8, pdf/visible.ts). The page is then drawn once more
// without that text, and any pixel that differs is a trace of it.
//
// Two documents are open for it. Drawing decodes pictures as a browser does and has no pixels of them
// to look at, so what hides is told by one that was opened as for reading.
import { Buffer } from 'node:buffer';
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { DocLimits } from '../limits.ts';
import type { Glyph, OperatorList, PageFont } from '../pdf/glyphs.ts';
import { openPdf } from '../pdf/open.ts';
import { fontOf, walkPage } from '../pdf/runs.ts';
import { hiddenGlyphs } from '../pdf/visible.ts';
import type { DrawnCuts } from '../types.ts';
import { type Canvas, release } from './canvas.ts';
import { likeABrowser } from './pdf-pictures.ts';

type HiddenText = DrawnCuts['hiddenText'];
type Ops = typeof import('pdfjs-dist/legacy/build/pdf.mjs')['OPS'];
/** Asked for each operator when it is its turn: false leaves it out. */
export type Filter = (index: number, operators: OperatorList) => boolean;

/** The drawing the pictures were cut from, and how to draw it again. */
export interface FirstDrawing {
  bytes: Uint8Array;
  /** Of the page, from 1. */
  number: number;
  limits: DocLimits;
  page: PDFPageProxy;
  canvas: Canvas;
  /** What was drawn; null for a page with nothing on it. */
  operators: OperatorList | null;
  /** pdf.js left a picture out because it could not decode it. */
  hasFailed: boolean;
  /** The same page on a canvas of its own. Rejects when `isLate` says that no time is left. */
  again(filter: Filter, isLate: () => boolean): Promise<Canvas>;
}

/** It cannot be told. */
class Unknown extends Error {}

/** `unknown` also when `isLate` says so, and whatever goes wrong: no page fails because of it. */
export async function hiddenText(
  drawing: FirstDrawing,
  isLate: () => boolean,
): Promise<HiddenText> {
  const inTime = () => {
    if (isLate()) throw new Unknown();
  };
  try {
    inTime();
    if (drawing.hasFailed) return 'unknown';
    const { OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const { operators, page } = drawing;
    const shows = operators ? showsIn(operators, page, OPS) : [];
    if (operators && hasInnerText(operators, shows, OPS)) return 'unknown';
    // A scan without a text layer: nothing has to be decoded once more.
    if (shows.length === 0) return 'none';

    const found = await textsToDoubt(drawing, isLate, OPS);
    if (found.count !== shows.length) return 'unknown';
    if (found.doubted.size === 0) return 'none';
    inTime();
    let count = 0;
    const isKept: Filter = (index, { fnArray }) =>
      fnArray[index] !== OPS.showText || !found.doubted.has(count++);
    const without = await drawing.again(isKept, isLate);
    try {
      return isSame(drawing.canvas, without, inTime) ? 'none' : 'some';
    } finally {
      release(without);
    }
  } catch {
    return 'unknown';
  }
}

/** Rows of the two drawings that are held against each other at once. */
const ROWS = 128;

/** Every byte of every pixel. */
function isSame(one: Canvas, other: Canvas, inTime: () => void): boolean {
  const { width, height } = one;
  if (other.width !== width || other.height !== height) return false;
  const rowsOf = (canvas: Canvas, y: number) => {
    const { data } = canvas.getContext('2d').getImageData(0, y, width, Math.min(ROWS, height - y));
    return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  };
  for (let y = 0; y < height; y += ROWS) {
    inTime();
    if (!rowsOf(one, y).equals(rowsOf(other, y))) return false;
  }
  return true;
}

// ---------- the text of the page ----------

/** What pdf.js gives for a letter, as far as it is used here. */
interface FontGlyph {
  fontChar?: string;
  accent?: { fontChar?: string } | null;
  isInFont?: boolean;
  operatorListId?: string;
}
type Font = PageFont & { loadedName?: string; missingFile?: boolean };

/** An operator that shows text. */
interface Show {
  /** Its place among all operators. */
  order: number;
  letters: FontGlyph[];
  font: Font | 'failed' | undefined;
  /** The numbers of the texts that are written on from one to the next, this one among them. */
  line: Set<number>;
}

/** The operators that show text, in their order, each with the font that is set there. */
function showsIn({ fnArray, argsArray }: OperatorList, page: PDFPageProxy, OPS: Ops): Show[] {
  const shows: Show[] = [];
  const begin = () => ({ font: undefined as Show['font'], line: new Set<number>() });
  let s = begin();
  let saved: (typeof s)[] = [];
  const setFont = (id: unknown) => {
    s.font = typeof id === 'string' ? fontOf(page, id) : undefined;
  };
  for (let i = 0; i < fnArray.length; i++) {
    const a = (argsArray[i] ?? []) as ArrayLike<unknown>;
    switch (fnArray[i]) {
      case OPS.save:
      case OPS.paintFormXObjectBegin:
      case OPS.beginGroup:
        saved.push(s);
        s = { ...s };
        break;
      case OPS.restore:
      case OPS.paintFormXObjectEnd:
      case OPS.endGroup:
        s = saved.pop() ?? s;
        break;
      case OPS.beginAnnotation:
        s = begin();
        saved = [];
        break;
      case OPS.setFont:
        setFont(a[0]);
        break;
      case OPS.setGState:
        for (const [key, value] of (a[0] ?? []) as [string, unknown][]) {
          if (key === 'Font') setFont((value as unknown[])[0]);
        }
        break;
      case OPS.beginText:
      case OPS.setTextMatrix:
      case OPS.moveText:
      case OPS.setLeadingMoveText:
      case OPS.nextLine:
        s.line = new Set();
        break;
      case OPS.showText: {
        const letters = (Array.isArray(a[0]) ? a[0] : []).filter(
          (item) => typeof item === 'object' && item !== null,
        );
        s.line.add(shows.length);
        shows.push({ order: i, letters, font: s.font, line: s.line });
        break;
      }
    }
  }
  return shows;
}

/** Text that the walk does not reach, because pdf.js draws it as a part of something else: inside of
 * a pattern, or of a glyph of a Type 3 font. */
function hasInnerText(operators: OperatorList, shows: readonly Show[], OPS: Ops): boolean {
  // One pattern can stand in many others.
  const seen = new Set<OperatorList>();
  const inPattern = ({ fnArray, argsArray }: OperatorList, isTop: boolean): boolean => {
    for (let i = 0; i < fnArray.length; i++) {
      const fn = fnArray[i];
      if (fn === OPS.showText && !isTop) return true;
      if (fn !== OPS.setFillColorN && fn !== OPS.setStrokeColorN) continue;
      const [kind, , inner] = argsArray[i] as [unknown, unknown, OperatorList | undefined];
      if (kind === 'TilingPattern' && inner && isNew(inner) && inPattern(inner, false)) return true;
    }
    return false;
  };
  const isNew = (list: OperatorList): boolean => !seen.has(list) && seen.add(list) !== null;
  if (inPattern(operators, true)) return true;
  return shows.some(
    ({ font, letters }) =>
      typeof font === 'object' &&
      font.isType3Font === true &&
      letters.some(({ operatorListId = '' }) => {
        const list = font.charProcOperatorList?.get(operatorListId);
        return list !== undefined && isNew(list) && inPattern(list, false);
      }),
  );
}

/** The texts, by their numbers, in which a letter stands that is hidden or perhaps so. */
async function textsToDoubt(
  { bytes, number, limits }: FirstDrawing,
  isLate: () => boolean,
  OPS: Ops,
): Promise<{ count: number; doubted: ReadonlySet<number> }> {
  // From here on pictures are decoded to pixels: in one process pdf.js asks for the browser's decoder
  // whichever way the document was opened, once it had one.
  likeABrowser(false);
  const pdf = await openPdf(bytes, limits);
  if (typeof pdf === 'string') throw new Unknown();
  try {
    const page = await pdf.document.getPage(number);
    const { operators, drawn, pixels } = await walkPage(pdf.document, page);
    const { glyphs, pictures, lost } = drawn;
    const isUnread = pictures.some(
      (picture) => picture.kind !== 'flat' && !pixels.get(picture)?.data,
    );
    if (lost || isUnread) throw new Unknown();

    const shows = showsIn(operators, page, OPS);
    const letterOf = lettersOf(shows, glyphs);
    const paints = painting(page, OPS);
    // The walk leaves out a text whose font could not be loaded when it numbers them.
    const numbers = new Map(shows.map(({ order }, i) => [order, i]));
    for (const glyph of glyphs) glyph.show = numbers.get(glyph.order) as number;
    // A letter can say that it is a blank and be drawn all the same.
    const isBlank = (glyph: Glyph): boolean =>
      !glyph.text.trim() && !paints(letterOf.get(glyph) as FontGlyph, shows[glyph.show]?.font);
    // The walk takes such a letter for one that cuts nothing: what follows it could be cut away.
    if (glyphs.some((glyph) => glyph.mode >= 4 && !glyph.text.trim() && !isBlank(glyph))) {
      throw new Unknown();
    }
    const { hidden, unsure, dense, undrawn } = await hiddenGlyphs(page, drawn, pixels, {
      isLate,
      isSkipped: isBlank,
      drawnWith: (doubted) => {
        const lines = new Set([...doubted].map((show) => shows[show]?.line));
        return new Set([...lines].flatMap((line) => [...(line ?? [])]));
      },
    });
    if (dense || undrawn) throw new Unknown();
    const doubted = [...hidden.keys(), ...unsure].map(({ show }) => show);
    return { count: shows.length, doubted: new Set(doubted) };
  } finally {
    await pdf.close();
  }
}

/** For each glyph of the walk what pdf.js gave for it. */
function lettersOf(shows: readonly Show[], glyphs: readonly Glyph[]): Map<Glyph, FontGlyph> {
  const byOrder = new Map<number, Glyph[]>();
  for (const glyph of glyphs) {
    const same = byOrder.get(glyph.order);
    if (same) same.push(glyph);
    else byOrder.set(glyph.order, [glyph]);
  }
  const out = new Map<Glyph, FontGlyph>();
  for (const { order, letters, font } of shows) {
    if (font === 'failed') continue;
    const own = byOrder.get(order) ?? [];
    // The walk has no glyph for a letter whose place is no number: nobody judged it.
    if (own.length !== letters.length) throw new Unknown();
    own.forEach((glyph, i) => {
      out.set(glyph, letters[i] as FontGlyph);
    });
  }
  return out;
}

/** Tells of a letter whether pdf.js puts anything on the page for it. Only a no is certain. */
function painting(page: PDFPageProxy, OPS: Ops) {
  const quiet = new Set<unknown>([
    ...[OPS.dependency, OPS.save, OPS.restore, OPS.transform, OPS.setGState],
    ...[OPS.setCharWidth, OPS.setCharWidthAndBounds, OPS.setFillRGBColor, OPS.setStrokeRGBColor],
  ]);
  const { commonObjs } = page;
  const hasOutline = (font: Font, character: string | undefined): boolean => {
    const id = `${font.loadedName}_path_${character}`;
    if (!commonObjs.has(id)) return true;
    return ((commonObjs.get(id) as { path?: ArrayLike<number> } | null)?.path?.length ?? 1) > 0;
  };
  return ({ fontChar, accent, isInFont, operatorListId }: FontGlyph, font: Show['font']) => {
    if (typeof font !== 'object') return true;
    if (font.isType3Font) {
      const { fnArray = [], argsArray = [] } =
        font.charProcOperatorList?.get(operatorListId ?? '') ?? {};
      return Array.from(fnArray).some(
        (fn, i) =>
          !quiet.has(fn) &&
          !(fn === OPS.constructPath && (argsArray[i] as unknown[])[0] === OPS.endPath),
      );
    }
    // Written with a font of the machine.
    if (font.missingFile) return Boolean(fontChar?.trim() || accent);
    if (!isInFont) return false;
    return hasOutline(font, fontChar) || (accent ? hasOutline(font, accent.fontChar) : false);
  };
}
