// @vitest-environment node
// `checkSite` against values nobody expects: it answers each, in time, and never with an exception.
import { describe, expect, it } from 'vitest';
import { createSiteCheck } from '../../src/check/index.ts';
import { checkSite, designFrom, SITE_LIMITS } from '../../src/index.ts';
import { TEST_OPTIONS, TEST_PARTS, testSite } from '../support/test-parts.tsx';

const checkTest = createSiteCheck(TEST_PARTS);
const check = (doc: unknown) => checkTest(doc, TEST_OPTIONS);
const codes = (doc: unknown): string[] => {
  const result = check(doc);
  return result.ok ? [] : result.problems.map((p) => p.code);
};
const fail = (): never => {
  throw new Error('a trap');
};

describe('never throws', () => {
  const cycle: Record<string, unknown> = {};
  cycle.self = cycle;
  let deep: unknown = 1;
  for (let i = 0; i < 100_000; i++) deep = i % 2 ? [deep] : { a: deep };
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();

  it.each<[string, unknown]>([
    ['undefined', undefined],
    ['a function', () => 1],
    ['a symbol', Symbol('x')],
    ['a BigInt', 1n],
    ['a BigInt inside', { ...testSite(), format: 1n }],
    ['a cycle', cycle],
    ['100,000 levels', deep],
    ['100,000 levels in a content', withContent(deep)],
    ['a proxy that throws', new Proxy({}, { get: fail, ownKeys: fail })],
    [
      'a proxy that throws on everything',
      new Proxy(testSite(), { getPrototypeOf: fail, get: fail }),
    ],
    ['a revoked proxy', revoked.proxy],
    [
      'a getter that throws',
      {
        ...testSite(),
        get name() {
          return fail();
        },
      },
    ],
    ['a `toJSON` that throws', { toJSON: fail }],
    ['a `toJSON` that gives nothing', { toJSON: () => undefined }],
    [
      'a getter that throws nothing at all',
      {
        get a() {
          throw undefined;
        },
      },
    ],
  ])('%s is not_json', (_name, value) => {
    expect(check(value)).toEqual({ ok: false, problems: [{ path: '', code: 'not_json' }] });
  });

  it.each<[string, unknown]>([
    ['null', null],
    ['a number', 7],
    ['a string', 'x'],
    ['a truth value', true],
    ['a list', []],
    ['a Date', new Date(0)],
    ['a Date that is none', new Date(Number.NaN)],
    ['a `toJSON` that gives a text', { toJSON: () => 'x' }],
  ])('%s is bad_value', (_name, value) => {
    expect(check(value)).toEqual({ ok: false, problems: [{ path: '', code: 'bad_value' }] });
  });

  it('an object without anything names what is missing', () => {
    for (const value of [{}, Object.create(null), new Map([['format', 1]]), /x/]) {
      expect(new Set(codes(value))).toEqual(new Set(['missing']));
    }
  });

  it('a member every object has is a name like any other', () => {
    for (const name of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
      const inAll: ((doc: ReturnType<typeof testSite>) => void)[] = [
        (d) => {
          d.nav = [name];
        },
        (d) => {
          d.pages[0].key = name;
        },
        (d) => {
          d.pages[0].sections[0].part = name;
        },
        (d) => {
          d.pages[0].sections[0].variant = name;
        },
        (d) => {
          d.languages = ['sv', name];
        },
        (d) => {
          d.pages[0].title = JSON.parse(`{"sv":"x","en":"x","${name}":"x"}`);
        },
        (d) => {
          d.pages[0].sections[0].content.picture.image = name;
        },
        (d) => {
          d.pages[0].sections[0].content.link = name;
        },
      ];
      for (const [i, change] of inAll.entries()) {
        const doc = testSite();
        change(doc);
        const found = codes(doc);
        // `constructor` is a page key by its letters, and a page may have it.
        if (i === 1 && name === 'constructor') expect(found).toEqual([]);
        else expect([name, i, found.length]).toEqual([name, i, 1]);
        expect(found).not.toContain('not_json');
      }
    }
  });

  it('a part that throws is no exception for the caller', () => {
    const broken = TEST_PARTS.map((part) => ({ ...part, texts: fail }));
    expect(createSiteCheck(broken)(testSite(), TEST_OPTIONS)).toEqual({
      ok: false,
      problems: [{ path: '', code: 'not_json' }],
    });
  });
});

