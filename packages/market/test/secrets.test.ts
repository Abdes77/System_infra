// @vitest-environment node
// 1,000 documents from seeds, each with a marked secret, and none accepted without an issue. In one
// half the secret is an extra member at every place a member can stand; the parser refuses it. In the
// other half it stands in a free text of a listing; `listingTextIssues` names the text.
import { describe, expect, it } from 'vitest';
import {
  type ListingDoc,
  listingTextIssues,
  type Parsed,
  parseDealTerms,
  parseListing,
  parseProfile,
  parseWanted,
  type TextIssueKind,
} from '../src/index.ts';
import { type Chance, chance } from './chance.ts';
import { dealTerms, listingDoc, marketProfile, wantedDoc } from './documents.ts';

type Path = readonly (string | number)[];

const KINDS = ['identifier', 'phone', 'email', 'web'] as const satisfies readonly TextIssueKind[];
type Kind = (typeof KINDS)[number];

const LETTERS = [...'ABCDEFGHJKLMNPRSTUVWXYZ'];
const DIGITS = [...'0123456789'];
const some = (c: Chance, signs: readonly string[], length: number) =>
  Array.from({ length }, () => c.pick(signs)).join('');

/** Each secret holds a letter where its kind has letters, and a digit, so that every way changes it. */
const SECRETS: Record<Kind, (c: Chance, short: boolean) => string> = {
  identifier(c, short) {
    const length = short ? 5 : c.int(5, 17);
    return `${c.pick(LETTERS)}${some(c, [...LETTERS, ...DIGITS], length - 2)}${c.pick(DIGITS)}`;
  },
  phone(c, short) {
    // No number that can be dialled goes on with a 0 after its `0`, `00` or `+`.
    const rest = (min: number, max: number) =>
      `${c.int(1, 9)}${some(c, DIGITS, c.int(min, max) - 1)}`;
    if (short) return `0${rest(6, 9)}`;
    return c.pick([`0${rest(6, 14)}`, `00${rest(5, 13)}`, `+${rest(7, 15)}`, `7${rest(8, 14)}`]);
  },
  email(c, short) {
    if (short) return `a${c.int(0, 9)}@b.${c.pick(['se', 'com'])}`;
    const box = `${c.pick(['box', 'first.last', 'yard+sales'])}${c.int(0, 99)}`;
    return `${box}@${c.pick(['mail', 'post-room'])}.example${c.pick(['', '.com', '.co.uk'])}`;
  },
  web(c, short) {
    if (short) return `b${c.int(0, 9)}.${c.pick(['se', 'com', 'net'])}`;
    const host = `yard${c.int(0, 99)}`;
    return c.pick([
      `https://${host}.example/list?x=1`,
      `http://${host}.example`,
      `www.${host}.example`,
      `${host}.${c.pick(['com', 'se', 'shop', 'co.uk'])}`,
    ]);
  },
};

const between = (sign: string) => (secret: string) => [...secret].join(sign);
const digitsFrom = (zero: number) => (secret: string) =>
  secret.replace(/\d/g, (digit) => String.fromCodePoint(zero + Number(digit)));
const middle = (secret: string, sign: string) => {
  const half = Math.ceil(secret.length / 2);
  return `${secret.slice(0, half)}${sign}${secret.slice(half)}`;
};

const NO_CASE = 'a telephone number has no letters';
const SPELLED = 'an address in pieces is only promised with its signs spelled, as (at) and (dot)';
const ADDRESS = { email: SPELLED, web: SPELLED };

/** The 12 ways to write a secret, and the kinds that cannot take one, each with the reason. */
const WAYS: Record<
  string,
  { write: (secret: string, c: Chance) => string; not?: Partial<Record<Kind, string>> }
