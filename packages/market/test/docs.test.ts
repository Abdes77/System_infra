// @vitest-environment node
// What each document may hold: every limit at, under and over its edge, every refusal with its path
// and code, and the one form of bytes.
import { runInNewContext } from 'node:vm';
import * as fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import {
  bytesOf,
  cleanText,
  normName,
  type Parsed,
  parseDealTerms,
  parseListing,
  parseProfile,
  parseWanted,
  shownProfile,
} from '../src/index.ts';
import { dealTerms, listingDoc, marketProfile, wantedDoc } from './documents.ts';

type Path = (string | number)[];
type Parser = (input: unknown) => Parsed<object>;
type Kind = { parse: Parser; base: () => Record<string, unknown> };

const usage = { amount: '12.5', measure: 'hours', unit: 'h' };

const LISTING: Kind = {
  parse: parseListing,
  base: () => ({
    ...listingDoc(1),
    usage: { ...usage },
    facts: [{ label: { en: 'a' }, value: { en: 'b' } }],
    equipment: ['x'],
    condition: 'fine',
    price: { amount: 5, currency: 'SEK', tax: 'with' },
    availableFrom: '2027-01-01',
  }),
};
const WANTED: Kind = {
  parse: parseWanted,
  base: () => ({
    ...wantedDoc(1),
    text: 'fine',
    classKeys: ['k'],
    models: ['m1'],
    yearFrom: 2000,
    yearTo: 2001,
    usageMax: { ...usage },
    priceMax: { amount: 5, currency: 'SEK' },
    countries: ['SE'],
  }),
};
const PROFILE: Kind = {
  parse: parseProfile,
  base: () => ({ ...marketProfile(1), taxNumber: 't', phone: '1' }),
};
const TERMS: Kind = {
  parse: parseDealTerms,
  base: () => ({ ...dealTerms(1) }),
};

/** The document of `kind` with the member at `path` set, or taken away for `GONE`. */
const GONE = Symbol('gone');
function withAt(kind: Kind, path: Path, value: unknown): unknown {
  const doc = structuredClone(kind.base()) as Record<string | number, unknown>;
  let here = doc;
  for (const name of path.slice(0, -1)) here = here[name] as typeof here;
  const last = path.at(-1) as string | number;
  if (value === GONE) delete here[last];
  else here[last] = value;
  return doc;
}

function issuesOf(result: Parsed<object>) {
  return result.ok ? [] : result.issues;
}

/** `ok`, or the one issue of setting the member. */
function codeAt(kind: Kind, path: Path, value: unknown): string {
  const result = kind.parse(withAt(kind, path, value));
  if (result.ok) return 'ok';
  expect(result.issues).toHaveLength(1);
  return `${result.issues[0]?.code} ${result.issues[0]?.path.join('.')}`;
}

it('starts from documents that hold', () => {
  for (const kind of [LISTING, WANTED, PROFILE, TERMS]) {
    expect(issuesOf(kind.parse(kind.base()))).toEqual([]);
  }
});

const a = (n: number) => 'a'.repeat(n);

type TextCase = [string, Kind, Path, number, number];
const FREE: TextCase[] = [
  ['listing words', LISTING, ['words', 'en'], 3, 120],
  ['classWord', LISTING, ['classWord', 'en'], 1, 60],
  ['maker', LISTING, ['maker'], 1, 80],
  ['model', LISTING, ['model'], 1, 80],
  ['variant', LISTING, ['variant'], 1, 80],
  ['colour', LISTING, ['colour'], 1, 80],
  ['usage unit', LISTING, ['usage', 'unit'], 1, 10],
  ['fact label', LISTING, ['facts', 0, 'label', 'en'], 1, 60],
  ['fact value', LISTING, ['facts', 0, 'value', 'en'], 1, 200],
  ['equipment', LISTING, ['equipment', 0], 1, 120],
  ['condition', LISTING, ['condition'], 1, 4000],
  ['region', LISTING, ['place', 'region'], 1, 80],
  ['wanted words', WANTED, ['words', 'en'], 3, 120],
  ['wanted text', WANTED, ['text'], 1, 1000],
  ['wanted maker', WANTED, ['maker'], 1, 80],
  ['wanted model', WANTED, ['models', 0], 1, 80],
  ['wanted usage unit', WANTED, ['usageMax', 'unit'], 1, 10],
  ...(
    [
      ['name'],
      ['legalName'],
      ['registrationNumber'],
      ['taxNumber'],
      ['address', 'lines', 0],
      ['address', 'postalCode'],
      ['address', 'city'],
      ['region'],
      ['phone'],
    ] as Path[]
  ).map((path): TextCase => [`profile ${path.join('.')}`, PROFILE, path, 1, 120]),
  ['terms words', TERMS, ['words', 'en'], 3, 120],
  ['seller name', TERMS, ['seller', 'name'], 1, 120],
  ['buyer city', TERMS, ['buyer', 'address', 'city'], 1, 120],
];

