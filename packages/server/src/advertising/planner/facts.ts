// What code reads out of the facts of a business (Q41.1405; autobuild/steps/TADA-brief-rules.md,
// "Language", "Customers" and "What, brands"): its language, what it does, whom it serves and its
// brands. Pure. Where a rule cannot decide, the answer is null.
import { comparable } from '@erp/knowledge';
import type { BusinessFact } from './knowledge.ts';
import { personBehind, personsBy, withoutPersonsIn } from './persons.ts';
import type { Found } from './proven.ts';
import {
  finder,
  lettersIn,
  Passage,
  passagesOf,
  type ReadSentence,
  smallWordsIn,
  textOf,
  wordMap,
} from './sentences.ts';
import customers from './words/customers.json' with { type: 'json' };
import languages from './words/languages.json' with { type: 'json' };

export type FactLanguage = 'en' | 'es' | 'other';

const LISTS = ['en', 'es', 'other'] as const satisfies readonly FactLanguage[];
/** No word stands in two of the lists. */
const languageOfWord = wordMap<FactLanguage>(
  LISTS.flatMap((language) =>
    languages[language].map((word) => [comparable(word), language] as const),
  ),
);
/** Latin letters and what is no letter at all, a run at a time. */
const LATIN = /[\0-\xb4\xb6-\u024f\u2000-\u206f\u20a0-\u20cf\u2190-\u2bff]+/g;
const OTHER_LETTERS = /(?!\p{Script=Latin})\p{L}/gu;
/** "Ⅳ": of the Latin script, and no letter. */
const LATIN_NUMERALS = /(?!\p{L})\p{Script=Latin}/gu;

/** The one with more than each of the others; a tie or nothing at all: null. */
function leader(counts: readonly [FactLanguage, number][]): FactLanguage | null {
  const [first, second] = counts.toSorted((a, b) => b[1] - a[1]);
  return first && first[1] > (second?.[1] ?? 0) ? first[0] : null;
}

function isOtherScript(text: string): boolean {
  const rest = text.replaceAll(LATIN, '');
  const others = rest === '' ? 0 : (rest.match(OTHER_LETTERS)?.length ?? 0);
  if (others === 0) return false;
  const numerals = rest.match(LATIN_NUMERALS)?.length ?? 0;
  return others - numerals > lettersIn(text) / 2;
}

function voteOf(fact: BusinessFact): FactLanguage | null {
  if (isOtherScript(`${fact.title}\n${fact.content}`)) return 'other';
  const counts = { en: 0, es: 0, other: 0 };
  const { title, content } = passagesOf(fact);
  for (const { words } of [title.text, content.text]) {
    for (const word of words) {
      const language = languageOfWord(word);
      if (language) counts[language] += 1;
    }
  }
  return leader(LISTS.map((language) => [language, counts[language]]));
}

/** 'other' is clearly another language; null is no clear answer, which the caller may fill. */
export function languageOf(facts: readonly BusinessFact[]): FactLanguage | null {
  const votes = facts.map(voteOf);
  return leader(
    LISTS.map((language) => [language, votes.filter((vote) => vote === language).length]),
  );
}

// --- Brands --------------------------------------------------------------------------------------

const LONGEST_BRAND = 40;
const MOST_BRANDS = 60;
/** Between two names of a list. */
const BETWEEN = /[,;&]|(?<!\S)(?:and|y)(?!\S)/iu;
const BETWEEN_AT = new RegExp(BETWEEN.source, 'iuy');
const EDGES = /^[^\p{L}\p{N}]+|(?<![^\p{L}\p{N}])[^\p{L}\p{N}]+$/gu;

/** Nothing stands at its edges; most tokens are such. */
const IS_WORD = /^[A-Za-z\d](?:\S*[A-Za-z\d])?$/;
const BEGINS_NAME = /[\p{Lu}\p{Lt}\p{N}]/u;

const personsOfNobody = personsBy({ kind: 'services', names: [] });
/**
 * Is it a telephone number or an e-mail address? That is no brand (Q41.1405), and as one it would
 * stay in `what`. In lower case nothing else of a name reads as a person: "John Deere" stays.
 */
function isReachable(name: string): boolean {
  const passage = new Passage(name.toLowerCase());
  return passage.sentences.some(personsOfNobody(passage));
}

/** The last run of words of the piece that start with a capital or a digit, or null. */
function nameIn(piece: string, opens: boolean): string | null {
  if (!BEGINS_NAME.test(piece)) return null;
  const tokens = piece.split(/\s+/).filter(Boolean);
  let run: string[] = [];
  let start = 0;
  let last: { words: string[]; start: number } | null = null;
  let broken = true;
  /** Where the first word stands: a bullet or a dash before it is none. */
  let opening = -1;
  let count = 0;
  tokens.forEach((token, at) => {
    const word = IS_WORD.test(token) ? token : token.replaceAll(EDGES, '');
    if (word !== '') {
      if (opening < 0) opening = at;
      count += 1;
    }
    if (!/^[\p{Lu}\p{Lt}\p{N}]/u.test(word)) {
      broken = true;
      return;
    }
    if (broken || token.startsWith('(')) {
      run = [];
      start = at;
    }
    run.push(word);
    last = { words: run, start };
    broken = /[:)]$/.test(token);
  });
  if (!last) return null;
  const { words, start: from } = last as { words: string[]; start: number };
  // "We sell paint": the word that opens a sentence has its capital for that alone.
  if (opens && from === opening && words.length === 1 && count > 1) return null;
  const name = words.join(' ');
  return /\p{L}/u.test(name) ? name : null;
}

