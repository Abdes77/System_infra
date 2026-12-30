// The one rule of when a listing fits a wanted list (Q56.1810). `match-cases.ts` holds the table
// that the same rule in SQL is run against.
import type { MarketFind, WantedFind } from './find.ts';

export type MatchReason =
  | 'class'
  | 'maker'
  | 'model'
  | 'year'
  | 'year_not_said'
  | 'usage'
  | 'usage_not_said'
  | 'price'
  | 'price_not_said'
  | 'country';

/** What one named thing says of a listing: its reason, or null when it does not fit. */
type Verdict = MatchReason | null;

function yearOf(wanted: WantedFind, { modelYear }: MarketFind): Verdict {
  if (modelYear === null) return 'year_not_said';
  if (wanted.yearFrom !== null && modelYear < wanted.yearFrom) return null;
  return wanted.yearTo !== null && modelYear > wanted.yearTo ? null : 'year';
}

function usageOf(wanted: WantedFind, max: number, listing: MarketFind): Verdict {
  const { usageBase, usageMeasure } = listing;
  if (usageBase === null || usageMeasure !== wanted.usageMeasure) return 'usage_not_said';
  return usageBase <= max ? 'usage' : null;
}

function priceOf(wanted: WantedFind, max: number, listing: MarketFind): Verdict {
  const { priceMinor, priceEurMinor } = listing;
  if (priceMinor === null) return 'price_not_said';
  if (listing.currency === wanted.currency) return priceMinor <= max ? 'price' : null;
  if (priceEurMinor === null || wanted.priceMaxEurMinor === null) return 'price_not_said';
  return priceEurMinor <= wanted.priceMaxEurMinor ? 'price' : null;
}

/** Why the listing fits, one reason for each thing the wanted list names; empty when it does not. */
export function whyMatch(wanted: WantedFind, listing: MarketFind): MatchReason[] {
  const { classKeys, makerNorm, modelNorms, usageMaxBase, priceMaxMinor, countries } = wanted;
  if (classKeys.length === 0 && makerNorm === null && modelNorms.length === 0) return [];
  const verdicts: Verdict[] = [];
  if (classKeys.length > 0) {
    const { classKey } = listing;
    verdicts.push(classKey !== null && classKeys.includes(classKey) ? 'class' : null);
  }
  if (makerNorm !== null) verdicts.push(listing.makerNorm === makerNorm ? 'maker' : null);
  if (modelNorms.length > 0) {
    const { modelNorm } = listing;
    const fits = modelNorm !== null && modelNorms.some((model) => modelNorm.startsWith(model));
    verdicts.push(fits ? 'model' : null);
  }
  if (wanted.yearFrom !== null || wanted.yearTo !== null) verdicts.push(yearOf(wanted, listing));
  if (usageMaxBase !== null) verdicts.push(usageOf(wanted, usageMaxBase, listing));
  if (priceMaxMinor !== null) verdicts.push(priceOf(wanted, priceMaxMinor, listing));
  if (countries.length > 0) {
    verdicts.push(countries.includes(listing.country) ? 'country' : null);
  }
  const reasons = verdicts.filter((verdict) => verdict !== null);
  return reasons.length === verdicts.length ? reasons : [];
}

export function matches(wanted: WantedFind, listing: MarketFind): boolean {
  // A wanted list that names something gives at least one reason where it fits.
  return whyMatch(wanted, listing).length > 0;
}
