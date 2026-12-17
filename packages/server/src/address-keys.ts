// The keys of a person's address, normalized (docs/design/part-36.md 13 L2): an email address in
// lower case, a phone number in E.164 by `libphonenumber-js` (MIT). A neutral module: the inbox
// (`inbox/leads-resolve.ts`, which re-exports both) and the integrations (`integrations/common.ts`,
// docs/design/part-37.md M1) use the same rules, and neither imports the other's folder.
import { parsePhoneNumberFromString } from 'libphonenumber-js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** An email address trimmed and in lower case; null when it is no address. */
export function normalizeEmailKey(value: string): string | null {
  const address = value.trim().toLowerCase();
  return address.length <= 254 && EMAIL.test(address) ? address : null;
}

/**
 * A phone number in E.164 (`+15125550100`); null when it is not a valid international number.
 * `00` before the country code counts as `+`; a number without a country code is no key (the
 * workspace's country is not known here, so a guess could join two people).
 */
export function normalizePhoneKey(value: string): string | null {
  const text = value.trim().replace(/^00/, '+');
  if (!text.startsWith('+')) return null;
  const parsed = parsePhoneNumberFromString(text);
  return parsed?.isValid() ? parsed.number : null;
}
