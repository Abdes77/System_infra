// @vitest-environment node
// The two functions that a screen calls while somebody types are quick. What counts is CPU time: the
// best of up to 15 runs after a warm-up, stopping at the first under the target. Besides, a larger
// input costs no more than its size asks for.
import { beforeAll, describe, expect, it } from 'vitest';
import { type MarketFind, matches, textIssues, type WantedFind } from '../src/index.ts';
import { chance } from './chance.ts';
import { honestTexts } from './honest-texts.ts';

/** Milliseconds of CPU time. */
function cpu(run: () => unknown): number {
  const start = process.cpuUsage();
  run();
  const { user, system } = process.cpuUsage(start);
  return (user + system) / 1_000;
}

/** The best of `most` runs, or the first under `target`. */
function best(run: () => unknown, most: number, target = 0): number {
  let least = Number.POSITIVE_INFINITY;
  for (let i = 0; i < most && least >= target; i += 1) least = Math.min(least, cpu(run));
  return least;
}

describe('matches', () => {
  const PAIRS = 100_000;
  const TARGET = 200;
  const SIZE = 1_000;
  type Outcome = 'fits' | 'fails early' | 'fails late';

  const names = (count: number, from: string) => Array.from({ length: count }, (_, i) => from + i);
  const wanted: WantedFind[] = [];
  const listings: Record<Outcome, MarketFind[]> = {
    fits: [],
    'fails early': [],
    'fails late': [],
  };

  beforeAll(() => {
    // Wanted lists that name everything, with the longest lists they may hold; what fits stands last.
    for (let i = 0; i < SIZE; i += 1) {
      const c = chance(i);
      const year = c.int(1950, 2020);
      wanted.push({
        classKeys: names(10, `class${i}x`),
        makerNorm: `maker${i}`,
        modelNorms: names(10, `model${i}x`),
        yearFrom: year,
        yearTo: year + 5,
        usageMaxBase: 1_000,
        usageMeasure: 'hours',
        priceMaxMinor: 500_000,
        currency: 'SEK',
        priceMaxEurMinor: 45_000,
        countries: names(30, 'C'),
      });
      const fits: MarketFind = {
        classKey: `class${i}x9`,
        makerNorm: `maker${i}`,
        modelNorm: `model${i}x9long`,
        modelYear: year + c.int(0, 5),
        usageBase: c.int(0, 1_000),
        usageMeasure: 'hours',
        priceMinor: c.int(1, 500_000),
        currency: c.pick(['SEK', 'EUR']),
        priceEurMinor: c.int(1, 45_000),
        country: 'C29',
        region: 'North',
        words: '',
      };
      listings.fits.push(fits);
      listings['fails early'].push({ ...fits, classKey: 'class' });
      listings['fails late'].push({ ...fits, country: 'none' });
    }
  });

  const OUTCOMES: Outcome[] = ['fits', 'fails early', 'fails late'];
  /** How many of the pairs fit. */
  function run(pairs: number): number {
    let fit = 0;
    for (let i = 0; i < pairs; i += 1) {
      const at = i % SIZE;
      const listing = listings[OUTCOMES[i % 3] as Outcome][at] as MarketFind;
      if (matches(wanted[at] as WantedFind, listing)) fit += 1;
    }
    return fit;
  }

  it(`takes at most ${TARGET} ms for 100,000 pairs`, () => {
    expect(run(PAIRS)).toBe(Math.ceil(PAIRS / 3));
    const ms = best(() => run(PAIRS), 15, TARGET);
    console.log(`matches: ${ms.toFixed(1)} ms for ${PAIRS} pairs, target ${TARGET}`);
    expect(ms).toBeLessThanOrEqual(TARGET);
  });

  it('costs at most 8 times for 4 times the pairs', () => {
    const one = best(() => run(PAIRS), 7);
    const four = best(() => run(4 * PAIRS), 5);
    console.log(`matches: ${one.toFixed(1)} ms, 4 times the pairs ${four.toFixed(1)} ms`);
    expect(four / one).toBeLessThanOrEqual(8);
  });
});

