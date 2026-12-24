// @vitest-environment node
// The eight built-in kinds against the table of the plan, and every row of the codes of `checkPostKind`.
import { describe, expect, it } from 'vitest';
import { KNOWLEDGE_CATEGORIES } from '../../knowledge/src/categories.ts';
import { checkPostKind, POST_KINDS, type PostKind } from '../src/index.ts';

const good: PostKind = {
  key: 'pack.boats.launch',
  v: 1,
  names: { en: 'Launch' },
  about: 'business',
  asks: [{ key: 'on', type: 'date', required: true, names: { en: 'Day' }, from: null }],
  facts: ['services'],
  guide: { en: 'Say when.' },
  aiPictures: true,
  endsWith: 'on',
  notOn: [],
  automatic: true,
};
const anAsk = { key: 'x', type: 'text', required: false, names: { en: 'X' }, from: null };
const unitAsk = { ...anAsk, key: 'unit', type: 'unit', required: true };

const issues = (more: object) => checkPostKind({ ...good, ...more });
const listed = (more: object) => issues(more).map((i) => `${i.path} ${i.code}`);
const without = (name: keyof PostKind) => {
  const { [name]: _, ...rest } = good;
  return rest;
};

type Row = [string, 'text' | 'money' | 'percent' | 'date' | 'unit', boolean];
type Expected = [string, string, Row[], string[], boolean, string | null, boolean];
const TABLE: Expected[] = [
  [
    'arrival',
    'unit',
    [['unit', 'unit', true]],
    ['differentiators', 'warranties'],
    false,
    null,
    true,
  ],
  [
    'offer',
    'business',
    [
      ['what', 'text', true],
      ['price', 'money', false],
      ['off', 'percent', false],
      ['until', 'date', true],
    ],
    ['services', 'pricing', 'financing'],
    false,
    'until',
    true,
  ],
  [
    'news',
    'business',
    [['what', 'text', false]],
    ['services', 'brands', 'differentiators'],
    true,
    null,
    true,
  ],
  ['tip', 'business', [['topic', 'text', false]], ['services', 'faq'], true, null, true],
  ['review', 'review', [], ['reviews'], false, null, true],
  [
    'event',
    'business',
    [
      ['what', 'text', true],
      ['on', 'date', true],
      ['where', 'text', false],
    ],
    ['services', 'service_area'],
    true,
    'on',
    true,
  ],
  [
    'hours',
    'business',
    [
      ['what', 'text', true],
      ['from', 'date', true],
      ['until', 'date', false],
    ],
    ['hours'],
    true,
    null,
    true,
  ],
  ['team', 'business', [['what', 'text', false]], ['team'], false, null, false],
];

describe('the built-in kinds', () => {
  it('are eight, in the order of the table', () => {
    expect(POST_KINDS.map((k) => k.key)).toEqual(TABLE.map(([key]) => key));
  });

  it.each(TABLE)('%s is as the table says', (key, about, asks, facts, ai, endsWith, automatic) => {
    const kind = POST_KINDS.find((k) => k.key === key) as PostKind;
    expect(kind).toMatchObject({
      v: 1,
      about,
      facts,
      aiPictures: ai,
      endsWith,
      automatic,
      notOn: [],
    });
    expect(kind.asks.map((a) => [a.key, a.type, a.required])).toEqual(asks);
    expect(kind.asks.every((a) => a.from === null)).toBe(true);
    expect(kind.guide.en?.length).toBeGreaterThan(100);
  });

  it.each(POST_KINDS.map((k) => [k.key, k] as const))('%s has no fault', (key, kind) => {
    expect(checkPostKind({ ...kind, key: `pack.base.${key}` })).toEqual([]);
    expect(checkPostKind(kind)).toEqual([{ path: 'key', code: 'key' }]);
  });

  it('are frozen at every depth', () => {
    const loose: string[] = [];
    const walk = (value: unknown, path: string) => {
      if (typeof value !== 'object' || value === null) return;
      if (!Object.isFrozen(value)) loose.push(path);
      for (const [key, one] of Object.entries(value)) walk(one, `${path}.${key}`);
    };
    walk(POST_KINDS, 'POST_KINDS');
    expect(loose).toEqual([]);
  });

  it('may name every category of the knowledge base, and no other', () => {
    for (const category of KNOWLEDGE_CATEGORIES) expect(issues({ facts: [category] })).toEqual([]);
    expect(KNOWLEDGE_CATEGORIES).toHaveLength(14);
    expect(listed({ facts: ['services', 'gossip'] })).toEqual(['facts.1 facts']);
  });
});

