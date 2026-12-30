// @vitest-environment node
// Whatever comes in, a parser answers: 20,000 values from seeds to each of the four, none of which
// makes it throw, takes it more than 5 ms or is told in an issue. The largest input made here holds
// a text or a list of 1,000,000 and 10,000 members in all its objects together; more is for the
// limit on a request's size. The time of a call is its CPU time, or its time by the clock where that is
// less: neither is ever under what the parser takes, and a pause of the machine is in one of them only.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  type Parsed,
  parseDealTerms,
  parseListing,
  parseProfile,
  parseWanted,
} from '../src/index.ts';
import { type Chance, chance } from './chance.ts';
import { dealTerms, listingDoc, marketProfile, wantedDoc } from './documents.ts';

type Members = Record<PropertyKey, unknown>;
type Kind = { parse: (input: unknown) => Parsed<object>; make: (seed: number) => object };

const KINDS: Record<string, Kind> = {
  listing: { parse: parseListing, make: listingDoc },
  wanted: { parse: parseWanted, make: wantedDoc },
  profile: { parse: parseProfile, make: marketProfile },
  terms: { parse: parseDealTerms, make: dealTerms },
};

const VALUES = 20_000;
const BLOCK = 1_000;
const MOST_MS = 5;
const MOST_UNITS = 1_000_000;
const MOST_ENTRIES = 1_000_000;
const MOST_MEMBERS = 10_000;

/** What a text is made of: letters, marks in a costly order, what is taken out, halves of pairs. */
const UNITS = [
  ...['a', 'é', '中', 'e\u0301', '\u0301\u0323', `a${'\u0301\u0323'.repeat(15)}`, '\u0344'],
  ...['\u200b', 'a\u200b', '\0', '\t\n', '\u200b\n\0', ' ', '\ud800', '\udc00\ud800', '😀'],
  ...['\u{1d165}', `b${'\u{1d165}'.repeat(15)}`, 'ﷺ', '\u1100\u1161\u11a8', '\u202e', '0', '"\\'],
];
const LENGTHS = [
  ...[1, 2, 3, 10, 11, 31, 60, 120, 121, 480, 481, 1_200, 1_201, 4_000, 4_001, 10_000],
  ...[16_000, 40_000, 40_001, 131_072, 131_073, 1_000_000],
];

const made = new Map<string, string>();
/** A text of `length` units; the same one is made once. */
function textOf(unit: string, length: number): string {
  const key = `${length} ${unit}`;
  const known = made.get(key);
  if (known !== undefined) return known;
  const text = unit.repeat(Math.ceil(length / unit.length)).slice(0, length);
  if (length >= 1_000) made.set(key, text);
  return text;
}

const HUGE = { dense: new Array(MOST_ENTRIES).fill('x'), sparse: new Array(MOST_ENTRIES) };

/** Names that a proxy below makes up, which no walk through the value would find. */
const MADE_UP = ['made up', 'next'];

const thrown = (c: Chance) =>
  c.pick<unknown>([new Error('a value of the input'), undefined, null, 'a value of the input']);
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable<object>({}, {});
  revoke();
  return proxy;
};

/** The larger ones take longest to make and to read, so they come less often: over 900 times each. */
const SIZES = [MOST_MEMBERS - 500, 5_001, 4_900, 2_000, 101, 101, 101, 50, 50, 50, 1, 1, 0];
const wides = new Map<string, Members>();
/** An object of many members. The same one is made once: no parser changes it, and no shape here does. */
function wideOf(size: number, names: string, hasPrototype: boolean): Members {
  const key = `${size} ${names} ${hasPrototype}`;
  let value = wides.get(key);
  if (value === undefined) {
    value = hasPrototype ? {} : (Object.create(null) as Members);
    for (let i = 0; i < size; i += 1) {
      value[names === 'symbol' ? Symbol(`s${i}`) : `${names}${i}`] = i % 7 === 0 ? 'a value' : i;
    }
    wides.set(key, value);
  }
  return value;
}

