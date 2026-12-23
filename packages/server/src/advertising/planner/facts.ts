// What code reads out of the facts of a business (Q41.1405; autobuild/steps/TADA-brief-rules.md,
// "Language", "Customers" and "What, brands"): its language, what it does, whom it serves and its
// brands. Pure. Where a rule cannot decide, the answer is null.
import { comparable } from '@erp/knowledge';
import type { BusinessFact } from './knowledge.ts';
import { isPersonal, withoutPersons } from './persons.ts';
import type { Found } from './proven.ts';
import { finder, read, sentencesOf } from './sentences.ts';
import customers from './words/customers.json' with { type: 'json' };
import languages from './words/languages.json' with { type: 'json' };

export type FactLanguage = 'en' | 'es' | 'other';

const LISTS: readonly [FactLanguage, ReadonlySet<string>][] = [
  ['en', new Set(languages.en.map(comparable))],
  ['es', new Set(languages.es.map(comparable))],
  ['other', new Set(languages.other.map(comparable))],
];

/** The one with more than each of the others; a tie or nothing at all: null. */
function leader(counts: readonly [FactLanguage, number][]): FactLanguage | null {
  const [first, second] = counts.toSorted((a, b) => b[1] - a[1]);
  return first && first[1] > (second?.[1] ?? 0) ? first[0] : null;
}

function voteOf({ title, content }: BusinessFact): FactLanguage | null {
  const text = `${title}\n${content}`;
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  const latin = text.match(/\p{Script=Latin}/gu)?.length ?? 0;
  if (letters - latin > letters / 2) return 'other';
  const words = comparable(text).split(' ');
  return leader(
    LISTS.map(([language, list]) => [language, words.filter((word) => list.has(word)).length]),
  );
}

/** 'other' is clearly another language; null is no clear answer, which the caller may fill. */
export function languageOf(facts: readonly BusinessFact[]): FactLanguage | null {
  const votes = facts.map(voteOf);
  return leader(
    LISTS.map(([language]) => [language, votes.filter((vote) => vote === language).length]),
  );
}

// --- Brands --------------------------------------------------------------------------------------

const LONGEST_BRAND = 40;
const MOST_BRANDS = 60;
/** Between two names of a list. */
const BETWEEN = /[,;&]|(?<!\S)(?:and|y)(?!\S)/iu;
const EDGES = /^[^\p{L}\p{N}]+|(?<![^\p{L}\p{N}])[^\p{L}\p{N}]+$/gu;

/** The last run of words of the piece that start with a capital or a digit, or null. */
function nameIn(piece: string, opens: boolean): string | null {
  const tokens = piece.split(/\s+/).filter(Boolean);
  let run: string[] = [];
  let start = 0;
  let last: { words: string[]; start: number } | null = null;
  let broken = true;
  /** Where the first word stands: a bullet or a dash before it is none. */
  let opening = -1;
  let count = 0;
  tokens.forEach((token, at) => {
    const word = token.replaceAll(EDGES, '');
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
  // A telephone number or an e-mail address is no brand (Q41.1405), and as one it would stay in
  // `what`. In lower case nothing else of a name reads as a person: "John Deere" stays.
  const reachable = isPersonal(name.toLowerCase(), { kind: 'services', names: [] });
  return /\p{L}/u.test(name) && !reachable ? name : null;
}

/** The names the caller gives, then those the facts `brands` list; equal ones once. */
export function brandsIn(facts: readonly BusinessFact[], names: readonly string[]): string[] {
  const listed = facts
    .filter((fact) => fact.category === 'brands')
    .flatMap((fact) => sentencesOf(fact.content))
    .flatMap(({ text }) => text.split(BETWEEN).map((piece, at) => nameIn(piece, at === 0)));
  const found = new Map<string, string>();
  for (const given of [...names, ...listed]) {
    const name = given?.trim() ?? '';
    const key = comparable(name);
    if (key === '' || name.length > LONGEST_BRAND || found.has(key)) continue;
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
  const rules = { kind: 'services' as const, names: [...names, ...brandsIn(facts, names)] };
  const kept = (part: 'title' | 'content') =>
    services.flatMap((fact) => {
      const text = withoutPersons(fact[part], rules).trim();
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
  for (const { id, category, title, content } of facts) {
    if (!SHOWN_IN.has(category)) continue;
    for (const part of [title, content]) {
      const text = read(part);
      for (const { first, end } of shownBy(text)) {
        const entry = text.words.slice(first, end).map((word) => word.text);
        const group = groupOf.get(entry.join(' '));
        if (!group) continue;
        const ids = found.get(group) ?? [];
        if (!ids.includes(id)) found.set(group, [...ids, id]);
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
