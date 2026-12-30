// @vitest-environment node
// The matcher against a second, naive one on random patterns (Q48.105). `RegExp` is no judge here:
// on several variable items it goes back for tens of seconds; it only confirms small cases.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { matchesPattern, parsePattern } from '../src/index.ts';
import { matchCounted } from '../src/pattern.ts';

const SEED = 48_105;

const DIGITS = [...'0123456789'];
const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
const OTHERS = ['Å', 'Ä', 'Ö', 'Ü'];
/** What values are made of: all the above, and a few signs that no class can name. */
const ANY = [...DIGITS, ...LETTERS, ...OTHERS, 'a', 'å', ' ', '\u{10400}'];

interface Item {
  text: string;
  chars: string[];
  min: number;
  max: number;
}

const span = (from: string, to: string): string[] => {
  const all = from <= '9' ? DIGITS : LETTERS;
  return all.slice(all.indexOf(from), all.indexOf(to) + 1);
};

const literal = fc.constantFrom('A', 'B', 'C', 'Z', '0', '1', '9', ...OTHERS);
const range = fc
  .oneof(
    fc.tuple(fc.constantFrom(...LETTERS), fc.constantFrom(...LETTERS)),
    fc.tuple(fc.constantFrom(...DIGITS), fc.constantFrom(...DIGITS)),
  )
  .map((ends) => [...ends].sort() as [string, string]);
const part = fc.oneof(
  { arbitrary: literal.map((c) => ({ text: c, chars: [c] })), weight: 2 },
  {
    arbitrary: range.map(([a, b]) => ({ text: `${a}-${b}`, chars: span(a, b) })),
    weight: 1,
  },
);
const atom = fc.oneof(
  literal.map((c) => ({ text: c, chars: [c] })),
  fc.array(part, { minLength: 1, maxLength: 3 }).map((parts) => ({
    text: `[${parts.map((p) => p.text).join('')}]`,
    chars: [...new Set(parts.flatMap((p) => p.chars))],
  })),
);
const count = fc.oneof(
  { arbitrary: fc.integer({ min: 0, max: 4 }), weight: 9 },
  { arbitrary: fc.integer({ min: 0, max: 30 }), weight: 1 },
);
const repeat = fc.oneof(
  fc.constant({ text: '', min: 1, max: 1 }),
  count.map((n) => ({ text: `{${n || 1}}`, min: n || 1, max: n || 1 })),
  fc.tuple(count, count).map(([a, b]) => {
    const min = Math.min(a, b);
    const max = Math.max(a, b, 1);
    return { text: `{${min},${max}}`, min, max };
  }),
);
const item: fc.Arbitrary<Item> = fc.tuple(atom, repeat).map(([a, r]) => ({
  text: a.text + r.text,
  chars: a.chars,
  min: r.min,
  max: r.max,
}));

const textOf = (items: readonly Item[]): string => items.map((i) => i.text).join('');
const inBounds = (items: readonly Item[]): boolean =>
  textOf(items).length <= 98 && items.reduce((sum, i) => sum + i.min, 0) <= 64;
const patternOf = fc.array(item, { minLength: 1, maxLength: 8 }).filter(inBounds);

/** The naive matcher: the positions of the spread-out pattern as a set of plain numbers. */
function naive(items: readonly Item[], value: string): boolean {
  const places: { chars: string[]; may: boolean }[] = [];
  for (const i of items) {
    for (let k = 0; k < i.max; k += 1) places.push({ chars: i.chars, may: k >= i.min });
  }
  const close = (set: Set<number>): Set<number> => {
    // A set is walked in the order of insertion, also over what is added during the walk.
    for (const p of set) if (places[p]?.may === true) set.add(p + 1);
    return set;
  };
  let at = close(new Set([0]));
  for (const c of value) {
    const next = new Set<number>();
    for (const p of at) if (places[p]?.chars.includes(c) === true) next.add(p + 1);
    if (next.size === 0) return false;
    at = close(next);
  }
  return at.has(places.length);
}

