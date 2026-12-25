// Every glyph and every picture a page of a PDF draws, in the order drawn, with where it stands and
// how it is painted, from pdf.js's list of operators. The text pdf.js gives itself leaves out what
// lies outside the page and says nothing of colour, drawing mode, layers or what lies on top.
//
// The matrices and the walk over the operators (`multiply`, `matrixOf`, `walk`) are adapted from
// `dist/parsers/pdf/geometry.js`, `textGlyphs.js` and `pdfShapes.js` of officeparser 8.9.1
// (https://github.com/harshankur/officeParser). Its licence:
//
// MIT License
//
// Copyright (c) 2019 Harsh Ankur
//
// Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
// associated documentation files (the "Software"), to deal in the Software without restriction,
// including without limitation the rights to use, copy, modify, merge, publish, distribute,
// sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all copies or
// substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT
// NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
// NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
// DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT
// OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
import type { Box } from '../types.ts';

type Pdfjs = typeof import('pdfjs-dist/legacy/build/pdf.mjs');
type Ops = Pdfjs['OPS'];
export interface OperatorList {
  fnArray: ArrayLike<number>;
  argsArray: ArrayLike<unknown>;
}

export type Matrix = [number, number, number, number, number, number];
export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** `b` first, then `a`. */
export function multiply(a: Matrix, b: Matrix): Matrix {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

/** Six numbers of an array, or of a typed array, as pdf.js gives some; null for anything else. */
export function matrixOf(value: unknown): Matrix | null {
  const from = value as ArrayLike<number> | null | undefined;
  if (!from || typeof from.length !== 'number' || from.length < 6) return null;
  const matrix = [0, 1, 2, 3, 4, 5].map((i) => Number(from[i]));
  return matrix.every(Number.isFinite) ? (matrix as Matrix) : null;
}

const at = (m: Matrix, x: number, y: number): [number, number] => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
];

/** The box around a box of four numbers, drawn through `m`. */
function boxThrough(m: Matrix, box: unknown): Box | null {
  const from = box as ArrayLike<number> | null | undefined;
  if (from?.length !== 4) return null;
  const [a, b, c, d] = [0, 1, 2, 3].map((i) => Number(from[i])) as [number, number, number, number];
  const corners = [at(m, a, b), at(m, c, b), at(m, a, d), at(m, c, d)];
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  const out = {
    x0: Math.min(...xs),
    y0: Math.min(...ys),
    x1: Math.max(...xs),
    y1: Math.max(...ys),
  };
  return Object.values(out).every(Number.isFinite) ? out : null;
}

/** Whether a path of pdf.js (0: to a point, 1: a line to one, 4: closed) is one upright box of the
 * page. */
function isBox(m: Matrix, path: unknown): boolean {
  if (!((m[1] === 0 && m[2] === 0) || (m[0] === 0 && m[3] === 0))) return false;
  const from = path as ArrayLike<number> | null | undefined;
  const corners: [number, number][] = [];
  for (let i = 0; i < (from?.length ?? 0); ) {
    const step = from?.[i];
    if (step === 4 && i + 1 === from?.length) break;
    if (step !== (i === 0 ? 0 : 1)) return false;
    corners.push([Number(from?.[i + 1]), Number(from?.[i + 2])]);
    i += 3;
  }
  const [a, b, c, d, again] = corners;
  if (!a || !b || !c || !d || corners.length > 5) return false;
  if (again && (again[0] !== a[0] || again[1] !== a[1])) return false;
  const [across, down] = [b[1] === a[1] && b[0] === c[0], b[0] === a[0] && b[1] === c[1]];
  return (across && d[0] === a[0] && d[1] === c[1]) || (down && d[1] === a[1] && d[0] === c[0]);
}

const meet = (a: Box, b: Box | null): Box =>
  b
    ? {
        x0: Math.max(a.x0, b.x0),
        y0: Math.max(a.y0, b.y0),
        x1: Math.min(a.x1, b.x1),
        y1: Math.min(a.y1, b.y1),
      }
    : a;

/** Red, green and blue, 0 to 255; null for a pattern or a colour that cannot be read. */
export type Color = [number, number, number] | null;

