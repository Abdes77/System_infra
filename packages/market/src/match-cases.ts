// The table of `matches` (Q56.1810): data only, so that a later step runs it against the rule in
// SQL. Each case is the base below and what differs from it.
import type { MarketFind, WantedFind } from './find.ts';

export type MatchCase = Readonly<{
  name: string;
  wanted: WantedFind;
  listing: MarketFind;
  fits: boolean;
}>;

const WANTED: WantedFind = {
  classKeys: ['k1'],
  makerNorm: null,
  modelNorms: [],
  yearFrom: null,
  yearTo: null,
  usageMaxBase: null,
  usageMeasure: null,
  priceMaxMinor: null,
  currency: null,
  priceMaxEurMinor: null,
  countries: [],
};

const LISTING: MarketFind = {
  classKey: 'k1',
  makerNorm: 'acme',
  modelNorm: 'x200s',
  modelYear: 2020,
  usageBase: 1000,
  usageMeasure: 'distance',
  priceMinor: 500_000,
  currency: 'SEK',
  priceEurMinor: 45_000,
  country: 'SE',
  region: 'North',
  words: '',
};

/** The listing says nothing of the four things it may leave out. */
const SILENT: Partial<MarketFind> = {
  modelYear: null,
  usageBase: null,
  usageMeasure: null,
  priceMinor: null,
  currency: null,
  priceEurMinor: null,
};

const usageMax = (max: number, measure: 'distance' | 'hours' = 'distance') => ({
  usageMaxBase: max,
  usageMeasure: measure,
});

const priceMax = (max: number, currency = 'SEK', eur: number | null = 45_000) => ({
  priceMaxMinor: max,
  currency,
  priceMaxEurMinor: eur,
});

const EVERYTHING: Partial<WantedFind> = {
  makerNorm: 'acme',
  modelNorms: ['x200'],
  yearFrom: 2019,
  yearTo: 2021,
  ...usageMax(2000),
  ...priceMax(600_000),
  countries: ['SE'],
};

const one = (
  fits: boolean,
  name: string,
  wanted: Partial<WantedFind>,
  listing: Partial<MarketFind> = {},
): MatchCase => ({
  name,
  wanted: { ...WANTED, ...wanted },
  listing: { ...LISTING, ...listing },
  fits,
});

