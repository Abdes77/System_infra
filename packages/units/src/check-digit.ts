// The check digits of identification numbers. A wrong one is only ever a warning (Q48.903).
//
// The table, the weights and the loop of `iso3779` are copied and adapted (THIRD_PARTY.md):
// Copyright (c) 2026 Oil & Miles. MIT License.
//
// Source of the rule: 49 CFR 565.15(c), tables III to V. The digit is compulsory in North America:
// regions 1 to 5, and 7F to 70 of the United States, while 7A to 7E is New Zealand (the list of maker
// codes in Wikibooks, "World Manufacturer Identifier", read on 24 December 2026; the order of the second
// character is A to Z, 1 to 9, 0). China's GB 16735 uses the same digit, region L. ISO 3779 itself leaves
// place 9 to the maker, so elsewhere a different character means nothing.
import { normaliseIdentifier } from './identifiers.ts';
import { UnitRefusal } from './refusal.ts';

/** The names a pack may give; the arithmetic is only here. */
export const CHECK_DIGITS = Object.freeze(['iso3779', 'iso10087'] as const);
export type CheckDigitName = (typeof CHECK_DIGITS)[number];
export type CheckDigitResult = {
  result: 'right' | 'wrong' | 'none';
  expected: string | null;
};

// biome-ignore format: one row of letters per line, as they are counted
const VALUES: Readonly<Record<string, number>> = {
  '0': 0, '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9,
  A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8,
  J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9,
  S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9,
};
const WEIGHTS = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2] as const;
/** 17 characters, each a digit or a letter other than `I`, `O` and `Q`. */
const FORM = /^[0-9A-HJ-NPR-Z]{17}$/;
/** The numbers that must carry the digit. */
const COMPULSORY = /^(?:[1-5L]|7[^A-E])/;

/** Whether the check digit of `value` fits. It never throws. */
export function checkDigit(name: CheckDigitName, value: string): CheckDigitResult {
  // ISO 10087 has no check digit: clause 4 of ISO 10087:2006 fills all 14 characters (2 for the country,
  // 3 for the maker, 5 for the serial number, 4 for month, year and model year), and Article 3 of
  // Regulation (EU) 2017/1 names the same parts. The pack's pattern judges the form.
  if (name !== 'iso3779') return none();

  let number: string;
  try {
    number = normaliseIdentifier(value);
  } catch (error) {
    if (error instanceof UnitRefusal) return none();
    throw error;
  }
  // Old units have shorter numbers and no digit.
  if (!FORM.test(number)) return none();

  let sum = 0;
  for (let i = 0; i < WEIGHTS.length; i++) {
    sum += (VALUES[number.charAt(i)] as number) * (WEIGHTS[i] as number);
  }
  const rest = sum % 11;
  const expected = rest === 10 ? 'X' : String(rest);

  if (number.charAt(8) === expected) return { result: 'right', expected };
  return { result: COMPULSORY.test(number) ? 'wrong' : 'none', expected };
}

function none(): CheckDigitResult {
  return { result: 'none', expected: null };
}