describe.each(FREE)('the text %s', (_name, kind, path, min, max) => {
  const at = path.join('.');
  it('holds from the least to the most code points', () => {
    expect(codeAt(kind, path, a(min))).toBe('ok');
    expect(codeAt(kind, path, a(max))).toBe('ok');
    // Two units each, one code point: a letter outside the first plane.
    expect(codeAt(kind, path, '\u{20000}'.repeat(max))).toBe('ok');
    expect(codeAt(kind, path, a(max + 1))).toBe(`too_long ${at}`);
    expect(codeAt(kind, path, '')).toBe(`empty ${at}`);
    if (min > 1) expect(codeAt(kind, path, a(min - 1))).toBe(`too_short ${at}`);
  });

  it('refuses what is no text and reads no far too long one', () => {
    expect(codeAt(kind, path, 7)).toBe(`wrong_type ${at}`);
    expect(codeAt(kind, path, 'abc\uD800')).toBe(`not_text ${at}`);
    expect(codeAt(kind, path, ' '.repeat(10 * max))).toBe(`empty ${at}`);
    expect(codeAt(kind, path, `\uD800${' '.repeat(10 * max)}`)).toBe(`too_long ${at}`);
  });
});

type NumberCase = [string, Kind, Path, number, number];
const NUMBERS: NumberCase[] = [
  ['year', LISTING, ['year'], 1850, 2100],
  ['price amount', LISTING, ['price', 'amount'], 1, 1_000_000_000_000],
  ['pictures', LISTING, ['pictures'], 0, 20],
  ['priceMax amount', WANTED, ['priceMax', 'amount'], 1, 1_000_000_000_000],
  ['amount', TERMS, ['amount'], 1, 1_000_000_000_000],
  ['fee amount', TERMS, ['fee', 'amount'], 0, 1_000_000_000_000],
  ['termsVersion', TERMS, ['termsVersion'], 1, Number.MAX_SAFE_INTEGER],
  ['agreedAt', TERMS, ['agreedAt'], 0, 8_640_000_000_000_000],
];

describe.each(NUMBERS)('the number %s', (_name, kind, path, min, max) => {
  const at = path.join('.');
  it('holds whole numbers inside its edges', () => {
    expect(codeAt(kind, path, min)).toBe('ok');
    expect(codeAt(kind, path, max)).toBe('ok');
    expect(codeAt(kind, path, min - 1)).toBe(`out_of_range ${at}`);
    expect(codeAt(kind, path, max + (max > 1e15 ? 2 : 1))).toBe(`out_of_range ${at}`);
    expect(codeAt(kind, path, min + 0.5)).toBe(`not_whole ${at}`);
    expect(codeAt(kind, path, Number.NaN)).toBe(`not_whole ${at}`);
    expect(codeAt(kind, path, '1')).toBe(`wrong_type ${at}`);
  });
});

it('holds yearFrom and yearTo inside 1850 to 2100', () => {
  const at = (yearFrom: number | null, yearTo: number | null) => {
    const result = parseWanted({ ...WANTED.base(), yearFrom, yearTo });
    return issuesOf(result).map((found) => `${found.code} ${found.path.join('.')}`);
  };
  expect(at(1850, 2100)).toEqual([]);
  expect(at(2000, 2000)).toEqual([]);
  expect(at(1849, null)).toEqual(['out_of_range yearFrom']);
  expect(at(null, 2101)).toEqual(['out_of_range yearTo']);
  expect(at(2001, 2000)).toEqual(['years_reversed yearTo']);
});

type ListCase = [string, Kind, Path, unknown, number, number];
const LISTS: ListCase[] = [
  ['facts', LISTING, ['facts'], { label: { en: 'a' }, value: { en: 'b' } }, 0, 40],
  ['equipment', LISTING, ['equipment'], 'x', 0, 200],
  ['classKeys', WANTED, ['classKeys'], 'k', 0, 10],
  ['models', WANTED, ['models'], 'm', 0, 10],
  ['countries', WANTED, ['countries'], 'SE', 0, 30],
  ['address lines', PROFILE, ['address', 'lines'], 'x', 1, 3],
];

describe.each(LISTS)('the list %s', (_name, kind, path, entry, min, max) => {
  const at = path.join('.');
  const of = (n: number) => Array.from({ length: n }, () => entry);
  it('holds from the least to the most entries, counted before they are read', () => {
    expect(codeAt(kind, path, of(min))).toBe('ok');
    expect(codeAt(kind, path, of(max))).toBe('ok');
    expect(codeAt(kind, path, of(max + 1))).toBe(`too_many ${at}`);
    expect(
      codeAt(
        kind,
        path,
        Array.from({ length: max + 1 }, () => 7),
      ),
    ).toBe(`too_many ${at}`);
    if (min > 0) expect(codeAt(kind, path, of(min - 1))).toBe(`too_few ${at}`);
    expect(codeAt(kind, path, {})).toBe(`wrong_type ${at}`);
  });
});

