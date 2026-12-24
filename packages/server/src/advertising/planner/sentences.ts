// How the planner reads a fact's text (autobuild/steps/TADA-brief-rules.md, "Matching" and
// "Sentences"): its words, the entries of a word list in it, its prices and percentages, its
// sentences. Pure. Whatever is found is given by its place in the text, so that what is kept of a
// fact is always a piece of it, character for character. Every expression here is linear.
import { comparable } from '@erp/knowledge';
import phrases from './words/phrases.json' with { type: 'json' };

/** `words` are compared through `comparable`; `signs` hold `%`, `#`, `$` or `/` and stand as they are. */
export interface WordList {
  words: readonly string[];
  signs: readonly string[];
}
const [CAPITAL_FIRST, SMALL_ONLY, TWO_CAPITALS] = [1, 2, 4];
/** A number from 0 to 1023 for a word: most words begin no entry of a list, which it shows at once. */
const hashOf = (text: string) =>
  (text.charCodeAt(0) * 37 + text.charCodeAt(text.length - 1) * 7 + text.length * 151) & 1023;

/** A text holds thousands of them, so what is asked of each is kept in one number. */
export class Word {
  /** As `comparable` leaves it. */
  readonly text: string;
  readonly from: number;
  readonly to: number;
  /** Eight times its hash, and the three below. */
  readonly bits: number;
  constructor(text: string, from: number, to: number, bits: number) {
    this.text = text;
    this.from = from;
    this.to = to;
    this.bits = bits;
  }

  /** Starts with a capital in the text. */
  get capital(): boolean {
    return (this.bits & CAPITAL_FIRST) !== 0;
  }

  /** Written in small letters, and in no address or path. */
  get small(): boolean {
    return (this.bits & SMALL_ONLY) !== 0;
  }

  /** Two capitals: "FL". */
  get code(): boolean {
    return (this.bits & TWO_CAPITALS) !== 0;
  }

  get hash(): number {
    return this.bits >> 3;
  }

  /** The same word in a piece of the text that begins at `start`. */
  within(start: number): Word {
    return new Word(this.text, this.from - start, this.to - start, this.bits);
  }
}
export interface Text {
  raw: string;
  words: Word[];
  /** Which signs `raw` holds (`MARK`). */
  marks: number;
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
export const entryAs = ({ words }: Text, { first, end }: Hit): string =>
  words
    .slice(first, end)
    .map(({ text }) => text)
    .join(' ');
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
const KINDS = new Uint8Array(ENTRIES);
const FOLDED: string[] = Array.from({ length: ENTRIES }, () => '');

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
  /** A character that is not in these tables: it may be any of them. */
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
  // "½" is two words, "ŀ" ends one, "Σ" is another letter at the end of one.
  if (isWord !== (folded !== '') || folded.includes(' ')) return null;
  const [inside, atEnd] = isWord ? [`a${folded}a`, `a${folded}`] : ['a a', 'a'];
  const isAlike = comparable(`a${char}a`) === inside && comparable(`a${char}`) === atEnd;
  // "ℤ" is a capital letter that has no small one.
  const isUsualCase = /[\p{Lu}\p{Lt}]/u.test(char) === (char !== char.toLowerCase());
  return isAlike && isUsualCase ? folded : null;
}

for (let code = 0; code < ENTRIES; code += 1) {
  const char = String.fromCharCode(code);
  if (/\s/.test(char)) KINDS[code] = BLANK;
  if (/\p{L}/u.test(char)) PARTS[code] = A_LETTER;
  else if (/\p{N}/u.test(char)) PARTS[code] = A_NUMBER;
  else if (/\p{M}/u.test(char)) PARTS[code] = A_MARK;
  MARKS[code] = isUsual(code)
    ? MARKED.reduce(
        (marks, [mark, sign]) => (sign.test(char) ? marks | mark : marks),
        SEEN.test(char) ? 0 : MARK.unseen,
      )
    : MARK.strange;
  if (!isUsual(code)) continue;
  CLASSES[code] = classOf(char);
  const folded = foldedOf(char);
  if (folded === null) continue;
  KINDS[code] = folded === '' ? SIGN : /[\p{Lu}\p{Lt}]/u.test(char) ? CAPITAL_LETTER : LETTER;
  FOLDED[code] = folded;
}