/** Numbers that decide how a fitting value is made. */
const picks = fc.array(fc.nat(1000), { minLength: 8, maxLength: 8 });

function fitting(items: readonly Item[], seeds: readonly number[]): string {
  return items
    .map((i, at) => {
      const seed = seeds[at] as number;
      const n = i.min + (seed % (i.max - i.min + 1));
      return Array.from({ length: n }, (_, k) => i.chars[(seed + 7 * k) % i.chars.length]).join('');
    })
    .join('');
}

/** One character changed, added or taken away. */
function almost(value: string, where: number, how: number, c: string): string {
  const chars = [...value];
  const at = where % (chars.length + 1);
  if (how === 0) chars.splice(at, 0, c);
  else if (how === 1) chars.splice(at, 1);
  else chars.splice(at, 1, c);
  return chars.join('');
}

describe('random patterns', () => {
  it('random pattern: 10,000 patterns answer as the naive matcher does', async () => {
    let yes = 0;
    let no = 0;
    await fc.assert(
      fc.property(
        patternOf,
        picks,
        fc.nat(1000),
        fc.nat(2),
        fc.constantFrom(...ANY),
        fc.integer({ min: 1, max: 40 }),
        (items, seeds, where, how, c, over) => {
          const pattern = parsePattern(`^${textOf(items)}$`);
          if (pattern === null) throw new Error('a pattern of the grammar is accepted');
          const good = fitting(items, seeds);
          const longest = items.reduce((sum, i) => sum + i.max, 0);
          const long = good + ((items[0] as Item).chars[0] as string).repeat(longest + over);
          expect(matchesPattern(pattern, good)).toBe(true);
          expect(naive(items, good)).toBe(true);
          const near = almost(good, where, how, c);
          const answer = matchesPattern(pattern, near);
          expect(answer).toBe(naive(items, near));
          if (answer) yes += 1;
          else no += 1;
          expect(matchesPattern(pattern, long)).toBe(false);
          expect(naive(items, long)).toBe(false);
        },
      ),
      { seed: SEED, numRuns: 10_000 },
    );
    // The values that almost fit are of both kinds, so the comparison means something.
    expect(yes).toBeGreaterThan(500);
    expect(no).toBeGreaterThan(5000);
  }, 30_000);

  it('random pattern: small cases are confirmed by the engine of the language', async () => {
    const small = fc
      .array(item, { minLength: 1, maxLength: 4 })
      .filter((items) => inBounds(items) && items.filter((i) => i.min !== i.max).length <= 2);
    const value = fc
      .array(fc.constantFrom('A', 'B', 'C', '0', '1', 'Å', '\u{10400}'), { maxLength: 20 })
      .map((chars) => chars.join(''));
    await fc.assert(
      fc.property(small, value, picks, (items, random, seeds) => {
        const text = textOf(items);
        const pattern = parsePattern(text);
        if (pattern === null) throw new Error('a pattern of the grammar is accepted');
        const judge = new RegExp(`^(?:${text})$`, 'u');
        for (const v of [random, fitting(items, seeds)]) {
          if ([...v].length <= 20) expect(matchesPattern(pattern, v)).toBe(judge.test(v));
        }
      }),
      { seed: SEED, numRuns: 500 },
    );
  });

  it('random pattern: fixed cases over the whole range of lengths and counts', () => {
    const cases: [string, string, boolean][] = [
      ['A{0,64}', '', true],
      ['A{0,64}', 'A'.repeat(64), true],
      ['A{0,64}', 'A'.repeat(65), false],
      ['A{64}', 'A'.repeat(64), true],
      ['A{64}', 'A'.repeat(63), false],
      ['A'.repeat(64), 'A'.repeat(64), true],
      ['A{0,64}'.repeat(14), 'A'.repeat(896), true],
      ['A{0,64}'.repeat(14), 'A'.repeat(897), false],
      ['A{0,64}'.repeat(14), `${'A'.repeat(500)}B`, false],
      ['[0-9A-Z]{0,64}'.repeat(7), 'Z9'.repeat(224), true],
      [`${'[AB]{0,64}'.repeat(9)}C`, `${'AB'.repeat(288)}C`, true],
      [`${'[AB]{0,64}'.repeat(9)}C`, 'AB'.repeat(288), false],
      [`A{64}${'B{0,64}'.repeat(13)}`, `${'A'.repeat(64)}${'B'.repeat(832)}`, true],
      ['\u{10400}{0,64}'.repeat(12), '\u{10400}'.repeat(768), true],
    ];
    for (const [text, value, answer] of cases) {
      expect(text.length).toBeLessThanOrEqual(100);
      const pattern = parsePattern(text);
      if (pattern === null) throw new Error(`refused: ${text}`);
      expect(matchesPattern(pattern, value), `${text} ${value.length}`).toBe(answer);
    }
  });

  it('random pattern: the work grows with the value and no faster', () => {
    // With n: 4n characters still fit. The last two look at every range of a class before `A`.
    const worst: [string, number][] = [
      ['A{0,64}'.repeat(14), 90],
      ['[AAAAAAAA]{0,64}'.repeat(6), 90],
      ['A{1,64}'.repeat(14), 90],
      [`${'[A-Z]{0,64}'.repeat(8)}[A-Z]{1,64}`, 90],
      [`[${'B'.repeat(7)}A]{0,64}`.repeat(6), 90],
      [`[${'B'.repeat(91)}A]{0,64}`, 16],
    ];
    for (const [text, n] of worst) {
      const pattern = parsePattern(text);
      if (pattern === null) throw new Error(`refused: ${text}`);
      const small = { steps: 0 };
      const large = { steps: 0 };
      expect(matchCounted(pattern, 'A'.repeat(n), small), text).toBe(true);
      expect(matchCounted(pattern, 'A'.repeat(4 * n), large), text).toBe(true);
      expect(small.steps).toBeGreaterThan(0);
      expect(large.steps).toBeLessThanOrEqual(5 * small.steps);
      // The bound the comment of the matcher names: each place and each of its ranges once.
      const perCharacter = pattern.places.reduce((sum, p) => sum + 1 + p.ranges.length, 0);
      expect(large.steps).toBeLessThanOrEqual(4 * n * perCharacter);
      // Longer than the longest possible: no work at all.
      const beyond = { steps: 0 };
      expect(matchCounted(pattern, 'A'.repeat(1_000_000), beyond)).toBe(false);
      expect(beyond.steps).toBe(0);
    }
  });

  it('random pattern: any text is answered and nothing is thrown', async () => {
    const piece = fc.constantFrom(...'^$[]{},-|*+?.\\()AZÅa09 ', '{1,2}', '[A-Z]', '\ud801');
    const text = fc.oneof(
      fc.string({ unit: 'binary', maxLength: 120 }),
      fc.array(piece, { maxLength: 30 }).map((p) => p.join('')),
    );
    await fc.assert(
      fc.property(text, (t) => {
        const pattern = parsePattern(t);
        if (pattern !== null) expect(typeof matchesPattern(pattern, t)).toBe('boolean');
      }),
      { seed: SEED, numRuns: 2000 },
    );
  });
});

describe('the source', () => {
  it('no regexp: nothing in src makes a regular expression of a text', () => {
    const src = fileURLToPath(new URL('../src', import.meta.url));
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) =>
      f.endsWith('.ts'),
    );
    expect(files).toContain('pattern.ts');
    for (const file of files) {
      const source = readFileSync(join(src, file), 'utf8');
      expect(source.includes('new RegExp'), file).toBe(false);
      expect(source.includes('RegExp('), file).toBe(false);
    }
  });
});