describe('a language map', () => {
  const of = (n: number) =>
    Object.fromEntries(Array.from({ length: n }, (_, i) => [`a${'abcdefghijk'[i]}`, 'word']));
  it('holds 1 to 10 languages', () => {
    expect(codeAt(LISTING, ['words'], of(1))).toBe('ok');
    expect(codeAt(LISTING, ['words'], of(10))).toBe('ok');
    expect(codeAt(LISTING, ['words'], of(11))).toBe('too_many words');
    expect(codeAt(LISTING, ['words'], {})).toBe('too_few words');
    expect(codeAt(LISTING, ['words'], 'word')).toBe('wrong_type words');
    expect(codeAt(LISTING, ['words'], ['word'])).toBe('wrong_type words');
  });

  it.each(['en', 'ar', 'ar-XB', 'deu'])('takes the language %s', (language) => {
    expect(codeAt(LISTING, ['words'], { [language]: 'word' })).toBe('ok');
  });

  it.each(['EN', 'e', 'engl', 'en-gb', 'en_GB', 'en '])('refuses the language %s', (language) => {
    expect(codeAt(LISTING, ['words'], { [language]: 'word' })).toBe(
      `bad_language words.${language}`,
    );
  });
});

describe('codes, days and decimals are exact', () => {
  it.each([
    [['place', 'country'], ' SE', 'bad_form'],
    [['place', 'country'], 'se', 'bad_form'],
    [['place', 'country'], 'SWE', 'bad_form'],
    [['price', 'currency'], 'XXQ', 'unknown_currency'],
    [['price', 'currency'], 'sek', 'unknown_currency'],
    [['price', 'tax'], 'plus', 'bad_form'],
    [['usage', 'measure'], 'weight', 'bad_form'],
    [['usage', 'amount'], '01', 'bad_form'],
    [['usage', 'amount'], '1.234', 'bad_form'],
    [['usage', 'amount'], '1234567890', 'bad_form'],
    [['usage', 'amount'], ' 1', 'bad_form'],
    [['place', 'country'], '', 'empty'],
    [['price', 'currency'], '', 'empty'],
    [['price', 'tax'], '', 'empty'],
    [['usage', 'amount'], '', 'empty'],
    [['availableFrom'], '', 'empty'],
    [['availableFrom'], '2027-1-01', 'bad_form'],
    [['availableFrom'], '2027-02-29', 'bad_day'],
    [['availableFrom'], '2100-02-29', 'bad_day'],
    [['availableFrom'], '2027-04-31', 'bad_day'],
    [['availableFrom'], '2027-13-01', 'bad_day'],
    [['availableFrom'], '2027-00-01', 'bad_day'],
    [['availableFrom'], '2027-01-00', 'bad_day'],
  ] as [Path, string, string][])('refuses %j %j', (path, value, code) => {
    expect(codeAt(LISTING, path, value)).toBe(`${code} ${path.join('.')}`);
  });

  it.each(['2027-01-31', '2028-02-29', '2000-02-29', '2027-12-31'])('takes the day %s', (day) => {
    expect(codeAt(LISTING, ['availableFrom'], day)).toBe('ok');
  });

  it.each(['0', '1', '123456789', '123456789.99', '0.5'])('takes the amount %s', (amount) => {
    expect(codeAt(LISTING, ['usage', 'amount'], amount)).toBe('ok');
  });

  it('holds the codes of the terms and of a profile', () => {
    expect(codeAt(TERMS, ['how'], 'auction')).toBe('ok');
    expect(codeAt(TERMS, ['how'], 'sale')).toBe('bad_form how');
    expect(codeAt(TERMS, ['tax'], null)).toBe('wrong_type tax');
    expect(codeAt(TERMS, ['listingSha256'], a(64))).toBe('ok');
    expect(codeAt(TERMS, ['listingSha256'], a(63))).toBe('bad_form listingSha256');
    expect(codeAt(TERMS, ['listingSha256'], a(65))).toBe('bad_form listingSha256');
    expect(codeAt(TERMS, ['listingSha256'], 'A'.repeat(64))).toBe('bad_form listingSha256');
    expect(codeAt(TERMS, ['fee', 'currency'], 'no')).toBe('unknown_currency fee.currency');
    expect(codeAt(WANTED, ['countries', 0], 'S1')).toBe('bad_form countries.0');
    expect(codeAt(WANTED, ['classKeys', 0], ' k')).toBe('bad_form classKeys.0');
    expect(codeAt(PROFILE, ['address', 'country'], 'S')).toBe('bad_form address.country');
  });

  it('holds a class key of 1 to 60 code points, as written', () => {
    expect(codeAt(WANTED, ['classKeys', 0], 'k')).toBe('ok');
    expect(codeAt(WANTED, ['classKeys', 0], '\u{20000}'.repeat(60))).toBe('ok');
    expect(codeAt(WANTED, ['classKeys', 0], a(61))).toBe('too_long classKeys.0');
    expect(codeAt(WANTED, ['classKeys', 0], '')).toBe('empty classKeys.0');
    expect(codeAt(WANTED, ['classKeys', 0], 7)).toBe('wrong_type classKeys.0');
    expect(codeAt(WANTED, ['classKeys', 0], 'k\u200B')).toBe('bad_form classKeys.0');
    expect(codeAt(WANTED, ['classKeys', 0], 'k\uD800')).toBe('not_text classKeys.0');
  });

  it('holds an email of one address, 1 to 120 long', () => {
    const domain = '@b.se';
    expect(codeAt(PROFILE, ['email'], `${a(120 - domain.length)}${domain}`)).toBe('ok');
    expect(codeAt(PROFILE, ['email'], `${a(121 - domain.length)}${domain}`)).toBe('too_long email');
    expect(codeAt(PROFILE, ['email'], '')).toBe('empty email');
    for (const bad of ['a', 'a@b', 'a@@b.se', 'a @b.se', 'a@b..se', 'a@b.se\u200B']) {
      expect(codeAt(PROFILE, ['email'], bad)).toBe('bad_form email');
    }
  });

  it('knows one format', () => {
    for (const kind of [LISTING, WANTED, PROFILE, TERMS]) {
      expect(codeAt(kind, ['format'], 2)).toBe('bad_format format');
      expect(codeAt(kind, ['format'], '1')).toBe('wrong_type format');
      expect(codeAt(kind, ['format'], GONE)).toBe('missing format');
    }
  });
});

