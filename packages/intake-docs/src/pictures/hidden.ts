// Whether the drawing of a page of a PDF shows text that a person may not see (Q40.715). Which text
// that is, the code tells that reading uses (D8, pdf/visible.ts). The page is then drawn once more
// without that text, and any pixel that differs is a trace of it.
//
// Two documents are open for it. Drawing decodes pictures as a browser does and has no pixels of them
// to look at, so what hides is told by one that was opened as for reading.
import { Buffer } from 'node:buffer';
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { DocLimits } from '../limits.ts';
import {
  type Glyph,
  IDENTITY,
  type Matrix,
  matrixOf,
  multiply,
  type OperatorList,
  type PageFont,
  walk,
} from '../pdf/glyphs.ts';
import { openPdf } from '../pdf/open.ts';
import { fontOf, walkPage } from '../pdf/runs.ts';
import { hiddenGlyphs, plainForm } from '../pdf/visible.ts';
import type { DrawnCuts } from '../types.ts';
import { type Canvas, release } from './canvas.ts';
import { likeABrowser } from './pdf-pictures.ts';
import { type Ink, type Letter, shownOn, Untold } from './shown.ts';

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

/** `unknown` also when `isLate` says so, and whatever goes wrong: no page fails because of it. */
export async function hiddenText(
  drawing: FirstDrawing,
  isLate: () => boolean,
): Promise<HiddenText> {
  const inTime = () => {
    if (isLate()) throw new Untold();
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
  unicode?: string;
  /** How far it goes on, in thousandths of the size of the font. */
  width?: number;
  /** In a line from top to bottom: where its origin is. */
  vmetric?: ArrayLike<number> | null;
  isRotated?: boolean;
  accent?: { fontChar?: string; offset?: { x: number; y: number } } | null;
  isInFont?: boolean;
  operatorListId?: string;
}
type Font = PageFont & { loadedName?: string; missingFile?: boolean };

/** No outline is drawn thinner than twice this, in points. */
const HAIRLINE = 0.1;

/** An operator that shows text. */
interface Show {
  /** Its place among all operators. */
  order: number;
  /** Each with its place in what is shown. */
  letters: { letter: FontGlyph; at: number }[];
  font: Font | 'failed' | undefined;
  way: Letter['way'];
  outline: number;
}

/** The operators that show text, in their order, each with the font that is set there and how it lies
 * on the page. Where, the walk tells. */
function showsIn({ fnArray, argsArray }: OperatorList, page: PDFPageProxy, OPS: Ops): Show[] {
  const shows: Show[] = [];
  const begin = () => ({
    font: undefined as Show['font'],
    ...{ size: 0, scale: 1, lineWidth: 1, mode: 0 },
    ctm: page.getViewport({ scale: 1 }).transform as Matrix,
    text: IDENTITY,
  });
  let s = begin();
  let saved: (typeof s)[] = [];
  const setFont = (id: unknown, size: unknown) => {
    s.font = typeof id === 'string' ? fontOf(page, id) : undefined;
    s.size = Number(size);
  };
  const turn = (matrix: unknown) => {
    s.ctm = multiply(s.ctm, matrixOf(matrix) ?? IDENTITY);
  };
  for (let i = 0; i < fnArray.length; i++) {
    const a = (argsArray[i] ?? []) as ArrayLike<unknown>;
    switch (fnArray[i]) {
      case OPS.save:
      case OPS.beginGroup:
        saved.push(s);
        s = { ...s };
        break;
      case OPS.paintFormXObjectBegin:
        saved.push(s);
        s = { ...s };
        turn(a[0]);
        break;
      case OPS.restore:
      case OPS.paintFormXObjectEnd:
      case OPS.endGroup:
        s = saved.pop() ?? s;
        break;
      case OPS.beginAnnotation:
        s = begin();
        saved = [];
        turn(a[2]);
        turn(a[3]);
        break;
      case OPS.transform:
        turn(a);
        break;
      case OPS.setFont:
        setFont(a[0], a[1]);
        break;
      case OPS.setGState:
        for (const [key, value] of (a[0] ?? []) as [string, unknown][]) {
          if (key === 'Font') setFont(...(value as [unknown, unknown]));
          else if (key === 'LW') s.lineWidth = Number(value);
        }
        break;
      case OPS.setLineWidth:
        s.lineWidth = Number(a[0]);
        break;
      case OPS.setHScale:
        s.scale = Number(a[0]) / 100;
        break;
      case OPS.setTextRenderingMode:
        s.mode = Number(a[0]);
        break;
      case OPS.beginText:
        s.text = IDENTITY;
        break;
      case OPS.setTextMatrix:
        s.text = matrixOf(a[0]) ?? matrixOf(a) ?? s.text;
        break;
      case OPS.showText: {
        const letters = (Array.isArray(a[0]) ? (a[0] as unknown[]) : []).flatMap((item, at) =>
          typeof item === 'object' && item !== null ? [{ letter: item as FontGlyph, at }] : [],
        );
        const [right, up] = [s.size * s.scale, s.size];
        const m = multiply(s.ctm, s.text);
        const way = [m[0] * right, m[1] * right, m[2] * up, m[3] * up] as const;
        const { ctm, lineWidth, font } = s;
        const thick = Math.max(Math.hypot(ctm[0], ctm[1]), Math.hypot(ctm[2], ctm[3]));
        const outline =
          s.mode % 4 === 1 || s.mode % 4 === 2 ? Math.max((lineWidth / 2) * thick, HAIRLINE) : 0;
        shows.push({ order: i, letters, font, way, outline });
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
      letters.some(({ letter: { operatorListId = '' } }) => {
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
  if (typeof pdf === 'string') throw new Untold();
  try {
    const page = await pdf.document.getPage(number);
    const { operators, drawn, pixels } = await walkPage(pdf.document, page);
    const { glyphs, pictures, lost } = drawn;
    const isUnread = pictures.some(
      (picture) => picture.kind !== 'flat' && !pixels.get(picture)?.data,
    );
    if (lost || isUnread) throw new Untold();

    const shows = showsIn(operators, page, OPS);
    const letterOf = lettersOf(shows, glyphs, page, OPS);
    // The numbers that a drawing counts by.
    const numbers = new Map(shows.map(({ order }, i) => [order, i]));
    for (const glyph of glyphs) glyph.show = numbers.get(glyph.order) as number;
    // A letter can say that it is a blank and be drawn all the same.
    const isBlank = (glyph: Glyph): boolean => !glyph.text.trim() && !letterOf.get(glyph)?.ink;
    // One that also cuts what follows it (modes 4 to 7) leaves too much open.
    if (glyphs.some((glyph) => glyph.mode >= 4 && !glyph.text.trim() && !isBlank(glyph))) {
      throw new Untold();
    }
    const looked = glyphs.filter((glyph) => !isBlank(glyph) && plainForm(glyph) === null);
    const letters = looked.map((glyph) => letterOf.get(glyph) as Letter);
    const { shapes } = drawn;
    const isBounded =
      staysWithin(operators, OPS) &&
      letters.every(({ outline, isLoose }) => outline === 0 && !isLoose);
    const isShown = await shownOn(page, letters, { shapes, pictures, isBounded }, isLate);
    const { hidden, unsure, dense, undrawn } = await hiddenGlyphs(page, drawn, pixels, {
      ...{ isLate, isSkipped: isBlank, isShown },
    });
    if (dense || undrawn) throw new Untold();
    const doubted = [...hidden.keys(), ...unsure].map(({ show }) => show);
    return { count: shows.length, doubted: new Set(doubted) };
  } finally {
    await pdf.close();
  }
}

/** For each glyph of the walk what pdf.js gave for it, and where its ink can be. */
function lettersOf(
  shows: readonly Show[],
  glyphs: readonly Glyph[],
  page: PDFPageProxy,
  OPS: Ops,
): Map<Glyph, Letter> {
  const inkOf = inks(page, OPS);
  const byOrder = new Map<number, Glyph[]>();
  for (const glyph of glyphs) {
    const same = byOrder.get(glyph.order);
    if (same) same.push(glyph);
    else byOrder.set(glyph.order, [glyph]);
  }
  const out = new Map<Glyph, Letter>();
  for (const { order, letters, font, way, outline } of shows) {
    if (font === 'failed') continue;
    const own = byOrder.get(order) ?? [];
    // The walk has no glyph for a letter whose place is no number: nobody judged it.
    if (own.length !== letters.length) throw new Untold();
    const isType3 = font?.isType3Font === true;
    own.forEach((glyph, i) => {
      const { letter, at } = letters[i] as Show['letters'][number];
      const { fontChar, operatorListId, accent, unicode } = letter;
      const names = [font?.loadedName, fontChar, operatorListId, accent?.fontChar, unicode];
      const look = JSON.stringify([...names, outline > 0]);
      // pdf.js paints a glyph of a Type 3 font whatever the mode, and it cuts nothing.
      const cuts = glyph.mode >= 4 && !isType3;
      const isLoose = isType3 && strokesIn(font, operatorListId, OPS);
      out.set(glyph, { glyph, way, outline, ink: inkOf(letter, font), isLoose, look, at, cuts });
    });
  }
  return out;
}

const strokesOf = (OPS: Ops) =>
  new Set<unknown>([
    ...[OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke],
    ...[OPS.closeFillStroke, OPS.closeEOFillStroke],
  ]);

function strokesIn(font: Font, id: string | undefined, OPS: Ops): boolean {
  const { fnArray = [], argsArray = [] } = font.charProcOperatorList?.get(id ?? '') ?? {};
  const strokes = strokesOf(OPS);
  return Array.from(fnArray).some(
    (fn, i) => fn === OPS.constructPath && strokes.has((argsArray[i] as unknown[])[0]),
  );
}

/** Whether all that the page paints beside its text stays within the boxes that the walk has for it:
 * the corners of an outline reach further out, unless they are square. */
function staysWithin({ fnArray, argsArray }: OperatorList, OPS: Ops): boolean {
  const strokes = strokesOf(OPS);
  const plain = new Set<unknown>([OPS.fill, OPS.eoFill, OPS.endPath]);
  const unknown = new Set<unknown>([
    ...[OPS.rawFillPath, OPS.paintImageMaskXObjectGroup, OPS.paintInlineImageXObjectGroup],
    ...[OPS.paintImageXObjectRepeat, OPS.paintImageMaskXObjectRepeat],
  ]);
  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i];
    const a = (argsArray[i] ?? []) as ArrayLike<unknown>;
    if (unknown.has(fn)) return false;
    if (fn === OPS.transform || fn === OPS.paintFormXObjectBegin) {
      // Slanted, a square corner is none any more.
      const m = matrixOf(fn === OPS.transform ? a : a[0]) ?? IDENTITY;
      if (Math.abs(m[0] * m[2] + m[1] * m[3]) > 1e-6 * Math.abs(m[0] * m[3] - m[1] * m[2])) {
        return false;
      }
    }
    if (fn !== OPS.constructPath || plain.has(a[0])) continue;
    if (!strokes.has(a[0]) || !isSquare((a[1] as unknown[] | undefined)?.[0])) return false;
  }
  return true;
}

/** Whether a path has only one line, or only level and upright ones. */
function isSquare(path: unknown): boolean {
  const from = path as ArrayLike<number> | null | undefined;
  if (typeof from?.length !== 'number') return false;
  if (from.length === 6 && from[0] === 0 && from[3] === 1) return true;
  let [x, y, first] = [0, 0, [0, 0]];
  for (let i = 0; i < from.length; ) {
    const step = from[i++];
    if (step === 0 || step === 1) {
      const [toX, toY] = [Number(from[i]), Number(from[i + 1])];
      i += 2;
      if (step === 0) first = [toX, toY];
      else if (toX !== x && toY !== y) return false;
      [x, y] = [toX, toY];
    } else if (step === 4) {
      if (first[0] !== x && first[1] !== y) return false;
      [x, y] = first as [number, number];
    } else return false;
  }
  return true;
}

const EVERYWHERE: Ink = { x0: -Infinity, y0: -Infinity, x1: Infinity, y1: Infinity };
const around = (one: Ink | null, two: Ink | null): Ink | null =>
  one && two
    ? {
        x0: Math.min(one.x0, two.x0),
        y0: Math.min(one.y0, two.y0),
        x1: Math.max(one.x1, two.x1),
        y1: Math.max(one.y1, two.y1),
      }
    : (one ?? two);

/** Tells of a letter where pdf.js can put anything on the page for it. Only a null, that it paints
 * nothing, is certain; the rest a drawing has to bear out (`shownOn`). */
function inks(page: PDFPageProxy, OPS: Ops) {
  const quiet = new Set<unknown>([
    ...[OPS.dependency, OPS.save, OPS.restore, OPS.transform, OPS.setGState],
    ...[OPS.setCharWidth, OPS.setCharWidthAndBounds, OPS.setFillRGBColor, OPS.setStrokeRGBColor],
  ]);
  const { commonObjs } = page;
  const outlines = new Map<string, Ink | null>();
  const outlineOf = (font: Font, character: string | undefined): Ink | null => {
    const id = `${font.loadedName}_path_${character}`;
    let ink = outlines.get(id);
    if (ink === undefined) {
      const { path } = (commonObjs.has(id) ? commonObjs.get(id) : null) ?? {};
      ink = path ? aroundPath(path as ArrayLike<number>) : EVERYWHERE;
      outlines.set(id, ink);
    }
    return ink;
  };
  const procs = new Map<OperatorList, Ink | null>();
  const procOf = (font: Font, list: OperatorList): Ink | null => {
    let ink = procs.get(list);
    if (ink === undefined) {
      const { fnArray, argsArray } = list;
      const isPainted = Array.from(fnArray).some(
        (fn, i) =>
          !quiet.has(fn) &&
          !(fn === OPS.constructPath && (argsArray[i] as unknown[])[0] === OPS.endPath),
      );
      ink = isPainted ? aroundProc(font, list, OPS) : null;
      procs.set(list, ink);
    }
    return ink;
  };
  return (letter: FontGlyph, font: Show['font']): Ink | null => {
    if (typeof font !== 'object') return EVERYWHERE;
    if (font.isType3Font) {
      const list = font.charProcOperatorList?.get(letter.operatorListId ?? '');
      return list ? procOf(font, list) : null;
    }
    const { fontChar, accent, isInFont, isRotated, width = 0, vmetric } = letter;
    let ink: Ink | null;
    // Written with a font of the machine, whose letters stay near their place.
    if (font.missingFile) {
      if (!fontChar?.trim() && !accent) return null;
      ink = { x0: -0.5, y0: -0.5, x1: Math.max(1, width / 1000) + 0.5, y1: 1.5 };
    } else {
      if (!isInFont) return null;
      ink = outlineOf(font, fontChar);
      const other = accent ? outlineOf(font, accent.fontChar) : null;
      const { x, y } = accent?.offset ?? { x: 0, y: 0 };
      ink = around(ink, other && movedBy(other, x, y));
    }
    if (!ink || !font.vertical) return ink;
    // Its origin is above it and in its middle; a turned one stands around the same place.
    if (isRotated) return { x0: -1.5, y0: -2, x1: 1.5, y1: 1 };
    const unit = Math.abs(Number(font.fontMatrix?.[0] ?? 0.001)) || 0.001;
    return movedBy(ink, -Number(vmetric?.[1] ?? 0) * unit, -Number(vmetric?.[2] ?? 0) * unit);
  };
}

const movedBy = ({ x0, y0, x1, y1 }: Ink, x: number, y: number): Ink => ({
  ...{ x0: x0 + x, y0: y0 + y },
  ...{ x1: x1 + x, y1: y1 + y },
});

/** How many numbers follow each step of an outline of pdf.js: to a point, a line, a curve with two
 * points beside it, one with one, and closed. */
const STEPS = [2, 2, 6, 4, 0];

/** Null for one without a line. */
function aroundPath(path: ArrayLike<number>): Ink | null {
  let ink: Ink | null = null;
  for (let i = 0; i < path.length; ) {
    const numbers = STEPS[path[i++] as number];
    if (numbers === undefined) return EVERYWHERE;
    for (const end = i + numbers; i < end; i += 2) {
      const [x, y] = [Number(path[i]), Number(path[i + 1])];
      ink = around(ink, { x0: x, y0: y, x1: x, y1: y });
    }
  }
  return ink;
}

/** Around all that a glyph of a Type 3 font paints, for a font size of 1. */
function aroundProc(font: Font, list: OperatorList, OPS: Ops): Ink {
  const base: Matrix = matrixOf(font.fontMatrix) ?? [0.001, 0, 0, 0.001, 0, 0];
  const how = { OPS, base, page: EVERYWHERE, fontOf: () => undefined, layerOn: () => true };
  const { ink, shapes } = walk(list, how);
  return shapes.reduce((all, { box }) => around(all, box), ink) ?? EVERYWHERE;
}