/** What a value is made with. It keeps count, so that no value is larger than is said above. */
function maker(c: Chance, anything: readonly unknown[]) {
  // A document of the generator has fewer than 500 members itself.
  const left = { units: MOST_UNITS, entries: MOST_ENTRIES, members: MOST_MEMBERS - 500 };
  const take = (what: keyof typeof left, wish: number) => {
    const size = Math.min(wish, left[what]);
    left[what] -= size;
    return size;
  };

  const text = (lengths = LENGTHS) => textOf(c.pick(UNITS), take('units', c.pick(lengths)));

  const scalar = () =>
    c.pick<unknown>([
      ...[undefined, null, true, 0, -0, -1, 1.5, 1e300, 2 ** 53, Number.NaN, 7n, '', 'x'],
      ...[Number.POSITIVE_INFINITY, Symbol('a value'), () => 1, class {}, new Date(0), /x/],
      ...[new Map([['a', 1]]), new Set([1]), new Uint8Array(4), new String('x'), new Number(1)],
      ...[Object.create({ inherited: 1 }), new (class Place {})(), Object.freeze({}), []],
    ]);

  const list = () => {
    const length = c.pick([0, 1, 11, 41, 201, 2_000, 4_999, 5_001, 100_000, MOST_ENTRIES]);
    if (length === MOST_ENTRIES) {
      if (left.entries < MOST_ENTRIES) return [];
      left.entries = 0;
      return c.pick([HUGE.dense, HUGE.sparse, new Proxy(HUGE.dense, {})]);
    }
    const entries = new Array<unknown>(take('entries', length));
    const fill = c.pick<unknown>([undefined, 1, 'x', null, {}, [], text([1, 120, 480])]);
    if (c.next() < 0.7) entries.fill(fill);
    if (c.next() < 0.2) Object.assign(entries, { extra: 'a value', [-1]: 1, '01': 1 });
    return entries;
  };

  const wide = () => {
    const wish = Math.min(c.pick(SIZES.slice(0, -1)), left.members);
    const size = take('members', SIZES.find((one) => one <= wish) ?? 0);
    const long = 'n'.repeat(c.pick([1, 1, 41, 200]));
    return wideOf(size, c.pick(['symbol', '', long, long]), c.next() < 0.5);
  };

  const named = () => {
    const value: Members = {};
    for (const name of ['constructor', 'toString', 'hasOwnProperty', '', 'format', 'words']) {
      if (c.next() < 0.6) value[name] = c.pick(anything);
    }
    // An own member of this name, as `JSON.parse` makes one.
    Object.defineProperty(value, '__proto__', { value: { cost: 'a value' }, enumerable: true });
    take('members', 8);
    return value;
  };

  const deep = () => {
    let value = c.pick([scalar, wide, thrower, () => Object.assign([], { a: 1, b: 2, c: 3 })])();
    const name = c.pick(['a', 'words', 'a name that is longer than forty characters are']);
    const isList = c.next() < 0.3;
    const depth = take(
      'members',
      c.pick([...[5, 19, 20, 21, 5, 19, 20, 21], 200, 2_400, 4_800, MOST_MEMBERS]),
    );
    for (let i = 0; i < depth; i += 1) value = isList ? [value] : { [name]: value };
    return value;
  };

  const cycle = () => {
    const value: Members = { list: [], text: 'x' };
    (value.list as unknown[]).push(value, value.list);
    value[c.pick(['self', 'words', 'a'])] = value;
    take('members', 3);
    return value;
  };

  /** It goes on for ever, and costs nothing to make, so that only the parser is measured. */
  const endless = {
    get next(): object {
      return endless;
    },
  };

  function thrower(): unknown {
    const what = thrown(c);
    const fail = () => {
      throw what;
    };
    const base = c.pick([() => ({ a: 1, b: 'a value' }), () => ['a value', 2], () => fail])();
    const length = c.pick<unknown>([-1, 1.5, Number.NaN, 2 ** 32, 1e300, '3', null, {}, 3]);
    return c.pick<() => unknown>([
      () => Object.defineProperty(base, 'a', { get: fail, enumerable: true, configurable: true }),
      () => Object.defineProperty(['x', 'y'], 1, { get: fail, enumerable: true }),
      () => new Proxy(base, { ownKeys: fail }),
      () => new Proxy(base, { getPrototypeOf: fail }),
      () => new Proxy(base, { get: fail }),
      () => new Proxy(base, { getOwnPropertyDescriptor: fail }),
      () => new Proxy(base, { has: fail, set: fail, defineProperty: fail }),
      // Keys that a proxy may not name, a prototype that throws, a list with an odd length.
      () => new Proxy(base, { ownKeys: () => ['a', 'a'] }),
      () => new Proxy({}, { ownKeys: () => ['made up'], get: () => c.pick(anything) }),
      () => Object.create(new Proxy({}, { getPrototypeOf: fail, getOwnPropertyDescriptor: fail })),
      () => new Proxy([], { get: (_, name) => (name === 'length' ? length : 'a value') }),
      () => ({ toString: fail, valueOf: fail, toJSON: fail, [Symbol.toPrimitive]: fail }),
      revoked,
      () => endless,
    ])();
  }

  const any = () =>
    c.pick<() => unknown>([
      ...Array.from({ length: 6 }, () => () => c.pick(anything)),
      ...[scalar, scalar, scalar, scalar, text, list, wide, named, deep, cycle, thrower],
    ])();

  return { ...{ take, text, scalar, list, wide, named, deep, cycle, thrower, any } };
}

