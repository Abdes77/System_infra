// @vitest-environment node
// What keeps the checker quick: the work grows with the length of a line and not faster, shown with
// the slowest shapes of the timing test in `hardening.test.ts`; and the word lists hold what the
// short cuts in `src/facts.ts` and `src/readings.ts` count on.
import { expect, it, vi } from 'vitest';
import { type Room, WorkCounter } from '../../../tools/test/work.ts';
import figureWords from '../src/data/figures.json' with { type: 'json' };
import lookalikes from '../src/data/lookalikes.json' with { type: 'json' };
import {
  type AdsPlatform,
  type AdText,
  type Category,
  checkAdText,
  type TextFacts,
} from '../src/index.ts';
import { frameText } from './examples.ts';

const LENGTH = 100_000;
const ROUNDS = 5;
/**
 * How many times the work of a line that of twice its length may be. Today 2.00 at most, and 1.93 to
 * 2.03 of memory, of which a sample is taken.
 */
const MOST_GROWTH: Room = { code: 2.1, matching: 2.1, builtIn: 2.1, memory: 2.2 };
/** What two fastest runs may differ by on a busy machine. */
const SPARE_MS = 40;

const facts: TextFacts = {
  proven: ['from $49', 'free estimates', 'since 1998'],
  brands: ['Norvale', 'a a a a a', '1st Street'],
  otherBrands: ['Coca-Cola', 'FitHarbor', 'aaaa bbbb'],
};

type Check = typeof checkAdText;
type Run = (check: Check) => unknown;
function checking(platform: AdsPlatform, change: Partial<AdText>): Run {
  const textKind = platform === 'google' ? 'search' : 'feed';
  const text = { ...frameText(platform, textKind, 'en'), ...change };
  const categories: Category[] = ['credit', 'housing', 'employment'];
  return (check) => check({ platform, textKind, language: 'en', categories, text, facts });
}
function timeOf(run: Run): number {
  const start = performance.now();
  run(checkAdText);
  return performance.now() - start;
}

/** Far above the 70 million of the heaviest line here: work without end is stopped. */
const MOST_STEPS = 200_000_000;
const KINDS = ['code', 'matching', 'builtIn', 'memory'] as const;
/** How many times the work of `once` that of `twice` is, for each kind of work. */
async function growthOf(once: Run, twice: Run): Promise<Room> {
  const counter = new WorkCounter();
  counter.start();
  try {
    vi.resetModules();
    const { checkAdText: counted } = await import('../src/index.ts');
    const workOf = (run: Run): Room =>
      counter.countLarge(
        () => run(counted),
        () => run(checkAdText),
        MOST_STEPS,
      );
    const [short, long] = [workOf(once), workOf(twice)];
    const ratios = KINDS.map((kind) => [kind, long[kind] / short[kind]]);
    return Object.fromEntries(ratios) as Room;
  } finally {
    counter.stop();
  }
}
const tooFast = (growth: Room): Partial<Room> =>
  Object.fromEntries(
    Object.entries(growth).filter(([kind, times]) => !(times <= MOST_GROWTH[kind as keyof Room])),
  );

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
    const [once, twice] = [line.slice(0, LENGTH), line].map((one) =>
      checking(platform, put(one)),
    ) as [Run, Run];
    let [short, long] = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY];
    for (let round = 0; round < ROUNDS; round++) {
      short = Math.min(short, timeOf(once));
      long = Math.min(long, timeOf(twice));
    }
    // The clock may say yes, never no: on a busy machine the work decides, the same everywhere.
    if (long < 2 * short + SPARE_MS) return;
    expect(tooFast(await growthOf(once, twice))).toEqual({});
  },
);

// Counted at every run, so that the count is known to work on the day the clock says nothing. The time
// limits leave room for the counting and decide nothing.
const lineOf = (length: number) => 'fr3€@'.repeat(length).slice(0, length);
it('the work for twice the length is twice the work', { timeout: 60_000 }, async () => {
  const [once, twice] = [LENGTH / 4, LENGTH / 2].map((length) =>
    checking('google', { descriptions: [lineOf(length)] }),
  ) as [Run, Run];
  expect(tooFast(await growthOf(once, twice))).toEqual({});
});

it('the count finds work that grows faster', { timeout: 60_000 }, async () => {
  const [once, twice] = [2_000, 4_000].map((length): Run => {
    const [line, run] = [lineOf(length), checking('google', { descriptions: [lineOf(length)] })];
    // For every character once more over the line.
    return (check) => [run(check), Array.from(line, (sign) => line.lastIndexOf(`${sign}!`)).length];
  }) as [Run, Run];
  expect(tooFast(await growthOf(once, twice))).toMatchObject({ builtIn: expect.any(Number) });
});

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
