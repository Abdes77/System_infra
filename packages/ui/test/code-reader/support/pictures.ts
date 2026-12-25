// Pictures for the tests of the code reader, drawn from an entry in the form of `pictures60.json`:
// the same pixels on every machine, without a page or a canvas. What each field means is fixed by
// TIP10S03, so that nobody can make the measurement KIP10 easier here.
import * as writer from '@bwip-js/generic';
import type { CodeFormat } from '../../../src/components/code-reader/types.ts';

export interface PictureLook {
  /** Pixels of the narrowest bar or square. */
  module: number;
  seed: number;
  /** Of the picture, in pixels. */
  width?: number;
  height?: number;
  /** Degrees clockwise. */
  turn?: number;
  /** The width grows evenly from 1 - lean/2 at the upper edge of the picture to 1 + lean/2 at the lower. */
  lean?: number;
  /** Brightness times 1 - shade beyond a hard straight edge through the middle. */
  shade?: number;
  /** The direction of that edge, in degrees clockwise. */
  shadeTurn?: number;
  /** Brightness of the bars and of the paper, 0 to 255. */
  dark?: number;
  light?: number;
  /** Standard deviation, in modules. */
  blur?: number;
  /** Standard deviation, in steps of brightness. */
  noise?: number;
}

export interface CodeEntry extends PictureLook {
  format: CodeFormat;
  text: string;
}

export interface EmptyEntry extends PictureLook {
  shows: 'text' | 'grid' | 'stripes' | 'noise' | 'surface';
}

/** RGBA, as `ImageData` has it. */
export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

const DARK = 25;
const LIGHT = 235;
/** What lies around the white margin of a code. */
const TABLE = 150;
/** Samples of a pixel in each direction. */
const SAMPLES = 3;

/** What is drawn: one brightness for each square of a module; its middle is the picture's middle. */
interface Sheet {
  columns: number;
  rows: number;
  light: Float32Array;
}

/** Numbers from 0 to 1, the same for the same seed (mulberry32). */
function randomFrom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** The last bits of `Math.sin` and its like differ from machine to machine. */
const steady = (value: number) => Math.round(value * 1e9) / 1e9;
const cosOf = (degrees: number) => steady(Math.cos((degrees * Math.PI) / 180));
const sinOf = (degrees: number) => steady(Math.sin((degrees * Math.PI) / 180));

const WRITERS: Record<CodeFormat, { bcid: string; margin: number }> = {
  qr: { bcid: 'qrcode', margin: 4 },
  data_matrix: { bcid: 'datamatrix', margin: 2 },
  code_128: { bcid: 'code128', margin: 10 },
  code_39: { bcid: 'code39', margin: 10 },
  ean_13: { bcid: 'ean13', margin: 10 },
  ean_8: { bcid: 'ean8', margin: 10 },
  pdf417: { bcid: 'pdf417', margin: 2 },
};

// The `raw` that gives the squares is only in the default export, which the types leave out; the one
// they name draws a picture.
const bwip = (writer as unknown as { default: Pick<typeof writer, 'raw'> }).default;

/** The dark squares of a code, without its margin; `tall`: how many modules high a row is. */
function squaresOf(format: CodeFormat, text: string, functions: boolean) {
  const [drawn] = bwip.raw(WRITERS[format].bcid, text, { parsefnc: functions, parse: functions });
  if (!drawn) throw new Error(`No picture of ${format}`);
  if ('pixs' in drawn) {
    const rows = drawn.pixs.length / drawn.pixx;
    return { squares: drawn.pixs, columns: drawn.pixx, rows, tall: drawn.pixy / rows };
  }
  const squares = drawn.sbs.flatMap((modules, i) =>
    new Array<number>(modules).fill(i % 2 === 0 ? 1 : 0),
  );
  const columns = squares.length;
  return { squares, columns, rows: 1, tall: Math.round(columns * 0.35) };
}

function sheetOfCode(entry: CodeEntry, functions: boolean): Sheet {
  const { format, text, dark = DARK, light = LIGHT } = entry;
  const code = squaresOf(format, text, functions);
  const { margin } = WRITERS[format];
  const columns = code.columns + 2 * margin;
  const rows = code.rows * code.tall + 2 * margin;
  const sheet = { columns, rows, light: new Float32Array(columns * rows).fill(light) };
  for (let y = 0; y < code.rows * code.tall; y += 1) {
    for (let x = 0; x < code.columns; x += 1) {
      if (!code.squares[Math.floor(y / code.tall) * code.columns + x]) continue;
      sheet.light[(y + margin) * columns + x + margin] = dark;
    }
  }
  return sheet;
}

