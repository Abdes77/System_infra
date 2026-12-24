// What a page's own style says about whether a person can see its text (docs/design/
// part-40-documents.md, D8): which declarations hold for an element, as the cascade of a browser
// decides it (https://www.w3.org/TR/css-cascade-5/). Three things stay open here, and then the text
// is possibly hidden: whether a selector meets an element (html-select.ts), whether a condition
// holds (html-when.ts), and what a value comes to (html-values.ts).
import {
  bare,
  lettered,
  partsOf,
  type Said,
  saidIn,
  saidOf,
  until,
  withoutEscapes,
  wordsWithoutEscapes,
} from './html-css.ts';
import {
  type Declared,
  hiddenIn,
  keyOf,
  LINK,
  PAGE,
  put,
  type Setting,
  type World,
  worldOf,
} from './html-look.ts';
import {
  type Asked,
  type Before,
  isRead,
  type Level,
  Matcher,
  nestedIn,
  nothingBefore,
  type Place,
  type Selector,
  type Steps,
  type Work,
} from './html-select.ts';
import {
  attributeColor,
  type Declaration,
  HIDES,
  INHERITED,
  isUnderstood,
  type Name,
  SHOWS,
  UNTOLD,
  understand,
} from './html-values.ts';
import {
  ALL,
  ALWAYS,
  both,
  conditionOf,
  doubted,
  kindsOf,
  mediaOf,
  NEVER,
  UNSURE,
  type When,
} from './html-when.ts';

/** The attributes that are always kept; a page's own selectors can ask for others. */
const KEPT = [
  ...(['id', 'class', 'style', 'hidden', 'open', 'popover', 'href', 'media', 'type'] as const),
  ...(['color', 'size', 'text', 'link', 'bgcolor', 'background', 'colspan', 'rowspan'] as const),
  ...(['mathcolor', 'mathbackground', 'mathsize', 'scriptlevel'] as const),
];
export type Attributes = { [K in (typeof KEPT)[number]]?: string } & {
  [name: string]: string | undefined;
};
export const ATTRIBUTES: ReadonlySet<string> = new Set(KEPT);

/**
 * The work a page's style may make, in looks at a selector or at one way an element can be. All that
 * comes after it counts as not worked out. 30 million take about two seconds, of the five a page
 * has; the page of a newsletter takes some thousands.
 */
const MAX_WORK = 30_000_000;
/** What one way an element can be costs, in looks at a selector. */
const COST_OF_WORLD = 100;
/** So many selectors, and rules in rules, are read; more count as not worked out. */
const MAX_SELECTORS = 50_000;
/** So many rules of which it is not certain that they meet an element are tried in every way. */
const MAX_TOGGLES = 5;
/** So many ways an element can look are handed on to the elements in it. */
const MAX_WORLDS = 12;
const MAX_NESTED = 20;
/** Of a value with others put into it. */
const MAX_VALUE = 2_000;

/** A layer with those in it. Its own rules stand above theirs. */
interface Layer {
  layers: Map<string, Layer>;
  /** Its place among all, from the lowest; known when all styles are read. */
  rank: number;
}
interface Rule {
  layer: Layer;
  when: When;
  order: number;
  said: Said[];
  /** What `said` comes to, when all styles are read. */
  found: Declaration[];
}
/** One selector of a rule. */
interface Entry {
  rule: Rule;
  weight: number;
  /** The most that is certain when it meets an element. */
  most: Level;
}
/** What is open around a rule. */
interface Around {
  layer: Layer;
  when: When;
  selectors: Selector[] | null;
  depth: number;
  /** A browser may drop the rule as a whole. */
  isBroken?: boolean;
}
type Toggle = [name: Name, value: unknown, high: number, low: number][];
/** A value a page names itself and that says so is none (`unset` and its like count as `initial`
 * there: nothing around the outermost element has one). */
const NAMES_NOTHING = /^(?:initial|inherit|unset|revert|revert-layer)$/i;
/** A browser passes over signs of control before an address, and over line ends and tabs in it. */
export const isWritten = (address: string): boolean =>
  /^data:/i.test(address.replace(/^[\0- ]+|[\t\n\r]/g, ''));

