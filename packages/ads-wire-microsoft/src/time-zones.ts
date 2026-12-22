// Microsoft names time zones with its own words, and spells some differently in each of three lists.
import { refuse } from './request.ts';
import zones from './vendor/time-zones.json' with { type: 'json' };

/** Old IANA names that a request may still hold, with their present name. */
const PRESENT_NAME: Readonly<Record<string, string>> = {
  'US/Eastern': 'America/New_York',
  'US/Central': 'America/Chicago',
  'US/Mountain': 'America/Denver',
  'US/Pacific': 'America/Los_Angeles',
  'US/Alaska': 'America/Anchorage',
  'US/Hawaii': 'Pacific/Honolulu',
  'US/Arizona': 'America/Phoenix',
  'US/Michigan': 'America/Detroit',
  'US/East-Indiana': 'America/Indiana/Indianapolis',
  'America/Indianapolis': 'America/Indiana/Indianapolis',
  'America/Louisville': 'America/Kentucky/Louisville',
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Rangoon': 'Asia/Yangon',
  'Europe/Kiev': 'Europe/Kyiv',
};

/** Without the two names that have no partner: a missing zone must not find one of them. */
const BY_IANA = new Map(
  zones.flatMap((zone) =>
    zone.iana === null ? [] : [zone.iana, ...zone.also].map((name) => [name, zone] as const),
  ),
);
for (const [old, present] of Object.entries(PRESENT_NAME)) {
  const zone = BY_IANA.get(present);
  if (zone !== undefined) BY_IANA.set(old, zone);
}
const BY_VENDOR = new Map(
  zones.flatMap((zone) =>
    [zone.campaign, zone.account, zone.report].map((name) => [name, zone.iana] as const),
  ),
);

/** Microsoft's name, in the spelling of the object it is for. */
export function toVendorZone(iana: string, use: 'campaign' | 'account' | 'report'): string {
  const zone = BY_IANA.get(iana);
  return zone === undefined
    ? refuse('unknown_time_zone', 'timeZone', 'Microsoft has no name for this time zone.')
    : zone[use];
}

/** The IANA name of any of the three spellings; null when none fits or the name is new. */
export const fromVendorZone = (name: unknown): string | null =>
  typeof name === 'string' ? (BY_VENDOR.get(name) ?? null) : null;