const WIDEST_LEAN = 0.5;

function sheetOfNothing(entry: EmptyEntry): Sheet {
  const { shows, module, dark = DARK, light = LIGHT, width = 1280, height = 960 } = entry;
  const random = randomFrom(entry.seed);
  const upTo = (from: number, to: number) => from + Math.floor(random() * (to - from + 1));
  // Whatever its turn and lean, it fills the picture.
  const side = Math.ceil(Math.hypot(width, height) / module / (1 - WIDEST_LEAN / 2)) + 4;
  const sheet = { columns: side, rows: side, light: new Float32Array(side * side).fill(light) };
  const ink = (x: number, y: number, brightness = dark) => {
    if (x >= 0 && y >= 0 && x < side && y < side) sheet.light[y * side + x] = brightness;
  };

  if (shows === 'text') {
    for (let top = 2; top < side; top += 11) {
      let start = 2;
      while (start < side) {
        for (let letters = upTo(2, 9); letters > 0; letters -= 1) {
          for (let strokes = upTo(2, 4); strokes > 0; strokes -= 1) {
            const kind = upTo(0, 3);
            const at = upTo(0, 2);
            for (let i = 0; i < (kind === 1 ? 5 : 7); i += 1) {
              if (kind === 0) ink(start + at * 2, top + i);
              else if (kind === 1) ink(start + i, top + at * 3);
              else if (kind === 2) ink(start + Math.round((i * 4) / 6), top + i);
              else ink(start + 4 - Math.round((i * 4) / 6), top + i);
            }
          }
          start += 7;
        }
        start += 5;
      }
    }
  } else if (shows === 'grid') {
    const across = upTo(3, 14);
    const down = upTo(3, 14);
    for (let y = 0; y < side; y += 1) {
      for (let x = 0; x < side; x += 1) if (x % across === 0 || y % down === 0) ink(x, y);
    }
  } else if (shows === 'stripes') {
    let black = true;
    for (let x = 0; x < side; black = !black) {
      for (let wide = upTo(1, 4); wide > 0; wide -= 1, x += 1) {
        if (black) for (let y = 0; y < side; y += 1) ink(x, y);
      }
    }
  } else if (shows === 'noise') {
    for (let i = 0; i < side * side; i += 1) if (random() < 0.5) sheet.light[i] = dark;
  } else {
    // Hills of brightness between points far apart, then blots with a soft rim.
    const apart = upTo(20, 60);
    const points = Math.ceil(side / apart) + 2;
    const high = Array.from({ length: points * points }, () => random());
    const soft = (t: number) => t * t * (3 - 2 * t);
    for (let y = 0; y < side; y += 1) {
      for (let x = 0; x < side; x += 1) {
        const [left, top] = [Math.floor(x / apart), Math.floor(y / apart)];
        const [u, v] = [soft((x % apart) / apart), soft((y % apart) / apart)];
        const at = (dx: number, dy: number) => high[(top + dy) * points + left + dx] ?? 0;
        const above = at(0, 0) * (1 - u) + at(1, 0) * u;
        const below = at(0, 1) * (1 - u) + at(1, 1) * u;
        ink(x, y, light - (light - dark) * 0.6 * (above * (1 - v) + below * v));
      }
    }
    for (let blots = upTo(20, 60); blots > 0; blots -= 1) {
      const [middleX, middleY, wide] = [upTo(0, side), upTo(0, side), upTo(3, 25)];
      for (let y = middleY - wide; y <= middleY + wide; y += 1) {
        for (let x = middleX - wide; x <= middleX + wide; x += 1) {
          const far = ((x - middleX) ** 2 + (y - middleY) ** 2) / wide ** 2;
          if (far >= 1 || x < 0 || y < 0 || x >= side || y >= side) continue;
          const was = sheet.light[y * side + x] ?? light;
          ink(x, y, was + (dark - was) * soft(1 - far));
        }
      }
    }
  }
  return sheet;
}