describe('members', () => {
  it.each([
    ['listing', LISTING],
    ['wanted', WANTED],
    ['profile', PROFILE],
    ['terms', TERMS],
  ])('are all needed in the %s, at every depth', (_name, kind) => {
    const walk = (value: unknown, path: Path) => {
      if (typeof value !== 'object' || value === null) return;
      for (const [name, inner] of Object.entries(value)) {
        const here = [...path, Array.isArray(value) ? Number(name) : name];
        const inMap = ['words', 'classWord', 'label', 'value'].includes(String(path.at(-1)));
        if (!Array.isArray(value) && !inMap) {
          expect(codeAt(kind, here, GONE)).toBe(`missing ${here.join('.')}`);
          expect(codeAt(kind, here, undefined)).toBe(`missing ${here.join('.')}`);
        }
        walk(inner, here);
      }
    };
    walk(kind.base(), []);
  });

  it.each([
    [LISTING, []],
    [LISTING, ['usage']],
    [LISTING, ['facts', 0]],
    [LISTING, ['price']],
    [LISTING, ['place']],
    [WANTED, []],
    [WANTED, ['usageMax']],
    [WANTED, ['priceMax']],
    [PROFILE, []],
    [PROFILE, ['address']],
    [TERMS, []],
    [TERMS, ['seller']],
    [TERMS, ['buyer', 'address']],
    [TERMS, ['fee']],
  ] as [Kind, Path][])('unknown ones are refused (%#)', (kind, path) => {
    for (const name of ['cost', 'constructor', 'toString']) {
      expect(codeAt(kind, [...path, name], 1)).toBe(`unknown_member ${[...path, name].join('.')}`);
    }
    // `__proto__` as an own member, the way `JSON.parse` makes it.
    const doc = structuredClone(kind.base()) as Record<string | number, unknown>;
    let here = doc;
    for (const name of path) here = here[name] as typeof here;
    Object.defineProperty(here, '__proto__', { value: 'x', enumerable: true });
    expect(issuesOf(kind.parse(doc))).toEqual([
      { path: [...path, '__proto__'], code: 'unknown_member' },
    ]);
  });

  it('refuses __proto__ in a language map, a symbol, and a member of a list', () => {
    const map = JSON.parse('{"en":"word","__proto__":"secret"}');
    expect(codeAt(LISTING, ['words'], map)).toBe('unknown_member words.__proto__');
    const symbol = { en: 'word', [Symbol('s')]: 'x' };
    expect(issuesOf(parseListing({ ...LISTING.base(), words: symbol }))).toEqual([
      { path: ['words', 'Symbol(s)'], code: 'unknown_member' },
    ]);
    const list = Object.assign(['x'], { secret: 'y' });
    expect(issuesOf(parseListing({ ...LISTING.base(), equipment: list }))).toEqual([
      { path: ['equipment', 'secret'], code: 'unknown_member' },
    ]);
  });

  it('gives a path and a code, never the value, and cuts a name from outside', () => {
    const issues = issuesOf(parseListing({ ...LISTING.base(), ['n'.repeat(90)]: 'hidden' }));
    expect(issues).toEqual([{ path: ['n'.repeat(40)], code: 'unknown_member' }]);
    const wide = issuesOf(parseListing({ ...LISTING.base(), ['😀'.repeat(50)]: 1 }));
    expect(wide[0]?.path).toEqual(['😀'.repeat(40)]);
  });

  it('gives at most 100 issues', () => {
    const extra = Object.fromEntries(Array.from({ length: 150 }, (_, i) => [`m${i}`, 1]));
    expect(issuesOf(parseListing({ ...LISTING.base(), ...extra }))).toHaveLength(100);
  });

  it('refuses what is no plain object', () => {
    class Place {
      country = 'SE';
      region = 'x';
    }
    // Plain at first sight, but `cost` would be dropped without a word.
    const heir = Object.create(Object.assign(Object.create(null), { cost: 1 }), {
      country: { value: 'SE', enumerable: true },
      region: { value: 'x', enumerable: true },
    });
    for (const value of [new Place(), new Map(), () => 1, heir]) {
      const result = parseListing({ ...LISTING.base(), place: value });
      expect(issuesOf(result)).toEqual([{ path: ['place'], code: 'wrong_type' }]);
    }
    for (const value of [null, 1, 'x', [], new Map()]) {
      expect(issuesOf(parseListing(value))).toEqual([{ path: [], code: 'wrong_type' }]);
    }
    expect(issuesOf(parseListing(undefined))).toEqual([{ path: [], code: 'missing' }]);
    const bare = Object.assign(Object.create(null), LISTING.base());
    expect(parseListing(bare).ok).toBe(true);
  });

  it('never throws', () => {
    const thrower = () => {
      throw new Error('no');
    };
    const getter = Object.defineProperty({ ...LISTING.base() }, 'maker', {
      get: thrower,
      enumerable: true,
    });
    expect(issuesOf(parseListing(getter))).toEqual([{ path: ['maker'], code: 'not_readable' }]);
    const entries = Object.defineProperty(['x', 'y', 'z'], 1, { get: thrower, enumerable: true });
    expect(issuesOf(parseListing({ ...LISTING.base(), equipment: entries }))).toEqual([
      { path: ['equipment', 1], code: 'not_readable' },
    ]);
    const revoked = Proxy.revocable({}, {});
    revoked.revoke();
    const traps = [
      new Proxy({}, { ownKeys: thrower }),
      new Proxy({}, { getPrototypeOf: thrower }),
      new Proxy([], { get: thrower }),
      revoked.proxy,
    ];
    for (const trap of traps) {
      for (const parse of [parseListing, parseWanted, parseProfile, parseDealTerms]) {
        expect(issuesOf(parse(trap))).toEqual([{ path: [], code: 'not_readable' }]);
      }
    }
  });

  it('never throws for any value', async () => {
    await fc.assert(
      fc.property(fc.anything({ withNullPrototype: true, withMap: true }), (value) => {
        for (const parse of [parseListing, parseWanted, parseProfile, parseDealTerms]) {
          expect(parse(value).ok).toBe(false);
        }
      }),
      { seed: 1, numRuns: 200 },
    );
  });

  it('reads a getter once', () => {
    let reads = 0;
    const doc = Object.defineProperty({ ...LISTING.base() }, 'maker', {
      get: () => {
        reads += 1;
        return reads === 1 ? 'first' : 7;
      },
      enumerable: true,
    });
    const result = parseListing(doc);
    expect(result.ok && result.value.maker).toBe('first');
    expect(reads).toBe(1);
  });
});

