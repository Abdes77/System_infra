// The styles of an OpenDocument spreadsheet, as far as they decide whether a person sees a text:
// of a cell, paragraph and span the size, colour and background of the text, of a sheet, row and
// column whether they are shown, and of a number style whether it gives anything, and in which
// colour. Conditional styles (`style:map` of a cell style) are not judged.
import { cutText, ownText } from './cells.ts';
import { ReadStop } from './limits.ts';
import type { ScanBudget } from './shown-sheet.ts';
import { hex, isSame, MIN_POINTS, MOST_LISTED, type Rgb } from './shown-styles.ts';
import type { XmlEvents } from './xml.ts';

export type Attribute = (name: string) => string | undefined;

/** What a style says itself, or after its parents and the default were applied. */
interface Props {
  color?: Rgb;
  /** `transparent` is the one of what is around a span, and white in a cell. */
  back?: Rgb | 'transparent';
  /** In points; `percent` of the size around while none is known. */
  size?: number;
  percent?: number;
  /** `text:display="none"`. */
  none?: boolean;
  /** The number style of a cell style. */
  data?: string;
  isShown?: boolean;
  /** A row of no height or a column of no width. */
  isFlat?: boolean;
}

interface Style {
  parent: string | undefined;
  own: Props;
  resolved?: Props;
}

interface DataStyle {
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
  size: number | undefined;
  none: boolean;
  data: string | undefined;
}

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
/** No program writes a style with so many parents; walking 100,000 of them took 100 ms. */
const MOST_PARENTS = 100;
const DATA_STYLES = new Set(
  'number currency percentage date time boolean text'.split(' ').map((n) => `${n}-style`),
);
const CONDITION = /^\s*value\(\)\s*(>=|<=|!=|<>|=|<|>)\s*(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)\s*$/i;
/** The names of the number styles and styles are kept as long as Excel takes a format. */
const LONGEST_NAME = 255;

const nameOf = (text: string): string => ownText(cutText(text, LONGEST_NAME));

function sizeOf(props: Props, text: string): void {
  const [, number, unit] = /^\s*(\d*\.?\d+)\s*(pt|pc|in|cm|mm|px|%)\s*$/.exec(text) ?? [];
  if (number === undefined) return;
  if (unit === '%') props.percent = Number(number);
  else props.size = Number(number) * (POINTS[unit as string] as number);
}

const colorOf = (text: string | undefined): Rgb | undefined =>
  text?.startsWith('#') ? hex(text.slice(1)) : undefined;