describe('checkPostKind', () => {
  it('takes a good kind of a pack, also without a prototype and with other languages', () => {
    expect(checkPostKind(good)).toEqual([]);
    expect(checkPostKind(Object.assign(Object.create(null), good))).toEqual([]);
    expect(issues({ names: { en: 'A', sv: 'B', 'zh-Hant-TW': 'C', 'de-CH-1901': 'D' } })).toEqual(
      [],
    );
  });

  it.each([
    ['null', null],
    ['nothing', undefined],
    ['a number', 1],
    ['a text', 'x'],
    ['a list', []],
    ['a function', () => 1],
    ['a date', new Date(0)],
    ['a map', new Map()],
  ])('refuses %s', (_name, input) => {
    expect(checkPostKind(input)).toEqual([{ path: '', code: 'form' }]);
  });

  it.each<[string, object, string[]]>([
    ['an unknown member', { extra: 1 }, ['extra form']],
    [
      'an unknown member of an ask',
      { asks: [{ ...good.asks[0], extra: 1 }] },
      ['asks.0.extra form'],
    ],
    ['a wrong type', { automatic: 'yes' }, ['automatic form']],
    ['a wrong version', { v: 2 }, ['v form']],
    ['an unknown about', { about: 'person' }, ['about form']],
    [
      'an unknown ask type',
      { asks: [{ ...good.asks[0], type: 'time' }] },
      ['asks.0.type form', 'endsWith ends_with'],
    ],
    ['an ask that is no object', { asks: [good.asks[0], 1] }, ['asks.1 form']],
    ['a number as a name', { names: { en: 1 } }, ['names.en form']],
    ['a fact that is no text', { facts: [null] }, ['facts.0 form']],
    ['a value JSON cannot hold', { endsWith: undefined }, ['endsWith form']],
    ['a hole in a list', { facts: new Array(1) }, ['facts.0 form']],
    ['a list with a member', { facts: Object.assign(['faq'], { extra: 1 }) }, ['facts form']],
    ['a symbol member', { [Symbol('s')]: 1 }, ['Symbol(s) form']],
  ])('reports form for %s', (_name, more, expected) => {
    expect(listed(more)).toEqual(expected);
  });

  it.each(Object.keys(good) as (keyof PostKind)[])('reports form when %s is missing', (name) => {
    expect(checkPostKind(without(name))).toContainEqual({ path: name, code: 'form' });
  });

  it.each(['__proto__', 'constructor', 'toString', 'prototype', 'hasOwnProperty'])(
    'reports form for the prototype key %s',
    (key) => {
      const json = JSON.stringify(good);
      const input = JSON.parse(`{${JSON.stringify(key)}:{"en":"x"},${json.slice(1)}`);
      expect(checkPostKind(input)).toEqual([{ path: key, code: 'form' }]);
      const inMap = JSON.parse(`{"en":"A",${JSON.stringify(key)}:"B"}`);
      expect(listed({ names: inMap })).toEqual([`names.${key} form`]);
    },
  );

  it('reports form for an ask named as every object is', () => {
    const asks = [good.asks[0], { ...anAsk, key: 'constructor' }];
    expect(listed({ asks })).toEqual(['asks.1.key form']);
  });

  it.each([
    'launch',
    'pack.boats',
    'pack.boats.launch.more',
    'packs.boats.launch',
    'pack.Boats.launch',
    'pack.boats.1launch',
    `pack.boats.${'a'.repeat(41)}`,
    `pack.${'a'.repeat(41)}.launch`,
    'pack.boats.launch\n',
  ])('reports key for %j', (key) => {
    expect(listed({ key })).toEqual(['key key']);
  });

  it('takes parts of 40 characters', () => {
    expect(issues({ key: `pack.${'a'.repeat(40)}.${'b_1'.repeat(13)}c` })).toEqual([]);
  });

  it('reports key for an ask of a wrong form or a second one of its name', () => {
    expect(listed({ asks: [good.asks[0], { ...anAsk, key: 'Two words' }] })).toEqual([
      'asks.1.key key',
    ]);
    expect(listed({ asks: [good.asks[0], anAsk, anAsk] })).toEqual(['asks.2.key key']);
  });

  it.each<[string, object, string]>([
    ['names without en', { names: { sv: 'x' } }, 'names language'],
    ['an empty map', { guide: {} }, 'guide language'],
    [
      'an ask without en',
      { asks: [{ ...good.asks[0], names: { sv: 'x' } }] },
      'asks.0.names language',
    ],
    ['no tag', { names: { en: 'x', 'not a tag': 'x' } }, 'names.not a tag language'],
    ['an underscore tag', { guide: { en: 'x', en_US: 'x' } }, 'guide.en_US language'],
    ['an empty text', { names: { en: '' } }, 'names.en language'],
    ['a blank text', { guide: { en: ' \n ' } }, 'guide.en language'],
  ])('reports language for %s', (_name, more, expected) => {
    expect(listed(more)).toEqual([expected]);
  });

  it.each<[string, (length: number) => object, number, string]>([
    ['a name', (n) => ({ names: { en: 'a'.repeat(n) } }), 60, 'names.en too_long'],
    [
      'a name of signs outside the first plane',
      (n) => ({ names: { en: '😀'.repeat(n) } }),
      60,
      'names.en too_long',
    ],
    ['a guide', (n) => ({ guide: { en: 'a'.repeat(n) } }), 1500, 'guide.en too_long'],
    [
      'the name of an ask',
      (n) => ({ asks: [{ ...good.asks[0], names: { en: 'a'.repeat(n) } }] }),
      80,
      'asks.0.names.en too_long',
    ],
    [
      'the asks',
      (n) => ({
        asks: Array.from({ length: n }, (_, i) => (i ? { ...anAsk, key: `a${i}` } : good.asks[0])),
      }),
      12,
      'asks too_long',
    ],
    ['the facts', (n) => ({ facts: Array(n).fill('faq') }), 14, 'facts too_long'],
  ])('reports too_long for %s one over its limit', (_name, make, most, expected) => {
    expect(issues(make(most))).toEqual([]);
    expect(listed(make(most + 1))).toEqual([expected]);
  });

  it('reports too_long for the whole over 32,768 bytes as JSON', () => {
    const guide = (tags: number, sign: string) =>
      Object.fromEntries(
        Array.from({ length: tags }, (_, i) => [i ? `en-x-t${i}` : 'en', sign.repeat(1500)]),
      );
    expect(issues({ guide: guide(21, 'a') })).toEqual([]);
    expect(listed({ guide: guide(22, 'a') })).toEqual([' too_long']);
    // Bytes, not characters.
    expect(listed({ guide: guide(11, 'é') })).toEqual([' too_long']);
    const sized = (bytes: number) => {
      const full = guide(21, 'a');
      const rest = bytes - JSON.stringify({ ...good, guide: { ...full, sv: '' } }).length;
      return { guide: { ...full, sv: 'a'.repeat(rest) } };
    };
    expect(JSON.stringify({ ...good, ...sized(32_768) })).toHaveLength(32_768);
    expect(issues(sized(32_768))).toEqual([]);
    expect(listed(sized(32_769))).toEqual([' too_long']);
  });

  it.each<[string, object]>([
    ['a kind about a unit', { about: 'unit', asks: [...good.asks, unitAsk] }],
    ['a kind about a review', { about: 'review' }],
    ['an ask of a unit', { asks: [...good.asks, unitAsk] }],
    ['an ask of money', { asks: [...good.asks, { ...anAsk, type: 'money' }] }],
    ['an ask of a percentage', { asks: [...good.asks, { ...anAsk, type: 'percent' }] }],
  ])('reports ai_pictures for %s, and nothing without them', (_name, more) => {
    expect(listed(more)).toEqual(['aiPictures ai_pictures']);
    expect(issues({ ...more, aiPictures: false })).toEqual([]);
  });

  it('reports ends_with for no ask and for an ask that is no date', () => {
    expect(listed({ endsWith: 'x' })).toEqual(['endsWith ends_with']);
    expect(listed({ asks: [...good.asks, anAsk], endsWith: 'x' })).toEqual(['endsWith ends_with']);
    expect(issues({ endsWith: null })).toEqual([]);
  });

  it('reports automatic for a kind about people', () => {
    expect(listed({ key: 'pack.boats.team' })).toEqual(['automatic automatic']);
    expect(issues({ key: 'pack.boats.team', automatic: false })).toEqual([]);
    expect(issues({ key: 'pack.team.launch' })).toEqual([]);
  });

  it('reports about for a unit without a required ask of a unit', () => {
    const more = { about: 'unit', aiPictures: false };
    expect(listed(more)).toEqual(['about about']);
    expect(listed({ ...more, asks: [...good.asks, { ...unitAsk, required: false }] })).toEqual([
      'about about',
    ]);
    expect(issues({ ...more, asks: [...good.asks, unitAsk] })).toEqual([]);
  });

  it('reports network for a name that does not exist', () => {
    expect(issues({ notOn: ['x', 'tiktok'] })).toEqual([]);
    expect(listed({ notOn: ['x', 'myspace'] })).toEqual(['notOn.1 network']);
  });

  it('lists every fault at once, also beside faults of the form', () => {
    expect(
      listed({ key: 'no', extra: 1, facts: ['gossip'], notOn: ['fax'], endsWith: 'x' }),
    ).toEqual(['extra form', 'key key', 'facts.0 facts', 'notOn.0 network', 'endsWith ends_with']);
  });
});

