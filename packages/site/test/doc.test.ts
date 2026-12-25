// @vitest-environment node
// The schema of a document: every limit at and just over its edge, unknown members and wrong types
// at every level, `__proto__` and `constructor` as keys, and each refused character in each string.
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { z } from 'zod';
import type { inferredSiteDocSchema } from '../src/doc.ts';
import { SITE_COLOR_ROLES, SITE_LIMITS, type SiteDoc, siteDocSchema } from '../src/index.ts';
import { KEPT, REFUSED } from './text-cases.ts';

// biome-ignore lint/suspicious/noExplicitAny: a document the tests break on purpose
type Loose = any;

function good(): Loose {
  return {
    format: 1,
    name: 'A site',
    languages: ['sv', 'en'],
    design: {
      colors: Object.fromEntries(SITE_COLOR_ROLES.map((r) => [r, '#0a1b2c'])),
      radius: 'small',
      font: 'system',
      density: 'normal',
      header: 'bar',
    },
    legal: {
      companyName: 'A',
      address: 'B',
      email: 'a@example.com',
      phone: '112',
      registerName: 'R',
      registerNumber: '1',
      vatNumber: 'V',
      supervisor: 'S',
    },
    nav: ['home'],
    footer: ['home'],
    pages: [
      {
        key: 'home',
        path: '/',
        title: { sv: 'Hem', en: 'Home' },
        description: { sv: 'Om', en: 'About' },
        noindex: false,
        sections: [
          { id: 's1', part: 'hero', variant: 'plain', content: { any: 1 }, facts: ['f1'] },
        ],
      },
    ],
  };
}

type Path = readonly (string | number)[];

function at(root: Loose, path: Path): Loose {
  return path.reduce((node, step) => node[step], root);
}

function withValue(path: Path, value: unknown): Loose {
  const doc = good();
  at(doc, path.slice(0, -1))[path.at(-1) as string] = value;
  return doc;
}

/** `path message` of every issue. */
function issues(doc: unknown): string[] {
  const result = siteDocSchema.safeParse(doc);
  return result.success
    ? []
    : result.error.issues.map((i) => `${i.path.map(String).join('.')} ${i.message}`);
}
const accepts = (path: Path, value: unknown) => expect(issues(withValue(path, value))).toEqual([]);
const refuses = (path: Path, value: unknown, message: string, below: Path = []) =>
  expect(issues(withValue(path, value))).toContain(`${[...path, ...below].join('.')} ${message}`);

const PAGE = ['pages', 0] as const;
const SECTION = ['pages', 0, 'sections', 0] as const;

/** Every object with fixed members. */
const OBJECTS: Path[] = [[], ['design'], ['design', 'colors'], ['legal'], PAGE, SECTION];
const TEXTS: Path[] = [
  [...PAGE, 'title'],
  [...PAGE, 'description'],
];
/** Every string whose text is free, with its longest length. */
const FREE: [string, Path, number][] = [
  ['name', ['name'], 120],
  ['path', [...PAGE, 'path'], 200],
  ['title', [...PAGE, 'title', 'sv'], 120],
  ['description', [...PAGE, 'description', 'sv'], 320],
  ['legal.companyName', ['legal', 'companyName'], 200],
  ['legal.address', ['legal', 'address'], 300],
  ['legal.phone', ['legal', 'phone'], 200],
  ['legal.registerName', ['legal', 'registerName'], 200],
  ['legal.registerNumber', ['legal', 'registerNumber'], 200],
  ['legal.vatNumber', ['legal', 'vatNumber'], 200],
  ['legal.supervisor', ['legal', 'supervisor'], 200],
];
/** Every string held to a pattern. */
const PATTERNED: [string, Path, string][] = [
  ['languages', ['languages', 0], 'bad_language'],
  ['colour', ['design', 'colors', 'page'], 'bad_color'],
  ['email', ['legal', 'email'], 'bad_value'],
  ['nav', ['nav', 0], 'bad_value'],
  ['footer', ['footer', 0], 'bad_value'],
  ['page key', [...PAGE, 'key'], 'bad_value'],
  ['section id', [...SECTION, 'id'], 'bad_value'],
  ['part', [...SECTION, 'part'], 'bad_value'],
  ['variant', [...SECTION, 'variant'], 'bad_value'],
  ['fact', [...SECTION, 'facts', 0], 'bad_value'],
];
const NULLABLE = ['phone', 'registerName', 'registerNumber', 'vatNumber', 'supervisor'];

