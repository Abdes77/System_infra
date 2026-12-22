// E-mail addresses and phone numbers: they leave as hashes only (Q41.726). Whatever could carry
// them in plain is checked or cleaned here.
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

/** No number with its country code is shorter or longer (E.164). */
const MIN_PHONE = 7;
const MAX_PHONE = 15;

const hash = (text: string): string => bytesToHex(sha256(utf8ToBytes(text)));

/** Without blanks at the ends, nor the invisible direction marks that copied contacts carry. */
const trimmed = (text: string): string =>
  // Looking back keeps it quick: a long row of blanks inside would be read again from each of them.
  text.replace(/^[\s\p{Cf}]+|(?<![\s\p{Cf}])[\s\p{Cf}]+$/gu, '');

/** Trimmed and lower case, as Meta hashes it. Null when it is no address: it would match nobody. */
export function hashEmail(email: string | null): string | null {
  const address = trimmed(email ?? '').toLowerCase();
  return /^[^\s@,;<>]+@[^\s@,;<>]+$/.test(address) ? hash(address) : null;
}

/** The digits of a number, also when typed as wide, Arabic or Persian ones. */
function phoneDigits(phone: string | null): { digits: string; hasCountry: boolean } {
  const text = trimmed(phone ?? '')
    .normalize('NFKC')
    .replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (digit) => String(digit.charCodeAt(0) & 15));
  return {
    digits: text.replace(/\D/g, '').replace(/^0+/, ''),
    // With digits of a further script left out, the rest would be the number of somebody else.
    hasCountry: text.startsWith('+') && !/[^\P{Nd}0-9]/u.test(text),
  };
}

/** The digits with the country code. Null without `+`: then the country is not known. */
export function hashPhone(phone: string | null): string | null {
  const { digits, hasCountry } = phoneDigits(phone);
  const fits = digits.length >= MIN_PHONE && digits.length <= MAX_PHONE;
  return hasCountry && fits ? hash(digits) : null;
}

/**
 * Whether a key or an id holds the phone number, with or without its country code and whatever
 * separates its digits. A field with an extension or a second number holds each of its numbers too.
 * The number of another person cannot be told from any other digits.
 */
export function holdsPhone(text: string, phone: string | null): boolean {
  // What is no text holds none; `hashPhone` throws on it, and only its own result is refused.
  const field = typeof phone === 'string' ? phone : '';
  return [field, ...field.split(/[\p{L},;]|(?=[+\uFF0B])/u)].some((one) => holdsNumber(text, one));
}

function holdsNumber(text: string, phone: string): boolean {
  const { digits, hasCountry } = phoneDigits(phone);
  if (digits.length < MIN_PHONE) return false;
  // A country code has one digit (1 and 7) or up to three. At least eight digits stay, so that a
  // key made of a hash does not hold them by chance.
  const code = /^[17]/.test(digits) ? 1 : 3;
  const start = hasCountry ? Math.max(0, Math.min(code, digits.length - 8)) : 0;
  return text.replace(/[^A-Za-z0-9]/g, '').includes(digits.slice(start));
}

/** Text of the vendor without anything that looks like an e-mail address or a phone number. */
export const withoutContacts = (text: string): string =>
  text
    .replace(/[^\s<>"]*(?:[@\uFF20]|%40|\\u0040)[^\s<>"]*/gi, '[hidden]')
    .replace(/\+?\p{Nd}(?:[^\p{L}\p{Nd}]{0,5}\p{Nd}){6,}/gu, '[hidden]');