/** The names a sentence of a fact `brands` lists, up to where it begins to speak of a person. */
function* namesOf({ text: sentence, words }: ReadSentence): Generator<string> {
  const person = personBehind(textOf(sentence, words.words)) ?? sentence.length + 1;
  let from = 0;
  for (const [at, piece] of sentence.split(BETWEEN).entries()) {
    // The piece in which a person stands gives no name, nor does one behind it.
    if (person <= from + piece.length) return;
    const name = nameIn(piece, at === 0);
    if (name !== null) yield name;
    BETWEEN_AT.lastIndex = from + piece.length;
    from += piece.length + (BETWEEN_AT.exec(sentence)?.[0].length ?? 0);
  }
}

function* givenAndListed(facts: readonly BusinessFact[], names: readonly string[]) {
  for (const name of names) yield { name, isGiven: true };
  for (const fact of facts) {
    if (fact.category !== 'brands') continue;
    for (const sentence of passagesOf(fact).content.sentences) {
      for (const name of namesOf(sentence)) yield { name, isGiven: false };
    }
  }
}

/** The names the caller gives, then those the facts `brands` list; equal ones once. */
export function brandsIn(facts: readonly BusinessFact[], names: readonly string[]): string[] {
  const found = new Map<string, string>();
  /** As they stand: the same brand in many sentences is judged once. */
  const seen = new Set<string>();
  for (const { name: written, isGiven } of givenAndListed(facts, names)) {
    if (seen.has(written)) continue;
    seen.add(written);
    const name = written.trim();
    const key = comparable(name);
    if (key === '' || name.length > LONGEST_BRAND || found.has(key)) continue;
    if (!isGiven && isReachable(name)) continue;
    found.set(key, name);
    if (found.size === MOST_BRANDS) break;
  }
  return [...found.values()];
}

// --- What the business does ----------------------------------------------------------------------

const LONGEST_WHAT = 2000;

/** At most `LONGEST_WHAT` characters, cut where a word ends. */
function cut(text: string): string {
  if (text.length <= LONGEST_WHAT) return text;
  const head = text.slice(0, LONGEST_WHAT + 1);
  const end = head.search(/(?<!\s)\s+\S*$/);
  // One word longer than all of it: cut inside, but never inside a character.
  return end > 0 ? head.slice(0, end) : head.slice(0, LONGEST_WHAT).replace(/[\ud800-\udbff]$/, '');
}

/**
 * The titles of the facts `services`, then their contents, without what holds a person. `names` are
 * the business's own names and, because these are texts of `services`, the city of its address.
 */
export function whatOf(
  facts: readonly BusinessFact[],
  names: readonly string[],
): Found<string> | null {
  const services = facts.filter((fact) => fact.category === 'services');
  if (services.length === 0) return null;
  const known = smallWordsIn(
    facts.flatMap((fact) => {
      const { title, content } = passagesOf(fact);
      return [title.text, content.text];
    }),
  );
  const own = [...new Set([...names, ...brandsIn(facts, names)])];
  const persons = personsBy({ kind: 'services', names: own, known });
  const kept = (part: 'title' | 'content') =>
    services.flatMap((fact) => {
      const text = withoutPersonsIn(passagesOf(fact)[part], persons).trim();
      return text === '' ? [] : [{ id: fact.id, text }];
    });
  const titles = kept('title');
  const contents = kept('content');

  let joined = '';
  const starts: { id: string; from: number }[] = [];
  const add = (parts: typeof titles, first: string, between: string) =>
    parts.forEach(({ id, text }, at) => {
      if (joined !== '') joined += at === 0 ? first : between;
      starts.push({ id, from: joined.length });
      joined += text;
    });
  add(titles, '', ', ');
  add(contents, '. ', ' ');

  const value = cut(joined);
  if (value === '') return null;
  const used = starts.filter(({ from }) => from < value.length).map(({ id }) => id);
  return { value, factIds: [...new Set(used)] };
}

// --- Whom it serves ------------------------------------------------------------------------------

const MOST_CUSTOMERS = 3;
const SHOWN_IN = new Set(['differentiators', 'reviews']);
const shownBy = finder({ words: customers.flatMap((group) => group.shownBy), signs: [] });
const groupOf = new Map(
  customers.flatMap((group) => group.shownBy.map((entry) => [comparable(entry), group] as const)),
);

/** Our own words for the groups the facts speak of, in the order they first appear. */
export function customersOf(
  facts: readonly BusinessFact[],
  language: 'en' | 'es',
): Found<string> | null {
  const found = new Map<(typeof customers)[number], string[]>();
  for (const fact of facts) {
    if (!SHOWN_IN.has(fact.category)) continue;
    const { title, content } = passagesOf(fact);
    for (const { text } of [title, content]) {
      for (const { first, end } of shownBy(text)) {
        const entry = text.words.slice(first, end).map((word) => word.text);
        const group = groupOf.get(entry.join(' '));
        if (!group) continue;
        const ids = found.get(group) ?? [];
        if (ids.at(-1) !== fact.id && !ids.includes(fact.id)) ids.push(fact.id);
        found.set(group, ids);
      }
    }
  }
  const first = [...found].slice(0, MOST_CUSTOMERS);
  if (first.length === 0) return null;
  return {
    value: first.map(([group]) => group[language]).join(', '),
    factIds: [...new Set(first.flatMap(([, ids]) => ids))],
  };
}