const newLayer = (): Layer => ({ layers: new Map(), rank: 0 });
/** Of two rules the heavier selector wins, then the later rule. */
const lowOf = (weight: number, order: number): number => weight * 2 ** 26 + order;

/** How a text in an element looks to a person. */
export interface Look {
  /** Takes no room, whatever is not certain: the page looks as if it were not there. */
  readonly none: boolean;
  /** Its text is not seen. */
  readonly hidden: boolean;
  /** Its text is perhaps not seen. */
  readonly unsure: boolean;
  /** Line ends of the source are line ends of the page. */
  readonly breaks: boolean;
  readonly display: string;
  /** The ways it can look: first the one without all that is not certain. */
  readonly worlds: readonly World[];
  /** On each kind of screen, when the page's style asks for that and it makes a difference. */
  readonly screens: readonly World[] | null;
  /** When it is hidden because its line begins off the page: so many letters are off it. */
  readonly room: number;
  /** Too much was not certain, so nothing is. */
  readonly isOpen: boolean;
}

/** An element in its place among the others, for the selectors that ask for that. */
export interface Stand {
  steps: Steps;
  /** Of the elements in it, so far. */
  within: Before;
}

const nowhere = (): Stand => ({ steps: nothingBefore().all, within: nothingBefore() });

/** The addresses that the `@import`s of a style ask for. In a comment they count too: that makes more
 * marks, never fewer. */
