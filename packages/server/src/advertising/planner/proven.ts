// What an advertisement may state (Q41.1405; autobuild/steps/TADA-brief-rules.md, "Proven phrases"
// and "Offer"): pieces of the business's own facts, word for word and with their conditions. Pure.
// Where a rule cannot decide, the phrase is left out.
import { comparable, looksLikeInstruction } from '@erp/knowledge';
import type { BusinessFact } from './knowledge.ts';
import { holdsInvisible, type PersonsIn, personsBy, quotedIn } from './persons.ts';
import {
  type Hit,
  type Hits,
  holder,
  holdsDigit,
  isHeading,
  isQuestion,
  isYear,
  LINE_BREAK,
  matchesOf,
  numbersIn,
  passagesOf,
  type ReadSentence,
  scanner,
  setOf,
  type Text,
} from './sentences.ts';
import phrases from './words/phrases.json' with { type: 'json' };

export interface Found<T> {
  value: T;
  /** Every fact it stands in. */
  factIds: string[];
  /** Other spellings of it in these facts, when there are any: with one comma more, or an accent. */
  also?: T[];
}

const PROVES = new Set([
  'licenses',
  'warranties',
  'pricing',
  'reviews',
  'differentiators',
  'hours',
]);
/** Every sentence of these is a promise. */
const PROMISES = new Set(['pricing', 'financing', 'warranties']);
const OFFERS = ['pricing', 'financing'];
const LONGEST = 150;

const scan = scanner({
  licence: phrases.licence,
  numberCues: phrases.numberCues,
  superlative: phrases.superlative,
  limits: phrases.limits,
  gone: phrases.gone,
  notNow: phrases.notNow,
  others: phrases.others,
  offer: phrases.offer,
  always: phrases.always,
  counted: phrases.counted,
  reviewSites: phrases.reviewSites,
  voices: phrases.voices,
  streets: phrases.streets,
});
/** Asked only of the sentences that may give a short form, or that say when it is open. */
const scanShort = scanner({
  founding: phrases.founding,
  own: phrases.own,
  experience: phrases.experience,
  open: phrases.open,
});
const scanTitle = scanner({
  limits: phrases.limits,
  gone: phrases.gone,
  others: phrases.others,
  occasions: phrases.occasions,
  calendar: phrases.calendar,
  testimonials: phrases.testimonials,
});
const scanDates = scanner({ occasions: phrases.occasions, calendar: phrases.calendar });
const orders = holder(phrases.orders);
type SentenceHits = Hits<'licence' | 'numberCues' | 'streets' | 'always'>;

/** Says of the first so many words of a sentence whether all are part of one of the hits. */
function isMadeOf(hits: readonly { first: number; end: number }[]): (words: number) => boolean {
  let made: number | null = null;
  return (words) => {
    if (made === null) {
      made = 0;
      for (const { first, end } of hits.toSorted((a, b) => a.first - b.first)) {
        if (first > made) break;
        if (end > made) made = end;
      }
    }
    return made >= words;
  };
}

const OPEN = setOf('open abierto abierta abiertos abiertas abre abrimos');
/** "We're open 24/7", "24 hours a day": it says that the business is always open. */
function isAlwaysOpen(text: Text, { always }: SentenceHits): boolean {
  if (always.length === 0) return false;
  if (text.words.some(({ text: word }) => OPEN.has(word))) return true;
  return isMadeOf([...always, ...scanShort(text).open])(text.size);
}

/** "$49*", "20% off†": the condition stands where nobody sees it. A star that opens a line is a bullet. */
const NOTED = /[^\s*†‡][*†‡]/;
const isNoted = (text: string) => /[*†‡]/.test(text) && NOTED.test(text);

// --- Point 5: what never is a phrase -------------------------------------------------------------

const WEB =
  /:\/\/|www\.|[\p{L}\p{N}]\.(?:com|net|org|info|biz)(?![\p{L}\p{N}])|(?<!\p{L})(?:dot|punto)\s(?:com|net|org)(?!\p{L})/iu;