function withContent(content: unknown): unknown {
  const doc = testSite();
  doc.pages[0].sections[0].content = content;
  return doc;
}

describe('the accepted document', () => {
  it('is a copy that later changes of the input do not reach', () => {
    const input = testSite();
    const result = check(input);
    input.name = 'Changed';
    input.pages[0].sections[0].content.link = 'javascript:x';
    input.pages.length = 1;
    expect(result).toEqual({ ok: true, doc: testSite(), notes: [] });
  });

  it('is what was judged, when a getter answers differently the second time', () => {
    let reads = 0;
    const input = testSite();
    Object.defineProperty(input.pages[0].sections[0].content, 'link', {
      enumerable: true,
      get: () => (reads++ === 0 ? 'about' : 'javascript:x'),
    });
    const result = check(input);
    expect(reads).toBe(1);
    const doc = testSite();
    doc.pages[0].sections[0].content.link = 'about';
    expect(result).toEqual({ ok: true, doc, notes: [] });
  });

  it('is plain and frozen to its depth', () => {
    const result = check(testSite());
    if (!result.ok) throw new Error('refused');
    const walk = (value: unknown): void => {
      if (typeof value !== 'object' || value === null) return;
      expect(Object.isFrozen(value)).toBe(true);
      expect([Object.prototype, Array.prototype]).toContain(Object.getPrototypeOf(value));
      Object.values(value).forEach(walk);
    };
    walk(result.doc);
  });

  it('may come from frozen objects and from objects without a prototype', () => {
    const bare = (value: unknown): unknown => {
      if (Array.isArray(value)) return Object.freeze(value.map(bare));
      if (typeof value !== 'object' || value === null) return value;
      const out = Object.create(null);
      for (const [name, member] of Object.entries(value)) out[name] = bare(member);
      return Object.freeze(out);
    };
    expect(check(bare(testSite()))).toEqual({ ok: true, doc: testSite(), notes: [] });
  });
});

it('accepts the colours `designFrom` makes of 1,000 seeds, light and dark (Q45.704)', () => {
  // mulberry32 from a fixed start: the same seeds on every run.
  let state = 45_704;
  const random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const color = () =>
    `#${Math.floor(random() * 0x1000000)
      .toString(16)
      .padStart(6, '0')}`;
  const doc = testSite();
  for (let i = 0; i < 1_000; i++) {
    const seed = { main: i % 7 ? color() : null, accent: i % 3 ? color() : null };
    for (const dark of [false, true]) {
      doc.design.colors = designFrom({ ...seed, dark });
      const result = check(doc);
      expect(result.ok ? 'ok' : { seed, dark, problems: result.problems }).toBe('ok');
    }
  }
}, 60_000);

