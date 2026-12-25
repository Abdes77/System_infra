// @vitest-environment node
// `readDoc`: whatever is handed in comes back as a document that can be trusted in form, or is named.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { readDoc } from '../src/check/read-doc.ts';
import type { PostDoc } from '../src/doc.ts';

type Bag = Record<string, unknown>;

const channel = () => ({
  text: 'Hello',
  title: 'T',
  link: 'https://ours.example.com/a',
  linkTitle: null,
  mediaIds: ['p', 'q'],
  wishes: { p: 'crop', q: 'ground' },
  options: { topic: 'offer' },
});
const good = () => ({
  format: 1,
  language: 'en',
  base: {
    text: 'Hello',
    link: null,
    hashtags: ['boats'],
    mediaIds: ['p'],
    alt: { p: 'A boat' },
  },
  channels: { a: channel(), b: channel() },
  claims: [{ quote: 'Hello', facts: ['f1'] }],
  ai: { text: false, pictures: true },
});

/** `good()` with the member at `path` set to `value`, or taken away when no value is given. */
function changed(path: string, ...value: unknown[]): Bag {
  const doc = good() as unknown as Bag;
  const keys = path.split('.');
  const last = keys.pop() as string;
  const at = keys.reduce((bag, key) => bag[key] as Bag, doc);
  if (value.length === 0) delete at[last];
  else at[last] = value[0];
  return doc;
}

/** The fault at `path`: in channel `a` only `a` is left out, elsewhere there is no document. */
function refusedAt(input: unknown, path: string) {
  const { doc, faults } = readDoc(input);
  const inChannel = /^channels\.a(\.|$)/.test(path);
  expect(faults).toContainEqual({ channelId: inChannel ? 'a' : null, path });
  if (inChannel) expect(Object.keys(doc?.channels ?? {})).toEqual(['b']);
  else expect(doc).toBeNull();
}

const WRONG: [string, unknown][] = [
  ['format', 2],
  ['format', '1'],
  ['language', 1],
  ['base', []],
  ['base.text', ['x']],
  ['base.link', 1],
  ['base.hashtags', 'x'],
  ['base.hashtags.0', 1],
  ['base.mediaIds', {}],
  ['base.mediaIds.0', 7],
  ['base.alt', []],
  ['base.alt.p', null],
  ['channels', []],
  ['channels.a', 'x'],
  ['channels.a.text', null],
  ['channels.a.title', 1],
  ['channels.a.link', false],
  ['channels.a.linkTitle', {}],
  ['channels.a.mediaIds', 'p'],
  ['channels.a.mediaIds.1', ''],
  ['channels.a.wishes', null],
  ['channels.a.wishes.p', 'stretch'],
  ['channels.a.options', 'x'],
  ['channels.a.options.topic', 3],
  ['claims', {}],
  ['claims.0', 'x'],
  ['claims.0.quote', 1],
  ['claims.0.facts', 'f1'],
  ['claims.0.facts.0', 1],
  ['ai', null],
  ['ai.text', 0],
  ['ai.pictures', 'true'],
];
const MEMBERS = [
  'format',
  'language',
  'base',
  'channels',
  'claims',
  'ai',
  'base.text',
  'base.link',
  'base.hashtags',
  'base.mediaIds',
  'base.alt',
  'channels.a.text',
  'channels.a.title',
  'channels.a.link',
  'channels.a.linkTitle',
  'channels.a.mediaIds',
  'channels.a.wishes',
  'channels.a.options',
  'claims.0.quote',
  'claims.0.facts',
  'ai.text',
  'ai.pictures',
];
const LEVELS = ['', 'base.', 'channels.a.', 'claims.0.', 'ai.'];

const many = (n: number) => Array.from({ length: n }, (_, i) => `i${i}`);
const entries = (n: number, value: unknown) =>
  Object.fromEntries(many(n).map((key) => [key, value]));