/** "acme.example", but neither "EE.UU." nor "insured.Call us"; the full stop is found first. */
const WEB_NAME = /\.(?<=[\p{L}\p{N}]\.)[a-z]{2,}(?!\p{L})/u;
const NAMED_SCRIPTS = ['Latin', 'Greek', 'Cyrillic', 'Armenian', 'Cherokee', 'Coptic'].map(
  (name) => `\\p{Script=${name}}`,
);
const SCRIPTS = [
  ...NAMED_SCRIPTS,
  `(?![${NAMED_SCRIPTS.join('')}\\p{Script=Common}\\p{Script=Inherited}])\\p{L}`,
].map((script) => new RegExp(script, 'u'));

/** A word made of letters of two scripts: "Liсensed" with a Cyrillic "с". */
export function holdsTwoScripts(text: string): boolean {
  // These letters are all Latin; from the arrows to the stars there is none.
  if (/^[\0-\u024f\u2000-\u20cf\u2116\u2122\u2190-\u2bff]*$/.test(text)) return false;
  return (text.match(/[\p{L}\p{M}]+/gu) ?? []).some(
    (word) =>
      !/^[\0-\u024f]*$/.test(word) && SCRIPTS.filter((script) => script.test(word)).length > 1,
  );
}

/** Something in it cannot be read as it looks. */
export const isHidden = (text: string) =>
  !/^[\n -~]*$/.test(text) && (holdsInvisible(text) || holdsTwoScripts(text));

/** Whose entries are an address in small letters too: "12 main street". */
const STREETS = setOf('street avenue boulevard blvd highway hwy calle avenida carretera bulevar');

/** "12 Main Street", "Calle Ocho 123"; "$450. Court filing fees" is none. */
function holdsStreet(text: Text, { streets }: SentenceHits): boolean {
  if (streets.length === 0) return false;
  const { raw, words } = text;
  const named = streets.flatMap(({ first }) => {
    const word = words[first];
    if (!word) return [];
    // "in St. Petersburg", but not "at 12 St. Marks" nor "on Main St Tampa".
    const before = words[first - 1];
    const isSaint =
      word.text === 'st' &&
      words[first + 1]?.capital &&
      !(before && (/^\p{N}/u.test(before.text) || (before.capital && first > 1)));
    if (isSaint) return [];
    const within = word.capital ? 4 : STREETS.has(word.text) ? 3 : 0;
    return within > 0 ? [{ first, within }] : [];
  });
  if (named.length === 0) return false;
  const prices = numbersIn(raw).filter((n) => n.kind === 'price');
  const isPrice = new Set<number>();
  let next = 0;
  words.forEach(({ from, to }, at) => {
    while (next < prices.length && (prices[next]?.to ?? 0) <= from) next += 1;
    if ((prices[next]?.from ?? to) < to) isPrice.add(at);
  });
  const isNumber = (at: number) => /^\p{N}/u.test(words[at]?.text ?? '') && !isPrice.has(at);
  return named.some(({ first, within }) => {
    for (let at = first - within; at <= first + within; at += 1) if (isNumber(at)) return true;
    return false;
  });
}

type Forbids = (text: string) => boolean;
/** Nearly every full stop has a blank or a digit behind it: such a text names no site. */
const MAY_BE_WEB = /\.[a-z]|www\.|:\/\/|(?:dot|punto)\s/i;
/** What may stand in no phrase, whoever says it. */
const FORBIDDEN: readonly Forbids[] = [
  looksLikeInstruction,
  (text: string) => /[<>{}]/.test(text),
  (text: string) => MAY_BE_WEB.test(text) && (WEB.test(text) || WEB_NAME.test(text)),
];
/** Asks of a piece of the text only what holds somewhere in the whole of it. */
function forbiddenIn(text: Text, isHiddenIn: boolean): Forbids | null {
  const found = FORBIDDEN.filter((forbids) => forbids(text.raw));
  if (isHiddenIn) found.push(isHidden);
  if (orders(text)) found.push(orders);
  return found.length === 0 ? null : (piece) => found.some((forbids) => forbids(piece));
}

// --- Point 4: the four short forms ---------------------------------------------------------------

