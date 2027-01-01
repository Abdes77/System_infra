// By what an entry's person is found again (track TWS8): hashes of the e-mail and the phone, and the
// one place that knows how a phone number may stand in a record. The import from the inbox
// loads nothing of auth/ or billing/: leads-resolve.ts needs `libphonenumber-js` and ids alone.
import { normalizeValue } from '@erp/records/model';
import { sha256Hex } from '../../hash.ts';
import { normalizeEmailKey, normalizePhoneKey } from '../../inbox/leads-resolve.ts';
import type { EntryPerson } from './answers.ts';

export interface PhoneForms {
  /** Equal for two ways of writing one number. */
  key: string;
  /** What is written into a record. */
  write: string;
  /** Every form in which a record may hold the number. */
  search: string[];
}

const PHONE = { id: '', key: 'phone', type: 'phone' } as const;

/**
 * The forms of a phone number as somebody typed it; null when it is none (letters are none). With a
 * country code (`+` or `00`) key and `write` are E.164; without one they are the digits as the
 * record store keeps them, for no country is guessed: the same number with and without its country
 * code has two keys.
 */
export function phoneForms(typed: string): PhoneForms | null {
  // The library would read a number out of a sentence.
  if (/\p{L}/u.test(typed)) return null;
  const kept = normalizeValue(PHONE, typed);
  const asKept = kept.ok && typeof kept.value === 'string' ? kept.value : null;
  // Also as it is kept: `(0046) 70 …` shows its country code only without the bracket, and the number
  // read back from a record must have the key it had as typed.
  const e164 = normalizePhoneKey(typed) ?? (asKept === null ? null : normalizePhoneKey(asKept));
  if (e164 === null) {
    return asKept === null ? null : { key: asKept, write: asKept, search: [asKept] };
  }
  const forms = [e164, `00${e164.slice(1)}`, ...(asKept === null ? [] : [asKept])];
  return { key: e164, write: e164, search: [...new Set(forms)] };
}

/**
 * The keys of a person in one tenant, 64 hex characters each: of the e-mail and of the phone, where
 * there is one. Equal people of two tenants have different keys. They hang on no secret: every
 * process makes the same ones, also after a secret was changed, or an erasure would find nothing and
 * not say so. A secret would hide nothing, for the row holds the e-mail and the phone themselves as
 * long as it holds the keys (`site_entries_keys_answers`). Stored rows hold them: never change how
 * they are made.
 *
 * A query by key (`person_keys && $2::text[]`) reads all entries of the tenant: row security keeps
 * the operators of arrays out of an index for the app's roles, so the table has none for it.
 */
export function personKeys(
  tenantId: string,
  person: Pick<EntryPerson, 'email' | 'phone'>,
): string[] {
  const values = [
    ['email', person.email === null ? null : normalizeEmailKey(person.email)],
    ['phone', person.phone === null ? null : (phoneForms(person.phone)?.key ?? null)],
  ] as const;
  return values.flatMap(([kind, value]) =>
    value === null
      ? []
      : [sha256Hex(JSON.stringify(['site-entry-person', tenantId.toLowerCase(), kind, value]))],
  );
}
