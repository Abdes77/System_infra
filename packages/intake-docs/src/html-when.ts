// On which screens a rule holds (docs/design/part-40-documents.md, D8): `@media` and the conditions
// written like it. A condition is tried on a set of made-up screens, from a small telephone to a
// wall. One that all of them meet always holds; one that some meet is a rule for a part of the
// readers; and of one this file does not know nobody can tell.
import { bare, partsOf, until, wordsWithoutEscapes } from './html-css.ts';

/** Sets of screens, one bit each. `may`: with those of which it cannot be told. */
export interface When {
  readonly yes: number;
  readonly may: number;
}
interface Screen {
  /** Pixels. */
  width: number;
  height: number;
  density: number;
  isDark: boolean;
  /** Held in a hand. */
  isTouched: boolean;
  /** Its reader wants no movement, and strong contrasts. */
  isCalm: boolean;
}

/** Every screen is at least as wide and high as the smallest, 320, and none is over 4,000. */
const SCREENS: readonly Screen[] = [
  ...['320 320', '320 568', '360 740', '390 844', '430 932', '480 800', '600 960', '620 1000'],
  ...['568 320', '740 360', '844 390', '768 1024', '820 1180', '1000 700', '1024 768', '1180 820'],
  ...['1280 720', '1366 768', '1440 900', '1600 900', '1920 1080', '2560 1440', '3440 1440'],
  ...['4000 4000'],
].map((size, i) => {
  const [width = 0, height = 0] = size.split(' ').map(Number);
  const isTouched = Math.min(width, height) < 700;
  return {
    ...{ width, height, isTouched, density: isTouched ? 2 + (i % 2) : 1 + (i % 2) },
    ...{ isDark: i % 3 === 1, isCalm: i % 5 === 2 },
  };
});

export const ALL = 2 ** SCREENS.length - 1;
export const ALWAYS: When = { yes: ALL, may: ALL };
export const NEVER: When = { yes: 0, may: 0 };
export const UNSURE: When = { yes: 0, may: ALL };

const not = ({ yes, may }: When): When => ({ yes: ALL & ~may, may: ALL & ~yes });
export const both = (a: When, b: When): When => ({ yes: a.yes & b.yes, may: a.may & b.may });
const either = (a: When, b: When): When => ({ yes: a.yes | b.yes, may: a.may | b.may });
/** It holds where it may, and it is not certain that it does. */
export const doubted = ({ may }: When): When => ({ yes: 0, may });

const on = (test: (screen: Screen) => boolean): When => {
  const yes = SCREENS.reduce((sum, screen, i) => (test(screen) ? sum | (1 << i) : sum), 0);
  return { yes, may: yes };
};

// ---------- conditions ----------

const MAX_LENGTH = 2_000;
const MAX_DEPTH = 8;

/** `a and (b or not c)`. `word` tells what a word means, `leaf` what stands in a bracket, after the
 * name before it. */
