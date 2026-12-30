// A page of a PDF drawn whole, without some of its letters, or with nothing but some of them.
//
// It relies on how pdf.js draws: `render` asks `operationsFilter` for each operator of the page just
// before it takes the operator and its values from the list, so both can be others for that moment. A
// letter without a character paints nothing, and those behind it on its line stay where they are,
// since how far it goes on is its `width`. The list `render` draws and that of `getOperatorList` have
// the same operators of text; those of pictures it may join.
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { Box } from '../types.ts';
import { type Drawn, type FontGlyph, type Glyph, meet } from './glyphs.ts';

type Ops = typeof import('pdfjs-dist/legacy/build/pdf.mjs')['OPS'];

/** Thrown when it cannot be told which text of a page is seen, or not in time. */
export class Unsettled extends Error {}

/** Pixels of a drawing, four bytes each, and what they show of the page. */
export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}
export interface View {
  /** Pixels a point. */
  scale: number;
  /** The first pixel of the part that is drawn, and how many there are. */
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A page is drawn at two pixels a point, small letters larger, and a very large part smaller. */
const SCALE = 2;
const MAX_SCALE = 4;
const LETTER = 12;
const MAX_DRAWN = 4_000_000;
const MAX_SIDE = 16_000;

/** At how many pixels a point, one at most, a whole page can be drawn. */
export function wholeScale(width: number, height: number): number {
  return Math.min(1, Math.sqrt(MAX_DRAWN / (width * height)), MAX_SIDE / Math.max(width, height));
}

/** The part of the page around `box`, on which the smallest letter has the size `small`. */
export function viewOf(page: PDFPageProxy, small: number, box: Box): View {
  const { width, height } = page.getViewport({ scale: 1 });
  const { x0, y0, x1, y1 } = meet(box, { x0: 0, y0: 0, x1: width, y1: height });
  const [across, down] = [Math.max(1, x1 - x0), Math.max(1, y1 - y0)];
  const scale = Math.min(
    Math.max(SCALE, Math.min(MAX_SCALE, LETTER / small)),
    Math.sqrt(MAX_DRAWN / (across * down)),
    MAX_SIDE / Math.max(across, down),
  );
  const [x, y] = [Math.floor(x0 * scale), Math.floor(y0 * scale)];
  return {
    ...{ scale, x, y },
    width: Math.max(1, Math.ceil(x1 * scale) - x),
    height: Math.max(1, Math.ceil(y1 * scale) - y),
  };
}

/** Of these letters pdf.js paints nothing. */
const blankOf = (letter: FontGlyph): FontGlyph => ({
  ...letter,
  ...{ fontChar: '', unicode: '', accent: null, isInFont: false, operatorListId: '' },
});

/** The places of glyphs in what their operators show, by the number of the operator. */
function placesOf(glyphs: Iterable<Glyph>): Map<number, Set<number>> {
  const places = new Map<number, Set<number>>();
  for (const { show, at } of glyphs) {
    const same = places.get(show);
    if (same) same.add(at);
    else places.set(show, new Set([at]));
  }
  return places;
}

/** What is done with an operator: left out, or drawn with other values, or as another. */
type Instead = false | true | { fn?: number; args: unknown[] };

/** What the walk over the operators found of text. */
export type Texts = Pick<Drawn, 'glyphs' | 'shows' | 'ends' | 'cutAt'>;

export class Drawer {
  readonly #page: PDFPageProxy;
  readonly #drawn: Texts;
  readonly #view: View;
  readonly #isLate: () => boolean;

  constructor(page: PDFPageProxy, drawn: Texts, view: View, isLate: () => boolean) {
    this.#page = page;
    this.#drawn = drawn;
    this.#view = view;
    this.#isLate = isLate;
  }

  /** The page on white paper without these letters. `onlyCut`: letters that also cut do nothing but that.
   * `uncut`: without all letters that cut of the text with this number, so that it cuts nothing. */
  async without(
    glyphs: readonly Glyph[],
    { onlyCut = false, uncut }: { onlyCut?: boolean; uncut?: number } = {},
  ): Promise<Pixels> {
    const { OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const { cutAt, glyphs: all } = this.#drawn;
    const places = placesOf(
      uncut === undefined ? glyphs : [...glyphs, ...all.filter(({ cuts }) => cuts === uncut)],
    );
    let [shows, ends] = [0, 0];
    const drawing = await this.#draw('#ffffff', (fn, args) => {
      if (fn === OPS.endText) {
        const text = ends++;
        // pdf.js cuts everything away behind letters that have no outline, and they cut nothing.
        return cutAt.has(text) && text !== uncut;
      }
      if (fn === OPS.setTextRenderingMode && onlyCut && Number(args[0]) > 3) return { args: [7] };
      if (fn !== OPS.showText) return true;
      const blank = places.get(shows++);
      return blank ? { args: [shown(args[0], (at) => !blank.has(at))] } : true;
    });
    if (shows !== this.#drawn.shows || ends !== this.#drawn.ends) throw new Unsettled();
    return drawing;
  }