const YEAR = '(?:1[5-9]|20)\\d{2}(?![\\p{L}\\p{N}]|[-–/.,]\\d)';
/** Most sentences with a number hold none. */
const A_YEAR = /(?:1[5-9]|20)\d{2}/;
const SINCE = new RegExp(`(?<!\\p{L})(?:since|desde)\\s+${YEAR}`, 'giu');
const FOUNDED = new RegExp(
  `(?<!\\p{L})(?:established in|founded in|fundad[ao] en|establecid[ao] en)\\s+${YEAR}`,
  'giu',
);
const LICENCE_NUMBER = new RegExp(
  `(?<!\\p{L})(?:${phrases.numberCues.words.join('|')})\\.?\\s{0,3}(?:n[oº](?!\\p{L})\\.?|#|n[uú]m(?:ber|ero)?(?!\\p{L})\\.?)[\\s#]{0,3}([\\p{L}\\p{N}]+(?:[-/][\\p{L}\\p{N}]+)*)(?![\\p{L}\\p{N}%％$€£]|[.,/-]\\p{N})`,
  'giu',
);
const YEARS = new Set(['years', 'anos']);

interface Piece {
  from: number;
  to: number;
}

/** Before the place of a licence: "in Ohio", "in the state of Ohio", "en todo Texas". */
const IN_PLACE =
  /^\s+(?:in|en)\s+(?:(?:the\s+state\s+of|el\s+estado\s+de|the|all|el|la|todo|toda)\s+)?(\p{Lu}[\p{L}\p{M}]*)/iu;
const CALENDAR = new Set(phrases.calendar.words.map(comparable));
/** Does the clause end here, or go on with a place only? "in 2015", "of our supplier" do not. */
function isClosed(behind: string): boolean {
  if (/^\s*(?:$|[,;).])/.test(behind)) return true;
  const [, place = ''] = IN_PLACE.exec(behind.slice(0, 120)) ?? [];
  // The expression takes "IN" as "in", so it asks for no capital by itself.
  return /^\p{Lu}/u.test(place) && !CALENDAR.has(comparable(place));
}

function shortForms(text: Text, hits: SentenceHits): Piece[] {
  const { raw: sentence } = text;
  // Each form has a number in it, or two licence words.
  const isNumbered = holdsDigit(text);
  if (!isNumbered && hits.licence.length < 2) return [];
  const pieces = (expression: RegExp, isAsked: boolean) =>
    (isAsked ? matchesOf(expression, sentence) : []).map((m) => ({
      from: m.index,
      to: m.index + m[0].length,
      m,
    }));

  const holdsYear = isNumbered && A_YEAR.test(sentence);
  const since = pieces(SINCE, holdsYear);
  const founded = pieces(FOUNDED, holdsYear);
  const licences = pieces(LICENCE_NUMBER, isNumbered);
  const { founding: began, own: ours, experience } = scanShort(text);
  const found = since.length + founded.length + licences.length + experience.length;
  if (found === 0 && hits.licence.length < 2) return [];

  const { words } = text;
  /** How many words stand before this place. */
  const before = (from: number) => {
    const at = words.findIndex((word) => word.to > from);
    return at < 0 ? words.length : at;
  };
  const between = (at: number) => sentence.slice(words[at - 1]?.to ?? 0, words[at]?.from);
  const isBegun = isMadeOf(began);
  const years = [...since.filter(({ from }) => before(from) > 0), ...founded].filter(({ from }) =>
    isBegun(before(from)),
  );

  const dated = [...since, ...founded].map(({ from, to }) => ({
    from,
    to,
    first: before(from),
    end: before(to),
  }));
  const isOurs = isMadeOf([...ours, ...began, ...dated]);
  const lengths = experience.flatMap(({ first, to }) => {
    const [number, unit] = [words[first - 2], words[first - 1]];
    if (!number || !unit || !/^\p{Nd}{1,3}$/u.test(number.text) || !YEARS.has(unit.text)) return [];
    if (!/^\+?\s+$/.test(between(first - 1)) || !/^\s+$/.test(between(first))) return [];
    const [a, b] = [words[first - 4]?.text, words[first - 3]?.text];
    const more = b === 'over' ? 1 : `${a} ${b}` === 'more than' || `${a} ${b}` === 'mas de' ? 2 : 0;
    const start = first - 2 - more;
    const from = words[start]?.from ?? number.from;
    return isOurs(start) ? [{ from, to }] : [];
  });

  const isHeld = isMadeOf(ours);
  const numbers = licences.filter(
    ({ from, to, m }) =>
      /\p{Nd}/u.test(m[1] ?? '') && isHeld(before(from)) && isClosed(sentence.slice(to)),
  );
  return [...years, ...lengths, ...licenceRuns(text, hits.licence, isOurs), ...numbers].map(
    ({ from, to }) => ({ from, to }),
  );
}

