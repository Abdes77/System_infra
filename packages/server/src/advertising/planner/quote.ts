// Does a quotation prove that the business serves a place (Q41.1406; "Quotes" of
// autobuild/steps/TADA-brief-rules.md)? Pure. In doubt it does not: a place that is not taken costs
// less than an advertisement where nobody asked.
import { comparable } from '@erp/knowledge';
import { isHidden } from './proven.ts';
import {
  finder,
  holder,
  isHeading,
  isQuestion,
  LINE_BREAK,
  read,
  type Sentence,
  sentencesOf,
  type Text,
} from './sentences.ts';
import places from './words/places.json' with { type: 'json' };

export interface QuotedPlace {
  region: string | null;
  city: string | null;
  postalCode: string | null;
}

const LONGEST = 200;
const exclusions = finder(places.exclusions);
const excludes = holder(places.exclusions);
const contrast = finder(places.contrast);
const openers = new Set(places.openers.words.map(comparable));

/** A word behind this is a neighbour: blanks, hyphens, apostrophes, full stops, or a tight dash. */
const isBeside = (gap: string) => /^(?:[\s.'’\u2010\u2011-]*|[\u2012-\u2015\u2212_])$/.test(gap);

interface Place {
  first: number;
  /** The word behind the last. */
  end: number;
}

/** Where the name stands; "Oakland, Park" are two places, not the city "Oakland Park". */
function standsAt({ raw, words }: Text, name: string): Place[] {
  const parts = comparable(name).split(' ');
  const inOne = (at: number) =>
    name.includes(',') || isBeside(raw.slice(words[at - 1]?.to, words[at]?.from));
  return words.flatMap((_, first) =>
    parts.every((part, i) => words[first + i]?.text === part && (i === 0 || inOne(first + i)))
      ? [{ first, end: first + parts.length }]
      : [],
  );
}

/**
 * A name in letters starts and ends with a capital; one of two letters ("IN", "OR") is all capitals.
 * Where every letter is one, "SERVICE IN MIAMI" names no Indiana, but "GARY, IN" does.
 */
function isWritten({ raw, words }: Text, { first, end }: Place): boolean {
  return [words[first], words[end - 1]].every((word) => {
    if (!word || /^\p{N}/u.test(word.text)) return !!word;
    const written = raw.slice(word.from, word.to);
    if (end - first > 1 || !/^\p{L}{2}$/u.test(written)) return word.capital;
    const isWord = openers.has(word.text) && !/\p{Ll}/u.test(raw);
    return /^\p{Lu}+$/u.test(written) && (!isWord || /,\s*$/.test(raw.slice(0, word.from)));
  });
}

/**
 * Does the sentence hold every name as a whole name within `from`..`to`, and exclude none?
 * `found` says for each name where it stands in the sentence.
 */
function provesIn(
  text: Text,
  found: Place[][],
  cities: boolean,
  { from, to }: { from: number; to: number },
): boolean {
  const { raw, words } = text;
  const inQuote = ({ first, end }: Place) =>
    (words[first]?.from ?? -1) >= from && (words[end - 1]?.to ?? to + 1) <= to;
  /** Another of the names stands there; "New York" beside "York" is no other place. */
  const isOther = (at: number, { first, end }: Place) =>
    found.some((spots) =>
      spots.some((s) => at >= s.first && at < s.end && (s.end <= first || s.first >= end)),
    );
  /** Is the word beside the name part of a longer one? */
  const isLonger = (at: number, gap: string, spot: Place) => {
    const word = words[at];
    return !!word?.capital && isBeside(gap) && !openers.has(word.text) && !isOther(at, spot);
  };
  const spots = found.map((all) =>
    all.find((spot) => {
      const [start, stop] = [words[spot.first]?.from ?? 0, words[spot.end - 1]?.to ?? 0];
      return (
        inQuote(spot) &&
        isWritten(text, spot) &&
        !isLonger(spot.first - 1, raw.slice(words[spot.first - 1]?.to ?? 0, start), spot) &&
        !isLonger(spot.end, raw.slice(stop, words[spot.end]?.from ?? stop), spot)
      );
    }),
  );
  if (spots.some((spot) => spot === undefined)) return false;

  const last = Math.max(...spots.map((spot) => spot?.end ?? 0));
  // "Tampa but not Miami" keeps Tampa; "all of Florida but not Orlando" does not keep Florida.
  const apart = contrast(text).filter(
    (hit) =>
      cities &&
      hit.first >= last &&
      !!words[hit.end]?.capital &&
      /^\s+$/.test(raw.slice(hit.to, words[hit.end]?.from)),
  );
  return exclusions(text).every((no) =>
    apart.some((hit) => no.first >= hit.first && no.end <= hit.end),
  );
}

/** The nearest line above the sentence that ends in a colon. */
function headingOf(content: string, { from }: Sentence): string {
  const above = content.slice(0, from).split(LINE_BREAK).slice(0, -1);
  return above.findLast(isHeading) ?? '';
}

/**
 * Is there one place of the content where the quotation stands inside a sentence, names the whole
 * place and nobody excludes it? The caller gives the whole fact, title included.
 */
export function quoteHolds(
  fact: { title: string; content: string },
  quote: string,
  place: QuotedPlace,
): boolean {
  const names = [place.region, place.city, place.postalCode].filter((name) => name !== null);
  if (quote.trim() === '' || quote.length > LONGEST || isHidden(quote)) return false;
  if (names.length === 0 || names.some((name) => comparable(name) === '')) return false;
  if (isHidden(fact.title) || excludes(fact.title)) return false;
  const cities = place.city !== null || place.postalCode !== null;

  return sentencesOf(fact.content).some((sentence) => {
    const raw = fact.content.slice(sentence.from, sentence.to);
    if (!raw.includes(quote) || isQuestion(raw) || isHidden(raw)) return false;
    const heading = headingOf(fact.content, sentence);
    if (isHidden(heading) || excludes(heading)) return false;
    const text = read(raw);
    const found = names.map((name) => standsAt(text, name));
    if (found.some((spots) => spots.length === 0)) return false;
    for (let at = raw.indexOf(quote); at >= 0; at = raw.indexOf(quote, at + 1)) {
      if (provesIn(text, found, cities, { from: at, to: at + quote.length })) return true;
    }
    return false;
  });
}