const channels = (n: number) =>
  Object.fromEntries(many(n).map((key) => [key, { ...channel(), options: {} }]));
const LONG = (n: number) => 'x'.repeat(n);

/** Where, the value at the limit, the value above it. */
const LIMITS: [string, string, unknown, unknown][] = [
  ['base text', 'base.text', LONG(100_000), LONG(100_001)],
  ['channel text', 'channels.a.text', LONG(100_000), LONG(100_001)],
  ['language', 'language', LONG(10_000), LONG(10_001)],
  ['link', 'base.link', LONG(10_000), LONG(10_001)],
  ['title', 'channels.a.title', LONG(10_000), LONG(10_001)],
  ['a hashtag', 'base.hashtags.0', LONG(10_000), LONG(10_001)],
  ['an alternative text', 'base.alt.p', LONG(10_000), LONG(10_001)],
  ['an option', 'channels.a.options.topic', LONG(10_000), LONG(10_001)],
  ['a quote', 'claims.0.quote', LONG(10_000), LONG(10_001)],
  ['a media id', 'base.mediaIds.0', LONG(200), LONG(201)],
  ['a fact', 'claims.0.facts.0', LONG(200), LONG(201)],
  ['media ids', 'base.mediaIds', many(100), many(101)],
  ['media ids of a channel', 'channels.a.mediaIds', many(100), many(101)],
  ['hashtags', 'base.hashtags', many(200), many(201)],
  ['claims', 'claims', Array(200).fill(good().claims[0]), Array(201).fill(good().claims[0])],
  ['facts', 'claims.0.facts', many(100), many(101)],
  ['alternative texts', 'base.alt', entries(100, 'x'), entries(101, 'x')],
  ['options', 'channels.a.options', entries(100, 'x'), entries(101, 'x')],
  ['wishes', 'channels.a.wishes', entries(100, 'crop'), entries(101, 'crop')],
  ['channels', 'channels', channels(50), channels(51)],
];

const bytesOf = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

/** A document of exactly `bytes` bytes as JSON, its texts of signs that are written in many ways. */
function ofBytes(bytes: number) {
  const doc = good();
  doc.base.text = '"\\\n\u0001é€😀\ud800'.repeat(3000);
  doc.channels.a.text = LONG(100_000);
  doc.channels.b.text = '';
  doc.language = '';
  const rest = bytes - bytesOf(doc);
  doc.channels.b.text = LONG(Math.min(rest, 100_000));
  doc.language = LONG(rest - doc.channels.b.text.length);
  expect(bytesOf(doc)).toBe(bytes);
  return doc;
}

describe('a good document', () => {
  it('comes back equal, as a new object, and the input stays', () => {
    const input = good();
    const { doc, faults } = readDoc(input);
    expect(faults).toEqual([]);
    expect(doc).toEqual(good());
    expect(input).toEqual(good());
    expect(doc).not.toBe(input);
    expect(doc?.channels.a).not.toBe(input.channels.a);
    expect(doc?.base.mediaIds).not.toBe(input.base.mediaIds);
  });

  it('may be empty everywhere, and made without a prototype', () => {
    const empty: PostDoc = {
      format: 1,
      language: '',
      base: { text: '', link: null, hashtags: [], mediaIds: [], alt: {} },
      channels: {},
      claims: [],
      ai: { text: false, pictures: false },
    };
    expect(readDoc(empty)).toEqual({ doc: empty, faults: [] });
    const bare = Object.assign(Object.create(null), empty);
    expect(Object.getPrototypeOf(readDoc(bare).doc)).toBe(Object.prototype);
  });
});