function importsIn(text: string): string[] {
  const found: string[] = [];
  const names = /@((?:[\w-]|\\[\da-f]{1,6}\s?|\\[^\n])+)/gi;
  for (let one = names.exec(text); one; one = names.exec(text)) {
    if (withoutEscapes(one[1] as string).toLowerCase() !== 'import') continue;
    let at = names.lastIndex;
    for (;;) {
      while (/\s/.test(text[at] ?? '')) at++;
      if (!text.startsWith('/*', at)) break;
      const end = text.indexOf('*/', at + 2);
      if (end < 0) return found;
      at = end + 2;
    }
    const rest = text.slice(at, at + 200);
    const [begin = ''] = /^(?:[^\s"'(;]+\(\s*)?/.exec(rest) ?? [];
    const [address = ''] = /^["']?(?:\\[\s\S]|[^"')\\])*/.exec(rest.slice(begin.length)) ?? [];
    found.push(withoutEscapes(address.replace(/^["']/, '')));
    names.lastIndex = at;
  }
  return found;
}

/** The styles of a page. First `add` them all, then `seal`; after that `lookOf` its elements. */
export class StyleSheet {
  readonly #work: Work = { left: MAX_WORK };
  readonly #matcher = new Matcher(this.#work);
  readonly #entries: Entry[] = [];
  readonly #rules: Rule[] = [];
  readonly #root = newLayer();
  #unnamed = 0;
  readonly #setting: Setting = { isLoose: true, hasUnread: false, link: LINK };
  /** The frames of movements by their name, in small letters: the first and last of them too. */
  readonly #frames = new Map<string, { at: string; rule: Rule }[]>();
  /** Values a page names itself; null when they have not one value for the whole page. */
  readonly #named = new Map<string, string | null>();
  /** The rank of the one declaration each value comes from. */
  readonly #namedAt = new Map<string, number>();
  /** Nothing is certain any more. */
  #isOpen = false;
  /** Selectors read so far. */
  #read = 0;
  /** The number of layers. */
  #layers = 0;
  #kinds: number[] = [];
  /** What `style` attributes say. */
  readonly #inline = new Map<string, Declaration[]>();

  /** `isLoose`: the page has no doctype, or an old one. */
  constructor(isLoose: boolean) {
    this.#setting.isLoose = isLoose;
    this.#matcher.isLoose = isLoose;
  }

  /** Names of attributes that a selector asks for. */
  get attributes(): ReadonlySet<string> {
    return this.#matcher.attributes;
  }

  /** The page asks for styles from elsewhere, which are not read. */
  hasUnread(): void {
    this.#setting.hasUnread = true;
  }

  /** The styles from elsewhere stand in the page itself, where nobody reads them. */
  open(): void {
    this.#isOpen = true;
  }

  /** An element of the page asks for the focus when it opens. */
  focuses(): void {
    this.#matcher.isFocused = true;
  }

  /** `link` of the `<body>`. */
  linksIn(color: string): void {
    this.#setting.link = attributeColor(color) ?? this.#setting.link;
  }

  /** The `style` attribute of any element, for the values it names. */
  names(style: string, isRoot: boolean): void {
    if (!style.includes('--')) return;
    for (const { name, value } of saidOf(bare(style))) {
      if (name.startsWith('--')) this.#name(name, isRoot ? value : null, 2 ** 52);
    }
  }

  #name(name: string, value: string | null, rank: number): void {
    const known = this.#namedAt.get(name);
    if (value === null || (known !== undefined && this.#named.get(name) !== value)) {
      this.#named.set(name, null);
      this.#namedAt.set(name, rank);
      return;
    }
    if (known !== undefined) return;
    this.#named.set(name, value);
    this.#namedAt.set(name, rank);
  }

  /** The text of a `<style>`; `media` is its attribute. */
  add(text: string, media = ''): void {
    const when = mediaOf(media);
    if (when.may === 0) return;
    const strings: string[] = [];
    const css = bare(text, strings);
    if (importsIn(text).some(isWritten)) this.open();
    this.#block(css, 0, strings, { layer: this.#root, when, selectors: null, depth: 0 });
  }

  /** The rules from `from` on, up to the end of the block they stand in; answers where it ends. */
  #block(css: string, from: number, strings: readonly string[], around: Around): number {
    let at = from;
    // An end of nothing is a part of the selector after it, and that rule is none.
    let isBroken = false;
    // Those after a rule inside of this one come after it
    // (https://www.w3.org/TR/css-nesting-1/#mixing).
    let said: Said[] = [];
    const declare = () => {
      this.#declare(said, around);
      said = [];
    };
    while (at < css.length) {
      const [gap = ''] = /^(?:\s|<!--|-->)*/.exec(css.slice(at, at + 1_000)) ?? [];
      at += gap.length;
      if (gap !== '') continue;
      if (css[at] === '}') {
        if (around.depth > 0) {
          declare();
          return at + 1;
        }
        isBroken = true;
        at++;
        continue;
      }
      const isAt = css[at] === '@' && !isBroken;
      const isInner = around.selectors !== null;
      const open = until(css, at, isAt || isInner ? ';{}' : '{}');
      const head = css.slice(at, open);
      if (css[open] !== '{') {
        if (isAt) this.#order(head, strings, around);
        else if (isInner) said.push(...saidOf(head));
        // The end of a block is looked at again above.
        at = css[open] === '}' ? open : open + 1;
        if (css[open] === '}' && around.depth === 0) {
          isBroken = true;
          at++;
        }
        continue;
      }
      if (isInner && isDeclared(head)) {
        const end = until(css, at, ';}');
        said.push(...saidOf(css.slice(at, end)));
        at = css[end] === ';' ? end + 1 : end;
        continue;
      }
      declare();
      if (isAt) at = this.#at(css, head, open + 1, strings, around);
      else {
        const end = isBroken || isDeclared(head) ? until(css, open + 1, '}') : -1;
        at = end >= 0 ? end + 1 : this.#rule(css, head, open + 1, strings, around);
        isBroken = false;
      }
    }
    declare();
    return at;
  }

  /** `@layer a, b;` says which comes first. After `@namespace` of another kind of page the rules mean
   * no element of this one. */
  #order(given: string, strings: readonly string[], around: Around): void {
    const head = wordsWithoutEscapes(given);
    const space = /^@namespace(?:\s*"(\d+)"|\s*url\((?:"(\d+)")?\))/i.exec(head);
    const address = strings[Number(space?.[1] ?? space?.[2] ?? -1)];
    if (space && address !== 'http://www.w3.org/1999/xhtml') this.open();
    const names = /^@layer\s([\s\S]*)$/i.exec(head)?.[1];
    for (const name of names?.split(',') ?? []) this.#layer(name, around.layer);
  }

  #layer(given: string, around: Layer): Layer {
    const names = given.trim() === '' ? [`${this.#unnamed++} `] : given.split('.');
    let layer = around;
    for (const name of names.slice(0, MAX_NESTED)) {
      let inner = layer.layers.get(name.trim());
      if (!inner) {
        inner = newLayer();
        layer.layers.set(name.trim(), inner);
      }
      layer = inner;
    }
    return layer;
  }

  /** A block that begins with `@`; answers where it ends. */
  #at(css: string, head: string, from: number, strings: readonly string[], around: Around): number {
    const [, name = '', given = ''] = /^@([\w-]+)([\s\S]*)$/.exec(wordsWithoutEscapes(head)) ?? [];
    const pass = () => until(css, from, '}') + 1;
    const go = (when: When, layer = around.layer): number => {
      const own = both(around.when, when);
      if (own.may === 0) return pass();
      if (around.depth >= MAX_NESTED) {
        this.#isOpen = true;
        return pass();
      }
      const inner = { ...around, layer, when: own, depth: around.depth + 1 };
      return this.#block(css, from, strings, inner);
    };
    switch (name.toLowerCase()) {
      case 'media':
        return go(mediaOf(given));
      case 'supports':
        return go(supports(given));
      case 'layer':
        return go(ALWAYS, this.#layer(given, around.layer));
      // How an element begins; a browser can leave one there that begins without a box.
      case 'starting-style':
      case 'container':
      case 'scope':
      case 'when':
      case 'else':
        return go(UNSURE);
      case 'keyframes':
      case '-webkit-keyframes':
        return this.#movement(css, given.trim(), from, around);
      case 'property': {
        const [value] = saidOf(css.slice(from, until(css, from, '}'))).filter(
          (one) => one.name === 'initial-value',
        );
        if (value) this.#name(given.trim(), null, 0);
        return pass();
      }
    }
    return pass();
  }

  #movement(css: string, name: string, from: number, around: Around): number {
    const end = until(css, from, '}');
    const key = name.replace(/"/g, '').toLowerCase();
    const frames: { at: string; rule: Rule }[] = [];
    for (let at = from; at < end; ) {
      const open = until(css, at, '{');
      if (open >= end) break;
      const close = until(css, open + 1, '}');
      const rule = this.#newRule(saidOf(css.slice(open + 1, close)), around);
      frames.push({ at: css.slice(at, open).trim().toLowerCase(), rule });
      at = close + 1;
    }
    // Of two with one name the later holds.
    this.#frames.set(
      key,
      around.when.yes === ALL ? frames : [...(this.#frames.get(key) ?? []), ...frames],
    );
    return end + 1;
  }

  #newRule(said: Said[], { layer, when }: Around): Rule {
    const rule: Rule = { layer, when, order: this.#rules.length + 1, said, found: [] };
    this.#rules.push(rule);
    return rule;
  }

  /** `said` belongs to all of `around.selectors`. */
  #declare(said: Said[], around: Around): void {
    const selectors = around.selectors ?? [];
    const { isBroken = false } = around;
    if (said.length === 0 || selectors.length === 0) return;
    if (this.#entries.length + selectors.length > MAX_SELECTORS) {
      this.#isOpen = true;
      return;
    }
    const rule = this.#newRule(said, around);
    for (const selector of selectors) {
      const isSure = !isBroken && !selector.isPart;
      const entry: Entry = { rule, weight: selector.weight, most: isSure ? 2 : 1 };
      this.#entries.push(entry);
      this.#pending.push([selector, this.#entries.length - 1]);
      const [only] = selector.compounds;
      const isRoot =
        isSure &&
        selector.compounds.length === 1 &&
        only?.isWhole === true &&
        only.ids.length + only.classes.length + only.attributes.length === 0 &&
        (only.tag === 'html' || only.states.join() === 'root') &&
        (only.tag === '' || only.tag === 'html');
      const { when } = around;
      for (const { name, value } of said) {
        if (!name.startsWith('--')) continue;
        // One for a part of the screens counts as not written, as any other such rule.
        if (when.yes !== ALL && when.yes === when.may && isRoot) continue;
        this.#name(name, isRoot && when.yes === ALL ? value : null, 0);
      }
    }
  }
  /** Selectors that wait for `seal`. */
  #pending: [Selector, number][] = [];

  #rule(
    css: string,
    head: string,
    from: number,
    strings: readonly string[],
    around: Around,
  ): number {
    const end = until(css, from, '}');
    if (around.depth >= MAX_NESTED || this.#read >= MAX_SELECTORS) {
      this.#isOpen = true;
      return end + 1;
    }
    const { all, isBroken } = nestedIn(head, strings, around.selectors);
    this.#read += all.length;
    if (this.#read > MAX_SELECTORS) {
      this.#isOpen = true;
      return end + 1;
    }
    const inner = {
      ...around,
      selectors: all,
      // What a browser may drop as a whole is not certain, nor what stands in it.
      when: isBroken ? doubted(around.when) : around.when,
      depth: around.depth + 1,
      isBroken,
    };
    const body = css.slice(from, end);
    if (body.includes('{')) this.#block(css, from, strings, inner);
    else this.#declare(saidOf(body), inner);
    return end + 1;
  }

  // ---------- when all is read ----------

  seal(): void {
    this.#rank(this.#root);
    const isUsed = new Set<Rule>();
    for (const rule of this.#rules) {
      rule.found = this.#compile(rule.said);
      if (rule.found.length > 0) isUsed.add(rule);
    }
    for (const [selector, at] of this.#pending) {
      const { rule } = this.#entries[at] as Entry;
      if (isUsed.has(rule)) this.#matcher.add(selector, at);
    }
    this.#pending = [];
    const parts = this.#rules
      .filter((rule) => isUsed.has(rule) && isPartial(rule.when))
      .map(({ when }) => when.yes);
    this.#kinds = parts.length > 0 ? kindsOf(new Set(parts)) : [];
  }

  /** The layers in it stand below its own rules, in their order. */
  #rank(layer: Layer): void {
    for (const inner of layer.layers.values()) this.#rank(inner);
    layer.rank = ++this.#layers;
  }

  #compile(all: Said[]): Declaration[] {
    const found: Declaration[] = [];
    for (const said of all) {
      if (said.name.startsWith('--')) continue;
      const value = said.value.includes('(') ? this.#valueOf(said.value) : said.value;
      const before = found.length;
      understand({ ...said, value }, found);
      if (value === said.value || !/var\(/i.test(said.value)) continue;
      // One that comes to nothing does not leave the one before it: then nobody said the property.
      const isNone = found.length === before || found[before]?.isDoubted === true;
      if (isNone) understand({ ...said, value: 'revert-layer' }, found);
    }
    // One that is certain ends what was said of the same before it.
    const later = new Set<string>();
    return found
      .reverse()
      .filter(({ name, important, isDoubted, value }) => {
        if (later.has(`${name}!`) || (!important && later.has(name))) return false;
        if (!isDoubted && value !== UNTOLD) later.add(important ? `${name}!` : name);
        return true;
      })
      .reverse();
  }

  /** `value` with the values it names; what has not one value stays, and is then not told. */
  #valueOf(given: string): string {
    let value = given;
    for (let round = 0; round < 10 && /var\(/i.test(value); round++) {
      if (value.length > MAX_VALUE) return 'var()';
      let out = '';
      let at = 0;
      for (const { index } of value.matchAll(/var\(/gi)) {
        if (index < at) continue;
        const end = until(value, index + 4, ')');
        const [name = '', ...others] = partsOf(value.slice(index + 4, end), ',');
        const known = this.#named.get(name.trim());
        if (known === null) return 'var()';
        const own = known !== undefined && NAMES_NOTHING.test(known) ? undefined : known;
        // With styles from elsewhere it may have a value there.
        if (own === undefined && this.#setting.hasUnread) return 'var()';
        // A value that is none makes the whole declaration say nothing.
        if (own === undefined && others.length === 0) return 'unset';
        out += `${value.slice(at, index)} ${own ?? others.join(',')} `;
        at = end + 1;
        if (out.length > MAX_VALUE) return 'var()';
      }
      value = out + value.slice(at);
    }
    return /var\(/i.test(value) ? 'var()' : value.trim();
  }

  // ---------- the elements ----------

  /** `important` turns the order of the layers round
   * (https://www.w3.org/TR/css-cascade-5/#cascade-sort). */
  #highOf({ rank }: Layer, important: boolean): number {
    return important ? 2 * this.#layers + 4 - rank : rank;
  }

  /** The declarations of a `style` attribute. */
  #inlineOf(style: string): Declaration[] {
    let known = this.#inline.get(style);
    if (!known) {
      known = this.#compile(saidOf(bare(style)));
      // A page can have a hundred thousand different ones.
      if (this.#inline.size > 1_000) this.#inline.clear();
      this.#inline.set(style, known);
    }
    return known;
  }

  /** How an element looks inside of `around`, and which selectors it is a part of. */
  lookOf(
    around: Look,
    name: string,
    attributes: Attributes,
    isBlock: boolean,
    place: Place,
  ): { look: Look; stand: Stand } {
    // Nothing in it can come back.
    if (around.none) return { look: around, stand: nowhere() };
    const classes = attributes.class ? lettered(attributes.class).split(/\s+/).filter(Boolean) : [];
    const asked: Asked = { name, attributes, classes, isDoubted: place.isDoubted };
    const hasRules = this.#matcher.size > 0 && !this.#isOpen;
    const { steps, stands } = hasRules
      ? this.#matcher.meet(asked, place)
      : { steps: nothingBefore().all, stands: [] };
    if (this.#work.left < 0) this.#isOpen = true;
    const stand = { steps, within: nothingBefore() };

    const sure: Declared = {};
    const toggles: Toggle[] = [];
    const partial: { yes: number; toggle: Toggle }[] = [];
    const untold: [Name, number, number][] = [];
    let isMoving = false;
    const take = (
      found: Declaration[],
      high: (important: boolean) => number,
      low: number,
      isSure: boolean,
    ) => {
      const toggle: Toggle = [];
      for (const { name: key, value, important, isDoubted } of found) {
        const rank = high(important);
        if (isDoubted && value !== UNTOLD) toggles.push([[key, value, rank, low]]);
        else if (value === UNTOLD) untold.push([key, rank, low]);
        else if (isSure) put(sure, key, value, rank, low);
        else toggle.push([key, value, rank, low]);
        if (key === 'animation') isMoving = true;
      }
      return toggle;
    };
    for (const [at, level] of stands) {
      const { rule, weight, most } = this.#entries[at] as Entry;
      this.#work.left -= rule.found.length;
      const isSure = level === 2 && most === 2 && rule.when.yes === ALL;
      const high = (important: boolean) => this.#highOf(rule.layer, important);
      const isForSome = level === 2 && most === 2 && isPartial(rule.when);
      if (isForSome) {
        const toggle: Toggle = [];
        for (const { name: key, value, important, isDoubted } of rule.found) {
          if (value !== UNTOLD && !isDoubted)
            toggle.push([key, value, high(important), lowOf(weight, rule.order)]);
        }
        partial.push({ yes: rule.when.yes, toggle });
        continue;
      }
      const toggle = take(rule.found, high, lowOf(weight, rule.order), isSure);
      if (toggle.length > 0) toggles.push(toggle);
    }
    if (attributes.style) {
      const top = 2 * this.#layers + 5;
      take(
        this.#inlineOf(attributes.style),
        (important) => (important ? top : this.#layers + 1),
        0,
        true,
      );
    }
    this.#work.left -= COST_OF_WORLD * toggles.length;
    if (isMoving && !this.#isOpen && this.#frames.size > 0)
      toggles.push(...this.#framesOf(sure, toggles, untold));
    if (untold.length > 0) {
      for (const values of [HIDES, SHOWS] as Partial<Record<Name, unknown>>[]) {
        toggles.push(
          untold.flatMap(
            ([key, high, low]): Toggle => [
              ...(key in values ? [[key, values[key], high, low] as Toggle[number]] : []),
              // There is a ground on which any text is seen.
              ...(key === 'background-color' && values === SHOWS
                ? [['background-image', 'picture', high, low] as Toggle[number]]
                : []),
            ],
          ),
        );
      }
    }

    const look = this.#look(around, asked, sure, toggles, partial, isBlock);
    return { look, stand };
  }

  /** What a movement leaves: its last picture when it says so, and any of them when it stands still
   * or goes on for ever. One that is over in a moment leaves nothing. */
  #framesOf(sure: Declared, toggles: Toggle[], untold: [Name, number, number][]): Toggle[] {
    const said = toggles.flat();
    const words = [
      ...(sure.animation?.value ?? []),
      ...said.flatMap(([key, value]) => (key === 'animation' ? (value as string[]) : [])),
    ];
    const isHeld =
      sure.held?.value === true || said.some(([key, value]) => key === 'held' && value === true);
    const isUntold = untold.some(([key]) => key === 'animation' || key === 'held');
    const isKept =
      sure.kept?.value === true || said.some(([key, value]) => key === 'kept' && value === true);
    if (!isHeld && !isUntold && !isKept) return [];
    const names = isUntold ? [...this.#frames.keys()] : words;
    const found: Toggle[] = [];
    const count = names.reduce((sum, name) => sum + 1 + (this.#frames.get(name)?.length ?? 0), 0);
    this.#work.left -= COST_OF_WORLD * count;
    if (this.#work.left < 0) {
      this.#isOpen = true;
      return [];
    }
    for (const name of new Set(names)) {
      for (const { at, rule } of this.#frames.get(name) ?? []) {
        const isLast = /\b(?:to|100%|from|0%)(?![\d.])/.test(at) || !/[a-z%]/.test(at);
        const isEnd = words.includes('reverse') || words.includes('alternate');
        if (!isHeld && !isUntold && !(isLast && (isEnd || !/^(?:from|0%)$/.test(at)))) continue;
        const rank = [this.#layers + 1.5, rule.order] as const;
        const toggle = rule.found.flatMap(({ name: key, value, isDoubted }): Toggle => {
          if (isDoubted) return [];
          if (value !== UNTOLD) return [[key, value, ...rank]];
          return key in HIDES ? [[key, HIDES[key as keyof typeof HIDES], ...rank]] : [];
        });
        if (toggle.length > 0) found.push(toggle);
      }
    }
    return found;
  }

  #look(
    around: Look,
    asked: Asked,
    sure: Declared,
    given: Toggle[],
    partial: { yes: number; toggle: Toggle }[],
    isBlock: boolean,
  ): Look {
    const make = (from: World, own: Declared) => worldOf(from, asked, own, this.#setting, isBlock);
    // What a certain rule outranks makes no difference, nor what says the same, unless another of
    // those that are not certain says something else.
    const others = new Set<Name>();
    const open = given.map((toggle) =>
      toggle.filter(([key, value, high, low]) => {
        const own = sure[key];
        if (own && (own.high > high || (own.high === high && own.low > low))) return false;
        if (own ? own.value !== value : !isUsual(key, value)) others.add(key);
        return true;
      }),
    );
    const toggles = open
      .map((toggle) => toggle.filter(([key]) => others.has(key)))
      .filter((toggle) => toggle.length > 0);
    let isOpen = around.isOpen || this.#isOpen;
    const [base = PAGE] = around.worlds;
    let worlds: World[] = [make(base, sure)];
    if (!isOpen && toggles.length > MAX_TOGGLES) isOpen = true;
    if (!isOpen && (toggles.length > 0 || around.worlds.length > 1)) {
      const found = new Map<string, World>();
      const ways = 2 ** toggles.length;
      this.#work.left -= ways * around.worlds.length * COST_OF_WORLD;
      if (this.#work.left < 0) return this.#told(worlds, null, true);
      for (let way = 0; way < ways; way++) {
        let own = sure;
        if (way > 0) {
          own = { ...sure };
          for (const [i, toggle] of toggles.entries()) {
            if (way & (1 << i)) for (const one of toggle) put(own, ...one);
          }
        }
        for (const from of around.worlds) {
          const world = make(from, own);
          const key = keyOf(world);
          if (!found.has(key)) found.set(key, world);
        }
      }
      worlds = [...found.values()];
      if (worlds.length > MAX_WORLDS) {
        worlds.length = 1;
        isOpen = true;
      }
    }
    let screens: World[] | null = null;
    if (!isOpen && (partial.length > 0 || around.screens)) {
      const size = partial.reduce((sum, { toggle }) => sum + toggle.length, 0);
      this.#work.left -= this.#kinds.length * (COST_OF_WORLD + 5 * size);
      const cache = new Map<string, World>();
      screens = this.#kinds.map((kind, i) => {
        const own = { ...sure };
        const which: number[] = [];
        for (const [at, { yes, toggle }] of partial.entries()) {
          if (!(yes & kind)) continue;
          which.push(at);
          for (const one of toggle) put(own, ...one);
        }
        const from = around.screens?.[i] ?? base;
        const key = `${which} ${around.screens ? i : ''}`;
        const known = cache.get(key) ?? make(from, own);
        cache.set(key, known);
        return known;
      });
      const [first = PAGE] = worlds;
      const usual = keyOf(first);
      if (screens.every((world) => keyOf(world) === usual)) screens = null;
    }
    return this.#told(worlds, screens, isOpen);
  }

  #told(worlds: World[], screens: World[] | null, isOpen: boolean): Look {
    const levels = worlds.map((world) => hiddenIn(world, this.#setting));
    const isHidden = levels.every((level) => level === 2);
    // Not seen on any kind of screen, each time by another rule.
    const isNowhere =
      screens?.every((world) => hiddenIn(world, this.#setting) === 2) === true && !isHidden;
    const shown = worlds.find(({ none }) => none < 2) ?? (worlds[0] as World);
    return {
      none: !isOpen && worlds.every(({ none }) => none === 2),
      hidden: !isOpen && isHidden,
      unsure: isOpen || (!isHidden && (isNowhere || levels.some((level) => level > 0))),
      room: isHidden ? this.#roomIn(worlds) : Number.POSITIVE_INFINITY,
      breaks: shown.breaks,
      display: shown.display,
      ...{ worlds, screens, isOpen },
    };
  }

  #roomIn(worlds: World[]): number {
    const rooms = worlds
      .filter((world) => world.away === 2 && hiddenIn({ ...world, away: 0 }, this.#setting) < 2)
      .map(({ room }) => room);
    return Math.min(Number.POSITIVE_INFINITY, ...rooms);
  }

  /** How the page looks before its first element. */
  get page(): Look {
    return this.#told([PAGE], null, this.#isOpen);
  }

  /** The elements that come now stand in the one of `steps`; `by` -1: no longer. */
  enter(steps: Steps, by: 1 | -1 = 1): void {
    if (steps.size > 0) this.#matcher.enter(steps, by);
  }

  /** What the elements in the one of `within` had to know of each other. */
  forget(within: Before): void {
    if (within.all.size > 0) this.#matcher.forget(within);
  }

  /** The one of `steps` stands beside those that come after it. */
  after(within: Before, steps: Steps): void {
    this.#matcher.after(within, steps);
  }
}

const isPartial = ({ yes, may }: When): boolean => yes !== 0 && yes !== ALL && yes === may;

/** It says what holds without it. */
function isUsual(name: Name, value: unknown): boolean {
  if (INHERITED.has(name) || !(name in SHOWS)) return false;
  if (name === 'background-color' || name === 'background-image') return false;
  if (name.startsWith('min-') || name.startsWith('padding-'))
    return value === false || value === null;
  return value === SHOWS[name];
}

/** `--x: { ... }`, and `a:hover` with a value of its own in a rule, are declarations. */
const isDeclared = (head: string): boolean => /^\s*--[\w-]+\s*:/.test(head);

/** `(display: grid) and (not (color: x))`, `selector(a > b)`. */
function supports(text: string): When {
  return conditionOf(
    text,
    (inside, called) => {
      if (called.toLowerCase() === 'selector') return isRead(inside) ? ALWAYS : UNSURE;
      const said = called === '' ? saidIn(inside) : null;
      if (!said) return UNSURE;
      if (/^-(?:ms|moz|o|khtml)-/.test(said.name) || /(?:^|\s)-(?:ms|moz|o)-/.test(said.value)) {
        return NEVER;
      }
      return isUnderstood(said.name, said.value) || said.name.startsWith('--') ? ALWAYS : UNSURE;
    },
    (word) => (word === '' ? ALWAYS : UNSURE),
  );
}
