// The ways a reader may read a line that is written past a word list: letters of another alphabet or
// with marks nobody writes ("frее", "bést"), signs in the place of letters ("$hit"), letters written
// twice or more ("beesst"), words of a chat ("are u"), and words pulled apart or pushed together
// ("f r e e", "guaran-teed", "BestRoofer"). `disguiseFinder` looks for words in the line as it is
// written and in each of these readings. Every reading keeps the places of the line as given, and the
// work grows with its length alone.
import lookalikes from './data/lookalikes.json' with { type: 'json' };
import smallWords from './data/small-words.json' with { type: 'json' };
import {
  bordersOf,
  type FoldedLine,
  foldLine,
  IS_CAPITAL,
  type Kinds,
  kindsOf,
  LineBuilder,
  listFinder,
  type Place,
  placesOf,
  placesTouching,
  rememberedAt,
  type WordList,
} from './match.ts';

const LETTERS = new Map(Object.entries(lookalikes.letters));
const codeOf = (char: string): number => char.charCodeAt(0);
const SIGNS = new Map(
  Object.entries(lookalikes.signs).map(([sign, letters]) => [codeOf(sign), letters]),
);
const PICTURES = new Map(Object.entries(lookalikes.pictures));

const isLetterCode = (unit: number): boolean => unit >= 0x61 && unit <= 0x7a;
/** The second unit of a pair. */
const isSecondCode = (unit: number): boolean => (unit & 0xfc00) === 0xdc00;
const isDigitCode = (unit: number): boolean => unit >= 0x30 && unit <= 0x39;
const MARKS = /\p{M}/gu;

/** The line as it may be read too, and the least letters a word found there has. */
interface OtherReading {
  line: FoldedLine;
  least: number;
}

/** The UTF-16 units of a text. */
function unitsOf(text: string): Uint16Array {
  const units = new Uint16Array(text.length);
  for (let at = 0; at < text.length; at++) units[at] = text.charCodeAt(at);
  return units;
}

// Plain letters

/** The plain letters a character is read as, "" for a mark alone, itself when it is no letter. */
const plainLetters = rememberedAt((char) => {
  if (char < '\x80') return char;
  const picture = PICTURES.get(char);
  if (picture !== undefined) return ` ${picture} `;
  return Array.from(char.normalize('NFD').replace(MARKS, ''), (one) => LETTERS.get(one) ?? one)
    .join('')
    .normalize('NFC');
});

/** The pictures of a line that are read as words: a line of "🆓" alone would be six times as long. */
const MOST_PICTURES = 10_000;

/** Whether every character of a text is read as itself. */
function isPlain(text: string): boolean {
  for (let unit = 0; unit < text.length; unit++) {
    if (text.charCodeAt(unit) < 0x80) continue;
    const codePoint = text.codePointAt(unit) as number;
    if (codePoint > 0xffff) unit += 1;
    if (plainLetters(codePoint) !== String.fromCodePoint(codePoint)) return false;
  }
  return true;
}

/** A compared line in plain letters: without accents, with look-alikes as the letters they show. */
export function lettersOf(line: FoldedLine): FoldedLine {
  const { text, from, to } = line;
  if (isPlain(text)) return line;
  const builder = new LineBuilder(text.length);
  let pictures = 0;
  for (let unit = 0; unit < text.length; ) {
    const codePoint = text.codePointAt(unit) as number;
    let plain = plainLetters(codePoint);
    if (plain[0] === ' ' && plain.length > 1 && ++pictures > MOST_PICTURES) plain = ' ';
    builder.add(plain, from[unit] as number, to[unit] as number);
    unit += codePoint > 0xffff ? 2 : 1;
  }
  return builder.line();
}

// Signs and digits for letters

/** A letter and a sign or digit side by side. */
const SIGN = /[a-z][0-9$€£¢¥@!|§®©]|[0-9$€£¢¥@!|§®©][a-z]/;
const NOT_LAST = new Set([...'!|®©'].map(codeOf));
const MONEY_SIGNS = new Set([...'$€£¢¥'].map(codeOf));
/** Letters, digits and signs in one word. */
const WITH_SIGNS = /[a-z0-9$€£¢¥@!|§®©]+/g;

/**
 * The line with letters for the signs and digits in a word: "$hit", "g00gle". "1", "!" and "|" stand
 * for an "i" and for an "l", so there are two readings. None when no word has such a sign.
 */
