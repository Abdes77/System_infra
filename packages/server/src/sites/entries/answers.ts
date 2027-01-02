// What a stranger wrote, as an entry keeps it (track TWS8, autobuild/SPEC.md Q45.803): the person and
// the answers together in the one column `answers`, so that emptying one empties all. Checked here,
// before a statement holds it: PostgreSQL quotes the row in the error of a failed check, and that
// error reaches its log. An error names the field, never its value.
import { normalizeValue } from '@erp/records/model';
import { normalizeEmailKey } from '../../inbox/leads-resolve.ts';

/** One answer. `label` is the words of the document, never of the sender. */
export interface EntryAnswer {
  label: string;
  /** `choice`: the words of the option; `date`: `YYYY-MM-DD`; `yesNo` alone is a boolean. */
  kind: 'message' | 'text' | 'longText' | 'choice' | 'yesNo' | 'date';
  value: string | boolean;
}

export interface EntryPerson {
  name: string;
  email: string | null;
  phone: string | null;
}

/** The column `answers`, until it is emptied. */
export interface StoredAnswers {
  person: EntryPerson;
  items: EntryAnswer[];
}

/**
 * A call that cannot be done: `invalid` (a value of a wrong form; the message names its field alone),
 * `no_entry` (this tenant has none of that id), `wrong_state` (the entry is past that).
 */
export class EntryError extends Error {
  readonly code: 'invalid' | 'no_entry' | 'wrong_state';
  constructor(code: 'invalid' | 'no_entry' | 'wrong_state', message: string) {
    super(message);
    this.name = 'EntryError';
    this.code = code;
  }
}

/** Refuses with the field's name only. */
export function must(holds: boolean, field: string): asserts holds {
  if (!holds) throw new EntryError('invalid', `site entry: ${field} is not valid`);
}

/** The longest values, in characters; the bytes are those of `site_entries_answers_size`. */
export const ENTRY_MAX = {
  name: 200,
  phone: 50,
  label: 500,
  text: 500,
  longText: 20_000,
  items: 50,
  bytes: 65_536,
} as const;

/** What no text of PostgreSQL can hold: U+0000, and half of a surrogate pair. */
const UNSTORABLE = /\0|\p{Surrogate}/u;

/** A text of `min` to `max` characters that can be stored. */
export function textOf(value: unknown, field: string, min: number, max: number): string {
  must(
    typeof value === 'string' &&
      value.length >= min &&
      value.length <= max &&
      !UNSTORABLE.test(value),
    field,
  );
  return value;
}

/** The same on one line and not blank, as a field of a record takes it. */
function oneLine(value: unknown, field: string, max: number): string {
  const text = textOf(value, field, 1, max);
  must(text.trim() !== '' && !/[\r\n]/.test(text), field);
  return text;
}

function personOf(person: EntryPerson): EntryPerson {
  must(typeof person === 'object' && person !== null, 'person');
  const { name, email, phone } = person;
  const address = email === null ? null : oneLine(email, 'person.email', 254);
  must(address === null || normalizeEmailKey(address) !== null, 'person.email');
  return {
    name: oneLine(name, 'person.name', ENTRY_MAX.name),
    email: address,
    phone: phone === null ? null : oneLine(phone, 'person.phone', ENTRY_MAX.phone),
  };
}

const DATE = { id: '', key: 'date', type: 'date' } as const;

/** Whether it is a day written `YYYY-MM-DD`, as a field of a record takes it. */
export const isDay = (value: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) && normalizeValue(DATE, value).ok;

function answerValue(kind: EntryAnswer['kind'], value: unknown, field: string): string | boolean {
  switch (kind) {
    case 'yesNo':
      must(typeof value === 'boolean', field);
      return value;
    case 'date': {
      const day = textOf(value, field, 10, 10);
      must(isDay(day), field);
      return day;
    }
    case 'text':
    case 'choice':
      return textOf(value, field, 0, ENTRY_MAX.text);
    case 'message':
    case 'longText':
      return textOf(value, field, 0, ENTRY_MAX.longText);
    default:
      must(false, `${field.slice(0, -'value'.length)}kind`);
  }
}

/**
 * What the column holds of a person and the answers, checked and with the known members alone, as
 * JSON. Its size is that of the text PostgreSQL makes of it, which has a blank after each `:` and `,`.
 */
export function answersText(person: EntryPerson, answers: readonly EntryAnswer[]): string {
  must(Array.isArray(answers) && answers.length <= ENTRY_MAX.items, 'answers');
  const stored: StoredAnswers = {
    person: personOf(person),
    items: answers.map((answer: EntryAnswer, at) => {
      const field = `answers[${at}]`;
      must(typeof answer === 'object' && answer !== null, field);
      const { label, kind, value } = answer;
      return {
        label: textOf(label, `${field}.label`, 1, ENTRY_MAX.label),
        kind,
        value: answerValue(kind, value, `${field}.value`),
      };
    }),
  };
  const text = JSON.stringify(stored);
  // 8 around the person and the list, 5 in each answer, 1 between two.
  const blanks = 8 + 5 * answers.length + Math.max(0, answers.length - 1);
  must(Buffer.byteLength(text) + blanks <= ENTRY_MAX.bytes, 'answers');
  return text;
}
