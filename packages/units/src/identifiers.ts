// The one spelling of an identifier, by which two units are compared, locked and stored.
import { UnitRefusal } from './refusal.ts';

/** The most characters (code points) a normalised identifier has. */
export const IDENTIFIER_LIMIT = 64;

/** The most UTF-16 units of a raw text that is looked at: normalising a long run of marks takes quadratic time. */
const RAW_LIMIT = 1000;

/** Everything but letters and decimal digits, and the two Korean fillers, which are letters and show nothing. */
const NOT_KEPT = /[^\p{L}\p{Nd}]|[\u115f\u1160]/gu;

/**
 * The spelling an identifier is compared by; `''` is no identifier. `UnitRefusal`: `identifier_too_long`.
 *
 * Compatible characters are made plain, then lower and upper case without a locale (so that both sharp s
 * meet), and only letters and decimal digits of every script stay. Applying it twice gives the same as once.
 */
export function normaliseIdentifier(value: string): string {
  if (value.length > RAW_LIMIT) throw new UnitRefusal('identifier_too_long');
  const plain = value
    .normalize('NFKC')
    .toLowerCase()
    .toUpperCase()
    .normalize('NFKC')
    .replace(NOT_KEPT, '')
    // Letters that a removed sign kept apart can join now.
    .normalize('NFKC');
  // Refused, not cut: two units could else share one spelling.
  if ([...plain].length > IDENTIFIER_LIMIT) throw new UnitRefusal('identifier_too_long');
  return plain;
}