describe('each member', () => {
  it.each(WRONG)('of a wrong type: %s = %j', (path, value) => {
    refusedAt(changed(path, value), path);
  });

  it.each(MEMBERS)('missing: %s', (path) => {
    refusedAt(changed(path), path);
  });

  it.each(LEVELS)('extra in "%s"', (level) => {
    refusedAt(changed(`${level}more`, 1), `${level}more`);
  });

  it.each([null, undefined, 1, 'x', true, [], () => 1])('that is the document: %s', (input) => {
    expect(readDoc(input)).toEqual({ doc: null, faults: [{ channelId: null, path: '' }] });
  });

  it.each(WRONG)('is named once: %s = %j', (path, value) => {
    expect(readDoc(changed(path, value)).faults.filter((f) => f.path === path)).toHaveLength(1);
  });

  it('is named for every channel that has a fault', () => {
    const input = changed('channels.a.text', 1);
    (input.channels as Bag).b = 2;
    const { doc, faults } = readDoc(input);
    expect(doc?.channels).toEqual({});
    expect(faults.map((f) => f.channelId)).toEqual(['a', 'b']);
  });
});

describe('every limit', () => {
  it.each(LIMITS)('%s: at it', (_name, path, at) => {
    expect(readDoc(changed(path, at)).faults).toEqual([]);
  });

  it.each(LIMITS)('%s: above it', (_name, path, _at, above) => {
    refusedAt(changed(path, above), path);
  });

  it.each([
    ['a media id', 'base.mediaIds.0'],
    ['a fact', 'claims.0.facts.0'],
  ])('%s is 1 character at least and no name of the prototype', (_name, path) => {
    for (const bad of ['', '__proto__', 'constructor', 'prototype']) {
      refusedAt(changed(path, bad), path);
    }
  });

  it.each(['', '__proto__', 'constructor', 'prototype', LONG(201)])('a channel id %j', (key) => {
    const input = good() as unknown as Bag;
    Object.defineProperty(input.channels, key, { value: channel(), enumerable: true });
    const { doc, faults } = readDoc(input);
    expect(Object.keys(doc?.channels ?? {})).toEqual(['a', 'b']);
    expect(faults.map((f) => f.channelId)).toEqual([key.slice(0, 200)]);
  });

  it('an option key that names the prototype leaves the channel out', () => {
    const input = changed('channels.a.options', JSON.parse('{"__proto__":"x"}'));
    refusedAt(input, 'channels.a.options.__proto__');
  });

  it('262,144 bytes are taken, one more is not', () => {
    expect(readDoc(ofBytes(262_144)).faults).toEqual([]);
    expect(readDoc(ofBytes(262_145))).toEqual({
      doc: null,
      faults: [{ channelId: null, path: '' }],
    });
  });

  it('names few of very many faults', () => {
    const input = { ...good(), ...entries(100_000, 1) };
    (input.channels.a as Bag) = { ...channel(), ...entries(1000, 1) };
    const { doc, faults } = readDoc(input);
    expect(doc).toBeNull();
    expect(faults.length).toBe(60);
  });
});

