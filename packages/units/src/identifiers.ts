// The one spelling of an identifier, by which two units are compared, locked and stored.
import { UnitRefusal } from './refusal.ts';

/** The most characters (code points) a normalised identifier has. */
export const IDENTIFIER_LIMIT = 64;

const NOT_KEPT = /[^\p{L}\p{Nd}]/gu;

/**
 * The spelling an identifier is compared by; `''` is no identifier. `UnitRefusal`: `identifier_too_long`.
 *
 * Compatible characters are made plain, then upper case without a locale, and only letters and decimal
 * digits of every script stay. Applying it twice gives the same as once.
 */
export function normaliseIdentifier(value: string): string {
  const plain = value
    .normalize('NFKC')
    .toUpperCase()
    .normalize('NFKC')
    .replace(NOT_KEPT, '')
    // Letters that a removed sign kept apart can join now.
    .normalize('NFKC');
  // Refused, not cut: two units could else share one spelling.
  if ([...plain].length > IDENTIFIER_LIMIT) throw new UnitRefusal('identifier_too_long');
  return plain;
}
