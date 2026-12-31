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
  /** Painted with nothing, by the text effects of later Words. */
  isClear?: boolean;
  /** Of a filling that goes over from colour to colour: how many of them, and how many are glass. */
  stops?: { all: number; clear: number };
  /** Drawn around its letters or beside them: one can read letters of no colour by it. */
  hasOutline?: boolean;
  hasShadow?: boolean;
  /** How wide its letters are, in percent. */
  scale?: number;
  /** The id of its character style. */
  style?: string;
}
export interface ParagraphLook {
  shade?: Shade;
  /** From 0; 9 is the text. */
  outline?: number;
  /** The number of its list; '0' for none. */
  list?: string;
  /** Its lines are of a fixed height in which nothing can be read. */
  isFlat?: boolean;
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

const hexOf = (parts: number[]): Color =>
  parts
    .map((value) => Math.round(Math.min(255, Math.max(0, value))))
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('');
const isColor = (value: string | undefined): value is Color => /^[0-9a-f]{6}$/i.test(value ?? '');

/** The short names of the theme's colours, by the long ones that a text uses. */
const SHORT: ReadonlyMap<string, string> = new Map(
  ['dark1 dk1', 'light1 lt1', 'dark2 dk2', 'light2 lt2', 'hyperlink hlink']
    .concat(['followedHyperlink folHlink', 'text1 t1', 'background1 bg1', 'text2 t2'])
    .concat(['background2 bg2', 'tx1 t1', 'tx2 t2'])
    .map((pair) => pair.split(' ') as [string, string]),
);
const shortOf = (name: string): string => SHORT.get(name) ?? name;

/** The colours a file gives to the names of its theme. Word goes by them and not by the colour that
 * is written beside such a name. */
export class Theme implements Visitor {
  readonly #colors = new Map([
    ['dk1', BLACK],
    ['lt1', WHITE],
  ]);
  readonly #meant = new Map(
    ['t1 dk1', 'bg1 lt1', 't2 dk2', 'bg2 lt2'].map((p) => p.split(' ') as [string, string]),
  );

  /** Goes through the part of the theme. */
  open({ name, parent, attributes }: XmlElement): undefined {
    if (parent?.parent?.name !== 'a:clrScheme') return;
    const color = name === 'a:sysClr' ? attributes.lastClr : attributes.val;
    if (isColor(color)) this.#colors.set(parent.name.slice(2), color);
  }

  /** Takes `w:clrSchemeMapping` of the settings: what the text and the background are. */
  map(element: XmlElement): void {
    for (const name of ['t1', 'bg1', 't2', 'bg2']) {
      const meant = element.get(`w:${name}`);
      if (meant) this.#meant.set(name, shortOf(meant));
    }
  }

  color(name: string): Color | undefined {
    const short = shortOf(name);
    return this.#colors.get(this.#meant.get(short) ?? short);
  }
}

/** The colour that `val` names, or the theme colour `kind` with its tint and shade. */
function colorOf(element: XmlElement, val: string, kind: string, theme: Theme): Color | null {
  const base = theme.color(element.get(`w:${kind}Color`) ?? element.get(`w:${kind}`) ?? '');
  if (base !== undefined) {
    const part = (name: string) => {
      const value = Number.parseInt(element.get(`w:${kind}${name}`) ?? 'FF', 16);
      return value >= 0 && value <= 255 ? value / 255 : 1;
    };
    const [shade, tint] = [part('Shade'), part('Tint')];
    return hexOf(channels(base).map((value) => 255 - (255 - value * shade) * tint));
  }
  const own = element.get(`w:${val}`);
  return isColor(own) ? own : null;
}

export function shadeOf(element: XmlElement, theme: Theme): Shade {
  const kind = element.get('w:val') ?? 'clear';
  if (kind === 'nil') return null;
  const fill = colorOf(element, 'fill', 'themeFill', theme);
  if (kind === 'clear') return fill;
  if (kind === 'solid') return colorOf(element, 'color', 'theme', theme) ?? BLACK;
  return 'pattern';
}

const UNITS: Readonly<Record<string, number>> = {
  mm: 72 / 25.4,
  cm: 72 / 2.54,
  in: 72,
  pt: 1,
  pc: 12,
  pi: 12,
};

/** Points; a bare number counts parts of them, `bare` each. */
function pointsOf(length: string | undefined, bare: number): number | undefined {
  const [, number = '', unit = ''] =
    /^(\d+(?:\.\d+)?)(mm|cm|in|pt|pc|pi)?$/.exec(length ?? '') ?? [];
  return number === '' ? undefined : Number(number) * (UNITS[unit] ?? bare);
}

/** Of so much transparency, in thousandths of a percent, a text is not seen: as in html-style.ts. */
const CLEAR = 94_000;

/** Text effects that show where the letters are. */
const SHADOWS = new Set(['other:glow', 'other:shadow', 'other:reflection']);