function colorOf(value: unknown): Color {
  const hex = typeof value === 'string' ? /^#([0-9a-f]{6})$/i.exec(value)?.[1] : undefined;
  if (!hex) return null;
  const all = Number.parseInt(hex, 16);
  return [all >> 16, (all >> 8) & 255, all & 255];
}

/** Places are points of the upright page from its top left corner. */
export interface Glyph {
  text: string;
  /** Where the glyph begins and ends on its baseline. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** The way the text runs, in radians, 0 from left to right, growing clockwise. */
  angle: number;
  /** Written from top to bottom, each glyph upright. */
  vertical: boolean;
  /** The font size as drawn, and the same along the line, where it can be squeezed. */
  size: number;
  width: number;
  /** The rendering mode, 0 to 7. */
  mode: number;
  /** What the glyph is painted with: its filling, its outline or both. */
  paints: { color: Color; alpha: number }[];
  /** Everything outside of it is cut away. */
  clip: Box;
  /** On a layer that is switched on. */
  layer: boolean;
  /** Part of a mask, which is not painted itself. */
  mask: boolean;
  /** Painted through a mask or a shape that cuts, with a blend mode or a pattern, or by a glyph that
   * shows nothing or has colours of its own: only a drawing says whether anything is seen. */
  unsure: boolean;
  /** Its operator, and the number of that operator among those that show text. */
  order: number;
  show: number;
}

/** What is painted and is neither text nor a picture with colours of its own. */
export interface Shape {
  /** The box around it. */
  box: Box;
  /** Null: of more than one colour, or of one that is not known, as of a shape one can look through. */
  color: Color;
  order: number;
}

export interface Picture {
  /** From the unit square, whose top is at 1, to the page. */
  matrix: Matrix;
  clip: Box;
  /** Cut by a shape that is no box: `clip` is the box around it, and a part of that is bare. */
  cut: boolean;
  layer: boolean;
  alpha: number;
  /** Painted as it is, without a mask or a blend mode. */
  plain: boolean;
  /** `stencil`: only a shape that lets a colour through. `flat`: one colour all over. */
  kind: 'image' | 'stencil' | 'flat';
  /** pdf.js's name of its data, or the data. */
  data: unknown;
  order: number;
}

/** What is used of pdf.js's fonts. */
export interface PageFont {
  fontMatrix?: ArrayLike<number>;
  vertical?: boolean;
  isType3Font?: boolean;
  /** Of a Type 3 font: how each glyph is drawn. */
  charProcOperatorList?: Map<string, OperatorList>;
}

interface FontGlyph {
  unicode?: string;
  width?: number;
  vmetric?: ArrayLike<number> | null;
  isSpace?: boolean;
  operatorListId?: string;
}

interface State {
  ctm: Matrix;
  text: Matrix;
  line: Matrix;
  fill: Color;
  stroke: Color;
  fillAlpha: number;
  strokeAlpha: number;
  /** Of the groups around, together. */
  groupAlpha: number;
  /** A group around is painted with a blend mode or through a mask, whatever is set inside of it. */
  groupUnsure: boolean;
  blended: boolean;
  filtered: boolean;
  masked: boolean;
  inMask: boolean;
  clip: Box;
  cut: boolean;
  /** Of a line, in the units of its path. */
  lineWidth: number;
  mode: number;
  charSpacing: number;
  wordSpacing: number;
  scale: number;
  leading: number;
  rise: number;
  font: PageFont | 'failed' | undefined;
  size: number;
}

const BLACK: Color = [0, 0, 0];
const number = (value: unknown, otherwise = 0): number => {
  const out = Number(value);
  return Number.isFinite(out) ? out : otherwise;
};
const moved = (m: Matrix, x: number, y: number): Matrix => [m[0], m[1], m[2], m[3], ...at(m, x, y)];

export interface Drawn {
  glyphs: Glyph[];
  pictures: Picture[];
  /** Filled areas and lines, thin ones too: many beside each other cover a text. */
  shapes: Shape[];
  /** The box around everything painted that is no text; null when there is nothing. */
  ink: Box | null;
  /** A colour is set. */
  colored: boolean;
  /** Text is shown in a font that pdf.js could not load: it gives no glyph of it. */
  lost: boolean;
}

/**
 * Goes through the operators as pdf.js does when it draws them. `base` leads to the upright page and
 * `page` is its box; a drawing is in points.
 */