/** The private characters `persons.ts` covers something with: signs that say nothing. */
const isCover = (code: number) => code >= 0xe000 && code <= 0xe002;
function kindOf(code: number): number {
  if (code < ENTRIES) return KINDS[code] as number;
  if (isCover(code)) return SIGN;
  return code === 0x3000 || code === 0xfeff ? BLANK : ASK;
}
const isBlankAt = (raw: string, at: number) => kindOf(raw.charCodeAt(at)) === BLANK;
/** Where the piece that begins here ends: at the next blank. */
function pieceEnd(raw: string, from: number): number {
  let end = from;
  while (end < raw.length && !isBlankAt(raw, end)) end += 1;
  return end;
}

function marksOf(raw: string): number {
  let marks = 0;
  for (let at = 0; at < raw.length; at += 1) {
    const code = raw.charCodeAt(at);
    if (code < ENTRIES) marks |= MARKS[code] as number;
    else if (!isCover(code)) marks |= MARK.strange;
  }
  return marks;
}
export const textOf = (raw: string, words: Word[]): Text => ({ raw, words, marks: marksOf(raw) });
/** May the text hold one of these signs? */
export const mayHold = ({ marks }: Text, sign: number) => (marks & (sign | MARK.strange)) !== 0;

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

function wordOf(
  text: string,
  from: number,
  to: number,
  capital: boolean,
  small: boolean,
  code: boolean,
): Word {
  const said = (capital ? CAPITAL_FIRST : 0) | (small ? SMALL_ONLY : 0) | (code ? TWO_CAPITALS : 0);
  return new Word(text, from, to, (hashOf(text) << 3) | said);
}

/**
 * The words of the piece that begins at `from`, one character after the other; the answer is where
 * it ends, at the next blank.
 */
function readPiece(raw: string, from: number, words: Word[]): number {
  const before = words.length;
  let start = -1;
  let folded: string | null = null;
  let capitals = 0;
  let isText = true;
  for (let at = from; ; at += 1) {
    const char = at < raw.length ? raw.charCodeAt(at) : 32;
    const kind = kindOf(char);
    if (kind >= LETTER) {
      if (start < 0) {
        start = at;
        folded = null;
        capitals = 0;
      }
      if (kind === CAPITAL_LETTER) capitals += 1;
      if (folded !== null) folded += FOLDED[char];
      else if (char > 126) folded = raw.slice(start, at).toLowerCase() + FOLDED[char];
      continue;
    }
    if (kind === ASK) {
      words.length = before;
      const to = pieceEnd(raw, at);
      slowly(raw, from, to, words);
      return to;
    }
    // "@", "/", "_", and "." with a letter or digit on both sides: "maria@acme", "acme.example".
    if (char === 64 || char === 47 || char === 95) isText = false;
    if (start >= 0) {
      if (char === 46 && at + 1 < raw.length && kindOf(raw.charCodeAt(at + 1)) >= LETTER)
        isText = false;
      const written = folded ?? raw.slice(start, at);
      const capital = capitals > 0 && KINDS[raw.charCodeAt(start)] === CAPITAL_LETTER;
      const text = folded === null && capitals > 0 ? written.toLowerCase() : written;
      const isCode = capitals === 2 && at - start === 2;
      words.push(wordOf(text, start, at, capital, capitals === 0, isCode));
      start = -1;
    }
    if (kind !== BLANK) continue;
    for (let i = isText ? words.length : before; i < words.length; i += 1) {
      const { text, from: start, to, capital, code } = words[i] as Word;
      words[i] = wordOf(text, start, to, capital, false, code);
    }
    return at;
  }
}

