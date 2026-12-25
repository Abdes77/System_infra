// E-mail and phone as Google takes them: normalised, SHA-256, hex (Q41.625). The only place where
// they are read. What cannot be read gives null, and nothing here quotes a value.
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { parsePhoneNumberFromString } from 'libphonenumber-js';

/** Here a dot and a `+` part do not make another person; Google wants them out. */
const GMAIL = ['gmail.com', 'googlemail.com'];

const hashOf = (text: string): string => bytesToHex(sha256(utf8ToBytes(text)));

export function hashedEmail(value: string): string | null {
  const parts = value.replace(/\s+/g, '').toLowerCase().split('@');
  if (parts.length !== 2) return null;
  const [name, domain] = parts as [string, string];
  const local = GMAIL.includes(domain) ? name.replace(/\+.*$/, '').replaceAll('.', '') : name;
  return local === '' || domain === '' ? null : hashOf(`${local}@${domain}`);
}

/** Without a `+` the country is not known, and a guess could name another person. */
export function hashedPhone(value: string): string | null {
  const text = value.trim();
  const phone = text.startsWith('+') ? parsePhoneNumberFromString(text) : undefined;
  return phone?.isValid() ? hashOf(phone.number) : null;
}
