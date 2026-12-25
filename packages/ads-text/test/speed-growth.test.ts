// @vitest-environment node
// What keeps the checker quick: the time grows with the length of a line and not faster, shown with
// signs for letters, once the slowest shape of the timing test in `hardening.test.ts`; and the word
// lists hold what the short cuts in `src/facts.ts` count on.
import { expect, it } from 'vitest';
import figureWords from '../src/data/figures.json' with { type: 'json' };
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

it.each<[string, AdsPlatform, (line: string) => Partial<AdText>]>([
  ['a description', 'google', (line) => ({ descriptions: [line] })],
  ['a name', 'google', (line) => ({ businessName: line })],
  ['a primary text', 'meta', (line) => ({ primaryTexts: [line] })],
])('%s of twice the length takes twice the time', { timeout: 60_000 }, async (_, platform, put) => {
  const line = 'fr3€@'.repeat((2 * LENGTH) / 5);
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
});

it('no word before a figure ends with a digit, and none behind it begins with one', () => {
  const { currencies, percents, discounts, scales, terms, units, each, credit } = figureWords;
  const before = [...currencies, ...discounts.before, ...credit.before];
  const behind = [currencies, percents, scales, terms, units, each, discounts.after, credit.after];
  expect(before.filter((word) => /\p{N}$/u.test(word))).toEqual([]);
  expect(behind.flat().filter((word) => /^\p{N}/u.test(word))).toEqual([]);
});