describe('hostile values', () => {
  const thrower = () => {
    throw new Error('no');
  };

  it.each([
    'language',
    'channels.a',
    'channels.a.text',
    'channels.a.options.topic',
    'base.alt.p',
    'claims.0.quote',
  ])('a getter at %s', (path) => {
    const input = good() as unknown as Bag;
    const keys = path.split('.');
    const last = keys.pop() as string;
    const at = keys.reduce((bag, key) => bag[key] as Bag, input);
    let read = 0;
    Object.defineProperty(at, last, {
      enumerable: true,
      get: () => {
        read += 1;
        return thrower();
      },
    });
    refusedAt(input, path);
    expect(read).toBe(0);
  });

  const traps: ProxyHandler<object> = {
    get: thrower,
    ownKeys: thrower,
    getPrototypeOf: thrower,
    getOwnPropertyDescriptor: thrower,
  };

  it.each(['base', 'base.hashtags', 'channels.a', 'channels.a.mediaIds', 'claims'])(
    'a proxy that throws at %s',
    (path) => {
      const target = path.endsWith('s') ? [] : {};
      refusedAt(changed(path, new Proxy(target, traps)), path);
    },
  );

  it('a revoked proxy', () => {
    const { proxy, revoke } = Proxy.revocable([], {});
    revoke();
    refusedAt(changed('claims', proxy), 'claims');
    expect(readDoc(proxy).doc).toBeNull();
  });

  it('a proxy of a list that tells another length', () => {
    const lies = new Proxy([] as unknown[], {
      getOwnPropertyDescriptor: () => ({ value: 1e9, writable: true, configurable: false }),
    });
    expect(readDoc(changed('claims', lies)).doc).toBeNull();
  });

  it('a cycle', () => {
    const input = good() as unknown as Bag;
    (input.channels as Bag).a = input;
    input.claims = [input];
    expect(readDoc(input).doc).toBeNull();
  });

  it('a very deep value', () => {
    let deep: unknown = 'x';
    for (let i = 0; i < 100_000; i += 1) deep = [deep];
    refusedAt(changed('base.text', deep), 'base.text');
  });

  it('a sparse list, and a list with a member', () => {
    refusedAt(changed('base.hashtags', new Array(2)), 'base.hashtags.0');
    refusedAt(changed('base.hashtags', Object.assign(['x'], { more: 1 })), 'base.hashtags.more');
    refusedAt(changed('base.hashtags', new Array(1_000_000_000)), 'base.hashtags');
  });

  it('a class instance, a symbol key and a hidden member', () => {
    refusedAt(changed('ai', new Date(0)), 'ai');
    refusedAt({ ...good(), [Symbol('s')]: 1 }, 'Symbol(s)');
    const hidden = good();
    Object.defineProperty(hidden.ai, 'text', { enumerable: false });
    refusedAt(hidden, 'ai.text');
  });

  it('a text of a hundred million signs is not read through', () => {
    expect(readDoc(changed('base.text', LONG(100_000_000))).doc).toBeNull();
  });
});

describe('any value at all', () => {
  const anything = fc.anything({
    key: fc.oneof(
      fc.string(),
      fc.constantFrom('__proto__', 'constructor', 'prototype', 'text', 'a', '0'),
    ),
    withBigInt: true,
    withDate: true,
    withMap: true,
    withNullPrototype: true,
    withObjectString: true,
    withSet: true,
    withSparseArray: true,
    withTypedArray: true,
  });
  const PATHS = [...MEMBERS, ...WRONG.map(([path]) => path), 'channels.a', 'channels.b'];

  /** What comes back is read again without a fault; nothing throws. */
  function holds(input: unknown) {
    const { doc, faults } = readDoc(input);
    if (doc === null) expect(faults.length).toBeGreaterThan(0);
    else expect(readDoc(doc)).toEqual({ doc, faults: [] });
  }

  it('by itself', async () => {
    await fc.assert(fc.property(anything, holds), { numRuns: 500 });
  });

  it('in any place of a document, also behind a getter or another prototype', async () => {
    const how = fc.constantFrom('value', 'getter', 'prototype', 'key');
    await fc.assert(
      fc.property(fc.constantFrom(...PATHS), anything, how, (path, value, way) => {
        const input = good() as unknown as Bag;
        const keys = path.split('.');
        const last = keys.pop() as string;
        const at = keys.reduce((bag, key) => bag[key] as Bag, input);
        if (way === 'value') at[last] = value;
        else if (way === 'getter') {
          Object.defineProperty(at, last, { enumerable: true, get: () => value });
        } else if (way === 'prototype') {
          at[last] = Object.create(typeof value === 'object' ? value : null);
        } else {
          const key = typeof value === 'string' ? value : JSON.stringify(typeof value);
          // The language refuses a text as the length of a list, so no caller can hand one over.
          fc.pre(!(Array.isArray(at) && key === 'length'));
          Object.defineProperty(at, key, { value, enumerable: true, configurable: true });
        }
        holds(input);
      }),
      { numRuns: 1000 },
    );
  });
});
