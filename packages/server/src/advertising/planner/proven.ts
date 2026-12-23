// What an advertisement may state (Q41.1405; autobuild/steps/TADA-brief-rules.md, "Proven phrases"
// and "Offer"): pieces of the business's own facts, word for word and with their conditions. Pure.
// Where a rule cannot decide, the phrase is left out.
import { comparable, looksLikeInstruction } from '@erp/knowledge';
import type { BusinessFact } from './knowledge.ts';
import { holdsInvisible, isPersonal, quotedIn } from './persons.ts';
import {
  finder,
  type Hit,
  holder,
  isHeading,
  isQuestion,
  LINE_BREAK,
  numbersIn,
  read,
  sentencesOf,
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

const licence = finder(phrases.licence);
const superlative = holder(phrases.superlative);
const limits = holder(phrases.limits);
const offer = holder(phrases.offer);
const orders = holder(phrases.orders);
const occasions = holder(phrases.occasions);
const always = finder(phrases.always);
const open = finder(phrases.open);
const founding = finder(phrases.founding);
const own = finder(phrases.own);
const experience = finder(phrases.experience);
const streets = finder(phrases.streets);

/** Are the words `from`..`to` (without `to`) all part of one of the hits? */
function madeOf(hits: readonly Hit[], from: number, to: number): boolean {
  let at = from;
  for (const { first, end } of hits.toSorted((a, b) => a.first - b.first)) {
    if (first <= at && end > at) at = end;
  }
  return at >= to;
}

/** "Open 24/7", "We are open 24 hours a day": no more than that it is always open. */
function isAlwaysOpen(text: Text): boolean {
  const hours = always(text);
  return hours.length > 0 && madeOf([...hours, ...open(text)], 0, text.words.length);
}

// --- Point 5: what never is a phrase -------------------------------------------------------------

const WEB =
  /:\/\/|www\.|[\p{L}\p{N}]\.(?:com|net|org|info|biz)(?![\p{L}\p{N}])|(?<!\p{L})(?:dot|punto)\s(?:com|net|org)(?!\p{L})/iu;
/** "acme.example", but neither "EE.UU." nor "insured.Call us". */
const WEB_NAME = /[\p{L}\p{N}]\.[a-z]{2,}(?!\p{L})/u;
const NAMED_SCRIPTS = ['Latin', 'Greek', 'Cyrillic', 'Armenian', 'Cherokee', 'Coptic'].map(
  (name) => `\\p{Script=${name}}`,
);
const SCRIPTS = [
  ...NAMED_SCRIPTS,
  `(?![${NAMED_SCRIPTS.join('')}\\p{Script=Common}\\p{Script=Inherited}])\\p{L}`,
].map((script) => new RegExp(script, 'u'));

/** A word made of letters of two scripts: "Liсensed" with a Cyrillic "с". */
export function holdsTwoScripts(text: string): boolean {
  return (text.match(/[\p{L}\p{M}]+/gu) ?? []).some(
    (word) => SCRIPTS.filter((script) => script.test(word)).length > 1,
  );
}

/** Something in it cannot be read as it looks. */
export const isHidden = (text: string) => holdsInvisible(text) || holdsTwoScripts(text);

/** "12 Main Street", "Calle Ocho 123"; "$450. Court filing fees" is none. */
function holdsStreet(sentence: string): boolean {
  const text = read(sentence);
  const named = streets(text).filter(({ first }) => text.words[first]?.capital);
  if (named.length === 0) return false;
  const prices = numbersIn(sentence).filter((n) => n.kind === 'price');
  const numbers = text.words.flatMap(({ text: word, from, to }, at) =>
    /^\p{N}/u.test(word) && !prices.some((p) => p.from < to && p.to > from) ? [at] : [],
  );
  return named.some(({ first }) => numbers.some((at) => Math.abs(at - first) <= 4));
}

function mayNotBeSaid(joined: string, category: string, names: readonly string[]): boolean {
  return (
    looksLikeInstruction(joined) ||
    /[<>{}]/.test(joined) ||
    orders(joined) ||
    WEB.test(joined) ||
    WEB_NAME.test(joined) ||
    isHidden(joined) ||
    sentencesOf(joined).some(({ text }) => holdsStreet(text)) ||
    isPersonal(joined, { kind: 'claim', names, review: category === 'reviews' })
  );
}

// --- Point 4: the four short forms ---------------------------------------------------------------

const YEAR = '(?:1[5-9]|20)\\d{2}(?![\\p{L}\\p{N}]|[-–/.,]\\d)';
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

function shortForms(sentence: string): Piece[] {
  const text = read(sentence);
  const { words } = text;
  /** How many words stand before this place. */
  const before = (from: number) => {
    const at = words.findIndex((word) => word.to > from);
    return at < 0 ? words.length : at;
  };
  const between = (at: number) => sentence.slice(words[at - 1]?.to ?? 0, words[at]?.from);
  const pieces = (expression: RegExp) =>
    [...sentence.matchAll(expression)].map((m) => ({
      from: m.index,
      to: m.index + m[0].length,
      m,
    }));

  const began = founding(text);
  const ours = own(text);
  const since = pieces(SINCE);
  const founded = pieces(FOUNDED);
  const years = [...since.filter(({ from }) => before(from) > 0), ...founded].filter(({ from }) =>
    madeOf(began, 0, before(from)),
  );

  const dated = [...since, ...founded].map(({ from, to }) => ({
    from,
    to,
    first: before(from),
    end: before(to),
  }));
  const lengths = experience(text).flatMap(({ first, to }) => {
    const [number, unit] = [words[first - 2], words[first - 1]];
    if (!number || !unit || !/^\p{Nd}{1,3}$/u.test(number.text) || !YEARS.has(unit.text)) return [];
    if (!/^\+?\s+$/.test(between(first - 1)) || !/^\s+$/.test(between(first))) return [];
    const [a, b] = [words[first - 4]?.text, words[first - 3]?.text];
    const more = b === 'over' ? 1 : `${a} ${b}` === 'more than' || `${a} ${b}` === 'mas de' ? 2 : 0;
    const start = first - 2 - more;
    const from = words[start]?.from ?? number.from;
    return madeOf([...ours, ...began, ...dated], 0, start) ? [{ from, to }] : [];
  });

  const numbers = pieces(LICENCE_NUMBER).filter(
    ({ from, m }) => /\p{Nd}/u.test(m[1] ?? '') && madeOf(ours, 0, before(from)),
  );
  return [...years, ...lengths, ...licenceRuns(text), ...numbers].map(({ from, to }) => ({
    from,
    to,
  }));
}

/** "Licensed, bonded and insured": two licence words or more, said of the business itself. */
function licenceRuns({ raw, words }: Text): Piece[] {
  const hits = licence({ raw, words });
  const word = (at: number) => words[at]?.text ?? '';
  const isLink = (gap: string) => /^\s*(?:,|,?\s*(?:and|y|e|&))\s+$/i.test(gap);
  const said = (first: number) => {
    if (first === 0) return true;
    if (['somos', 'estamos'].includes(word(first - 1))) return true;
    if (word(first - 1) !== 'are') return false;
    if (word(first - 2) === 'we') return true;
    // "the men who repair our roofs are insured and bonded" is not said of us.
    const our = first - 3;
    if (word(our) !== 'our') return false;
    return our === 0 || /[,;:]\s*$/.test(raw.slice(words[our - 1]?.to ?? 0, words[our]?.from));
  };
  return hits.flatMap(({ first, from, end, to }) => {
    if (!said(first)) return [];
    let last = { end, to };
    let count = 1;
    for (;;) {
      const next = hits.find(
        (hit) => hit.first >= last.end && isLink(raw.slice(last.to, hit.from)),
      );
      if (!next) break;
      last = next;
      count += 1;
    }
    // "Licensed and insured (in the past)" does not go on with "in".
    const closes = !words[last.end] || /^(?:\s*,|\s+(?:in|en)(?!\p{L}))/iu.test(raw.slice(last.to));
    return count >= 2 && closes ? [{ from, to: last.to }] : [];
  });
}

// --- Points 1 to 3: the phrases of one fact ------------------------------------------------------

function phrasesOf(fact: BusinessFact, names: readonly string[], wanted: 'proven' | 'offers') {
  const { title, content, category } = fact;
  if (limits(title) || isHidden(title)) return [];
  const all = sentencesOf(content).map((sentence) => {
    const text = read(sentence.text);
    const isPromise =
      PROMISES.has(category) ||
      numbersIn(text.raw).some((n) => n.kind !== 'plain') ||
      offer(text) ||
      isAlwaysOpen(text);
    // A word that cannot be read may be a condition; a tab hides none.
    const limited = limits(text) || isHidden(text.raw.replaceAll('\t', ' '));
    return { ...sentence, words: text, isPromise, limited };
  });
  if (all.length === 0) return [];
  const free = !all.some((sentence) => sentence.limited);
  /** "Winter sale" over "20% off roofs": the condition stands in the title only. */
  const seasonal = free && occasions(title) && !occasions(content);

  /** The first and the last sentence of the phrase this one belongs to, or null. */
  const reach = (at: number) => {
    let [first, last] = [at, at];
    while (all[first - 1]?.limited) first -= 1;
    while (all[last + 1]?.limited) last += 1;
    // A condition that stands apart may belong to it.
    if (all.some((s, i) => s.limited && (i < first || i > last))) return null;
    // A promise takes everything along that its fact says.
    const promised = all.slice(first, last + 1).some((s) => s.isPromise);
    const [start, end] = promised ? [all[0], all.at(-1)] : [all[first], all[last]];
    return start && end ? { start, end, promised } : null;
  };

  const values: string[] = [];
  const isQuoted = quotedIn(content);
  const judged = new Map<string, boolean>();
  /** Point 5, asked once of a text. */
  const isBad = (joined: string) => {
    const known = judged.get(joined) ?? mayNotBeSaid(joined, category, names);
    judged.set(joined, known);
    return known;
  };
  const counts = ({ text, words }: (typeof all)[number]) =>
    wanted === 'offers'
      ? offer(words)
      : /\p{Nd}/u.test(text) || licence(words).length > 0 || superlative(words);

  all.forEach((sentence, at) => {
    const { text } = sentence;
    if (isQuestion(text) || isHeading(text) || !counts(sentence)) return;
    const span = reach(at);
    if (!span) return;
    const { start, end, promised } = span;
    const phrase = content.slice(start.from, end.from + end.text.length);
    const whole =
      phrase.length >= 2 &&
      phrase.length <= LONGEST &&
      !LINE_BREAK.test(phrase) &&
      !(promised && seasonal);
    const pieces = wanted === 'proven' && free ? shortForms(text) : [];
    // The short forms fall with what they are cut out of, but not with its length.
    if (!whole && pieces.length === 0) return;
    if (isQuoted({ from: start.from, to: end.to }) || isBad(content.slice(start.from, end.to)))
      return;
    if (whole) values.push(phrase);
    values.push(...pieces.map(({ from, to }) => text.slice(from, to)));
  });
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

/** Equal ones once, with every fact they stand in. */
function collect(facts: readonly BusinessFact[], of: (fact: BusinessFact) => string[]) {
  const found = new Map<string, Found<string>>();
  for (const fact of facts) {
    for (const value of of(fact)) {
      const key = `${comparable(value)}\n${value.match(MARKS)?.join('') ?? ''}`;
      const known = found.get(key);
      if (!known) {
        found.set(key, { value, factIds: [fact.id] });
        continue;
      }
      if (!known.factIds.includes(fact.id)) known.factIds.push(fact.id);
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
  return collect(from, (fact) => phrasesOf(fact, names, 'proven')).slice(0, most);
}

/** The offers, those of `pricing` first, each the whole content of its fact. */
export function offersIn(
  facts: readonly BusinessFact[],
  names: readonly string[] = [],
): Found<string>[] {
  const from = OFFERS.flatMap((category) =>
    byPersonFirst(facts.filter((fact) => fact.category === category)),
  );
  return collect(from, (fact) => phrasesOf(fact, names, 'offers'));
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
