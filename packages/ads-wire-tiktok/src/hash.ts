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

/**
 * The hash of a number in E.164 with its `+`. `00` before the country code counts as `+`. Without a
 * country code nobody can say whose number it is, so there is no hash.
 */
export function hashPhone(value: string | null): string | undefined {
  const text = value?.trim().replace(/^00/, '+') ?? '';
  const phone = parsePhoneNumberFromString(text);
  return phone?.isValid() ? hash(phone.number) : undefined;
}