/** The properties of a style that decide what is seen. */
function setProps(props: Props, element: string, attribute: Attribute): void {
  if (element === 'text-properties') {
    const color = colorOf(attribute(':color'));
    if (color) props.color = color;
    if (attribute(':use-window-font-color') === 'true') props.color = BLACK;
    const size = attribute(':font-size');
    if (size !== undefined) sizeOf(props, size);
    const display = attribute(':display');
    if (display !== undefined) props.none = display === 'none';
  }
  if (element === 'text-properties' || element === 'table-cell-properties') {
    const back = attribute(':background-color');
    const color = back === 'transparent' ? back : colorOf(back);
    if (color) props.back = color;
  } else if (element === 'table-properties') {
    const display = attribute(':display');
    if (display !== undefined) props.isShown = display !== 'false';
  } else if (element === 'table-row-properties') {
    const height = attribute(':row-height');
    if (height !== undefined) props.isFlat = Number.parseFloat(height) === 0;
  } else if (element === 'table-column-properties') {
    const width = attribute(':column-width');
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

/** The styles of one file: `automatic` ones of the content, and the `common` ones. */
export class OdsStyles {
  readonly #budget: ScanBudget;
  /** By family and name; an automatic style is found before a common one of its name. */
  readonly #automatic = new Map<string, Style>();
  readonly #common = new Map<string, Style>();
  readonly #defaults = new Map<string, Props>();
  readonly #data = {
    automatic: new Map<string, DataStyle>(),
    common: new Map<string, DataStyle>(),
  };
  readonly #looks = new Map<string, Look>();
  #listed = 0;
  #style: Style | undefined;
  #dataStyle: DataStyle | undefined;
  #dataName = '';

  constructor(budget: ScanBudget) {
    this.#budget = budget;
  }

  /**
   * The events of `styles.xml`, whose automatic styles are those of its page headers and not of a
   * cell, or of the part of the content before its body.
   */
  events(isContent: boolean): XmlEvents {
    return {
      open: (name, parent, attribute) => {
        if (parent === 'styles') this.#open(name, attribute, this.#common, this.#data.common);
        else if (parent === 'automatic-styles') {
          if (isContent) this.#open(name, attribute, this.#automatic, this.#data.automatic);
        } else if (this.#style && (parent === 'style' || parent === 'default-style'))
          setProps(this.#style.own, name, attribute);
        else if (this.#dataStyle && DATA_STYLES.has(parent)) this.#openData(name, attribute);
      },
      text: (text, name) => {
        if (this.#dataStyle && name === 'text' && text.trim()) this.#dataStyle.hasContent = true;
      },
      close: (_, parent) => {
        if (parent !== 'styles' && parent !== 'automatic-styles') return;
        this.#style = undefined;
        this.#dataStyle = undefined;
      },
    };
  }

  #open(
    element: string,
    attribute: Attribute,
    styles: Map<string, Style>,
    data: Map<string, DataStyle>,
  ): void {
    const isDefault = element === 'default-style';
    const isData = DATA_STYLES.has(element);
    if (!(element === 'style' || isDefault || isData)) return;
    if (++this.#listed > MOST_LISTED) throw new ReadStop('too_many_cells', 'styles');
    if (isData) {
      this.#dataStyle = {
        isText: element === 'text-style',
        hasContent: false,
        hasText: false,
        maps: [],
      };
      this.#dataName = nameOf(attribute(':name') ?? '');
      data.set(this.#dataName, this.#dataStyle);
      return;
    }
    const family = nameOf(attribute(':family') ?? '');
    const parent = attribute(':parent-style-name');
    const number = attribute(':data-style-name');
    this.#style = {
      parent: parent === undefined ? undefined : `${family}/${nameOf(parent)}`,
      own: number === undefined ? {} : { data: nameOf(number) },
    };
    // The default of a family applies where no style says otherwise.
    if (isDefault) this.#defaults.set(family, this.#style.own);
    else styles.set(`${family}/${nameOf(attribute(':name') ?? '')}`, this.#style);
  }

  #openData(element: string, attribute: Attribute): void {
    const style = this.#dataStyle as DataStyle;
    if (element === 'text-properties') {
      const color = colorOf(attribute(':color'));
      if (color) style.color = color;
    } else if (element === 'map') {
      const [, operator, limit] = CONDITION.exec(attribute(':condition') ?? '') ?? [];
      const name = attribute(':apply-style-name');
      if (operator && name !== undefined && style.maps.length < MOST_MAPS)
        style.maps.push({ operator, limit: Number(limit), name: nameOf(name) });
    } else if (element === 'text-content') {
      style.hasContent = true;
      style.hasText = true;
    } else if (element !== 'text') style.hasContent = true;
  }

  /**
   * A style with what its parents and the default of its family say. Each is worked out once, and a
   * style that is its own parent ends.
   */
  #resolve(family: string, name: string, hasDefault: boolean): Props {
    const key = `${family}/${name}`;
    // Most rows and cells name a style that is worked out already.
    const found = this.#automatic.get(key) ?? this.#common.get(key);
    if (found?.resolved) return found.resolved;
    const defaults = (hasDefault && this.#defaults.get(family)) || NO_PROPS;
    if (!found) return defaults;
    const chain: Style[] = [];
    const seen = new Set<Style>();
    let style: Style | undefined = found;
    while (style && !style.resolved && !seen.has(style)) {
      if (chain.length > MOST_PARENTS) throw new ReadStop('too_many_cells', 'styles');
      chain.push(style);
      seen.add(style);
      const parent: string | undefined = style.parent;
      style =
        parent === undefined
          ? undefined
          : (this.#common.get(parent) ?? this.#automatic.get(parent));
    }
    this.#budget.takeSteps(1 + chain.length);
    let props = style?.resolved ?? defaults;
    for (let i = chain.length - 1; i >= 0; i--) {
      const next = chain[i] as Style;
      props = merged(props, next.own);
      next.resolved = props;
    }
    return props;
  }

  isHiddenSheet(name: string | undefined): boolean {
    return this.#resolve('table', nameOf(name ?? ''), true).isShown === false;
  }

  /** Whether a row or column of this style has no height or width. */
  isFlat(family: 'table-row' | 'table-column', name: string | undefined): boolean {
    if (name === undefined && !this.#defaults.has(family)) return false;
    return this.#resolve(family, nameOf(name ?? ''), true).isFlat === true;
  }

  /** The look of a cell; one without a style has the one called `Default`. */
  cell(name: string | undefined): Look {
    const key = nameOf(name ?? 'Default');
    let look = this.#looks.get(key);
    if (!look) {
      const { color, back, size, percent, none, data } = this.#resolve('table-cell', key, true);
      look = {
        color: color ?? BLACK,
        back: back && back !== 'transparent' ? back : WHITE,
        size: size ?? (percent === undefined ? undefined : (USUAL_POINTS * percent) / 100),
        none: none === true,
        data,
      };
      this.#looks.set(key, look);
    }
    return look;
  }

  /** The look of a paragraph or a span within another. */
  within(around: Look, family: 'paragraph' | 'text', name: string | undefined): Look {
    if (name === undefined) return around;
    const { color, back, size, percent, none } = this.#resolve(family, nameOf(name), false);
    return {
      color: color ?? around.color,
      back: back && back !== 'transparent' ? back : around.back,
      size:
        size ??
        (percent === undefined ? around.size : ((around.size ?? USUAL_POINTS) * percent) / 100),
      none: none ?? around.none,
      data: around.data,
    };
  }

  isSeen({ color, back, size, none }: Look): boolean {
    return !none && !(size !== undefined && size < MIN_POINTS) && !isSame(color, back);
  }

  #dataOf(name: string): DataStyle | undefined {
    return this.#data.automatic.get(name) ?? this.#data.common.get(name);
  }

  /**
   * Whether the number style of a cell keeps a value, a number or a text (`null`), from being seen:
   * it gives nothing for it, or other words than the text, or colours it like the background.
   */
  formatHides(look: Look, value: number | null): boolean {
    let style = look.data === undefined ? undefined : this.#dataOf(look.data);
    if (!style) return false;
    if (value === null) {
      if (style.isText && !style.hasText) return true;
    } else {
      const map = style.maps.find(({ operator, limit }) => holds(value, operator, limit));
      if (map) style = this.#dataOf(map.name) ?? style;
      if (!style.hasContent) return true;
    }
    return !!style.color && isSame(style.color, look.back);
  }
}

function holds(value: number, operator: string, limit: number): boolean {
  if (operator === '>') return value > limit;
  if (operator === '<') return value < limit;
  if (operator === '>=') return value >= limit;
  if (operator === '<=') return value <= limit;
  return operator === '=' ? value === limit : value !== limit;
}
