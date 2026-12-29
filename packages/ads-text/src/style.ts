// The style checks (Q41.307): what each counts in a line, and where. The limits stand in
// `rules/style.json`, one rule for each platform and check, with the page that asks for it.
// Every pattern is fixed here and looks a bounded way back and ahead, so the work is linear.
import { phoneNumbers, webAddresses } from './contacts.ts';
import acronyms from './data/acronyms.json' with { type: 'json' };
import {
  charactersOf,
  type FoldedLine,
  IS_CAPITAL,
  IS_JOINED,
  IS_LATIN,
  IS_LETTER,
  IS_MARK,
  IS_PICTURE,
  IS_PUNCTUATION,
  IS_SECOND,
  IS_SIGN,
  IS_SPACE,
  IS_WORD,
  type Kinds,
  kindsBetween,
  kindsOf,
  type Place,
  placesOf,
  remembered,
  rememberedAt,
  runsOf,
  textOf,
} from './match.ts';
import type { ReadLine } from './readings.ts';
import type { TextFacts, TextRule } from './types.ts';

/** In a loop over a long line a constant of this file is quicker than an imported one. */
const [WORD_KIND, MARK_KIND, CAPITAL_KIND] = [IS_WORD, IS_MARK, IS_CAPITAL];
const [LETTER_KIND, LATIN_KIND, SPACE_KIND, SECOND] = [IS_LETTER, IS_LATIN, IS_SPACE, IS_SECOND];

export type StyleRule = Extract<TextRule, { kind: 'style' }>;
type Check = StyleRule['check'];

/** What is above the limit of a rule: its place, and the count that is compared with the limit. */
export interface Excess extends Place {
  count: number;
}
/**
 * The most issues of one check in one line, and of a text before each check names only the first of
 * every further line: whoever corrects a text reads no more, and one of 100,000 signs would else have
 * as many. No line without an issue loses its first one.
 */
export const MOST_FOUND = 10_000;

export interface StyleInput {
  text: string;
  kinds: Kinds;
  folded: FoldedLine;
  pictures: readonly Place[];
  /** The text with spaces for its pictures: they are not signs too. */
  signs: string;
  signKinds: Kinds;
  /** The line is `businessName`. */
  isName: boolean;
  /** Words that may stand in capitals, as written. */
  capitalWords: ReadonlySet<string>;
}

/** For a limit on how many a line may have: each one beyond the limit, as many as anybody reads. */
const beyond = (places: readonly Place[], max: number, count = places.length): Excess[] =>
  places.slice(max, max + MOST_FOUND).map(({ from, to }) => ({ from, to, count }));

/** Most patterns for signs need one of these. */
const hasSigns = ({ all }: Kinds): boolean => (all & (IS_PUNCTUATION | IS_SIGN)) !== 0;

// Exclamation marks

/** "‼" is two marks. The red and white marks are emoji. */
const exclamationMarks = ({ text, kinds }: StyleInput): Place[] =>
  (hasSigns(kinds) ? placesOf(text, /[!！‼⁉]/gu) : []).flatMap((place) =>
    text[place.from] === '‼' ? [place, place] : [place],
  );

// Capitals

