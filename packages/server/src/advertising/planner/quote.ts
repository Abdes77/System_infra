// Does a quotation prove that the business serves a place (Q41.1406; "Quotes" of
// autobuild/steps/TADA-brief-rules.md)? Pure. In doubt it does not: a place that is not taken costs
// less than an advertisement where nobody asked.
import { comparable } from '@erp/knowledge';
import { isHidden } from './proven.ts';
import {
  type Hits,
  isQuestion,
  LINE_BREAK,
  NUMBER_CUES,
  numbersIn,
  passagesOf,
  type ReadSentence,
  scanner,
  setOf,
  type Text,
} from './sentences.ts';
import phrases from './words/phrases.json' with { type: 'json' };
import places from './words/places.json' with { type: 'json' };

export interface QuotedPlace {
  region: string | null;
  city: string | null;
  postalCode: string | null;
}

const LONGEST = 200;
const scan = scanner({
  exclusions: places.exclusions,
  others: phrases.others,
  serves: places.serves,
  contrast: places.contrast,
});
type Found = Hits<'exclusions' | 'others' | 'serves' | 'contrast'>;
const excludes = ({ exclusions, others }: Found) => exclusions.length + others.length > 0;

const OPENERS = new Set(places.openers.words.map(comparable));
/** What a list of places may hold beside names and numbers. */
const IN_LIST = new Set([...OPENERS, ...places.served.words.map(comparable)]);
/** Small words in the middle of a name: "San Juan del Río", "University of Miami". */
const INSIDE = new Set([
  'of',
  'de',
  'del',
  'de la',
  'de los',
  'de las',
  'upon',
  'on the',
  'by the',
  'under',
]);
/** "All of Florida", "Todo Tampa": no part of the name. */
const WHOLE = setOf('all todo toda');
const LINKS = setOf('and or y o');
/** Behind a postal code; another word in small letters counts something: "33602 customers". */
const BEHIND_CODE = setOf(
  'and or y o but pero in en area areas zip only since every daily too tambien desde cada zona',
);

