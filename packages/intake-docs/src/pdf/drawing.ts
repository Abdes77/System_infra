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
import { Smaller } from './smaller.ts';

type Ops = typeof import('pdfjs-dist/legacy/build/pdf.mjs')['OPS'];

/** Why all text of a page is doubtful. It is told with the page and says nothing of what is on it. */
export const DOUBTS = Object.freeze({
  late: 'page too dense to check for hidden text',
  heaped: 'too many letters over each other to tell which are seen',
  undrawn: 'the page cannot be drawn to check for hidden text',
  open: 'it cannot be told whether all letters of the page are seen',
  large: 'the pictures of the page are too large to check for hidden text',
});

/** Thrown when it cannot be told which text of a page is seen, or not in time; says why. */
export class Unsettled extends Error {
  constructor(why: keyof typeof DOUBTS = 'open') {
    super(DOUBTS[why]);
  }
}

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
/** The same for a finer drawing. */
const MAX_FINE_SCALE = 16;
const FINE_LETTER = 48;
export const MAX_DRAWN = 4_000_000;
const MAX_SIDE = 16_000;
/** pdf.js makes a canvas of a stencil as large as it is drawn, however little of it is in the view. */
const MAX_STENCIL = 16_000_000;

/** At how many pixels a point, one at most, a whole page can be drawn. */
export function wholeScale(width: number, height: number): number {
  return Math.min(1, Math.sqrt(MAX_DRAWN / (width * height)), MAX_SIDE / Math.max(width, height));
}

/** How many pixels a point has where the smallest letter has the size `small`. */
export const scaleFor = (small: number, isFine: boolean): number =>
  isFine
    ? Math.max(SCALE, Math.min(MAX_FINE_SCALE, FINE_LETTER / small))
    : Math.max(SCALE, Math.min(MAX_SCALE, LETTER / small));

/** The part of the page around `box`, at so many pixels a point or, when it is large, fewer. */
export function viewOf(page: PDFPageProxy, wanted: number, box: Box): View {
  const { width, height } = page.getViewport({ scale: 1 });
  const { x0, y0, x1, y1 } = meet(box, { x0: 0, y0: 0, x1: width, y1: height });
  const [across, down] = [Math.max(1, x1 - x0), Math.max(1, y1 - y0)];
  const scale = Math.min(
    wanted,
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

/** What the walk over the operators found of text, and of pictures. */
export type Texts = Pick<
  Drawn,
  'glyphs' | 'pictures' | 'places' | 'shows' | 'ends' | 'cutAt' | 'thin'
>;

export class Drawer {
  readonly #page: PDFPageProxy;
  readonly #drawn: Texts;
  readonly #view: View;
  readonly #isLate: () => boolean;
  readonly #smaller: Smaller;

  constructor(page: PDFPageProxy, drawn: Texts, view: View, isLate: () => boolean) {
    this.#page = page;
    this.#drawn = drawn;
    this.#view = view;
    this.#isLate = isLate;
    this.#smaller = new Smaller(page, drawn.places, view.scale);
    for (const { kind, matrix } of drawn.pictures) {
      const [a, b, c, d] = matrix;
      // It is as large as the upright box around it.
      const size = (Math.abs(a) + Math.abs(c)) * (Math.abs(b) + Math.abs(d)) * view.scale ** 2;
      if (kind === 'stencil' && size > MAX_STENCIL) throw new Unsettled('large');
    }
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
    const { OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const { scale, x, y, width, height } = this.#view;
    // The pixels of a drawing that is no longer used are given back only when the event loop turns,
    // which awaiting alone does not make it do.
    await new Promise((go) => setImmediate(go));
    const canvas = createCanvas(width, height);
    const context = canvas.getContext('2d');
    // pdf.js keeps the list for the next drawing, so what was changed in it is put back.
    const before: (() => void)[] = [];
    // One pixel wide is what pdf.js draws for a line without a width.
    let [widths, pictures] = [0, 0];
    const widened = (width: unknown) => (this.#drawn.thin.has(widths++) ? 0 : width);
    let stopped = false;
    try {
      const task = this.#page.render({
        canvas: null,
        canvasContext: context as unknown as CanvasRenderingContext2D,
        viewport: this.#page.getViewport({ scale, offsetX: -x, offsetY: -y }),
        background,
        operationsFilter: (index, { fnArray, argsArray }) => {
          const [fn, args] = [fnArray[index] as number, argsArray[index]];
          let own = (args ?? []) as unknown[];
          if (fn === OPS.setLineWidth) own = [widened(own[0])];
          else if (fn === OPS.setGState)
            own = [
              ((own[0] ?? []) as [string, unknown][]).map(([key, value]) =>
                key === 'LW' ? [key, widened(value)] : [key, value],
              ),
            ];
          let other = instead(fn, own);
          const isPicture = fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject;
          // The size of each must be known: none is made smaller than it is drawn.
          if (isPicture && ++pictures > this.#drawn.places.length) throw new Unsettled();
          const picture = other === true && isPicture ? this.#smaller.of(own[0]) : null;
          if (picture === 'large') throw new Unsettled('large');
          if (picture) other = { fn: OPS.paintInlineImageXObject, args: [picture] };
          if (other === false || (other === true && own === args)) return other;
          if (other === true) other = { args: own };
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
      throw stopped ? new Unsettled('late') : error;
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
 * line. The rest paints, cuts, or lets something through. Without dashes: outlines are whole. */
function keptAlone(OPS: Ops): Map<number, (args: unknown[]) => Instead> {
  const own = [
    ...[OPS.dependency, OPS.save, OPS.restore, OPS.transform, OPS.paintFormXObjectEnd],
    ...[OPS.beginText, OPS.setCharSpacing, OPS.setWordSpacing, OPS.setHScale, OPS.setLeading],
    ...[OPS.setFont, OPS.setTextRise, OPS.moveText, OPS.setLeadingMoveText, OPS.setTextMatrix],
    ...[OPS.nextLine, OPS.setLineWidth, OPS.setLineCap, OPS.setLineJoin, OPS.setMiterLimit],
    ...[OPS.setFillRGBColor, OPS.setStrokeRGBColor, OPS.setFillColorN],
    ...[OPS.setStrokeColorN, OPS.endAnnotation],
  ];
  const states = new Set<unknown>(['LW', 'LC', 'LJ', 'ML', 'Font']);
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
