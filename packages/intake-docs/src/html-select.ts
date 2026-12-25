// The selectors of a page's style, and which elements they meet (docs/design/
// part-40-documents.md, D8). Read are tag, class, id, `*`, attributes, several of them together,
// the places of elements to each other, and lists. What else a selector asks for cannot be told here:
// it then meets, perhaps, whatever the rest of it meets.
//
// Elements come from the outside to the inside and each is looked at once: a selector is a path of
// steps, and every element remembers which steps it is the end of. So the work is that of the
// steps that can meet an element, and not that of looking back over all elements around it.
import { bare, COMMENT, lettered, partsOf, withoutEscapes } from './html-css.ts';

/** 2: it does. 1: perhaps. 0: it does not. */
export type Level = 0 | 1 | 2;
export const lesser = (a: Level, b: Level): Level => (a < b ? a : b);
export const greater = (a: Level, b: Level): Level => (a > b ? a : b);

type Join = ' ' | '>' | '+' | '~';
interface Attribute {
  name: string;
  sign: string;
  value: string;
  /** Capitals make no difference. */
  isLoose: boolean;
}
/** What is asked of one element. */
interface Compound {
  tag: string;
  ids: string[];
  classes: string[];
  attributes: Attribute[];
  /** `root`, `link`, `checked`, `focus`, or `never` for a state no element is in when a page opens. */
  states: string[];
  /** All it asks for is told here. */
  isWhole: boolean;
}
export interface Selector {
  compounds: Compound[];
  /** Before each compound but the first. */
  joins: Join[];
  /** Ids, then classes and their like, then tags, eight bits each. */
  weight: number;
  /** It is about the first line or letter of the element, not all of it. */
  isPart: boolean;
}
export interface Selectors {
  all: Selector[];
  /** One of them is nothing a browser is known to read: then it may drop the whole rule. */
  isBroken: boolean;
  /** One of them names a part of an element. */
  hasPart: boolean;
}

const MAX_STEPS = 32;
const MAX_INNER = 64;
/** More than a page may have altogether (`MAX_SELECTORS`). */
const MAX_LIST = 60_000;
const HEAVIEST = 0xffffff;

const everything = (): Compound => ({
  tag: '',
  ids: [],
  classes: [],
  attributes: [],
  states: [],
  isWhole: true,
});

/** Nobody points at anything, and nothing was opened, chosen or filled in, when a page opens. */
const NEVER = new Set(
  (
    'hover active focus focus-within focus-visible visited target target-within fullscreen ' +
    '-webkit-full-screen modal popover-open picture-in-picture current past future playing ' +
    'seeking buffering stalled muted volume-locked autofill -webkit-autofill user-valid ' +
    'user-invalid host host-context active-view-transition'
  ).split(' '),
);
/** These an element is in at once when the page says `autofocus`. */
const FOCUSED = new Set(['focus', 'focus-within', 'focus-visible']);
/** Known to browsers and not told here. */
const UNTOLD = new Set(
  (
    'not is where has matches -webkit-any nth-child nth-last-child nth-of-type nth-last-of-type ' +
    'first-child last-child only-child first-of-type last-of-type only-of-type empty lang dir ' +
    'enabled disabled default required optional valid invalid in-range out-of-range read-only ' +
    'read-write placeholder-shown indeterminate defined open paused state scope'
  ).split(' '),
);
/** The parts of an element's own text that a style can name. All others are no text of the page. */
const PARTS = new Set(['first-line', 'first-letter', 'details-content']);
const OLD_PARTS = new Set(['before', 'after', 'first-line', 'first-letter']);
/** Those a browser is known to read. One it does not know makes the whole rule none. */
const KNOWN_PARTS =
  /^(?:before|after|first-line|first-letter|marker|selection|placeholder|backdrop|details-content|file-selector-button|cue|-webkit-[a-z-]+)$/;
