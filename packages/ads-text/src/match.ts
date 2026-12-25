// The matcher of the checker (Q41.308): finds plain words and phrases in a line. A line and a word
// are compared after NFKC, in lower case, with one kind of apostrophe and hyphen, and with a run of
// white space as one space. Accents count as written; `readings.ts` looks past them. Every place is
// given in the line as it was, and the work grows with the length of the line, not with the number of
// words.
import type { TextRule } from './types.ts';

type Match = Extract<TextRule, { kind: 'words' }>['match'];

/** UTF-16 offsets in the line as given. */
export interface Place {
  from: number;
  to: number;
}

/** Room for so many numbers, for one who writes each of them. */
export const roomFor = (size: number): number[] => new Array<number>(size);

/** A line as it is compared. The arrays have an entry for each UTF-16 unit of `text`, or more. */
export interface FoldedLine {
  text: string;
  /** Where the characters behind a unit start and end in the line as given. */
  from: ArrayLike<number>;
  to: ArrayLike<number>;
  /** 1 where a letter, digit or mark ends, or starts, at this offset of `text`. */
  wordBefore: Uint8Array;
  wordAfter: Uint8Array;
}

/** A character with its marks. 30 marks are more than any language writes, and keep NFKC quick. */
const PART = /\s+|\P{M}\p{M}{0,30}|\p{M}{1,30}/uy;
const APOSTROPHE = /[‘’‛ʼʹ′´`＇]/gu;
/** Also the dashes some writers put in a word: "risk–free". */
const HYPHEN = /[\u2010-\u2013]/gu;
const WORD_CHARACTER = /[\p{L}\p{N}\p{M}]/u;

/** Signs behind a name. NFKC makes the letters "tm" of one, and "Google™" would be another word. */
const NAME_MARK = /^[™℠]/u;

/** The most units one unit may become: "㎏" is two, "½" three, "℡" three, "㏂" four. */
const LONGEST_FOLD = 4;
/** "㍿" is four letters of another script: no word of a list, and four times the work. */
const READ_HERE = /[\p{Script=Latin}\p{N}]|^\P{L}*$/u;

/** Apostrophes come first: NFKC makes a space and a mark of "´". */
function foldPart(part: string): string {
  if (NAME_MARK.test(part)) return part;
  const folded = part.replace(APOSTROPHE, "'").normalize('NFKC');
  // "ﷺ" is eighteen letters. No word of a list is written so, and a line of them would grow with it.
  const isLonger = folded.length > part.length;
  const isKept = folded.length > LONGEST_FOLD * part.length || !READ_HERE.test(folded);
  return (isLonger && isKept ? part : folded).toLowerCase().replace(HYPHEN, '-');
}

/** What a character is, each looked up once: a pattern for each of them is slow in a long line. */
const KNOWN = 1;
const IS_WORD = 2;
const IS_MARK = 4;
const IS_SPACE = 8;
const IS_CAPITAL = 16;
const IS_DIGIT = 32;
const kinds = new Uint8Array(0x11_0000);
const MARK = /\p{M}/u;
const SPACE = /\s/;
const CAPITAL = /\p{Lu}/u;
const DIGIT = /\p{Nd}/u;

function kindOf(codePoint: number): number {
  const known = kinds[codePoint] as number;
  if (known !== 0) return known;
  const char = String.fromCodePoint(codePoint);
  const kind =
    KNOWN |
    (WORD_CHARACTER.test(char) ? IS_WORD : 0) |
    (MARK.test(char) ? IS_MARK : 0) |
    (SPACE.test(char) ? IS_SPACE : 0) |
    (CAPITAL.test(char) ? IS_CAPITAL : 0) |
    (DIGIT.test(char) ? IS_DIGIT : 0);
  kinds[codePoint] = kind;
  return kind;
}

/** Whether the unit at an offset is a decimal digit. NFKC leaves few that are pairs, and those not. */
export const isDigitAt = (text: string, offset: number): boolean =>
  (kindOf(text.charCodeAt(offset)) & IS_DIGIT) !== 0;

const has = (text: string, offset: number, kind: number): boolean =>
  offset >= 0 && offset < text.length && (kindOf(text.codePointAt(offset) as number) & kind) !== 0;
export const isSpaceAt = (text: string, offset: number): boolean => has(text, offset, IS_SPACE);
export const isWordAt = (text: string, offset: number): boolean => has(text, offset, IS_WORD);
/** Whether a mark, an accent on the character before it, begins at an offset. */
export const isMarkAt = (text: string, offset: number): boolean => has(text, offset, IS_MARK);

/** Whether the character at an offset is a capital letter; not past the end. */
export const isCapitalAt = (text: string, offset: number): boolean =>
  (kindOf(text.codePointAt(offset) ?? 0) & IS_CAPITAL) !== 0;

/** The most answers `remembered` keeps. */
const MOST_ANSWERS = 5_000;
/** Remembers what a function makes of a character: a text has few different ones. */
export function remembered<T>(of: (char: string) => T): (char: string) => T {
  const answers = new Map<string, T>();
  return (char) => {
    let answer = answers.get(char);
    if (answer === undefined) {
      answer = of(char);
      if (answers.size >= MOST_ANSWERS) answers.clear();
      answers.set(char, answer);
    }
    return answer;
  };
}

/**
 * The same for single characters, by their number: a long line asks for each of its characters, and
 * making a string of it to look it up takes longer than the answer.
 */
export function rememberedAt<T>(of: (char: string) => T): (codePoint: number) => T {
  const near = new Array<T | undefined>(0x1_0000).fill(undefined);
  const far = remembered(of);
  return (codePoint) => {
    if (codePoint >= near.length) return far(String.fromCodePoint(codePoint));
    let answer = near[codePoint];
    if (answer === undefined) {
      answer = of(String.fromCharCode(codePoint));
      near[codePoint] = answer;
    }
    return answer;
  };
}

/** Puts a compared text together, unit by unit, with the place each unit comes from. */
export class LineBuilder {
  private text = '';
  private size = 0;
  private readonly from: number[];
  private readonly to: number[];

  /** `size` is about how many units there will be. */
  constructor(size: number) {
    this.from = roomFor(size);
    this.to = roomFor(size);
  }

  add(part: string, from: number, to: number): void {
    this.text += part;
    const end = this.size + part.length;
    for (let unit = this.size; unit < end; unit++) {
      this.from[unit] = from;
      this.to[unit] = to;
    }
    this.size = end;
  }

  line(): FoldedLine {
    return { from: this.from, to: this.to, ...bordersOf(this.text) };
  }
}

/** A compared text with the borders of its words. */
export function bordersOf(text: string): Omit<FoldedLine, 'from' | 'to'> {
  const wordBefore = new Uint8Array(text.length + 1);
  const wordAfter = new Uint8Array(text.length + 1);
  for (let offset = 0; offset < text.length; ) {
    const codePoint = text.codePointAt(offset) as number;
    const end = offset + (codePoint > 0xffff ? 2 : 1);
    if ((kindOf(codePoint) & IS_WORD) !== 0) {
      wordAfter[offset] = 1;
      wordBefore[end] = 1;
    }
    offset = end;
  }
  return { text, wordBefore, wordAfter };
}

const foldedPart = remembered((part) => (part.trim() === '' ? ' ' : foldPart(part)));
/** The same for a character alone. */
const foldedChar = rememberedAt(foldPart);

export function foldLine(line: string): FoldedLine {
  const builder = new LineBuilder(line.length);
  for (let at = 0; at < line.length; ) {
    const codePoint = line.codePointAt(at) as number;
    const next = at + (codePoint > 0xffff ? 2 : 1);
    const isAlone =
      (kindOf(codePoint) & (IS_MARK | IS_SPACE)) === 0 &&
      (next >= line.length || (kindOf(line.codePointAt(next) as number) & IS_MARK) === 0);
    if (isAlone) {
      builder.add(foldedChar(codePoint), at, next);
      at = next;
      continue;
    }
    PART.lastIndex = at;
    const part = PART.exec(line)?.[0] ?? line.slice(at, next);
    builder.add(foldedPart(part), at, at + part.length);
    at += part.length;
  }
  return builder.line();
}

/** Every place of a pattern, which has the flag `g`. Quicker than `matchAll` in a long line. */
export function placesOf(text: string, pattern: RegExp): Place[] {
  const places: Place[] = [];
  pattern.lastIndex = 0;
  for (let found = pattern.exec(text); found !== null; found = pattern.exec(text)) {
    places.push({ from: found.index, to: pattern.lastIndex });
    if (found[0] === '') pattern.lastIndex += 1;
  }
  return places;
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

/** Words that are looked for in the same way. */
export interface WordList {
  words: readonly string[];
  match: Match;
}
/** A word of the list with this number, as offsets of the compared text. */
export interface Hit {
  list: number;
  start: number;
  end: number;
}

const NO_LISTS: readonly number[] = [];

/**
 * The words of all lists as one tree of UTF-16 units. `lists` are those with a word that ends here.
 * Most units have one other behind them, so only the rest get a map: a map each would double the memory.
 */
interface Node {
  unit: number;
  next: Node | undefined;
  others: Map<number, Node> | undefined;
  lists: readonly number[];
}
const newNode = (): Node => ({ unit: -1, next: undefined, others: undefined, lists: NO_LISTS });

const nextNode = (node: Node, unit: number): Node | undefined =>
  node.unit === unit ? node.next : node.others?.get(unit);

function addNode(node: Node, unit: number): Node {
  const next = newNode();
  if (node.next === undefined) {
    node.unit = unit;
    node.next = next;
  } else {
    node.others ??= new Map();
    node.others.set(unit, next);
  }
  return next;
}

function wordTree(lists: readonly WordList[], fold: (word: string) => string): Node {
  const root = newNode();
  for (const [list, { words }] of lists.entries()) {
    for (const word of words) {
      const text = fold(word.trim());
      if (text === '') continue;
      let node = root;
      for (let at = 0; at < text.length; at++) {
        const unit = text.charCodeAt(at);
        node = nextNode(node, unit) ?? addNode(node, unit);
      }
      if (!node.lists.includes(list)) node.lists = [...node.lists, list];
    }
  }
  return root;
}

/** The second unit of a pair. */
export const isSecondHalf = (text: string, at: number): boolean => {
  const code = text.charCodeAt(at);
  return code >= 0xdc00 && code <= 0xdfff;
};

/**
 * Finds the words of all lists in one walk over a compared text, in order. No letter, digit or mark
 * may stand before a word, nor after it with `word` and `phrase`; the place of a `start` goes on to the
 * end of that word. Of one list a place that lies inside another one is left out; places that only
 * overlap are both given. `fold` makes the words comparable to the text.
 */
export function listFinder(
  lists: readonly WordList[],
  fold: (word: string) => string = (word) => foldLine(word).text,
): (line: FoldedLine) => Hit[] {
  const root = wordTree(lists, fold);
  const isStart = lists.map(({ match }) => match === 'start');
  return ({ text, wordBefore, wordAfter }) => {
    const hits: Hit[] = [];
    /** Of each list, where the last word found ends. */
    const last = new Map<number, number>();
    for (let start = 0; start < text.length; start++) {
      if (wordBefore[start] === 1) continue;
      let node = nextNode(root, text.charCodeAt(start));
      if (node === undefined) continue;
      let found: number[] | undefined;
      let ends: number[] = [];
      for (let at = start + 1; node !== undefined; at++) {
        for (const list of node.lists) {
          if (!isStart[list] && wordAfter[at] === 1) continue;
          if (found === undefined) {
            found = [];
            ends = [];
          }
          const known = found.indexOf(list);
          if (known >= 0) ends[known] = at;
          else {
            found.push(list);
            ends.push(at);
          }
        }
        if (at >= text.length) break;
        node = nextNode(node, text.charCodeAt(at));
      }
      if (found === undefined) continue;
      for (const [index, list] of found.entries()) {
        let end = ends[index] as number;
        if (isStart[list] && wordBefore[end] === 1) {
          while (end < text.length && (wordAfter[end] === 1 || isSecondHalf(text, end))) end++;
        }
        if (end <= (last.get(list) ?? 0)) continue;
        last.set(list, end);
        hits.push({ list, start, end });
      }
    }
    return hits;
  };
}

/** `listFinder` for one list, with the places in the line as given. */
export function wordFinder(words: readonly string[], match: Match): (line: FoldedLine) => Place[] {
  const find = listFinder([{ words, match }]);
  return (line) => find(line).map(({ start, end }) => placeIn(line, start, end));
}

/**
 * The places by their start, each with the furthest end so far, so that a question about many of them
 * is one search in a long line too.
 */
function reachOf(places: readonly Place[]): (before: (from: number) => boolean) => number {
  const reach: Place[] = [];
  for (const { from, to } of [...places].sort((a, b) => a.from - b.from)) {
    reach.push({ from, to: Math.max(to, reach.at(-1)?.to ?? 0) });
  }
  return (before) => {
    let low = 0;
    let high = reach.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (before((reach[middle] as Place).from)) low = middle + 1;
      else high = middle;
    }
    return low > 0 ? (reach[low - 1] as Place).to : -1;
  };
}

/** Whether a place lies inside one of these places. */
export function placesInside(places: readonly Place[]): (place: Place) => boolean {
  const reach = reachOf(places);
  return ({ from, to }) => reach((start) => start <= from) >= to;
}

/** Whether a place has a character in common with one of these places. */
export function placesTouching(places: readonly Place[]): (place: Place) => boolean {
  const reach = reachOf(places);
  return ({ from, to }) => reach((start) => start < to) > from;
}