/** A word behind this is a neighbour: blanks, hyphens, apostrophes, full stops, or a tight dash or stroke. */
const isBeside = (gap: string) => /^(?:[\s.'’\u2010\u2011-]*|[/\u2012-\u2015\u2212_])$/.test(gap);
const isBlank = (gap: string) => /^\s+$/.test(gap);
/** Behind a number these end nothing: "33602+ customers", "33602 (happy) customers". */
const COUNTS_ON = /^[\s+('’\u2010-\u2015\u2212-]*$/;
/** Between a city and its region or postal code. */
const isTogether = (gap: string) => /^[\s,()[\]]*$/.test(gap);

interface Place {
  first: number;
  /** The word behind the last. */
  end: number;
}

/** What stands between a word and the one before it. */
const gapAt = ({ raw, words }: Text, at: number) =>
  raw.slice(words[at - 1]?.to ?? 0, words[at]?.from ?? raw.length);

/** Where the name stands; "Oakland, Park" are two places, not the city "Oakland Park". */
function standsAt(text: Text, name: string): Place[] {
  const { words } = text;
  const parts = comparable(name).split(' ');
  const inOne = (at: number) => name.includes(',') || isBeside(gapAt(text, at));
  const found: Place[] = [];
  for (let first = 0; first < words.length; first += 1) {
    if (words[first]?.text !== parts[0]) continue;
    const isWhole = parts.every(
      (part, i) => i === 0 || (words[first + i]?.text === part && inOne(first + i)),
    );
    if (isWhole) found.push({ first, end: first + parts.length });
  }
  return found;
}

/**
 * A name in letters starts and ends with a capital; one of two letters ("IN", "OR") is all capitals.
 * Where every letter is one, "SERVICE IN MIAMI" names no Indiana, but "GARY, IN" does.
 */
function writtenIn({ raw, words }: Text): (place: Place) => boolean {
  const isLoud = !/\p{Ll}/u.test(raw);
  return ({ first, end }) =>
    [words[first], words[end - 1]].every((word) => {
      if (!word || /^\p{N}/u.test(word.text)) return !!word;
      if (end - first > 1 || !/^\p{L}{2}$/u.test(raw.slice(word.from, word.to)))
        return word.capital;
      const isWord = OPENERS.has(word.text) && isLoud;
      return (
        word.code && (!isWord || /,\s*$/.test(raw.slice(Math.max(0, word.from - 5), word.from)))
      );
    });
}

/** Does the name go on beside it? `others` are the names of the same place next to this one. */
function isLonger(text: Text, { first, end }: Place, others: readonly Place[]): boolean {
  const { words } = text;
  const isOther = (at: number) => others.some((other) => at >= other.first && at < other.end);
  /** A word with a capital that is part of a name. */
  const names = (at: number) =>
    !!words[at]?.capital && !OPENERS.has(words[at]?.text ?? '') && !isOther(at);
  /** The same before the name, where "All of" and "Todo" are no part of it. */
  const opens = (at: number) => names(at) && !WHOLE.has(words[at]?.text ?? '');
  if (opens(first - 1) && isBeside(gapAt(text, first))) return true;
  if (names(end) && isBeside(gapAt(text, end))) return true;
  for (const size of [1, 2]) {
    // "University of Miami", but not "All of Florida".
    const before = words.slice(Math.max(0, first - size), first).map((word) => word.text);
    const isInside = (from: number, small: readonly string[]) =>
      small.length === size &&
      INSIDE.has(small.join(' ')) &&
      [...Array(size + 1).keys()].every((i) => isBlank(gapAt(text, from + i)));
    const start = first - size - 1;
    if (start >= 0 && isInside(first - size, before)) {
      if (opens(start)) return true;
    }
    const behind = words.slice(end, end + size).map((word) => word.text);
    if (names(end + size) && isInside(end, behind)) return true;
  }
  return false;
}

/** Is the number a postal code here, and no price, amount or number of a licence? */
function isCode(text: Text, { first, end }: Place, prices: ReadonlySet<number>): boolean {
  const { raw, words } = text;
  const [start, last, next] = [words[first], words[end - 1], words[end]];
  if (!start || !last || prices.has(first)) return false;
  const [one, two] = [words[first - 1]?.text ?? '', words[first - 2]?.text ?? ''];
  if (
    NUMBER_CUES.has(one) ||
    (['no', 'number', 'numero', 'num'].includes(one) && NUMBER_CUES.has(two))
  )
    return false;
  if (/^[-\u2010-\u2015.,]\p{N}/u.test(raw.slice(last.to, last.to + 2))) return false;
  if (/\p{N}[-\u2010-\u2015.]$/u.test(raw.slice(Math.max(0, start.from - 2), start.from)))
    return false;
  if (!next || next.capital || /^\p{N}/u.test(next.text)) return true;
  return BEHIND_CODE.has(next.text) || !COUNTS_ON.test(gapAt(text, end));
}

/** The words of the numbers that are a price or a percentage. */
function amountsIn({ raw, words }: Text): ReadonlySet<number> {
  const amounts = numbersIn(raw).filter((n) => n.kind !== 'plain');
  const found = new Set<number>();
  let next = 0;
  words.forEach(({ from, to }, at) => {
    while (next < amounts.length && (amounts[next]?.to ?? 0) <= from) next += 1;
    if ((amounts[next]?.from ?? to) < to) found.add(at);
  });
  return found;
}

const over = (names: readonly Place[]): Place => ({
  first: Math.min(...names.map((one) => one.first)),
  end: Math.max(...names.map((one) => one.end)),
});

/** The pieces of the sentence that name the place, its city, region and postal code together. */
function spotsOf(text: Text, { region, city, postalCode }: QuotedPlace): Place[] {
  const { words } = text;
  const isWritten = writtenIn(text);
  const spotsAt = (name: string | null) =>
    name === null ? [] : standsAt(text, name).filter(isWritten);
  const [regions, cities, numbers] = [spotsAt(region), spotsAt(city), spotsAt(postalCode)];
  if (region !== null && regions.length === 0) return [];
  if (city !== null && cities.length === 0) return [];
  const amounts = numbers.length > 0 ? amountsIn(text) : new Set<number>();
  const codes = numbers.filter((spot) => isCode(text, spot, amounts));
  if (region === null && city === null) return codes;
  if (postalCode !== null && codes.length === 0) return [];

  const regionAt = new Map(regions.map((spot) => [spot.first, spot]));
  const codeAt = new Map(codes.map((spot) => [spot.first, spot]));
  const codeBefore = new Map(codes.map((spot) => [spot.end, spot]));
  /** "Tampa, FL", "Tampa (FL)", "Tampa 33602, FL": directly behind the city or its postal codes. */
  const regionBehind = (end: number) => {
    for (let at = end; isTogether(gapAt(text, at)); at += 1) {
      const spot = regionAt.get(at);
      if (spot || !/^\p{N}+$/u.test(words[at]?.text ?? '')) return spot;
    }
    return undefined;
  };
  /** The postal code behind this place, with nothing but other codes and the region between. */
  const codeBehind = (end: number) => {
    let step = end;
    while (step < words.length && /^[\s,:()[\]/&-]*$/.test(gapAt(text, step))) {
      const code = codeAt.get(step);
      if (code) return code;
      const word = words[step]?.text ?? '';
      const beside = city === null ? undefined : regionAt.get(step);
      if (beside) step = beside.end;
      else if (/^\p{N}+$/u.test(word) || LINKS.has(word)) step += 1;
      else return undefined;
    }
    return undefined;
  };
  /** The names together, when each of them is the whole name. */
  const wholeOf = (names: readonly Place[], code: Place | undefined): Place[] => {
    const all = code ? [...names, code] : names;
    const isCut = names.some((one) =>
      isLonger(
        text,
        one,
        all.filter((other) => other !== one),
      ),
    );
    return isCut ? [] : [over(all)];
  };

  if (city === null) {
    return regions.flatMap((spot) => {
      if (postalCode !== null) {
        const before = isTogether(gapAt(text, spot.first)) ? codeBefore.get(spot.first) : undefined;
        const code = before ?? codeBehind(spot.end);
        return code ? wholeOf([spot], code) : [];
      }
      // "Boise, Idaho" and "Boise 83702, Idaho" serve Boise.
      let first = spot.first;
      while (/^\p{N}/u.test(words[first - 1]?.text ?? '')) first -= 1;
      const isOfCity = !!words[first - 1]?.capital && /^\s*[,([]\s*$/.test(gapAt(text, first));
      return isOfCity || (first < spot.first && !!words[first - 1]?.capital)
        ? []
        : wholeOf([spot], undefined);
    });
  }
  const isSame = region !== null && comparable(region) === comparable(city);
  return cities.flatMap((spot) => {
    const code = postalCode === null ? undefined : codeBehind(spot.end);
    if (postalCode !== null && !code) return [];
    if (region === null) return wholeOf([spot], code);
    const beside = regionBehind(spot.end) ?? (code ? regionBehind(code.end) : undefined);
    if (beside) return wholeOf([spot, beside], code);
    return isSame ? wholeOf([spot], code) : [];
  });
}

/** Does the sentence say of a place in the quotation that it is served, and exclude it nowhere? */
function provesIn(
  { words: text }: ReadSentence,
  { exclusions, contrast, serves }: Found,
  isBare: boolean,
  quote: string,
  place: QuotedPlace,
): boolean {
  const { raw, words } = text;
  // "Tampa but not Miami" keeps Tampa; "all of Florida but not Orlando" does not keep Florida.
  const cities = place.city !== null || place.postalCode !== null;
  const apart = cities
    ? contrast.filter(({ end }) => words[end]?.capital && isBlank(gapAt(text, end)))
    : [];
  /** Every name has to stand before this word. */
  let limit = words.length;
  let next = 0;
  for (const { first, end } of exclusions) {
    while (next < apart.length && (apart[next]?.end ?? 0) < end) next += 1;
    const pair = apart[next];
    if (!pair || pair.first > first) return false;
    limit = Math.min(limit, pair.first);
  }
  const served = isBare ? 0 : Math.min(...serves.map(({ end }) => end));
  const spots = spotsOf(text, place)
    .filter(({ first, end }) => first >= served && end <= limit)
    .sort((a, b) => a.first - b.first);

  // The last place where the quotation begins before a name is the one that reaches farthest.
  let at = -1;
  return spots.some(({ first, end }) => {
    const [from, to] = [words[first]?.from ?? 0, words[end - 1]?.to ?? raw.length];
    for (;;) {
      const later = raw.indexOf(quote, at + 1);
      if (later < 0 || later > from) break;
      at = later;
    }
    return at >= 0 && at + quote.length >= to;
  });
}

/** Capitalised words, numbers and what may stand between them, nothing else: "Tampa and Brandon". */
const isBareList = ({ words }: Text) =>
  words.every(({ capital, text }) => capital || /^\p{N}/u.test(text) || IN_LIST.has(text));

/**
 * Is there one place of the content where the quotation stands inside a sentence that says the whole
 * place is served, and nobody excludes it? The caller gives the whole fact, title included.
 */
export function quoteHolds(
  fact: { title: string; content: string },
  quote: string,
  place: QuotedPlace,
): boolean {
  const { title, content } = fact;
  const names = [place.region, place.city, place.postalCode].filter((name) => name !== null);
  if (quote.trim() === '' || quote.length > LONGEST || isHidden(quote)) return false;
  if (names.length === 0 || names.some((name) => comparable(name) === '')) return false;
  const lastAt = content.lastIndexOf(quote);
  if (lastAt < 0 || isHidden(title) || excludes(scan(passagesOf(fact).title.text))) return false;
  const isAnyHidden = isHidden(content);

  // What stands above a sentence, worked out on the way down.
  /** By the lines that head those below them. */
  let isHeadOut = false;
  /** By every sentence: a bare list says nothing of its own. */
  let isAboveOut = false;
  let line = { isOut: false, serves: false };
  const { sentences } = passagesOf(fact).content;
  for (const [at, sentence] of sentences.entries()) {
    const { from, words } = sentence;
    if (from > lastAt) break;
    const isLineStart = LINE_BREAK.test(content.slice(sentences[at - 1]?.to ?? from, from));
    if (isLineStart) {
      const heads = !/[.!?。！？]$/.test(sentences[at - 1]?.words.raw ?? '');
      if (heads && line.isOut) isHeadOut = true;
      else if (heads && line.serves) isHeadOut = false;
      line = { isOut: false, serves: false };
    }
    const hits = scan(words);
    const isUnread = isAnyHidden && isHidden(words.raw);
    const isOut = isUnread || excludes(hits);
    const serves = hits.serves.length > 0;
    if (words.raw.includes(quote) && !isUnread && hits.others.length === 0) {
      // "Family from Miami, we serve Tampa." lists nothing: it says what is served, and where not.
      const isBare = !serves && isBareList(words);
      const isAbove = isHeadOut || (isBare && isAboveOut);
      if (!isAbove && (isBare || serves) && !isQuestion(words.raw)) {
        if (provesIn(sentence, hits, isBare, quote, place)) return true;
      }
    }
    if (isOut) isAboveOut = true;
    else if (serves) isAboveOut = false;
    line = { isOut: line.isOut || isOut, serves: line.serves || serves };
  }
  return false;
}
