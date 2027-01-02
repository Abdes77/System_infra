// What a person typed to book a time on a website, judged (track TWS2): name, e-mail and phone by the
// rules of every form (../entries/fields.ts), the note as its message with a smaller number, and the time.
// An error is the name of a field and a code, never a word of what was typed.
import { parseSlotId, slotIdOf } from '@erp/scheduling';
import {
  BOOKING_FIELDS,
  BOOKING_NOTE_MAX,
  type BookingFieldError,
  type BookingValues,
  isBlank,
} from '@erp/site';
import type { FormValues } from '../door/index.ts';
import type { EntryAnswer, EntryPerson } from '../entries/answers.ts';
import { readFields, typedValues } from '../entries/fields.ts';

/** A booking has the fields of a form with a message, which is its note. */
const SHAPE = { message: true } as const;
/**
 * In the place of what is no time at all: a time that is never offered to anybody, so that a malformed
 * one goes the same way as one nobody knows, and no word of the sender stands where a time is kept.
 */
const NO_SLOT = slotIdOf(new Date(0));

const sentAs = (body: FormValues, name: string): readonly string[] =>
  (Object.hasOwn(body, name) && body[name]) || [];

/** The fields as typed, one text each, for the page that shows them again. */
export function typedBooking(body: FormValues): BookingValues {
  const { name, email, phone, message } = typedValues(SHAPE, {
    ...body,
    message: sentAs(body, BOOKING_FIELDS.note),
  });
  return { slot: sentAs(body, BOOKING_FIELDS.slot)[0], name, email, phone, note: message };
}

export type ReadBooking =
  | { ok: true; slotId: string; person: EntryPerson; answers: EntryAnswer[]; note: string | null }
  /** At most one error a field, in the order of the fields. */
  | { ok: false; errors: BookingFieldError[] };

/** The id of a time as the schedule writes it, or the one that is never offered. */
function slotOf(typed: string): string {
  const start = parseSlotId(typed);
  return start !== null && slotIdOf(start) === typed ? typed : NO_SLOT;
}

/** Judges what `typedBooking` gave. */
export function readBooking({ slot, note, ...person }: BookingValues): ReadBooking {
  const typed = Object.entries({ ...person, message: note });
  const read = readFields(
    SHAPE,
    Object.fromEntries(typed.filter((field): field is [string, string] => field[1] !== undefined)),
  );
  const errors: BookingFieldError[] = read.ok
    ? []
    : read.errors.map(({ field, code }) => ({
        field: field === 'message' ? 'note' : (field as BookingFieldError['field']),
        code,
      }));
  const noSlot = slot === undefined || isBlank(slot);
  if (noSlot) errors.unshift({ field: 'slot', code: 'required' });
  if (
    note !== undefined &&
    !isBlank(note) &&
    note.length > BOOKING_NOTE_MAX &&
    !errors.some(({ field }) => field === 'note')
  ) {
    errors.push({ field: 'note', code: 'too_long' });
  }
  if (!read.ok || noSlot || errors.length > 0) return { ok: false, errors };
  const said = read.answers.find(({ kind }) => kind === 'message')?.value;
  return {
    ok: true,
    slotId: slotOf(slot),
    person: read.person,
    answers: read.answers,
    note: typeof said === 'string' ? said : null,
  };
}
