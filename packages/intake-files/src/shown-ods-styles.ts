// The styles of an OpenDocument spreadsheet, as far as they decide whether a person sees a text:
// of a cell, paragraph and span the size, colour and background of the text, of a sheet, row and
// column whether they are shown, and of a number style whether it gives anything, and in which
// colour. Where programs read a file differently, a text is seen only when all of them show it.
// Conditional styles (`style:map` of a cell style) are not judged.
import { EntryFault } from './archive.ts';
import { cutText, ownText } from './cells.ts';
import { ReadStop } from './limits.ts';
import type { ScanBudget } from './shown-sheet.ts';
import { hex, isSame, MIN_POINTS, MOST_LISTED, type Rgb } from './shown-styles.ts';
import type { Namespaces, XmlEvents } from './xml.ts';

export type Attribute = (name: string) => string | undefined;

const OASIS = 'urn:oasis:names:tc:opendocument:xmlns:';
/**
 * Anybody may add elements and attributes of other name spaces, which no program shows or obeys: a
 * `zz:color` hides nothing. LibreOffice takes `:table:1.7` for `:table:1.0`.
 */
export const NAMESPACES: Namespaces = {
  prefixes: {
    [`${OASIS}office:1.0`]: 'office',
    [`${OASIS}style:1.0`]: 'style',
    [`${OASIS}table:1.0`]: 'table',
    [`${OASIS}text:1.0`]: 'text',
    [`${OASIS}datastyle:1.0`]: 'number',
    [`${OASIS}xsl-fo-compatible:1.0`]: 'fo',
    'http://www.w3.org/1999/XSL/Format': 'fo',
  },
  alike:
    /^\s*(?:urn:oasis:names:tc:[^:]*:xmlns:(?:office|style|table|text|datastyle|xsl-fo-compatible):|http:\/\/www\.w3\.org\/\d+\/XSL\/Format)/i,
};

/** What a style says itself, or together with its parents. */
interface Props {
  color?: Rgb;
  /** Of a cell; `transparent` is white. */
  back?: Rgb | 'transparent';
  /** The background of the text itself. */
  mark?: Rgb;
  /** In points; `percent` of the size around while none is known. */
  size?: number;
  percent?: number;
  /** `text:display="none"`. */
  none?: boolean;
  /** The number style of a cell style. */
  data?: DataStyle;
  isShown?: boolean;
  /** A row of no height or a column of no width. */
  isFlat?: boolean;
  /** Its content is hidden while the sheet is protected. */
  isSecret?: boolean;
}

interface Style {
  parent: string | undefined;
  /** The name of the number style, which may stand behind this one. */
  data: string | undefined;
  isCommon: boolean;
  own: Props;
  resolved?: Props;
}

interface DataStyle {
  isCommon: boolean;
  isText: boolean;
  /** Whether it gives anything, and whether it gives the text of a cell. */
  hasContent: boolean;
  hasText: boolean;
  color?: Rgb;
  /** The sections of a format: the style for the values a condition holds for. */
  maps: { operator: string; limit: number; name: string }[];
}

/** How a text of a cell looks. */
export interface Look {
  color: Rgb;
  back: Rgb;
  /** LibreOffice does not show the background of a text in a cell: it can only hide. */
  mark: Rgb | undefined;
  size: number | undefined;
  none: boolean;
  data: DataStyle | undefined;
  isSecret: boolean;
}
/** The ways programs may show one text. */
export type Looks = readonly Look[];

const NO_PROPS: Readonly<Props> = {};
const BLACK: Rgb = [0, 0, 0];
const WHITE: Rgb = [255, 255, 255];
/** The size of a text of which no style says one. */
const USUAL_POINTS = 10;
const POINTS: Readonly<Record<string, number>> = {
  pt: 1,
  pc: 12,
  in: 72,
  cm: 72 / 2.54,
  mm: 72 / 25.4,
  px: 0.75,
};
const MOST_MAPS = 10;
/** What a style costs besides its elements, and again when it is worked out, in steps. */
const STYLE_STEPS = 23;
const RESOLVE_STEPS = 8;
/** What each further look of a text costs, which is an object of its own. */
const LOOK_STEPS = 6;
/** No program writes a style with so many parents; walking 100,000 of them took 100 ms. */
const MOST_PARENTS = 100;
const DATA_STYLES = new Set(
  'number currency percentage date time boolean text'.split(' ').map((n) => `number:${n}-style`),
);
const CONDITION = /^\s*value\(\)\s*(>=|<=|!=|<>|=|<|>)\s*(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)\s*$/i;
/** The names of the number styles and styles are kept as long as Excel takes a format. */
const LONGEST_NAME = 255;
/** The style of a cell that names none, and what each style of a cell builds on. */
const DEFAULT = 'Default';

