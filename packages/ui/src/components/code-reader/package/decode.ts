// Reads the codes in the pixels of one picture: pure, without a page and without a clock, so that
// the same picture always gives the same answer. The package reads a code that stands straight and
// is printed well; what is done here is to show it the picture turned and in other brightness, and
// to doubt what it says of a bar code. Measured in TIP10S03 (its report has the table).
import BarcodeFormat from '@zxing/library/esm/core/BarcodeFormat';
import BinaryBitmap from '@zxing/library/esm/core/BinaryBitmap';
import BitArray from '@zxing/library/esm/core/common/BitArray';
import HybridBinarizer from '@zxing/library/esm/core/common/HybridBinarizer';
import DecodeHintType from '@zxing/library/esm/core/DecodeHintType';
import DataMatrixReader from '@zxing/library/esm/core/datamatrix/DataMatrixReader';
import Code128Reader from '@zxing/library/esm/core/oned/Code128Reader';
import MultiFormatOneDReader from '@zxing/library/esm/core/oned/MultiFormatOneDReader';
import PDF417Reader from '@zxing/library/esm/core/pdf417/PDF417Reader';
import QRCodeReader from '@zxing/library/esm/core/qrcode/QRCodeReader';
import type Result from '@zxing/library/esm/core/Result';
import RGBLuminanceSource from '@zxing/library/esm/core/RGBLuminanceSource';
import type { CodeFormat, DetectOptions, FoundCode } from '../types.ts';
import { isLines } from './turns.ts';

export { LONGEST_SIDE } from './messages.ts';

