// The style checks (Q41.307): what each counts in a line, and where. The limits stand in
// `rules/style.json`, one rule for each platform and check, with the page that asks for it.
// Every pattern is fixed here and looks a bounded way back and ahead, so the work is linear.
import { phoneNumbers, webAddresses } from './contacts.ts';
import acronyms from './data/acronyms.json' with { type: 'json' };
import { type FoldedLine, foldLine, type Place } from './match.ts';
import type { TextFacts, TextRule } from './types.ts';

export type StyleRule = Extract<TextRule, { kind: 'style' }>;
type Check = StyleRule['check'];

/** What is above the limit of a rule: its place, and the count that is compared with the limit. */
export interface Excess extends Place {
  count: number;
}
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

const placesOf = (text: string, pattern: RegExp): Place[] =>
  Array.from(text.matchAll(pattern), ({ 0: found, index }) => ({
    from: index,
    to: index + found.length,
  }));

/** For a limit on how many a line may have: each one beyond the limit. */
const beyond = (places: readonly Place[], max: number): Excess[] =>
  places.slice(max).map((place) => ({ ...place, count: places.length }));

// Exclamation marks

/** "‼" is two marks. The red and white marks are emoji. */
const exclamationMarks = (text: string): Place[] =>
  placesOf(text, /[!！‼⁉]/gu).flatMap((place) =>
    text[place.from] === '‼' ? [place, place] : [place],
  );

// Capitals

const WORD = /[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu;
const CAPITAL = /\p{Lu}/gu;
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
  const excess = (place: Place): Excess => ({
    ...place,
    count: text.slice(place.from, place.to).match(CAPITAL)?.length ?? 0,
  });
  const isKnown = (word: string) =>
    capitalWords.has(word) || capitalWords.has(word.replace(PLURAL, ''));
  const words = placesOf(text, WORD)
    .map(excess)
    .filter(({ from, to, count }) => {
      const word = text.slice(from, to);
      return (count > max || MIXED.test(word)) && !isKnown(word);
    });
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

/** `max` is the number of signs that may stand in a row. */
function repeatedPunctuation({ signs }: StyleInput, max: number): Excess[] {
  return REPEATED.flatMap((pattern) => placesOf(signs, pattern))
    .map((place) => {
      const run = signs.slice(place.from, place.to).replace(/\s/gu, '');
      return { ...place, count: [...run.replace(/[‼⁇⁈⁉]/gu, '!!')].length };
    })
    .filter(({ count }) => count > max);
}

// Symbols

const SYMBOLS = new RegExp(
  [
    // Any sign but those of ordinary text. The ones with a condition have their own line below.
    `(?![.,;:!?¡¿‼⁇⁈⁉'"‘’‚‛“”„«»‹›()\\-‐‑‒–—―…/&+©®™%°#×−*]|\\p{Sc})[\\p{P}\\p{S}]`,
    // Signs of an amount, without one: "$ave", "fr%e". "5 €" and "20 %" are right.
    '\\p{Sc}(?!\\s?[\\d.])(?<!\\d\\s?\\p{Sc})',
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
    // Look-alikes of another alphabet inside a word.
    '(?<=\\p{Script=Latin})[\\p{Script=Cyrillic}\\p{Script=Greek}]',
    '[\\p{Script=Cyrillic}\\p{Script=Greek}](?=\\p{Script=Latin})',
    // Phonetic letters, used as small capitals, and signs around a number: "❶".
    '[\\u0250-\\u02AF\\u1D00-\\u1D2B]',
    // A word pulled apart: "f.r.e.e", "f r e e".
    '(?<![\\p{L}\\p{N}\\p{M}])\\p{L}([ .\\-‐‑_])\\p{L}(?:\\1\\p{L}){2,}(?![\\p{L}\\p{N}\\p{M}])',
  ].join('|'),
  'gu',
);
/** "Y.M.C.A": initials are for `capitals` to judge, and right in a name. */
const INITIALS = /^\p{Lu}(?:[ .]\p{Lu})+$/u;
/** A pair of asterisks for a note is right too: "Evening moves*. *Conditions apply". */
const NOTE = /^[^*]*[\p{L}\p{N}]\*[^*]*[.!?]\s\*\p{L}[^*]*$/u;
/** Letters and numbers beyond ASCII, with their marks. */
const LETTER_OR_NUMBER = /(?![\w])[\p{L}\p{N}]\p{M}{0,30}|[a-z]\p{M}{1,30}/giu;
/** Ordinals, fractions, and the powers of a unit: "m²". */
const USUAL_NUMBER = /^[ªº¼-¾⅐-⅞]$/u;
const POWER = /(?:^|[^\p{L}])(?:[cdkm]?m|ft|in|yd|mi)$/iu;

/** A letter or number in fancy dress: superscript, mathematical, circled, full width, struck out. */
function isDressed(text: string, { from, to }: Place): boolean {
  const char = text.slice(from, to);
  const composed = char.normalize('NFC');
  if (/\p{Script=Latin}\p{M}/u.test(composed)) return true;
  if (USUAL_NUMBER.test(char)) return false;
  if (/^[²³]$/u.test(char)) return !POWER.test(text.slice(Math.max(0, from - 3), from));
  return /^\p{No}/u.test(char) || composed !== char.normalize('NFKC');
}

/** A name also has no "®", "©" or "™". */
function symbols({ signs, isName }: StyleInput): Place[] {
  const rest = NOTE.test(signs) ? signs.replace(/\*/gu, ' ') : signs;
  const dressed = placesOf(rest, LETTER_OR_NUMBER).filter((place) => isDressed(rest, place));
  const marks = isName ? placesOf(rest, /[©®™]/gu) : [];
  const signsOf = placesOf(rest, SYMBOLS).filter(
    ({ from, to }) => !INITIALS.test(rest.slice(from, to)),
  );
  return [...signsOf, ...dressed, ...marks].sort((a, b) => a.from - b.from);
}

// All of them

/** `duplicate` compares lines and stands in `check.ts`. */
const EXCESS: Partial<Record<Check, (input: StyleInput, max: number) => Excess[]>> = {
  exclamation: ({ text }, max) => beyond(exclamationMarks(text), max),
  capitals,
  repeated_punctuation: repeatedPunctuation,
  symbols: (input, max) => beyond(symbols(input), max),
  emoji: (input, max) => beyond(emoji(input), max),
  phone_in_text: ({ text, folded }, max) => beyond(phoneNumbers(text, folded), max),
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

/** Two lines are the same when their words are: case, white space and punctuation do not count. */
export function lineKey(line: string): string {
  const { text } = foldLine(line);
  return text.match(/[\p{L}\p{N}\p{M}\p{S}%#&@]+/gu)?.join(' ') ?? text.trim();
}