const nameOf = (text: string): string => ownText(cutText(text, LONGEST_NAME));

/** As LibreOffice reads it: `1`, `1.pt`, `1PT` and `0.01inch` are sizes too. */
function sizeOf(props: Props, text: string): void {
  const [, number = '', unit = ''] = /^\s*(-?\d*\.?\d*)\s*(%|[a-z]{0,2})/i.exec(text) ?? [];
  const value = number === '' ? Number.NaN : Number(number);
  if (Number.isNaN(value)) return;
  // LibreOffice takes no share of a cell's size, so that one cannot make a text larger.
  if (unit === '%') props.percent = Math.min(value, 100);
  else props.size = value * (POINTS[unit.toLowerCase()] ?? 1);
}

/** A colour of any other form is none, and that of the parent holds. */
const colorOf = (text: string | undefined): Rgb | undefined =>
  text?.length === 7 && text.startsWith('#') ? hex(text.slice(1)) : undefined;

/** The properties of a style that decide what is seen. */
function setProps(props: Props, element: string, attribute: Attribute): void {
  if (element === 'style:text-properties') {
    const color = colorOf(attribute('fo:color'));
    if (color) props.color = color;
    if (attribute('style:use-window-font-color') === 'true') props.color = BLACK;
    const size = attribute('fo:font-size');
    if (size !== undefined) sizeOf(props, size);
    const display = attribute('text:display');
    if (display !== undefined) props.none = display === 'none';
    const mark = colorOf(attribute('fo:background-color'));
    if (mark) props.mark = mark;
  } else if (element === 'style:table-cell-properties') {
    const back = attribute('fo:background-color');
    const color = back === 'transparent' ? back : colorOf(back);
    if (color) props.back = color;
    const protect = attribute('style:cell-protect');
    if (protect !== undefined) props.isSecret = protect.includes('hidden-and-protected');
  } else if (element === 'style:table-properties') {
    const display = attribute('table:display');
    if (display !== undefined) props.isShown = display !== 'false';
  } else if (element === 'style:table-row-properties') {
    const height = attribute('style:row-height');
    if (height !== undefined) props.isFlat = Number.parseFloat(height) === 0;
  } else if (element === 'style:table-column-properties') {
    const width = attribute('style:column-width');
    if (width !== undefined) props.isFlat = Number.parseFloat(width) === 0;
  }
}

function merged(base: Props, own: Props): Props {
  const all = { ...base, ...own };
  if (own.size !== undefined) delete all.percent;
  else if (own.percent !== undefined) {
    if (base.size === undefined) all.percent = ((base.percent ?? 100) * own.percent) / 100;
    else {
      all.size = (base.size * own.percent) / 100;
      delete all.percent;
    }
  }
  return all;
}

/** Styles by family and name; a name made of both for each of 100,000 took 40 ms. */
class NamedStyles {
  readonly #families = new Map<string, Map<string, Style>>();

  get(family: string, name: string): Style | undefined {
    return this.#families.get(family)?.get(name);
  }

  add(family: string, name: string, style: Style): void {
    let styles = this.#families.get(family);
    if (!styles) {
      styles = new Map();
      this.#families.set(family, styles);
    }
    // Of two styles of one name each program takes another, and one of them may hide.
    if (styles.has(name)) throw new EntryFault('corrupt');
    styles.set(name, style);
  }
}

