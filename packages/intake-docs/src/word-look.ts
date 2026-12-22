// How the text of a Word file looks, as far as a person must see it: what a run, a paragraph and a
// table say themselves and through their styles (docs/design/part-40-documents.md D8).
import type { Visitor, XmlElement } from './word-xml.ts';

/** Six hexadecimal digits. */
type Color = string;
/** What stands behind a text: a colour, a `pattern` nobody can name the colour of, or, said
 * outright, nothing (null). */
export type Shade = Color | 'pattern' | null;

/** What a run says of itself. What is not said is not there: then the next one decides. */
export interface RunLook {
  hidden?: boolean;
  /** Points: for most letters, and for those of Arabic, Hebrew and the like. */
  size?: number;
  complexSize?: number;
  isComplex?: boolean;
  /** Null for the automatic one, which is always seen. */
  color?: Color | null;
  shade?: Shade;
  /** The id of its character style. */
  style?: string;
}
export interface ParagraphLook {
  shade?: Shade;
  /** From 0; 9 is the text. */
  outline?: number;
  /** The number of its list; '0' for none. */
  list?: string;
}

const WHITE: Color = 'FFFFFF';
const BLACK: Color = '000000';
/** Two colours no further apart in red, green and blue are one to the eye, as in html-style.ts. */
const SAME_COLOR = 15;
/** Smaller text is hidden. */
const MIN_POINTS = 2;

const channels = (color: Color): number[] =>
  [0, 2, 4].map((at) => Number.parseInt(color.slice(at, at + 2), 16));
const isSame = (a: Color, b: Color): boolean => {
  const other = channels(b);
  return channels(a).every((value, i) => Math.abs(value - (other[i] as number)) <= SAME_COLOR);
};

/** A setting such as `w:vanish` is on unless it says it is off. */
export const isOn = (element: XmlElement): boolean =>
  !/^(?:0|false|off)$/.test(element.get('w:val') ?? '');

/** The colour that `val` names, or the theme colour `theme` with its tint and shade. Of the theme
 * only its white and its black are known; for the others the file names the colour too. */
function colorOf(element: XmlElement, val: string, theme: string): Color | null {
  const themed = element.get(`w:${theme}Color`) ?? element.get(`w:${theme}`);
  const base = /^(?:background|light)1$/.test(themed ?? '')
    ? 255
    : /^(?:text|dark)1$/.test(themed ?? '')
      ? 0
      : null;
  if (base !== null) {
    const part = (name: string) => {
      const value = Number.parseInt(element.get(`w:${theme}${name}`) ?? 'FF', 16);
      return value >= 0 && value <= 255 ? value / 255 : 1;
    };
    const gray = Math.round(255 - (255 - base * part('Shade')) * part('Tint'));
    return gray.toString(16).padStart(2, '0').repeat(3);
  }
  const own = element.get(`w:${val}`) ?? '';
  return /^[0-9a-f]{6}$/i.test(own) ? own : null;
}

export function shadeOf(element: XmlElement): Shade {
  const kind = element.get('w:val') ?? 'clear';
  if (kind === 'nil') return null;
  const fill = colorOf(element, 'fill', 'themeFill');
  if (kind === 'clear') return fill;
  if (kind === 'solid') return colorOf(element, 'color', 'theme') ?? BLACK;
  return 'pattern';
}

/** Points; a bare number counts halves of them. */
function pointsOf(element: XmlElement): number | undefined {
  const [, number = '', unit] =
    /^(\d+(?:\.\d+)?)(mm|cm|in|pt|pc|pi)?$/.exec(element.get('w:val') ?? '') ?? [];
  if (number === '') return undefined;
  const units: Record<string, number> = {
    mm: 72 / 25.4,
    cm: 72 / 2.54,
    in: 72,
    pt: 1,
    pc: 12,
    pi: 12,
  };
  return Number(number) * (unit ? (units[unit] as number) : 0.5);
}

/** Takes one element of a `w:rPr`. */
export function addToRun(look: RunLook, element: XmlElement): void {
  switch (element.name) {
    case 'w:vanish':
      look.hidden = isOn(element);
      break;
    case 'w:rtl':
    case 'w:cs':
      look.isComplex = isOn(element) || look.isComplex === true;
      break;
    case 'w:sz':
    case 'w:szCs': {
      const points = pointsOf(element);
      if (points !== undefined) look[element.name === 'w:sz' ? 'size' : 'complexSize'] = points;
      break;
    }
    case 'w:color':
      look.color = colorOf(element, 'val', 'theme');
      break;
    case 'w:highlight': {
      const name = element.get('w:val');
      if (name === 'white') look.shade = WHITE;
      else if (name === 'black') look.shade = BLACK;
      else if (name && name !== 'none') look.shade = 'pattern';
      break;
    }
    case 'w:shd':
      // A highlight lies over it.
      if (look.shade === undefined || look.shade === null) look.shade = shadeOf(element);
      break;
    case 'w:rStyle':
      look.style = element.get('w:val') ?? '';
      break;
  }
}