describe('the rules of a wanted list', () => {
  const nothing = { classKeys: [], maker: null, models: [] };
  it('names a class, a maker or a model', () => {
    expect(issuesOf(parseWanted({ ...WANTED.base(), ...nothing }))).toEqual([
      { path: [], code: 'names_nothing' },
    ]);
    for (const one of [{ classKeys: ['k'] }, { maker: 'm' }, { models: ['m'] }]) {
      expect(parseWanted({ ...WANTED.base(), ...nothing, ...one }).ok).toBe(true);
    }
  });

  it('refuses a maker or model of which nothing is left to search for', () => {
    expect(codeAt(WANTED, ['maker'], '- / -')).toBe('empty maker');
    expect(codeAt(WANTED, ['models', 0], '...')).toBe('empty models.0');
  });

  it('takes no countries for every country', () => {
    expect(codeAt(WANTED, ['countries'], [])).toBe('ok');
  });
});

describe('what a document hides', () => {
  const secret = 'a value';
  const hiding = <T extends object>(value: T, base: object | null): T =>
    Object.setPrototypeOf(
      value,
      Object.assign(Object.create(base), { cost: secret, isPrototypeOf: 1 }),
    );

  it('F-TSHO18-2: is refused also where a prototype holds it, in an object and in a list', () => {
    const wrong = (path: Path) => [{ path, code: 'wrong_type' }];
    expect(issuesOf(parseListing(hiding({ ...LISTING.base() }, null)))).toEqual(wrong([]));
    for (const [name, value, base] of [
      ['place', { country: 'SE', region: 'x' }, null],
      ['words', { en: 'some words' }, null],
      ['equipment', ['x'], Array.prototype],
      ['equipment', ['x'], null],
    ] as const) {
      const found = issuesOf(parseListing({ ...LISTING.base(), [name]: hiding(value, base) }));
      expect(found).toEqual(wrong([name]));
    }
    class List extends Array<string> {
      get cost() {
        return secret;
      }
    }
    const equipment = List.from(['x']);
    expect(issuesOf(parseListing({ ...LISTING.base(), equipment }))).toEqual(wrong(['equipment']));
  });

  it('takes the plain objects and lists of another realm', () => {
    const other = runInNewContext('({ words: { en: "some words" }, equipment: ["x"] })');
    expect(parseListing({ ...LISTING.base(), ...other }).ok).toBe(true);
  });

  it('has no day in a year 0, which no calendar and no database knows', () => {
    expect(codeAt(LISTING, ['availableFrom'], '0000-01-01')).toBe('bad_day availableFrom');
    expect(codeAt(LISTING, ['availableFrom'], '0001-01-01')).toBe('ok');
  });
});

