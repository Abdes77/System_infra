// The one spelling of an identifier, by which two units are compared. The signature is final (TIP9S01);
// TIP9S03 writes the rule.
import { pending } from './pending.ts';

/** The most characters (code points) a normalised identifier has. */
export const IDENTIFIER_LIMIT = 64;

/** The spelling an identifier is compared by; `''` is no identifier. `UnitRefusal`: `identifier_too_long`. */
export function normaliseIdentifier(value: string): string {
  return pending('TIP9S03', value);
}