function signReadings(line: FoldedLine): OtherReading[] {
  const { text, from, to } = line;
  if (!SIGN.test(text)) return [];
  /** The text with the first letter of each sign, and with the second one where it has two. */
  let first: Uint16Array | undefined;
  let second: Uint16Array | undefined;
  for (const { from: index, to: end } of placesOf(text, WITH_SIGNS)) {
    let letterCount = 0;
    let digitCount = 0;
    for (let unit = index; unit < end; unit++) {
      const code = text.charCodeAt(unit);
      if (isLetterCode(code)) letterCount += 1;
      else if (isDigitCode(code)) digitCount += 1;
    }
    // "T17" and "F8" are names of things.
    if (letterCount <= digitCount || letterCount === end - index) continue;
    for (let unit = index; unit < end; unit++) {
      const sign = text.charCodeAt(unit);
      if (isLetterCode(sign)) continue;
      const letter = SIGNS.get(sign);
      if (letter === undefined) continue;
      // An amount stays one: "$49", "US$49".
      if (digitCount > 0 && MONEY_SIGNS.has(sign)) continue;
      // The mark at the end of a sentence is one: "Book now!", and so is that of a name.
      if (NOT_LAST.has(sign) && (unit + 1 === end || !isLetterCode(text.charCodeAt(unit + 1)))) {
        continue;
      }
      first ??= unitsOf(text);
      if (letter.length > 1) second ??= first.slice();
      first[unit] = letter.charCodeAt(0);
      if (second !== undefined) second[unit] = letter.charCodeAt(letter.length > 1 ? 1 : 0);
    }
  }
  // A letter stands in the place of each sign, so the places stay as they are.
  return [first, second]
    .filter((units) => units !== undefined)
    .map((units) => ({ line: { from, to, ...bordersOf(units) }, least: 1 }));
}

// Letters written twice or drawn out

const DOUBLED = /([a-z])\1/;
const DRAWN_OUT = /([a-z])\1\1/;
/** Words that would be another one with one letter less: "cerro" is no "cero". */
const NOT_DOUBLED = new Set(smallWords.notDoubled);

/** A run of one letter as `kept` of it: "beesst" as "best", "freeee" as "free". */
function shortened(line: FoldedLine, kept: 1 | 2): FoldedLine {
  const { text, from, to } = line;
  const builder = new LineBuilder(text.length);
  for (let start = 0; start < text.length; ) {
    const code = text.charCodeAt(start);
    let end = start + 1;
    while (end < text.length && text.charCodeAt(end) === code) end++;
    const last = end - start > kept && isLetterCode(code) ? start + kept : end;
    for (let unit = start; unit < last; unit++) {
      // The last one kept stands for the rest of the run.
      const until = unit === last - 1 ? end - 1 : unit;
      builder.addUnit(code, from[unit] as number, to[until] as number);
    }
    start = end;
  }
  return builder.line();
}

/** Two of a letter are ordinary, so a word found without the second has four letters: not "teen". */
function shortReadings(line: FoldedLine): OtherReading[] {
  if (!DOUBLED.test(line.text)) return [];
  const isDrawnOut = DRAWN_OUT.test(line.text);
  const once = { line: shortened(line, 1), least: isDrawnOut ? 3 : 4 };
  return isDrawnOut ? [once, { line: shortened(line, 2), least: 3 }] : [once];
}

// Words as they are typed in a chat

const CHAT = new Map(Object.entries(lookalikes.chat));
const CHAT_WORD = /(?<![a-z0-9'])(?:youre|ur|u|r)(?![a-z0-9'])/g;

/** "r u" as "are you", "ur" as "your". None without such a word. */
function chatReadings(line: FoldedLine): OtherReading[] {
  const { text, from, to } = line;
  const words = placesOf(text, CHAT_WORD);
  if (words.length === 0) return [];
  const builder = new LineBuilder(text.length);
  let unit = 0;
  const copyTo = (end: number) => {
    for (; unit < end; unit++) {
      builder.addUnit(text.charCodeAt(unit), from[unit] as number, to[unit] as number);
    }
  };
  for (const word of words) {
    copyTo(word.from);
    const whole = CHAT.get(text.slice(word.from, word.to)) as string;
    builder.add(whole, from[word.from] as number, to[word.to - 1] as number);
    unit = word.to;
  }
  copyTo(text.length);
  return [{ line: builder.line(), least: 1 }];
}

