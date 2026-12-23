// The answers of a person become the values of a record (autobuild/SPEC.md Q41.1626). The names of
// the questions are data (`field-names.json`). Pure: no clock, no database. Nothing a person wrote
// is dropped: an answer that fills no member stands in `left` under its question. Values are kept
// as written, but for a phone number that could be read.
import { isSupportedCountry, parsePhoneNumberFromString } from 'libphonenumber-js';
import { normalizeEmailKey } from '../../inbox/leads-resolve.ts';
import FIELD_NAMES from './field-names.json' with { type: 'json' };

export interface MappedField {
  name: string;
  value: string;
}

export interface MappedLead {
  name: string;
  email: string | null;
  phone: string | null;
  postalCode: string | null;
  city: string | null;
  message: string | null;
  left: MappedField[];
}

export interface MapLeadOptions {
  /** The country national phone numbers are read with (ISO 3166-1 alpha-2); null when unknown. */
  country: string | null;
  /** The name of a lead that has no name, e-mail or phone, in the caller's language. */
  unnamed: string;
}

type Meaning = keyof typeof FIELD_NAMES;

/** A question's name without case, `_`, blanks and accents. */
const plain = (name: string): string =>
  name
    .normalize('NFD')
    .replace(/[\p{M}_\s]/gu, '')
    .toLowerCase();

const MEANINGS: ReadonlyMap<string, Meaning> = new Map(
  (Object.keys(FIELD_NAMES) as Meaning[]).flatMap((meaning) =>
    FIELD_NAMES[meaning].map((word): [string, Meaning] => [plain(word), meaning]),
  ),
);

/** Only digits and the signs a number is written with: no number is taken out of a sentence. */
const PHONE_SIGNS = /^\+?[\d\s().\-/]+$/;

/** `+<digits>` when the whole value is one phone number, else null. */
function readPhone(value: string, country: string | null): string | null {
  const written = value.trim();
  if (!PHONE_SIGNS.test(written)) return null;
  const known = country?.toUpperCase();
  const parsed = parsePhoneNumberFromString(written.replace(/^00/, '+'), {
    defaultCountry: known && isSupportedCountry(known) ? known : undefined,
    extract: false,
  });
  return parsed?.isValid() ? parsed.number : null;
}

const readEmail = (value: string): string | null =>
  normalizeEmailKey(value) === null ? null : value;

const readText = (value: string): string | null => (value.trim() === '' ? null : value);

/**
 * The record values of one lead. `_platform` is part of the call so that a platform's own
 * difference never reaches the callers; today the words and rules are the same for all of them.
 */
export function mapLead(
  _platform: string,
  fields: readonly MappedField[],
  { country, unnamed }: MapLeadOptions,
): MappedLead {
  // An answer without a character is none: it fills nothing and is not listed.
  const answers = fields
    .filter((field) => field.value !== '')
    .map((field) => ({ ...field, meaning: MEANINGS.get(plain(field.name)) }));
  const used = new Set<number>();
  const first = (meaning: Meaning, read: (value: string) => string | null): string | null => {
    for (const [index, answer] of answers.entries()) {
      if (answer.meaning !== meaning) continue;
      const value = read(answer.value);
      if (value === null) continue;
      used.add(index);
      return value;
    }
    return null;
  };
  const phoneOf = (value: string) => readPhone(value, country);

  let name = first('fullName', readText);
  if (name === null) {
    const parts = [first('firstName', readText), first('lastName', readText)];
    name = parts.filter((part) => part !== null).join(' ') || null;
  }
  let email = first('email', readEmail);
  let phone = first('phone', phoneOf);
  const postalCode = first('postalCode', readText);
  const city = first('city', readText);
  const message = first('message', readText);

  // No question is known by name (LinkedIn's `question_<id>`): the one value that can only be an
  // address or a number is it; two of a kind choose neither.
  if (!fields.some((field) => MEANINGS.has(plain(field.name)))) {
    const only = (read: (value: string) => string | null): string | null => {
      const found = answers.flatMap((answer, index) => {
        const value = read(answer.value);
        return value === null ? [] : [{ index, value }];
      });
      const [one] = found;
      if (!one || found.length > 1) return null;
      used.add(one.index);
      return one.value;
    };
    email = only(readEmail);
    phone = only(phoneOf);
  }

  return {
    name: name ?? email ?? phone ?? unnamed,
    email,
    phone,
    postalCode,
    city,
    message,
    left: answers
      .filter((_, index) => !used.has(index))
      .map((answer) => ({ name: answer.name, value: answer.value })),
  };
}
