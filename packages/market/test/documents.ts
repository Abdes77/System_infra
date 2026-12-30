// Whole documents of each kind from a seed, already in the form the parsers give back. No test here;
// later steps use it.
import type { DealTerms, ListingDoc, MarketProfile, Text, Usage, WantedDoc } from '../src/index.ts';

/** Chance that depends on the seed alone (mulberry32). */
function chance(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const pick = <T>(values: readonly T[]) => values[int(0, values.length - 1)] as T;
  const maybe = <T>(make: () => T) => (next() < 0.3 ? null : make());
  const many = <T>(max: number, make: (i: number) => T, min = 0) =>
    Array.from({ length: int(min, max) }, (_, i) => make(i));
  return { next, int, pick, maybe, many };
}

type Chance = ReturnType<typeof chance>;

const LETTERS = [...'abcdefgXYZ019éßΣσ中ابت𝔘😀"\\.-'];

/** Letters at both ends and single spaces inside, so that cleaning changes nothing. */
function words(c: Chance, min = 3, max = 30): string {
  const length = c.int(min, max);
  return Array.from({ length }, (_, i) =>
    i > 0 && i < length - 1 && i % 7 === 0 ? ' ' : c.pick(LETTERS),
  ).join('');
}

function texts(c: Chance): Text {
  const languages = ['en', 'ar', 'ar-XB', 'sv', 'deu'].slice(0, c.int(1, 5));
  return Object.fromEntries(languages.map((language) => [language, words(c)]));
}

const name = (c: Chance) => `m${words(c, 1, 20)}`;
const country = (c: Chance) => c.pick(['SE', 'DE', 'AE', 'US']);
const currency = (c: Chance) => c.pick(['SEK', 'EUR', 'AED', 'USD', 'JPY']);
const tax = (c: Chance) => c.pick(['without', 'with', 'on_margin'] as const);
const amount = (c: Chance) => c.pick([1, c.int(2, 10_000_000), 1_000_000_000_000]);
const usage = (c: Chance): Usage => ({
  amount: c.pick(['0', '12', '3.5', '999999999.99']),
  measure: c.pick(['distance', 'hours', 'count'] as const),
  unit: c.pick(['km', 'h', 'pcs']),
});

export function listingDoc(seed: number): ListingDoc {
  const c = chance(seed);
  return {
    format: 1,
    words: texts(c),
    classWord: texts(c),
    maker: c.maybe(() => name(c)),
    model: c.maybe(() => name(c)),
    variant: c.maybe(() => name(c)),
    year: c.maybe(() => c.int(1850, 2100)),
    usage: c.maybe(() => usage(c)),
    colour: c.maybe(() => words(c)),
    facts: c.many(4, () => ({ label: texts(c), value: texts(c) })),
    equipment: c.many(5, () => words(c)),
    condition: c.maybe(() => `${words(c)}\n${words(c)}`),
    price: c.maybe(() => ({ amount: amount(c), currency: currency(c), tax: tax(c) })),
    place: { country: country(c), region: words(c) },
    availableFrom: c.maybe(() => c.pick(['2026-01-31', '2028-02-29', '2027-12-01'])),
    pictures: c.int(0, 20),
  };
}

export function wantedDoc(seed: number): WantedDoc {
  const c = chance(seed);
  const yearFrom = c.maybe(() => c.int(1850, 2100));
  const maker = c.maybe(() => name(c));
  return {
    format: 1,
    words: texts(c),
    text: c.maybe(() => `${words(c)}\n${words(c)}`),
    classKeys: c.many(3, (i) => `class_${i}`, maker === null ? 1 : 0),
    maker,
    models: c.many(3, () => name(c)),
    yearFrom,
    yearTo: c.maybe(() => c.int(yearFrom ?? 1850, 2100)),
    usageMax: c.maybe(() => usage(c)),
    priceMax: c.maybe(() => ({ amount: amount(c), currency: currency(c) })),
    countries: c.many(4, () => country(c)),
  };
}

export function marketProfile(seed: number): MarketProfile {
  const c = chance(seed);
  return {
    format: 1,
    name: words(c),
    legalName: words(c),
    registrationNumber: words(c),
    taxNumber: c.maybe(() => words(c)),
    address: {
      lines: c.many(3, () => words(c), 1),
      postalCode: words(c, 3, 8),
      city: words(c),
      country: country(c),
    },
    region: words(c),
    email: `a${c.int(0, 999)}@example.${c.pick(['com', 'co.uk'])}`,
    phone: c.maybe(() => `+${c.int(10_000_000, 99_999_999)}`),
  };
}

export function dealTerms(seed: number): DealTerms {
  const c = chance(seed);
  return {
    format: 1,
    how: c.pick(['offer', 'auction'] as const),
    listingSha256: Array.from({ length: 64 }, () => c.pick([...'0123456789abcdef'])).join(''),
    words: texts(c),
    amount: amount(c),
    currency: currency(c),
    tax: tax(c),
    seller: marketProfile(c.int(0, 1_000_000)),
    buyer: marketProfile(c.int(0, 1_000_000)),
    termsVersion: c.int(1, 9),
    agreedAt: c.int(0, 2_000_000_000) * 1000,
    fee: { amount: c.pick([0, c.int(1, 100_000)]), currency: currency(c) },
  };
}