/** Every object and list within a document. */
function holders(value: unknown): Members[] {
  if (typeof value !== 'object' || value === null) return [];
  return [value as Members, ...Object.values(value).flatMap(holders)];
}

type Shape = (c: Chance, make: ReturnType<typeof maker>, doc: object, kind: string) => unknown;

/** The shapes of a value; each comes as often as it stands here. */
const SHAPES: [name: string, shape: Shape][] = [
  ['anything', (_, make) => make.any()],
  ['anything', (_, make) => make.any()],
  ['a text', (_, make) => make.text()],
  ['a list', (_, make) => make.list()],
  ['many members', (_, make) => make.wide()],
  ['names of every object', (_, make) => make.named()],
  ['something deep', (_, make) => make.deep()],
  ['a cycle', (_, make) => make.cycle()],
  ['something that throws', (_, make) => make.thrower()],
  ...Array.from({ length: 12 }, (): [string, Shape] => [
    'a document with one to three members replaced',
    (c, make, doc) => {
      const members = holders(doc).flatMap((holder) =>
        Object.keys(holder).map((name) => ({ holder, name })),
      );
      for (let i = c.int(1, 3); i > 0; i -= 1) {
        const { holder, name } = c.pick(members);
        holder[name] = make.any();
      }
      return doc;
    },
  ]),
  [
    'a document with members too many',
    (c, make, doc) => {
      const holder = c.pick(holders(doc));
      Object.assign(holder, make.wide());
      return doc;
    },
  ],
  [
    'a document that throws',
    (c, make, doc) => {
      const holder = c.pick(holders(doc));
      const name = c.pick([...Object.keys(holder), 'more']);
      const get = () => {
        throw thrown(c);
      };
      if (c.next() < 0.5) Object.defineProperty(holder, name, { get, enumerable: true });
      else holder[name] = make.thrower();
      return doc;
    },
  ],
  [
    'a document full of text',
    (c, make, doc, kind) => {
      const unit = c.pick(UNITS);
      const length = c.pick([60, 120, 200, 240, 480, 800, 1_200]);
      const text = (most: number) => textOf(unit, make.take('units', Math.min(most, length)));
      const texts = (most: number) =>
        Object.fromEntries([...'abcdefghij'].map((letter) => [`x${letter}`, text(most)]));
      for (const holder of holders(doc)) {
        for (const [name, value] of Object.entries(holder)) {
          if (typeof value === 'string' && c.next() < 0.8) holder[name] = text(1_200);
        }
      }
      if (kind !== 'listing') return doc;
      const facts = c.int(0, 40);
      const more = {
        facts: Array.from({ length: facts }, () => ({ label: texts(600), value: texts(2_000) })),
        equipment: Array.from({ length: 200 }, () => text(1_200)),
      };
      return { ...listingDoc(c.int(0, 99)), ...more, condition: textOf(unit, 4_000) };
    },
  ],
];

const CODES = new Set([
  ...['unknown_member', 'missing', 'wrong_type', 'bad_format', 'empty', 'too_short', 'too_long'],
  ...['too_few', 'too_many', 'out_of_range', 'not_whole', 'bad_form', 'bad_day', 'bad_language'],
  ...['unknown_currency', 'not_text', 'names_nothing', 'years_reversed', 'too_large'],
  'not_readable',
]);

/** The names of the members of the four documents. */
const DOCUMENT_NAMES = new Set(
  Object.values(KINDS).flatMap(({ make }) =>
    Array.from({ length: 50 }, (_, seed) => make(seed)).flatMap((doc) =>
      holders(doc).flatMap((holder) => (Array.isArray(holder) ? [] : Object.keys(holder))),
    ),
  ),
);

/** The names of all members within a value, as far as it lets itself be read. */
function namesIn(value: unknown): Set<string> {
  const names = new Set(MADE_UP);
  const seen = new Set<unknown>();
  const open = [value];
  while (open.length > 0 && seen.size < 2 * MOST_MEMBERS) {
    const next = open.pop();
    if (typeof next !== 'object' || next === null || seen.has(next)) continue;
    seen.add(next);
    try {
      if (Array.isArray(next) && next.length > 10_000) continue;
      for (const name of Reflect.ownKeys(next)) {
        names.add(String(name));
        try {
          open.push((next as Members)[name]);
        } catch {
          // Its name is enough.
        }
      }
    } catch {
      // It has no names to tell.
    }
  }
  return names;
}

