// The style checks (Q41.307): what each counts in a line, and where. The limits stand in
// `rules/style.json`, one rule for each platform and check, with the page that asks for it.
// Every pattern is fixed here and looks a bounded way back and ahead, so the work is linear.
import { phoneNumbers, webAddresses } from './contacts.ts';
import acronyms from './data/acronyms.json' with { type: 'json' };
import {
  type FoldedLine,
  isCapitalAt,
  isMarkAt,
  isSpaceAt,
  isWordAt,
  type Place,
  placesOf,
  remembered,
  rememberedAt,
} from './match.ts';
import type { TextFacts, TextRule } from './types.ts';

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
  folded: FoldedLine;
  pictures: readonly Place[];
  /** The text with spaces for its pictures: they are not signs too. */
  signs: string;
  /** The line is `businessName`. */
  isName: boolean;
  /** Words that may stand in capitals, as written. */
  capitalWords: ReadonlySet<string>;
}

/** For a limit on how many a line may have: each one beyond the limit, as many as anybody reads. */
const beyond = (places: readonly Place[], max: number, count = places.length): Excess[] =>
  places.slice(max, max + MOST_FOUND).map(({ from, to }) => ({ from, to, count }));

// Exclamation marks

/** "‼" is two marks. The red and white marks are emoji. */
const exclamationMarks = (text: string): Place[] =>
  placesOf(text, /[!！‼⁉]/gu).flatMap((place) =>
    text[place.from] === '‼' ? [place, place] : [place],
  );

// Capitals

const WORD = /[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu;
const HAS_CAPITAL = /\p{Lu}/u;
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
function capitals({ text, capitalWords }: StyleInput, max: number): Excess[] {
  if (!HAS_CAPITAL.test(text)) return [];
  const excess = ({ from, to }: Place): Excess => {
    let count = 0;
    for (let at = from; at < to; at++) if (isCapitalAt(text, at)) count += 1;
    return { from, to, count };
  };
  const isKnown = (word: string) =>
    capitalWords.has(word) || capitalWords.has(word.replace(PLURAL, ''));
  const words: Excess[] = [];
  for (const place of placesOf(text, WORD)) {
    // A mixed word has four letters too: "aBcD".
    if (place.to - place.from <= Math.min(max, 3)) continue;
    const found = excess(place);
    if (found.count < 2 && found.count <= max) continue;
    const word = text.slice(place.from, place.to);
    if ((found.count > max || MIXED.test(word)) && !isKnown(word)) words.push(found);
  }
  return [
    ...words,
    ...placesOf(text, SPELLED)
      .map(excess)
      .filter(({ from, to, count }) => count > max && !isKnown(text.slice(from, to))),
  ];
}

// Emoji

/** A pictograph that is only sometimes an emoji (a heart, a telephone) counts as one; ©, ™ and ‼ do not. */
const EMOJI =
  /\p{Emoji_Presentation}|\p{Regional_Indicator}|\u20E3|(?![©®™‼⁉])(?=\p{Emoji})\p{Extended_Pictographic}|[©®™‼⁉]\uFE0F/u;
/** ":)", ";-)", "<3". */
const EMOTICON = /(?<!\d)[:;=]['’]?-?[)(DPp](?![\p{L}\p{N}])|<3(?!\d)/gu;
const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });

/** One place for each emoji, joined ones and flags included. */
function picturesOf(text: string): Place[] {
  if (!EMOJI.test(text)) return [];
  return Array.from(graphemes.segment(text))
    .filter(({ segment }) => EMOJI.test(segment))
    .map(({ segment, index }) => ({ from: index, to: index + segment.length }));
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

const emoji = ({ text, pictures }: StyleInput): Place[] =>
  [...pictures, ...placesOf(text, EMOTICON)].sort((a, b) => a.from - b.from);

// Repeated punctuation

const REPEATED = [
  // "!!", "?!", "! ! !"
  /[!?！？‼⁇⁈⁉](?:\s*[!?！？‼⁇⁈⁉])*/gu,
  /[¡¿](?:\s*[¡¿])*/gu,
  // The same sign twice: "--", "$$", "..", but not the name of the language C++.
  /(?!(?<=(?<![\p{L}\p{N}])C)\+\+(?!\+)|[!?！？‼⁇⁈⁉¡¿])([\p{P}\p{S}])\1+/gu,
];

const DOUBLE = /[‼⁇⁈⁉]/gu;
const SPACES = /\s/g;
const PLAIN_RUN = /^[^\s‼⁇⁈⁉]*$/;

/** `max` is the number of signs that may stand in a row. */
function repeatedPunctuation({ signs }: StyleInput, max: number): Excess[] {
  return REPEATED.flatMap((pattern) => placesOf(signs, pattern))
    .map((place) => {
      const run = signs.slice(place.from, place.to);
      return {
        ...place,
        count: PLAIN_RUN.test(run)
          ? [...run].length
          : [...run.replace(SPACES, '').replace(DOUBLE, '!!')].length,
      };
    })
    .filter(({ count }) => count > max);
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
const IS_SOMETIMES = /[%°×−#*«»‹›!¡013457]/;
/** A word pulled apart: "f.r.e.e", "f r e e". */
const APART = /(?<![\p{L}\p{N}\p{M}])\p{L}([ .\-‐‑_])\p{L}(?:\1\p{L}){2,}(?![\p{L}\p{N}\p{M}])/uy;
const isSeparator = (char: string | undefined): boolean =>
  char !== undefined && ' .-‐‑_'.includes(char);
const MONEY = /\p{Sc}/u;
const LETTER = /\p{L}/u;
/** Look-alikes of another alphabet, wrong beside a Latin letter. */
const LOOKALIKE = /[\p{Script=Cyrillic}\p{Script=Greek}]/u;
const LATIN = /\p{Script=Latin}/u;
const isLatin = rememberedAt((char) => LATIN.test(char));
const isLatinAt = (text: string, at: number): boolean =>
  at >= 0 && at < text.length && isLatin(text.codePointAt(at) as number);
type Sign = 'always' | 'sometimes' | 'money' | 'lookalike' | 'letter' | 'none';
const signOf = rememberedAt((char): Sign => {
  if (ALWAYS.test(char)) return 'always';
  if (IS_SOMETIMES.test(char)) return 'sometimes';
  if (MONEY.test(char)) return 'money';
  if (LOOKALIKE.test(char)) return 'lookalike';
  return LETTER.test(char) ? 'letter' : 'none';
});

const isDigitAt = (text: string, at: number): boolean => {
  const char = text[at] ?? '';
  return char >= '0' && char <= '9';
};
/** The first unit that is no space, from `at` on: one space may stand between an amount and its sign. */
const overSpace = (text: string, at: number, step: 1 | -1): number =>
  isSpaceAt(text, at) ? at + step : at;

/** The sign of an amount with one: "$49", "$.50", "5 €"; not that of "$ave". */
function hasAmount(text: string, from: number, to: number): boolean {
  const after = overSpace(text, to, 1);
  return (
    isDigitAt(text, after) || text[after] === '.' || isDigitAt(text, overSpace(text, from - 1, -1))
  );
}

/** Where what begins here and is no ordinary text ends, or -1. */
function symbolEnd(text: string, from: number, to: number, codePoint: number): number {
  const matchEnd = (pattern: RegExp): number => {
    pattern.lastIndex = from;
    return pattern.test(text) ? pattern.lastIndex : -1;
  };
  switch (signOf(codePoint)) {
    case 'always':
      return to;
    case 'sometimes':
      return matchEnd(SOMETIMES);
    case 'money':
      return hasAmount(text, from, to) ? -1 : to;
    case 'lookalike':
      if (isLatinAt(text, from - 1) || isLatinAt(text, to)) return to;
      return isSeparator(text[to]) ? matchEnd(APART) : -1;
    case 'letter':
      return isSeparator(text[to]) ? matchEnd(APART) : -1;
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
function symbolPlaces(text: string): Counted {
  const found: Counted = { places: [], count: 0 };
  for (let at = 0; at < text.length; ) {
    const codePoint = text.codePointAt(at) as number;
    const next = at + (codePoint > 0xffff ? 2 : 1);
    const end = symbolEnd(text, at, next, codePoint);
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
function dressedIn(text: string): Counted {
  const found: Counted = { places: [], count: 0 };
  for (let at = 0; at < text.length; ) {
    const codePoint = text.codePointAt(at) as number;
    let next = at + (codePoint > 0xffff ? 2 : 1);
    const isMarked = isMarkAt(text, next);
    if ((codePoint >= 0x80 || isMarked) && isWordAt(text, at)) {
      let dressed = false;
      if (!isMarked) {
        dressed = isSuperscript(codePoint)
          ? !POWER.test(text.slice(Math.max(0, at - 3), at))
          : !isMarkAt(text, at) && isDressedChar(codePoint);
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
function symbols({ signs, isName }: StyleInput, max: number): Excess[] {
  const rest = NOTE.test(signs) ? signs.replace(ASTERISK, ' ') : signs;
  const found = [symbolPlaces(rest), dressedIn(rest)];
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
  exclamation: ({ text }, max) => beyond(exclamationMarks(text), max),
  capitals,
  repeated_punctuation: repeatedPunctuation,
  symbols,
  emoji: (input, max) => beyond(emoji(input), max),
  phone_in_text: ({ text, folded, isName }, max) => beyond(phoneNumbers(text, folded, isName), max),
  url_in_text: ({ text, folded }, max) => beyond(webAddresses(text, folded), max),
};

export function styleInput(
  text: string,
  folded: FoldedLine,
  isName: boolean,
  capitalWords: ReadonlySet<string>,
): StyleInput {
  const pictures = picturesOf(text);
  return { text, folded, pictures, signs: without(text, pictures), isName, capitalWords };
}

/** What of a line is above the limit of a rule. */
export function styleExcess({ check, max }: StyleRule, input: StyleInput): Excess[] {
  return EXCESS[check]?.(input, max) ?? [];
}

const SAID = /[\p{L}\p{N}\p{M}\p{S}%#&@]+/gu;
/** Two lines are the same when their words are: case, white space and punctuation do not count. */
export function lineKey({ text }: FoldedLine): string {
  return text.match(SAID)?.join(' ') ?? text.trim();
}
