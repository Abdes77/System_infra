// Which Neon region serves a region of ours (docs/design/part-30.md 2.10). Part 31 (TS7B) adds
// North America; Neon has none in Canada, whose databases are made by hand (host `postgres`).
import { HostError } from './index.ts';

export const NEON_REGIONS: Readonly<Record<string, string>> = { eu: 'aws-eu-central-1' };

/** Neon's id of the region; throws `region` for one Neon does not serve. */
export function neonRegion(region: string): string {
  const id = Object.hasOwn(NEON_REGIONS, region) ? NEON_REGIONS[region] : undefined;
  if (id === undefined) {
    throw new HostError(
      'region',
      `Neon has no region for ${region}; use --host postgres with a database made by hand`,
    );
  }
  return id;
}
