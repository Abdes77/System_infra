// @vitest-environment node
// The two functions that a screen calls while somebody types are quick. What counts is CPU time: the
// best of up to 15 readings after a warm-up, stopping at the first under the target. Besides, a
// larger input costs no more than its size asks for, in counted work and in CPU time.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { WorkCounter } from '../../../tools/test/work.ts';
import { type MarketFind, matches, textIssues, type WantedFind } from '../src/index.ts';
import { chance } from './chance.ts';
import { honestTexts } from './honest-texts.ts';
import { cpuGrowth, largeWorkOver, msOf, type Twice, workTold } from './measure.ts';

/**
 * Counting takes many times as long as the work, so it is done on a fourth of the size, or a fortieth
 * of the pairs, of which the CPU time is read. What grows too fast does so there as well.
 */
const COUNTED = 4;
const COUNTED_PAIRS = 40;

/** The functions as V8 counts them: compiled anew after the counter started. */
function countedMarket() {
  const counter = new WorkCounter();
  const market: { matches: typeof matches; textIssues: typeof textIssues } = {
    matches,
    textIssues,
  };
  beforeAll(async () => {
    counter.start();
    vi.resetModules();
    Object.assign(market, await import('../src/index.ts'));
  });
  afterAll(() => counter.stop());
  return { counter, market };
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
  function run(pairs: number, fits = matches): number {
    let fit = 0;
    for (let i = 0; i < pairs; i += 1) {
      const at = i % SIZE;
      const listing = listings[OUTCOMES[i % 3] as Outcome][at] as MarketFind;
      if (fits(wanted[at] as WantedFind, listing)) fit += 1;
    }
    return fit;
  }

  it(`takes at most ${TARGET} ms for 100,000 pairs`, () => {
    expect(run(PAIRS)).toBe(Math.ceil(PAIRS / 3));
    const { ms } = msOf(() => run(PAIRS), TARGET, 15);
    console.log(`matches: ${ms.toFixed(1)} ms for ${PAIRS} pairs, target ${TARGET}`);
    expect(ms).toBeLessThanOrEqual(TARGET);
  });

  it('costs at most 8 times the CPU time for 4 times the pairs', () => {
    const { times, told } = cpuGrowth([() => run(PAIRS)], () => run(4 * PAIRS), 8, 1);
    console.log(`matches, 4 times the pairs: ${told}, ${times.toFixed(1)}`);
    expect(times, told).toBeLessThanOrEqual(8);
  });

  describe('counted', () => {
    const { counter, market } = countedMarket();
    it('costs at most 8 times the work for 4 times the pairs', () => {
      const twice = (pairs: number): Twice => [() => run(pairs, market.matches), () => run(pairs)];
      const { over, one, more } = largeWorkOver(
        counter,
        twice(PAIRS / COUNTED_PAIRS),
        twice((4 * PAIRS) / COUNTED_PAIRS),
        8,
      );
      console.log(`matches: ${workTold(one)} to ${workTold(more)}`);
      expect(over).toEqual({});
    });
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
    'digits and strokes': '1/',
    'at signs': 'a@',
    'at in words': '(at)',
    'dot in words': 'a (dot) ',
    'dots and endings': 'a.se.',
    'letters and dots': 'a.',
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
    const { ms } = msOf(() => textIssues(text, look), TARGET, 15);
    readings.push({ name, ms });
    expect(ms).toBeLessThanOrEqual(TARGET);
  });

  it('was read on every text', () => {
    const slowest = [...readings].sort((a, b) => b.ms - a.ms);
    const line = slowest.map(({ name, ms }) => `${name} ${ms.toFixed(2)}`).join(', ');
    console.log(`textIssues: ms for ${LENGTH} characters, target ${TARGET}: ${line}`);
    expect(readings).toHaveLength(Object.keys(SOURCES).length);
  });

  it.each(Object.entries(SOURCES))(
    'costs at most 20 times the CPU time for 8 times: %s',
    (name, source) => {
      const large = fill(source, 8 * LENGTH);
      const { times, told } = cpuGrowth(
        Array.from({ length: 8 }, () => fill(source, LENGTH)).map(
          (small) => () => textIssues(small, look),
        ),
        () => textIssues(large, look),
        20,
      );
      console.log(`${name}, 8 times: ${told}, ${times.toFixed(1)}`);
      expect(times, told).toBeLessThanOrEqual(20);
    },
  );

  describe('counted', () => {
    const { counter, market } = countedMarket();
    it.each(Object.entries(SOURCES))(
      'costs at most 20 times the work for 8 times: %s',
      (name, source) => {
        const twice = (length: number): Twice => {
          const text = fill(source, length);
          for (const find of [market.textIssues, textIssues]) find(text, look);
          return [() => market.textIssues(text, look), () => textIssues(text, look)];
        };
        const { over, one, more } = largeWorkOver(
          counter,
          twice(LENGTH / COUNTED),
          twice((8 * LENGTH) / COUNTED),
          20,
        );
        console.log(`${name}: ${workTold(one)} to ${workTold(more)}`);
        expect(over).toEqual({});
      },
    );
  });
});