  /** Only these letters, on nothing: whole, as if nothing cut or covered them or shone through. */
  async alone(glyphs: Iterable<Glyph>): Promise<Pixels> {
    const { OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const places = placesOf(glyphs);
    const kept = keptAlone(OPS);
    let shows = 0;
    return this.#draw('rgba(0, 0, 0, 0)', (fn, args) => {
      if (fn === OPS.showText) {
        const own = places.get(shows++);
        return { args: [shown(args[0], (at) => own?.has(at) ?? false)] };
      }
      return kept.get(fn)?.(args) ?? false;
    });
  }

  async #draw(
    background: string,
    instead: (fn: number, args: unknown[]) => Instead,
  ): Promise<Pixels> {
    const { createCanvas } = await import('@napi-rs/canvas');
    const { scale, x, y, width, height } = this.#view;
    const canvas = createCanvas(width, height);
    const context = canvas.getContext('2d');
    // pdf.js keeps the list for the next drawing, so what was changed in it is put back.
    const before: (() => void)[] = [];
    let stopped = false;
    try {
      const task = this.#page.render({
        canvas: null,
        canvasContext: context as unknown as CanvasRenderingContext2D,
        viewport: this.#page.getViewport({ scale, offsetX: -x, offsetY: -y }),
        background,
        operationsFilter: (index, { fnArray, argsArray }) => {
          const [fn, args] = [fnArray[index] as number, argsArray[index]];
          const other = instead(fn, (args ?? []) as unknown[]);
          if (typeof other === 'boolean') return other;
          before.push(() => {
            fnArray[index] = fn;
            argsArray[index] = args;
          });
          fnArray[index] = other.fn ?? fn;
          argsArray[index] = other.args;
          return true;
        },
      });
      // pdf.js asks after every few milliseconds of drawing.
      task.onContinue = (goOn: () => void) => {
        stopped = this.#isLate();
        if (stopped) task.cancel();
        else goOn();
      };
      await task.promise;
      return { data: context.getImageData(0, 0, width, height).data, width, height };
    } catch (error) {
      throw stopped ? new Unsettled() : error;
    } finally {
      for (const putBack of before) putBack();
      // Gives its memory back now, not when it is collected.
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}

const shown = (items: unknown, isKept: (at: number) => boolean): unknown[] =>
  (Array.isArray(items) ? items : []).map((item, at) =>
    typeof item !== 'object' || item === null || isKept(at) ? item : blankOf(item as FontGlyph),
  );

/** What `alone` keeps beside the text, and how: where text stands and in which font, colour and width of
 * line. The rest paints, cuts, or lets something through. */
function keptAlone(OPS: Ops): Map<number, (args: unknown[]) => Instead> {
  const own = [
    ...[OPS.dependency, OPS.save, OPS.restore, OPS.transform, OPS.paintFormXObjectEnd],
    ...[OPS.beginText, OPS.setCharSpacing, OPS.setWordSpacing, OPS.setHScale, OPS.setLeading],
    ...[OPS.setFont, OPS.setTextRise, OPS.moveText, OPS.setLeadingMoveText, OPS.setTextMatrix],
    ...[OPS.nextLine, OPS.setLineWidth, OPS.setLineCap, OPS.setLineJoin, OPS.setMiterLimit],
    ...[OPS.setDash, OPS.setFillRGBColor, OPS.setStrokeRGBColor, OPS.setFillColorN],
    ...[OPS.setStrokeColorN, OPS.endAnnotation],
  ];
  const states = new Set<unknown>(['LW', 'LC', 'LJ', 'ML', 'D', 'Font']);
  return new Map<number, (args: unknown[]) => Instead>([
    ...own.map((fn) => [fn, () => true] as const),
    [
      OPS.setGState,
      ([all]) => ({ args: [(all as unknown[][]).filter(([key]) => states.has(key))] }),
    ],
    // Letters that only cut are filled, to say where they are.
    [OPS.setTextRenderingMode, ([mode]) => ({ args: [Number(mode) === 7 ? 0 : Number(mode) & 3] })],
    // Without their boxes, which cut.
    [OPS.paintFormXObjectBegin, ([matrix]) => ({ args: [matrix, null] })],
    [OPS.beginAnnotation, ([id, , ...rest]) => ({ args: [id, null, ...rest] })],
    // The form in a group sets the matrix of the group itself.
    [OPS.beginGroup, () => ({ fn: OPS.save, args: [] })],
    [OPS.endGroup, () => ({ fn: OPS.restore, args: [] })],
  ]);
}