/** Takes one element of a text effect. `w14:textFill` lies over the colour of the text. */
function addEffect(look: RunLook, element: XmlElement, theme: Theme): void {
  const { name } = element;
  const around: string[] = [];
  // A file can open a thousand elements in each other; no filling is that deep.
  for (
    let at = element.parent;
    at?.name.startsWith('other:') && around.length < 6;
    at = at.parent
  ) {
    around.push(at.name);
  }
  if (around.length === 0) {
    if (name === 'other:textOutline') look.hasOutline = true;
    else if (SHADOWS.has(name)) look.hasShadow = true;
  } else if (around.at(-1) === 'other:textOutline' && name === 'other:noFill') {
    look.hasOutline = false;
  }
  if (around.at(-1) !== 'other:textFill') return;
  const val = element.get('other:val') ?? '';
  const inGradient = around.at(-2) === 'other:gradFill';
  // In a gradient a colour stands in a stop of a list of them.
  const depth = around.length - (inGradient ? 2 : 0);
  if (name === 'other:noFill') look.isClear = true;
  else if (name === 'other:gradFill') look.stops = { all: 0, clear: 0 };
  else if (/^other:(?:srgb|scheme|sys|prst)Clr$/.test(name) && depth === 2) {
    const color = isColor(val) ? val : (theme.color(val) ?? null);
    const isNext = inGradient && look.stops && look.stops.all++ > 0;
    if (!isNext) look.color = color;
    else if (!look.color || !color || !isSame(look.color, color)) look.color = null;
    look.isClear = false;
  } else if (depth === 3) {
    if (name === 'other:alpha') {
      const isGlass = Number(val) >= CLEAR;
      if (!inGradient) look.isClear = isGlass;
      else if (look.stops && isGlass) look.isClear = ++look.stops.clear === look.stops.all;
    } else if (look.color) {
      // Of a gradient the first colour is no longer known here.
      look.color = inGradient ? null : changed(look.color, name, Number(val) / 100_000);
    }
  }
}

/** Lighter or darker, as a file says it of a colour of its theme; exact for the greys. */
function changed(color: Color, how: string, by: number): Color {
  if (!Number.isFinite(by)) return color;
  const change = {
    'other:lumMod': (value: number) => value * by,
    'other:lumOff': (value: number) => value + 255 * by,
    'other:shade': (value: number) => value * by,
    'other:tint': (value: number) => 255 - (255 - value) * by,
  }[how];
  return change ? hexOf(channels(color).map(change)) : color;
}

/** Takes one element of a `w:rPr`, or of what stands in it. */
export function addToRun(look: RunLook, element: XmlElement, theme: Theme): void {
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
      const points = pointsOf(element.get('w:val'), 1 / 2);
      if (points !== undefined) look[element.name === 'w:sz' ? 'size' : 'complexSize'] = points;
      break;
    }
    case 'w:color':
      look.color = colorOf(element, 'val', 'theme', theme);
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
      if (look.shade === undefined || look.shade === null) look.shade = shadeOf(element, theme);
      break;
    case 'w:w':
      look.scale = Number.parseFloat(element.get('w:val') ?? '') || 100;
      break;
    case 'w:outline':
      look.hasOutline = isOn(element);
      break;
    case 'w:shadow':
    case 'w:emboss':
    case 'w:imprint':
      look.hasShadow = isOn(element) || look.hasShadow === true;
      break;
    case 'w:rStyle':
      look.style = element.get('w:val') ?? '';
      break;
    default:
      if (element.name.startsWith('other:')) addEffect(look, element, theme);
  }
}

/** Takes one element of a `w:pPr`. */
export function addToParagraph(look: ParagraphLook, element: XmlElement, theme: Theme): void {
  if (element.name === 'w:shd') look.shade = shadeOf(element, theme);
  else if (element.name === 'w:spacing' && element.get('w:line') !== undefined) {
    // Without a rule the height is a part of the usual one.
    look.isFlat = element.get('w:lineRule') === 'exact' && isLow(element.get('w:line'));
  } else if (element.name === 'w:numId') look.list = element.get('w:val') ?? '0';
  else if (element.name === 'w:outlineLvl') look.outline = Number(element.get('w:val'));
}

/** A height in twentieths of a point, or with its unit, in which nothing can be read. */
export const isLow = (height: string | undefined): boolean => {
  const points = pointsOf(height, 1 / 20);
  return points !== undefined && points > 0 && points < MIN_POINTS;
};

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
  readonly paragraph: ParagraphLook = {};
  readonly theme: Theme;
  readonly #said = new Map<string, Said>();
  readonly #whole = new Map<Said, Style>();
  /** The ids of the styles that hold when none is named, by type. */
  readonly #default = new Map<string, string>();
  #open: Said | null = null;

  constructor(theme: Theme) {
    this.theme = theme;
  }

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
      const shade = shadeOf(element, this.theme);
      if (shade !== null && (shade === 'pattern' || !isSame(shade, WHITE))) said.shades = true;
    }
    let group = parent?.name === 'w:numPr' ? parent.parent : parent;
    while (group?.name.startsWith('other:')) group = group.parent;
    const owner = group?.parent;
    if (group?.name === 'w:rPr') {
      if (owner?.name === 'w:rPrDefault') addToRun(this.defaults, element, this.theme);
      // What a table style says of its first row or last column alone is not followed.
      else if (said && (owner?.name === 'w:style' || isWholeTable(owner)))
        addToRun(said.run, element, this.theme);
    } else if (group?.name === 'w:pPr') {
      if (owner?.name === 'w:pPrDefault') addToParagraph(this.paragraph, element, this.theme);
      else if (said && owner?.name === 'w:style')
        addToParagraph(said.paragraph, element, this.theme);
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
  // Or so narrow, as text of a PDF can be.
  const scale = Math.min(100, nearest(looks, 'scale') ?? 100) / 100;
  return (nearest(looks, key) ?? 10) * scale < MIN_POINTS;
}

/** In the colour of what is behind it, without a shading that is white; or in none. */
export function isBlank(looks: RunLook[], behind: Shade): boolean {
  if (nearest(looks, 'isClear')) return true;
  const color = nearest(looks, 'color');
  return !!color && behind !== 'pattern' && isSame(color, behind ?? WHITE);
}

/** What is drawn around letters that are blank themselves may show them. */
export const hasEdge = (looks: RunLook[]): boolean =>
  nearest(looks, 'hasOutline') === true || nearest(looks, 'hasShadow') === true;
