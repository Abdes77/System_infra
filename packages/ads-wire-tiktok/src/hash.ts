// E-mail addresses and telephone numbers as TikTok matches them (Q41.918, doc 1771101303285761):
// brought to one form, then SHA-256 in lower-case hex. What has no such form gives undefined, never
// the text itself.
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { parsePhoneNumberFromString } from 'libphonenumber-js';

/** The longest address there can be; the length is checked before the pattern runs. */
const MAX_EMAIL = 254;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const hash = (text: string): string => bytesToHex(sha256(utf8ToBytes(text)));

/** The hash of an address without outer spaces, in lower case. */
export function hashEmail(value: string | null): string | undefined {
  const address = value?.trim().toLowerCase() ?? '';
  return address.length <= MAX_EMAIL && EMAIL.test(address) ? hash(address) : undefined;
}

/** What can be read as a number with its country, also one that nobody can have. */
const numberOf = (value: string | null) =>
  parsePhoneNumberFromString(value?.trim().replace(/^00/, '+') ?? '');

/**
 * The hash of a number in E.164 with its `+`. `00` before the country code counts as `+`. Without a
 * country code nobody can say whose number it is, so there is no hash.
 */
export function hashPhone(value: string | null): string | undefined {
  const phone = numberOf(value);
  return phone?.isValid() ? hash(phone.number) : undefined;
}

/** Fewer digits are no telephone number and could stand in any id. */
const MIN_DIGITS = 7;

/** Whether `text`, which would be sent as it is, holds this address or this number. */
export function holdsPlain(text: string, email: string | null, phone: string | null): boolean {
  const address = email?.trim().toLowerCase() ?? '';
  if (address.includes('@') && text.toLowerCase().includes(address)) return true;
  // Without the country code, so that every spelling of the number is found.
  const digits = numberOf(phone)?.nationalNumber ?? phone?.replace(/\D/g, '').replace(/^0+/, '');
  if (digits === undefined || digits.length < MIN_DIGITS) return false;
  return text.replace(/[\s().+/-]/g, '').includes(digits);
}
