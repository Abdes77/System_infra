// How the planner reads a fact's text (autobuild/steps/TADA-brief-rules.md, "Matching" and
// "Sentences"): its words, the entries of a word list in it, its prices and percentages, its
// sentences. Pure. Whatever is found is given by its place in the text, so that what is kept of a
// fact is always a piece of it, character for character. Every expression here is linear.
import { comparable } from '@erp/knowledge';
import { hashed, numberBy, numberOf, VOCABULARY, wordNumbered } from './vocabulary.ts';
import phrases from './words/phrases.json' with { type: 'json' };

/** `words` are compared through `comparable`; `signs` hold `%`, `#`, `$` or `/` and stand as they are. */
export interface WordList {
  words: readonly string[];
  signs: readonly string[];
}
const [CAPITAL_FIRST, SMALL_ONLY, TWO_CAPITALS] = [1, 2, 4];

/** One word of a text, for whoever asks more of it than `Text` answers by its place. */
export class Word {
  /** As `comparable` leaves it. */
  readonly text: string;
  readonly from: number;
  readonly to: number;
  readonly #bits: number;
  constructor(text: string, from: number, to: number, bits: number) {
    this.text = text;
    this.from = from;
    this.to = to;
    this.#bits = bits;
  }

  /** Starts with a capital in the text. */
  get capital(): boolean {
    return (this.#bits & CAPITAL_FIRST) !== 0;
  }

  /** Written in small letters, and in no address or path. */
  get small(): boolean {
    return (this.#bits & SMALL_ONLY) !== 0;
  }

  /** Two capitals: "FL". */
  get code(): boolean {
    return (this.#bits & TWO_CAPITALS) !== 0;
  }
}

/**
 * What was read of a text. It holds thousands of words, so three numbers are kept of each, one
 * after the other: where it begins, where it ends, and eight times its number in our vocabulary
 * with the three signs above. A word in none of our lists is cut out only when somebody asks.
 */
interface Reading {
  raw: string;
  numbers: number[];
  /** The words that are not folded letter by letter ("™" is "tm"), by their place. */
  odd: ReadonlyMap<number, string>;
}
const EACH = 3;
const NONE_ODD: ReadonlyMap<number, string> = new Map();

/** A text and its words, or a piece of one: a sentence shares the reading of its text. */
export class Text {
  readonly raw: string;
  /** Which signs `raw` holds (`MARK`). */
  readonly marks: number;
  /** How many words it has. */
  readonly size: number;
  readonly #reading: Reading;
  /** Which word is its first, and where the text begins, in what was read. */
  readonly #first: number;
  readonly #start: number;
  #words: readonly Word[] | null = null;
  constructor(
    raw: string,
    marks: number,
    reading: Reading,
    { first, size, start }: { first: number; size: number; start: number },
  ) {
    this.raw = raw;
    this.marks = marks;
    this.size = size;
    this.#reading = reading;
    this.#first = first;
    this.#start = start;
  }

  get words(): readonly Word[] {
    if (this.#words) return this.#words;
    const words: Word[] = [];
    for (let at = 0; at < this.size; at += 1) {
      words.push(new Word(this.wordAt(at), this.from(at), this.to(at), this.#bits(at)));
    }
    this.#words = words;
    return words;
  }

  #bits(at: number): number {
    return this.#reading.numbers[(this.#first + at) * EACH + 2] as number;
  }

  /** The number of a word in our vocabulary; 0: none of our lists holds it. */
  number(at: number): number {
    return this.#bits(at) >> 3;
  }

  isCapital(at: number): boolean {
    return (this.#bits(at) & CAPITAL_FIRST) !== 0;
  }

  isSmall(at: number): boolean {
    return (this.#bits(at) & SMALL_ONLY) !== 0;
  }

  from(at: number): number {
    return (this.#reading.numbers[(this.#first + at) * EACH] as number) - this.#start;
  }

  to(at: number): number {
    return (this.#reading.numbers[(this.#first + at) * EACH + 1] as number) - this.#start;
  }

  /** The word as `comparable` leaves it. */
  wordAt(at: number): string {
    const number = this.number(at);
    if (number > 0) return wordNumbered(number);
    const { raw, odd } = this.#reading;
    return (
      odd.get(this.#first + at) ?? fold(raw, this.from(at) + this.#start, this.to(at) + this.#start)
    );
  }

  /** The same words where the text has something else between them, or less behind them. */
  as(raw: string, marks: number = marksOf(raw, signsIn(raw))): Text {
    const place = { first: this.#first, size: this.size, start: this.#start };
    return new Text(raw, marks, this.#reading, place);
  }

  /**
   * The words that are left where some were covered (`isCover`) in `raw`, which is as long as the
   * text. No character of it may be strange, for one beside a cover may then be read in another way.
   */
  uncovered(raw: string): Text {
    const all = this.#reading.numbers;
    const numbers: number[] = [];
    for (let at = 0; at < this.size; at += 1) {
      if (isCover(raw.charCodeAt(this.from(at)))) continue;
      const i = (this.#first + at) * EACH;
      numbers.push(all[i] as number, all[i + 1] as number, all[i + 2] as number);
    }
    const reading = { raw: this.#reading.raw, numbers, odd: NONE_ODD };
    const place = { first: 0, size: numbers.length / EACH, start: this.#start };
    return new Text(raw, marksOf(raw, signsIn(raw)), reading, place);
  }

  /** The words `first`..`end` as those of the piece `raw`, which begins at `start`. */
  piece(raw: string, marks: number, first: number, end: number, start: number): Text {
    const place = { first: this.#first + first, size: end - first, start: this.#start + start };
    return new Text(raw, marks, this.#reading, place);
  }
}
/** An entry in a text: the piece `from`..`to`, which is the words `first`..`end` (without `end`). */
export interface Hit {
  from: number;
  to: number;
  first: number;
  end: number;
}

export const setOf = (words: string): ReadonlySet<string> => new Set(words.split(' '));
/** The words of an entry that was found, as `comparable` leaves them. */
export function entryAs(text: Text, { first, end }: Hit): string {
  let entry = text.wordAt(first);
  for (let at = first + 1; at < end; at += 1) entry += ` ${text.wordAt(at)}`;
  return entry;
}
/** A year of our time: "Prices 2019", "Mayor 2026". */
export const isYear = ({ text }: { text: string }) => /^(?:19|20)\d{2}$/.test(text);

const TOKEN = /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu;
const CAPITAL = /^[^\p{L}\p{N}]*[\p{Lu}\p{Lt}]/u;
/** "maria@acme", "and/or", "acme.example": such a piece is no text. */
const NO_TEXT = /[@/_]|[\p{L}\p{N}]\.[\p{L}\p{N}]/u;

// What there is to know of a character is worked out once, for Latin letters and the usual signs;
// whatever else there is goes the long way.
const ENTRIES = 0x2c00;
const isUsual = (code: number) => code < 0x250 || code >= 0x2000;

/** What a word is made of; 0 for a sign or a blank. */
const PARTS = new Uint8Array(ENTRIES);
const [A_LETTER, A_NUMBER, A_MARK] = [1, 2, 4];

// What `comparable` makes of a character that it reads alike in every place: a letter or digit
// ("é" is "e"), or nothing (a sign). A word made of these needs no call of its own.
const [ASK, BLANK, SIGN, LETTER, CAPITAL_LETTER] = [0, 1, 2, 3, 4];
const KIND = 7;
/** Added for a sign that says something: it has a mark, may end a sentence or breaks a line. */
const TELLS = 8;
/** Added for a letter that may be another one in small letters without its accent: "é". */
const FOLDS = 16;
/** What the reader asks of each character: its kind, and the two above. */
const ABOUT = new Uint8Array(ENTRIES);
const FOLDED = new Uint16Array(ENTRIES);

/** Signs a text may hold: where one is missing, nobody looks for what is made of it. */
export const MARK = {
  digit: 1,
  /** "%", "#", "$" or "/". */
  sign: 2,
  quotation: 4,
  /** "@", or a bracket that may stand beside its name. */
  at: 8,
  /** What not everybody sees. */
  unseen: 16,
  /** A character these tables do not know, or not in every place: it may be any of them. */
  strange: 32,
} as const;
const MARKS = new Uint8Array(ENTRIES);
/** Letters and signs everybody sees: no soft hyphen, no zero-width space, no mark of direction. */
export const SEEN =
  /^[\n\r -~\xa0-\xac\xae-\u024f\u2010-\u2027\u2030-\u205e\u20a0-\u20bf\u2116\u2122\u2190-\u2bff]*$/;
const MARKED = [
  [MARK.digit, /\p{Nd}/u],
  [MARK.sign, /[%#$/]/],
  [MARK.quotation, /["'“”„‟«»‹›‘’‚‛]/],
  [MARK.at, /[@([]/],
] as const;

// How the rules of Unicode for the end of a sentence (UAX 29) see a character: `segmentsIn`.
const [UNSURE, PLAIN, SMALL, LARGE, OTHER, DIGIT, GAP, CLOSE, GOES_ON, END, STOP] = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
];
const CLASSES = new Uint8Array(ENTRIES);
const SEGMENTER = new Intl.Segmenter('en', { granularity: 'sentence' });
/** These are asked for, because versions of Unicode differ about the semicolon. */
const CONTINUED = [...',:;–—-'].filter(
  (sign) => [...SEGMENTER.segment(`a! ${sign} A`)].length === 1,
);
/** The characters whose class is one of these; no mark and no rare sign that ends a sentence. */
const CLASSED =
  /[\t -~\xa0-\xac\xae-\u024f\u2010-\u2023\u2025-\u2027\u2030-\u203b\u20a0-\u20bf\u2116\u2122\u2190-\u245f\u2500-\u2bff]/;
function classOf(char: string): number {
  if (!CLASSED.test(char)) return UNSURE;
  if (CONTINUED.includes(char)) return GOES_ON;
  if (char === '.') return STOP;
  if (/[!?]/.test(char)) return END;
  if (/\s/.test(char)) return GAP;
  if (/[\p{Ps}\p{Pe}\p{Pi}\p{Pf}"'\u275b-\u2760]/u.test(char)) return CLOSE;
  if (/\p{Lowercase}/u.test(char)) return SMALL;
  if (/[\p{Lu}\p{Lt}]/u.test(char)) return LARGE;
  if (/\p{Alphabetic}/u.test(char)) return OTHER;
  return /\p{Nd}/u.test(char) ? DIGIT : PLAIN;
}

/** What `comparable` makes of it wherever it stands, or null. */
function foldedOf(char: string): string | null {
  if (/[\s\p{C}]/u.test(char)) return null;
  const folded = comparable(char);
  const isWord = /[\p{L}\p{N}]/u.test(char);
  // "½" is two words, "ĳ" two letters, "ŀ" ends a word, "Σ" is another letter at the end of one.
  if (isWord !== (folded !== '') || folded.length > 1) return null;
  const [inside, atEnd] = isWord ? [`a${folded}a`, `a${folded}`] : ['a a', 'a'];
  const isAlike = comparable(`a${char}a`) === inside && comparable(`a${char}`) === atEnd;
  // "ℤ" is a capital letter that has no small one.
  const isUsualCase = /[\p{Lu}\p{Lt}]/u.test(char) === (char !== char.toLowerCase());
  return isAlike && isUsualCase ? folded : null;
}

/** `LINE_BREAK` for the code of a character. */
const isLineBreak = (code: number) =>
  (code >= 10 && code <= 13) || code === 0x85 || code === 0x2028 || code === 0x2029;

for (let code = 0; code < ENTRIES; code += 1) {
  const char = String.fromCharCode(code);
  let kind: number = /\s/.test(char) ? BLANK : ASK;
  if (/\p{L}/u.test(char)) PARTS[code] = A_LETTER;
  else if (/\p{N}/u.test(char)) PARTS[code] = A_NUMBER;
  else if (/\p{M}/u.test(char)) PARTS[code] = A_MARK;
  MARKS[code] = isUsual(code)
    ? MARKED.reduce(
        (marks, [mark, sign]) => (sign.test(char) ? marks | mark : marks),
        SEEN.test(char) ? 0 : MARK.unseen,
      )
    : MARK.strange;
  if (isUsual(code)) {
    CLASSES[code] = classOf(char);
    const folded = foldedOf(char);
    if (folded !== null) {
      kind = folded === '' ? SIGN : /[\p{Lu}\p{Lt}]/u.test(char) ? CAPITAL_LETTER : LETTER;
      FOLDED[code] = folded.charCodeAt(0);
    }
  }
  if (kind === ASK) MARKS[code] = (MARKS[code] as number) | MARK.strange;
  const [marks, sign] = [MARKS[code] as number, CLASSES[code] as number];
  const says = marks > 0 || sign === UNSURE || sign >= END || isLineBreak(code);
  ABOUT[code] = kind | (says ? TELLS : 0) | (kind >= LETTER && code > 126 ? FOLDS : 0);
}

/** The private characters `persons.ts` covers something with: signs that say nothing. */
const isCover = (code: number) => code >= 0xe000 && code <= 0xe002;
function aboutOf(code: number): number {
  if (code < ENTRIES) return ABOUT[code] as number;
  if (isCover(code)) return SIGN | TELLS;
  return (code === 0x3000 || code === 0xfeff ? BLANK : ASK) | TELLS;
}
const kindOf = (code: number) => aboutOf(code) & KIND;
const isBlankAt = (raw: string, at: number) => kindOf(raw.charCodeAt(at)) === BLANK;
/** Where the piece that begins here ends: at the next blank. */
function pieceEnd(raw: string, from: number): number {
  let end = from;
  while (end < raw.length && !isBlankAt(raw, end)) end += 1;
  return end;
}

/** Bound here, because it is called for every letter. */
const nextHash = hashed;

/** Where the signs stand that say something, so that nobody walks over the letters again. */
type Signs = number[];
function noteSigns(raw: string, from: number, to: number, signs: Signs): void {
  for (let at = from; at < to; at += 1)
    if ((aboutOf(raw.charCodeAt(at)) & TELLS) !== 0) signs.push(at);
}
function signsIn(raw: string): Signs {
  const signs: Signs = [];
  noteSigns(raw, 0, raw.length, signs);
  return signs;
}
function marksAt(raw: string, at: number): number {
  const code = raw.charCodeAt(at);
  if (code < ENTRIES) return MARKS[code] as number;
  return isCover(code) ? 0 : MARK.strange;
}
const marksOf = (raw: string, signs: Signs) =>
  signs.reduce((marks, at) => marks | marksAt(raw, at), 0);
/** May the text hold one of these signs? */
export const mayHold = ({ marks }: Text, sign: number) => (marks & (sign | MARK.strange)) !== 0;
export const holdsDigit = ({ marks, raw }: Text): boolean =>
  (marks & MARK.digit) !== 0 || ((marks & MARK.strange) !== 0 && /\p{Nd}/u.test(raw));

/** How many letters it holds. */
export function lettersIn(text: string): number {
  let count = 0;
  for (let at = 0; at < text.length; at += 1) {
    const code = text.charCodeAt(at);
    if (code >= ENTRIES) return text.match(/\p{L}/gu)?.length ?? 0;
    if (PARTS[code] === A_LETTER) count += 1;
  }
  return count;
}
/** Is there a digit in it, a fraction or another number? */
export function holdsNumber(text: string): boolean {
  for (let at = 0; at < text.length; at += 1) {
    const code = text.charCodeAt(at);
    if (code >= ENTRIES) return /\p{N}/u.test(text);
    if (PARTS[code] === A_NUMBER) return true;
  }
  return false;
}

const signsOf = (capital: boolean, small: boolean, code: boolean) =>
  (capital ? CAPITAL_FIRST : 0) | (small ? SMALL_ONLY : 0) | (code ? TWO_CAPITALS : 0);

/** The word that stands here in letters `ABOUT` knows, as `comparable` leaves it. */
function fold(raw: string, from: number, to: number): string {
  let folded = '';
  for (let at = from; at < to; at += 1) {
    if ((aboutOf(raw.charCodeAt(at)) & FOLDS) === 0) continue;
    for (let each = from; each < to; each += 1) {
      folded += String.fromCharCode(FOLDED[raw.charCodeAt(each)] as number);
    }
    return folded;
  }
  return raw.slice(from, to).toLowerCase();
}
/** The number of that word in our vocabulary, or 0; `hash` is that of its letters. */
function numberAt(raw: string, from: number, to: number, hash: number): number {
  const number = numberBy(hash);
  if (number === 0) return 0;
  const word = wordNumbered(number);
  if (word.length !== to - from) return 0;
  for (let at = 0; at < word.length; at += 1) {
    if (FOLDED[raw.charCodeAt(from + at)] !== word.charCodeAt(at)) return 0;
  }
  return number;
}

/** The words of a piece that holds a character `ABOUT` does not know, by `comparable` itself. */
function slowly(
  { raw, numbers }: Reading,
  odd: Map<number, string>,
  from: number,
  to: number,
): void {
  const chunk = raw.slice(from, to);
  const whole = comparable(chunk);
  if (whole === '') return;
  const isText = !NO_TEXT.test(chunk);
  const push = (piece: string, start: number, texts: readonly string[]) => {
    const [end, capital] = [start + piece.length, CAPITAL.test(piece)];
    const small = isText && !capital && piece === piece.toLowerCase();
    const code = /^[\p{Lu}\p{Lt}]{2}$/u.test(piece);
    for (const text of texts) {
      const number = numberOf(text);
      if (number === 0) odd.set(numbers.length / EACH, text);
      numbers.push(start, end, (number << 3) | signsOf(capital, small, code));
    }
  };
  const tokens = [...chunk.matchAll(TOKEN)];
  const texts = tokens.map((m) => comparable(m[0]).split(' '));
  // A sign that `comparable` turns into letters ("™") is no token: such a piece is taken whole.
  if (texts.flat().join(' ') !== whole) push(chunk, from, whole.split(' '));
  else for (const [i, m] of tokens.entries()) push(m[0], from + m.index, texts[i] ?? []);
}

/**
 * The words of a text, one character after the other: joined with blanks they are its `comparable`.
 * Its signs go into `signs`.
 */
export function read(raw: string, signs: Signs = []): Text {
  const numbers: number[] = [];
  const odd = new Map<number, string>();
  const reading: Reading = { raw, numbers, odd };
  /** Where the piece begins that stands between two blanks, and its first word. */
  let piece = 0;
  let before = 0;
  let isText = true;
  /** Where the word begins, or -1; then its capitals and its hash. */
  let start = -1;
  let capitals = 0;
  let hash = 0;
  for (let at = 0; at <= raw.length; at += 1) {
    const char = at < raw.length ? raw.charCodeAt(at) : 32;
    const about = aboutOf(char);
    const kind = about & KIND;
    if ((about & TELLS) !== 0) signs.push(at);
    if (kind >= LETTER) {
      if (start < 0) {
        start = at;
        capitals = 0;
        hash = 0;
      }
      if (kind === CAPITAL_LETTER) capitals += 1;
      hash = nextHash(hash, FOLDED[char] as number);
      continue;
    }
    if (kind === ASK) {
      const to = pieceEnd(raw, at);
      numbers.length = before;
      slowly(reading, odd, piece, to);
      noteSigns(raw, at + 1, to, signs);
      start = -1;
      isText = true;
      at = to - 1;
      continue;
    }
    // "@", "/", "_", and "." with a letter or digit on both sides: "maria@acme", "acme.example".
    if (char === 64 || char === 47 || char === 95) isText = false;
    if (start >= 0) {
      if (char === 46 && at + 1 < raw.length && kindOf(raw.charCodeAt(at + 1)) >= LETTER)
        isText = false;
      const capital = capitals > 0 && kindOf(raw.charCodeAt(start)) === CAPITAL_LETTER;
      const said = signsOf(capital, capitals === 0, capitals === 2 && at - start === 2);
      numbers.push(start, at, (numberAt(raw, start, at, hash) << 3) | said);
      start = -1;
    }
    if (kind !== BLANK) continue;
    if (!isText) {
      for (let i = before + 2; i < numbers.length; i += EACH) {
        numbers[i] = (numbers[i] as number) & ~SMALL_ONLY;
      }
      isText = true;
    }
    piece = at + 1;
    before = numbers.length;
  }
  const place = { first: 0, size: numbers.length / EACH, start: 0 };
  return new Text(raw, marksOf(raw, signs), reading, place);
}

export const asText = (text: string | Text): Text => (typeof text === 'string' ? read(text) : text);

const escaped = (text: string) => text.replaceAll(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const longestFirst = (a: string, b: string) => b.length - a.length;

/** Finds these pieces as they stand, where no letter or digit touches their own outer ones. */
export function literal(pieces: readonly string[], flags: string): RegExp | null {
  const parts = pieces
    .filter((piece) => piece.trim() !== '')
    .sort(longestFirst)
    .map((piece) => {
      const before = /^[\p{L}\p{N}]/u.test(piece) ? '(?<![\\p{L}\\p{N}])' : '';
      const after = /[\p{L}\p{M}\p{N}]$/u.test(piece) ? '(?![\\p{L}\\p{M}\\p{N}])' : '';
      return `${before}${piece.split(/\s+/).map(escaped).join('\\s+')}${after}`;
    });
  return parts.length === 0 ? null : new RegExp(parts.join('|'), flags);
}

/** Does a letter or digit stand right before this place? */
function isBehindWord(raw: string, at: number): boolean {
  if (at === 0) return false;
  const code = raw.charCodeAt(at - 1);
  if (code < ENTRIES) return PARTS[code] === A_LETTER || PARTS[code] === A_NUMBER;
  return /[\p{L}\p{N}]$/u.test(raw.slice(Math.max(0, at - 2), at));
}
/** Would a word that ends here go on? */
function goesOnAt(raw: string, at: number): boolean {
  if (at >= raw.length) return false;
  const code = raw.charCodeAt(at);
  return code < ENTRIES ? PARTS[code] !== 0 : /^[\p{L}\p{M}\p{N}]/u.test(raw.slice(at, at + 2));
}

const pairOf = (first: number, second: number) => (first * 31 + second) & 1023;

/**
 * Puts something else for each piece found; `by` gets it and the place behind it. Who has read the
 * text gives its words, and only where one begins is looked.
 */
export type Replacer = (
  raw: string,
  by: (piece: string, end: number) => string,
  read?: Text,
) => string;

/**
 * Replaces what `literal` finds, in capitals and small letters as given. It looks only where a
 * character stands that begins a piece, so that sixty names cost a sentence no more than one.
 */
export function replacer(pieces: readonly string[]): Replacer {
  const all = pieces.filter((piece) => piece.trim() !== '').sort(longestFirst);
  // A blank at its edge or half a character: the expression says what that means.
  if (all.some((piece) => piece.trim() !== piece || /\p{Cs}/u.test(piece))) {
    const expression = literal(all, 'gu') as RegExp;
    return (raw, by) =>
      raw.replace(expression, (piece: string, at: number) => by(piece, at + piece.length));
  }
  const byFirst = new Map<number, { parts: string[]; opens: boolean; ends: boolean }[]>();
  // By the first two characters: hardly a sentence holds both side by side. Where the second is a
  // blank or none, anything may follow.
  const begins = new Uint8Array(1024);
  let isAtWords = true;
  for (const piece of all) {
    const code = piece.charCodeAt(0);
    const parts = piece.split(/\s+/);
    const opens = /^[\p{L}\p{N}]/u.test(piece);
    if (!opens) isAtWords = false;
    if (parts[0]?.length === 1) begins.fill(1);
    else begins[pairOf(code, piece.charCodeAt(1))] = 1;
    const one = { parts, opens, ends: /[\p{L}\p{M}\p{N}]$/u.test(piece) };
    const same = byFirst.get(code);
    if (same) same.push(one);
    else byFirst.set(code, [one]);
  }

  const endOf = (raw: string, from: number, parts: readonly string[]): number => {
    let at = from;
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i] as string;
      if (i > 0) {
        const gap = at;
        while (at < raw.length && isBlankAt(raw, at)) at += 1;
        if (at === gap) return -1;
      }
      if (!raw.startsWith(part, at)) return -1;
      at += part.length;
    }
    return at;
  };
  return (raw, by, read) => {
    let out = '';
    let done = 0;
    const lookAt = (at: number) => {
      const code = raw.charCodeAt(at);
      if (at < done || begins[pairOf(code, raw.charCodeAt(at + 1))] === 0) return;
      for (const { parts, opens, ends } of byFirst.get(code) ?? []) {
        if (opens && isBehindWord(raw, at)) continue;
        const end = endOf(raw, at, parts);
        if (end < 0 || (ends && goesOnAt(raw, end))) continue;
        out += raw.slice(done, at) + by(raw.slice(at, end), end);
        done = end;
        return;
      }
    };
    // A strange character may stand inside a word, and a piece right behind it.
    if (read && isAtWords && !mayHold(read, 0)) {
      for (let word = 0; word < read.size; word += 1) lookAt(read.from(word));
    } else for (let at = 0; at < raw.length; at += 1) lookAt(at);
    return done === 0 ? raw : out + raw.slice(done);
  };
}

/**
 * All that an expression with the flag "g" finds, which never is nothing at all; `matchAll` would
 * build the expression anew for each text.
 */
export function matchesOf(expression: RegExp, text: string): RegExpExecArray[] {
  const found: RegExpExecArray[] = [];
  expression.lastIndex = 0;
  for (let one = expression.exec(text); one; one = expression.exec(text)) found.push(one);
  return found;
}

/** The words before a licence number. */
export const NUMBER_CUES: ReadonlySet<string> = new Set(phrases.numberCues.words);

/** Behind "No": its stop, colon or "#", then the number, up to the next blank. */
const NUMBER = /[\s.:#]{0,3}(\S{0,40})/y;

/** "No. 5", "Nº 5", "No #5", "license no CFC-1428" number something: that "no" is no negation. */
function numbers(text: Text, at: number): boolean {
  if (text.wordAt(at) !== 'no') return false;
  const { raw } = text;
  const to = text.to(at);
  if (at > 0 && NUMBER_CUES.has(text.wordAt(at - 1))) {
    NUMBER.lastIndex = to;
    return /\p{N}/u.test(NUMBER.exec(raw)?.[1] ?? '');
  }
  if (at + 1 === text.size || !/\p{N}/u.test(text.wordAt(at + 1))) return false;
  const written = raw.slice(text.from(at), to);
  return written === 'Nº' || (/^N[oO]$/.test(written) && /^(\.|\s?#)/.test(raw.slice(to, to + 3)));
}

/** An entry of a list: its words, and the number of each in our vocabulary. */
interface Entry {
  words: readonly string[];
  numbers: readonly number[];
}
const entryOf = (words: readonly string[]): Entry => ({ words, numbers: words.map(numberOf) });
const mostWordsFirst = (a: Entry, b: Entry) => b.words.length - a.words.length;

const NONE: readonly Hit[] = [];
/** The first of these entries that stands here, whose first word is known to; how many words it has. */
function lengthAt(text: Text, first: number, entries: readonly Entry[]): number {
  for (const { words, numbers } of entries) {
    if (first + words.length > text.size) continue;
    let at = 1;
    while (at < words.length && text.number(first + at) === numbers[at]) {
      if (numbers[at] === 0 && text.wordAt(first + at) !== words[at]) break;
      at += 1;
    }
    if (at === words.length) return at;
  }
  return 0;
}
/** What a list says of a word of a text, by its `comparable`. */
export function wordMap<T>(entries: Iterable<readonly [string, T]>) {
  const byNumber = Array.from({ length: VOCABULARY }, (): T | undefined => undefined);
  /** What stands in none of our files. */
  const others = new Map<string, T>();
  for (const [text, value] of entries) {
    const number = numberOf(text);
    if (number > 0) byNumber[number] = value;
    else others.set(text, value);
  }
  return (text: Text, at: number): T | undefined => {
    const number = text.number(at);
    return number > 0 || others.size === 0 ? byNumber[number] : others.get(text.wordAt(at));
  };
}

/** The entries of each list in a text, the longest at each place, in the order they stand. */
export type Hits<K extends string> = Readonly<Record<K, readonly Hit[]>>;

function addTo<K extends string>(hits: Record<K, Hit[]>, name: K, hit: Hit): void {
  if (hits[name] === NONE) hits[name] = [hit];
  else hits[name].push(hit);
}

/** Finds the entries of several lists in one pass over the words. */
export function scanner<K extends string>(
  lists: Readonly<Record<K, WordList>>,
): (text: string | Text) => Hits<K> {
  const names = Object.keys(lists) as K[];
  /** By the first word of an entry: for each list that has one, those entries, the longest first. */
  const entries = new Map<string, { name: K; same: Entry[] }[]>();
  for (const name of names) {
    for (const entry of lists[name].words) {
      const parts = comparable(entry).split(' ');
      const [first] = parts;
      if (!first) continue;
      const all = entries.get(first) ?? [];
      entries.set(first, all);
      const known = all.find((one) => one.name === name);
      if (known) known.same.push(entryOf(parts));
      else all.push({ name, same: [entryOf(parts)] });
    }
  }
  for (const all of entries.values()) {
    for (const { same } of all) same.sort(mostWordsFirst);
  }
  const startsWith = wordMap(entries);
  const signs = names.flatMap((name) => {
    const expression = literal(lists[name].signs, 'giu');
    return expression ? [{ name, expression }] : [];
  });
  const nothing = Object.fromEntries(names.map((name) => [name, NONE])) as Record<
    K,
    readonly Hit[]
  >;

  return (given) => {
    const text = asText(given);
    const { raw, size } = text;
    let hits: Record<K, Hit[]> | null = null;
    for (let first = 0; first < size; first += 1) {
      const starts = startsWith(text, first);
      if (!starts) continue;
      for (const { name, same } of starts) {
        const length = lengthAt(text, first, same);
        if (length === 0 || (length === 1 && numbers(text, first))) continue;
        const end = first + length;
        hits ??= { ...nothing } as Record<K, Hit[]>;
        addTo(hits, name, { from: text.from(first), to: text.to(end - 1), first, end });
      }
    }
    if (signs.length > 0 && mayHold(text, MARK.sign)) {
      for (const { name, expression } of signs) {
        hits ??= { ...nothing } as Record<K, Hit[]>;
        const before = hits[name].length;
        let first = 0;
        for (const { 0: sign, index: from } of matchesOf(expression, raw)) {
          const to = from + sign.length;
          while (first < size && text.to(first) <= from) first += 1;
          let end = first;
          while (end < size && text.from(end) < to) end += 1;
          addTo(hits, name, { from, to, first, end });
        }
        if (before > 0) hits[name].sort((a, b) => a.from - b.from);
      }
    }
    return hits ?? nothing;
  };
}

/** The entries of one list in a text. */
export function finder(list: WordList): (text: string | Text) => readonly Hit[] {
  const scan = scanner({ list });
  return (text) => scan(text).list;
}

/** How many words the entry has with which a text begins, or 0; it looks at its first words only. */
export function opener(list: WordList, most: number): (text: Text) => number {
  const entries = new Map<string, Entry[]>();
  for (const entry of list.words) {
    const parts = comparable(entry).split(' ');
    const same = entries.get(parts[0] ?? '') ?? [];
    entries.set(parts[0] ?? '', same);
    if (parts.length <= most) same.push(entryOf(parts));
  }
  for (const same of entries.values()) same.sort(mostWordsFirst);
  const startsWith = wordMap(entries);
  return (text) => {
    const length = text.size > 0 ? lengthAt(text, 0, startsWith(text, 0) ?? []) : 0;
    return length === 1 && numbers(text, 0) ? 0 : length;
  };
}

/** Is there an entry of the list? */
export function holder(list: WordList): (text: string | Text) => boolean {
  const find = finder(list);
  return (text) => find(text).length > 0;
}

export interface NumberIn {
  from: number;
  to: number;
  kind: 'price' | 'percentage' | 'plain';
}
const MONEY =
  'dollars?|bucks|cents?|usd|cad|aud|nzd|gbp|pounds?|quid|eur|euros?|mxn|pesos?|d[oó]lar(?:es)?|dll?s|centavos?';
/** Between a number and its word: "49 dollars", "49-dollar repairs", "49 (USD)". */
const BESIDE = '[\\s(\\u2010\\u2011-]{0,3}';
const MONEY_BEFORE = new RegExp(`(?:\\p{Sc}|(?<!\\p{L})(?:${MONEY}))[\\s:]{0,3}$`, 'iu');
const MONEY_AFTER = new RegExp(
  `^${BESIDE}(?:(?:k|mil|million|thousand|us)\\s{0,3})?(?:\\p{Sc}|(?:${MONEY})(?!\\p{L}))`,
  'iu',
);
const PERCENT_AFTER = new RegExp(
  `^${BESIDE}(?:[%％﹪٪]|(?:percent|per\\s?cent|pct|por\\s?ciento)(?!\\p{L}))`,
  'iu',
);

const NUMBERS = /\p{Nd}(?:[\p{Nd}.,]*\p{Nd})?/gu;
/** What stands beside most numbers begins and ends like none of these words, and is no such sign. */
const MAY_COUNT_BEFORE = new RegExp(`^${BESIDE}[\\p{Sc}%％﹪٪abcdegkmnpqtu]`, 'iu');
const MAY_COUNT_BEHIND = /[\p{Sc}dnoprst][\s:]{0,3}$/iu;

/** The numbers of a text: a price has a currency sign or word beside it, a percentage its sign or word. */
export function numbersIn(raw: string): NumberIn[] {
  return matchesOf(NUMBERS, raw).map(({ 0: digits, index: from }) => {
    const to = from + digits.length;
    const after = raw.slice(to, to + 24);
    const isBefore = MAY_COUNT_BEFORE.test(after);
    if (isBefore && PERCENT_AFTER.test(after)) return { from, to, kind: 'percentage' };
    const before = raw.slice(Math.max(0, from - 12), from);
    const price =
      (isBefore && MONEY_AFTER.test(after)) ||
      (MAY_COUNT_BEHIND.test(before.slice(-5)) && MONEY_BEFORE.test(before));
    return { from, to, kind: price ? 'price' : 'plain' };
  });
}

export interface Sentence {
  /** Without its final full stop, unless that belongs to an abbreviation ("5 p.m."). */
  text: string;
  /** Where it stands; `to` is behind its full stop, so `text` ends at `from + text.length`. */
  from: number;
  to: number;
}

/** A question proves nothing and names no place; in doubt it is one: "Licensed? - Ask us". */
export const isQuestion = (sentence: string) => /[?？؟]/.test(sentence);
/** What ends in a colon heads the lines below it. */
export const isHeading = (sentence: string) => /[:：]\s*$/.test(sentence);

export const LINE_BREAK = /[\n\r\v\f\u0085\u2028\u2029]/;
const listed = (entries: readonly string[]) => entries.map(escaped).join('|');
const ABBREVIATION = new RegExp(
  `(?:(?<![\\p{L}\\p{M}\\p{N}])(?:${listed(phrases.abbreviations.words)})|(?<=\\p{Nd})[ap]\\.m\\.)$`,
  'iu',
);
/**
 * "Mrs. Quince", "la srta. Paredes", "J. Prieto": cut there, the name would stand alone and be no
 * longer known as one.
 */
const HONORIFIC = new RegExp(
  `(?<![\\p{L}\\p{M}\\p{N}])(?:${listed(phrases.honorifics.words)})\\.$`,
  'iu',
);
/** "Tel. 5550142": cut there, nothing would show whose number it is. */
const TELEPHONE = /(?<!\p{L})(?:tel|cel|ph|mob|m[oó]v)\.$/iu;
const INITIAL = /(?<![\p{L}\p{M}\p{N}])\p{Lu}\.$/u;
const OPEN_ENDINGS = [ABBREVIATION, HONORIFIC, INITIAL, TELEPHONE];
/** With what the endings above end, and the letters before their full stop. */
const LAST = new Set(['.', ...phrases.abbreviations.words.map((entry) => entry.slice(-1))]);
const LAST_LETTERS = new Set(
  [
    ...phrases.abbreviations.words.map((entry) => entry.replace(/\.$/, '')),
    ...[...phrases.honorifics.words, 'a.m', 'tel', 'cel', 'ph', 'mob', 'mov', 'móv'],
  ].map((entry) => entry.toLowerCase().replace(/^.*[^\p{L}]/u, '')),
);
const MOST_LETTERS = Math.max(...[...LAST_LETTERS].map((letters) => letters.length));

/** May the piece `from`..`to` of the text end in one of them? Most sentences do not. */
function mayBeOpen(text: string, from: number, to: number): boolean {
  if (to <= from) return false;
  if (text.charCodeAt(to - 1) !== 46) {
    const last = text.charAt(to - 1);
    return LAST.has(last) || LAST.has(last.toLowerCase());
  }
  let start = to - 1;
  while (start > from) {
    const code = text.charCodeAt(start - 1);
    // From "ſ" on a letter may be another one where capitals and small letters are the same.
    if (code >= 0x17f) return true;
    if (PARTS[code] !== A_LETTER) break;
    start -= 1;
    if (to - 1 - start > MOST_LETTERS) return false;
  }
  if (to - 1 - start === 1 && kindOf(text.charCodeAt(start)) !== LETTER) return true;
  return LAST_LETTERS.has(text.slice(start, to - 1).toLowerCase());
}
const tailOf = (text: string, from: number, to: number) => text.slice(Math.max(from, to - 16), to);

function classAt(text: string, at: number): number {
  const code = text.charCodeAt(at);
  return code < ENTRIES ? (CLASSES[code] as number) : UNSURE;
}
/**
 * Where the segments of a line end, as `Intl.Segmenter` cuts it, which is asked only when the line
 * holds a character that is in no class: for a line of five words its call costs more than the rest.
 * The signs of the line are those from number `first` on.
 */
function segmentsIn(text: string, from: number, to: number, signs: Signs, first: number): number[] {
  const ends: number[] = [];
  /** All before it is seen. */
  let seen = from;
  const asked = () => {
    const line = text.slice(from, to);
    return [...SEGMENTER.segment(line)].map(({ segment, index }) => from + index + segment.length);
  };
  for (let i = first; i < signs.length; i += 1) {
    const at = signs[i] as number;
    if (at >= to) break;
    if (at < seen) continue;
    const sign = classAt(text, at);
    if (sign === UNSURE) return asked();
    if (sign < END) continue;
    let next = at + 1;
    if (sign === STOP && next < to) {
      // "4.9", "U.S"
      const before = at > from ? classAt(text, at - 1) : PLAIN;
      const behind = classAt(text, next);
      if (behind === DIGIT || (behind === LARGE && (before === SMALL || before === LARGE)))
        continue;
    }
    while (next < to && classAt(text, next) === CLOSE) next += 1;
    while (next < to && classAt(text, next) === GAP) next += 1;
    if (next === to) break;
    const behind = classAt(text, next);
    seen = next;
    if (behind === GOES_ON || behind >= END) continue;
    if (sign === STOP) {
      // Behind a full stop a small letter goes on, whatever sign or digit stands before it.
      let letter = next;
      while (letter < to && IS_BETWEEN[classAt(text, letter)] === 1) letter += 1;
      if (letter < to && classAt(text, letter) === SMALL) continue;
    }
    ends.push(next);
  }
  ends.push(to);
  return ends;
}
const IS_BETWEEN = new Uint8Array(STOP + 1);
for (const one of [PLAIN, DIGIT, GAP, CLOSE, GOES_ON]) IS_BETWEEN[one] = 1;

/** The sentences of a text; none spans a line break and only blanks stand between them. */
export function sentencesOf(text: string, signs: Signs = signsIn(text)): Sentence[] {
  const out: Sentence[] = [];
  const add = (start: number, end: number) => {
    let from = start;
    let to = end;
    while (from < to && isBlankAt(text, from)) from += 1;
    while (to > from && isBlankAt(text, to - 1)) to -= 1;
    if (from === to) return;
    const stop =
      to - from > 1 &&
      text.charCodeAt(to - 1) === 46 &&
      text.charCodeAt(to - 2) !== 46 &&
      !(mayBeOpen(text, from, to) && ABBREVIATION.test(tailOf(text, from, to)));
    out.push({ text: text.slice(from, stop ? to - 1 : to), from, to });
  };
  const addLine = (start: number, end: number, first: number) => {
    let from = start;
    let last = start;
    for (const next of segmentsIn(text, start, end, signs, first)) {
      let to = next;
      while (to > last && isBlankAt(text, to - 1)) to -= 1;
      const tail = mayBeOpen(text, last, to) ? tailOf(text, last, to) : '';
      last = next;
      if (tail !== '' && OPEN_ENDINGS.some((ending) => ending.test(tail))) continue;
      add(from, next);
      from = next;
    }
    add(from, end);
  };
  let start = 0;
  let first = 0;
  for (let i = 0; i < signs.length; i += 1) {
    const at = signs[i] as number;
    if (!isLineBreak(text.charCodeAt(at))) continue;
    if (at > start) addLine(start, at, first);
    start = at + 1;
    first = i + 1;
  }
  if (text.length > start) addLine(start, text.length, first);
  return out;
}

/** A sentence with its words; `words.raw` is the sentence as it stands, its full stop included. */
export interface ReadSentence extends Sentence {
  words: Text;
}

/** A text that is read once, however many ask for its words and sentences. */
export class Passage {
  readonly raw: string;
  readonly #signs: Signs = [];
  #text: Text | null = null;
  #sentences: ReadSentence[] | null = null;
  constructor(raw: string) {
    this.raw = raw;
  }

  get text(): Text {
    this.#text ??= read(this.raw, this.#signs);
    return this.#text;
  }

  get sentences(): ReadSentence[] {
    if (this.#sentences) return this.#sentences;
    const { text: whole } = this;
    const signs = this.#signs;
    let next = 0;
    let sign = 0;
    this.#sentences = sentencesOf(this.raw, signs).map(({ text, from, to }) => {
      const raw = to - from === text.length ? text : this.raw.slice(from, to);
      const first = next;
      let isCut = false;
      while (next < whole.size && whole.from(next) < to) {
        // "Acme™.We": one piece of the text, two sentences.
        if (whole.from(next) < from || whole.to(next) > to) isCut = true;
        if (whole.to(next) > to) break;
        next += 1;
      }
      let marks = 0;
      for (; sign < signs.length && (signs[sign] as number) < to; sign += 1) {
        const at = signs[sign] as number;
        if (at >= from) marks |= marksAt(this.raw, at);
      }
      return {
        text,
        from,
        to,
        words: isCut ? read(raw) : whole.piece(raw, marks, first, next, from),
      };
    });
    return this.#sentences;
  }
}

interface FactText {
  title: string;
  content: string;
}
export interface FactPassages {
  title: Passage;
  content: Passage;
}
/**
 * Keyed by the fact itself, so that all who read one fact share one reading, and it goes with the
 * fact: nothing is found by its text or id, and no other tenant's fact is the same object.
 */
const readings = new WeakMap<FactText, FactPassages>();

export function passagesOf(fact: FactText): FactPassages {
  const known = readings.get(fact);
  if (known && known.title.raw === fact.title && known.content.raw === fact.content) return known;
  const made = { title: new Passage(fact.title), content: new Passage(fact.content) };
  readings.set(fact, made);
  return made;
}

/** Written in small letters, four letters or more, and no number. */
function isSmallWord(text: Text, at: number): boolean {
  if (!text.isSmall(at)) return false;
  const word = text.wordAt(at);
  return word.length >= 4 && !holdsNumber(word);
}

/**
 * The words the texts write in small letters, four letters or more: with a capital they are no name
 * of a person either. The rule `known` of `persons.ts`.
 */
export function smallWordsIn(texts: Iterable<Text>): ReadonlySet<string> {
  const found = new Set<string>();
  const isSeen = new Uint8Array(VOCABULARY);
  for (const text of texts) {
    for (let at = 0; at < text.size; at += 1) {
      if (!text.isSmall(at)) continue;
      const number = text.number(at);
      if (number === 0 ? found.has(text.wordAt(at)) : isSeen[number] === 1) continue;
      isSeen[number] = 1;
      if (isSmallWord(text, at)) found.add(text.wordAt(at));
    }
  }
  return found;
}

const isSmallLetter = (code: number) => code >= 97 && code <= 122;
/**
 * Where a plain word ends, which is a letter from a to z, or its capital, and small letters behind
 * it up to a blank or a comma or full stop before one; 0 when it is anything else.
 */
function plainEnd(raw: string, from: number): number {
  const first = raw.charCodeAt(from);
  if (!isSmallLetter(first) && !(first >= 65 && first <= 90)) return 0;
  let to = from + 1;
  while (to < raw.length && isSmallLetter(raw.charCodeAt(to))) to += 1;
  if (to === raw.length || isBlankAt(raw, to)) return to;
  const sign = raw.charCodeAt(to);
  const isEnd = (sign === 44 || sign === 46) && (to + 1 === raw.length || isBlankAt(raw, to + 1));
  return isEnd ? to : 0;
}

/** The same for texts nobody has read: a word that was seen is not read again. */
export function smallWordsOf(texts: readonly string[]): ReadonlySet<string> {
  const seen = new Set<string>();
  const found = new Set<string>();
  for (const raw of texts) {
    for (let from = 0; from < raw.length; from += 1) {
      if (isBlankAt(raw, from)) continue;
      const plain = plainEnd(raw, from);
      if (plain > 0) {
        // "Tampa," and "in" say nothing here, and need no reading.
        if (plain - from >= 4 && isSmallLetter(raw.charCodeAt(from))) {
          found.add(raw.slice(from, plain));
        }
        from = plain;
        continue;
      }
      const to = pieceEnd(raw, from);
      const piece = raw.slice(from, to);
      from = to;
      if (seen.has(piece)) continue;
      seen.add(piece);
      const text = read(piece);
      for (let at = 0; at < text.size; at += 1) {
        if (isSmallWord(text, at)) found.add(text.wordAt(at));
      }
    }
  }
  return found;
}
