// Where a letter of a font has ink, from the outline pdf.js fills when it draws the letter.
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { Box } from '../types.ts';
import {
  type FontGlyph,
  IDENTITY,
  type Matrix,
  matrixOf,
  multiply,
  type PageFont,
} from './glyphs.ts';

/** From the origin of a letter, one font size being 1, upwards positive. */
export interface Outline {
  /** Null: nothing is painted. */
  box: Box | null;
  /** How much of it has ink. */
  area: number;
}
/** Undefined when it is not known, or not in time. A glyph of a Type 3 font has operators of its own,
 * and what they paint lies in `box`; its area is known when they only fill paths. */
export type InkOf = (font: PageFont, glyph: FontGlyph, box?: Box | null) => Outline | undefined;

/** How many numbers follow each step of a path: to a point, a line, two kinds of curves, and its end. */
const STEPS = [2, 2, 6, 4, 0];
const NOTHING: Outline = { box: null, area: 0 };
/** How finely an outline is looked at, in pixels each way. */
const FINE = 32;

const known = new WeakMap<PageFont, Map<string, Outline | undefined>>();

/** The box around two. */
export const joined = (one: Box | null, two: Box | null): Box | null =>
  one && two
    ? {
        x0: Math.min(one.x0, two.x0),
        y0: Math.min(one.y0, two.y0),
        x1: Math.max(one.x1, two.x1),
        y1: Math.max(one.y1, two.y1),
      }
    : (one ?? two);

const movedBy = ({ box, area }: Outline, x: number, y: number): Outline => ({
  box: box && { x0: box.x0 + x, y0: box.y0 + y, x1: box.x1 + x, y1: box.y1 + y },
  area,
});

