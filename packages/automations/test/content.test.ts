// @vitest-environment node
// `checkContent`: it never throws, what it accepts it accepts again, a forbidden piece is found
// wherever it stands, and no pattern takes long.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { AutomationDef } from '../src/index.ts';
import { checkContent, differences } from '../src/index.ts';
import { load } from './cases/load.ts';

const def = load('starts.json').definitions.reply as AutomationDef;
const RUNS = { seed: 44103, numRuns: 300 };

/** A value that is mostly right for its part, and sometimes anything. */
const often = <T>(arb: fc.Arbitrary<T>) =>
  fc.oneof({ weight: 6, arbitrary: arb }, { weight: 1, arbitrary: fc.anything() });
const text = fc.oneof(
  fc.string({ unit: 'binary', maxLength: 60 }),
  fc.constantFrom('', 'Be kind.', 'Greet {company}.', 'www.x', '5 kr'),
);
const contents = fc.record(
  {
    prompt: often(text),
    examples: often(fc.array(text, { maxLength: 4 })),
    warmth: often(fc.constantFrom(0, 0.5, 1, 1.005, -1)),
    tone: often(fc.constantFrom('friendly', 'formal', 'rude')),
    emoji: often(fc.boolean()),
  },
  { requiredKeys: ['prompt', 'examples', 'warmth', 'tone', 'emoji'] },
);

function againUnchanged(content: unknown): void {
  const first = checkContent(def, content);
  if (!first.ok) {
    expect(first.problems.length).toBeGreaterThan(0);
    return;
  }
  expect(Object.isFrozen(first.content)).toBe(true);
  expect(checkContent(def, first.content)).toStrictEqual(first);
}

const PIECES: Record<string, readonly string[]> = {
  link: [
    'https://firma.example',
    'www.firma',
    'firma.se',
    'mailto:anna',
    'tel:112',
    'xmailto:anna',
  ],
  email: ['anna@firma', 'a\uff20b'],
  phone: [
    '+46 70 123 45 67',
    '(08) 123-45-67',
    '070\u2013123 45 67',
    '08\u221212 34 56',
    '1234567',
  ],
  money: [
    '500 kr',
    '\u20ac20',
    'USD 20',
    '20 Eur',
    '20CAD',
    '5\u00a0SEK',
    'kr .50',
    '\u20ac-20',
    'EUR -5',
    'XAD 5',
  ],
  placeholder: ['{firm}', '{', '}', '{ company }'],
  tool_name: ['cancel_order', 'a\uff3fb'],
  markup: ['<', '>', '\x60\x60\x60'],
  invisible: ['\u200b', '\u00ad', '\u0007', '\r', '\u2028', '\ufe0f', '\u3164', '\u034f', '\ud83d'],
  direction: ['\u061c', '\u200e', '\u202e', '\u2069'],
};
const pieces = fc.constantFrom(
  ...Object.entries(PIECES).flatMap(([code, list]) => list.map((piece) => ({ code, piece }))),
);
const allowed = fc
  .array(
    fc.constantFrom('Be', 'kind', 'brief.', '{company}', 'book_meeting', '\n', 'e.g.', '\u00e5'),
    {
      maxLength: 20,
    },
  )
  .map((words) => words.join(' '));
/** Found inside a word as well: these codes look at no border of a word. */
const GLUED = new Set(['email', 'placeholder', 'markup', 'invisible', 'direction']);