describe('the size of what is read', () => {
  const tooLarge = [{ path: [], code: 'too_large' }];
  it('stops at 131,072 units of raw strings', () => {
    const at = issuesOf(parseListing('a'.repeat(131_072)));
    expect(at).toEqual([{ path: [], code: 'wrong_type' }]);
    expect(issuesOf(parseListing('a'.repeat(131_073)))).toEqual(tooLarge);
    const parts = { x: 'a'.repeat(70_000), y: 'a'.repeat(70_000) };
    expect(issuesOf(parseListing(parts))).toEqual(tooLarge);
    expect(issuesOf(parseListing({ ['a'.repeat(131_073)]: 1 }))).toEqual(tooLarge);
  });

  it('stops at 5,000 members and entries', () => {
    const at = issuesOf(parseListing(new Array(5_000).fill(0)));
    expect(at).toEqual([{ path: [], code: 'wrong_type' }]);
    expect(issuesOf(parseListing(new Array(5_001).fill(0)))).toEqual(tooLarge);
    expect(issuesOf(parseListing(new Array(4_000_000_000)))).toEqual(tooLarge);
    const members = Object.fromEntries(Array.from({ length: 5_001 }, (_, i) => [`m${i}`, 0]));
    expect(issuesOf(parseListing(members))).toEqual(tooLarge);
  });

  it('ends a cycle and reads something very deep', () => {
    const cycle: Record<string, unknown> = {};
    cycle.again = cycle;
    expect(issuesOf(parseListing(cycle))).toEqual(tooLarge);
    const lazy = (): object => ({
      get next() {
        return lazy();
      },
    });
    expect(issuesOf(parseListing(lazy()))).toEqual(tooLarge);
  });

  it('refuses a far too long text before the costly composing of its marks', () => {
    // In this order the marks cost the square of their number; 40,000 units are inside the raw limit.
    const marks = `a${'\u0301'.repeat(20_000)}${'\u0316'.repeat(19_999)}`;
    const normalize = vi.spyOn(String.prototype, 'normalize');
    try {
      expect(codeAt(LISTING, ['condition'], marks)).toBe('too_long condition');
      const code = `a${'\u0301'.repeat(60_000)}${'\u0316'.repeat(60_000)}`;
      expect(codeAt(LISTING, ['place', 'country'], code)).toBe('bad_form place.country');
      expect(normalize.mock.contexts.every((s) => String(s).length <= 16_000)).toBe(true);
    } finally {
      normalize.mockRestore();
    }
    // Four code points that compose to one, at the limit and over it.
    expect(codeAt(LISTING, ['maker'], '\u03B1\u0313\u0300\u0345'.repeat(80))).toBe('ok');
    expect(codeAt(LISTING, ['maker'], '\u03B1\u0313\u0300\u0345'.repeat(81))).toBe(
      'too_long maker',
    );
  });

  it('takes 30 marks in a row and refuses more, which no language writes', () => {
    const marks = (n: number) => `a${'\u0301\u0323'.repeat(n)}`.slice(0, n + 1);
    expect(codeAt(LISTING, ['condition'], `${marks(30)} ${marks(30)}`)).toBe('ok');
    expect(codeAt(LISTING, ['condition'], `x ${marks(31)}`)).toBe('not_text condition');
    expect(codeAt(LISTING, ['words', 'en'], marks(31))).toBe('not_text words.en');
    // What cannot be seen does not part a row, and marks of two units count as one.
    const hidden = `a${'\u0301\u200b\u0323\u200b'.repeat(16)}`;
    expect(codeAt(LISTING, ['condition'], hidden)).toBe('not_text condition');
    expect(codeAt(LISTING, ['condition'], `a${'\u{1d165}'.repeat(30)}`)).toBe('ok');
    expect(codeAt(LISTING, ['condition'], `a${'\u{1d165}'.repeat(31)}`)).toBe('not_text condition');
    // NFC writes this mark as two, so that 16 make a row that would be refused when read again.
    expect(codeAt(LISTING, ['condition'], `b${'\u0344'.repeat(15)}`)).toBe('ok');
    expect(codeAt(LISTING, ['condition'], `b${'\u0344'.repeat(16)}`)).toBe('not_text condition');
  });

  it('takes the longest rows of marks that languages write', () => {
    const texts = [
      'བསྒྲུབས་ཧཱུྃ་ཨོཾ་ཧྐྵྨླྺྼྻྂ',
      'בְּרֵאשִׁ֖ית בָּרָ֣א אֱלֹהִ֑ים לֵאמֹֽר׃ יְרוּשָׁלִַ֗͏ם',
      'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ ۝ ٱلضَّآلِّينَ',
      'အင်္ဂလိပ်လူမျိုးတွေ့ကြုံ့',
      'ខ្ញុំស្ត្រីក្រ្តឹ្យ',
      'น้ำที่นี่ผู้ใหญ่กตัญญู',
      'अ॒ग्निमी॑ळे पु॒रोहि॑तं त्र्य॑म्बकं स्त्र्या॒ꣳ',
      'ക്ഷ്മ്യ് ശ്രീ ത്സ്ന്യാ',
      'nghị̂ ngời việt Ngã́',
      'ᜃᜓᜋᜓᜐ᜔ᜆ ᬓ᭄ᬱ᭄ᬫ᭄ᬬᬸᬂ ꦏ꧀ꦱ꧀ꦩꦾꦸꦁ',
      '1️⃣ 👩🏽‍🔧 🏴󠁧󠁢󠁳󠁣󠁴󠁿 ❤️‍🔥 #️⃣',
    ];
    let longest = 0;
    for (const text of texts) {
      expect(codeAt(LISTING, ['condition'], text)).toBe('ok');
      for (const row of text.normalize('NFD').match(/\p{M}+/gu) ?? []) {
        longest = Math.max(longest, [...row].length);
      }
    }
    expect(longest).toBeGreaterThan(5);
    expect(longest).toBeLessThan(15);
  });

  it('cuts a path after 20 names, which no document has', () => {
    const chain = (depth: number, end: unknown) => {
      let value = end;
      for (let i = 0; i < depth; i += 1) value = { a: value };
      return value;
    };
    const symbol = { [Symbol('s')]: 1 };
    const path = (depth: number) => {
      const [first] = issuesOf(parseListing(chain(depth, symbol)));
      return first;
    };
    expect(path(19)).toEqual({
      path: [...Array(19).fill('a'), 'Symbol(s)'],
      code: 'unknown_member',
    });
    expect(path(20)).toEqual({ path: Array(20).fill('a'), code: 'unknown_member' });
    expect(path(4_000)).toEqual(path(20));
  });

  it('tells 100 issues at most, in the order of the document', () => {
    const equipment = Array.from({ length: 200 }, () => ' ');
    const issues = issuesOf(parseListing({ ...LISTING.base(), equipment, pictures: 99 }));
    expect(issues).toEqual(
      Array.from({ length: 100 }, (_, i) => ({ path: ['equipment', i], code: 'empty' })),
    );
    // The next document starts from nothing.
    expect(parseListing(LISTING.base()).ok).toBe(true);
  });

  it('finds the members of a document behind a crowd of unknown ones', () => {
    const crowd = Object.fromEntries(Array.from({ length: 1_000 }, (_, i) => [`m${i}`, i]));
    const unknown = Array.from({ length: 100 }, (_, i) => ({
      path: [`m${i}`],
      code: 'unknown_member',
    }));
    // Nothing is said to be missing, and what is wrong with a member is still told first.
    expect(issuesOf(parseListing({ ...crowd, ...LISTING.base() }))).toEqual(unknown);
    expect(issuesOf(parseListing({ ...crowd, ...LISTING.base(), pictures: 99 }))).toEqual([
      { path: ['pictures'], code: 'out_of_range' },
      ...unknown.slice(0, 99),
    ]);
    expect(codeAt(LISTING, ['words'], crowd)).toBe('too_many words');
  });

  it('says of a document that is far too large only that', () => {
    const value = Object.fromEntries([...'abcdefghij'].map((l) => [`x${l}`, 'é'.repeat(200)]));
    const facts = Array.from({ length: 40 }, () => ({ label: { en: 'a' }, value }));
    const large = { ...LISTING.base(), facts, pictures: 99 };
    expect(issuesOf(parseListing(large))).toEqual(tooLarge);
    expect(parseListing(LISTING.base()).ok).toBe(true);
  });

  // The limit is on the one form of bytes (Q56.1803), whatever writing the text arrived in.
  it('counts a text by the bytes that are left of it, not by those it was given in', () => {
    const doc = (text: string) => ({
      ...LISTING.base(),
      condition: null,
      equipment: Array.from({ length: 200 }, () => text),
    });
    // 200 texts of 120 letters: 48,000 bytes composed, 72,000 as a system that takes letters apart
    // gives them. Both are one document.
    const composed = parseListing(doc('é'.repeat(120)));
    const apart = parseListing(doc('e\u0301'.repeat(120)));
    expect(composed.ok).toBe(true);
    expect(apart).toEqual(composed);
    // The same with what is taken out: 24,000 bytes are left of 240,000.
    expect(parseListing(doc('a\u200b\u200b\u200b'.repeat(120)))).toEqual(
      parseListing(doc('a'.repeat(120))),
    );
    // Over the limit in its one form it is refused in either writing.
    expect(issuesOf(parseListing(doc('ế'.repeat(120))))).toEqual(tooLarge);
    expect(issuesOf(parseListing(doc('e\u0302\u0301'.repeat(120))))).toEqual(tooLarge);
  });

  it('knows how many code points can become one', () => {
    let most = 0;
    for (let code = 0; code <= 0x10ffff; code += 1) {
      if (code >= 0xd800 && code <= 0xdfff) continue;
      const apart = String.fromCodePoint(code).normalize('NFD');
      if (apart.length > most) most = Math.max(most, [...apart].length);
    }
    expect(most).toBe(4);
  });

  it('allows a document of 65,536 bytes and no more', () => {
    const fact = (value: string) => ({
      label: { en: 'a' },
      value: Object.fromEntries(
        Array.from({ length: 10 }, (_, i) => [`a${'abcdefghij'[i]}`, value]),
      ),
    });
    const doc = {
      ...LISTING.base(),
      facts: Array.from({ length: 30 }, () => fact('é'.repeat(100))),
      condition: 'a',
    };
    const size = (value: object) => new TextEncoder().encode(bytesOf(value)).length;
    // Filled up with equipment and then, one byte at a time, with the condition.
    const equipment: string[] = [];
    while (size({ ...doc, equipment }) < 65_536 - 200) equipment.push('b'.repeat(100));
    const rest = 65_536 - size({ ...doc, equipment });
    const full = { ...doc, equipment, condition: 'a'.repeat(1 + rest) };
    expect(size(full)).toBe(65_536);
    expect(parseListing(full).ok).toBe(true);
    expect(issuesOf(parseListing({ ...full, condition: `${full.condition}a` }))).toEqual(tooLarge);
  });
});

