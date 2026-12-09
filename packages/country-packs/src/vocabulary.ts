import usRegions from '../data/us-regions.json' with { type: 'json' };

/** A US state or territory by USPS code, with its English name. */
export interface UsRegion {
  code: string;
  name: string;
}

/** The 50 states, DC and PR, sorted by code. Frozen at load. */
export const US_REGIONS: readonly Readonly<UsRegion>[] = Object.freeze(
  (usRegions as UsRegion[]).map((r) => Object.freeze({ code: r.code, name: r.name })),
);