describe('checkContent', () => {
  it('never throws for anything, and accepts again what it accepted', async () => {
    await fc.assert(fc.property(fc.anything(), againUnchanged), RUNS);
  });

  it('never throws for contents made from a definition, and accepts them again', async () => {
    await fc.assert(fc.property(contents, againUnchanged), RUNS);
  });

  it('finds a forbidden piece at any place of an allowed text', async () => {
    await fc.assert(
      fc.property(allowed, pieces, fc.nat(), fc.boolean(), (words, { code, piece }, at, list) => {
        const place = at % (words.length + 1);
        const put = GLUED.has(code) ? piece : ` ${piece} `;
        const bad = `${words.slice(0, place)}${put}${words.slice(place)}`;
        const content = { ...def.base, ...(list ? { examples: [bad] } : { prompt: bad }) };
        const answer = checkContent(def, content);
        expect(answer.ok).toBe(false);
        if (!answer.ok) {
          expect(answer.problems).toContainEqual({ part: list ? 'examples' : 'prompt', code });
        }
      }),
      { ...RUNS, numRuns: 600 },
    );
  });

  it('accepts ordinary instructions', () => {
    const prompt = [
      'You answer customers of {company} in {language}. Greet {first_name} by name.',
      'Read the whole message first: what is asked, and by when? Answer in 3 to 5 sentences.',
      'Hotel: ask for the dates (8 to 12 May). Offer a time (book_meeting) - promise none. Say "we" and "you", e.g. "we can help".',
    ].join('\n');
    expect(checkContent(def, { ...def.base, prompt })).toMatchObject({ ok: true });
  });

  it('answers a problem for a getter, a proxy, a circle, a BigInt and a hole', () => {
    const getter = {
      ...def.base,
      get prompt(): string {
        throw new Error('no');
      },
    };
    const revoked = Proxy.revocable({}, {});
    revoked.revoke();
    const trap = () => {
      throw new Error('no');
    };
    const circle: Record<string, unknown> = { ...def.base };
    circle.prompt = circle;
    const list: unknown[] = [];
    list.length = 2 ** 30;
    for (const content of [
      getter,
      revoked.proxy,
      new Proxy({}, { ownKeys: trap }),
      new Proxy({ ...def.base }, { get: trap }),
      circle,
      { ...def.base, warmth: 1n },
      { ...def.base, more: 1n },
      { ...def.base, examples: list },
      { ...def.base, more: list },
      { ...def.base, examples: new Proxy([], { get: trap }) },
      // biome-ignore lint/suspicious/noSparseArray: a hole is what is looked for
      { ...def.base, examples: ['a', , 'b'] },
    ]) {
      expect(checkContent(def, content)).toMatchObject({ ok: false });
    }
  });

  it('looks at the size of a long list of holes and of what stands behind a BigInt', () => {
    // JSON.stringify refuses the first at once and would take minutes for the second.
    const lists = [2 ** 30, 2 ** 26].map((length) => {
      const list: unknown[] = [];
      list.length = length;
      return { inside: list };
    });
    for (const more of [...lists, [1n, 'a'.repeat(65_536)]]) {
      const started = performance.now();
      expect(checkContent(def, { ...def.base, more })).toEqual({
        ok: false,
        problems: [
          { part: '', code: 'too_large' },
          { part: 'more', code: 'unknown_part' },
        ],
      });
      expect(performance.now() - started).toBeLessThan(200);
    }
  });

  it.each(['a', '1', ' ', '{', '_', '.'])('takes no long time for 8,000 of "%s"', (char) => {
    const long = char.repeat(8000);
    const started = performance.now();
    checkContent(def, { ...def.base, prompt: long });
    expect(performance.now() - started).toBeLessThan(200);
  });
});

describe('differences', () => {
  it('names the parts that differ, lists item by item, in the order of the first', () => {
    const a = { text: 'a', list: ['x', 'y'], same: ['z'], on: true };
    const b = { on: false, same: ['z'], list: ['y', 'x'], text: 'a' };
    expect(differences(a, b)).toEqual([
      { part: 'list', before: ['x', 'y'], after: ['y', 'x'] },
      { part: 'on', before: true, after: false },
    ]);
  });

  it('throws when the two do not have the same parts', () => {
    expect(() => differences({ a: 1 }, { b: 1 })).toThrow(TypeError);
    expect(() => differences({ a: 1 }, { a: 1, b: 1 })).toThrow(TypeError);
  });
});