describe('cleanText and normName', () => {
  it('takes out what cannot be seen and keeps one form', () => {
    expect(cleanText(' a\u202Eb\u2066c\u200Bd\uFEFF ', false)).toBe('abcd');
    expect(cleanText('a\tb\nc', false)).toBe('a b c');
    expect(cleanText('a\tb\r\nc', true)).toBe('a b\nc');
    expect(cleanText('a\u0000\u0085\u2028\u2029b', true)).toBe('ab');
    expect(cleanText('e\u0301', false)).toBe('é');
    expect(cleanText('a\uD800b', false)).toBe('ab');
    // Marks of format that have no width and that Unicode does not count as ignorable.
    expect(cleanText('a\uFFF9b\uFFFAc\uFFFBd\u{13430}e\u{1343F}', false)).toBe('abcde');
  });

  const piece = fc.constantFrom(
    ...['a', ' ', '\t', '\n', '\r', 'e', '\u0301', '\u200B', '\u202E', '\u2028', '\u0000'],
    ...['\uD800', '\uDC00', '\uDB40', '\uDC01', '\u1100', '\u1161', '\u034F', '😀'],
  );
  const any = fc.oneof(
    fc.string({ unit: 'binary' }),
    fc.array(piece, { maxLength: 12 }).map((parts) => parts.join('')),
  );

  it.each([false, true])('is twice what it is once (lines %s)', async (lines) => {
    await fc.assert(
      fc.property(any, (s) => {
        const once = cleanText(s, lines);
        expect(cleanText(once, lines)).toBe(once);
      }),
      { seed: 2, numRuns: 2000 },
    );
  });

  it('gives a name one form', () => {
    expect(normName('Äb-Cd 12/é')).toBe('abcd12e');
    expect(normName('ΟΔΟΣ')).toBe(normName('οδοσ'));
    expect(normName('οδος')).toBe('οδοσ');
    expect(normName('ﬁ²')).toBe('fi2');
    expect(normName(' -_. ')).toBe('');
  });

  it('is what the parser gives back', () => {
    const result = parseListing({
      ...LISTING.base(),
      maker: ' A\u200Bb\tc ',
      condition: 'x\ny',
    });
    expect(result.ok && [result.value.maker, result.value.condition]).toEqual(['Ab c', 'x\ny']);
  });
});

