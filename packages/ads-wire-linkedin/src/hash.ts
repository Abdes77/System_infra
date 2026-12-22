// The hashes of an e-mail address and a phone number (Q41.1024). A plain one goes in here and
// nowhere else: what does not have the form of one is null, never an exception that quotes it.
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

const hashOf = (text: string) => bytesToHex(sha256(utf8ToBytes(text)));

/** `SHA256_EMAIL`: the address in lower case without white space. Null without exactly one `@`. */
export function emailHash(email: string): string | null {
  const address = email.replace(/\s/g, '').toLowerCase();
  return /^[^@]+@[^@]+$/.test(address) ? hashOf(address) : null;
}

/** `SHA256_PHONE`: the digits of a number in the form E.164, without its `+`. Else null. */
export function phoneHash(phone: string): string | null {
  return /^\+[1-9][0-9]{6,14}$/.test(phone) ? hashOf(phone.slice(1)) : null;
}