const STAFF = new Set(phrases.staff.words.map(comparable));

/** "Licensed, bonded and insured": two licence words or more, said of the business itself. */
function licenceRuns(
  { raw, words }: Text,
  hits: readonly Hit[],
  isOurs: (words: number) => boolean,
): Piece[] {
  if (hits.length < 2) return [];
  const word = (at: number) => words[at]?.text ?? '';
  const isLink = (gap: string) => /^\s*(?:,|,?\s*(?:and|y|e|&))\s+$/i.test(gap);
  const said = (first: number) => {
    if (first === 0) return true;
    // "Our cleaners are insured and bonded": our own people, and nothing before them.
    if (first === 3 && word(0) === 'our' && STAFF.has(word(1)) && word(2) === 'are') return true;
    if (['somos', 'estamos'].includes(word(first - 1))) return isOurs(first - 1);
    return word(first - 1) === 'are' && word(first - 2) === 'we' && isOurs(first - 2);
  };
  return hits.flatMap(({ first, from, end, to }, at) => {
    if (!said(first)) return [];
    let last = { end, to };
    let count = 1;
    for (const next of hits.slice(at + 1)) {
      if (next.first < last.end) continue;
      if (!isLink(raw.slice(last.to, next.from))) break;
      last = next;
      count += 1;
    }
    return count >= 2 && isClosed(raw.slice(last.to)) ? [{ from, to: last.to }] : [];
  });
}

// --- Points 1 to 3: the phrases of one fact ------------------------------------------------------

interface Asked {
  wanted: 'proven' | 'offers';
  /** One rule for all facts: in a review two capitalised words always are a person. */
  persons: PersonsIn;
  reviewed: PersonsIn;
}

/** Does the title say when a promise holds, and the content does not? "Winter sale", "Prices 2019". */
function isDated(title: Text, content: Text): boolean {
  const said = scanTitle(title);
  const named = [said.occasions.length > 0, said.calendar.length > 0, title.words.some(isYear)];
  if (!named.includes(true)) return false;
  const { occasions, calendar } = scanDates(content);
  const again = [occasions.length > 0, calendar.length > 0, content.words.some(isYear)];
  return named.some((one, at) => one && !again[at]);
}

