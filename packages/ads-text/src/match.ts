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

/** A line as it is compared. The arrays have an entry for each UTF-16 unit of `text`. */
export interface FoldedLine {
  text: string;
  /** Where the characters behind a unit start and end in the line as given. */
  from: ArrayLike<number>;
  to: ArrayLike<number>;
  /** 1 where a letter, digit or mark ends, or starts, at this offset of `text`. */
  wordBefore: Uint8Array;
  wordAfter: Uint8Array;
  kinds: Kinds;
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

/**
 * What a character is, each looked up once: a pattern for each of them is slow in a long line, and so
 * is a pattern for each question about a line.
 */
export const IS_PUNCTUATION = 1;
export const IS_WORD = 1 << 1;
export const IS_MARK = 1 << 2;
export const IS_SPACE = 1 << 3;
export const IS_CAPITAL = 1 << 4;
export const IS_DIGIT = 1 << 5;
export const IS_LETTER = 1 << 6;
export const IS_NUMBER = 1 << 7;
export const IS_LATIN = 1 << 8;
/** A letter of another script than Latin; and one of those that may be taken for a Latin one. */
export const IS_FOREIGN = 1 << 9;
export const IS_LOOKALIKE = 1 << 10;
/** A sign that says something, as words do: any symbol, and four of the punctuation. */
export const IS_SIGN = 1 << 11;
/** Nothing a reader sees; an emoji by itself. */
export const IS_HIDDEN = 1 << 12;
export const IS_PICTURE = 1 << 13;
/** A character that may belong to the one before or behind it: a mark, a joiner, half of a flag. */
export const IS_JOINED = 1 << 14;
/** The second unit of a pair. It is of the other kinds of its character too. */
export const IS_SECOND = 1 << 15;
const KINDS: readonly [kind: number, pattern: RegExp][] = [
  [IS_PUNCTUATION, /\p{P}/u],
  [IS_WORD, WORD_CHARACTER],
  [IS_MARK, /\p{M}/u],
  [IS_SPACE, /\s/],
  [IS_CAPITAL, /\p{Lu}/u],
  [IS_DIGIT, /\p{Nd}/u],
  [IS_LETTER, /\p{L}/u],
  [IS_NUMBER, /\p{N}/u],
  [IS_LATIN, /\p{Script=Latin}/u],
  [IS_FOREIGN, /(?![\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}])\p{L}/u],
  [
    // Han and the like are no look-alikes, and may stand beside Latin letters.
    IS_LOOKALIKE,
    /(?![\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])\p{L}/u,
  ],
  [IS_SIGN, /[\p{S}%#&@]/u],
  // Cc, Cf, the line and paragraph separators, lone surrogates, and all that shows as nothing, the
  // empty Braille pattern too.
  [IS_HIDDEN, /[\u2800\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}\p{Default_Ignorable_Code_Point}]/u],
  [
    // A pictograph that is only sometimes an emoji (a heart, a telephone) is one here.
    IS_PICTURE,
    /\p{Emoji_Presentation}|\p{Regional_Indicator}|\u20E3|(?![©®™‼⁉])(?=\p{Emoji})\p{Extended_Pictographic}/u,
  ],
  [
    // All but those that surely stand alone.
    IS_JOINED,
    /[\p{Emoji_Modifier}\p{Regional_Indicator}\p{Grapheme_Extend}\p{Default_Ignorable_Code_Point}]|[^\p{ASCII}\p{Script=Latin}\p{P}\p{S}\p{Zs}\p{N}]/u,
  ],
];
const known = new Uint16Array(0x11_0000);

/** The kinds of a character, as a sum of the numbers above. Every one has a kind. */
export function kindOf(codePoint: number): number {
  let kind = known[codePoint] as number;
  if (kind !== 0) return kind;
  const char = String.fromCodePoint(codePoint);
  for (const [one, pattern] of KINDS) if (pattern.test(char)) kind |= one;
  known[codePoint] = kind;
  return kind;
}

/**
 * What each unit of a text is, found once for all who ask: a look at an array is far quicker than a
 * pattern, and most questions about a line end at `all`, the kinds that it has at all.
 */
export interface Kinds {
  at: Uint16Array;
  all: number;
}
export function kindsOf(text: string): Kinds {
  const at = new Uint16Array(text.length);
  let all = 0;
  for (let unit = 0; unit < text.length; unit++) {
    const codePoint = text.codePointAt(unit) as number;
    const kind = kindOf(codePoint);
    all |= kind;
    at[unit] = kind;
    if (codePoint > 0xffff) at[++unit] = kind | IS_SECOND;
  }
  return { at, all };
}

/** All kinds of a part of a text. */
export function kindsBetween({ at }: Kinds, from: number, to: number): number {
  let all = 0;
  for (let unit = from; unit < to; unit++) all |= at[unit] as number;
  return all & ~IS_SECOND;
}

/** The place of each character of some kinds. */
export function charactersOf({ at, all }: Kinds, kind: number): Place[] {
  const places: Place[] = [];
  if ((all & kind) === 0) return places;
  for (let from = 0; from < at.length; from++) {
    const one = at[from] as number;
    if ((one & kind) === 0 || (one & IS_SECOND) !== 0) continue;
    places.push({ from, to: from + (((at[from + 1] ?? 0) & IS_SECOND) === 0 ? 1 : 2) });
  }
  return places;
}

/** The places of the characters of some kinds, side by side ones as one: `/[\p{L}\p{M}]+/gu`. */
export function runsOf({ at, all }: Kinds, kind: number): Place[] {
  const places: Place[] = [];
  if ((all & kind) === 0) return places;
  let from = -1;
  for (let unit = 0; unit < at.length; unit++) {
    if (((at[unit] as number) & kind) !== 0) {
      if (from < 0) from = unit;
    } else if (from >= 0) {
      places.push({ from, to: unit });
      from = -1;
    }
  }
  if (from >= 0) places.push({ from, to: at.length });
  return places;
}

const has = (text: string, offset: number, kind: number): boolean =>
  offset >= 0 && offset < text.length && (kindOf(text.codePointAt(offset) as number) & kind) !== 0;
export const isSpaceAt = (text: string, offset: number): boolean => has(text, offset, IS_SPACE);
/** Whether the character at an offset is a capital letter; not past the end. */
export const isCapitalAt = (text: string, offset: number): boolean =>
  (kindOf(text.codePointAt(offset) ?? 0) & IS_CAPITAL) !== 0;

const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });
/** Where each character as a reader sees it begins, and at last the length of the text. */
export function graphemeStarts(text: string): Int32Array {
  const starts = new Int32Array(text.length + 1);
  let count = 0;
  for (const { index } of graphemes.segment(text)) starts[count++] = index;
  starts[count] = text.length;
  return starts.subarray(0, count + 1);
}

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

