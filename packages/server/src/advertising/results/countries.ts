/**
 * Where a person is protected (Q41.1710). Pure. A country or a phone number can only protect a
 * person: what is not on the list, or cannot be read, proves nothing.
 */
import { EU_COUNTRIES } from '@erp/tax';
import {
  type CountryCode,
  getCountryCallingCode,
  isSupportedCountry,
  parsePhoneNumberFromString,
} from 'libphonenumber-js';

/** The EU's 27, `IS`, `LI`, `NO`, `GB`, `CH`, and the parts of the EU with codes of their own. */
export const PROTECTED_COUNTRIES: readonly string[] = Object.freeze([
  ...EU_COUNTRIES,
  'IS',
  'LI',
  'NO',
  'GB',
  'CH',
  'AX',
  'GF',
  'GP',
  'MQ',
  'RE',
  'YT',
  'MF',
]);

const PROTECTED: ReadonlySet<string> = new Set(PROTECTED_COUNTRIES);

/**
 * The calling codes of those countries. A number is protected by its code alone, so that one the
 * library gives to another territory (Jersey) or finds invalid counts too (default 12).
 */
const CALLING_CODES: readonly string[] = [
  ...new Set(
    PROTECTED_COUNTRIES.map((code) => getCountryCallingCode(code as CountryCode) as string),
  ),
];

/** True for one of the 39 in upper case; any other text is no protected country. */
export function isProtectedCountry(code: string): boolean {
  return PROTECTED.has(code);
}

/**
 * True for the code of a country in upper case. `UK`, `EU`, `XX` and any other two letters that are
 * no country's code say nothing about where a person is.
 */
export function isCountry(code: unknown): code is string {
  return typeof code === 'string' && /^[A-Z]{2}$/.test(code) && isSupportedCountry(code);
}

/**
 * True when the text holds a number that begins with `+` or `00` and belongs to a protected
 * country: also in brackets, behind a word, or as the second number of a field.
 */
export function isProtectedPhone(text: string): boolean {
  if (typeof text !== 'string') return false;
  // Wide characters, invisible marks and Arabic or Persian digits are read as the plain ones.
  const plain = text
    .normalize('NFKC')
    .replace(/\p{Cf}/gu, '')
    .replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (digit) => String(digit.charCodeAt(0) & 15));
  return plain
    .split(/[\p{L},;:/|&#\n]|(?=\+)/u)
    .some((part) => isProtectedNumber(part.replace(/^[^\d+]+/, '')));
}

function isProtectedNumber(plain: string): boolean {
  if (!/^(\+|00)/.test(plain)) return false;
  const international = plain.replace(/^00/, '+');
  const parsed = parsePhoneNumberFromString(international);
  if (parsed?.country !== undefined && isProtectedCountry(parsed.country)) return true;
  // No calling code begins with 0, so further zeros in front are a slip of the hand.
  const digits = international.replace(/\D/g, '').replace(/^0+/, '');
  return CALLING_CODES.some(
    (code) => digits.startsWith(code) || parsed?.countryCallingCode === code,
  );
}
