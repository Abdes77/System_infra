// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  findOf,
  findOfWanted,
  type ListingDoc,
  MATCH_CASES,
  type MarketFind,
  matches,
  parseListing,
  parseWanted,
  type Usage,
  type WantedDoc,
  type WantedFind,
  whyMatch,
} from '../src/index.ts';
import { listingDoc, wantedDoc } from './documents.ts';

const listing: ListingDoc = {
  format: 1,
  words: { sv: 'Fin enhet', en: 'Fine unit' },
  classWord: { en: 'Class word' },
  maker: 'Acmé Co.',
  model: 'X-200 S',
  variant: 'Long',
  year: 2020,
  usage: { amount: '12', measure: 'hours', unit: 'h' },
  colour: 'Blue',
  facts: [{ label: { en: 'Width', sv: 'Bredd' }, value: { en: '2 m' } }],
  equipment: ['Cover', 'Lamp'],
  condition: 'Good\nUsed',
  price: { amount: 500_000, currency: 'SEK', tax: 'with' },
  place: { country: 'SE', region: 'North' },
  availableFrom: null,
  pictures: 1,
};

const wanted: WantedDoc = {
  format: 1,
  words: { en: 'Looking' },
  text: null,
  classKeys: ['k1'],
  maker: 'ACME co',
  models: ['X 200', 'y-1'],
  yearFrom: 2019,
  yearTo: null,
  usageMax: { amount: '20', measure: 'hours', unit: 'h' },
  priceMax: { amount: 600_000, currency: 'SEK' },
  countries: ['SE'],
};

const found = (changed: Partial<ListingDoc>) =>
  findOf({ ...listing, ...changed }, { classKey: 'k1', eurMinor: 45_000 });

describe('findOf and findOfWanted', () => {
  it('give the columns of a listing', () => {
    expect(parseListing(listing).ok).toBe(true);
    expect(found({})).toEqual({
      classKey: 'k1',
      makerNorm: 'acmeco',
      modelNorm: 'x200s',
      modelYear: 2020,
      usageBase: 12,
      usageMeasure: 'hours',
      priceMinor: 500_000,
      currency: 'SEK',
      priceEurMinor: 45_000,
      country: 'SE',
      region: 'North',
      words:
        'Fine unit\nFin enhet\nAcmé Co.\nX-200 S\nLong\nWidth\nBredd\n2 m\nCover\nLamp\nGood\nUsed',
    });
  });

  it('give nulls for what is not said', () => {
    const none = found({ maker: '- -', model: null, year: null, usage: null, price: null });
    expect(none).toMatchObject({
      makerNorm: null,
      modelNorm: null,
      modelYear: null,
      usageBase: null,
      usageMeasure: null,
      priceMinor: null,
      currency: null,
      priceEurMinor: null,
    });
    expect(findOf(listing, { classKey: 'k1', eurMinor: null }).priceEurMinor).toBeNull();
  });

  it('give the columns of a wanted list, which its listing fits', () => {
    expect(parseWanted(wanted).ok).toBe(true);
    const columns = findOfWanted(wanted, { eurMinor: 54_000 });
    expect(columns).toEqual({
      classKeys: ['k1'],
      makerNorm: 'acmeco',
      modelNorms: ['x200', 'y1'],
      yearFrom: 2019,
      yearTo: null,
      usageMaxBase: 20,
      usageMeasure: 'hours',
      priceMaxMinor: 600_000,
      currency: 'SEK',
      priceMaxEurMinor: 54_000,
      countries: ['SE'],
    });
    expect(matches(columns, found({}))).toBe(true);
    expect(
      findOfWanted({ ...wanted, maker: null, usageMax: null, priceMax: null }, { eurMinor: 1 }),
    ).toMatchObject({
      makerNorm: null,
      usageMaxBase: null,
      usageMeasure: null,
      priceMaxMinor: null,
      currency: null,
      priceMaxEurMinor: null,
    });
  });
});

