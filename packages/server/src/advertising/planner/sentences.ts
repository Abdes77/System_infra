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
export interface Word {
  /** As `comparable` leaves it. */
  text: string;
  from: number;
  to: number;
  /** Starts with a capital in the text. */
  capital: boolean;
}
export interface Text {
  raw: string;
  words: Word[];
}
/** An entry in a text: the piece `from`..`to`, which is the words `first`..`end` (without `end`). */
export interface Hit {
  from: number;
  to: number;
  first: number;
  end: number;
}

const TOKEN = /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu;
const CAPITAL = /^[^\p{L}\p{N}]*[\p{Lu}\p{Lt}]/u;

/** The words of a text: joined with blanks they are its `comparable`. */
export function read(raw: string): Text {
  const words: Word[] = [];
  const push = (piece: string, from: number, texts: readonly string[]) => {
    const [to, capital] = [from + piece.length, CAPITAL.test(piece)];
    for (const text of texts) words.push({ text, from, to, capital });
  };
  for (const { 0: chunk, index } of raw.matchAll(/\S+/g)) {
    const tokens = [...chunk.matchAll(TOKEN)];
    if (/^[!-~]+$/.test(chunk)) {
      // Plain ASCII, by far the most: `comparable` does no more than this to it.
      for (const m of tokens) push(m[0], index + m.index, [m[0].toLowerCase()]);
      continue;
    }
    const whole = comparable(chunk);
    if (whole === '') continue;
    const texts = tokens.map((m) => comparable(m[0]).split(' '));
    // A sign that `comparable` turns into letters ("™") is no token: such a chunk is taken whole.
    if (texts.flat().join(' ') !== whole) push(chunk, index, whole.split(' '));
    else for (const [i, m] of tokens.entries()) push(m[0], index + m.index, texts[i] ?? []);
  }
  return { raw, words };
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

/** The words before a licence number. */
export const NUMBER_CUES: ReadonlySet<string> = new Set(phrases.numberCues.words);

/** "No. 5", "Nº 5", "No #5" and "license no 5" number something: that "no" is no negation. */
function numbers({ raw, words }: Text, at: number): boolean {
  const word = words[at];
  if (word?.text !== 'no' || !/\p{N}/u.test(words[at + 1]?.text ?? '')) return false;
  if (NUMBER_CUES.has(words[at - 1]?.text ?? '')) return true;
  const written = raw.slice(word.from, word.to);
  return written === 'Nº' || (/^N[oO]$/.test(written) && /^(\.|\s?#)/.test(raw.slice(word.to)));
}

/** The entries of a list in a text, the longest at each place, in the order they stand. */
export function finder(list: WordList): (text: string | Text) => Hit[] {
  const entries = new Map<string, string[][]>();
  for (const entry of list.words) {
    const parts = comparable(entry).split(' ');
    const [first] = parts;
    if (first) entries.set(first, [...(entries.get(first) ?? []), parts]);
  }
  for (const same of entries.values()) same.sort((a, b) => b.length - a.length);
  const signs = literal(list.signs, 'giu');

  return (given) => {
    const text = asText(given);
    const { raw, words } = text;
    const hits: Hit[] = [];
    words.forEach((word, first) => {
      const found = entries
        .get(word.text)
        ?.find((parts) => parts.every((part, i) => words[first + i]?.text === part));
      if (!found || (found.length === 1 && numbers(text, first))) return;
      const end = first + found.length;
      hits.push({ from: word.from, to: words[end - 1]?.to ?? word.to, first, end });
    });
    if (!signs) return hits;
    let first = 0;
    for (const { 0: sign, index: from } of raw.matchAll(signs)) {
      const to = from + sign.length;
      while (first < words.length && (words[first]?.to ?? 0) <= from) first += 1;
      let end = first;
      while (end < words.length && (words[end]?.from ?? to) < to) end += 1;
      hits.push({ from, to, first, end });
    }
    return hits.sort((a, b) => a.from - b.from);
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

/** The numbers of a text: a price has a currency sign or word beside it, a percentage its sign or word. */
export function numbersIn(raw: string): NumberIn[] {
  return [...raw.matchAll(/\p{Nd}(?:[\p{Nd}.,]*\p{Nd})?/gu)].map(({ 0: digits, index: from }) => {
    const to = from + digits.length;
    const after = raw.slice(to, to + 24);
    if (PERCENT_AFTER.test(after)) return { from, to, kind: 'percentage' };
    const price =
      MONEY_AFTER.test(after) || MONEY_BEFORE.test(raw.slice(Math.max(0, from - 12), from));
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

const LINE = /[^\n\r\v\f\u0085\u2028\u2029]+/g;
export const LINE_BREAK = /[\n\r\v\f\u0085\u2028\u2029]/;
const SEGMENTER = new Intl.Segmenter('en', { granularity: 'sentence' });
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
const tail = (piece: string) => piece.trimEnd().slice(-16);
const endsInAbbreviation = (piece: string) => ABBREVIATION.test(tail(piece));
const goesOn = (piece: string) =>
  endsInAbbreviation(piece) ||
  [HONORIFIC, INITIAL, TELEPHONE].some((ending) => ending.test(tail(piece)));

/** The sentences of a text; none spans a line break and only blanks stand between them. */
export function sentencesOf(text: string): Sentence[] {
  const out: Sentence[] = [];
  for (const { 0: line, index: start } of text.matchAll(LINE)) {
    const cuts: { from: number; to: number }[] = [];
    let open = false;
    for (const { segment, index } of SEGMENTER.segment(line)) {
      const last = cuts.at(-1);
      if (last && open) last.to = index + segment.length;
      else cuts.push({ from: index, to: index + segment.length });
      open = goesOn(segment);
    }
    for (const cut of cuts) {
      const piece = line.slice(cut.from, cut.to);
      const whole = piece.trim();
      if (whole === '') continue;
      const from = start + cut.from + piece.length - piece.trimStart().length;
      const stop = /[^.]\.$/.test(whole) && !endsInAbbreviation(whole);
      out.push({ text: stop ? whole.slice(0, -1) : whole, from, to: from + whole.length });
    }
  }
  return out;
}
