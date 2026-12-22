// The matcher of the checker (Q41.308): finds plain words and phrases in a line. A line and a word
// are compared after NFKC, in lower case, with one kind of apostrophe and hyphen, and with a run of
// white space as one space. Accents count as written. Every place is given in the line as it was,
// and the work grows with the length of the line, not with the number of words.
import type { TextRule } from './types.ts';

type Match = Extract<TextRule, { kind: 'words' }>['match'];

/** UTF-16 offsets in the line as given. */
export interface Place {
  from: number;
  to: number;
}

/** A line as it is compared. The arrays have an entry for each UTF-16 unit of `text`. */
export interface FoldedLine {
  text: string;
  /** Where the characters behind a unit start and end in the line as given. */
  from: number[];
  to: number[];
  /** 1 where a letter, digit or mark ends, or starts, at this offset of `text`. */
  wordBefore: Uint8Array;
  wordAfter: Uint8Array;
}

/** A character with its marks. 30 marks are more than any language writes, and keep NFKC quick. */
const PART = /\s+|\P{M}\p{M}{0,30}|\p{M}{1,30}/gu;
const APOSTROPHE = /[‘’‛ʼʹ′´`＇]/gu;
/** Also the dashes some writers put in a word: "risk–free". */
const HYPHEN = /[\u2010-\u2013]/gu;
const WORD_CHARACTER = /[\p{L}\p{N}\p{M}]/u;

/** Signs behind a name. NFKC makes the letters "tm" of one, and "Google™" would be another word. */
const NAME_MARK = /^[™℠]/u;

/** Apostrophes come first: NFKC makes a space and a mark of "´". */
const foldPart = (part: string): string =>
  NAME_MARK.test(part)
    ? part
    : part.replace(APOSTROPHE, "'").normalize('NFKC').toLowerCase().replace(HYPHEN, '-');

export function foldLine(line: string): FoldedLine {
  const from: number[] = [];
  const to: number[] = [];
  let text = '';
  for (const { 0: part, index } of line.matchAll(PART)) {
    const folded = part.trim() === '' ? ' ' : foldPart(part);
    text += folded;
    for (let unit = 0; unit < folded.length; unit++) {
      from.push(index);
      to.push(index + part.length);
    }
  }
  const wordBefore = new Uint8Array(text.length + 1);
  const wordAfter = new Uint8Array(text.length + 1);
  let offset = 0;
  for (const char of text) {
    const end = offset + char.length;
    if (WORD_CHARACTER.test(char)) {
      wordAfter[offset] = 1;
      wordBefore[end] = 1;
    }
    offset = end;
  }
  return { text, from, to, wordBefore, wordAfter };
}

/** The place in the line as given of a part of the folded text. */
export const placeIn = ({ from, to }: FoldedLine, start: number, end: number): Place => ({
  from: from[start] as number,
  to: to[end - 1] as number,
});

/** Plain words as one group of a pattern for folded text, the longest first. */
export const oneOf = (words: readonly string[]): string =>
  `(?:${[...words]
    .sort((a, b) => b.length - a.length)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'))
    .join('|')})`;

/** The words as a tree of UTF-16 units. */
interface Node {
  next: Map<string, Node>;
  end: boolean;
}

function wordTree(words: readonly string[]): Node {
  const root: Node = { next: new Map(), end: false };
  for (const word of words) {
    const { text } = foldLine(word.trim());
    if (text === '') continue;
    let node = root;
    for (const unit of text.split('')) {
      let next = node.next.get(unit);
      if (next === undefined) {
        next = { next: new Map(), end: false };
        node.next.set(unit, next);
      }
      node = next;
    }
    node.end = true;
  }
  return root;
}

/**
 * Finds the words in a folded line, in order. No letter, digit or mark may stand before a word, nor
 * after it with `word` and `phrase`; the place of a `start` goes on to the end of that word.
 * A place that lies inside another one is left out; places that only overlap are both given.
 */
export function wordFinder(words: readonly string[], match: Match): (line: FoldedLine) => Place[] {
  const root = wordTree(words);
  return (line) => {
    const { text, wordBefore, wordAfter } = line;
    const found: Place[] = [];
    let last = 0;
    for (let start = 0; start < text.length; start++) {
      if (wordBefore[start] === 1) continue;
      let node = root.next.get(text[start] as string);
      let end = 0;
      for (let at = start + 1; node !== undefined; at++) {
        if (node.end && (match === 'start' || wordAfter[at] !== 1)) end = at;
        node = node.next.get(text[at] ?? '');
      }
      if (end === 0) continue;
      if (match === 'start' && wordBefore[end] === 1) {
        while (end < text.length && (wordAfter[end] === 1 || wordBefore[end] !== 1)) end++;
      }
      if (end <= last) continue;
      last = end;
      found.push(placeIn(line, start, end));
    }
    return found;
  };
}

/**
 * Whether a place lies inside one of these places. They are sorted once, so that a long line with
 * many of both stays quick.
 */
export function placesInside(places: readonly Place[]): (place: Place) => boolean {
  /** By start; `to` is the furthest end so far. */
  const reach: Place[] = [];
  for (const { from, to } of [...places].sort((a, b) => a.from - b.from)) {
    reach.push({ from, to: Math.max(to, reach.at(-1)?.to ?? 0) });
  }
  return ({ from, to }) => {
    let low = 0;
    let high = reach.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((reach[middle] as Place).from <= from) low = middle + 1;
      else high = middle;
    }
    return low > 0 && (reach[low - 1] as Place).to >= to;
  };
}