describe('usageBase', () => {
  const base = (measure: Usage['measure'], unit: string, amount: string) =>
    found({ usage: { measure, unit, amount } }).usageBase;

  it.each([
    ['distance', 'km', '100', 100],
    ['distance', 'km', '2.5', 3],
    ['distance', 'km', '2.49', 2],
    ['distance', 'mi', '100', 161],
    ['distance', 'mi', '3906.25', 6287],
    ['distance', 'mi', '3906.24', 6286],
    ['distance', 'nmi', '100', 185],
    ['distance', 'nmi', '125', 232],
    ['distance', 'nmi', '124.99', 231],
    ['distance', 'mi', '999999999.99', 1_609_344_000],
    ['hours', 'h', '0.5', 1],
    ['hours', 'h', '0.49', 0],
    ['count', 'pcs', '7.5', 8],
    ['count', 'km', '7.49', 7],
  ] as const)('%s in %s of %s is %i', (measure, unit, amount, expected) => {
    expect(base(measure, unit, amount)).toBe(expected);
  });

  it.each([
    ['distance', 'yd', '1'],
    ['distance', 'h', '1'],
    ['hours', 'km', '1'],
    ['distance', 'constructor', '1'],
    ['hours', 'h', '1e3'],
  ] as const)('%s in %s of %s has none', (measure, unit, amount) => {
    expect(base(measure, unit, amount)).toBeNull();
  });
});

describe('words', () => {
  it('are cut at 20,000 characters, never inside one', () => {
    const equipment = Array.from({ length: 200 }, () => '😀'.repeat(120));
    const { words } = found({ equipment });
    expect([...words]).toHaveLength(20_000);
    expect(words).not.toMatch(/\p{Surrogate}/u);
    expect(words.startsWith('Fine unit\nFin enhet\n')).toBe(true);
    expect(words.endsWith('😀')).toBe(true);
  });
});

describe('matches', () => {
  it('has at least 60 cases with names of their own', () => {
    expect(MATCH_CASES.length).toBeGreaterThanOrEqual(60);
    expect(new Set(MATCH_CASES.map((c) => c.name)).size).toBe(MATCH_CASES.length);
  });

  it('has cases that are data only', () => {
    expect(JSON.parse(JSON.stringify(MATCH_CASES))).toStrictEqual(MATCH_CASES);
  });

  it.each(MATCH_CASES)('$name', (c) => {
    expect(matches(c.wanted, c.listing)).toBe(c.fits);
    expect(whyMatch(c.wanted, c.listing).length > 0).toBe(c.fits);
  });

  const why = (name: string) => {
    const c = MATCH_CASES.find((each) => each.name === name);
    return c && whyMatch(c.wanted, c.listing);
  };

  it('says why, in order', () => {
    expect(why('everything named fits')).toEqual([
      'class',
      'maker',
      'model',
      'year',
      'usage',
      'price',
      'country',
    ]);
    expect(why('everything named, a silent listing')).toEqual([
      'class',
      'maker',
      'model',
      'year_not_said',
      'usage_not_said',
      'price_not_said',
      'country',
    ]);
    expect(why('usage in another measure')).toEqual(['class', 'usage_not_said']);
    expect(why('other currency, wanted without euro')).toEqual(['class', 'price_not_said']);
  });

  it('gives reasons exactly where it matches, over 2,000 generated pairs', () => {
    let fitting = 0;
    for (let seed = 0; seed < 2_000; seed += 1) {
      // Mixed from the table, so that many fit, and made from documents, so that they are real.
      const at = (n: number) => MATCH_CASES[n % MATCH_CASES.length] as (typeof MATCH_CASES)[number];
      const w: WantedFind =
        seed % 2 === 0 ? at(seed * 7).wanted : findOfWanted(wantedDoc(seed), { eurMinor: seed });
      const l: MarketFind =
        seed % 4 < 2
          ? at(seed * 13 + 5).listing
          : findOf(listingDoc(seed), { classKey: 'k1', eurMinor: seed % 3 ? seed : null });
      const fits = matches(w, l);
      expect(whyMatch(w, l).length > 0).toBe(fits);
      if (fits) fitting += 1;
    }
    expect(fitting).toBeGreaterThan(100);
    expect(fitting).toBeLessThan(1_900);
  });
});