export function conditionOf(
  text: string,
  leaf: (inside: string, called: string) => When,
  word: (word: string) => When = () => UNSURE,
  depth = 0,
): When {
  if (depth > MAX_DEPTH || text.length > MAX_LENGTH) return UNSURE;
  let result: When | null = null;
  let joint = '';
  let isNot = false;
  const add = (one: When) => {
    const own = isNot ? not(one) : one;
    if (result === null) result = own;
    else
      result = joint === 'and' ? both(result, own) : joint === 'or' ? either(result, own) : UNSURE;
    joint = '';
    isNot = false;
  };
  for (let at = 0; at < text.length; ) {
    const [name = ''] = /^[^\s()]*/.exec(text.slice(at)) ?? [];
    at += name.length;
    if (text[at] === '(') {
      const end = until(text, at + 1, ')');
      const inside = text.slice(at + 1, end).trim();
      const isNested = name === '' && /^(?:\(|not\b|[a-z-]+\()/.test(inside);
      add(isNested ? conditionOf(inside, leaf, word, depth + 1) : leaf(inside, name));
      at = end + 1;
    } else if (name === '') at++;
    else if (name === 'not') isNot = true;
    else if (name === 'and' || name === 'or') joint = name;
    else if (name !== 'only') add(word(name));
  }
  return result ?? ALWAYS;
}

/** Whether `media`, an attribute or the words after `@media`, holds. */
export function mediaOf(media: string): When {
  const text = wordsWithoutEscapes(bare(media)).trim().toLowerCase();
  if (text === '') return ALWAYS;
  if (text.length > MAX_LENGTH) return UNSURE;
  return partsOf(text, ',')
    .map((given) => {
      const query = given.trim();
      // Before a kind of screen it turns all that follows round.
      const [turn = ''] = /^not\s+(?=[a-z])/.exec(query) ?? [];
      const own = conditionOf(query.slice(turn.length), featureOf, typeOf);
      return turn === '' ? own : not(own);
    })
    .reduce(either, NEVER);
}
const typeOf = (word: string): When => (word === 'all' || word === 'screen' ? ALWAYS : NEVER);

// ---------- what is asked of a screen ----------

/** What a screen says of itself. */
const WORDS: Readonly<Record<string, (screen: Screen) => string>> = {
  orientation: ({ width, height }) => (width > height ? 'landscape' : 'portrait'),
  'prefers-color-scheme': ({ isDark }) => (isDark ? 'dark' : 'light'),
  'prefers-reduced-motion': ({ isCalm }) => (isCalm ? 'reduce' : 'no-preference'),
  'prefers-reduced-transparency': ({ isCalm }) => (isCalm ? 'reduce' : 'no-preference'),
  'prefers-reduced-data': () => 'no-preference',
  'prefers-contrast': ({ isCalm }) => (isCalm ? 'more' : 'no-preference'),
  hover: ({ isTouched }) => (isTouched ? 'none' : 'hover'),
  'any-hover': ({ isTouched }) => (isTouched ? 'none' : 'hover'),
  pointer: ({ isTouched }) => (isTouched ? 'coarse' : 'fine'),
  'any-pointer': ({ isTouched }) => (isTouched ? 'coarse' : 'fine'),
  'forced-colors': () => 'none',
  'inverted-colors': () => 'none',
  scripting: () => 'enabled',
  update: () => 'fast',
  'display-mode': () => 'browser',
  'overflow-block': () => 'scroll',
  'overflow-inline': () => 'scroll',
  scan: () => 'progressive',
};
const NUMBERS: Readonly<Record<string, (screen: Screen) => number>> = {
  width: ({ width }) => width,
  'device-width': ({ width }) => width,
  'inline-size': ({ width }) => width,
  height: ({ height }) => height,
  'device-height': ({ height }) => height,
  'block-size': ({ height }) => height,
  'aspect-ratio': ({ width, height }) => width / height,
  'device-aspect-ratio': ({ width, height }) => width / height,
  resolution: ({ density }) => density,
  '-webkit-device-pixel-ratio': ({ density }) => density,
  color: () => 8,
  'color-index': () => 0,
  monochrome: () => 0,
  grid: () => 0,
};
/** Pixels, or points of a pixel for a density. */
const UNITS: ReadonlyMap<string, number> = new Map([
  ...([
    ['', 1],
    ['px', 1],
    ['em', 16],
    ['rem', 16],
    ['ch', 8],
    ['ex', 8],
    ['pt', 4 / 3],
  ] as const),
  ...([
    ['pc', 16],
    ['in', 96],
    ['cm', 96 / 2.54],
    ['mm', 9.6 / 2.54],
    ['q', 2.4 / 2.54],
  ] as const),
  ...([
    ['dppx', 1],
    ['x', 1],
    ['dpi', 1 / 96],
    ['dpcm', 2.54 / 96],
  ] as const),
]);

function numberOf(value: string): number | undefined {
  const [, number, unit = '', under] =
    /^([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)([a-z]*)(?:\s*\/\s*(\d+(?:\.\d+)?))?$/.exec(value) ??
    [];
  const by = UNITS.get(unit);
  if (number === undefined || by === undefined) return undefined;
  return (Number(number) * by) / Number(under ?? 1);
}

type Sign = '<' | '<=' | '>' | '>=' | '=';
const meets = (one: number, sign: Sign, other: number): boolean =>
  sign === '<'
    ? one < other
    : sign === '<='
      ? one <= other
      : sign === '>'
        ? one > other
        : sign === '>='
          ? one >= other
          : Math.abs(one - other) < 1e-6;
const TURNED = { '<': '>', '<=': '>=', '>': '<', '>=': '<=', '=': '=' } as const;

/** What stands in a bracket: `min-width: 1px`, `400px <= width < 700px`, `hover`. */
export function featureOf(inside: string, called = ''): When {
  const text = inside.trim().toLowerCase();
  // Only browsers of one maker that are no longer made know these.
  if (/^-(?:ms|o)-/.test(text)) return NEVER;
  if (called !== '' || text.length > 200) return UNSURE;
  const [first = '', ...others] = text.split(/([<>]=?|=)/).map((part) => part.trim());
  if (others.length > 0) return rangeOf([first, ...others]);
  const colon = text.indexOf(':');
  const name = (colon < 0 ? text : text.slice(0, colon)).trim();
  const value = colon < 0 ? undefined : text.slice(colon + 1).trim();
  const plain = name.replace(/^(-webkit-)?(?:min|max)-/, '$1');
  const number = Object.hasOwn(NUMBERS, plain) ? NUMBERS[plain] : undefined;
  if (number) {
    if (value === undefined) return plain === name ? on((screen) => number(screen) > 0) : NEVER;
    const bound = numberOf(value);
    if (bound === undefined) return UNSURE;
    const sign = name.includes('min-') ? '>=' : name.includes('max-') ? '<=' : '=';
    return on((screen) => meets(number(screen), sign, bound));
  }
  const word = Object.hasOwn(WORDS, name) ? WORDS[name] : undefined;
  if (!word) return UNSURE;
  if (value !== undefined) return on((screen) => word(screen) === value);
  return on((screen) => !/^(?:none|no-preference)$/.test(word(screen)));
}

function rangeOf(parts: string[]): When {
  const places = parts.filter((_, i) => i % 2 === 0);
  const at = places.findIndex((name) => Object.hasOwn(NUMBERS, name));
  const number = NUMBERS[places[at] ?? ''];
  if (!number || places.length > 3 || (places.length === 3 && at !== 1)) return UNSURE;
  return places
    .flatMap((place, i): When[] => {
      if (i === at) return [];
      const bound = numberOf(place);
      const sign = parts[2 * Math.min(i, at) + 1] as Sign;
      if (bound === undefined) return [UNSURE];
      return [on((screen) => meets(number(screen), i > at ? sign : TURNED[sign], bound))];
    })
    .reduce(both, ALWAYS);
}

/** The screens parted by what of `sets` holds on them: one of each kind that differs. */
export function kindsOf(sets: Iterable<number>): number[] {
  const kinds = new Map<string, number>();
  const all = [...sets];
  for (let i = 0; i < SCREENS.length; i++) {
    const key = all.map((set) => (set >> i) & 1).join('');
    if (!kinds.has(key)) kinds.set(key, 1 << i);
  }
  return [...kinds.values()];
}
