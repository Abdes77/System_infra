// Which colours of a page's style sheets are the business's own, for `brand.ts`: what a rule is
// about (a header, a button, a link, a heading), whether this page uses it, and what it weighs.
import { CLEAR, Colors, channelsOf, isNeutral, isSingle, variablesIn } from './brand-color.ts';
import {
  brokenLines,
  type CssDeclaration,
  type CssRule,
  type CssSelector,
  type CssSubject,
  type CssValue,
  isOtherMedium,
  MAX_BROKEN_LINES,
  MAX_SELECTORS,
  rulesOf,
  styleRule,
} from './brand-css.ts';
import { type Element, MAX_NAMES } from './brand-page.ts';
import type { Sure } from './found.ts';

/** Colours the function gives. */
export const MAX_COLORS = 8;
/** `<style>` elements that are read. */
export const MAX_STYLE_ELEMENTS = 500;
/** Elements whose `style` attribute is read. */
export const MAX_STYLED = 2_000;
/** Theme colours a page may name before one can be read. */
const MAX_THEMES = 10;
/** The heaviest colours that are compared with each other. */
const MAX_COMPARED = 256;
/** Two colours nearer than this in every channel are one. */
const NEAR = 12;
/** A colour gets the weight of one kind of rule at most this many times. */
const MAX_USES = 3;

type Kind = 'theme' | 'variable' | 'header' | 'button' | 'link' | 'heading';
const WEIGHT: Readonly<Record<Kind, number>> = {
  theme: 6,
  variable: 5,
  header: 4,
  button: 4,
  link: 2,
  heading: 1,
};
const SURE: Readonly<Record<Kind, Sure>> = {
  theme: 3,
  variable: 2,
  header: 2,
  button: 2,
  link: 1,
  heading: 1,
};

/** What an element is, as bits: a class may be carried by several elements. */
const HEADER = 1;
const BUTTON = 2;
const LINK = 4;
const HEADING = 8;

const HEADING_TAG = /^h[1-6]$/;
const HEADER_NAME =
  /^(?:(?:site|main|top|global)-?header|header(?:-(?:main|top|wrapper|container))?|nav|navbar|(?:site|main|top|primary)-?nav(?:igation|bar)?|navigation|top-?bar|masthead|main-?menu)$/;
const BUTTON_NAME = /^(?:btn|button)(?:-.+)?$|-(?:btn|button)$/;
/** Classes a widget brings along. */
const WIDGET = /cookie|consent|wp-block|elementor-|swiper|(?<![a-z0-9])fa-/;
/** Colours with a meaning of their own (red for danger) or of another firm. */
const FOREIGN_NAME =
  /^\.(?:btn|button|text|bg|link|alert)-(?:outline-)?(?:danger|warning|success|error|info)$|facebook|twitter|linkedin|whatsapp|instagram|youtube|pinterest|google|klarna|paypal|swish/;
/** Around a `header` or `nav` that is not the page's. */
const CONTENT_TAGS = new Set(['article', 'aside', 'main', 'blockquote', 'footer', 'dialog']);

const BRAND_VARIABLE = /primary|brand|accent/;
/** The colour of a state, or of the text on the colour. */
const OTHER_VARIABLE =
  /hover|focus|(?<!inter)active|disabled|visited|foreground|contrast|shadow|text-primary|primary-text|on-primary/;
/** Variables of a framework, a shop (`--wc-`) or a cookie banner (`--cc-`): they count when a rule that counts uses them. */
const FRAMEWORK_VARIABLE =
  /^--(?:bs|bulma|tw|wp|uk|mdc|mdl|mat|md|mui|chakra|mantine|ant|el|van|ion|sl|pf|fds|wc|cc)-/;
/** The one variable of a framework a site sets itself; its other shades are worked out from it. */
const FRAMEWORK_MAIN =
  /^--(?:bs|bulma|mui|mantine|ion|el|van)-(?:color-)?(?:primary|brand|accent)$/;
/** Main colours frameworks come with: Bootstrap 3 to 5, Bulma, Foundation, UIkit, Material, Element, Ant, Ionic, WordPress. */
const FRAMEWORK_COLORS = new Set([
  '#337ab7',
  '#007bff',
  '#0d6efd',
  '#00d1b2',
  '#1779ba',
  '#1e87f0',
  '#1976d2',
  '#3f51b5',
  '#6200ee',
  '#409eff',
  '#1677ff',
  '#1890ff',
  '#3880ff',
  '#0073aa',
  '#007cba',
]);