const PARTS_OF_NAME = new Set(['part', 'highlight']);
/** States that some browsers do not know, or not as they stand here. */
const DROPPED = new Set(['state', 'target-within', 'host-context']);
/** States that ask for something in brackets, and what is right there; `list`: other selectors. */
const ASKING: Readonly<Record<string, RegExp | 'list' | 'any'>> = {
  ...({ not: 'list', has: 'list', is: 'any', where: 'any' } as const),
  ...{ lang: /^\s*[a-z][a-z\d-]*\s*$/i, dir: /^\s*(?:ltr|rtl)\s*$/i },
  ...Object.fromEntries(
    ['nth-child', 'nth-last-child', 'nth-of-type', 'nth-last-of-type'].map((name) => [
      name,
      /^\s*(?:even|odd|[-+]?\d+|[-+]?\d*n(?:\s*[-+]\s*\d+)?)\s*$/i,
    ]),
  ),
};
/** Of these the values of HTML say the same in any capitals
 * (https://html.spec.whatwg.org/multipage/semantics-other.html#case-sensitivity-of-selectors). */
const LOOSE_VALUES = new Set(
  (
    'accept accept-charset align alink axis bgcolor charset checked clear codetype color compact ' +
    'declare defer dir direction disabled enctype face frame hreflang http-equiv lang language ' +
    'link media method multiple nohref noresize noshade nowrap readonly rel rev rules scope ' +
    'scrolling selected shape target text type valign valuetype vlink'
  ).split(' '),
);

const NAME =
  /(?:--|-?(?:[a-z_\u0080-\uffff]|\\[0-9a-f]{1,6}\s?|\\[^\n]))(?:[\w\u0080-\uffff-]|\\[0-9a-f]{1,6}\s?|\\[^\n])*/iy;

const weightOf = (ids: number, classes: number, tags: number): number =>
  Math.min(255, ids) * 65_536 + Math.min(255, classes) * 256 + Math.min(255, tags);
const sumOf = (a: number, b: number): number =>
  weightOf((a >> 16) + (b >> 16), ((a >> 8) & 255) + ((b >> 8) & 255), (a & 255) + (b & 255));

/** One selector from its text; null for one that cannot be parsed. `inner`: it stands in a rule. */
class Parser {
  readonly #text: string;
  readonly #strings: readonly string[];
  readonly #depth: number;
  #at = 0;
  isBroken = false;
  /** Places of `&`. */
  readonly nests: number[] = [];
  /** It begins with a sign, as only one inside of a rule may. */
  first: Join | null = null;
  /** It named a part of an element: nothing but a state may follow. */
  #isAtPart = false;
  get hasPart(): boolean {
    return this.#isAtPart;
  }
  selector: Selector = { compounds: [], joins: [], weight: 0, isPart: false };

  constructor(text: string, strings: readonly string[], depth: number) {
    this.#text = text.trim();
    this.#strings = strings;
    this.#depth = depth;
  }