function phrasesOf(fact: BusinessFact, { wanted, persons, reviewed }: Asked) {
  const { title, content, category } = fact;
  const read = passagesOf(fact);
  const said = scanTitle(read.title.text);
  if (said.limits.length + said.gone.length + said.others.length > 0 || isHidden(title)) return [];
  if (isNoted(content) || isNoted(title)) return [];
  const isReview = category === 'reviews' || said.testimonials.length > 0;
  const isHiddenIn = isHidden(content);

  let isOurs = true;
  const all: (ReadSentence & {
    hits: ReturnType<typeof scan>;
    isPromise: boolean;
    limited: boolean;
  })[] = [];
  for (const sentence of read.content.sentences) {
    const { words } = sentence;
    const hits = scan(words);
    // Expired, revoked, a competitor's: a condition for every other sentence, and no claim itself.
    if (hits.gone.length > 0) return [];
    if (hits.others.length > 0) isOurs = false;
    const isPromise =
      PROMISES.has(category) ||
      hits.offer.length > 0 ||
      isAlwaysOpen(words, hits) ||
      (holdsDigit(words) && numbersIn(words.raw).some((n) => n.kind !== 'plain'));
    // A word that cannot be read may be a condition; a tab hides none.
    const limited =
      hits.limits.length > 0 || (isHiddenIn && isHidden(words.raw.replaceAll('\t', ' ')));
    all.push({ ...sentence, hits, isPromise, limited });
  }
  const [head, tail] = [all[0], all.at(-1)];
  if (!head || !tail) return [];
  const firstLimited = all.findIndex((sentence) => sentence.limited);
  const lastLimited = all.findLastIndex((sentence) => sentence.limited);
  const free = firstLimited < 0;
  /** "Winter sale" over "20% off roofs": the condition stands in the title only. */
  const seasonal = free && isDated(read.title.text, read.content.text);

  /** How far the sentences with a condition reach before and behind each one. */
  const starts: number[] = [];
  all.forEach((_, at) => {
    starts.push(all[at - 1]?.limited ? (starts[at - 1] ?? at) : at);
  });
  const ends: number[] = all.map((_, at) => at);
  for (let at = all.length - 2; at >= 0; at -= 1) {
    if (all[at + 1]?.limited) ends[at] = ends[at + 1] ?? at;
  }
  const promises = [0];
  for (const { isPromise } of all) promises.push((promises.at(-1) ?? 0) + (isPromise ? 1 : 0));

  /** The first and the last sentence of the phrase this one belongs to, or null. */
  const reach = (at: number) => {
    const [first, last] = [starts[at] ?? at, ends[at] ?? at];
    // A condition that stands apart may belong to it.
    if (!free && (firstLimited < first || lastLimited > last)) return null;
    // A promise takes everything along that its fact says.
    const promised = (promises[last + 1] ?? 0) > (promises[first] ?? 0);
    return promised ? { first: 0, last: all.length - 1, promised } : { first, last, promised };
  };

  // Asked once of a fact, and of a sentence only when something in the fact may not be said.
  const isQuoted = quotedIn(content);
  const forbids = forbiddenIn(read.content.text, isHiddenIn);
  const isPerson = (category === 'reviews' ? reviewed : persons)(read.content);
  const judged = new Map<number, boolean>();
  const isBadAt = (at: number) => {
    const known = judged.get(at);
    if (known !== undefined) return known;
    const sentence = all[at] as (typeof all)[number];
    const { hits, words } = sentence;
    const isNotNow = hits.notNow.length > 0 && hits.licence.length + hits.numberCues.length > 0;
    const bad =
      isNotNow ||
      (isReview && hits.voices.length > 0) ||
      holdsStreet(words, hits) ||
      isPerson(sentence);
    judged.set(at, bad);
    return bad;
  };
  const counts = ({ hits, words }: (typeof all)[number]) => {
    const isNumbered = holdsDigit(words);
    if (isReview && !(isNumbered && hits.counted.length + hits.reviewSites.length > 0))
      return false;
    if (wanted === 'offers') return hits.offer.length > 0;
    return isNumbered || hits.licence.length > 0 || hits.superlative.length > 0;
  };

  const values: string[] = [];
  let whole: { first: number; last: number; bad: boolean } | null = null;
  for (const [at, sentence] of all.entries()) {
    const { text, words, hits } = sentence;
    if (!counts(sentence) || isQuestion(text) || isHeading(text)) continue;
    const span = reach(at);
    if (!span) continue;
    const { first, last, promised } = span;
    const [start, end] = [all[first] ?? head, all[last] ?? tail];
    const to = end.from + end.text.length;
    const length = to - start.from;
    const phrase = length >= 2 && length <= LONGEST ? content.slice(start.from, to) : '';
    const isWhole = phrase !== '' && !LINE_BREAK.test(phrase) && !(promised && seasonal);
    const mayCut = wanted === 'proven' && free && isOurs;
    // The short forms fall with what they are cut out of, but not with its length.
    if (!isWhole && !mayCut) continue;
    if (!whole || whole.first !== first || whole.last !== last) {
      const isBadSpan = () => {
        for (let one = first; one <= last; one += 1) if (isBadAt(one)) return true;
        return false;
      };
      const bad =
        isQuoted({ from: start.from, to: end.to }) ||
        forbids?.(content.slice(start.from, end.to)) ||
        isBadSpan();
      whole = { first, last, bad };
    }
    if (whole.bad) continue;
    if (isWhole) values.push(phrase);
    const pieces = mayCut ? shortForms(words.as(text, words.marks), hits) : [];
    values.push(...pieces.map(({ from, to: until }) => text.slice(from, until)));
  }
  return values;
}

/** Facts a person wrote first, else in the order given. */
const byPersonFirst = (facts: readonly BusinessFact[]) => [
  ...facts.filter((fact) => fact.byPerson),
  ...facts.filter((fact) => !fact.byPerson),
];

/** Case and runs of blanks aside. */
const folded = (text: string) => text.toLowerCase().replaceAll(/\s+/g, ' ').trim();
const isOneOf = (text: string, list: readonly string[]) =>
  list.some((one) => folded(one) === folded(text));

