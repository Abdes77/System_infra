// The three regions TikTok keeps leads in (docs 1739052936772610, 1806817505894402). A lead lies
// where the ad was shown, not where the account is, and asking in the wrong region gives neither
// the lead nor an error. So all three are asked; the account only says which one comes first.
import regions from './vendor/lead-region.json' with { type: 'json' };
import type { WireContext } from './wire.ts';

/** `us`, `eu` (European Economic Area, Switzerland, United Kingdom), and all other places. */
export const LEAD_REGIONS = ['us', 'eu', 'other'] as const;
export type LeadRegion = (typeof LEAD_REGIONS)[number];

/** The region most of the account's leads are probably in. A zone like `Etc/GMT+5` names no place. */
export function likelyRegion({
  timeZone,
  currency,
}: Pick<WireContext, 'timeZone' | 'currency'>): LeadRegion {
  const [key, value] = timeZone.startsWith('Etc/')
    ? (['currencies', currency] as const)
    : (['timeZones', timeZone] as const);
  if (regions.us[key].includes(value)) return 'us';
  return regions.eu[key].includes(value) ? 'eu' : 'other';
}

/** The header that asks in `region`; TikTok has none for the rest of the world. */
export function regionHeaders(region: LeadRegion): Record<string, string> {
  return region === 'other' ? {} : { 'x-lead-region': region };
}