/** Sheet, shade, blur, noise, in this order. */
function photograph(sheet: Sheet, look: PictureLook): Pixels {
  const { width = 1280, height = 960, module, seed } = look;
  const { turn = 0, lean = 0, shade = 0, shadeTurn = 0, blur = 0, noise = 0 } = look;
  const { columns, rows } = sheet;
  if (lean > WIDEST_LEAN) throw new Error('The picture leans too far');
  let light = new Float32Array(width * height);

  const [cos, sin] = [cosOf(turn), sinOf(turn)];
  // What the samples of a line have in common.
  const lines = Array.from({ length: SAMPLES ** 2 }, () => ({ down: 0, across: 0, wide: 1 }));
  for (let py = 0; py < height; py += 1) {
    for (const [sample, line] of lines.entries()) {
      const y = py + (Math.floor(sample / SAMPLES) + 0.5) / SAMPLES - height / 2;
      line.down = y * cos;
      line.across = y * sin;
      line.wide = 1 + lean * (y / height);
    }
    for (let px = 0; px < width; px += 1) {
      const at = py * width + px;
      let sum = 0;
      for (let sample = 0; sample < SAMPLES ** 2; sample += 1) {
        const { down, across, wide } = lines[sample] as (typeof lines)[number];
        const x = (px + ((sample % SAMPLES) + 0.5) / SAMPLES - width / 2) / wide;
        const column = (x * cos + across) / module + columns / 2;
        const row = (down - x * sin) / module + rows / 2;
        if (column >= 0 && row >= 0 && column < columns && row < rows) {
          sum += sheet.light[Math.floor(row) * columns + Math.floor(column)] ?? 0;
          continue;
        }
        sum += TABLE;
        // A pixel is less than two modules wide: from here none of its samples reaches the sheet.
        if (column < -2 || row < -2 || column > columns + 2 || row > rows + 2) {
          sum = TABLE * SAMPLES ** 2;
          break;
        }
      }
      light[at] = sum / SAMPLES ** 2;
    }
  }
  const [edgeCos, edgeSin] = [cosOf(shadeTurn), sinOf(shadeTurn)];
  for (let y = 0; y < height && shade > 0; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const beyond = (y + 0.5 - height / 2) * edgeCos - (x + 0.5 - width / 2) * edgeSin > 0;
      const at = y * width + x;
      if (beyond) light[at] = (light[at] ?? 0) * (1 - shade);
    }
  }
  if (blur > 0) light = blurred(light, width, height, blur * module);

  const random = randomFrom(seed ^ 0x5bd1e995);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < light.length; i += 1) {
    let value = light[i] ?? 0;
    if (noise > 0) {
      // Six even numbers added up: nearly the bell curve, with a standard deviation of sqrt(1/2).
      let sum = -3;
      for (let n = 0; n < 6; n += 1) sum += random();
      value += sum * Math.SQRT2 * noise;
    }
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = Math.round(value);
    data[i * 4 + 3] = 255;
  }
  return { data, width, height };
}

/** The bell curve with the standard deviation `deviation` in pixels, along the lines, then down. */
function blurred(light: Float32Array, width: number, height: number, deviation: number) {
  const reach = Math.ceil(deviation * 3);
  const weights = Array.from({ length: 2 * reach + 1 }, (_, i) =>
    steady(Math.exp(-((i - reach) ** 2) / (2 * deviation ** 2))),
  );
  const whole = weights.reduce((sum, weight) => sum + weight, 0);
  const along = (from: Float32Array, step: number, length: number, next: number, lines: number) => {
    const to = new Float32Array(from.length);
    for (let line = 0; line < lines; line += 1) {
      for (let i = 0; i < length; i += 1) {
        let sum = 0;
        for (let k = -reach; k <= reach; k += 1) {
          const at = Math.min(length - 1, Math.max(0, i + k));
          sum += (weights[k + reach] ?? 0) * (from[line * next + at * step] ?? 0);
        }
        to[line * next + i * step] = sum / whole;
      }
    }
    return to;
  };
  return along(along(light, 1, width, width, height), width, height, 1, width);
}

/**
 * The picture of a code. `functions`: `^FNC1` in the text is that sign, `^ECI000026` says in which
 * letters the rest is written, and `^233` is one byte; without it they are letters like others.
 */
export function drawCode(entry: CodeEntry, functions = false): Pixels {
  return photograph(sheetOfCode(entry, functions), entry);
}

/** A picture in which there is no code. */
export function drawEmpty(entry: EmptyEntry): Pixels {
  return photograph(sheetOfNothing(entry), entry);
}
