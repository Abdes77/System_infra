/**
 * May a result leave, and with what (Q41.1710). Pure, and the only rule there is: no input turns a
 * refusal into anything else. What the types do not promise (a member left out, a word that is none
 * of the three) refuses or protects, never frees.
 */
import { isCountry, isProtectedCountry, isProtectedPhone } from './countries.ts';
import type { ResultPlatform } from './wire-shape.ts';

export interface LeaveInput {
  platform: ResultPlatform;
  /** Of the origin the result belongs to. */
  consent: 'granted' | 'denied' | 'unknown';
  /** The origin that says no: of any lead that counts for a "no", or of a kept no. */
  deniedBy: string | null;
  /** Of the chosen origin; null: "no country" (default 37). */
  originCountry: string | null;
  /** Of all origins of all leads that count for a "no". */
  originCountries: readonly string[];
  /** Every phone number of the person as it is stored. */
  phones: readonly string[];
  firmCountries: readonly string[];
  /** Countries the campaign ran in; null: no campaign, or its places are not known. */
  campaignCountries: readonly string[] | null;
}

export type Leave =
  | {
      leaves: true;
      hashes: boolean;
      consent: 'granted' | 'unknown';
      rule: 'granted' | 'not_protected';
    }
  | { leaves: false; reason: 'denied' | 'consent_missing'; deniedBy: string | null };

/** A list that is not there could hold anything, so it protects. */
const some = (list: readonly string[], test: (one: string) => boolean): boolean =>
  !Array.isArray(list) || list.some(test);

function isProtected(input: LeaveInput): boolean {
  const { originCountry, originCountries, phones, firmCountries, campaignCountries } = input;
  if (some(originCountries, isProtectedCountry)) return true;
  if (some(phones, isProtectedPhone)) return true;
  // A country in another form (lower case, three letters, empty, `UK`) counts like none.
  if (isCountry(originCountry)) return isProtectedCountry(originCountry);
  // No country: only a campaign that certainly ran elsewhere, for a firm that is elsewhere, frees.
  if (some(firmCountries, isProtectedCountry)) return true;
  return (
    !Array.isArray(campaignCountries) ||
    campaignCountries.length === 0 ||
    campaignCountries.some((code) => !isCountry(code) || isProtectedCountry(code))
  );
}

export function mayLeave(input: LeaveInput): Leave {
  const { platform, consent, deniedBy } = input;
  if (deniedBy !== null || (consent !== 'granted' && consent !== 'unknown')) {
    return { leaves: false, reason: 'denied', deniedBy: deniedBy ?? null };
  }
  if (consent === 'granted') return { leaves: true, hashes: true, consent, rule: 'granted' };
  // Microsoft's wire refuses a result without consent.
  if (isProtected(input) || platform === 'microsoft') {
    return { leaves: false, reason: 'consent_missing', deniedBy: null };
  }
  return { leaves: true, hashes: false, consent, rule: 'not_protected' };
}