export interface Pixels {
  /** RGBA. */
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** `stop` is asked before each try; the first true ends the reading with nothing. */
export type DecodeOptions = DetectOptions & { stop?: () => boolean };

export type Decode = (
  image: Pixels,
  formats: readonly CodeFormat[],
  options: DecodeOptions,
) => FoundCode[];

/** One try without a second look: what it says of a bar code can be wrong. */
export type DecodeOnce = (image: Pixels, formats: readonly CodeFormat[], one: Try) => FoundCode[];

/**
 * How the brightness is changed before the package decides what is ink. It takes differences below
 * 24 for paper: at a third of the brightness the grain of a dark photo is below that.
 * `plain`: only that. `lifted`: for pale print; what is brighter than the middle is paper.
 * `clipped`: for a Data Matrix, which the package finds only with paper all around it: so a table
 * brighter than the ink is paper, in the shade too. `sharp`: as `lifted`, for an unsharp picture.
 * A bar code of lines has its own ink (`inkOfLines`), brought out in `lifted` and in `sharp`.
 */
type Light = 'plain' | 'lifted' | 'clipped' | 'sharp';

export interface Try {
  /** Degrees by which the picture is turned back. */
  turn: number;
  light: Light;
}

/** How many attempts it takes until a camera frame is looked at in every way. */
export const ATTEMPTS = 12;

/**
 * The two tries of an attempt. A bar code of lines is read when it is off by up to 15 degrees, a
 * PDF417 by up to 6: each of the two lists alone reaches every bar code, both together every
 * PDF417, all within 8 attempts. The last 4 are for a shaded Data Matrix and an unsharp code: more
 * angles than these read nothing more in the trials.
 */
export function triesOf(attempt: number): readonly [Try, Try] {
  const coarse = [0, 90, 24, 114, 156, 66, 45, 135];
  const between = [12, 102, 168, 78, 36, 126, 144, 54];
  const step = attempt % 8;
  const [one, other] = [coarse[step] ?? 0, between[step] ?? 0];
  if (attempt % ATTEMPTS < 8) {
    return [
      { turn: one, light: 'plain' },
      { turn: other, light: 'lifted' },
    ];
  }
  return [
    { turn: other, light: 'clipped' },
    { turn: one, light: 'sharp' },
  ];
}

/** For a still picture: the likely angles in every light before the others. */
const allAttempts = () => [0, 8, 1, 9, 2, 10, 3, 11, 4, 5, 6, 7];

/** By how much a second look at a bar code turns the picture on, in degrees. */
const SECOND_LOOK = 4;

/** One brightness for each pixel; `light` can be longer than the picture. */
interface Gray {
  light: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
}

/**
 * A reader with its own memory: the pixels of all pictures go through the same few buffers. It is
 * for one caller at a time.
 */
export function createDecoder(): Decode & { once: DecodeOnce } {
  const whole = createGray();
  const turned = createGray();
  const lit = createGray();
  /** By how much `turned` is turned; null for a new picture. */
  let turnedBy: number | null = null;

  function turnBack(degrees: number) {
    if (turnedBy !== degrees) turnGray(whole, degrees, turned);
    turnedBy = degrees;
  }
  function take(image: Pixels) {
    grayOf(image, whole);
    turnedBy = null;
  }

  /** The bar codes in the picture turned back by `turn`; without a second look they are not sure. */
  function readLines(turn: number, light: Light, formats: readonly CodeFormat[]) {
    turnBack(turn);
    const sharp = light === 'lifted' || light === 'sharp';
    return ask(readerOfLines(formats), inkOfLines(turned, sharp ? 6 : 4, sharp), formats);
  }

  function look({ turn, light }: Try, formats: readonly CodeFormat[]): FoundCode[] {
    const codes: FoundCode[] = [];
    const lines = formats.filter(isLines);
    const squares = formats.filter((format) => !isLines(format));
    if (squares.length > 0) {
      turnBack(turn);
      changeLight(turned, lit, light);
      const ink = new HybridBinarizer(sourceOf(lit));
      for (const format of squares) {
        const code = ask(readerOfSquares(format), ink, [format]);
        if (code) codes.push(code);
      }
    }
    if (lines.length > 0) {
      const code = readLines(turn, light, lines);
      if (code) codes.push(code);
    }
    return codes;
  }

  /**
   * The second look at a bar code. Stripes, letters and half of another code give a wrong one now
   * and then, and a picture that lies still gives the same one every time. Seen from a little
   * aside, to the one side or to the other, a code is still there and a wrong one is gone.
   */
  function isSure(code: FoundCode, { turn, light }: Try): boolean {
    return [SECOND_LOOK, -SECOND_LOOK].some(
      (aside) => readLines(turn + aside, light, [code.format])?.text === code.text,
    );
  }

  const decode: Decode = (image, formats, options) => {
    take(image);
    const attempts = options.kind === 'camera' ? [options.attempt] : allAttempts();
    for (const one of attempts.flatMap(triesOf)) {
      if (options.stop?.()) return [];
      const codes = look(one, formats).filter((code) => !isLines(code.format) || isSure(code, one));
      if (codes.length > 0) return codes;
    }
    return [];
  };
  const once: DecodeOnce = (image, formats, one) => {
    take(image);
    return look(one, formats);
  };
  return Object.assign(decode, { once });
}

/** `createDecoder` for one picture. */
export const decodePixels: Decode = (image, formats, options) =>
  createDecoder()(image, formats, options);

/** One try for one picture, without a second look: for the tests, never for a caller. */
export const decodeOnce: DecodeOnce = (image, formats, one) =>
  createDecoder().once(image, formats, one);

function createGray(): Gray {
  return { light: new Uint8ClampedArray(0), width: 0, height: 0 };
}

/** Gives a buffer its size; it only ever gets longer. */
function sizeTo(gray: Gray, width: number, height: number) {
  gray.width = width;
  gray.height = height;
  if (gray.light.length < width * height) gray.light = new Uint8ClampedArray(width * height);
}

function grayOf({ data, width, height }: Pixels, into: Gray) {
  sizeTo(into, width, height);
  const { light } = into;
  for (let i = 0, at = 0; i < width * height; i += 1, at += 4) {
    light[i] = ((data[at] ?? 0) * 77 + (data[at + 1] ?? 0) * 150 + (data[at + 2] ?? 0) * 29) >> 8;
  }
}

/** Turns the picture back by `degrees` around its middle; what comes into view beside it is paper. */
function turnGray(from: Gray, degrees: number, into: Gray) {
  const { light, width, height } = from;
  // Whole numbers at 0 and 90 degrees, where the pixels are then only moved.
  const cos = Math.round(Math.cos((degrees * Math.PI) / 180) * 1e9) / 1e9;
  const sin = Math.round(Math.sin((degrees * Math.PI) / 180) * 1e9) / 1e9;
  const wide = Math.ceil(width * Math.abs(cos) + height * Math.abs(sin));
  const high = Math.ceil(width * Math.abs(sin) + height * Math.abs(cos));
  sizeTo(into, wide, high);
  const to = into.light.fill(255, 0, wide * high);
  // Whole numbers with 16 bits for the part of a pixel: twice as fast as fractions.
  const one = 1 << 16;
  const [stepX, stepY] = [Math.round(cos * one), Math.round(sin * one)];
  const [lastX, lastY] = [(width - 1) * one, (height - 1) * one];
  for (let y = 0; y < high; y += 1) {
    const down = y + 0.5 - high / 2;
    let u = Math.round(((0.5 - wide / 2) * cos - down * sin + (width - 1) / 2) * one);
    let v = Math.round(((0.5 - wide / 2) * sin + down * cos + (height - 1) / 2) * one);
    for (let at = y * wide; at < (y + 1) * wide; at += 1, u += stepX, v += stepY) {
      if (u < 0 || v < 0 || u > lastX || v > lastY) continue;
      const i = (v >> 16) * width + (u >> 16);
      const partX = (u >> 8) & 0xff;
      const partY = (v >> 8) & 0xff;
      // At the last column and line the parts are 0, and what is beyond them does not count.
      const above = (light[i] ?? 0) * (256 - partX) + (light[i + 1] ?? 0) * partX;
      const below = (light[i + width] ?? 0) * (256 - partX) + (light[i + width + 1] ?? 0) * partX;
      to[at] = (above * (256 - partY) + below * partY + 0x8000) >> 16;
    }
  }
}

/** Dark, a third of the brightness: 24 steps of it are then 69 of the picture. */
const DIM = 0.35;

function changeLight(from: Gray, into: Gray, light: Light) {
  const { width, height } = from;
  sizeTo(into, width, height);
  const change = Array.from({ length: 256 }, (_, value) => {
    if (light === 'plain') return value * DIM;
    if (light === 'clipped') return Math.min(value, 125) * DIM;
    return Math.min(Math.max(value - 60, 0), 100) * 0.5;
  });
  const map = Uint8ClampedArray.from(change);
  const to = into.light;
  const pixels = from.light;
  const count = width * height;
  if (light !== 'sharp') {
    for (let i = 0; i < count; i += 1) to[i] = map[pixels[i] ?? 0] ?? 0;
    return;
  }
  // What a pixel differs by from its neighbours three pixels away is added to it twice over.
  const far = 3;
  for (let y = 0, i = 0; y < height; y += 1) {
    const up = y >= far ? far * width : 0;
    const down = y < height - far ? far * width : 0;
    for (let x = 0; x < width; x += 1, i += 1) {
      const near = pixels[i] ?? 0;
      const around =
        (pixels[x >= far ? i - far : i] ?? 0) +
        (pixels[x < width - far ? i + far : i] ?? 0) +
        (pixels[i - up] ?? 0) +
        (pixels[i + down] ?? 0);
      const value = near * 3 - around / 2;
      to[i] = map[value < 0 ? 0 : value > 255 ? 255 : value | 0] ?? 0;
    }
  }
}

const sourceOf = ({ light, width, height }: Gray) => new RGBLuminanceSource(light, width, height);

/** At least as wide as the widest bar of a code that fills the picture, in pixels. */
const REACH = 80;
/** The least difference between ink and paper, as a part of the paper: less is grain. */
const CONTRAST = 0.25;

/**
 * What is ink in a line, for bar codes of lines. The package takes one brightness for a whole line,
 * and a shade that ends somewhere on the bars spoils that. Here each pixel is compared with the ink
 * and the paper next to it: the brightest and the darkest pixel are looked for to the left and to
 * the right of it, and of the two sides the one counts on which the shade does not end.
 * `count` lines become one, their mean, which takes the grain out along the bars; `sharp` brings
 * out the narrow bars of an unsharp picture.
 */
function inkOfLines(gray: Gray, count: number, sharp: boolean): HybridBinarizer {
  const { light, width } = gray;
  const lines = Math.min(count, gray.height);
  const height = Math.max(1, Math.floor(gray.height / count));
  const values = new Float32Array(width + REACH);
  const far = 2;

  // The package asks it for lines only, and the source only for the size.
  const ink = new HybridBinarizer(sourceOf({ light, width, height }));
  ink.getBlackRow = (y) => {
    const mean = new Float32Array(width);
    for (let line = 0; line < lines; line += 1) {
      const start = (y * count + line) * width;
      for (let x = 0; x < width; x += 1) mean[x] = (mean[x] ?? 0) + (light[start + x] ?? 0) / lines;
    }
    for (let x = 0; x < values.length; x += 1) {
      const near = mean[Math.min(x, width - 1)] ?? 0;
      const left = mean[Math.max(0, x - far)] ?? near;
      const right = mean[x + far] ?? near;
      values[x] = sharp ? Math.min(255, Math.max(0, 3 * near - left - right)) : near;
    }
    const paper = highest(values, 1);
    const dark = highest(values, -1);
    const row = new BitArray(width);
    for (let x = 0; x < width; x += 1) {
      const brightest = Math.min(paper[x] ?? 0, paper[x + REACH] ?? 0);
      const darkest = Math.max(-(dark[x] ?? 0), -(dark[x + REACH] ?? 0));
      if (brightest - darkest < CONTRAST * brightest) continue;
      if ((values[x] ?? 0) < (brightest + darkest) / 2) row.set(x);
    }
    return row;
  };
  return ink;
}

/** For each place the highest of its own value and the `REACH` before it; all times `sign`. */
function highest(values: Float32Array, sign: 1 | -1): Float32Array {
  const found = new Float32Array(values.length);
  // Places whose values fall: each can still be the highest when those before it are out of reach.
  const waiting = new Int32Array(values.length);
  let first = 0;
  let next = 0;
  for (let x = 0; x < values.length; x += 1) {
    const value = (values[x] ?? 0) * sign;
    while (next > first && (values[waiting[next - 1] ?? 0] ?? 0) * sign <= value) next -= 1;
    waiting[next] = x;
    next += 1;
    if ((waiting[first] ?? 0) < x - REACH) first += 1;
    found[x] = (values[waiting[first] ?? 0] ?? 0) * sign;
  }
  return found;
}

const PACKAGE_NAMES: Record<CodeFormat, BarcodeFormat> = {
  qr: BarcodeFormat.QR_CODE,
  data_matrix: BarcodeFormat.DATA_MATRIX,
  code_128: BarcodeFormat.CODE_128,
  code_39: BarcodeFormat.CODE_39,
  ean_13: BarcodeFormat.EAN_13,
  ean_8: BarcodeFormat.EAN_8,
  pdf417: BarcodeFormat.PDF_417,
};

type Hints = Map<DecodeHintType, unknown>;

/**
 * Only the wanted formats, or an EAN-13 that begins with 0 comes back as a UPC-A of 12 digits. And
 * the separators between the fields of a GS1 code, which the package else leaves out without a word.
 */
const hintsOf = (formats: readonly CodeFormat[]): Hints =>
  new Map<DecodeHintType, unknown>([
    [DecodeHintType.POSSIBLE_FORMATS, formats.map((format) => PACKAGE_NAMES[format])],
    [DecodeHintType.ASSUME_GS1, true],
  ]);

/**
 * The package takes most Code 128 that begin with digits for another one when anything dark stands
 * before it in the line: its search for the beginning forgets a third of the pattern after the
 * first place that is none (0.23.0, `findStartPattern`), and one check in 103 fits by chance. So
 * the beginning is found here, and the package gets the line with nothing before it.
 */
function readerOfLines(formats: readonly CodeFormat[]): MultiFormatOneDReader | Code128Reader {
  const others = formats.filter((format) => format !== 'code_128');
  // Asked for no format the package would try all it knows.
  const reader =
    others.length > 0 ? new MultiFormatOneDReader(hintsOf(others)) : new Code128Reader();
  const decodeOther = others.length > 0 ? reader.decodeRow.bind(reader) : null;
  const code128 = others.length < formats.length ? new Code128Reader() : null;
  reader.decodeRow = (y: number, line: BitArray, hints?: Hints) => {
    for (const start of code128 ? beginningsOf(line) : []) {
      try {
        return (code128 as Code128Reader).decodeRow(y, lineFrom(line, start), hints);
      } catch {
        // Not here.
      }
    }
    const other = decodeOther?.(y, line, hints);
    if (other && hasMargins(line, other)) return other;
    throw new Error('code reader: nothing in this line');
  };
  return reader;
}

/**
 * Whether an EAN has paper of 5 modules on both sides; its norm asks for 7. The package is content
 * with 3, and finds an EAN between the bars of a blind or a radiator.
 */
function hasMargins(line: BitArray, code: Result): boolean {
  const format = code.getBarcodeFormat();
  // From the middle of the first three bars to the middle of the last.
  const modules = format === BarcodeFormat.EAN_13 ? 92 : format === BarcodeFormat.EAN_8 ? 64 : null;
  const [first, last] = code.getResultPoints();
  if (modules === null || !first || !last) return true;
  const module = (last.getX() - first.getX()) / modules;
  const [near, away] = [2 * module, 6.5 * module];
  // Beyond the rim of a picture that was cut close to the code there is no ink.
  const isPaper = (from: number, to: number) =>
    line.isRange(Math.max(0, Math.round(from)), Math.min(line.getSize(), Math.round(to)), false);
  return (
    isPaper(first.getX() - away, first.getX() - near) &&
    isPaper(last.getX() + near, last.getX() + away)
  );
}

/** Where a Code 128 can begin: a bar of 2, a gap of 1 and a bar of 1 module, and paper before them. */
function beginningsOf(line: BitArray): number[] {
  const found: number[] = [];
  const size = line.getSize();
  let paper = Number.NEGATIVE_INFINITY;
  for (let start = line.getNextSet(0); start < size; ) {
    const gap = line.getNextUnset(start);
    const second = line.getNextSet(gap);
    const after = line.getNextUnset(second);
    // The first sign is three bars and three gaps, 11 modules together.
    const third = line.getNextUnset(line.getNextSet(after));
    const module = (line.getNextSet(third) - start) / 11;
    const is = (wide: number, modules: number) => Math.abs(wide - modules * module) <= 0.7 * module;
    const paperBefore = start - paper >= 5.5 * module;
    if (paperBefore && is(gap - start, 2) && is(second - gap, 1) && is(after - second, 1)) {
      found.push(start);
    }
    paper = gap;
    start = second;
  }
  return found;
}

function lineFrom(line: BitArray, start: number): BitArray {
  const rest = line.clone();
  const bits = rest.getBitArray();
  const word = start >> 5;
  bits.fill(0, 0, word);
  bits[word] = (bits[word] ?? 0) & (-1 << (start & 31));
  return rest;
}

function readerOfSquares(format: CodeFormat) {
  if (format === 'qr') return new QRCodeReader();
  return format === 'data_matrix' ? new DataMatrixReader() : new PDF417Reader();
}

/** What the package says of this ink; it throws whenever it reads nothing. */
function ask(
  reader: ReturnType<typeof readerOfLines> | ReturnType<typeof readerOfSquares>,
  ink: HybridBinarizer,
  formats: readonly CodeFormat[],
): FoundCode | null {
  // Without the way it took through the code, an error costs a fifth of the time less.
  const errors = Error as { stackTraceLimit?: number };
  const before = errors.stackTraceLimit;
  errors.stackTraceLimit = 0;
  try {
    const result = reader.decode(new BinaryBitmap(ink), hintsOf(formats));
    const format = formats.find((one) => PACKAGE_NAMES[one] === result.getBarcodeFormat());
    if (!format) return null;
    const text = result.getText();
    return { format, text: format === 'code_128' ? withoutMark(text, result.getRawBytes()) : text };
  } catch {
    return null;
  } finally {
    errors.stackTraceLimit = before;
  }
}

/** The package's mark of a GS1 code, `]C1`, is not in the code, unless it begins with a `]`. */
function withoutMark(text: string, symbols: Uint8Array): string {
  const bracket = 61;
  return text.startsWith(']C1') && symbols[1] !== bracket ? text.slice(3) : text;
}
