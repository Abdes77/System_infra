// What a cell of a workbook looks like, as far as it decides whether a person sees its text: the
// size and colour of its font, the colour of its fill and whether its number format shows anything,
// and in which colour. Conditional formats are not judged.
import { format, formatColor } from 'numfmt';
import { ownText } from './cells.ts';
import { type Budget, ReadStop } from './limits.ts';
import { NumberFormats } from './xlsx-formats.ts';
import type { XmlEvents } from './xml.ts';

type Attribute = (name: string) => string | undefined;

/** Text smaller than this, in points, is not seen (as in `@erp/intake-docs`). */
export const MIN_POINTS = 2;
/** Colours that differ by no more in each channel look the same. */
const SAME_COLOR = 15;
/**
 * As many of each list as `NumberFormats` keeps formats; Excel opens no workbook with so many. One
 * with more is refused: a style that was not kept would show what it hides.
 */
export const MOST_LISTED = 100_000;
/** What one of them costs besides its elements, in steps. */
const STYLE_STEPS = 15;
/**
 * The format codes that are judged: Excel allows some 250. `numfmt` takes some 30 us for one it has
 * not seen, and 30,000 of them took 1.2 s and 190 MB.
 */
const MOST_JUDGED = 300;
/** `numfmt` takes up to 20 us for a value in a long code: so many characters of it are a step. */
const CHARACTERS_A_STEP = 5;
/** A code that may colour its text; a condition, a currency or a duration does not. */
const COLORED = /\[\s*(?:black|blue|cyan|green|magenta|red|white|yellow|colou?r\s*\d)/i;

export type Rgb = readonly [red: number, green: number, blue: number];

/**
 * A colour as a file says it; without any of them it is black. One that says several is judged by each
 * of them: programs differ in which they take, LibreOffice the one of the theme.
 */
export interface ColorRef {
  rgb?: Rgb;
  theme?: number;
  indexed?: number;
  tint?: number;
}

export interface Font {
  size?: number;
  color?: ColorRef;
}

/** `solid` is judged by its colour, `none` is white, any other pattern is not judged. */
interface Fill {
  pattern: 'none' | 'solid' | 'other';
  color?: ColorRef;
}

const BLACK: Rgb = [0, 0, 0];
const WHITE: Rgb = [255, 255, 255];
/** The colours a format names; the others are `[Color 1]` to `[Color 56]`. */
const NAMED: Readonly<Record<string, Rgb>> = {
  black: BLACK,
  blue: [0, 0, 255],
  cyan: [0, 255, 255],
  green: [0, 255, 0],
  magenta: [255, 0, 255],
  red: [255, 0, 0],
  white: WHITE,
  yellow: [255, 255, 0],
};
export const isSame = (a: Rgb, b: Rgb): boolean =>
  a.every((channel, i) => Math.abs(channel - (b[i] as number)) <= SAME_COLOR);
const isAmong = (color: Rgb, colors: readonly Rgb[]): boolean =>
  colors.some((other) => isSame(color, other));
/** The background of a cell without a fill. */
const NO_FILL: readonly Rgb[] = [WHITE];

export const hex = (text: string): Rgb | undefined => {
  if (!/^(?:[0-9a-f]{2})?[0-9a-f]{6}$/i.test(text)) return undefined;
  const n = Number.parseInt(text.slice(-6), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};
const colors = (list: string): Rgb[] => list.split(' ').map((c) => hex(c) as Rgb);

/** The indexed colours of Excel, 8 to 63; 0 to 7 repeat 8 to 15. 64 is black, 65 is white. */
const PALETTE = colors(
  '000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 800000 008000 000080 808000 800080 ' +
    '008080 C0C0C0 808080 9999FF 993366 FFFFCC CCFFFF 660066 FF8080 0066CC CCCCFF 000080 FF00FF ' +
    'FFFF00 00FFFF 800080 800000 008080 0000FF 00CCFF CCFFFF CCFFCC FFFF99 99CCFF FF99CC CC99FF ' +
    'FFCC99 3366FF 33CCCC 99CC00 FFCC00 FF9900 FF6600 666699 969696 003366 339966 003300 333300 ' +
    '993300 993366 333399 333333',
);
const INDEXED: readonly Rgb[] = [...PALETTE.slice(0, 8), ...PALETTE, BLACK, WHITE];

/** Excel's own twelve theme colours, in the order a `theme` attribute counts them. */
const THEME = colors(
  'FFFFFF 000000 E7E6E6 44546A 4472C4 ED7D31 A5A5A5 FFC000 5B9BD5 70AD47 0563C1 954F72',
);
const SYSTEM = new Map([
  ['window', WHITE],
  ['windowText', BLACK],
]);
const THEME_SLOTS =
  'lt1 dk1 lt2 dk2 accent1 accent2 accent3 accent4 accent5 accent6 hlink folHlink'.split(' ');

const number = (text: string | undefined): number | undefined => {
  const value = text === undefined || text === '' ? Number.NaN : Number(text);
  return Number.isFinite(value) ? value : undefined;
};

export function colorRef(attribute: Attribute): ColorRef {
  const rgb = hex(attribute('rgb') ?? '');
  const theme = number(attribute('theme'));
  const indexed = number(attribute('indexed'));
  const tint = number(attribute('tint'));
  return {
    ...(rgb && { rgb }),
    ...(theme !== undefined && { theme }),
    ...(indexed !== undefined && { indexed }),
    ...(tint && { tint }),
  };
}

/** A tint lightens or darkens the lightness of HSL (ECMA-376, 18.8.19). */
function tinted([r, g, b]: Rgb, tint: number): Rgb {
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  const light = (max + min) / 2;
  const spread = max - min;
  const saturation = spread === 0 ? 0 : spread / (1 - Math.abs(2 * light - 1));
  let hue = 0;
  if (spread) {
    if (max === r / 255) hue = (g - b) / 255 / spread;
    else if (max === g / 255) hue = (b - r) / 255 / spread + 2;
    else hue = (r - g) / 255 / spread + 4;
  }
  const t = Math.max(-1, Math.min(1, tint));
  const l = t < 0 ? light * (1 + t) : light * (1 - t) + t;
  const chroma = (1 - Math.abs(2 * l - 1)) * saturation;
  const channel = (n: number) => {
    const k = (n + hue * 2 + 12) % 12;
    return Math.round(255 * (l - (chroma / 2) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [channel(0), channel(8), channel(4)];
}

/** Read from `xl/styles.xml` and the theme part, as two sets of events. */
export class ShownStyles implements XmlEvents {
  readonly formats = new NumberFormats();
  readonly #budget: Budget;
  readonly #fonts: Font[] = [];
  readonly #fills: Fill[] = [];
  readonly #cells: { font: number; fill: number }[] = [];
  /** The styles these build on, for one that names no font or fill itself. */
  readonly #bases: { font: number; fill: number }[] = [];
  #codesListed = 0;
  readonly #indexed: Rgb[] = [];
  readonly #scheme = [...THEME];
  /** The font and fill that is open; none within the lists of other elements, such as `dxfs`. */
  #font: Font | undefined;
  #fill: Fill | undefined;
  #isScheme = false;
  #slot = -1;
  /** Per code of a format: what it shows nothing for, and whether it may colour a text. */
  readonly #codes = new Map<string, { text: boolean; some: boolean; isColored: boolean }>();

  constructor(budget: Budget) {
    this.#budget = budget;
  }

  #list<T>(list: T[], item: T): T {
    if (list.length >= MOST_LISTED) throw new ReadStop('too_many_cells', 'styles');
    this.#budget.takeSteps(STYLE_STEPS);
    list.push(item);
    return item;
  }

  open(name: string, parent: string, attribute: Attribute): void {
    if (name === 'numFmt' && ++this.#codesListed > MOST_LISTED)
      throw new ReadStop('too_many_cells', 'styles');
    this.formats.open(name, parent, attribute);
    if (name === 'font') {
      this.#font = parent === 'fonts' ? this.#list(this.#fonts, {}) : undefined;
    } else if (parent === 'font' && this.#font) setFont(this.#font, name, attribute);
    else if (name === 'fill') {
      this.#fill = parent === 'fills' ? this.#list(this.#fills, { pattern: 'none' }) : undefined;
    } else if (name === 'patternFill' && parent === 'fill' && this.#fill) {
      const type = attribute('patternType') ?? 'none';
      this.#fill.pattern = type === 'none' || type === 'solid' ? type : 'other';
    } else if (name === 'fgColor' && parent === 'patternFill' && this.#fill)
      this.#fill.color = colorRef(attribute);
    else if (name === 'gradientFill' && this.#fill) this.#fill.pattern = 'other';
    else if (name === 'xf' && (parent === 'cellXfs' || parent === 'cellStyleXfs')) {
      const base = parent === 'cellXfs' ? this.#bases[Number(attribute('xfId'))] : undefined;
      this.#list(parent === 'cellXfs' ? this.#cells : this.#bases, {
        font: Number(attribute('fontId') ?? base?.font ?? 0),
        fill: Number(attribute('fillId') ?? base?.fill ?? 0),
      });
    } else if (name === 'rgbColor' && parent === 'indexedColors' && this.#indexed.length < 66)
      this.#indexed.push(hex(attribute('rgb') ?? '') ?? BLACK);
  }

  /** The events of the theme part. */
  readonly theme: XmlEvents = {
    open: (name, parent, attribute) => {
      // A theme may hold further schemes, for a chart or a picture, which cells do not use.
      if (name === 'clrScheme') this.#isScheme = parent === 'themeElements';
      else if (parent === 'clrScheme') this.#slot = this.#isScheme ? THEME_SLOTS.indexOf(name) : -1;
      else if (this.#slot >= 0 && THEME_SLOTS[this.#slot] === parent) {
        const value = attribute('val') ?? '';
        // `lastClr` is what the colour of the system was for the writer, not what it is.
        const color =
          name === 'sysClr'
            ? (SYSTEM.get(value) ?? hex(attribute('lastClr') ?? ''))
            : name === 'srgbClr'
              ? hex(value)
              : undefined;
        if (color) this.#scheme[this.#slot] = color;
      }
    },
  };

  /** The index of a style that exists; a cell without one, or with one that does not, has 0. */
  styleOf(s: string | undefined): number {
    const index = s === undefined ? 0 : Number(s);
    return this.#cells[index] ? index : 0;
  }

  fontOf(style: number): Font {
    return this.#fonts[this.#cells[style]?.font ?? 0] ?? {};
  }

  /** Each colour a reference may stand for; most say one. */
  #colors(ref: ColorRef | undefined): readonly Rgb[] {
    if (!ref) return [BLACK];
    const { rgb, theme, indexed, tint } = ref;
    const found: Rgb[] = [];
    const add = (color: Rgb | undefined) => {
      if (color) found.push(tint ? tinted(color, tint) : color);
    };
    if (theme !== undefined) add(this.#scheme[theme]);
    add(rgb);
    // Beside the one of a theme it is the colour with its tint already.
    if (rgb && tint && theme !== undefined) found.push(rgb);
    if (indexed !== undefined) add(this.#indexed[indexed] ?? INDEXED[indexed]);
    if (!found.length) add(BLACK);
    return found;
  }

  /** The colour behind the text of a cell, or `null` for a pattern that is not judged. */
  background(style: number): readonly Rgb[] | null {
    const fill = this.#fills[this.#cells[style]?.fill ?? 0];
    if (!fill || fill.pattern === 'none') return NO_FILL;
    return fill.pattern === 'solid' ? this.#colors(fill.color) : null;
  }

  /** Whether text in this font is seen on this background. */
  isSeen(font: Font, background: readonly Rgb[] | null): boolean {
    if (font.size !== undefined && font.size < MIN_POINTS) return false;
    if (!background) return true;
    return !this.#colors(font.color).some((color) => isAmong(color, background));
  }

  /** The colour a format gives a value, when it gives one; `[Color n]` is the indexed n + 7. */
  #formatRgb(code: string, value: number | string): Rgb | undefined {
    let color: string | number | undefined;
    try {
      color = formatColor(code, value, { indexColors: false });
    } catch {
      return undefined;
    }
    if (typeof color === 'string') return NAMED[color.toLowerCase()];
    return color === undefined ? undefined : (this.#indexed[color + 7] ?? INDEXED[color + 7]);
  }

  /**
   * Whether the format of a style keeps a value, a number or any text (`null`), from being seen: it
   * gives nothing for it, or other words than the text, or colours it like the fill. A code that cannot be read hides
   * nothing. One longer than Excel takes, and one past the most that are judged, hide their cells:
   * too much left out is right.
   */
  formatHides(style: number, value: number | null): boolean {
    if (this.formats.isTooLong(style)) return true;
    const code = this.formats.codeOf(style);
    if (!code) return false;
    let known = this.#codes.get(code);
    if (!known) {
      if (this.#codes.size >= MOST_JUDGED) return true;
      const text = !showsText(code);
      const some = code.includes(';') || isBlank(code, 0) || isBlank(code, 1);
      known = { text, some, isColored: COLORED.test(code) };
      this.#codes.set(ownText(code), known);
    }
    if ((known.some && value !== null) || known.isColored)
      this.#budget.takeSteps(Math.ceil(code.length / CHARACTERS_A_STEP));
    if (value === null ? known.text : known.some && isBlank(code, value)) return true;
    if (!known.isColored) return false;
    const color = this.#formatRgb(code, value ?? 'x');
    const background = color && this.background(style);
    return !!color && !!background && isAmong(color, background);
  }
}

function isBlank(code: string, value: number): boolean {
  try {
    return format(code, value).trim() === '';
  } catch {
    return false;
  }
}

/** A character no format has of its own. */
const MARK = '\u0001';

/** Whether the text itself is among what a code gives for it: `;;;"ok"` shows `ok` for any text. */
function showsText(code: string): boolean {
  try {
    return format(code, MARK).includes(MARK);
  } catch {
    return true;
  }
}

/** A child of `<font>` or `<rPr>`. */
export function setFont(font: Font, name: string, attribute: Attribute): void {
  if (name === 'sz') {
    const size = number(attribute('val'));
    if (size !== undefined) font.size = size;
  } else if (name === 'color') font.color = colorRef(attribute);
}