it('shows three members of a profile', () => {
  const profile = marketProfile(3);
  expect(shownProfile(profile)).toStrictEqual({
    name: profile.name,
    country: profile.address.country,
    region: profile.region,
  });
  expect(Object.keys(shownProfile(profile))).toHaveLength(3);
});

describe('the one form of bytes', () => {
  it('sorts members by code unit and writes no space and no undefined', () => {
    expect(bytesOf({ b: [1, { d: null, c: 'x y' }], a: undefined, Z: -0, 10: 1, 9: 2 })).toBe(
      '{"10":1,"9":2,"Z":0,"b":[1,{"c":"x y","d":null}]}',
    );
  });

  it('reads -0 as 0', () => {
    const result = parseListing({ ...LISTING.base(), pictures: -0 });
    expect(result.ok && Object.is(result.value.pictures, 0)).toBe(true);
  });

  const KINDS: [string, (seed: number) => object, Parser][] = [
    ['listing', listingDoc, parseListing],
    ['wanted', wantedDoc, parseWanted],
    ['profile', marketProfile, parseProfile],
    ['terms', dealTerms, parseDealTerms],
  ];
  const blocks = KINDS.flatMap(([name, make, parse]) =>
    Array.from({ length: 10 }, (_, block) => ({ name, make, parse, from: block * 100 })),
  );

  it.each(blocks)('goes round for 100 of $name from seed $from', ({ make, parse, from }) => {
    for (let seed = from; seed < from + 100; seed += 1) {
      const doc = make(seed);
      const first = parse(doc);
      expect(issuesOf(first)).toEqual([]);
      if (!first.ok) return;
      expect(first.value).toStrictEqual(doc);
      const again = parse(JSON.parse(bytesOf(first.value)));
      expect(again).toStrictEqual(first);
      expect(again.ok && bytesOf(again.value)).toBe(bytesOf(doc));
    }
  });
});