// Words pulled apart and pushed together

/** A line without what stands between its words; a word may begin and end wherever one did. */
interface Joined {
  line: FoldedLine;
  /** How many seams there are up to a unit, all of them and those no word goes across. */
  seams: Int32Array;
  hardSeams: Int32Array;
  /** 1 where a word begins at a unit only by its capital or digit, as the "R" of "BestRoofer". */
  isInner: Uint8Array;
  /** 1 where what begins at a unit is the ending behind an apostrophe, as the "s" of "it's". */
  isEnding: Uint8Array;
}

/** The ending of "he'll" and "we're": without the apostrophe they would be other words. */
const ENDING = /(?:s|t|d|m|ll|re|ve)(?![a-z0-9])/y;
/** The most signs between two parts of a word: "free  -  dom". */
const LONGEST_GAP = 4;

/** The end of a sentence, or a break in it. */
const BREAK = /[.,:;!?…]["')]?\s/;

const NO_SEAM = 0;
const SOFT = 1;
const HARD = 2;

/** Whether the ending of a word begins at `unit`, with its apostrophe behind the character at `last`. */
function isEndingAt(text: string, last: number, unit: number): boolean {
  if (unit !== last + 2 || text[last + 1] !== "'") return false;
  ENDING.lastIndex = unit;
  return ENDING.test(text);
}

/** What lies between the character at `last` and the next one, at `unit`, of a compared text. */
function gapBetween(text: string, last: number, unit: number): typeof SOFT | typeof HARD {
  const gap = unit - last - 1;
  if (gap === 1 && text[last + 1] === ' ') return SOFT;
  if (gap > LONGEST_GAP) return HARD;
  const between = text.slice(last + 1, unit);
  return BREAK.test(between) || isEndingAt(text, last, unit) ? HARD : SOFT;
}

/** `given` is of the line as given: its capitals say where a word begins ("BestRoofer"). */
function joinedOf(line: FoldedLine, given: Kinds): Joined {
  const { text, from, to, wordAfter } = line;
  const isOfCapital = IS_CAPITAL;
  const hasCapital = (given.all & isOfCapital) !== 0;
  const capital = (unit: number): boolean =>
    unit < text.length && ((given.at[from[unit] as number] as number) & isOfCapital) !== 0;
  const letter = (unit: number): boolean =>
    unit < text.length && isLetterCode(text.charCodeAt(unit));
  /** Whether the unit looked at is of a capital, the one before it, and the one before that. */
  let isCapital = false;
  let wasCapital = false;
  let wasBefore = false;
  /** Whether a word begins at `unit` though nothing stands before it: "BestRoofer", "no1". */
  const isBorder = (unit: number): boolean => {
    if (isDigitCode(text.charCodeAt(unit)) !== isDigitCode(text.charCodeAt(unit - 1))) return true;
    if (isCapital) {
      // The last capital of a run begins the next word: "FREEQuote".
      return !wasCapital || (letter(unit + 1) && !capital(unit + 1));
    }
    // Or the word ends with the run: "FREEquote".
    return wasCapital && wasBefore && letter(unit);
  };

  const units = new Uint16Array(text.length);
  const places = { from: new Int32Array(text.length), to: new Int32Array(text.length) };
  const seams = new Int32Array(text.length);
  const hardSeams = new Int32Array(text.length);
  const isInner = new Uint8Array(text.length);
  const isEnding = new Uint8Array(text.length);
  let size = 0;
  let seamCount = 0;
  let hardCount = 0;
  let last = -1;
  for (let unit = 0; unit < text.length; unit++) {
    if (hasCapital) {
      wasBefore = wasCapital;
      wasCapital = isCapital;
      isCapital = capital(unit);
    }
    const isHalf = isSecondCode(text.charCodeAt(unit));
    if (wordAfter[unit] !== 1 && !(isHalf && last === unit - 1)) continue;
    let kind = NO_SEAM;
    if (last >= 0 && !isHalf) {
      if (unit > last + 1) kind = gapBetween(text, last, unit);
      else if (isBorder(unit)) kind = SOFT;
    }
    units[size] = text.charCodeAt(unit);
    places.from[size] = from[unit] as number;
    places.to[size] = to[unit] as number;
    if (kind !== NO_SEAM) {
      seamCount += 1;
      if (unit === last + 1) isInner[size] = 1;
      if (kind === HARD) {
        hardCount += 1;
        if (isEndingAt(text, last, unit)) isEnding[size] = 1;
      }
    }
    seams[size] = seamCount;
    hardSeams[size] = hardCount;
    size += 1;
    last = unit;
  }
  const borders = bordersOf(units.subarray(0, size));
  for (let unit = 0; unit < size; unit++) {
    if (seams[unit] === (unit === 0 ? 0 : seams[unit - 1])) continue;
    borders.wordBefore[unit] = 0;
    borders.wordAfter[unit] = 0;
  }
  return { line: { ...places, ...borders }, seams, hardSeams, isInner, isEnding };
}

/** The least letters of a word that is pulled apart, of one between capitals, and of a phrase. */
const SHORTEST = { apart: 4, whole: 3, phrase: 3 } as const;

const NOT_APART = new Set(smallWords.notApart);

/** "put in" is no "Putin", nor "next door" a "Nextdoor": two words that only happen to make one. */
function isOrdinary(joined: Joined, start: number, end: number): boolean {
  const cuts = seamsIn(joined, start, end);
  const [cut] = cuts;
  if (cut === undefined || cuts.length > 1) return false;
  const { text } = joined.line;
  return NOT_APART.has(`${text.slice(start, cut)} ${text.slice(cut, end)}`);
}

function seamsIn({ seams }: Joined, start: number, end: number): number[] {
  const cuts: number[] = [];
  for (let unit = start + 1; unit < end; unit++) {
    if (seams[unit] !== seams[unit - 1]) cuts.push(unit);
  }
  return cuts;
}

/** Whether what was found in a joined line is a word there, and not the ends of two others. */
function isWordOf(
  joined: Joined,
  start: number,
  end: number,
  /** For a phrase, where its own words begin; it may have more than one spelling. */
  phrases: readonly number[][] | undefined,
  glued: number,
): boolean {
  const { seams, hardSeams } = joined;
  const inside = (counts: Int32Array) => (counts[end - 1] as number) - (counts[start] as number);
  const length = end - start;
  const apart = inside(seams);
  // "t o p", "f, r, e, e": single letters say it by themselves.
  if (apart === length - 1 && length >= SHORTEST.whole) return true;
  // The ending of a word before it: "it's even" is no "seven".
  if (joined.isEnding[start] === 1) return false;
  if (inside(hardSeams) > 0 || isOrdinary(joined, start, end)) return false;
  if (phrases !== undefined) {
    // "no-cost" and "NoCost", or "moneyback", but not "a shell" for "as hell", nor "measured" for
    // "Measure D".
    if (apart === 0) {
      return (
        length >= glued &&
        phrases.some((own) =>
          [...own, length].every((offset, at) => offset - (own[at - 1] ?? 0) > 1),
        )
      );
    }
    const cuts = new Set(seamsIn(joined, start, end));
    return (
      length >= SHORTEST.phrase &&
      phrases.some((own) => own.every((offset) => cuts.has(start + offset)))
    );
  }
  // A word with a sign or space on both sides was found in the line itself.
  if (apart === 0) {
    return length >= SHORTEST.whole && (joined.isInner[start] === 1 || joined.isInner[end] === 1);
  }
  return length >= SHORTEST.apart;
}

const isPhrase = (word: string): boolean => /[^\p{L}\p{N}\p{M}]/u.test(word.trim());
/** Where the words of a phrase begin once nothing stands between them. */
function cutsOf(phrase: string): number[] {
  const [first = '', ...rest] = lettersOf(foldLine(phrase.trim())).text.split(/[^\p{L}\p{N}]+/u);
  let offset = first.length;
  return rest.map((word) => {
    const cut = offset;
    offset += word.length;
    return cut;
  });
}
/** "" for a word with a sign that makes it what it is, "#1" or "diabetes?": it is not looked for. */
function withoutSigns(word: string): string {
  const { text } = lettersOf(foldLine(word));
  return /[^\p{L}\p{N} '&-]/u.test(text) ? '' : text.replace(/[^\p{L}\p{N}]/gu, '');
}

// All readings

const TWO_LETTERS = /[a-z][^a-z]{0,4}[a-z]/;

/** What is asked of a line, once for all who look for words in it. */
export interface ReadLine {
  text: string;
  /** The kinds of the line as given. */
  kinds: Kinds;
  folded: FoldedLine;
  letters: FoldedLine;
  others: readonly OtherReading[];
  joined: Joined | undefined;
}

export function readLine(text: string): ReadLine {
  const kinds = kindsOf(text);
  const folded = foldLine(text);
  const letters = lettersOf(folded);
  // Without two letters no word can be written in another way.
  if (!TWO_LETTERS.test(letters.text)) {
    return { text, kinds, folded, letters, others: [], joined: undefined };
  }
  return {
    text,
    kinds,
    folded,
    letters,
    others: [...signReadings(letters), ...shortReadings(letters), ...chatReadings(letters)],
    joined: joinedOf(letters, kinds),
  };
}

const NO_LINE = foldLine('');

/** The end of a line and the beginning of the next one, read as one word only. */
export function readAcross(before: string, after: string): ReadLine {
  const text = `${before} ${after}`;
  const kinds = kindsOf(text);
  const folded = foldLine(text);
  const joined = joinedOf(lettersOf(folded), kinds);
  return { text, kinds, folded, letters: NO_LINE, others: [], joined };
}

const isNotDoubled = (text: string, { from, to }: Place): boolean =>
  to - from < 8 && NOT_DOUBLED.has(text.slice(from, to).toLowerCase());

export interface FoundWord extends Place {
  list: number;
}

const wordIn = ({ from, to }: FoldedLine, list: number, start: number, end: number): FoundWord => ({
  list,
  from: from[start] as number,
  to: to[end - 1] as number,
});

/**
 * Finds the words of all lists in a line and in its other readings. `groups` names the lists that say
 * the same of a line: what another reading finds is left out where one of the group was found. `glued`
 * is the least letters of a phrase written as one word: "man aged" is not in "managed".
 */
export function disguiseFinder(
  lists: readonly WordList[],
  groups: readonly string[] = lists.map(() => ''),
  glued = 8,
): (line: ReadLine, isAsked?: (list: number) => boolean) => FoundWord[] {
  if (lists.every(({ words }) => words.length === 0)) return () => [];
  // A word with an accent is found in the line without one, and the other way round.
  const asLetters = listFinder(lists, (word) => lettersOf(foldLine(word)).text);
  // First the words, then the phrases, so that a list of the finder says which it is.
  const parts = [false, true].flatMap((phrases) =>
    lists.map(({ words, match }) => ({
      words: words.filter((word) => isPhrase(word) === phrases),
      match,
    })),
  );
  const asJoined = listFinder(parts, withoutSigns);
  const cuts = new Map<string, number[][]>();
  for (const word of lists.flatMap(({ words }) => words.filter(isPhrase))) {
    const glued = withoutSigns(word);
    const known = cuts.get(glued);
    if (known === undefined) cuts.set(glued, [cutsOf(word)]);
    else known.push(cutsOf(word));
  }

  return ({ text, letters, others, joined }, isAsked = () => true) => {
    const found: FoundWord[] = [];
    const add = (words: FoundWord[]) => {
      if (words.length === 0) return;
      const byGroup = new Map<string, FoundWord[]>();
      for (const word of words) {
        const group = groups[word.list] as string;
        const same = byGroup.get(group);
        if (same === undefined) byGroup.set(group, [word]);
        else same.push(word);
      }
      for (const [group, same] of byGroup) {
        const isKnown = placesTouching(found.filter(({ list }) => groups[list] === group));
        for (const word of same) {
          if (isKnown(word) || isNotDoubled(text, word)) continue;
          found.push(word);
        }
      }
    };
    const search = (line: FoldedLine, least: number) => {
      const words: FoundWord[] = [];
      for (const { list, start, end } of asLetters(line)) {
        if (end - start >= least && isAsked(list)) words.push(wordIn(line, list, start, end));
      }
      add(words);
    };
    search(letters, 1);
    for (const { line, least } of others) search(line, least);
    if (joined === undefined) return found;
    const words: FoundWord[] = [];
    for (const { list: part, start, end } of asJoined(joined.line)) {
      const list = part % lists.length;
      if (!isAsked(list)) continue;
      const phrases =
        part >= lists.length ? cuts.get(joined.line.text.slice(start, end)) : undefined;
      if (isWordOf(joined, start, end, phrases, glued)) {
        words.push(wordIn(joined.line, list, start, end));
      }
    }
    add(words);
    return found;
  };
}