/** Not more units at once: they are the arguments of one call. */
const UNITS_AT_ONCE = 8_192;
/** An array of numbers is all that the call needs, whatever its type says. */
const fromUnits = (units: Uint16Array): string =>
  String.fromCharCode.apply(null, units as unknown as number[]);
/** The text of UTF-16 units. A long text put together from its characters takes far longer. */
export function textOf(units: Uint16Array): string {
  let text = '';
  if (units.length <= UNITS_AT_ONCE) return fromUnits(units);
  for (let at = 0; at < units.length; at += UNITS_AT_ONCE) {
    text += fromUnits(units.subarray(at, at + UNITS_AT_ONCE));
  }
  return text;
}

/** Puts a compared text together, unit by unit, with the place each unit comes from. */
export class LineBuilder {
  private size = 0;
  private units: Uint16Array;
  private from: Int32Array;
  private to: Int32Array;

  /** `size` is about how many units there will be. */
  constructor(size: number) {
    this.units = new Uint16Array(size);
    this.from = new Int32Array(size);
    this.to = new Int32Array(size);
  }

  add(part: string, from: number, to: number): void {
    for (let unit = 0; unit < part.length; unit++) this.addUnit(part.charCodeAt(unit), from, to);
  }

  addUnit(unit: number, from: number, to: number): void {
    const { size } = this;
    if (size === this.units.length) this.grow();
    this.units[size] = unit;
    this.from[size] = from;
    this.to[size] = to;
    this.size = size + 1;
  }

