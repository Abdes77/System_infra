// Pure rules of the booking drawer (TUI17): the free days and the times of a day, what is sent for
// a form, what is missing in it, and at which field a refusal stands. No React and no reading of
// the machine's time zone: a day of a time is its day in the business's zone.
import { type KeyedType, REQUIRED_FIELD_KEYS } from '../inbox/keyed-type.ts';
import type { MeetingForm, MeetingInput, MeetingSlot } from '../meetings.ts';
import { dayInZone } from './zones.ts';

export type BookingField = 'title' | 'name' | 'email' | 'phone' | 'location' | 'notes';
export type BookingTextPatch = Partial<Pick<MeetingForm, BookingField>>;
/** The refusal codes that stand at a field, and at the times. */
export type BookingErrors = Partial<Record<BookingField | 'time', string>>;
/** What a lead gives a form nobody typed in yet. */
export type BookingInitial = Partial<Pick<MeetingForm, 'title' | 'name' | 'email' | 'phone'>>;

const FIELDS: readonly BookingField[] = ['title', 'name', 'email', 'phone', 'location', 'notes'];

/** The paths of an issue the API names itself; the record store names field ids instead. */
const INPUT_PATHS: Readonly<Record<string, BookingField | 'time'>> = {
  slotId: 'time',
  title: 'title',
  'customer.name': 'name',
  'customer.email': 'email',
  'customer.phone': 'phone',
  location: 'location',
  notes: 'notes',
};
/** The field keys of `schedule_booking` behind the form's fields. */
export const FIELD_KEYS = {
  title: 'title',
  name: 'customer_name',
  email: 'customer_email',
  phone: 'customer_phone',
  location: 'location',
  notes: 'notes',
} as const satisfies Readonly<Record<BookingField, string>>;

/** The fields a booking can do without: shown only to a member who may write them. */
export const OPTIONAL_FIELDS = ['email', 'phone', 'location', 'notes'] as const;

/** After one of these the chosen time is not free: it is chosen again, everything typed stays. */
export const TIME_REFUSALS: ReadonlySet<string> = new Set([
  'schedule_slot_taken',
  'schedule_slot_unavailable',
  'schedule_day_full',
]);
const NOT_SET_UP: ReadonlySet<string> = new Set(['schedule_not_bound', 'schedule_binding_stale']);
export const isNotSetUp = (refusal: string | undefined): boolean => NOT_SET_UP.has(refusal ?? '');

// ---------- rights ----------

/** Whether the member may write the field: the server drops the others without a word. */
export const mayWrite = (type: KeyedType, key: string): boolean =>
  type.type.fields.find((f) => f.key === key)?.readonly === false;

/**
 * Whether a booking of this member can be accepted: the create right, and the fields every booking
 * has. Without one of these the server refuses each booking (`schedule/book.ts`, `savedAsHeld`).
 */
export const mayBookWith = (type: KeyedType): boolean =>
  type.type.access.create.allow &&
  REQUIRED_FIELD_KEYS.schedule_booking.every((key) => mayWrite(type, key));

// ---------- days ----------

/** The days `YYYY-MM-DD`, in the zone, that have a free time. */
export function freeDays(slots: readonly MeetingSlot[], zone: string): ReadonlySet<string> {
  return new Set(slots.map((slot) => dayInZone(slot.startsAt, zone)));
}

export function slotsOfDay(
  slots: readonly MeetingSlot[],
  zone: string,
  day: string | null,
): MeetingSlot[] {
  if (!day) return [];
  return slots.filter((slot) => dayInZone(slot.startsAt, zone) === day);
}

/** The month `YYYY-MM` of a day. */
export const monthOf = (day: string): string => day.slice(0, 7);

/** The date picker's `Date` of a day: noon of the machine's zone, which no clock change moves. */
export function dateOfDay(day: string): Date {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  return new Date(year, month - 1, date, 12);
}

export function dayOfDate(date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

// ---------- the form ----------

/** The patch that fills a form nobody typed in yet; null when somebody did, or there is nothing. */
export function prefill(
  form: MeetingForm,
  initial: BookingInitial | undefined,
): BookingTextPatch | null {
  if (!initial || FIELDS.some((field) => form[field] !== '')) return null;
  const { title, name, email, phone } = initial;
  const patch: BookingTextPatch = {
    ...(title ? { title } : {}),
    ...(name ? { name } : {}),
    ...(email ? { email } : {}),
    ...(phone ? { phone } : {}),
  };
  return Object.keys(patch).length > 0 ? patch : null;
}

/** What is sent for the form, without surrounding space and empty fields; null with no time. */
export function bookingInput(form: MeetingForm): MeetingInput | null {
  if (!form.slotId) return null;
  const email = form.email.trim();
  const phone = form.phone.trim();
  const location = form.location.trim();
  const notes = form.notes.trim();
  return {
    slotId: form.slotId,
    title: form.title.trim(),
    customer: {
      name: form.name.trim(),
      ...(email ? { email } : {}),
      ...(phone ? { phone } : {}),
    },
    ...(location ? { location } : {}),
    ...(notes ? { notes } : {}),
  };
}

/** Both built by `bookingInput`, so their members stand in one order. */
export const sameInput = (a: MeetingInput, b: MeetingInput): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/** What stops a booking before it is sent: no time that is free, no title, no customer name. */
export function missingIn(form: MeetingForm, chosen: MeetingSlot | undefined): BookingErrors {
  return {
    ...(chosen ? {} : { time: 'required' }),
    ...(form.title.trim() ? {} : { title: 'required' }),
    ...(form.name.trim() ? {} : { name: 'required' }),
  };
}

/**
 * Where the issues of a refusal stand. `fieldId` gives the id of a field key of the booking type.
 * `rest` is true when an issue is about something the form does not show (or there is none): its
 * sentence then stands above the buttons.
 */
export function errorsOf(
  issues: readonly { path: string; code: string }[] | undefined,
  fieldId: (key: string) => string | undefined,
): { errors: BookingErrors; rest: boolean } {
  const byId = new Map<string, BookingField | 'time'>(
    FIELDS.flatMap((field) => {
      const id = fieldId(FIELD_KEYS[field]);
      return id === undefined ? [] : [[id, field] as const];
    }),
  );
  const errors: BookingErrors = {};
  let rest = !issues || issues.length === 0;
  for (const { path, code } of issues ?? []) {
    const at = byId.get(path) ?? (Object.hasOwn(INPUT_PATHS, path) ? INPUT_PATHS[path] : undefined);
    if (at) errors[at] ??= code;
    else rest = true;
  }
  return { errors, rest };
}
