// Whether the drawing of a page of a PDF shows text that a person may not see (Q40.715). Which text
// that is, the code tells that reading uses (D8, pdf/visible.ts). The page is then drawn once more
// without that text, and any pixel that differs is a trace of it: also of a letter that a person can
// make out less than half of, which is hidden for reading and yet in the picture.
//
// Two documents are open for it. Drawing decodes pictures as a browser does and has no pixels of them
// to look at, so what hides is told by one that was opened as for reading.
import { Buffer } from 'node:buffer';
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { DocLimits } from '../limits.ts';
import type { FontGlyph, OperatorList, PageFont } from '../pdf/glyphs.ts';
import { openPdf } from '../pdf/open.ts';
import { brokenWords, fontOf, walkPage } from '../pdf/runs.ts';
import { hiddenGlyphs, type OwnFile } from '../pdf/visible.ts';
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

/** Thrown when it cannot be told. */
class Untold extends Error {}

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
    const shows = operators ? count(operators, OPS.showText) : 0;
    if (operators && hasInnerText(operators, page, OPS)) return 'unknown';
    // A scan without a text layer: nothing has to be decoded once more.
    if (shows === 0) return 'none';

    const { doubted, isBroken } = await textsToDoubt(drawing, shows, isLate);
    if (doubted.size === 0) return 'none';
    inTime();
    let number = 0;
    const isKept: Filter = (index, { fnArray }) =>
      fnArray[index] !== OPS.showText || !doubted.has(number++);
    const without = await drawing.again(isKept, isLate);
    try {
      if (!isSame(drawing.canvas, without, inTime)) return 'some';
      // The picture shows what is left of a word as if it were the whole.
      return isBroken ? 'unknown' : 'none';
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

const count = ({ fnArray }: OperatorList, fn: number): number =>
  Array.from(fnArray).filter((one) => one === fn).length;

/** Text that the walk does not reach, because pdf.js draws it as a part of something else: inside of
 * a pattern, or of a glyph of a Type 3 font. */
function hasInnerText(operators: OperatorList, page: PDFPageProxy, OPS: Ops): boolean {
  // One pattern can stand in many others.
  const seen = new Set<OperatorList>();
  const isNew = (list: OperatorList): boolean => !seen.has(list) && seen.add(list) !== null;
  const isInside = ({ fnArray, argsArray }: OperatorList, isTop = false): boolean => {
    for (let i = 0; i < fnArray.length; i++) {
      const fn = fnArray[i];
      if (fn === OPS.showText && !isTop) return true;
      if (fn !== OPS.setFillColorN && fn !== OPS.setStrokeColorN) continue;
      const [kind, , inner] = argsArray[i] as [unknown, unknown, OperatorList | undefined];
      if (kind === 'TilingPattern' && inner && isNew(inner) && isInside(inner)) return true;
    }
    return false;
  };
  return isInside(operators, true) || glyphsOf(operators, page, OPS).some((list) => isInside(list));
}

/** The operators of the glyphs of Type 3 fonts that are shown. Which font each is of is not asked: of
 * two fonts with a glyph of one name it can be one too many. */
function glyphsOf(
  { fnArray, argsArray }: OperatorList,
  page: PDFPageProxy,
  OPS: Ops,
): OperatorList[] {
  const fonts = new Set<PageFont>();
  const names = new Set<string>();
  const setFont = (id: unknown) => {
    const font = typeof id === 'string' ? fontOf(page, id) : undefined;
    if (typeof font === 'object' && font.isType3Font) fonts.add(font);
  };
  for (let i = 0; i < fnArray.length; i++) {
    const [first] = (argsArray[i] ?? []) as unknown[];
    if (fnArray[i] === OPS.setFont) setFont(first);
    else if (fnArray[i] === OPS.setGState) {
      for (const [key, value] of (first ?? []) as [string, unknown][]) {
        if (key === 'Font') setFont((value as unknown[])[0]);
      }
    } else if (fnArray[i] === OPS.showText && Array.isArray(first)) {
      for (const glyph of first as (FontGlyph | number | null)[]) {
        if (typeof glyph === 'object' && glyph?.operatorListId) names.add(glyph.operatorListId);
      }
    }
  }
  return [...fonts].flatMap((font) =>
    [...names].flatMap((name) => font.charProcOperatorList?.get(name) ?? []),
  );
}

/** The texts, by their numbers, in which a letter stands that is hidden or perhaps so; and whether one
 * of them is missing in a word of which the rest is seen. `shows`: how many texts the drawing has. */
async function textsToDoubt(
  { bytes, number, limits }: FirstDrawing,
  shows: number,
  isLate: () => boolean,
): Promise<{ doubted: ReadonlySet<number>; isBroken: boolean }> {
  // From here on pictures are decoded to pixels: in one process pdf.js asks for the browser's decoder
  // whichever way the document was opened, once it had one.
  likeABrowser(false);
  const pdf = await openPdf(bytes, limits);
  if (typeof pdf === 'string') throw new Untold();
  try {
    const page = await pdf.document.getPage(number);
    const { drawn, pixels } = await walkPage(pdf.document, page, isLate);
    const isUnread = drawn.pictures.some(
      (picture) => picture.kind !== 'flat' && !pixels.get(picture)?.data,
    );
    if (drawn.shows !== shows || drawn.lost || drawn.unplaced || isUnread) throw new Untold();

    const file = { ...pdf, withFresh: pdf.withFresh.bind(pdf, number) as OwnFile['withFresh'] };
    const { hidden, unsure, doubt } = await hiddenGlyphs(page, drawn, pixels, isLate, file, true);
    if (doubt !== null) throw new Untold();
    const words = drawn.glyphs.filter(({ text }) => text.trim());
    return {
      doubted: new Set([...hidden.keys(), ...unsure].map(({ show }) => show)),
      isBroken: brokenWords(words, hidden, unsure).length > 0,
    };
  } finally {
    await pdf.close();
  }
}
