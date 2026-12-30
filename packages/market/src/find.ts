// The columns a listing and a wanted list are searched by (Q56.1809).
import type { ListingDoc, Usage, WantedDoc } from './docs.ts';
import { normName, type Text } from './form.ts';

export type MarketFind = Readonly<{
  classKey: string | null;
  makerNorm: string | null;
  modelNorm: string | null;
  modelYear: number | null;
  usageBase: number | null;
  usageMeasure: Usage['measure'] | null;
  priceMinor: number | null;
  currency: string | null;
  priceEurMinor: number | null;
  country: string;
  region: string;
  words: string;
}>;

export type WantedFind = Readonly<{
  classKeys: readonly string[];
  makerNorm: string | null;
  modelNorms: readonly string[];
  yearFrom: number | null;
  yearTo: number | null;
  usageMaxBase: number | null;
  usageMeasure: Usage['measure'] | null;
  priceMaxMinor: number | null;
  currency: string | null;
  priceMaxEurMinor: number | null;
  countries: readonly string[];
}>;

const MAX_WORDS = 20_000;

/** One unit in millionths of the base unit of its measure. */
const UNITS: Readonly<Record<'distance' | 'hours', ReadonlyMap<string, bigint>>> = {
  distance: new Map([
    ['km', 1_000_000n],
    ['mi', 1_609_344n],
    ['nmi', 1_852_000n],
  ]),
  hours: new Map([['h', 1_000_000n]]),
};

/** The amount in whole base units, rounded half up once; null where there is none. */
function baseOf(usage: Usage | null): number | null {
  if (usage === null) return null;
  // Whatever is counted is its own base.
  const factor = usage.measure === 'count' ? 1_000_000n : UNITS[usage.measure].get(usage.unit);
  const found = /^(\d+)(?:\.(\d{1,2}))?$/.exec(usage.amount);
  if (factor === undefined || !found) return null;
  const [, whole = '', part = ''] = found;
  const hundredths = BigInt(whole + part.padEnd(2, '0'));
  const scale = 100_000_000n;
  return Number((2n * hundredths * factor + scale) / (2n * scale));
}

const nameOf = (name: string | null): string | null =>
  name === null ? null : normName(name) || null;

/** Every language of a map, in the order of the language codes. */
const every = (text: Text): string[] =>
  Object.keys(text)
    .sort()
    .map((language) => text[language] as string);

function wordsOf(doc: ListingDoc): string {
  const parts = [
    ...every(doc.words),
    doc.maker,
    doc.model,
    doc.variant,
    ...doc.facts.flatMap((fact) => [...every(fact.label), ...every(fact.value)]),
    ...doc.equipment,
    doc.condition,
  ];
  const all = parts.filter((part) => part !== null).join('\n');
  // By code points, so that no character is halved.
  return all.length <= MAX_WORDS ? all : [...all].slice(0, MAX_WORDS).join('');
}

/** `eurMinor` is the price in euro minor units, null where the caller has no rate. */
export function findOf(
  doc: ListingDoc,
  { classKey, eurMinor }: Readonly<{ classKey: string | null; eurMinor: number | null }>,
): MarketFind {
  return {
    classKey,
    makerNorm: nameOf(doc.maker),
    modelNorm: nameOf(doc.model),
    modelYear: doc.year,
    usageBase: baseOf(doc.usage),
    usageMeasure: doc.usage?.measure ?? null,
    priceMinor: doc.price?.amount ?? null,
    currency: doc.price?.currency ?? null,
    priceEurMinor: doc.price === null ? null : eurMinor,
    country: doc.place.country,
    region: doc.place.region,
    words: wordsOf(doc),
  };
}

export function findOfWanted(
  doc: WantedDoc,
  { eurMinor }: Readonly<{ eurMinor: number | null }>,
): WantedFind {
  return {
    classKeys: [...doc.classKeys],
    makerNorm: nameOf(doc.maker),
    modelNorms: doc.models.map(normName).filter((name) => name !== ''),
    yearFrom: doc.yearFrom,
    yearTo: doc.yearTo,
    usageMaxBase: baseOf(doc.usageMax),
    usageMeasure: doc.usageMax?.measure ?? null,
    priceMaxMinor: doc.priceMax?.amount ?? null,
    currency: doc.priceMax?.currency ?? null,
    priceMaxEurMinor: doc.priceMax === null ? null : eurMinor,
    countries: [...doc.countries],
  };
}