/** What `comparable` drops and a claim rests on: "10% off" is not "$10 off", "4.9" is not "4-9". */
const MARKS = /[\p{Sc}%#/]|(?<=\p{Nd})[.,:–-](?=\p{Nd})/gu;

const askedOf = (names: readonly string[], wanted: Asked['wanted']): Asked => ({
  wanted,
  persons: personsBy({ kind: 'claim', names }),
  reviewed: personsBy({ kind: 'claim', names, review: true }),
});

/** Equal ones once, with every fact they stand in. */
function collect(facts: readonly BusinessFact[], of: (fact: BusinessFact) => string[]) {
  const found = new Map<string, Found<string>>();
  /** What was found by its value as it stands, which is one of the spellings. */
  const spelled = new Map<string, Found<string>>();
  const add = (one: Found<string>, id: string) => {
    if (one.factIds.at(-1) !== id && !one.factIds.includes(id)) one.factIds.push(id);
  };
  for (const fact of facts) {
    for (const value of of(fact)) {
      const same = spelled.get(value);
      if (same) {
        add(same, fact.id);
        continue;
      }
      const key = `${comparable(value)}\n${value.match(MARKS)?.join('') ?? ''}`;
      const known = found.get(key);
      if (!known) {
        const first = { value, factIds: [fact.id] };
        found.set(key, first);
        spelled.set(value, first);
        continue;
      }
      spelled.set(value, known);
      add(known, fact.id);
      const spellings = [known.value, ...(known.also ?? [])];
      if (!isOneOf(value, spellings)) known.also = [...spellings.slice(1), value];
    }
  }
  return [...found.values()];
}

/**
 * The phrases an ad may state, each a piece of a fact. `names` are the business's own names and
 * brands. Without `most` all of them: whether a claim still stands is asked of all.
 */
export function provenIn(
  facts: readonly BusinessFact[],
  names: readonly string[],
  most?: number,
): Found<string>[] {
  const from = byPersonFirst(facts.filter((fact) => PROVES.has(fact.category)));
  const asked = askedOf(names, 'proven');
  return collect(from, (fact) => phrasesOf(fact, asked)).slice(0, most);
}

/** The offers, those of `pricing` first, each the whole content of its fact. */
export function offersIn(
  facts: readonly BusinessFact[],
  names: readonly string[] = [],
): Found<string>[] {
  const from = OFFERS.flatMap((category) =>
    byPersonFirst(facts.filter((fact) => fact.category === category)),
  );
  const asked = askedOf(names, 'offers');
  return collect(from, (fact) => phrasesOf(fact, asked));
}

export const offerOf = (
  facts: readonly BusinessFact[],
  names: readonly string[] = [],
): Found<string> | null => offersIn(facts, names)[0] ?? null;

// --- A claim that is no longer true (Q41.1433) ---------------------------------------------------

/** Does the phrase stand whole in the line? "$49" does not in "$49.99", nor "1998" in "19980". */
function standsIn(line: string, phrase: string): boolean {
  for (let at = line.indexOf(phrase); at >= 0; at = line.indexOf(phrase, at + 1)) {
    const [before, behind] = [
      line.slice(0, at),
      line.slice(at + phrase.length, at + phrase.length + 2),
    ];
    const touched =
      /[\p{L}\p{M}\p{N}]$/u.test(before.slice(-2)) ||
      /^[\p{L}\p{M}\p{N}]/u.test(behind) ||
      (/^\p{Nd}/u.test(phrase) && /\p{Nd}[.,]$/u.test(before.slice(-2))) ||
      (/\p{Nd}$/u.test(phrase) && /^[.,]\p{Nd}/u.test(behind));
    if (!touched) return true;
  }
  return false;
}

/** The phrases that stand whole in one of the lines, also one inside another. */
export function claimsIn(
  lines: readonly string[],
  found: readonly Found<string>[],
): Found<string>[] {
  const texts = lines.map(folded);
  return found.filter(({ value }) => {
    const phrase = folded(value);
    return phrase !== '' && texts.some((line) => standsIn(line, phrase));
  });
}

/**
 * Is the phrase still one of these, character for character but for case and blanks? Every spelling
 * counts: a new fact that says the same with one comma more must not stop an ad that is still true.
 */
export function stillStands(phrase: string, found: readonly Found<string>[]): boolean {
  return found.some(({ value, also = [] }) => isOneOf(phrase, [value, ...also]));
}