export function walk(
  { fnArray, argsArray }: OperatorList,
  {
    OPS,
    base,
    page,
    fontOf,
    layerOn,
  }: {
    OPS: Ops;
    base: Matrix;
    page: Box;
    /** `failed`: pdf.js could not load it. */
    fontOf: (id: string) => PageFont | 'failed' | undefined;
    layerOn: (layer: unknown) => boolean;
  },
): Drawn {
  const out: Drawn = {
    glyphs: [],
    pictures: [],
    shapes: [],
    ink: null,
    colored: false,
    lost: false,
  };
  /** The operators that paint a path. */
  const fills = new Set<unknown>([OPS.fill, OPS.eoFill]);
  const strokes = new Set<unknown>([OPS.stroke, OPS.closeStroke]);
  const both = new Set<unknown>([
    ...[OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke],
  ]);
  const begin = (ctm: Matrix): State => ({
    ctm,
    text: IDENTITY,
    line: IDENTITY,
    fill: BLACK,
    stroke: BLACK,
    fillAlpha: 1,
    strokeAlpha: 1,
    groupAlpha: 1,
    groupUnsure: false,
    blended: false,
    filtered: false,
    masked: false,
    inMask: false,
    clip: page,
    cut: false,
    lineWidth: 1,
    mode: 0,
    charSpacing: 0,
    wordSpacing: 0,
    scale: 1,
    leading: 0,
    rise: 0,
    font: undefined,
    size: 0,
  });
  let s = begin(base);
  let saved: State[] = [];
  const save = () => {
    saved.push(s);
    s = { ...s };
  };
  const restore = () => {
    s = saved.pop() ?? s;
  };
  const layers: boolean[] = [];
  let clips = false;
  /** Around the glyphs that cut what is painted after their text ends (rendering modes 4 to 7). */
  let cutting: Box | null = null;
  let shows = 0;

  const line = (matrix: Matrix) => {
    s.line = matrix;
    s.text = matrix;
  };
  const inked = (painted: Box | null) => {
    if (!painted) return;
    const { ink } = out;
    const box = meet(painted, s.clip);
    if (box.x1 < box.x0 || box.y1 < box.y0) return;
    out.ink = ink
      ? {
          x0: Math.min(ink.x0, box.x0),
          y0: Math.min(ink.y0, box.y0),
          x1: Math.max(ink.x1, box.x1),
          y1: Math.max(ink.y1, box.y1),
        }
      : box;
  };
  const shape = (around: Box | null, color: Color, alpha: number, order: number) => {
    if (!around || s.inMask) return;
    const box = meet(around, s.clip);
    const isPlain = alpha * s.groupAlpha >= SOLID && !s.blended && !s.masked && !s.groupUnsure;
    if (box.x1 >= box.x0 && box.y1 >= box.y0) {
      out.shapes.push({ box, color: isPlain ? color : null, order });
    }
  };
  /** A path, `box` around it, painted by the operator `how`. */
  const painted = (box: Box | null, how: unknown, order: number) => {
    if (fills.has(how)) return shape(box, s.fill, s.fillAlpha, order);
    if (!box || !(strokes.has(how) || both.has(how))) return;
    const { ctm, lineWidth } = s;
    const by = (lineWidth / 2) * Math.max(Math.hypot(ctm[0], ctm[1]), Math.hypot(ctm[2], ctm[3]));
    const wide = { x0: box.x0 - by, y0: box.y0 - by, x1: box.x1 + by, y1: box.y1 + by };
    shape(wide, strokes.has(how) ? s.stroke : null, s.strokeAlpha, order);
  };
  const picture = (kind: Picture['kind'], data: unknown, order: number) => {
    const box = boxThrough(s.ctm, [0, 0, 1, 1]);
    inked(box);
    if (s.inMask) return;
    if (kind !== 'image') shape(box, s.fill, s.fillAlpha, order);
    out.pictures.push({
      matrix: s.ctm,
      clip: s.clip,
      cut: s.cut,
      layer: !layers.includes(false),
      alpha: s.fillAlpha * s.groupAlpha,
      plain: !s.blended && !s.masked && !s.groupUnsure,
      kind,
      data,
      order,
    });
  };
  const setFont = (id: unknown, size: unknown) => {
    s.font = typeof id === 'string' ? fontOf(id) : undefined;
    s.size = number(size);
  };

  const show = (items: unknown, order: number) => {
    const { font, scale, size } = s;
    if (font === 'failed') {
      // Not when it is neither filled nor outlined, as what a scanner read is.
      out.lost ||= s.mode % 4 !== 3;
      return;
    }
    const vertical = font?.vertical === true;
    const type3 = font?.isType3Font ? type3Of(font, OPS) : null;
    const unit = Math.abs(number(font?.fontMatrix?.[0], 0.001)) || 0.001;
    const m = multiply(s.ctm, s.text);
    const area = Math.abs(m[0] * m[3] - m[1] * m[2]);
    const [level, upright] = [Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3])];
    // Slanted letters are no taller for it, and letters slanted onto their line are flat.
    const across = vertical ? upright : area / (level || 1);
    const along = (vertical ? area / (upright || 1) : level) * Math.abs(scale);
    // Of a Type 3 font the size may say nothing: its glyphs are drawn in units of any length.
    const tall = Math.abs(size) * (type3?.tall ?? 1);
    const em = type3 && Math.abs(size) * across < SMALL ? tall : Math.abs(size);
    const tiny = type3 !== null && tall * across < SMALL;
    // Upright letters are told by which way is up, so that a negative size does no harm.
    const flip = size < 0 ? -1 : 1;
    const up = [m[2] * flip, m[3] * flip] as const;
    // The line gives the angle, not the letters, which a slanted font leans over; of a line that is
    // mirrored the way up says where it begins.
    const mirrored = up[0] * m[1] - up[1] * m[0] < 0 ? -1 : 1;
    const angle = vertical
      ? Math.atan2(-up[1], -up[0])
      : Math.atan2(m[1] * mirrored, m[0] * mirrored);
    const fills = type3 !== null || s.mode % 4 === 0 || s.mode % 4 === 2;
    const strokes = type3 === null && (s.mode % 4 === 1 || s.mode % 4 === 2);
    const paints = [
      ...(fills ? [{ color: s.fill, alpha: s.fillAlpha * s.groupAlpha }] : []),
      ...(strokes ? [{ color: s.stroke, alpha: s.strokeAlpha * s.groupAlpha }] : []),
    ];
    const layer = !layers.includes(false);
    for (const item of Array.isArray(items) ? items : []) {
      if (typeof item === 'number') {
        const by = (-number(item) * size) / 1000;
        s.text = vertical ? moved(s.text, 0, by) : moved(s.text, by * scale, 0);
        continue;
      }
      const glyph = item as FontGlyph | null;
      if (!glyph || typeof glyph !== 'object') continue;
      const spacing = s.charSpacing + (glyph.isSpace ? s.wordSpacing : 0);
      const proc = type3?.glyphs.get(glyph.operatorListId ?? '');
      // A glyph can come without its text: then pdf.js gives its number as a character. That
      // something stands there is said, so that no value looks whole when it is not. Where the
      // number is one of a letter, it cannot be told.
      const lost = proc?.painted && /^\p{Cc}*$/u.test(glyph.unicode ?? '');
      const text = lost ? '\ufffd' : (glyph.unicode ?? '');
      const own = {
        text,
        angle,
        vertical,
        size: em * across,
        width: em * along,
        mode: s.mode,
        paints,
        clip: s.clip,
        layer,
        mask: s.inMask,
        unsure:
          s.blended ||
          s.filtered ||
          s.masked ||
          s.groupUnsure ||
          // Of a shape that cuts, only the box around it is known; of a pattern not even that.
          s.cut ||
          // Of one that lets something through, what is under it says how it looks.
          paints.some(({ color, alpha }) => color === null || alpha < SOLID) ||
          tiny ||
          (type3 !== null && (!proc?.painted || proc.colored)),
        order,
        show: shows,
      };
      let from: Matrix;
      let to: Matrix;
      if (vertical) {
        // `vmetric`: how far to go on, downwards negative, then the place of the glyph's origin.
        const down = number(glyph.vmetric?.[0], -1000) * unit * size;
        from = moved(s.text, 0, s.rise);
        to = moved(s.text, 0, s.rise + down);
        s.text = moved(s.text, 0, down + spacing);
      } else {
        const width = number(glyph.width) * unit * size;
        from = moved(s.text, 0, s.rise);
        to = moved(s.text, width * scale, s.rise);
        s.text = moved(s.text, (width + spacing) * scale, 0);
      }
      const [x0, y0] = at(s.ctm, from[4], from[5]);
      const [x1, y1] = at(s.ctm, to[4], to[5]);
      if ([x0, y0, x1, y1, own.size].every(Number.isFinite)) {
        out.glyphs.push({ ...own, x0, y0, x1, y1 });
        // Blanks alone cut nothing (PDF 32000-1, 9.3.6).
        if (s.mode >= 4 && text.trim()) {
          cutting = {
            x0: Math.min(cutting?.x0 ?? x0, x0 - own.size, x1 - own.size),
            y0: Math.min(cutting?.y0 ?? y0, y0 - own.size, y1 - own.size),
            x1: Math.max(cutting?.x1 ?? x1, x0 + own.size, x1 + own.size),
            y1: Math.max(cutting?.y1 ?? y1, y0 + own.size, y1 + own.size),
          };
        }
      }
    }
    shows++;
  };

  for (let i = 0; i < fnArray.length; i++) {
    const a = (argsArray[i] ?? []) as ArrayLike<unknown>;
    switch (fnArray[i]) {
      case OPS.save:
        save();
        break;
      case OPS.restore:
      case OPS.paintFormXObjectEnd:
      case OPS.endGroup:
        restore();
        break;
      case OPS.transform:
        s.ctm = multiply(s.ctm, matrixOf(a) ?? IDENTITY);
        break;
      case OPS.paintFormXObjectBegin:
        save();
        s.ctm = multiply(s.ctm, matrixOf(a[0]) ?? IDENTITY);
        s.clip = meet(s.clip, boxThrough(s.ctm, a[1]));
        break;
      case OPS.beginGroup: {
        save();
        // Its form begins next and sets the same matrix.
        const group = a[0] as { matrix?: unknown; bbox?: unknown; smask?: unknown } | undefined;
        const matrix = multiply(s.ctm, matrixOf(group?.matrix) ?? IDENTITY);
        s.clip = meet(s.clip, boxThrough(matrix, group?.bbox));
        s.groupAlpha *= s.fillAlpha;
        s.groupUnsure ||= s.blended || s.filtered || s.masked;
        s.blended = false;
        s.filtered = false;
        s.masked = false;
        s.fillAlpha = 1;
        s.strokeAlpha = 1;
        if (group?.smask) s.inMask = true;
        break;
      }
      // Drawn from the page's own space, whatever was in force before.
      case OPS.beginAnnotation:
        s = begin(base);
        saved = [];
        s.clip = meet(s.clip, boxThrough(base, a[1]));
        for (const part of [a[2], a[3]]) s.ctm = multiply(s.ctm, matrixOf(part) ?? IDENTITY);
        break;
      case OPS.beginMarkedContent:
        layers.push(true);
        break;
      case OPS.beginMarkedContentProps:
        layers.push(a[0] !== 'OC' || layerOn(a[1]));
        break;
      case OPS.endMarkedContent:
        layers.pop();
        break;
      // pdf.js turns every colour it can read into `#rrggbb`.
      case OPS.setFillRGBColor:
        s.fill = colorOf(a[0]);
        out.colored = true;
        break;
      case OPS.setFillColorN:
      case OPS.setFillTransparent:
        s.fill = null;
        out.colored = true;
        break;
      case OPS.setStrokeRGBColor:
        s.stroke = colorOf(a[0]);
        out.colored = true;
        break;
      case OPS.setStrokeColorN:
      case OPS.setStrokeTransparent:
        s.stroke = null;
        out.colored = true;
        break;
      case OPS.setGState:
        for (const [key, value] of (a[0] ?? []) as [string, unknown][]) {
          if (key === 'ca') s.fillAlpha = number(value, 1);
          else if (key === 'CA') s.strokeAlpha = number(value, 1);
          else if (key === 'BM') s.blended = value !== 'source-over';
          else if (key === 'SMask') s.masked = value !== false;
          else if (key === 'TR') s.filtered = value !== null;
          else if (key === 'LW') s.lineWidth = number(value, 1);
          else if (key === 'Font') setFont(...(value as [unknown, unknown]));
        }
        break;
      case OPS.setLineWidth:
        s.lineWidth = number(a[0], 1);
        break;
      case OPS.setFont:
        setFont(a[0], a[1]);
        break;
      case OPS.setCharSpacing:
        s.charSpacing = number(a[0]);
        break;
      case OPS.setWordSpacing:
        s.wordSpacing = number(a[0]);
        break;
      case OPS.setHScale:
        s.scale = number(a[0], 100) / 100;
        break;
      case OPS.setLeading:
        s.leading = number(a[0]);
        break;
      case OPS.setTextRise:
        s.rise = number(a[0]);
        break;
      case OPS.setTextRenderingMode:
        s.mode = number(a[0]);
        break;
      case OPS.beginText:
        line(IDENTITY);
        cutting = null;
        break;
      case OPS.endText:
        if (cutting) {
          s.clip = meet(s.clip, cutting);
          s.cut = true;
        }
        cutting = null;
        break;
      case OPS.setTextMatrix:
        line(matrixOf(a[0]) ?? matrixOf(a) ?? s.line);
        break;
      case OPS.moveText:
        line(moved(s.line, number(a[0]), number(a[1])));
        break;
      case OPS.setLeadingMoveText:
        s.leading = -number(a[1]);
        line(moved(s.line, number(a[0]), number(a[1])));
        break;
      case OPS.nextLine:
        line(moved(s.line, 0, -s.leading));
        break;
      case OPS.showText:
        show(a[0], i);
        break;
      // A glyph of a Type 3 font that names its box: nothing is painted outside of it.
      case OPS.setCharWidthAndBounds:
        s.clip = meet(s.clip, boxThrough(s.ctm, [a[2], a[3], a[4], a[5]]));
        break;
      case OPS.clip:
      case OPS.eoClip:
        clips = true;
        break;
      case OPS.constructPath: {
        // How it is painted, the path, and the box around it.
        const box = boxThrough(s.ctm, a[2]);
        if (a[0] !== OPS.endPath) inked(box);
        painted(box, a[0], i);
        if (clips) {
          s.clip = meet(s.clip, box);
          s.cut ||= !isBox(s.ctm, (a[1] as unknown[] | undefined)?.[0]);
        }
        clips = false;
        break;
      }
      case OPS.shadingFill:
        shape(s.clip, null, 1, i);
        break;
      case OPS.paintImageXObject:
      case OPS.paintInlineImageXObject:
        picture('image', a[0], i);
        break;
      case OPS.paintImageMaskXObject:
        picture('stencil', (a[0] as { data?: unknown } | undefined)?.data, i);
        break;
      case OPS.paintSolidColorImageMask:
        picture('flat', null, i);
        break;
    }
  }
  return out;
}