interface Weighed {
  color: string;
  weight: number;
  sure: Sure;
}
interface Use {
  /** Null: the last word is that there is no colour. */
  readonly color: string | null;
  readonly kinds: readonly Kind[];
  readonly names: readonly string[];
}

/** The style sheets and the elements of a page, and the colours they come to. */
export class Palette {
  /** The kinds of the elements that carry a `.class` or an `#id`. */
  readonly #names = new Map<string, number>();
  readonly #styled: { css: string; bits: number; root: boolean }[] = [];
  readonly #sheets: string[] = [];
  readonly #theme: string[] = [];
  #sheet: string | null = null;

  open(element: Element): void {
    const { name, attributes, inert, hidden } = element;
    if (name === 'style') {
      const type = attributes.type?.trim().toLowerCase() ?? '';
      const read = (type === '' || type === 'text/css') && !isOtherCondition(attributes.media);
      this.#sheet = read ? '' : null;
      return;
    }
    if (inert) return;
    if (name === 'meta') {
      const key = attributes.name?.trim().toLowerCase();
      if (key !== 'theme-color' || isOtherCondition(attributes.media)) return;
      if (this.#theme.length < MAX_THEMES)
        this.#theme.push((attributes.content ?? '').slice(0, 200));
      return;
    }
    const isRoot = name === 'html' || name === 'body';
    const bits = hidden || element.consent ? 0 : bitsOf(element);
    for (const word of element.classes) this.#add(`.${word}`, bits);
    const id = attributes.id;
    if (id !== undefined && id.length <= MAX_NAMES) this.#add(`#${id}`, bits);
    const css = attributes.style;
    if (css !== undefined && (isRoot || bits !== 0) && this.#styled.length < MAX_STYLED) {
      this.#styled.push({ css, bits, root: isRoot });
    }
  }

  text(text: string): void {
    if (this.#sheet !== null) this.#sheet += text;
  }

  close(element: Element): void {
    if (element.name !== 'style') return;
    if (this.#sheet !== null && this.#sheets.length < MAX_STYLE_ELEMENTS) {
      this.#sheets.push(this.#sheet);
    }
    this.#sheet = null;
  }

  #add(name: string, bits: number): void {
    this.#names.set(name, (this.#names.get(name) ?? 0) | bits);
  }

  /** `linked`: the texts of the linked sheets, read first. `maxCss`: characters read in all. */
  found(linked: readonly string[], maxCss: number): Weighed[] {
    let left = maxCss;
    let broken = MAX_BROKEN_LINES;
    /** The part of a text that is still within the limits; null for a text that is not read. */
    const take = (css: string): string | null => {
      const part = css.slice(0, left);
      const lines = brokenLines(part, broken);
      if (part.length === 0 || lines > broken) return null;
      broken -= lines;
      left -= part.length;
      return part;
    };

    const rules: CssRule[] = [];
    let selectors = MAX_SELECTORS;
    for (const css of [...linked, ...this.#sheets]) {
      const part = take(css);
      if (part === null) continue;
      for (const rule of rulesOf(part, part.length < css.length, selectors)) {
        selectors -= rule.selectors.length;
        rules.push(rule);
      }
    }
    const styled: { rule: CssRule; bits: number; root: boolean }[] = [];
    for (const { css, bits, root } of this.#styled) {
      const part = take(css);
      if (part?.length === css.length) styled.push({ rule: styleRule(part), bits, root });
    }

    const variables = variablesOf(
      rules,
      styled.filter(({ root }) => root).map(({ rule }) => rule),
    );
    const colors = new Colors(variables);
    const uses = this.#uses(rules, colors);
    for (const { rule, bits } of styled) {
      for (const [kinds, value] of [
        [backgroundKinds(bits), lastColor(rule, isBackground, colors)],
        [textKinds(bits), lastColor(rule, isText, colors)],
      ] as const) {
        if (value !== null && kinds.length > 0) uses.push({ ...value, kinds });
      }
    }
    return this.#weigh(uses, variables, colors);
  }

  /** What the rules say in the end: a later rule with the same selector replaces an earlier one. */
  #uses(rules: readonly CssRule[], colors: Colors): Use[] {
    const uses = new Map<string, Use>();
    for (const rule of rules) {
      const background = lastColor(rule, isBackground, colors);
      const text = lastColor(rule, isText, colors);
      if (background === null && text === null) continue;
      for (const selector of rule.selectors) {
        const bits = this.#bitsOf(selector);
        if (bits === 0) continue;
        const key = `${rule.inner ? '@' : ''}${selector.text}`;
        const onBackground = backgroundKinds(bits);
        const onText = textKinds(bits);
        if (background !== null && onBackground.length > 0) {
          uses.set(`b ${key}`, { ...background, kinds: onBackground });
        }
        if (text !== null && onText.length > 0) uses.set(`t ${key}`, { ...text, kinds: onText });
      }
    }
    return [...uses.values()];
  }

  /** What the elements of a selector are; 0 when its colours do not count. */
  #bitsOf({ text, special, classes, anyClass, around, subject }: CssSelector): number {
    if (special || WIDGET.test(text.toLowerCase())) return 0;
    if (classes.some((name) => !this.#names.has(`.${name}`))) return 0;
    if (anyClass.length > 0 && !anyClass.some((name) => this.#names.has(`.${name}`))) return 0;
    if (subject.names.some((name) => FOREIGN_NAME.test(name.toLowerCase()))) return 0;
    const own = subjectBits(subject);
    const inContent = around.some((tag) => CONTENT_TAGS.has(tag));
    if (own !== 0) return inContent ? own & ~HEADER : own;
    if (subject.tag !== null || subject.names.length === 0) return 0;
    // `.top` says nothing by itself: what it is, the elements of this page that carry it say.
    return subject.names.reduce((bits, name) => bits & (this.#names.get(name) ?? 0), ~0);
  }

  #weigh(
    uses: readonly Use[],
    variables: ReadonlyMap<string, CssValue>,
    colors: Colors,
  ): Weighed[] {
    const counts = new Map<string, Map<Kind, number>>();
    const count = (color: string | null, kind: Kind) => {
      if (color === null || color === CLEAR || isNeutral(color)) return;
      const kinds = counts.get(color) ?? new Map<Kind, number>();
      counts.set(color, kinds);
      kinds.set(kind, Math.min(MAX_USES, (kinds.get(kind) ?? 0) + 1));
    };
    // The browser takes the first it can read.
    for (const content of this.#theme) {
      const value = styleRule(`color:${content}`).declarations[0];
      const color = value !== undefined && isSingle(value) ? colors.first(value) : null;
      if (color === null) continue;
      count(color, 'theme');
      break;
    }
    const used = usedVariables(uses, variables);
    for (const [name, value] of variables) {
      const lower = name.toLowerCase();
      if (!BRAND_VARIABLE.test(lower) || OTHER_VARIABLE.test(lower) || WIDGET.test(lower)) continue;
      if (!isSingle(value)) continue;
      const color = colors.first(value);
      const isFramework =
        (color !== null && FRAMEWORK_COLORS.has(color)) ||
        (FRAMEWORK_VARIABLE.test(lower) && !FRAMEWORK_MAIN.test(lower));
      if (!isFramework || used.has(name)) count(color, 'variable');
    }
    for (const { color, kinds } of uses) for (const kind of kinds) count(color, kind);

    const all = [...counts].map(([color, kinds]): Weighed => {
      let weight = 0;
      let sure: Sure = 1;
      for (const [kind, times] of kinds) {
        weight += WEIGHT[kind] * times;
        if (SURE[kind] > sure) sure = SURE[kind];
      }
      return { color, weight, sure };
    });
    return merged(all);
  }
}

const isOtherCondition = (media: string | undefined) =>
  media !== undefined && media.trim() !== '' && isOtherMedium(media);

function bitsOf({ name, attributes, classes, content }: Element): number {
  const role = attributes.role?.trim().toLowerCase() ?? null;
  const type = attributes.type?.trim().toLowerCase();
  const isSubmit = name === 'input' && (type === 'submit' || type === 'button');
  const names = classes.map((word) => `.${word}`);
  const id = attributes.id;
  if (id !== undefined && id.length <= MAX_NAMES) names.push(`#${id}`);
  const own = subjectBits({ tag: name, names, submit: isSubmit, role });
  return content ? own & ~HEADER : own;
}

/** What an element is by its tag, its role and the usual names. */
function subjectBits({ tag, names, submit, role }: CssSubject): number {
  const words = names.map((name) => name.slice(1).toLowerCase());
  if (tag === 'button' || submit || role === 'button') return BUTTON;
  if (names.some((name, index) => name.startsWith('.') && BUTTON_NAME.test(words[index] ?? ''))) {
    return BUTTON;
  }
  if (tag === 'a') return LINK;
  if (tag !== null && HEADING_TAG.test(tag)) return HEADING;
  if (tag === 'header' || tag === 'nav' || role === 'banner' || role === 'navigation')
    return HEADER;
  return words.some((word) => HEADER_NAME.test(word)) ? HEADER : 0;
}

function backgroundKinds(bits: number): readonly Kind[] {
  if ((bits & HEADER) !== 0) return ['header'];
  return (bits & BUTTON) !== 0 ? ['button'] : [];
}
function textKinds(bits: number): readonly Kind[] {
  if ((bits & LINK) !== 0) return ['link'];
  return (bits & HEADING) !== 0 ? ['heading'] : [];
}

const isBackground = (name: string) => name === 'background' || name === 'background-color';
const isText = (name: string) => name === 'color';

/** The colour of the last declaration that has one, and the variables it is written with. */
function lastColor(
  rule: CssRule,
  isWanted: (name: string) => boolean,
  colors: Colors,
): Omit<Use, 'kinds'> | null {
  let last: CssDeclaration | null = null;
  let color: string | null = null;
  for (const declaration of rule.declarations) {
    if (!isWanted(declaration.name)) continue;
    const value = colors.first(declaration);
    if (value === null) continue;
    last = declaration;
    color = value;
  }
  if (last === null) return null;
  return { color: color === CLEAR ? null : color, names: variablesIn(last) };
}

/** The variables of `:root`, `html` and `body`: the last one wins, one inside `@media` only where none stands outside. */
function variablesOf(
  rules: readonly CssRule[],
  styles: readonly CssRule[],
): ReadonlyMap<string, CssValue> {
  const outer = new Map<string, CssValue>();
  const inner = new Map<string, CssValue>();
  const read = (rule: CssRule) => {
    for (const declaration of rule.declarations) {
      if (declaration.name.startsWith('--')) {
        (rule.inner ? inner : outer).set(declaration.name, declaration);
      }
    }
  };
  for (const rule of rules) if (rule.selectors.some(({ root }) => root)) read(rule);
  for (const rule of styles) read(rule);
  for (const [name, value] of inner) if (!outer.has(name)) outer.set(name, value);
  return outer;
}

/** The variables the counted rules use, with those they are made of. */
function usedVariables(
  uses: readonly Use[],
  variables: ReadonlyMap<string, CssValue>,
): ReadonlySet<string> {
  const used = new Set<string>();
  const open: string[] = [];
  const add = (name: string) => {
    if (used.has(name)) return;
    used.add(name);
    open.push(name);
  };
  for (const { names } of uses) for (const name of names) add(name);
  for (let name = open.pop(); name !== undefined; name = open.pop()) {
    const value = variables.get(name);
    if (value !== undefined) for (const next of variablesIn(value)) add(next);
  }
  return used;
}

/** The heaviest colours, those that are nearly the same as one. */
function merged(all: Weighed[]): Weighed[] {
  const heaviest = (a: Weighed, b: Weighed) => b.weight - a.weight;
  const kept: Weighed[] = [];
  for (const one of all.sort(heaviest).slice(0, MAX_COMPARED)) {
    const channels = channelsOf(one.color);
    const same = kept.find(({ color }) =>
      channelsOf(color).every(
        (channel, index) => Math.abs(channel - (channels[index] ?? 0)) < NEAR,
      ),
    );
    if (same === undefined) {
      kept.push({ ...one });
      continue;
    }
    same.weight += one.weight;
    if (one.sure > same.sure) same.sure = one.sure;
  }
  return kept.sort(heaviest).slice(0, MAX_COLORS);
}