describe('size', () => {
  const bytes = (doc: unknown) => Buffer.byteLength(JSON.stringify(doc), 'utf8');
  /** The test site, with an unknown part whose content fills it to `size` bytes. */
  function sized(size: number, fill: string) {
    const doc = testSite();
    doc.pages[0].sections[0].content = '';
    const width = Buffer.byteLength(fill, 'utf8');
    const room = size - bytes(doc);
    doc.pages[0].sections[0].content =
      fill.repeat(Math.floor(room / width)) + 'x'.repeat(room % width);
    expect(bytes(doc)).toBe(size);
    return doc;
  }

  it('is counted in bytes of UTF-8, the limit itself included', () => {
    for (const fill of ['x', 'å', '€', '\u{1f600}']) {
      expect(codes(sized(SITE_LIMITS.docBytes, fill))).toEqual(['bad_value']);
      expect(codes(sized(SITE_LIMITS.docBytes + 1, fill))).toEqual(['too_large']);
    }
  });

  it('a small value that is written out as gigabytes is too large at once', () => {
    let twice: unknown = [];
    for (let i = 0; i < 60; i++) twice = [twice, twice];
    const start = performance.now();
    expect(codes(twice)).toEqual(['too_large']);
    expect(codes(new Array(1_000_000))).toEqual(['too_large']);
    expect(performance.now() - start).toBeLessThan(1_000);
  });

  /** Fills every text of the document with `make(longest length)`, up to the limit of bytes. */
  function hostile(make: (max: number) => string) {
    const doc = testSite();
    const every = doc.pages[0].sections[0].content;
    const text = (max: number) => ({ sv: make(max), en: make(max) });
    doc.name = make(120);
    const filled = {
      ...every,
      title: text(80),
      body: text(5_000),
      who: make(50),
      picture: { ...every.picture, alt: text(300) },
      extra: { kind: 'note', note: text(40) },
    };
    const last = doc.pages.pop();
    for (const page of doc.pages) {
      page.title = text(120);
      page.description = text(320);
      page.sections = [];
    }
    doc.pages.push(last);
    let id = 0;
    fill: for (const page of doc.pages) {
      while (page.sections.length < 29) {
        const section = {
          id: `h${id++}`,
          part: 'every',
          variant: 'plain',
          content: filled,
          facts: [],
        };
        if (bytes(doc) + bytes(section) + 1 > SITE_LIMITS.docBytes) break fill;
        page.sections.push(section);
      }
    }
    expect(bytes(doc)).toBeGreaterThan(SITE_LIMITS.docBytes * 0.95);
    return doc;
  }
  const repeat = (unit: string, max: number) =>
    unit.repeat(Math.ceil(max / unit.length)).slice(0, max);
  /** At most 200 `[` a text, which is what its field takes, and the rest from `unit`. */
  const brackets = (unit: string) => (max: number) =>
    `${'['.repeat(Math.min(200, Math.floor(max / 2)))}${repeat(unit, max - Math.min(200, Math.floor(max / 2)))}`;

  it.each<[string, (max: number) => string]>([
    ['brackets and stars', brackets('*')],
    ['brackets and letters', brackets('x')],
    ['brackets, then closed ones', brackets(']')],
    ['brackets that never open an address', brackets('](')],
    ['only stars', (max) => repeat('*', max)],
    ['a star and a letter', (max) => repeat('*x', max)],
    ['two stars and a letter', (max) => repeat('**x', max)],
    ['code that does not end', (max) => repeat('*`', max)],
    ['links', (max) => repeat(`[x](about)${' '.repeat(15)}`, max)],
    ['lines', (max) => repeat('- x\n', max)],
    ['spaces', (max) => repeat(' ', max)],
    ['invisible characters', (max) => repeat(String.fromCharCode(0xad), max)],
  ])('a document at the limit is answered within 3 s: %s', (_name, make) => {
    const doc = hostile(make);
    const start = performance.now();
    const found = codes(doc);
    expect(performance.now() - start).toBeLessThan(3_000);
    expect(found).not.toContain('not_json');
    expect(found).not.toContain('too_large');
    expect(found).not.toContain('bad_value');
  });

  const members = (n: number, value: unknown) =>
    Object.fromEntries(Array.from({ length: n }, (_, i) => [`m${i}`, value]));
  const sections = Array.from({ length: 30 }, () => ({ ...members(30, 0) }));
  it.each<[string, (doc: ReturnType<typeof testSite>) => void]>([
    ['unknown members', (d) => Object.assign(d, members(30_000, 0))],
    [
      'languages of a text',
      (d) => {
        d.pages[0].title = members(30_000, 0);
      },
    ],
    [
      'sections of nothing known',
      (d) => {
        d.pages = Array.from({ length: 40 }, () => ({ ...d.pages[0], sections }));
      },
    ],
  ])('thousands of problems are answered within 3 s, with 200: %s', (_name, change) => {
    const doc = testSite();
    change(doc);
    const start = performance.now();
    expect(codes(doc)).toHaveLength(200);
    expect(performance.now() - start).toBeLessThan(3_000);
  });
});

it('`checkSite` knows the parts of the package and no others', () => {
  const result = checkSite(testSite(), TEST_OPTIONS);
  expect(result.ok ? [] : result.problems.map((p) => p.code)).toContain('unknown_part');
});
