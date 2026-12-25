// The check digits of identification numbers. The signature is final (TIP9S01); TIP9S03 writes the
// arithmetic.
import { pending } from './pending.ts';

/** The names a pack may give; the arithmetic is only here. */
export const CHECK_DIGITS = Object.freeze(['iso3779', 'iso10087'] as const);
export type CheckDigitName = (typeof CHECK_DIGITS)[number];
export type CheckDigitResult = { result: 'right' | 'wrong' | 'none'; expected: string | null };

/** Whether the check digit of `value` fits. It never throws. */
export function checkDigit(name: CheckDigitName, value: string): CheckDigitResult {
  return pending('TIP9S03', name, value);
}