/** Text drawn smaller than this, in points, is not read (D8). */
export const SMALL = 2;
/** What is painted lets nothing through from this opacity on. */
export const SOLID = 0.95;

interface Type3 {
  /** The height of the tallest glyph, for a font size of 1. */
  tall: number;
  glyphs: Map<string, { painted: boolean; colored: boolean }>;
}

const measured = new WeakMap<PageFont, Type3>();

/** What the glyphs of a Type 3 font draw: each is a small page of its own. */
function type3Of(font: PageFont, OPS: Ops): Type3 {
  let type3 = measured.get(font);
  if (!type3) {
    type3 = { tall: 0, glyphs: new Map() };
    const base = matrixOf(font.fontMatrix) ?? [0.001, 0, 0, 0.001, 0, 0];
    const page = { x0: -Infinity, y0: -Infinity, x1: Infinity, y1: Infinity };
    // A font for the text of a glyph is not looked for: it counts as nothing drawn.
    const how = { OPS, base, page, fontOf: () => undefined, layerOn: () => true };
    for (const [id, list] of font.charProcOperatorList ?? []) {
      const { ink, colored } = walk(list, how);
      if (ink) type3.tall = Math.max(type3.tall, ink.y1 - ink.y0);
      type3.glyphs.set(id, { painted: ink !== null, colored });
    }
    measured.set(font, type3);
  }
  return type3;
}
