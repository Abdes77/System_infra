// @vitest-environment node
// What keeps the checker quick: the time grows with the length of a line and not faster, shown with
// the slowest shapes of the timing test in `hardening.test.ts`; and the word lists hold what the
// short cuts in `src/facts.ts` and `src/readings.ts` count on.
import { expect, it } from 'vitest';
import figureWords from '../src/data/figures.json' with { type: 'json' };
import lookalikes from '../src/data/lookalikes.json' with { type: 'json' };
import { type AdsPlatform, type AdText, checkAdText, type TextFacts } from '../src/index.ts';
import { frameText } from './examples.ts';

const LENGTH = 100_000;
const ROUNDS = 5;
/** More rounds, each after a pause, for a machine that was busy in the first ones. */
const MOST_ROUNDS = 15;
const PAUSE_MS = 250;
/** What two fastest runs may differ by on a busy machine. */
const SPARE_MS = 40;

const facts: TextFacts = {
  proven: ['from $49', 'free estimates', 'since 1998'],
  brands: ['Norvale', 'a a a a a', '1st Street'],
  otherBrands: ['Coca-Cola', 'FitHarbor', 'aaaa bbbb'],
};

function timeOf(platform: AdsPlatform, change: Partial<AdText>): number {
  const textKind = platform === 'google' ? 'search' : 'feed';
  const text = { ...frameText(platform, textKind, 'en'), ...change };
  const start = performance.now();
  checkAdText({
    platform,
    textKind,
    language: 'en',
    categories: ['credit', 'housing', 'employment'],
    text,
    facts,
  });
  return performance.now() - start;
}

const SHAPES: [string, string][] = [
  ['signs for letters', 'fr3€@'],
  ['letters of another script', 'Fr\u0435\u0435 '],
  ['words of a claim', 'the best free $49 roofer.com '],
  ['keycaps', '1\ufe0f\u20e3'],
];
const FIELDS: [string, AdsPlatform, (line: string) => Partial<AdText>][] = [
  ['a description', 'google', (line) => ({ descriptions: [line] })],
  ['a name', 'google', (line) => ({ businessName: line })],
  ['a primary text', 'meta', (line) => ({ primaryTexts: [line] })],
];

it.each(
  SHAPES.flatMap(([shape, piece]) =>
    FIELDS.map(([field, platform, put]) => ({ shape, field, piece, platform, put })),
  ),
)(
  '$shape: $field of twice the length takes twice the time',
  {
    timeout: 60_000,
  },
  async ({ piece, platform, put }) => {
    const line = piece.repeat(Math.ceil((2 * LENGTH) / piece.length)).slice(0, 2 * LENGTH);
    const once = put(line.slice(0, LENGTH));
    const twice = put(line);
    let [short, long] = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY];
    for (let round = 0; round < MOST_ROUNDS; round++) {
      if (round >= ROUNDS) {
        if (long < 2 * short + SPARE_MS) break;
        await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
      }
      short = Math.min(short, timeOf(platform, once));
      long = Math.min(long, timeOf(platform, twice));
    }
    expect(long).toBeLessThan(2 * short + SPARE_MS);
  },
);

it('no word before a figure ends with a digit, and none behind it begins with one', () => {
  const { currencies, percents, discounts, scales, terms, units, each, credit } = figureWords;
  const before = [...currencies, ...discounts.before, ...credit.before];
  const behind = [currencies, percents, scales, terms, units, each, discounts.after, credit.after];
  expect(before.filter((word) => /\p{N}$/u.test(word))).toEqual([]);
  expect(behind.flat().filter((word) => /^\p{N}/u.test(word))).toEqual([]);
});

it('every sign read as a letter is one unit, and so is every letter it stands for', () => {
  const signs = Object.entries(lookalikes.signs);
  expect(signs.length).toBeGreaterThan(0);
  expect(signs.filter(([sign]) => sign.length !== 1)).toEqual([]);
  expect(signs.filter(([, letters]) => !/^[a-z]{1,2}$/.test(letters))).toEqual([]);
});
