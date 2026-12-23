// The answers of a person become the values of a record (autobuild/SPEC.md Q41.1626). The names of
// the questions are data (`field-names.json`). Pure: no clock, no database. Nothing a person wrote
// is dropped: an answer that fills no member stands in `left` under its question. Values are kept
// as written, but for a phone number that could be read.
import {
  isSupportedCountry,
  type PhoneNumber,
  parsePhoneNumberFromString,
} from 'libphonenumber-js';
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

/** The number when the whole value is one phone number, else null. */
function parsePhone(value: string, country: string | null): PhoneNumber | null {
  const written = value.trim();
  if (!PHONE_SIGNS.test(written)) return null;
  const known = country?.toUpperCase();
  const valid = (text: string): PhoneNumber | null => {
    const parsed = parsePhoneNumberFromString(text.replace(/^00/, '+'), {
      defaultCountry: known && isSupportedCountry(known) ? known : undefined,
      extract: false,
    });
    return parsed?.isValid() ? parsed : null;
  };
  // `030/123456` is one number; where a whole number stands before the `/`, a second one or
  // another ending follows, and the two are never joined.
  const slash = written.indexOf('/');
  if (slash > 0 && valid(written.slice(0, slash).trim())) return null;
  return valid(written);
}

/** `+<digits>` when the whole value is one phone number, else null. */
const readPhone = (value: string, country: string | null): string | null =>
  parsePhone(value, country)?.number ?? null;

/**
 * What is written with a number's signs and is none: a date (`2026-12-20`, `20.12.2026`, with or
 * without a time), hours (`08.00-17.00`), a range of amounts (`10.000 - 20.000`).
 */
const NO_NUMBER = [
  /^(?:19|20)\d\d[-./]\d{1,2}[-./]\d{1,2}(?:\s|$)/,
  /^\d{1,2}[-./]\d{1,2}[-./](?:19|20)\d\d(?:\s|$)/,
  /^\d{1,2}\.\d\d\s?-\s?\d{1,2}\.\d\d$/,
  /^[1-9]\d{0,2}(?:[. ]\d{3})+\s?-\s?[1-9]\d{0,2}(?:[. ]\d{3})+$/,
];

/**
 * A phone number under a question nobody can name. The library takes a date or an amount for a
 * national number written without its leading 0 (`2026-12-20` in Sweden), so here a number has to
 * be written as one: with `+` or `00`, or with all digits of its national or international form.
 */
function guessPhone(value: string, country: string | null): string | null {
  const written = value.trim();
  if (NO_NUMBER.some((pattern) => pattern.test(written))) return null;
  const phone = parsePhone(written, country);
  if (!phone) return null;
  const digits = (text: string) => text.replace(/\D/g, '');
  const whole =
    /^(?:\+|00)/.test(written) ||
    [phone.number, phone.formatNational()].some((form) => digits(form) === digits(written));
  return whole ? phone.number : null;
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

  let name = first('fullName', readText);
  if (name === null) {
    const parts = [first('firstName', readText), first('lastName', readText)];
    name = parts.filter((part) => part !== null).join(' ') || null;
  }
  let email = first('email', readEmail);
  let phone = first('phone', (value) => readPhone(value, country));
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
    phone = only((value) => guessPhone(value, country));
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