describe('checkPostKind of hostile input', () => {
  it('refuses 1,000 levels and a cycle', () => {
    let deep: unknown = 'x';
    for (let i = 0; i < 1000; i += 1) deep = { a: deep };
    expect(checkPostKind(deep).length).toBeGreaterThan(0);
    expect(issues({ extra: deep }).length).toBeGreaterThan(0);
    const cycle: unknown[] = [];
    cycle.push(cycle, cycle);
    expect(issues({ facts: cycle }).every((i) => i.code === 'form')).toBe(true);
    // Twenty ways down from each level: more values than are copied.
    const wide: unknown[] = [];
    for (let i = 0; i < 20; i += 1) wide.push(wide);
    expect(issues({ facts: wide })).toContainEqual({ path: '', code: 'too_long' });
  });

  it('stops at what is far too big', () => {
    expect(issues({ facts: new Array(1_000_000_000) })).toContainEqual({
      path: '',
      code: 'too_long',
    });
    const long = 'a'.repeat(100_000);
    expect(issues({ facts: Array(1000).fill(long) })).toContainEqual({
      path: '',
      code: 'too_long',
    });
  });

  it('repeats only the first 80 characters of a member name in its paths', () => {
    // Whole, 60 KB of JSON (one long name over thousands of wrong values) kept the check busy for a minute.
    const nested = JSON.parse(
      `${'['.repeat(7)}${Array(5000).fill('[]').join(',')}${']'.repeat(7)}`,
    );
    const found = issues({ ['k'.repeat(50_000)]: nested });
    expect(found).toContainEqual({ path: 'k'.repeat(80), code: 'form' });
    expect(found.length).toBeGreaterThan(5000);
    expect(Math.max(...found.map((i) => i.path.length))).toBeLessThan(120);
  });

  it('reads no getter', () => {
    let reads = 0;
    const input = {
      ...good,
      get key(): string {
        reads += 1;
        throw new Error('boom');
      },
    };
    expect(checkPostKind(input)).toEqual([{ path: 'key', code: 'form' }]);
    const facts = Object.defineProperty([], 0, {
      enumerable: true,
      get: () => {
        reads += 1;
        throw new Error('boom');
      },
    });
    expect(listed({ facts })).toEqual(['facts.0 form']);
    expect(reads).toBe(0);
  });

  it('survives a proxy that throws', () => {
    const boom = () => {
      throw new Error('boom');
    };
    const proxy = new Proxy({}, { getPrototypeOf: boom, ownKeys: boom });
    expect(checkPostKind(proxy)).toEqual([{ path: '', code: 'form' }]);
    const revoked = Proxy.revocable([], {});
    revoked.revoke();
    expect(listed({ facts: revoked.proxy })).toEqual(['facts form']);
  });

  it.each(['\ud800', 'a\udc00b'])('refuses half a surrogate pair %j', (text) => {
    expect(listed({ names: { en: text } })).toEqual(['names.en form']);
  });
});