/** The words of a piece that holds a character `KINDS` does not know, by `comparable` itself. */
function slowly(raw: string, from: number, to: number, words: Word[]): void {
  const chunk = raw.slice(from, to);
  const whole = comparable(chunk);
  if (whole === '') return;
  const isText = !NO_TEXT.test(chunk);
  const push = (piece: string, start: number, texts: readonly string[]) => {
    const [end, capital] = [start + piece.length, CAPITAL.test(piece)];
    const small = isText && !capital && piece === piece.toLowerCase();
    const code = /^[\p{Lu}\p{Lt}]{2}$/u.test(piece);
    for (const text of texts) words.push(wordOf(text, start, end, capital, small, code));
  };
  const tokens = [...chunk.matchAll(TOKEN)];
  const texts = tokens.map((m) => comparable(m[0]).split(' '));
  // A sign that `comparable` turns into letters ("™") is no token: such a piece is taken whole.
  if (texts.flat().join(' ') !== whole) push(chunk, from, whole.split(' '));
  else for (const [i, m] of tokens.entries()) push(m[0], from + m.index, texts[i] ?? []);
}

/** The words of a text: joined with blanks they are its `comparable`. */
export function read(raw: string): Text {
  const words: Word[] = [];
  for (let at = 0; at < raw.length; at += 1) {
    if (!isBlankAt(raw, at)) at = readPiece(raw, at, words);
  }
  return textOf(raw, words);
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

/** Puts something else for each piece found; `by` gets it and the place behind it. */
export type Replacer = (raw: string, by: (piece: string, end: number) => string) => string;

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
  for (const piece of all) {
    const code = piece.charCodeAt(0);
    const same = byFirst.get(code) ?? [];
    byFirst.set(code, same);
    same.push({
      parts: piece.split(/\s+/),
      opens: /^[\p{L}\p{N}]/u.test(piece),
      ends: /[\p{L}\p{M}\p{N}]$/u.test(piece),
    });
  }
  // By the first two characters: hardly a sentence holds both side by side. Where the second is a
  // blank or none, anything may follow.
  const begins = new Uint8Array(1024);
  for (const piece of all) {
    if (/^.(?:\s|$)/s.test(piece)) begins.fill(1);
    else begins[pairOf(piece.charCodeAt(0), piece.charCodeAt(1))] = 1;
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
  return (raw, by) => {
    let out = '';
    let done = 0;
    let behind = raw.charCodeAt(0);
    for (let at = 0; at < raw.length; at += 1) {
      const code = behind;
      behind = at + 1 < raw.length ? raw.charCodeAt(at + 1) : 0;
      if (begins[pairOf(code, behind)] === 0) continue;
      for (const { parts, opens, ends } of byFirst.get(code) ?? []) {
        if (opens && isBehindWord(raw, at)) continue;
        const end = endOf(raw, at, parts);
        if (end < 0 || (ends && goesOnAt(raw, end))) continue;
        out += raw.slice(done, at) + by(raw.slice(at, end), end);
        done = end;
        at = end - 1;
        behind = end < raw.length ? raw.charCodeAt(end) : 0;
        break;
      }
    }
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
function numbers({ raw, words }: Text, at: number): boolean {
  const word = words[at];
  if (word?.text !== 'no') return false;
  if (NUMBER_CUES.has(words[at - 1]?.text ?? '')) {
    NUMBER.lastIndex = word.to;
    return /\p{N}/u.test(NUMBER.exec(raw)?.[1] ?? '');
  }
  if (!/\p{N}/u.test(words[at + 1]?.text ?? '')) return false;
  const written = raw.slice(word.from, word.to);
  return (
    written === 'Nº' ||
    (/^N[oO]$/.test(written) && /^(\.|\s?#)/.test(raw.slice(word.to, word.to + 3)))
  );
}

const NONE: readonly Hit[] = [];
/** The first of these entries that stands here. */
function entryAt(
  words: readonly Word[],
  first: number,
  entries: readonly (readonly string[])[],
): readonly string[] | null {
  for (const entry of entries) {
    let at = 1;
    while (at < entry.length && words[first + at]?.text === entry[at]) at += 1;
    if (at === entry.length) return entry;
  }
  return null;
}
/** What a list says of a word, by its `comparable`. */
export function wordMap<T>(entries: Iterable<readonly [string, T]>) {
  const all = new Map(entries);
  const known = new Uint8Array(1024);
  for (const text of all.keys()) known[hashOf(text)] = 1;
  return ({ hash, text }: Word): T | undefined => (known[hash] === 1 ? all.get(text) : undefined);
}

/** The entries of each list in a text, the longest at each place, in the order they stand. */
export type Hits<K extends string> = Readonly<Record<K, readonly Hit[]>>;

/** Finds the entries of several lists in one pass over the words. */
export function scanner<K extends string>(
  lists: Readonly<Record<K, WordList>>,
): (text: string | Text) => Hits<K> {
  const names = Object.keys(lists) as K[];
  /** By the first word of an entry: for each list that has one, those entries, the longest first. */
  const entries = new Map<string, { name: K; same: string[][] }[]>();
  for (const name of names) {
    for (const entry of lists[name].words) {
      const parts = comparable(entry).split(' ');
      const [first] = parts;
      if (!first) continue;
      const all = entries.get(first) ?? [];
      entries.set(first, all);
      const known = all.find((one) => one.name === name);
      if (known) known.same.push(parts);
      else all.push({ name, same: [parts] });
    }
  }
  for (const all of entries.values()) {
    for (const { same } of all) same.sort((a, b) => b.length - a.length);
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
    const { raw, words } = text;
    const found: { hits: Record<K, Hit[]> | null } = { hits: null };
    const add = (name: K, hit: Hit) => {
      found.hits ??= { ...nothing } as Record<K, Hit[]>;
      if (found.hits[name] === NONE) found.hits[name] = [hit];
      else found.hits[name].push(hit);
    };
    for (let first = 0; first < words.length; first += 1) {
      const word = words[first] as Word;
      const starts = startsWith(word);
      if (!starts) continue;
      for (const { name, same } of starts) {
        const entry = entryAt(words, first, same);
        if (!entry || (entry.length === 1 && numbers(text, first))) continue;
        const end = first + entry.length;
        add(name, { from: word.from, to: words[end - 1]?.to ?? word.to, first, end });
      }
    }
    if (signs.length > 0 && mayHold(text, MARK.sign)) {
      for (const { name, expression } of signs) {
        const before = found.hits?.[name].length ?? 0;
        let first = 0;
        for (const { 0: sign, index: from } of matchesOf(expression, raw)) {
          const to = from + sign.length;
          while (first < words.length && (words[first]?.to ?? 0) <= from) first += 1;
          let end = first;
          while (end < words.length && (words[end]?.from ?? to) < to) end += 1;
          add(name, { from, to, first, end });
        }
        if (before > 0) found.hits?.[name].sort((a, b) => a.from - b.from);
      }
    }
    return found.hits ?? nothing;
  };
}

/** The entries of one list in a text. */
export function finder(list: WordList): (text: string | Text) => readonly Hit[] {
  const scan = scanner({ list });
  return (text) => scan(text).list;
}

/** How many words the entry has with which a text begins, or 0; it looks at its first words only. */
export function opener(list: WordList, most: number): (text: Text) => number {
  const entries = new Map<string, string[][]>();
  for (const entry of list.words) {
    const parts = comparable(entry).split(' ');
    const same = entries.get(parts[0] ?? '') ?? [];
    entries.set(parts[0] ?? '', same);
    if (parts.length <= most) same.push(parts);
  }
  for (const same of entries.values()) same.sort((a, b) => b.length - a.length);
  return (text) => {
    const entry = entryAt(text.words, 0, entries.get(text.words[0]?.text ?? '') ?? []);
    return !entry || (entry.length === 1 && numbers(text, 0)) ? 0 : entry.length;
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
/** A letter or a sign stands close enough to say what the number counts. */
const MAY_COUNT_BEFORE = new RegExp(`^${BESIDE}[^\\s\\p{N}]`, 'u');
const MAY_COUNT_BEHIND = /[^\s:\p{N}][\s:]{0,3}$/u;

/** The numbers of a text: a price has a currency sign or word beside it, a percentage its sign or word. */
export function numbersIn(raw: string): NumberIn[] {
  if (!/\p{Nd}/u.test(raw)) return [];
  return matchesOf(NUMBERS, raw).map(({ 0: digits, index: from }) => {
    const to = from + digits.length;
    // Most numbers have no word and no sign beside them.
    const after = raw.slice(to, to + 24);
    const isBefore = MAY_COUNT_BEFORE.test(after);
    if (isBefore && PERCENT_AFTER.test(after)) return { from, to, kind: 'percentage' };
    const before = raw.slice(Math.max(0, from - 12), from);
    const price =
      (isBefore && MONEY_AFTER.test(after)) ||
      (MAY_COUNT_BEHIND.test(before.slice(-4)) && MONEY_BEFORE.test(before));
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
/** The same for the code of a character. */
const isLineBreak = (code: number) =>
  (code >= 10 && code <= 13) || code === 0x85 || code === 0x2028 || code === 0x2029;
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
  if (to - 1 - start === 1 && KINDS[text.charCodeAt(start)] !== LETTER) return true;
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
 */
function segmentsIn(text: string, from: number, to: number): number[] {
  const ends: number[] = [];
  const asked = () => {
    const line = text.slice(from, to);
    return [...SEGMENTER.segment(line)].map(({ segment, index }) => from + index + segment.length);
  };
  for (let at = from; at < to; at += 1) {
    const sign = classAt(text, at);
    if (sign === UNSURE) return asked();
    if (sign < END) continue;
    let next = at + 1;
    if (sign === STOP && next < to) {
      // "4.9", "U.S"
      const [before, behind] = [at > from ? classAt(text, at - 1) : PLAIN, classAt(text, next)];
      if (behind === DIGIT || (behind === LARGE && (before === SMALL || before === LARGE)))
        continue;
    }
    while (next < to && classAt(text, next) === CLOSE) next += 1;
    while (next < to && classAt(text, next) === GAP) next += 1;
    if (next === to) break;
    const behind = classAt(text, next);
    at = next - 1;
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
export function sentencesOf(text: string): Sentence[] {
  const out: Sentence[] = [];
  const add = (start: number, end: number) => {
    let [from, to] = [start, end];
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
  for (let start = 0, at = 0; at <= text.length; at += 1) {
    if (at < text.length && !isLineBreak(text.charCodeAt(at))) continue;
    if (at > start) {
      let [from, last] = [start, start];
      for (const end of segmentsIn(text, start, at)) {
        let to = end;
        while (to > last && isBlankAt(text, to - 1)) to -= 1;
        const tail = mayBeOpen(text, last, to) ? tailOf(text, last, to) : '';
        last = end;
        if (tail !== '' && OPEN_ENDINGS.some((ending) => ending.test(tail))) continue;
        add(from, end);
        from = end;
      }
      add(from, at);
    }
    start = at + 1;
  }
  return out;
}

/** A sentence with its words; `words.raw` is the sentence as it stands, its full stop included. */
export interface ReadSentence extends Sentence {
  words: Text;
}

/** A text that is read once, however many ask for its words and sentences. */
export class Passage {
  readonly raw: string;
  #text: Text | null = null;
  #sentences: ReadSentence[] | null = null;
  constructor(raw: string) {
    this.raw = raw;
  }

  get text(): Text {
    this.#text ??= read(this.raw);
    return this.#text;
  }

  get sentences(): ReadSentence[] {
    if (this.#sentences) return this.#sentences;
    const { words } = this.text;
    let next = 0;
    this.#sentences = sentencesOf(this.raw).map(({ text, from, to }) => {
      const raw = to - from === text.length ? text : this.raw.slice(from, to);
      const own: Word[] = [];
      let isCut = false;
      while (next < words.length) {
        const word = words[next] as Word;
        if (word.from >= to) break;
        // "Acme™.We": one piece of the text, two sentences.
        if (word.from < from || word.to > to) isCut = true;
        if (word.to > to) break;
        own.push(word.within(from));
        next += 1;
      }
      return { text, from, to, words: isCut ? read(raw) : textOf(raw, own) };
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

const isSmallWord = ({ small, text }: Word) => small && text.length >= 4 && !holdsNumber(text);

/**
 * The words the texts write in small letters, four letters or more: with a capital they are no name
 * of a person either. The rule `known` of `persons.ts`.
 */
export function smallWordsIn(texts: Iterable<Text>): ReadonlySet<string> {
  const found = new Set<string>();
  for (const { words } of texts) {
    for (const word of words) {
      if (word.small && !found.has(word.text) && isSmallWord(word)) found.add(word.text);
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
      for (const word of read(piece).words) if (isSmallWord(word)) found.add(word.text);
    }
  }
  return found;
}