describe('textIssues', () => {
  const LENGTH = 4_000;
  const TARGET = 5;
  const look = {
    identifiers: ['ZZK4T9Q21X', 'AB12', '1111111', 'aaaaaaaaaaaaaaaab', '0A0A0A0A0'],
    names: ['Nordhamn Marin', 'Ål', 'example-seller.example'],
  };

  /** `length` characters of `text`, again and again. */
  const fill = (text: string, length: number) => {
    const signs = [...text];
    return Array.from({ length }, (_, i) => signs[i % signs.length]).join('');
  };

  const SOURCES: Record<string, string> = {
    'honest texts': Object.values(honestTexts).flat().join('\n'),
    'every identifier and name': [...look.identifiers, ...look.names].join(' '),
    'every kind': 'ZZK4 T9Q21X, +46 70 123 45 67, a.b@c.example, www.example.se/x, Ål; ',
    'one letter': 'a',
    'one digit': '1',
    'digits and spaces': '0 ',
    'signs of a number': '+1-',
    'short groups': '070-12 ',
    dates: '01/02/2023 ',
    'at signs': 'a@',
    'at in words': '(at)',
    'dot in words': 'a (dot) ',
    'dots and endings': 'a.se.',
    'only dots': '.',
    www: 'www.',
    http: 'http',
    'other digits': '٠٧ ७',
    'full width': 'ＺＺＫ４０．',
    'letters of many parts': 'ﷺ',
    marks: 'a\u0301\u0323\u0327',
    'without width': 'Z\u200bZ\u2060',
    'two units': '𝔘😀',
    'halves of pairs': '\ud800a\udc00',
    'spaces and brackets': ' ( [',
    'letters that differ': Array.from({ length: 4_000 }, (_, i) =>
      String.fromCodePoint(0xf900 + i),
    ).join(''),
  };

  it('is tried on texts that make it find something', () => {
    const kinds = (name: string) =>
      new Set(textIssues(fill(SOURCES[name] as string, LENGTH), look).map(({ kind }) => kind)).size;
    expect(kinds('every kind')).toBe(5);
    expect(kinds('every identifier and name')).toBeGreaterThan(1);
  });

  beforeAll(() => {
    for (let i = 0; i < 20; i += 1) {
      for (const source of Object.values(SOURCES)) textIssues(fill(source, LENGTH), look);
    }
  });

  const readings: { name: string; ms: number }[] = [];

  it.each(Object.entries(SOURCES))(`takes at most ${TARGET} ms: %s`, (name, source) => {
    const text = fill(source, LENGTH);
    expect([...text].length).toBe(LENGTH);
    for (let i = 0; i < 40; i += 1) textIssues(text, look);
    const ms = best(() => textIssues(text, look), 15, TARGET);
    readings.push({ name, ms });
    expect(ms).toBeLessThanOrEqual(TARGET);
  });

  it('was read on every text', () => {
    const slowest = [...readings].sort((a, b) => b.ms - a.ms);
    const line = slowest.map(({ name, ms }) => `${name} ${ms.toFixed(2)}`).join(', ');
    console.log(`textIssues: ms for ${LENGTH} characters, target ${TARGET}: ${line}`);
    expect(readings).toHaveLength(Object.keys(SOURCES).length);
  });

  it.each(Object.entries(SOURCES))('costs at most 20 times for 8 times: %s', (name, source) => {
    const [small, large] = [fill(source, LENGTH), fill(source, 8 * LENGTH)];
    // Enough calls that a reading of the small text lasts over 2 ms.
    let calls = 1;
    const repeated = (text: string) => () => {
      for (let i = 0; i < calls; i += 1) textIssues(text, look);
    };
    while (best(repeated(small), 3) < 2) calls *= 2;
    const [one, eight] = [best(repeated(small), 7), best(repeated(large), 5)];
    console.log(
      `${name}: ${(one / calls).toFixed(2)} ms, 8 times ${(eight / calls).toFixed(2)} ms`,
    );
    expect(eight / one).toBeLessThanOrEqual(20);
  });
});