/** Takes one element of a `w:pPr`. */
export function addToParagraph(look: ParagraphLook, element: XmlElement): void {
  if (element.name === 'w:shd') look.shade = shadeOf(element);
  else if (element.name === 'w:numId') look.list = element.get('w:val') ?? '0';
  else if (element.name === 'w:outlineLvl') look.outline = Number(element.get('w:val'));
}

// ---------- styles ----------

export interface Style {
  run: RunLook;
  paragraph: ParagraphLook;
  /** By its name, or by that of a style it is based on. */
  isHeading: boolean;
  /** It gives a cell, a row or the whole table a shading other than white. */
  shades: boolean;
}
interface Said extends Style {
  type: string;
  basedOn: string | undefined;
}

export const NO_STYLE: Style = { run: {}, paragraph: {}, isHeading: false, shades: false };

/** The styles of a file; it goes through their part itself. */
export class Styles implements Visitor {
  readonly defaults: RunLook = {};
  readonly #said = new Map<string, Said>();
  readonly #whole = new Map<Said, Style>();
  /** The ids of the styles that hold when none is named, by type. */
  readonly #default = new Map<string, string>();
  #open: Said | null = null;

  open(element: XmlElement): (() => void) | false | undefined {
    const { name, parent } = element;
    const said = this.#open;
    switch (name) {
      case 'w:style': {
        const type = element.get('w:type') ?? 'paragraph';
        const id = element.get('w:styleId') ?? '';
        this.#open = {
          type,
          basedOn: undefined,
          run: {},
          paragraph: {},
          isHeading: false,
          shades: false,
        };
        this.#said.set(id, this.#open);
        if (/^(?:1|true|on)$/.test(element.get('w:default') ?? '')) this.#default.set(type, id);
        return () => {
          this.#open = null;
        };
      }
      case 'w:name':
        if (said) said.isHeading = /^(?:heading [1-9]|title)$/i.test(element.get('w:val') ?? '');
        return undefined;
      case 'w:basedOn':
        if (said) said.basedOn = element.get('w:val');
        return undefined;
      case 'w:rPrChange':
      case 'w:pPrChange':
        return false;
    }
    if (said && name === 'w:shd' && parent?.name !== 'w:rPr') {
      const shade = shadeOf(element);
      if (shade !== null && (shade === 'pattern' || !isSame(shade, WHITE))) said.shades = true;
    }
    const group = parent?.name === 'w:numPr' ? parent.parent : parent;
    const owner = group?.parent;
    if (group?.name === 'w:rPr') {
      if (owner?.name === 'w:rPrDefault') addToRun(this.defaults, element);
      // What a table style says of its first row or last column alone is not followed.
      else if (said && (owner?.name === 'w:style' || isWholeTable(owner)))
        addToRun(said.run, element);
    } else if (said && group?.name === 'w:pPr' && owner?.name === 'w:style') {
      addToParagraph(said.paragraph, element);
    }
    return undefined;
  }

  /** A style with all it is based on, the nearest one deciding. Without an id, or with one of
   * another type, it is the one that holds when none is named. */
  find(type: 'paragraph' | 'character' | 'table', id?: string): Style {
    let said = id === undefined ? undefined : this.#said.get(id);
    if (said?.type !== type) said = this.#said.get(this.#default.get(type) ?? '');
    const chain = new Set<Said>();
    // One that comes again closes a circle: there the chain ends.
    while (said && !chain.has(said) && !this.#whole.has(said)) {
      chain.add(said);
      said = said.basedOn === undefined ? undefined : this.#said.get(said.basedOn);
    }
    let whole = (said && this.#whole.get(said)) ?? NO_STYLE;
    for (const own of [...chain].reverse()) {
      whole = {
        run: { ...whole.run, ...own.run },
        paragraph: { ...whole.paragraph, ...own.paragraph },
        isHeading: whole.isHeading || own.isHeading,
        shades: whole.shades || own.shades,
      };
      this.#whole.set(own, whole);
    }
    return whole;
  }
}

const isWholeTable = (element: XmlElement | null | undefined): boolean =>
  element?.name === 'w:tblStylePr' && element.get('w:type') === 'wholeTable';

// ---------- what a person sees ----------

/** The value of the first look that says one. */
export function nearest<K extends keyof RunLook>(looks: RunLook[], key: K): RunLook[K] | undefined {
  return looks.find((look) => look[key] !== undefined)?.[key];
}

/** Too small to be read. */
export function isTiny(looks: RunLook[]): boolean {
  const key = nearest(looks, 'isComplex') ? 'complexSize' : 'size';
  return (nearest(looks, key) ?? 10) < MIN_POINTS;
}

/** In the colour of what is behind it; without a shading that is white. */
export function isBlank(looks: RunLook[], behind: Shade): boolean {
  const color = nearest(looks, 'color');
  return !!color && behind !== 'pattern' && isSame(color, behind ?? WHITE);
}
