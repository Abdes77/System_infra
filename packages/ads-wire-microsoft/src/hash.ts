// E-mail addresses and telephone numbers of customers. They leave only as a hash, and what Microsoft
// writes back about them is cut out of its texts. The preparation follows Microsoft's guide on website
// events (research document, "Open: e-mail normalisation"); no page confirms it for this operation.
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { base64 } from './media.ts';

const sha256Hex = (text: string) => bytesToHex(sha256(utf8ToBytes(text)));
const hashOf = (text: string | null) => (text === null ? null : sha256Hex(text));

/** The address as it is hashed; null when it is none. Two addresses may give the same text. */
function preparedEmail(text: string): string | null {
  const [local = '', domain = '', ...more] = text.trim().split('@');
  if (domain === '' || more.length > 0 || /\s/.test(local + domain)) return null;
  const name = local.replace(/\+.*$/s, '').replaceAll('.', '');
  return name === '' ? null : `${name}@${domain}`.toLowerCase();
}

/** E.164; null when the text is no valid number or has no country code: that is never guessed. */
function preparedPhone(text: string): string | null {
  const number = parsePhoneNumberFromString(text);
  return number?.isValid() ? number.number : null;
}

/** SHA-256 in 64 lower-case hex characters; null for what cannot be read as an address. */
export const hashedEmail = (text: string): string | null => hashOf(preparedEmail(text));

/** The same of the number in E.164, with its plus sign. */
export const hashedPhone = (text: string): string | null => hashOf(preparedPhone(text));

// ---------- cutting the values out of a text ----------

export interface PersonalValues {
  email: string | null;
  phone: string | null;
}

/** A shorter value is cut out only where it stands alone: "no" is a part of many words. */
const SHORT = 6;
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
/** `errors.ts` takes these out of every text of Microsoft's. */
const CONTROL = /[\p{Cc}\u2028\u2029]/gu;

/** Lower case, each character in its place: one that would become longer stays as it is. */
const fold = (text: string) =>
  text.replace(/[^a-z]/g, (character) => {
    const lower = character.toLowerCase();
    return lower.length === 1 ? lower : character;
  });

/** A value as it can stand in an answer: as it is, URL-encoded and in base64. */
function spellings(value: string): string[] {
  // Half of a pair is no character, and `encodeURIComponent` would throw.
  const whole = value.replace(/\p{Cs}/gu, '\ufffd');
  const address = encodeURIComponent(whole);
  const packed = base64(utf8ToBytes(whole));
  const bare = packed.replace(/=+$/, '');
  const inAddress = bare.replaceAll('+', '-').replaceAll('/', '_');
  return [
    value.replace(CONTROL, ''),
    address,
    address.replaceAll('%20', '+'),
    ...[packed, bare, inAddress],
  ];
}

/** Every form of the values in lower case, the longest first. */
function formsOf(values: readonly PersonalValues[]): string[] {
  const forms = new Set<string>();
  for (const { email, phone } of values) {
    const plain: (string | null)[] = [];
    if (email !== null) {
      for (const text of [email, email.trim()]) plain.push(text, text.toLowerCase());
      plain.push(preparedEmail(email));
      forms.add(hashedEmail(email) ?? '');
    }
    if (phone !== null) {
      const number = parsePhoneNumberFromString(phone);
      plain.push(phone, phone.trim(), phone.replace(/[^0-9]/g, ''));
      if (number) plain.push(number.number, number.number.slice(1), number.nationalNumber);
      forms.add(hashedPhone(phone) ?? '');
    }
    for (const value of plain) {
      if (value !== null) for (const spelling of spellings(value)) forms.add(fold(spelling));
    }
  }
  return [...forms].filter((form) => form.trim() !== '').sort((a, b) => b.length - a.length);
}

/** Where a form stands in a folded text, else -1. */
function placeOf(form: string, text: string): number {
  let at = text.indexOf(form);
  if (form.length >= SHORT) return at;
  const isPart = (character = '') => LETTER_OR_DIGIT.test(character);
  while (at >= 0 && (isPart(text[at - 1]) || isPart(text[at + form.length]))) {
    at = text.indexOf(form, at + 1);
  }
  return at;
}

/** How much of a form stands at the end of a folded text that was cut there. */
function startAtEnd(form: string, text: string): number {
  const last = text.at(-1);
  // The last character first: thousands of forms are tried, each at every length.
  for (let length = Math.min(form.length, text.length); length > 0; length -= 1) {
    if (form[length - 1] === last && text.endsWith(form.slice(0, length))) return length;
  }
  return 0;
}

/**
 * Cuts the values and their hashes out of a text of Microsoft's. `max`: the length at which the text
 * was cut, so that no beginning of a value is left at its end.
 */
export function valueCutter(
  values: readonly PersonalValues[],
): (text: string, max: number) => string {
  const forms = formsOf(values);
  return (text, max) => {
    let kept = text;
    let folded = fold(text);
    const cut = (from: number, to: number) => {
      kept = kept.slice(0, from) + kept.slice(to);
      folded = folded.slice(0, from) + folded.slice(to);
    };
    // One character less where half of a pair was taken off too.
    if (text.length >= max - 1) {
      const length = forms.reduce((most, form) => Math.max(most, startAtEnd(form, folded)), 0);
      cut(folded.length - length, folded.length);
    }
    // What is left can close up to a value again, so it goes on until nothing is found.
    for (let before = -1; before !== kept.length; ) {
      before = kept.length;
      for (const form of forms) {
        for (let at = placeOf(form, folded); at >= 0; at = placeOf(form, folded)) {
          cut(at, at + form.length);
        }
      }
    }
    return kept;
  };
}