describe('siteDocSchema', () => {
  it('accepts a good document and gives it back unchanged', () => {
    expect(siteDocSchema.parse(good())).toEqual(good());
  });

  it('has the type SiteDoc, both ways', () => {
    type Inferred = z.output<typeof inferredSiteDocSchema>;
    const there = (doc: Inferred): SiteDoc => doc;
    const back = (doc: SiteDoc): Inferred => doc;
    expectTypeOf<keyof Inferred>().toEqualTypeOf<keyof SiteDoc>();
    expectTypeOf<z.output<typeof siteDocSchema>>().toEqualTypeOf<SiteDoc>();
    expect(back(there(siteDocSchema.parse(good()) as Inferred))).toEqual(good());
  });
});

describe('members', () => {
  it.each(OBJECTS.map((p) => [p.join('.') || 'the document', p] as const))(
    '%s: refuses an unknown member, `__proto__` and `constructor`, and misses every known one',
    (_name, path) => {
      for (const extra of ['extra', '__proto__', 'constructor', 'toString']) {
        const doc = good();
        Object.defineProperty(at(doc, path), extra, {
          value: { polluted: true },
          enumerable: true,
          configurable: true,
          writable: true,
        });
        expect(issues(doc)).toEqual([`${path.join('.')} Unrecognized key: "${extra}"`]);
      }
      for (const known of Object.keys(at(good(), path))) {
        const doc = good();
        delete at(doc, path)[known];
        expect(issues(doc).map((i) => i.split(' ')[0])).toContain([...path, known].join('.'));
      }
    },
  );

  it.each(TEXTS.map((p) => [p.join('.'), p] as const))(
    '%s: has only language codes as keys',
    (_name, path) => {
      for (const key of ['__proto__', 'constructor', 'toString', '', 'SV', 'sv_SE', 'svenska']) {
        const text = JSON.parse(`{"sv":"x",${JSON.stringify(key)}:"y"}`);
        refuses(path, text, 'bad_language', [key]);
      }
      // Whether the site has the language is for the check to say.
      accepts(path, { sv: 'x', 'zh-Hant-TW': 'y' });
      accepts(path, {});
    },
  );
});

describe('limits', () => {
  it.each(FREE)('%s: its longest length and one more', (_name, path, max) => {
    accepts(path, 'x'.repeat(max));
    refuses(path, 'x'.repeat(max + 1), 'text_too_long');
  });

  const counts: [string, Path, number, number, (i: number) => unknown][] = [
    ['pages', ['pages'], 1, 40, () => good().pages[0]],
    ['sections', [...PAGE, 'sections'], 0, 30, () => good().pages[0].sections[0]],
    ['languages', ['languages'], 1, 5, (i) => `a${String.fromCharCode(97 + i)}`],
    ['nav', ['nav'], 0, 12, () => 'home'],
    ['footer', ['footer'], 0, 12, () => 'home'],
    ['facts', [...SECTION, 'facts'], 0, 50, (i) => `f${i}`],
  ];
  it.each(counts)('%s: how many', (_name, path, min, max, item) => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => item(i));
    accepts(path, many(min));
    accepts(path, many(max));
    refuses(path, many(max + 1), 'too_many');
    if (min > 0) refuses(path, many(min - 1), 'bad_value');
  });

  it('are the numbers of the design', () => {
    expect(SITE_LIMITS).toMatchObject({ docBytes: 400_000, pages: 40, sectionsPerPage: 30 });
  });

  it('refuses a language twice', () => {
    refuses(['languages'], ['sv', 'en', 'sv'], 'bad_language');
  });
});