> = {
  'as it is': { write: (secret) => secret },
  'other case': {
    write: (secret) => (/[a-z]/.test(secret) ? secret.toUpperCase() : secret.toLowerCase()),
    not: { phone: NO_CASE },
  },
  'spaces between all signs': { write: between(' '), not: ADDRESS },
  dashes: { write: (secret, c) => between(c.pick(['-', '–']))(secret), not: ADDRESS },
  dots: { write: between('.'), not: ADDRESS },
  slashes: { write: between('/'), not: ADDRESS },
  'over two words': { write: (secret) => middle(secret, ' '), not: ADDRESS },
  'a line feed inside': { write: (secret) => middle(secret, '\n'), not: ADDRESS },
  'full-width digits and letters': {
    write: (secret) =>
      secret.replace(/[!-~]/g, (sign) => String.fromCodePoint(sign.charCodeAt(0) + 0xfee0)),
  },
  'Arabic-Indic digits': { write: digitsFrom(0x660) },
  'Devanagari digits': { write: digitsFrom(0x966) },
  'characters without width between': {
    write: (secret, c) =>
      between(c.pick(['\u200b', '\u200c', '\u200d', '\u2060', '\ufeff', '\u00ad']))(secret),
  },
};

const LINE_FEED = 'a line feed inside';
type Writing = { kind: Kind; way: string };
const WRITINGS: Writing[] = Object.entries(WAYS).flatMap(([way, { not }]) =>
  KINDS.filter((kind) => not?.[kind] === undefined).map((kind) => ({ kind, way })),
);

function secretOf(c: Chance, { kind, way }: Writing, short = false) {
  const secret = SECRETS[kind](c, short);
  return { secret, written: (WAYS[way] as (typeof WAYS)[string]).write(secret, c) };
}

/** Counts what was used, and tells what of a list never was. */
function tally() {
  const used = new Map<string, number>();
  return {
    add: (name: string) => used.set(name, (used.get(name) ?? 0) + 1),
    never: (names: readonly string[]) => names.filter((name) => !used.has(name)),
    names: () => [...used.keys()].sort(),
    print: () => [...used].map(([name, times]) => `${name} ${times}`).join(', '),
  };
}

/** Every string within `value`, at any depth. */
function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (typeof value !== 'object' || value === null) return [];
  return Object.values(value).flatMap(strings);
}

const bare = (s: string) =>
  s
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase();

/** An answer that holds the secret, as it was written or without the signs between. */
const tells = (answer: unknown, secret: string, written: string) =>
  strings(answer).some((s) => s.includes(written) || bare(s).includes(bare(secret)));

const HALF = 500;
const BLOCK = 100;
const BLOCKS = Array.from({ length: HALF / BLOCK }, (_, i) => i * BLOCK);

describe('the ways', () => {
  it('are 12, and each kind that cannot take one is named with the reason', () => {
    expect(Object.keys(WAYS)).toHaveLength(12);
    const left = Object.entries(WAYS).flatMap(([way, { not }]) =>
      Object.keys(not ?? {}).map((kind) => `${way}: ${kind}`),
    );
    expect(left).toHaveLength(13);
    expect(WRITINGS).toHaveLength(12 * 4 - 13);
  });
});