/** The path leads through own members of plain data: quicker to see than all names within a value. */
function leads(value: unknown, path: readonly (string | number)[]): boolean {
  let here = value;
  for (const name of path) {
    if (typeof here !== 'object' || here === null) return false;
    const member = Object.getOwnPropertyDescriptor(here, name);
    if (!member || !('value' in member)) return false;
    here = member.value;
  }
  return true;
}

/** What is wrong with an answer, whatever the question was; null when nothing is. */
function faultOf(answer: Parsed<object>, value: unknown): string | null {
  if (answer.ok) return typeof answer.value === 'object' ? null : 'no value';
  if (answer.issues.length === 0 || answer.issues.length > 100) return 'no issue, or too many';
  let names: Set<string> | undefined;
  for (const found of answer.issues) {
    if (Object.keys(found).join() !== 'path,code') return 'an issue has other members';
    if (!CODES.has(found.code)) return `the code ${found.code}`;
    for (const part of found.path) {
      if (typeof part === 'number') {
        if (!Number.isInteger(part) || part < 0 || part >= 5_000) return `the place ${part}`;
        continue;
      }
      if (DOCUMENT_NAMES.has(part)) continue;
      if (!names) {
        try {
          if (leads(value, found.path)) break;
        } catch {
          // A proxy that throws: its names are looked for as those of any other value.
        }
        names = namesIn(value);
      }
      // A long name is told by its first 40 characters.
      const isCut = [...part].length === 40;
      if (names.has(part) || (isCut && [...names].some((name) => name.startsWith(part)))) continue;
      return `told ${JSON.stringify(part)}`;
    }
  }
  return null;
}

describe('any value at all', () => {
  const seen = { calls: 0, threw: 0, slowest: 0, again: 0, shapes: new Map<string, number>() };

  const bases: Record<string, object[]> = {};
  const blocks = Object.keys(KINDS).flatMap((kind) =>
    Array.from({ length: VALUES / BLOCK }, (_, i) => ({ kind, from: i * BLOCK })),
  );

  it.each(blocks)(
    'is answered by the parser of a $kind, 1,000 from $from',
    async ({ kind, from }) => {
      const { parse, make } = KINDS[kind] as Kind;
      // The documents that are then changed; every value takes a copy of its own.
      bases[kind] ??= Array.from({ length: BLOCK }, (_, seed) => make(seed));
      const docs = bases[kind];
      const anything = await fc.sample(
        fc.oneof(
          fc.anything({
            withBigInt: true,
            withBoxedValues: true,
            withDate: true,
            withMap: true,
            withNullPrototype: true,
            withObjectString: true,
            withSet: true,
            withSparseArray: true,
            withTypedArray: true,
          }),
          fc.string({ unit: 'binary' }),
        ),
        { seed: from + 1, numRuns: 500 },
      );
      const wrong: string[] = [];
      for (let i = from; i < from + BLOCK; i += 1) {
        const c = chance(i);
        const [name, shape] = SHAPES[i % SHAPES.length] as (typeof SHAPES)[number];
        const value = shape(c, maker(c, anything), structuredClone(docs[i - from] as object), kind);
        const what = `value ${i}, ${name}`;
        let answer: Parsed<object> | undefined;
        const read = () => {
          const start = performance.now();
          answer = parse(value);
          return performance.now() - start;
        };
        /** The time of a call, or its CPU time where that is less. */
        const readAgain = () => {
          const before = process.cpuUsage();
          const clock = read();
          const { user, system } = process.cpuUsage(before);
          return Math.min(clock, (user + system) / 1_000);
        };
        seen.calls += 1;
        seen.shapes.set(name, (seen.shapes.get(name) ?? 0) + 1);
        try {
          let ms = read();
          // What else the machine did is not the parser's: the best of up to 15 more readings counts,
          // as in `speed.test.ts`. They are taken from half the limit on and end at the first under it,
          // so that the slowest one told is the parser's own.
          if (ms > MOST_MS / 2) seen.again += 1;
          for (let more = 15; more > 0 && ms > MOST_MS / 2; more -= 1) {
            ms = Math.min(ms, readAgain());
          }
          seen.slowest = Math.max(seen.slowest, ms);
          if (ms > MOST_MS) wrong.push(`${what}: ${ms.toFixed(1)} ms`);
        } catch {
          seen.threw += 1;
          wrong.push(`${what}: threw`);
        }
        const fault = answer && faultOf(answer, value);
        if (fault) wrong.push(`${what}: ${fault}`);
      }
      expect(wrong).toEqual([]);
    },
  );

  it('was answered 80,000 times, in every shape', () => {
    const shapes = [...seen.shapes].map(([name, times]) => `${name} ${times}`).join(', ');
    console.log(
      `calls ${seen.calls}, threw ${seen.threw}, slowest ${seen.slowest.toFixed(2)} ms, ` +
        `measured again ${seen.again}\n${shapes}`,
    );
    expect([seen.calls, seen.threw]).toEqual([4 * VALUES, 0]);
    expect([...seen.shapes.keys()].sort()).toEqual([...new Set(SHAPES.map(([n]) => n))].sort());
  });
});