/** `isLate`: no more time may go into outlines that were not looked at before. */
export async function inkReader(
  { commonObjs }: PDFPageProxy,
  isLate: () => boolean,
): Promise<InkOf> {
  const { createCanvas, Path2D } = await import('@napi-rs/canvas');
  const { OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const context = createCanvas(FINE, FINE).getContext('2d');

  /** Of a box how much `fill` paints. */
  function measured({ x0, y0, x1, y1 }: Box, fill: () => void): Outline {
    const [width, height] = [x1 - x0, y1 - y0];
    if (!(width > 0 && height > 0)) return NOTHING;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, FINE, FINE);
    context.setTransform(FINE / width, 0, 0, FINE / height, 0, 0);
    context.translate(-x0, -y0);
    fill();
    const { data } = context.getImageData(0, 0, FINE, FINE);
    let ink = 0;
    for (let i = 3; i < data.length; i += 4) ink += data[i] ?? 0;
    const area = (ink / (255 * FINE * FINE)) * width * height;
    return area > 0 ? { box: { x0, y0, x1, y1 }, area } : NOTHING;
  }

  /** Undefined when the operators of the glyph do more than fill paths. */
  function drawnGlyph(font: PageFont, id: string, box: Box): Outline | undefined {
    const { fnArray, argsArray } = font.charProcOperatorList?.get(id) ?? {
      fnArray: [],
      argsArray: [],
    };
    const fills: { path: ArrayLike<number>; matrix: Matrix; how: 'nonzero' | 'evenodd' }[] = [];
    let matrix = matrixOf(font.fontMatrix) ?? IDENTITY;
    const saved: Matrix[] = [];
    for (let i = 0; i < fnArray.length; i++) {
      const [fn, args] = [fnArray[i], (argsArray[i] ?? []) as unknown[]];
      if (fn === OPS.save) saved.push(matrix);
      else if (fn === OPS.restore) matrix = saved.pop() ?? matrix;
      else if (fn === OPS.transform) matrix = multiply(matrix, matrixOf(args) ?? IDENTITY);
      else if (fn === OPS.constructPath && (args[0] === OPS.fill || args[0] === OPS.eoFill)) {
        const [path] = args[1] as [ArrayLike<number> | null];
        const how = args[0] === OPS.fill ? 'nonzero' : 'evenodd';
        if (path) fills.push({ path, matrix, how });
      } else if (fn !== OPS.setCharWidth && fn !== OPS.setCharWidthAndBounds) return undefined;
    }
    const outline = measured(box, () => {
      for (const { path, matrix: own, how } of fills) {
        context.save();
        context.transform(...own);
        trace(path);
        context.fill(how);
        context.restore();
      }
    });
    return { box, area: outline.area };
  }

  /** Follows a path as pdf.js keeps it: each step is a number, and its points follow. */
  function trace(path: ArrayLike<number>): void {
    const all = Array.from(path);
    context.beginPath();
    for (let i = 0; i < path.length; ) {
      const step = all[i++] ?? STEPS.length;
      const count = STEPS[step] ?? 0;
      const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = all.slice(i, i + count);
      if (step === 0) context.moveTo(a, b);
      else if (step === 1) context.lineTo(a, b);
      else if (step === 2) context.bezierCurveTo(a, b, c, d, e, f);
      else if (step === 3) context.quadraticCurveTo(a, b, c, d);
      else context.closePath();
      i += count;
    }
  }

  const ownOf = (font: PageFont) => {
    const own = known.get(font) ?? new Map<string, Outline | undefined>();
    known.set(font, own);
    return own;
  };

  function outlineOf(font: PageFont, character = ''): Outline | undefined {
    const own = ownOf(font);
    if (own.has(character)) return own.get(character);
    if (isLate()) return undefined;
    // An outline that pdf.js could not make is not there, and an empty one is. It is asked first:
    // the font takes the outline over.
    const isThere = commonObjs.has(`${font.loadedName}_path_${character}`);
    const path = font.getPathGenerator?.(commonObjs, character);
    let outline: Outline | undefined;
    if (path instanceof Path2D) {
      const [x0, y0, x1, y1] = path.computeTightBounds();
      outline = measured({ x0, y0, x1, y1 }, () => context.fill(path));
    }
    const answer = outline?.box || isThere ? outline : undefined;
    own.set(character, answer);
    return answer;
  }

  return (font, glyph, type3Box) => {
    if (type3Box !== undefined) {
      if (!type3Box) return NOTHING;
      const [own, id] = [ownOf(font), glyph.operatorListId ?? ''];
      if (!own.has(id)) {
        if (isLate()) return undefined;
        own.set(id, drawnGlyph(font, id, type3Box));
      }
      return own.get(id);
    }
    const { fontChar, accent, isInFont, isRotated, width = 0, vmetric } = glyph;
    const unit = Number(font.fontMatrix?.[0] ?? 0.001);
    let outline: Outline | undefined;
    if (font.missingFile) {
      if (!fontChar?.trim()) return NOTHING;
      const box = { x0: 0, y0: -0.2, x1: Math.max(width * unit, 0.1), y1: 0.75 };
      outline = { box, area: 0.2 * box.x1 };
    } else {
      // pdf.js paints nothing for it.
      if (!isInFont) return NOTHING;
      outline = outlineOf(font, fontChar);
      const mark = accent && outlineOf(font, accent.fontChar);
      if (mark) {
        const { box, area } = movedBy(mark, accent.offset?.x ?? 0, accent.offset?.y ?? 0);
        outline = outline && { box: joined(outline.box, box), area: outline.area + area };
      } else if (accent) return undefined;
    }
    if (!outline?.box || !font.vertical) return outline;
    // Its origin is above it and in its middle; a turned one stands around the same place.
    if (isRotated) return { box: { x0: -1.5, y0: -2, x1: 1.5, y1: 1 }, area: outline.area };
    return movedBy(outline, -Number(vmetric?.[1] ?? 0) * unit, -Number(vmetric?.[2] ?? 0) * unit);
  };
}