export const MATCH_CASES: readonly MatchCase[] = [
  // Naming nothing
  one(false, 'no class, maker or model matches nothing', { classKeys: [] }),
  one(false, 'a year alone names nothing', { classKeys: [], yearFrom: 2000 }),
  one(false, 'a country alone names nothing', { classKeys: [], countries: ['SE'] }),
  one(true, 'a maker alone names something', { classKeys: [], makerNorm: 'acme' }),
  one(true, 'a model alone names something', { classKeys: [], modelNorms: ['x200s'] }),
  // Class
  one(true, 'the one class', {}),
  one(true, 'one of the classes', { classKeys: ['k2', 'k1'] }),
  one(false, 'another class', { classKeys: ['k2'] }),
  one(false, 'a class that only begins alike', {}, { classKey: 'k10' }),
  one(false, 'no class said', {}, { classKey: null }),
  one(
    true,
    'no class said and none asked',
    { classKeys: [], makerNorm: 'acme' },
    { classKey: null },
  ),
  // Maker
  one(true, 'the maker', { makerNorm: 'acme' }),
  one(false, 'another maker', { makerNorm: 'other' }),
  one(false, 'the maker as a beginning only', { makerNorm: 'acm' }),
  one(false, 'no maker said', { makerNorm: 'acme' }, { makerNorm: null }),
  one(true, 'no maker said and none asked', {}, { makerNorm: null }),
  // Model
  one(true, 'the model', { modelNorms: ['x200s'] }),
  one(true, 'the model as a beginning', { modelNorms: ['x2'] }),
  one(true, 'one of the models', { modelNorms: ['y1', 'x200'] }),
  one(false, 'another model', { modelNorms: ['y1'] }),
  one(false, 'a model longer than the listed one', { modelNorms: ['x200st'] }),
  one(false, 'the model in the middle only', { modelNorms: ['200'] }),
  one(false, 'no model said', { modelNorms: ['x'] }, { modelNorm: null }),
  one(true, 'no model said and none asked', {}, { modelNorm: null }),
  // Year
  one(true, 'year equal to the first', { yearFrom: 2020 }),
  one(false, 'year before the first', { yearFrom: 2021 }),
  one(true, 'year equal to the last', { yearTo: 2020 }),
  one(false, 'year after the last', { yearTo: 2019 }),
  one(true, 'year between both', { yearFrom: 2019, yearTo: 2021 }),
  one(false, 'year below both', { yearFrom: 2021, yearTo: 2022 }),
  one(false, 'year above both', { yearFrom: 2018, yearTo: 2019 }),
  one(true, 'no year said', { yearFrom: 2021, yearTo: 2022 }, { modelYear: null }),
  // Usage
  one(true, 'usage below the most', usageMax(1001)),
  one(true, 'usage equal to the most', usageMax(1000)),
  one(false, 'usage above the most', usageMax(999)),
  one(true, 'no usage at most of zero', usageMax(0), { usageBase: 0 }),
  one(false, 'some usage where none is wanted', usageMax(0), { usageBase: 1 }),
  one(true, 'no usage said', usageMax(1), { usageBase: null, usageMeasure: null }),
  one(true, 'usage in another measure', usageMax(1, 'hours')),
  one(false, 'usage above the most in the same measure', usageMax(1, 'hours'), {
    usageMeasure: 'hours',
  }),
  one(true, 'usage without a base', usageMax(1), { usageBase: null }),
  one(true, 'a wanted most without a base asks nothing', { usageMeasure: 'distance' }),
  // Price
  one(true, 'price below the most', priceMax(500_001)),
  one(true, 'price equal to the most', priceMax(500_000)),
  one(false, 'price above the most', priceMax(499_999)),
  one(true, 'same currency, euro not looked at', priceMax(500_000, 'SEK', 1)),
  one(false, 'same currency above, euro not looked at', priceMax(499_999, 'SEK', 99_999_999)),
  one(true, 'same currency without euro', priceMax(500_000, 'SEK', null), { priceEurMinor: null }),
  one(true, 'other currency, euro equal', priceMax(1, 'NOK', 45_000)),
  one(true, 'other currency, euro below', priceMax(1, 'NOK', 45_001)),
  one(false, 'other currency, euro above', priceMax(99_999_999, 'NOK', 44_999)),
  one(true, 'other currency, listing without euro', priceMax(1, 'NOK', 1), { priceEurMinor: null }),
  one(true, 'other currency, wanted without euro', priceMax(1, 'NOK', null)),
  one(true, 'other currency, neither in euro', priceMax(1, 'NOK', null), { priceEurMinor: null }),
  one(true, 'no price said', priceMax(1), {
    priceMinor: null,
    currency: null,
    priceEurMinor: null,
  }),
  // Country
  one(true, 'the country', { countries: ['SE'] }),
  one(true, 'one of the countries', { countries: ['DE', 'SE'] }),
  one(false, 'another country', { countries: ['DE'] }),
  one(true, 'no countries means every country', {}, { country: 'AE' }),
  // Together
  one(true, 'everything named fits', EVERYTHING),
  one(false, 'everything fits but the class', EVERYTHING, { classKey: 'k2' }),
  one(false, 'everything fits but the maker', EVERYTHING, { makerNorm: 'other' }),
  one(false, 'everything fits but the model', EVERYTHING, { modelNorm: 'y1' }),
  one(false, 'everything fits but the year', EVERYTHING, { modelYear: 2022 }),
  one(false, 'everything fits but the usage', EVERYTHING, { usageBase: 2001 }),
  one(false, 'everything fits but the price', EVERYTHING, { priceMinor: 600_001 }),
  one(false, 'everything fits but the country', EVERYTHING, { country: 'DE' }),
  one(true, 'everything named, a silent listing', EVERYTHING, SILENT),
  one(false, 'a silent listing in another country', EVERYTHING, { ...SILENT, country: 'DE' }),
];