const WORD = /[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu;
/** "FlOwErS": small letters go over into capitals twice. */
const MIXED = /\p{Ll}\p{Lu}+\p{Ll}+\p{Lu}/u;
/** "F.L.O.W.E.R.S", "S A L E": single capitals with the same sign between them. */
const SPELLED =
  /(?<![\p{L}\p{N}\p{M}])\p{Lu}([ .\-‐‑_*·])\p{Lu}(?:\1\p{Lu})*(?![\p{L}\p{N}\p{M}])/gu;
/** The ending of "HVACs" and "HVAC's". */
const PLURAL = /['’]?s$/u;

/** The words of own brands and proven claims that may be in capitals because they are written so. */
export function capitalWordsOf({ brands, proven }: TextFacts): Set<string> {
  const own = [...brands, ...proven].flatMap((fact) => [
    ...(fact.match(WORD) ?? []),
    ...(fact.match(SPELLED) ?? []),
  ]);
  return new Set([...acronyms.words, ...own]);
}

/** `max` is the number of capitals a word may have. */
function capitals({ text, kinds, capitalWords }: StyleInput, max: number): Excess[] {
  if ((kinds.all & IS_CAPITAL) === 0) return [];
  const capitalsIn = (from: number, to: number): number => {
    let count = 0;
    for (let at = from; at < to; at++) {
      if (((kinds.at[at] as number) & (CAPITAL_KIND | SECOND)) === CAPITAL_KIND) count += 1;
    }
    return count;
  };
  const isKnown = (word: string) =>
    capitalWords.has(word) || capitalWords.has(word.replace(PLURAL, ''));
  const found: Excess[] = [];
  const isLetter = (at: number) => ((kinds.at[at] ?? 0) & (LETTER_KIND | MARK_KIND)) !== 0;
  let from = -1;
  for (let at = 0; at <= text.length; at++) {
    if (isLetter(at)) {
      if (from < 0) from = at;
      continue;
    }
    // An apostrophe between two letters belongs to the word.
    if (from < 0 || ("'’".includes(text[at] ?? ' ') && isLetter(at + 1))) continue;
    // A mixed word has four letters too: "aBcD".
    const count = at - from <= Math.min(max, 3) ? 0 : capitalsIn(from, at);
    if (count >= 2 || count > max) {
      const word = text.slice(from, at);
      if ((count > max || MIXED.test(word)) && !isKnown(word)) found.push({ from, to: at, count });
    }
    from = -1;
  }
  for (const { from, to } of maySpell(kinds) ? placesOf(text, SPELLED) : []) {
    const count = capitalsIn(from, to);
    if (count > max && !isKnown(text.slice(from, to))) found.push({ from, to, count });
  }
  return found;
}
/** Whether two capitals stand with one other character between them, as `SPELLED` needs it. */
function maySpell({ at }: Kinds): boolean {
  for (let unit = 2; unit < at.length; unit++) {
    const isBoth = (at[unit] as number) & (at[unit - 2] as number) & CAPITAL_KIND;
    if (isBoth !== 0 && ((at[unit - 1] as number) & WORD_KIND) === 0) return true;
  }
  return false;
}

// Emoji

/** ©, ™ and ‼ are an emoji only so. */
const SELECTED = /[©®™‼⁉]\uFE0F/;
/** ":)", ";-)", "<3". */
const EMOTICON = /(?<!\d)[:;=]['’]?-?[)(DPp](?![\p{L}\p{N}])|<3(?!\d)/gu;

/** One place for each emoji, joined ones and flags included. */
function picturesOf({ text, kinds }: ReadLine, graphemes: () => Int32Array): Place[] {
  const hasSelected = SELECTED.test(text);
  if ((kinds.all & IS_PICTURE) === 0 && !hasSelected) return [];
  // Each picture stands alone, as in most lines that have one.
  if ((kinds.all & IS_JOINED) === 0) return charactersOf(kinds, IS_PICTURE);
  const places: Place[] = [];
  const starts = graphemes();
  for (let at = 1; at < starts.length; at++) {
    const from = starts[at - 1] as number;
    const to = starts[at] as number;
    const isPicture =
      (kindsBetween(kinds, from, to) & IS_PICTURE) !== 0 ||
      (hasSelected && SELECTED.test(text.slice(from, to)));
    if (isPicture) places.push({ from, to });
  }
  return places;
}

function without(text: string, places: readonly Place[]): string {
  let rest = '';
  let at = 0;
  for (const { from, to } of places) {
    rest += text.slice(at, from) + ' '.repeat(to - from);
    at = to;
  }
  return rest + text.slice(at);
}

const emoji = ({ text, kinds, pictures }: StyleInput): Place[] =>
  hasSigns(kinds)
    ? [...pictures, ...placesOf(text, EMOTICON)].sort((a, b) => a.from - b.from)
    : [...pictures];

// Repeated punctuation

const REPEATED = [
  // "!!", "?!", "! ! !"
  /[!?！？‼⁇⁈⁉](?:\s*[!?！？‼⁇⁈⁉])*/gu,
  /[¡¿](?:\s*[¡¿])*/gu,
  // The same sign twice: "--", "$$", "..", but not the name of the language C++.
  /(?!(?<=(?<![\p{L}\p{N}])C)\+\+(?!\+)|[!?！？‼⁇⁈⁉¡¿])([\p{P}\p{S}])\1+/gu,
];

/** These are two marks each. */
const DOUBLE = new Set([...'‼⁇⁈⁉'].map((sign) => sign.charCodeAt(0)));

/** `max` is the number of signs that may stand in a row. */
function repeatedPunctuation({ signs, signKinds }: StyleInput, max: number): Excess[] {
  const found: Excess[] = [];
  if (!hasSigns(signKinds)) return found;
  for (const { from, to } of REPEATED.flatMap((pattern) => placesOf(signs, pattern))) {
    let count = 0;
    for (let at = from; at < to; at++) {
      if (((signKinds.at[at] as number) & (SPACE_KIND | SECOND)) !== 0) continue;
      count += DOUBLE.has(signs.charCodeAt(at)) ? 2 : 1;
    }
    if (count > max) found.push({ from, to, count });
  }
  return found;
}

// Symbols

/** Any sign but those of ordinary text, and phonetic letters, used as small capitals: "❶", "ʀ". */
const ALWAYS =
  /(?![.,;:!?¡¿‼⁇⁈⁉'"‘’‚‛“”„«»‹›()\-‐‑‒–—―…/&+©®™%°#×−*]|\p{Sc})[\p{P}\p{S}]|[\u0250-\u02AF\u1D00-\u1D2B]/u;
/** Signs that are right in some places, and digits that may stand for a letter. */
const SOMETIMES = new RegExp(
  [
    '[%°](?<!\\d\\s?[%°])',
    '[×−](?!\\s?\\d)',
    // "#1" and "C#" are right.
    '#(?![\\p{L}\\p{N}])(?<!\\p{L}#)',
    // The star of a hotel ("5*") is right.
    '\\*(?!(?<=\\d\\*)(?![\\p{L}\\p{N}*]))',
    // Quotation marks as decoration.
    '[«»‹›]{2,}',
    // A sign or a digit in the place of a letter: "sh!t", "f1owers", "b3st", "0ffer".
    '(?<=\\p{L})[!¡](?=\\p{L})',
    // "Just4Kids" and "Kids1st" are right.
    '(?<=\\p{L})(?<!\\d[xX])(?!(?<=\\p{Ll})\\d{1,2}\\p{Lu}|(?<=\\p{L}{3})(?:1st|3rd|[457]th)(?![\\p{L}\\p{N}]))(?:[013457]{1,2}(?=\\p{L}{2})|0(?=\\p{L}))',
    '(?<![\\p{L}\\p{N}])0(?=\\p{L}{3})',
  ].join('|'),
  'uy',
);
const IS_SOMETIMES = /[%°×−#*«»‹›!¡]/;
const IS_LETTER_DIGIT = /[013457]/;
/** A word pulled apart: "f.r.e.e", "f r e e". */
const APART = /(?<![\p{L}\p{N}\p{M}])\p{L}([ .\-‐‑_])\p{L}(?:\1\p{L}){2,}(?![\p{L}\p{N}\p{M}])/uy;
const SEPARATORS = new Set([...' .-‐‑_'].map((sign) => sign.charCodeAt(0)));
const MONEY = /\p{Sc}/u;
const LETTER = /\p{L}/u;
/** Look-alikes of another alphabet, wrong beside a Latin letter. */
const LOOKALIKE = /[\p{Script=Cyrillic}\p{Script=Greek}]/u;
const isLatinAt = ({ at: kinds }: Kinds, at: number): boolean =>
  ((kinds[at] ?? 0) & (LATIN_KIND | SECOND)) === LATIN_KIND;
type Sign = 'always' | 'sometimes' | 'digit' | 'money' | 'lookalike' | 'letter' | 'none';
const signOf = rememberedAt((char): Sign => {
  if (ALWAYS.test(char)) return 'always';
  if (IS_SOMETIMES.test(char)) return 'sometimes';
  if (IS_LETTER_DIGIT.test(char)) return 'digit';
  if (MONEY.test(char)) return 'money';
  if (LOOKALIKE.test(char)) return 'lookalike';
  return LETTER.test(char) ? 'letter' : 'none';
});

const isDigitAt = (text: string, at: number): boolean => {
  const unit = text.charCodeAt(at);
  return unit >= 0x30 && unit <= 0x39;
};
/** The first unit that is no space, from `at` on: one space may stand between an amount and its sign. */
const overSpace = ({ at: kinds }: Kinds, at: number, step: 1 | -1): number =>
  ((kinds[at] ?? 0) & SPACE_KIND) !== 0 ? at + step : at;

/**
 * Whether `SOMETIMES` can find a digit here: only behind a letter, or a "0" at the start of a word, and
 * only before a letter, with one more digit between them at most. Most digits stand in numbers.
 */
function mayBeLetter(text: string, { at: kinds }: Kinds, at: number): boolean {
  const isLetterAt = (unit: number) => ((kinds[unit] ?? 0) & LETTER_KIND) !== 0;
  if (!isLetterAt(at - 1) && text[at] !== '0') return false;
  return isLetterAt(at + 1) || (isDigitAt(text, at + 1) && isLetterAt(at + 2));
}

/** The sign of an amount with one: "$49", "$.50", "5 €"; not that of "$ave". */
function hasAmount(text: string, kinds: Kinds, from: number, to: number): boolean {
  const after = overSpace(kinds, to, 1);
  return (
    isDigitAt(text, after) || text[after] === '.' || isDigitAt(text, overSpace(kinds, from - 1, -1))
  );
}

/** Where what a pattern with the flag `y` finds here ends, or -1. */
function endOf(pattern: RegExp, text: string, from: number): number {
  pattern.lastIndex = from;
  return pattern.test(text) ? pattern.lastIndex : -1;
}

/** Where what begins here and is no ordinary text ends, or -1. */
function symbolEnd(
  text: string,
  kinds: Kinds,
  from: number,
  to: number,
  codePoint: number,
): number {
  // No word pulled apart begins inside another one.
  const mayBeApart = () =>
    ((kinds.at[from - 1] ?? 0) & WORD_KIND) === 0 && SEPARATORS.has(text.charCodeAt(to));
  switch (signOf(codePoint)) {
    case 'always':
      return to;
    case 'digit':
      return mayBeLetter(text, kinds, from) ? endOf(SOMETIMES, text, from) : -1;
    case 'sometimes':
      return endOf(SOMETIMES, text, from);
    case 'money':
      return hasAmount(text, kinds, from, to) ? -1 : to;
    case 'lookalike':
      if (isLatinAt(kinds, from - 1) || isLatinAt(kinds, to)) return to;
      return mayBeApart() ? endOf(APART, text, from) : -1;
    case 'letter':
      return mayBeApart() ? endOf(APART, text, from) : -1;
    default:
      return -1;
  }
}

/** Places in order: all of them are counted, and as many kept as anybody reads. */
interface Counted {
  places: Place[];
  count: number;
}
function keep(counted: Counted, from: number, to: number): void {
  counted.count += 1;
  if (counted.places.length < MOST_FOUND) counted.places.push({ from, to });
}

/** Signs, look-alikes and words pulled apart. One look at each character: a line may be all signs. */
function symbolPlaces(text: string, kinds: Kinds): Counted {
  const found: Counted = { places: [], count: 0 };
  for (let at = 0; at < text.length; ) {
    const codePoint = text.codePointAt(at) as number;
    const next = at + (codePoint > 0xffff ? 2 : 1);
    const end = symbolEnd(text, kinds, at, next, codePoint);
    // "Y.M.C.A": initials are for `capitals` to judge, and right in a name.
    if (end > at && (end - at < 3 || !INITIALS.test(text.slice(at, end)))) keep(found, at, end);
    at = Math.max(end, next);
  }
  return found;
}
const INITIALS = /^\p{Lu}(?:[ .]\p{Lu})+$/u;
/** A pair of asterisks for a note is right too: "Evening moves*. *Conditions apply". */
const NOTE = /^[^*]*[\p{L}\p{N}]\*[^*]*[.!?]\s\*\p{L}[^*]*$/u;
/** Letters and numbers beyond ASCII, with their marks. */
const LETTER_OR_NUMBER = /(?![\w])[\p{L}\p{N}]\p{M}{0,30}|[a-z]\p{M}{1,30}/iuy;
/** Ordinals, fractions, and the powers of a unit: "m²". */
const USUAL_NUMBER = /^[ªº¼-¾⅐-⅞]$/u;
const POWER = /(?:^|[^\p{L}])(?:[cdkm]?m|ft|in|yd|mi)$/iu;

const MARKED = /\p{Script=Latin}\p{M}/u;
const OTHER_NUMBER = /^\p{No}/u;

/** A letter or number in fancy dress: superscript, mathematical, circled, full width, struck out. */
const isDressed = (char: string): boolean => {
  const composed = char.normalize('NFC');
  if (MARKED.test(composed)) return true;
  if (USUAL_NUMBER.test(char)) return false;
  return OTHER_NUMBER.test(char) || composed !== char.normalize('NFKC');
};
const isDressedPart = remembered(isDressed);
/** The same for a character without a mark. */
const isDressedChar = rememberedAt(isDressed);
const isSuperscript = (codePoint: number): boolean => codePoint === 0xb2 || codePoint === 0xb3;
function dressedIn(text: string, { at: kinds }: Kinds): Counted {
  const found: Counted = { places: [], count: 0 };
  for (let at = 0; at < text.length; ) {
    // Most characters are plain ones without a mark.
    if (text.charCodeAt(at) < 0x80 && ((kinds[at + 1] ?? 0) & MARK_KIND) === 0) {
      at += 1;
      continue;
    }
    const codePoint = text.codePointAt(at) as number;
    let next = at + (codePoint > 0xffff ? 2 : 1);
    const isMarked = ((kinds[next] ?? 0) & MARK_KIND) !== 0;
    const kind = kinds[at] as number;
    if ((codePoint >= 0x80 || isMarked) && (kind & WORD_KIND) !== 0) {
      let dressed = false;
      if (!isMarked) {
        dressed = isSuperscript(codePoint)
          ? !POWER.test(text.slice(Math.max(0, at - 3), at))
          : (kind & MARK_KIND) === 0 && isDressedChar(codePoint);
      } else {
        LETTER_OR_NUMBER.lastIndex = at;
        const part = LETTER_OR_NUMBER.exec(text)?.[0] ?? '';
        dressed = part !== '' && isDressedPart(part);
        next = Math.max(next, at + part.length);
      }
      if (dressed) keep(found, at, next);
    }
    at = next;
  }
  return found;
}

/** A name also has no "®", "©" or "™". */
function symbols({ signs, signKinds, isName }: StyleInput, max: number): Excess[] {
  const rest = signs.includes('*') && NOTE.test(signs) ? signs.replace(ASTERISK, ' ') : signs;
  const kinds = rest === signs ? signKinds : kindsOf(rest);
  const found = [symbolPlaces(rest, kinds), dressedIn(rest, kinds)];
  const marks = isName ? placesOf(rest, NAME_MARK) : [];
  const places = [...found.flatMap((one) => one.places), ...marks];
  const count = marks.length + found.reduce((sum, one) => sum + one.count, 0);
  return beyond(
    places.sort((a, b) => a.from - b.from),
    max,
    count,
  );
}
const ASTERISK = /\*/g;
const NAME_MARK = /[©®™]/gu;

// All of them

/** `duplicate` compares lines and stands in `check.ts`. */
const EXCESS: Partial<Record<Check, (input: StyleInput, max: number) => Excess[]>> = {
  exclamation: (input, max) => beyond(exclamationMarks(input), max),
  capitals,
  repeated_punctuation: repeatedPunctuation,
  symbols,
  emoji: (input, max) => beyond(emoji(input), max),
  phone_in_text: ({ text, folded, isName }, max) => beyond(phoneNumbers(text, folded, isName), max),
  url_in_text: ({ text, folded }, max) => beyond(webAddresses(text, folded), max),
};

/** `graphemes` gives the `graphemeStarts` of the text; it is asked only when they are needed. */
export function styleInput(
  line: ReadLine,
  isName: boolean,
  capitalWords: ReadonlySet<string>,
  graphemes: () => Int32Array,
): StyleInput {
  const { text, kinds, folded } = line;
  const pictures = picturesOf(line, graphemes);
  const signs = pictures.length === 0 ? text : without(text, pictures);
  const signKinds = pictures.length === 0 ? kinds : kindsOf(signs);
  return { text, kinds, folded, pictures, signs, signKinds, isName, capitalWords };
}

/** What of a line is above the limit of a rule. */
export function styleExcess({ check, max }: StyleRule, input: StyleInput): Excess[] {
  return EXCESS[check]?.(input, max) ?? [];
}

/** Two lines are the same when their words are: case, white space and punctuation do not count. */
export function lineKey({ text, kinds }: FoldedLine): string {
  const words = runsOf(kinds, IS_WORD | IS_SIGN);
  if (words.length === 0) return text.trim();
  // Never longer than the text: something stands between two words.
  const key = new Uint16Array(text.length);
  let size = 0;
  for (const { from, to } of words) {
    if (size > 0) key[size++] = 0x20;
    for (let at = from; at < to; at++) key[size++] = text.charCodeAt(at);
  }
  return textOf(key.subarray(0, size));
}