  private grow(): void {
    const { units, from, to } = this;
    const room = 2 * units.length + 16;
    this.units = new Uint16Array(room);
    this.from = new Int32Array(room);
    this.to = new Int32Array(room);
    this.units.set(units);
    this.from.set(from);
    this.to.set(to);
  }

  line(): FoldedLine {
    const { units, from, to, size } = this;
    if (size === units.length) return { from, to, ...bordersOf(units) };
    return {
      from: from.subarray(0, size),
      to: to.subarray(0, size),
      ...bordersOf(units.subarray(0, size)),
    };
  }
}

/** A compared text, given as its units, with the borders of its words. */
export function bordersOf(units: Uint16Array): Omit<FoldedLine, 'from' | 'to'> {
  const { length } = units;
  const wordBefore = new Uint8Array(length + 1);
  const wordAfter = new Uint8Array(length + 1);
  const at = new Uint16Array(length);
  let all = 0;
  for (let offset = 0; offset < length; ) {
    let codePoint = units[offset] as number;
    let end = offset + 1;
    if (codePoint >= 0xd800 && codePoint < 0xdc00 && end < length) {
      const second = units[end] as number;
      if (second >= 0xdc00 && second < 0xe000) {
        codePoint = 0x1_0000 + ((codePoint - 0xd800) << 10) + (second - 0xdc00);
        end += 1;
      }
    }
    const kind = kindOf(codePoint);
    all |= kind;
    at[offset] = kind;
    if (end - offset === 2) at[offset + 1] = kind | IS_SECOND;
    if ((kind & IS_WORD) !== 0) {
      wordAfter[offset] = 1;
      wordBefore[end] = 1;
    }
    offset = end;
  }
  return { text: textOf(units), wordBefore, wordAfter, kinds: { at, all } };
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
    if (isSpaceAt(line, at) && !isSpaceAt(line, next)) {
      builder.addUnit(0x20, at, next);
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
const isSecondHalf = (text: string, at: number): boolean => {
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
  // Made once, because most lines are short and there are many lists.
  /** Of each list, where the last word found in the line ends; 0 between two lines. */
  const last = new Int32Array(lists.length);
  /** The lists with a word that begins at a place, and where the longest of each ends. */
  const found = new Int32Array(lists.length);
  const ends = new Int32Array(lists.length);
  return ({ text, wordBefore, wordAfter }) => {
    const hits: Hit[] = [];
    for (let start = 0; start < text.length; start++) {
      if (wordBefore[start] === 1) continue;
      let node = nextNode(root, text.charCodeAt(start));
      if (node === undefined) continue;
      let count = 0;
      for (let at = start + 1; node !== undefined; at++) {
        for (const list of node.lists) {
          if (!isStart[list] && wordAfter[at] === 1) continue;
          let known = 0;
          while (known < count && found[known] !== list) known++;
          found[known] = list;
          ends[known] = at;
          if (known === count) count += 1;
        }
        if (at >= text.length) break;
        node = nextNode(node, text.charCodeAt(at));
      }
      for (let index = 0; index < count; index++) {
        const list = found[index] as number;
        let end = ends[index] as number;
        if (isStart[list] && wordBefore[end] === 1) {
          while (end < text.length && (wordAfter[end] === 1 || isSecondHalf(text, end))) end++;
        }
        if (end <= (last[list] as number)) continue;
        last[list] = end;
        hits.push({ list, start, end });
      }
    }
    for (const { list } of hits) last[list] = 0;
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
  if (places.length === 0) return () => -1;
  const isInOrder = places.every(
    ({ from }, at) => at === 0 || (places[at - 1] as Place).from <= from,
  );
  const sorted = isInOrder ? places : [...places].sort((a, b) => a.from - b.from);
  const starts = new Int32Array(sorted.length);
  const ends = new Int32Array(sorted.length);
  let furthest = 0;
  for (const [at, { from, to }] of sorted.entries()) {
    furthest = Math.max(furthest, to);
    starts[at] = from;
    ends[at] = furthest;
  }
  return (before) => {
    let low = 0;
    let high = starts.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (before(starts[middle] as number)) low = middle + 1;
      else high = middle;
    }
    return low > 0 ? (ends[low - 1] as number) : -1;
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