describe('ten times the size', () => {
  /** Microseconds of CPU time of `times` calls. */
  const cpu = (call: () => unknown, times: number) => {
    const start = process.cpuUsage();
    for (let i = 0; i < times; i += 1) call();
    const used = process.cpuUsage(start);
    return used.user + used.system;
  };
  /** The best CPU time of one call, each of 7 readings long enough to last over 1 ms. */
  const best = (call: () => unknown) => {
    let times = 1;
    while (cpu(call, times) <= 1_000) times *= 2;
    const readings: number[] = [];
    while (readings.length < 7) {
      const used = cpu(call, times);
      if (used > 1_000) readings.push(used / times);
      else times *= 2;
    }
    return Math.min(...readings);
  };

  const members = (size: number, name: (i: number) => PropertyKey) => {
    const value: Members = {};
    for (let i = 0; i < size; i += 1) value[name(i)] = i;
    return value;
  };
  const chain = (size: number) => {
    let value: unknown = members(100, (i) => Symbol(`s${i}`));
    for (let i = 0; i < size; i += 1) value = { a: value };
    return value;
  };
  const listing = (change: object) => ({ ...listingDoc(5), ...change });

  type Case = [name: string, small: number, make: (size: number) => unknown];
  const everywhere: Case[] = [
    ['a list', 450, (size) => new Array(size).fill('x')],
    ['a huge list', 100_000, (size) => new Array(size).fill('x')],
    ['a huge sparse list', 100_000, (size) => new Array(size)],
    ['a list of objects', 450, (size) => Array.from({ length: size }, () => ({}))],
    ['a text', 13_000, (size) => 'a'.repeat(size)],
    ['a huge text', 100_000, (size) => 'a'.repeat(size)],
    ['members', 450, (size) => members(size, (i) => `m${i}`)],
    ['members of no name', 450, (size) => members(size, (i) => Symbol(`s${i}`))],
    ['more members', 1_000, (size) => members(size, (i) => `m${i}`)],
    ['a deep chain', 450, chain],
  ];
  const cases = Object.entries(KINDS).flatMap(([kind, { parse }]) =>
    everywhere.map(([name, small, make]) => ({ kind, name, small, make, parse })),
  );
  const inListing: Case[] = [
    ...UNITS.flatMap((unit): Case[] => [
      [
        `a condition of ${JSON.stringify(unit).slice(0, 20)}`,
        4_000,
        (size) => listing({ condition: textOf(unit, size) }),
      ],
    ]),
    ['a list of facts', 400, (size) => listing({ facts: new Array(size).fill(1) })],
    ['more members', 400, (size) => listing(members(size, (i) => `m${i}`))],
    ['languages', 400, (size) => listing({ words: members(size, (i) => `m${i}`) })],
    [
      'equipment',
      20,
      (size) => listing({ equipment: Array.from({ length: size }, () => 'e\u0301'.repeat(120)) }),
    ],
  ];
  for (const [name, small, make] of inListing) {
    cases.push({ kind: 'listing', name: `${name} in it`, small, make, parse: parseListing });
  }

  it.each(cases)(
    'of $name costs a $kind at most 20 times',
    ({ kind, name, small, make, parse }) => {
      const [one, ten] = [make(small), make(10 * small)];
      let a = best(() => parse(one));
      let b = best(() => parse(ten));
      // Near the limit both are read again: the least of all readings is what each one costs.
      for (let more = 5; more > 0 && b / a > 15; more -= 1) {
        a = Math.min(
          a,
          best(() => parse(one)),
        );
        b = Math.min(
          b,
          best(() => parse(ten)),
        );
      }
      console.log(`${kind}, ${name}: ${a.toFixed(1)} to ${b.toFixed(1)} us, ${(b / a).toFixed(1)}`);
      expect(b / a, `${a.toFixed(1)} and ${b.toFixed(1)} microseconds`).toBeLessThanOrEqual(20);
    },
  );
});