/** The styles of one file: `automatic` ones of the content, and the `common` ones. */
export class OdsStyles {
  readonly #budget: ScanBudget;
  /** An automatic style is found before a common one of its name. */
  readonly #automatic = new NamedStyles();
  readonly #common = new NamedStyles();
  /** Each without a name. */
  readonly #defaults = new NamedStyles();
  readonly #data = {
    automatic: new Map<string, DataStyle>(),
    common: new Map<string, DataStyle>(),
  };
  readonly #looks = new Map<string, Looks>();
  #listed = 0;
  #style: Style | undefined;
  #dataStyle: DataStyle | undefined;

  constructor(budget: ScanBudget) {
    this.#budget = budget;
  }

  /**
   * The events of `styles.xml`, whose automatic styles are those of its page headers and not of a
   * cell, or of the part of the content before its body, whose common styles are none.
   */
  events(isContent: boolean): XmlEvents {
    const list = isContent ? 'office:automatic-styles' : 'office:styles';
    return {
      namespaces: NAMESPACES,
      open: (name, parent, attribute) => {
        if (parent === list) this.#open(name, attribute, !isContent);
        else if (this.#style && (parent === 'style:style' || parent === 'style:default-style'))
          setProps(this.#style.own, name, attribute);
        else if (this.#dataStyle && DATA_STYLES.has(parent)) this.#openData(name, attribute);
      },
      text: (text, name) => {
        if (this.#dataStyle && name === 'number:text' && text.trim())
          this.#dataStyle.hasContent = true;
      },
      close: (_, parent) => {
        if (parent !== list) return;
        this.#style = undefined;
        this.#dataStyle = undefined;
      },
    };
  }

  #open(element: string, attribute: Attribute, isCommon: boolean): void {
    const isDefault = element === 'style:default-style';
    const isData = DATA_STYLES.has(element);
    if (!(element === 'style:style' || isDefault || isData)) return;
    if (++this.#listed > MOST_LISTED) throw new ReadStop('too_many_cells', 'styles');
    this.#budget.takeSteps(STYLE_STEPS);
    if (isData) {
      const data = isCommon ? this.#data.common : this.#data.automatic;
      const name = nameOf(attribute('style:name') ?? '');
      this.#dataStyle = {
        isCommon,
        isText: element === 'number:text-style',
        hasContent: false,
        hasText: false,
        maps: [],
      };
      // The first of a name holds.
      if (!data.has(name)) data.set(name, this.#dataStyle);
      return;
    }
    const family = nameOf(attribute('style:family') ?? '');
    const parent = attribute('style:parent-style-name');
    const data = attribute('style:data-style-name');
    this.#style = {
      parent: parent === undefined ? undefined : nameOf(parent),
      data: data === undefined ? undefined : nameOf(data),
      isCommon,
      own: {},
    };
    const styles = isDefault ? this.#defaults : isCommon ? this.#common : this.#automatic;
    styles.add(family, isDefault ? '' : nameOf(attribute('style:name') ?? ''), this.#style);
  }

  #openData(element: string, attribute: Attribute): void {
    const style = this.#dataStyle as DataStyle;
    if (element === 'style:text-properties') {
      const color = colorOf(attribute('fo:color'));
      if (color) style.color = color;
    } else if (element === 'style:map') {
      const [, operator, limit] = CONDITION.exec(attribute('style:condition') ?? '') ?? [];
      const name = attribute('style:apply-style-name');
      if (operator && name !== undefined && style.maps.length < MOST_MAPS)
        style.maps.push({ operator, limit: Number(limit), name: nameOf(name) });
    } else if (element === 'number:text-content') {
      style.hasContent = true;
      style.hasText = true;
    } else if (element.startsWith('number:') && element !== 'number:text') style.hasContent = true;
  }

  /** A common style names common ones only. */
  #dataOf(name: string, isCommon: boolean): DataStyle | undefined {
    return (isCommon ? undefined : this.#data.automatic.get(name)) ?? this.#data.common.get(name);
  }

  /** What a style says itself; a number style that does not exist is not said. */
  #ownOf(style: Style): Props {
    const data = style.data === undefined ? undefined : this.#dataOf(style.data, style.isCommon);
    return data ? { ...style.own, data } : style.own;
  }

  /** A style's parent, always a common style. Of a cell the last one is `Default`. */
  #parentOf(style: Style | undefined, family: string): Style | undefined {
    const parent = style?.parent === undefined ? undefined : this.#common.get(family, style.parent);
    return parent ?? (family === 'table-cell' ? this.#common.get(family, DEFAULT) : undefined);
  }

  /**
   * A style with what its parents say, without the default of its family. Each is worked out once,
   * and a style that is its own parent ends.
   */
  #resolve(family: string, name: string): Props {
    // Most rows and cells name a style that is worked out already.
    const found =
      this.#automatic.get(family, name) ??
      this.#common.get(family, name) ??
      this.#parentOf(undefined, family);
    if (!found) return NO_PROPS;
    if (found.resolved) return found.resolved;
    const chain: Style[] = [];
    const seen = new Set<Style>();
    let style: Style | undefined = found;
    while (style && !style.resolved && !seen.has(style)) {
      if (chain.length > MOST_PARENTS) throw new ReadStop('too_many_cells', 'styles');
      chain.push(style);
      seen.add(style);
      style = this.#parentOf(style, family);
    }
    this.#budget.takeSteps(RESOLVE_STEPS * chain.length);
    let props = style?.resolved ?? NO_PROPS;
    for (let i = chain.length - 1; i >= 0; i--) {
      const next = chain[i] as Style;
      props = merged(props, this.#ownOf(next));
      next.resolved = props;
    }
    return props;
  }

  #defaultOf(family: string): Props {
    const style = this.#defaults.get(family, '');
    return style ? this.#ownOf(style) : NO_PROPS;
  }

  isHiddenSheet(name: string | undefined): boolean {
    const { isShown } = this.#resolve('table', nameOf(name ?? ''));
    return (isShown ?? this.#defaultOf('table').isShown) === false;
  }

  /** Whether a row or column of this style has no height or width. */
  isFlat(family: 'table-row' | 'table-column', name: string | undefined): boolean {
    const isFlat = name === undefined ? undefined : this.#resolve(family, nameOf(name)).isFlat;
    return (isFlat ?? this.#defaultOf(family).isFlat) === true;
  }

  /** The looks of a cell; one without a style has the one called `Default`. */
  cell(name: string | undefined): Looks {
    const key = nameOf(name ?? DEFAULT);
    let looks = this.#looks.get(key);
    if (!looks) {
      const props = this.#resolve('table-cell', key);
      // LibreOffice does not apply the default of the family to cells.
      const defaults = this.#defaultOf('table-cell');
      looks = (defaults === NO_PROPS ? [props] : [props, merged(defaults, props)]).map(
        ({ color, back, mark, size, percent, none, data, isSecret }): Look => ({
          color: color ?? BLACK,
          back: back && back !== 'transparent' ? back : WHITE,
          mark,
          size: size ?? (percent === undefined ? undefined : (USUAL_POINTS * percent) / 100),
          none: none === true,
          data,
          isSecret: isSecret === true,
        }),
      );
      this.#looks.set(key, looks);
    }
    return looks;
  }

  /** The looks of a paragraph or a span within others. */
  within(around: Looks, family: 'paragraph' | 'text', name: string | undefined): Looks {
    if (name === undefined) return around;
    const { color, mark, size, percent, none } = this.#resolve(family, nameOf(name));
    if (around.length > 1) this.#budget.takeSteps(LOOK_STEPS * around.length);
    const looks = around.map(
      (look): Look => ({
        color: color ?? look.color,
        back: look.back,
        mark: mark ?? look.mark,
        size:
          size ??
          (percent === undefined ? look.size : ((look.size ?? USUAL_POINTS) * percent) / 100),
        none: none ?? look.none,
        data: look.data,
        isSecret: look.isSecret,
      }),
    );
    // LibreOffice does not apply the style of a paragraph in a cell.
    return family === 'paragraph' ? [...around, ...looks] : looks;
  }

  isSeen(looks: Looks): boolean {
    if (looks.length > 1) this.#budget.takeSteps(looks.length);
    return looks.every(
      ({ color, back, mark, size, none }) =>
        !none &&
        !(size !== undefined && size < MIN_POINTS) &&
        !isSame(color, back) &&
        !(mark && isSame(color, mark)),
    );
  }

  /**
   * Whether the number style of a cell keeps a value, a number or a text (`null`), from being seen:
   * it gives nothing for it, or other words than the text, or colours it like the background.
   */
  formatHides(looks: Looks, value: number | null): boolean {
    return looks.some(({ data, back }) => {
      let style = data;
      if (!style) return false;
      if (value === null) {
        if (style.isText && !style.hasText) return true;
      } else {
        const map = style.maps.find(({ operator, limit }) => holds(value, operator, limit));
        if (map) style = this.#dataOf(map.name, style.isCommon) ?? style;
        if (!style.hasContent) return true;
      }
      return !!style.color && isSame(style.color, back);
    });
  }
}

function holds(value: number, operator: string, limit: number): boolean {
  if (operator === '>') return value > limit;
  if (operator === '<') return value < limit;
  if (operator === '>=') return value >= limit;
  if (operator === '<=') return value <= limit;
  return operator === '=' ? value === limit : value !== limit;
}
