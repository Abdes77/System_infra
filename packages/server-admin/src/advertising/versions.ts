// When the version of a platform's API we use ends (track TADO, Q41.1931). The wires are imported
// for their two constants only, `apiVersion` and `apiVersionSunset`; nothing of them builds or
// reads a request here. No clock is read: `today` comes in.
import { wire as google } from '@erp/ads-wire-google';
import { wire as linkedin } from '@erp/ads-wire-linkedin';
import { wire as meta } from '@erp/ads-wire-meta';
import { wire as microsoft } from '@erp/ads-wire-microsoft';
import { wire as tiktok } from '@erp/ads-wire-tiktok';

export type AdsOverviewPlatform = 'google' | 'meta' | 'microsoft' | 'tiktok' | 'linkedin';

/** The version in the code and the end the wire names; null: the vendor names none. */
export interface AdsVersion {
  name: string;
  endsOn: string | null;
}

const versionOf = (wire: { apiVersion: string; apiVersionSunset: string | null }): AdsVersion => ({
  name: wire.apiVersion,
  endsOn: wire.apiVersionSunset,
});

export const ADS_VERSIONS: Readonly<Record<AdsOverviewPlatform, AdsVersion>> = {
  google: versionOf(google),
  meta: versionOf(meta),
  microsoft: versionOf(microsoft),
  tiktok: versionOf(tiktok),
  linkedin: versionOf(linkedin),
};

/** What staff entered for a platform (`ads_platform_facts`). Days are `YYYY-MM-DD`. */
export interface AdsVersionFacts {
  versionFor: string | null;
  versionEndsOn: string | null;
  /** When a person last looked at the vendor's page; ISO, UTC. */
  versionCheckedAt: string | null;
}

export interface AdsVersionEnd {
  name: string;
  endsOn: string | null;
  /** Whole UTC days from today to the end: 0 on the day itself, below 0 after it. */
  daysLeft: number | null;
  checkedAt: string | null;
}

const DAY_MS = 86_400_000;

/**
 * The end of the version in the code. What staff entered counts only for that very version, and of
 * two ends the earlier one wins. `today` is a day or an instant in UTC.
 */
export function versionEnd(
  platform: AdsOverviewPlatform,
  facts: AdsVersionFacts | null,
  today: string,
): AdsVersionEnd {
  const { name, endsOn: named } = ADS_VERSIONS[platform];
  const entered = facts?.versionFor === name ? facts.versionEndsOn : null;
  // Days of one form sort as text.
  const endsOn = [named, entered].filter((day) => day !== null).sort()[0] ?? null;
  return {
    name,
    endsOn,
    daysLeft:
      endsOn === null ? null : (Date.parse(endsOn) - Date.parse(today.slice(0, 10))) / DAY_MS,
    checkedAt: facts?.versionCheckedAt ?? null,
  };
}