describe('a secret as an extra member', () => {
  type Source = {
    make: (seed: number) => object;
    parse: (input: unknown) => Parsed<object>;
    /** Every object and list of the document; `*` is a language or a place in a list. */
    places: readonly string[];
  };
  const PROFILE = ['', 'address', 'address.lines'];
  const under = (name: string) => PROFILE.map((place) => (place ? `${name}.${place}` : name));
  const SOURCES: Record<string, Source> = {
    listing: {
      make: listingDoc,
      parse: parseListing,
      places: [
        ...['', 'words', 'classWord', 'usage', 'facts', 'facts.*', 'facts.*.label'],
        ...['facts.*.value', 'equipment', 'price', 'place'],
      ],
    },
    wanted: {
      make: wantedDoc,
      parse: parseWanted,
      places: ['', 'words', 'classKeys', 'models', 'usageMax', 'priceMax', 'countries'],
    },
    profile: { make: marketProfile, parse: parseProfile, places: PROFILE },
    terms: {
      make: dealTerms,
      parse: parseDealTerms,
      places: ['', 'words', ...under('seller'), ...under('buyer'), 'fee'],
    },
  };
  const ALL_PLACES = Object.entries(SOURCES).flatMap(([name, { places }]) =>
    places.map((place) => `${name}: ${place}`),
  );

  // No name has the form of a language: in a map of languages such a name is a language, and its text
  // is searched like any other (the second half).
  const NAMES = [
    ...['serial', 'cost', 'note', 'Words', 'price ', 'x', '', '0x', 'hidden_name'],
    ...['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'then'],
  ];
  const SHAPES: Record<string, (written: string) => unknown> = {
    'the secret alone': (written) => written,
    'in an object': (written) => ({ value: written }),
    'in a list': (written) => [written],
    'deep inside': (written) => ({ words: { en: [{ value: written }] } }),
  };

  const placeOf = (path: Path) => path.map((p) => (typeof p === 'number' ? '*' : p)).join('.');

  /** Every object and list within `value` with its path. */
  function holders(value: unknown, path: Path = []): { holder: object; path: Path }[] {
    if (typeof value !== 'object' || value === null) return [];
    const inner = Object.entries(value).flatMap(([name, entry]) =>
      holders(entry, [...path, Array.isArray(value) ? Number(name) : name]),
    );
    return [{ holder: value, path }, ...inner];
  }

  /** The first document from `seed` on that has the place, and one such place in it. */
  function documentWith(source: Source, place: string, seed: number, c: Chance) {
    for (let at = seed; ; at += 1_000) {
      const doc = structuredClone(source.make(at));
      const found = holders(doc).filter(({ path }) => placeOf(path) === place);
      if (found.length > 0) return { doc, ...c.pick(found) };
    }
  }

  const used = { ways: tally(), places: tally(), names: tally(), shapes: tally() };
  let made = 0;
  let accepted = 0;

  it.each(BLOCKS)('is refused in the 100 documents from %i', (from) => {
    const wrong: string[] = [];
    for (let i = from; i < from + BLOCK; i += 1) {
      const c = chance(i);
      const name = Object.keys(SOURCES)[i % 4] as string;
      const source = SOURCES[name] as Source;
      const turn = Math.floor(i / 4);
      const place = source.places[turn % source.places.length] as string;
      const writing = WRITINGS[i % WRITINGS.length] as Writing;
      const { secret, written } = secretOf(c, writing);
      const { doc, holder, path } = documentWith(source, place, i, c);
      // The document without the secret is a good one, so nothing but the secret is refused.
      expect(source.parse(doc).ok).toBe(true);
      const member = NAMES[turn % NAMES.length] as string;
      const shape = c.pick(Object.keys(SHAPES));
      Object.defineProperty(holder, member, {
        value: SHAPES[shape]?.(written),
        enumerable: c.next() < 0.9,
        configurable: true,
        writable: true,
      });
      const answer = source.parse(doc);
      made += 1;
      if (answer.ok) accepted += 1;
      const named =
        !answer.ok &&
        answer.issues.some(
          (issue) =>
            (issue.code === 'unknown_member' || issue.code === 'bad_language') &&
            JSON.stringify(issue.path) === JSON.stringify([...path, member]),
        );
      const what = `${i}: ${name}, member ${JSON.stringify(member)} at "${place}", ${writing.way}`;
      if (!named) wrong.push(`${what}: ${JSON.stringify(answer).slice(0, 300)}`);
      if (tells(answer, secret, written)) wrong.push(`${what}: told`);
      used.ways.add(writing.way);
      used.places.add(`${name}: ${place}`);
      used.names.add(member);
      used.shapes.add(shape);
    }
    expect(wrong).toEqual([]);
  });

  it('was never accepted, in every way and at every place', () => {
    console.log(`extra members: ${accepted} of ${made} accepted; ${used.ways.print()}`);
    console.log(used.places.print());
    expect([accepted, made]).toEqual([0, HALF]);
    expect(used.ways.never(Object.keys(WAYS))).toEqual([]);
    expect(used.places.never(ALL_PLACES)).toEqual([]);
    expect(used.names.never(NAMES)).toEqual([]);
    expect(used.shapes.never(Object.keys(SHAPES))).toEqual([]);
  });

  it('has every object and list of the documents among its places', () => {
    const found = new Set<string>();
    for (const [name, { make }] of Object.entries(SOURCES)) {
      for (let seed = 0; seed < 100; seed += 1) {
        for (const { path } of holders(make(seed))) found.add(`${name}: ${placeOf(path)}`);
      }
    }
    expect([...found].sort()).toEqual([...ALL_PLACES].sort());
  });
});

describe('a secret in a free text of a listing', () => {
  const LANGUAGES = ['en', 'ar', 'ar-XB', 'sv', 'deu'];

  /** Every free text of a listing: how long it may be, and where it stands in a document. */
  const PLACES: Record<string, { max: number; path: (doc: ListingDoc, c: Chance) => Path | null }> =
    {
      words: { max: 120, path: (doc, c) => ['words', languageOf(doc.words, c)] },
      classWord: { max: 60, path: (doc, c) => ['classWord', languageOf(doc.classWord, c)] },
      maker: { max: 80, path: () => ['maker'] },
      model: { max: 80, path: () => ['model'] },
      variant: { max: 80, path: () => ['variant'] },
      'usage.unit': { max: 10, path: ({ usage }) => (usage ? ['usage', 'unit'] : null) },
      colour: { max: 80, path: () => ['colour'] },
      'facts.label': { max: 60, path: (doc, c) => factOf(doc, c, 'label') },
      'facts.value': { max: 200, path: (doc, c) => factOf(doc, c, 'value') },
      equipment: {
        max: 120,
        path: ({ equipment }, c) =>
          equipment.length > 0 ? ['equipment', c.int(0, equipment.length - 1)] : null,
      },
      condition: { max: 4_000, path: () => ['condition'] },
      'place.region': { max: 80, path: () => ['place', 'region'] },
    };
  const languageOf = (text: object, c: Chance) => c.pick(Object.keys(text));
  function factOf({ facts }: ListingDoc, c: Chance, part: 'label' | 'value'): Path | null {
    if (facts.length === 0) return null;
    const at = c.int(0, facts.length - 1);
    return ['facts', at, part, languageOf(facts[at]?.[part] ?? {}, c)];
  }

  /** Why a writing is not tried at a place, or null when it is. */
  function leftOut(place: string, { kind, way }: Writing): string | null {
    if (way === LINE_FEED && place !== 'condition') return 'only the condition keeps a line feed';
    const isLong = !/as it is|case|width|Indic|Devanagari/.test(way);
    if (place === 'usage.unit' && kind !== 'identifier' && isLong) {
      return 'a unit has 10 characters, and this is longer';
    }
    return null;
  }

  const EVERY = Object.keys(PLACES).flatMap((place) =>
    WRITINGS.filter((writing) => leftOut(place, writing) === null).map((writing) => ({
      place,
      ...writing,
    })),
  );
  // Only the condition takes a line feed, so those cases come ten times more.
  const CASES = [
    ...EVERY,
    ...Array.from({ length: 10 }, () => EVERY.filter(({ way }) => way === LINE_FEED)).flat(),
  ];

  function putAt(doc: ListingDoc, path: Path, text: string): ListingDoc {
    const copy = structuredClone(doc);
    const holder = path.slice(0, -1).reduce<unknown>((at, name) => (at as never)[name], copy);
    (holder as Record<string | number, unknown>)[path.at(-1) as string] = text;
    return copy;
  }

  const used = { ways: tally(), places: tally(), languages: tally(), cases: tally() };
  let made = 0;
  let accepted = 0;

  it('has a case for every way and every place, and fewer cases than documents', () => {
    expect(CASES.length).toBeLessThanOrEqual(HALF);
  });

  it.each(BLOCKS)('is named in the 100 listings from %i', (from) => {
    const wrong: string[] = [];
    for (let i = from; i < from + BLOCK; i += 1) {
      const c = chance(10_000 + i);
      const { place, kind, way } = CASES[i % CASES.length] as (typeof CASES)[number];
      const { max, path: pathIn } = PLACES[place] as (typeof PLACES)[string];
      let base = listingDoc(20_000 + i);
      let path = pathIn(base, c);
      for (let seed = 30_000 + i; !path; seed += 1_000) {
        base = listingDoc(seed);
        path = pathIn(base, c);
      }
      const { secret, written } = secretOf(c, { kind, way }, max === 10);
      const room = Math.min(12, Math.floor((max - [...written].length - 10) / 2));
      const other = [...(listingDoc(i).words.en ?? '')].slice(0, Math.max(0, room)).join('').trim();
      // Up to 15 digits in a row are a number. One without `0` or `+` has no other sign of where it
      // begins, so a word parts it from digits next to it.
      const word = secret.startsWith('7') ? ' lot' : '';
      const before = `${other}${word} ${written}`;
      const text = room < 1 ? written : c.pick([`${before}${word} ${other}`, before, written]);
      const doc = putAt(base, path, text);
      const read = parseListing(doc);
      const what = `${i}: ${kind}, ${way}, at ${place}, ${JSON.stringify(text)}`;
      if (!read.ok) wrong.push(`${what}: not a listing, ${JSON.stringify(read.issues)}`);
      made += 1;
      // As somebody types it, and as the parser gives it back.
      const names = [doc, ...(read.ok ? [read.value] : [])].map((given) => {
        const issues = listingTextIssues(given, {
          identifiers: kind === 'identifier' ? [secret] : [],
        });
        if (tells(issues, secret, written)) wrong.push(`${what}: told`);
        const own = issues.filter((issue) => JSON.stringify(issue.path) === JSON.stringify(path));
        if (given === doc) {
          const at = text.indexOf(written);
          const end = at + written.length;
          // With digits next to it that make a row of more than 15, where a number ends is a guess.
          const isLong = kind === 'phone' && (text.match(/\p{Nd}/gu) ?? []).length > 15;
          const hit = own.some(
            (issue) =>
              issue.kind === kind &&
              (isLong
                ? issue.at < end && issue.at + issue.length > at
                : issue.at <= at && issue.at + issue.length >= end),
          );
          if (!hit) wrong.push(`${what}: not marked, ${JSON.stringify(own)}`);
        }
        return own.some((issue) => issue.kind === kind);
      });
      if (names.includes(false)) {
        accepted += 1;
        wrong.push(`${what}: not named`);
      }
      used.ways.add(way);
      used.places.add(place);
      used.cases.add(`${place}, ${kind}, ${way}`);
      const language = path.at(-1);
      if (typeof language === 'string' && LANGUAGES.includes(language))
        used.languages.add(language);
    }
    expect(wrong).toEqual([]);
  });

  it('was never accepted, in every way, at every place and in every language', () => {
    console.log(`free texts: ${accepted} of ${made} accepted; ${used.ways.print()}`);
    console.log(used.places.print());
    expect([accepted, made]).toEqual([0, HALF]);
    expect(used.ways.never(Object.keys(WAYS))).toEqual([]);
    expect(used.places.never(Object.keys(PLACES))).toEqual([]);
    expect(used.languages.never(LANGUAGES)).toEqual([]);
    expect(used.cases.names()).toHaveLength(EVERY.length);
  });
});