  #add(ids: number, classes: number, tags: number): void {
    this.selector.weight = sumOf(this.selector.weight, weightOf(ids, classes, tags));
  }

  #name(): string | null {
    NAME.lastIndex = this.#at;
    const found = NAME.exec(this.#text)?.[0];
    if (found === undefined) return null;
    this.#at += found.length;
    return withoutEscapes(found);
  }

  /** False when it cannot be parsed. */
  parse(): boolean {
    const text = this.#text;
    const { compounds, joins } = this.selector;
    if (text === '') return false;
    while (this.#at < text.length) {
      const [gap = ''] = /^\s*(?:[>+~]\s*)?/.exec(text.slice(this.#at, this.#at + 1_000)) ?? [];
      this.#at += gap.length;
      const join = (gap.trim() || ' ') as Join;
      if (compounds.length > 0) joins.push(join);
      else if (join !== ' ') this.first = join;
      const from = this.#at;
      if (compounds.length === MAX_STEPS) return false;
      compounds.push(everything());
      while (this.#at < text.length && !/[\s>+~]/.test(text[this.#at] as string)) {
        if (!this.#part(this.#at === from)) return false;
      }
      if (this.#at === from) return false;
    }
    return true;
  }

  #part(isFirst: boolean): boolean {
    const text = this.#text;
    const own = this.selector.compounds.at(-1) as Compound;
    const sign = text[this.#at] as string;
    if (this.#isAtPart && sign !== ':') return false;
    switch (sign) {
      case '*':
        this.#at++;
        return isFirst;
      case '&':
        this.#at++;
        this.nests.push(this.selector.compounds.length - 1);
        return true;
      case '#':
      case '.': {
        this.#at++;
        const name = this.#name();
        if (name === null) return false;
        (sign === '#' ? own.ids : own.classes).push(name);
        this.#add(sign === '#' ? 1 : 0, sign === '#' ? 0 : 1, 0);
        return true;
      }
      case '[':
        return this.#attribute(own);
      case ':':
        return this.#state(own);
    }
    // `x|p` asks for a namespace, which nobody writes and nothing here knows.
    const name = this.#name();
    const isLast = text[this.#at] !== '|';
    if (name === null || !isLast || own.tag !== '') return false;
    own.tag = name.toLowerCase();
    this.#add(0, 0, 1);
    // A tag stands before all else. After `&` only some browsers take one.
    const isNest = this.nests.at(-1) === this.selector.compounds.length - 1;
    if (!isFirst && isNest) this.isBroken = true;
    return isFirst || isNest;
  }

  #attribute(own: Compound): boolean {
    const end = this.#text.indexOf(']', this.#at);
    if (end < 0) return false;
    const inside = this.#text.slice(this.#at + 1, end).trim();
    this.#at = end + 1;
    this.#add(0, 1, 0);
    const [, given = '', sign = '', quoted, word = '', flag = ''] =
      /^([^\s=~|^$*"\]]+)\s*(?:([~|^$*]?=)\s*(?:"(\d+)"|([^\s"=]+))\s*([a-z])?)?$/i.exec(inside) ??
      [];
    NAME.lastIndex = 0;
    if (given === '' || NAME.exec(given)?.[0] !== given) return false;
    const name = withoutEscapes(given).toLowerCase();
    const isKnown = flag === '' || flag.toLowerCase() === 'i';
    if (!isKnown) {
      own.isWhole = false;
      this.isBroken = true;
    }
    const value = withoutEscapes(quoted === undefined ? word : (this.#strings[+quoted] ?? ''));
    // A value without quotes is a name: `[a=1]` is none.
    if (sign !== '' && quoted === undefined) {
      NAME.lastIndex = 0;
      if (NAME.exec(word)?.[0] !== word) return false;
    }
    const isLoose = flag !== '' || LOOSE_VALUES.has(name);
    own.attributes.push({ name, sign, value: isLoose ? value.toLowerCase() : value, isLoose });
    return true;
  }

  #state(own: Compound): boolean {
    this.#at++;
    const isTwice = this.#text[this.#at] === ':';
    if (isTwice) this.#at++;
    const name = this.#name()?.toLowerCase();
    if (name === undefined) return false;
    let inside: string | null = null;
    if (this.#text[this.#at] === '(') {
      const [before, , after] = cutAt(this.#text, this.#at);
      inside = before;
      this.#at = after;
    }
    // Hardly any state may follow a part of an element.
    if (this.#isAtPart) this.isBroken = true;
    if (isTwice || OLD_PARTS.has(name)) {
      this.#isAtPart = true;
      const isKnown =
        inside === null
          ? KNOWN_PARTS.test(name)
          : PARTS_OF_NAME.has(name) && /^\s*[a-z][\w-]*\s*$/i.test(inside);
      if (!isKnown) this.isBroken = true;
      this.#add(0, 0, 1);
      if (PARTS.has(name)) this.selector.isPart = true;
      else own.states.push('never');
      return true;
    }
    if (name !== 'where') this.#add(0, /^(?:not|is|has|matches)$/.test(name) ? 0 : 1, 0);
    if (!this.#isRight(name, inside)) this.isBroken = true;
    if (FOCUSED.has(name)) own.states.push('focus');
    else if (NEVER.has(name)) own.states.push('never');
    else if (name === 'root' || name === 'checked') own.states.push(name);
    else if (/^(?:-webkit-any-|any-)?link$/.test(name)) own.states.push('link');
    else if (/^-(?:ms|moz|o|khtml)-/.test(name)) {
      own.states.push('never');
      this.isBroken = true;
    } else {
      own.isWhole = false;
      if (!UNTOLD.has(name)) this.isBroken = true;
      if (inside !== null && name !== 'where') this.#weigh(inside);
    }
    return true;
  }

  /** Whether a browser is known to read what stands in the brackets after a state, or that none do. */
  #isRight(name: string, inside: string | null): boolean {
    const asks = Object.hasOwn(ASKING, name) ? ASKING[name] : undefined;
    if (!asks) return inside === null && !DROPPED.has(name);
    if (inside === null || asks === 'any') return inside !== null;
    if (asks !== 'list') return asks.test(inside);
    if (this.#depth > 2) return false;
    const list = name === 'has' ? inside.replace(/^\s*[>+~]/, '') : inside;
    const { isBroken, hasPart } = selectorsIn(list, this.#strings, this.#depth + 1);
    return !isBroken && !hasPart && !(name === 'has' && /:has\(/i.test(withoutEscapes(list)));
  }

  /** Of a list in brackets the heaviest counts. */
  #weigh(inside: string): void {
    const list = /\sof\s([\s\S]*)$/.exec(inside)?.[1] ?? inside;
    if (/^[\s\dn+-]*$|^\s*(?:odd|even)\s*$/.test(list)) return;
    const inner =
      this.#depth > 2
        ? null
        : selectorsIn(list.replace(/^\s*[>+~]/, ''), this.#strings, this.#depth + 1);
    const most = inner?.all.reduce((sum, { weight }) => Math.max(sum, weight), 0) ?? HEAVIEST;
    this.selector.weight = sumOf(this.selector.weight, most);
  }
}

/** What stands in the bracket that opens at `from`, and where it ends. */
function cutAt(text: string, from: number): [inside: string, end: number, after: number] {
  let depth = 0;
  for (let at = from; at < text.length; at++) {
    if (text[at] === '\\') at++;
    else if (text[at] === '(') depth++;
    else if (text[at] === ')' && --depth === 0) return [text.slice(from + 1, at), at, at + 1];
  }
  return [text.slice(from + 1), text.length, text.length];
}

const nothingToldOf = (weight: number): Selector => ({
  compounds: [{ ...everything(), isWhole: false }],
  joins: [],
  weight,
  isPart: false,
});

/** A comment that holds two names apart without a space: no browser reads such a selector. */
const GLUED = new RegExp(`[\\w\\-\\\\#\\u0080-\\uffff]${COMMENT}+[\\w\\-(\\\\\\u0080-\\uffff]`);

/** The selectors of a list; `strings` are those `bare` took out of it. */
export function selectorsIn(text: string, strings: readonly string[], depth = 0): Selectors {
  return nestedIn(text, strings, null, depth);
}

/** Those of a rule inside of a rule, whose own are `around`. */
export function nestedIn(
  text: string,
  strings: readonly string[],
  around: readonly Selector[] | null,
  depth = 0,
): Selectors {
  const all: Selector[] = [];
  let isBroken = false;
  let hasPart = false;
  for (const one of partsOf(text, ',')) {
    if (all.length > MAX_LIST) return { all, isBroken: true, hasPart };
    const parser = new Parser(one.replaceAll(COMMENT, ''), strings, depth);
    if (GLUED.test(one) || !parser.parse()) {
      isBroken = true;
      all.push(nothingToldOf(HEAVIEST));
      continue;
    }
    isBroken ||= parser.isBroken;
    hasPart ||= parser.hasPart;
    const { selector, nests, first } = parser;
    if (around) all.push(...inside(selector, nests, first, around));
    else if (first !== null || nests.length > 0) {
      for (const at of nests) (selector.compounds[at] as Compound).isWhole = false;
      isBroken ||= first !== null;
      all.push(selector);
    } else all.push(selector);
  }
  return { all, isBroken, hasPart };
}

function inside(
  own: Selector,
  nests: readonly number[],
  first: Join | null,
  around: readonly Selector[],
): Selector[] {
  const { compounds, joins, isPart } = own;
  const heaviest = around.reduce((most, { weight }) => Math.max(most, weight), 0);
  const weight = nests.reduce(
    (sum) => sumOf(sum, heaviest),
    nests.length === 0 ? sumOf(own.weight, heaviest) : own.weight,
  );
  const isPlain = nests.length === 0 || (nests.length === 1 && nests[0] === 0 && first === null);
  if (!isPlain || around.length > MAX_INNER || around.some((one) => one.isPart)) {
    // What stands around `&` is told, but not of what it is.
    const told = compounds.map((one, i) => (nests.includes(i) ? { ...one, isWhole: false } : one));
    const last = told.at(-1) as Compound;
    const isTold = isPlain || first !== null;
    return isTold
      ? [{ compounds: [{ ...last, isWhole: false }], joins: [], weight, isPart }]
      : [{ compounds: told, joins, weight, isPart }];
  }
  return around.map((outer): Selector => {
    const steps = [...outer.compounds];
    const between = [...outer.joins];
    if (nests.length === 0) {
      steps.push(...compounds);
      between.push(first ?? ' ', ...joins);
    } else {
      const [last, start, ...others] = [
        steps.pop() as Compound,
        compounds[0] as Compound,
        ...compounds.slice(1),
      ];
      steps.push(together(last, start), ...others);
      between.push(...joins);
    }
    if (steps.length <= MAX_STEPS) return { compounds: steps, joins: between, weight, isPart };
    const end = { ...(steps.at(-1) as Compound), isWhole: false };
    return { compounds: [end], joins: [], weight, isPart };
  });
}

const together = (a: Compound, b: Compound): Compound => ({
  tag: a.tag || b.tag,
  ids: [...a.ids, ...b.ids],
  classes: [...a.classes, ...b.classes],
  attributes: [...a.attributes, ...b.attributes],
  states: [...a.states, ...b.states, ...(a.tag && b.tag && a.tag !== b.tag ? ['never'] : [])],
  isWhole: a.isWhole && b.isWhole,
});

/** Whether a browser is known to read this selector; for `@supports selector(...)`. */
export const isRead = (text: string): boolean => {
  const { all, isBroken } = selectorsIn(bare(text, []), []);
  return !isBroken && all.length > 0;
};

// ---------- which elements they meet ----------

/** Of the steps that an element is the end of, those that others go on from. */
export type Steps = ReadonlyMap<number, Level>;
const NO_STEPS: Steps = new Map();

/** What an element has to know of the elements before it in the same one. */
export interface Before {
  all: Steps;
  last: Steps;
}
export const nothingBefore = (): Before => ({ all: NO_STEPS, last: NO_STEPS });

export interface Asked {
  name: string;
  attributes: Readonly<Record<string, string | undefined>>;
  classes: readonly string[];
  /** Perhaps a browser shows nothing of it, whatever the page says. */
  isDoubted?: boolean | undefined;
}
interface Step {
  compound: number;
  join: Join | '';
  from: number;
  /** Others go on from it: from any element in its own, or from those in or beside it. */
  isInner: boolean;
  isNear: boolean;
  /** What the selectors that end here stand for. */
  ends: number[];
}

/** Why an element does not stand where the page wrote it. `out`: of a table; `beside`: other elements
 * may come before it; `lent`: a browser has none in its place. */
export type Moved = 'out' | 'beside' | 'lent' | null;
export interface Place {
  /** Null for the outermost element. */
  parent: Steps | null;
  /** Of the elements in the same one before it. */
  before: Before;
  moved: Moved;
  isDoubted?: boolean;
}

/** In looks at a selector: what it costs to keep a step, and to hand on a rule. */
const COST_OF_STEP = 5;
const COST_OF_END = 10;
/** So many steps are remembered at a time; a million take 60 MB. */
const MAX_HELD = 1_000_000;

/** Counts the work of a document: what is over is not done. */
export interface Work {
  left: number;
}

/** The selectors of a document. `add` them all, then `meet` the elements in their order. */
export class Matcher {
  readonly #work: Work;
  readonly #compounds: Compound[] = [];
  readonly #known = new Map<string, number>();
  readonly #steps: Step[] = [];
  readonly #places = new Map<string, number>();
  /** The steps that ask for a compound. */
  readonly #users: number[][] = [];
  /** Compounds by the one thing of them that is rarest, in small letters. */
  readonly #byId = new Map<string, number[]>();
  readonly #byClass = new Map<string, number[]>();
  readonly #byTag = new Map<string, number[]>();
  readonly #others: number[] = [];
  /** How many of the open elements are the end of a step: for certain, and perhaps. */
  readonly #sure: number[] = [];
  readonly #may: number[] = [];
  /** Names of attributes that are asked for. */
  readonly attributes = new Set<string>();
  /** Without a doctype capitals make no difference in classes and ids. */
  isLoose = true;
  /** An element of the page asks for the focus when it opens. */
  isFocused = false;

  constructor(work: Work) {
    this.#work = work;
  }

  /** `stands` is what `meet` answers when an element is met. */
  add({ compounds, joins }: Selector, stands: number): void {
    let from = -1;
    for (const [i, compound] of compounds.entries()) {
      const join = i === 0 ? '' : (joins[i - 1] as Join);
      const id = this.#compound(compound);
      const key = `${from}${join || '.'}${id}`;
      let place = this.#places.get(key);
      if (place === undefined) {
        place = this.#steps.length;
        this.#steps.push({ compound: id, join, from, isInner: false, isNear: false, ends: [] });
        this.#places.set(key, place);
        this.#sure.push(0);
        this.#may.push(0);
        (this.#users[id] as number[]).push(place);
      }
      const before = this.#steps[from];
      if (before && join === ' ') before.isInner = true;
      else if (before) before.isNear = true;
      from = place;
    }
    (this.#steps[from] as Step).ends.push(stands);
  }

  #compound(compound: Compound): number {
    const key = JSON.stringify(compound);
    const known = this.#known.get(key);
    if (known !== undefined) return known;
    const id = this.#compounds.push(compound) - 1;
    this.#known.set(key, id);
    this.#users.push([]);
    for (const { name } of compound.attributes) this.attributes.add(name);
    if (compound.states.includes('checked')) {
      for (const name of ['type', 'checked', 'selected']) this.attributes.add(name);
    }
    if (compound.states.includes('never')) return id;
    const [own] = compound.ids;
    const [first] = compound.classes;
    const put = (into: Map<string, number[]>, name: string) => {
      const same = into.get(name);
      if (same) same.push(id);
      else into.set(name, [id]);
    };
    if (own !== undefined) put(this.#byId, own.toLowerCase());
    else if (first !== undefined) put(this.#byClass, first.toLowerCase());
    else if (compound.tag !== '') put(this.#byTag, compound.tag);
    else this.#others.push(id);
    return id;
  }

  get size(): number {
    return this.#steps.length;
  }

  /** What an element meets. What the elements around it, or before it, tell of one that was moved is
   * not certain. */
  meet(asked: Asked, place: Place): { steps: Steps; stands: [number, Level][] } {
    const stands: [number, Level][] = [];
    let steps: Map<number, Level> | null = null;
    const look = (ids: readonly number[] | undefined) => {
      for (const id of ids ?? []) {
        if (--this.#work.left < 0) return;
        const compound = this.#compounds[id] as Compound;
        const least = place.moved === 'lent' ? 1 : 2;
        const own = lesser(least, this.#asks(compound, asked, place.parent === null));
        if (own === 0) continue;
        const users = this.#users[id] as number[];
        this.#work.left -= users.length;
        if (this.#work.left < 0) return;
        for (const at of users) {
          const step = this.#steps[at] as Step;
          const level = lesser(own, this.#reached(step, place));
          if (level === 0) continue;
          // An element around it that is the end of the same step stays open longer.
          const isNew =
            step.isInner && ((level === 2 ? this.#sure : this.#may)[at] as number) === 0;
          if (step.isNear || isNew) {
            steps ??= new Map();
            steps.set(at, level);
          }
          for (const one of step.ends) stands.push([one, level]);
          this.#work.left -= COST_OF_END * step.ends.length;
        }
      }
    };
    const { id } = asked.attributes;
    if (id !== undefined && this.#byId.size > 0) look(this.#byId.get(lettered(id).toLowerCase()));
    if (this.#byClass.size > 0) {
      for (const one of new Set(asked.classes.map((one) => one.toLowerCase()))) {
        this.#work.left--;
        look(this.#byClass.get(one));
      }
    }
    look(this.#byTag.get(asked.name));
    look(this.#others);
    const kept: Steps = steps ?? NO_STEPS;
    this.#hold(kept.size);
    return { steps: kept, stands };
  }

  #held = 0;
  #hold(count: number): void {
    this.#held += count;
    this.#work.left -= COST_OF_STEP * Math.max(0, count);
    if (this.#held > MAX_HELD) this.#work.left = -1;
  }

  #reached({ join, from }: Step, { parent, before: { all, last }, moved }: Place): Level {
    let level: Level = 2;
    if (join === '') return level;
    if (join === ' ') {
      level = (this.#sure[from] as number) > 0 ? 2 : (this.#may[from] as number) > 0 ? 1 : 0;
    } else level = (join === '>' ? parent : join === '+' ? last : all)?.get(from) ?? 0;
    const isMoved =
      join === ' ' || join === '>' ? moved === 'out' || moved === 'lent' : moved !== null;
    return isMoved ? lesser(level, 1) : level;
  }

  /** The elements in the one of `within` are done. */
  forget({ all }: Before): void {
    this.#hold(-all.size);
  }

  /** The elements that come now stand in one that is the end of `steps`; `by` -1: no longer. */
  enter(steps: Steps, by: 1 | -1 = 1): void {
    if (by < 0) this.#hold(-steps.size);
    for (const [place, level] of steps) {
      if (level === 2) (this.#sure[place] as number) += by;
      (this.#may[place] as number) += by;
    }
  }

  /** An element that is the end of `steps` stands beside those that come after it. */
  after(within: Before, steps: Steps): void {
    within.last = steps;
    if (steps.size === 0) return;
    let all: Map<number, Level> | null = null;
    for (const [place, level] of steps) {
      if (level <= (within.all.get(place) ?? 0)) continue;
      if (!all) {
        all = within.all === NO_STEPS ? new Map() : (within.all as Map<number, Level>);
        within.all = all;
      }
      if (!all.has(place)) this.#hold(1);
      all.set(place, level);
    }
  }

  // ---------- one element ----------

  #asks(compound: Compound, asked: Asked, isRoot: boolean): Level {
    const { tag, ids, classes, attributes, states, isWhole } = compound;
    if (tag !== '' && tag !== asked.name) return 0;
    let level: Level = isWhole ? 2 : 1;
    for (const id of ids)
      level = lesser(level, this.#same([lettered(asked.attributes.id ?? '')], id));
    for (const one of classes) {
      if (level === 0) return 0;
      this.#work.left -= asked.classes.length >> 2;
      level = lesser(level, this.#same(asked.classes, one));
    }
    for (const attribute of attributes) {
      if (level === 0) return 0;
      this.#work.left -= (asked.attributes[attribute.name]?.length ?? 0) >> 5;
      if (!hasValue(attribute, asked.attributes[attribute.name])) return 0;
    }
    for (const state of states) {
      const own = state === 'focus' && this.isFocused ? 1 : isIn(state, asked, isRoot);
      level = lesser(level, own);
    }
    return level;
  }

  #same(own: readonly string[], wanted: string): Level {
    if (own.includes(wanted)) return 2;
    if (!this.isLoose) return 0;
    const small = wanted.toLowerCase();
    return own.some((one) => one.toLowerCase() === small) ? 2 : 0;
  }
}

function hasValue({ sign, value, isLoose }: Attribute, given: string | undefined): boolean {
  if (given === undefined) return false;
  const own = isLoose ? lettered(given).toLowerCase() : lettered(given);
  switch (sign) {
    case '=':
      return own === value;
    case '~=':
      return value !== '' && !/\s/.test(value) && own.split(/\s+/).includes(value);
    case '|=':
      return own === value || own.startsWith(`${value}-`);
    case '^=':
      return value !== '' && own.startsWith(value);
    case '$=':
      return value !== '' && own.endsWith(value);
    case '*=':
      return value !== '' && own.includes(value);
  }
  return true;
}

function isIn(state: string, { name, attributes }: Asked, isRoot: boolean): Level {
  if (state === 'root') return isRoot ? 2 : 0;
  if (state === 'link')
    return (name === 'a' || name === 'area') && attributes.href !== undefined ? 2 : 0;
  if (state !== 'checked') return 0;
  const type = attributes.type?.trim().toLowerCase();
  if (name === 'input') {
    if (attributes.checked === undefined) return 0;
    // Of the round ones only the last of a group stays chosen.
    return type === 'checkbox' ? 2 : type === 'radio' ? 1 : 0;
  }
  // The first of a list is chosen when none says so.
  return name === 'option' ? 1 : 0;
}