describe('strings', () => {
  const all: [string, Path][] = [...FREE, ...PATTERNED].map(([name, path]) => [name, path]);

  it.each(all)('%s: refuses each refused character', (_name, path) => {
    const was = at(good(), path);
    for (const [, c] of REFUSED) {
      refuses(path, `${was}${c}`, 'bad_text');
      refuses(path, `${c}${was}`, 'bad_text');
    }
  });

  it.each(FREE)('%s: keeps every other character', (_name, path) => {
    for (const [, c] of KEPT) accepts(path, `a${c}b`);
  });

  it.each(PATTERNED)('%s: refuses what its pattern does not take', (_name, path, message) => {
    for (const bad of ['-', 'a b', '<b>', `${at(good(), path)}\n`, `${at(good(), path)} `]) {
      refuses(path, bad, message);
    }
  });

  it('page keys, parts and variants have 40 characters, ids 64', () => {
    for (const path of [
      ['nav', 0],
      [...PAGE, 'key'],
      [...SECTION, 'part'],
      [...SECTION, 'variant'],
    ]) {
      accepts(path, 'k'.repeat(40));
      refuses(path, 'k'.repeat(41), 'bad_value');
    }
    for (const path of [
      [...SECTION, 'id'],
      [...SECTION, 'facts', 0],
    ]) {
      accepts(path, 'I'.repeat(64));
      refuses(path, 'I'.repeat(65), 'bad_value');
    }
  });

  it('legal texts may be empty, the name of the site may not', () => {
    for (const name of Object.keys(good().legal)) accepts(['legal', name], '');
    refuses(['name'], '', 'bad_value');
  });

  it('a filled e-mail looks like one and has at most 200 characters', () => {
    for (const ok of ['a@example.com', "o'neil+x@a-b.example.co.uk"])
      accepts(['legal', 'email'], ok);
    const bad = ['a', '@', 'a@', 'a@b', '@example.com', 'a@b@example.com', 'a@example..com'];
    bad.push(' a@example.com', 'a@example.com?bcc=b@example.com', 'a@example.com,b@example.com');
    for (const v of bad) refuses(['legal', 'email'], v, 'bad_value');
    const tail = '@example.com';
    accepts(['legal', 'email'], `${'a'.repeat(200 - tail.length)}${tail}`);
    refuses(['legal', 'email'], `${'a'.repeat(201 - tail.length)}${tail}`, 'text_too_long');
  });

  it('a colour is `#rrggbb` in lower case and nothing else', () => {
    for (const role of SITE_COLOR_ROLES) {
      accepts(['design', 'colors', role], '#09afAF'.toLowerCase());
      for (const bad of [
        '',
        '#fff',
        '#0A1B2C',
        '#0a1b2c80',
        'red',
        'rgb(1 2 3)',
        'var(--x)',
        '#0a1b2g',
      ]) {
        refuses(['design', 'colors', role], bad, 'bad_color');
      }
    }
  });
});

describe('wrong types', () => {
  const samples: [string, unknown][] = [
    ['undefined', undefined],
    ['null', null],
    ['a number', 7],
    ['NaN', Number.NaN],
    ['a truth value', true],
    ['a string', 'no such value'],
    ['a list', []],
    ['a list of lists', [[]]],
    ['an object', {}],
    ['an object with a text', { sv: 1 }],
    ['a function', () => 1],
    ['a map', new Map([['sv', 'x']])],
  ];
  const typeOf = (v: unknown) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

  /** Every place of a good document, `content` left out: any JSON may stand there. */
  function places(node: Loose, path: Path = []): Path[] {
    if (path.at(-1) === 'content') return [];
    const below =
      typeof node === 'object' && node !== null
        ? Object.entries(node).flatMap(([k, v]) =>
            places(v, [...path, Array.isArray(node) ? Number(k) : k]),
          )
        : [];
    return path.length === 0 ? below : [path, ...below];
  }

  it.each(samples)('%s is refused everywhere it does not belong', (_name, value) => {
    for (const path of places(good())) {
      const was = at(good(), path);
      if (typeof value === 'string' && typeof was === 'string') continue;
      if (typeof value === 'boolean' && path.at(-1) === 'noindex') continue;
      if (value === null && NULLABLE.includes(path.at(-1) as string)) continue;
      const isEmptyList = Array.isArray(value) && value.length === 0;
      if (
        isEmptyList &&
        typeOf(was) === 'array' &&
        !['pages', 'languages'].includes(`${path.at(-1)}`)
      )
        continue;
      const isEmptyText = typeOf(value) === 'object' && Object.keys(value as object).length === 0;
      if (isEmptyText && !(value instanceof Map) && TEXTS.some((t) => t.join() === path.join()))
        continue;
      const found = issues(withValue(path, value));
      expect([path.join('.'), found.length > 0]).toEqual([path.join('.'), true]);
      for (const issue of found) expect(issue.startsWith(path.join('.'))).toBe(true);
    }
    expect(siteDocSchema.safeParse(value).success).toBe(false);
  });

  it('takes no other format and no other choice of a design', () => {
    for (const v of [0, 2, '1', 1.5]) expect(issues(withValue(['format'], v))).toHaveLength(1);
    const choices: Record<string, string[]> = {
      radius: ['none', 'small', 'large'],
      font: ['system', 'manrope', 'alexandria'],
      density: ['airy', 'normal'],
      header: ['bar', 'center'],
    };
    for (const [name, values] of Object.entries(choices)) {
      for (const v of values) accepts(['design', name], v);
      for (const v of ['', 'constructor', '__proto__', values[0]?.toUpperCase()]) {
        expect(issues(withValue(['design', name], v))).toHaveLength(1);
      }
    }
  });

  it('leaves the content of a section to its part, but it must be there', () => {
    for (const v of [null, 1, 'x', [], { a: { b: [1] } }]) accepts([...SECTION, 'content'], v);
  });
});
