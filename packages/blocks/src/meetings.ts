// What the runtime gives the block `meetings` and the booking drawer (TUI17): the types of
// `useMeetings()`. The runtime's half is `packages/runtime/src/data/meetings.ts`. Blocks import no
// API contract, so the types are written out here; `packages/runtime/test/meetings/types.test.ts`
// ties them to the contract of `schedule.*`.
import type { RecordRow } from '@erp/records/model';
import { type BlockDataError, type LoadStatus, useBlockRuntime } from './hooks.ts';

/** A refused or failed call of the meetings, as a screen explains it. */
export interface MeetingRefusal extends BlockDataError {
  /**
   * What a text is chosen by: the code of the first issue (`schedule_slot_unavailable`), else the
   * `reason` (`schedule_slot_taken`), else the error's own code. The server's `message` is English
   * and never shown.
   */
  refusal: string;
  /** Nobody knows whether the call took effect: no answer came, or one that names no cause. */
  noAnswer: boolean;
}

/** One free time; `id` is what a booking takes. Times are ISO 8601 UTC. */
export interface MeetingSlot {
  id: string;
  startsAt: string;
  endsAt: string;
}

/** What a member books. */
export interface MeetingInput {
  slotId: string;
  title: string;
  customer: { name: string; email?: string; phone?: string };
  location?: string;
  notes?: string;
}

/** The booking form as it is kept while the drawer is closed. */
export interface MeetingForm {
  /** The chosen day `YYYY-MM-DD` in the business's zone. */
  day: string | null;
  slotId: string | null;
  title: string;
  name: string;
  email: string;
  phone: string;
  location: string;
  notes: string;
  /** What the form was filled in with, which nobody typed: it is no loss when the page is left. */
  given?: Partial<Omit<MeetingForm, 'day' | 'slotId' | 'given'>>;
}

/**
 * `unknown`: no answer came, also to the two repeats, or a repeat was refused in a way that says
 * nothing of the call before, so it may be booked. Booking the same input again is safe, also when
 * something else was booked meanwhile: it books once.
 */
export type MeetingBookResult =
  | { result: 'booked'; row: RecordRow }
  | { result: 'refused'; error: MeetingRefusal }
  | { result: 'unknown' };

/** The coming meetings the member may see, by start; polled. */
export interface MeetingUpcomingState {
  status: LoadStatus;
  rows: RecordRow[];
  /** The business's zone; null when it could not be read, or is not read yet (`pending`). */
  timeZone: string | null;
  /** The rows are as many as one read gives: later meetings are not among them. */
  atLimit: boolean;
  /** Can stand beside `success`: a failed repeat keeps the rows. */
  error: MeetingRefusal | null;
  refetch(): void;
}

/** One booking. `row` is null for no id, and for a booking that is not there or not readable. */
export interface MeetingBookingState {
  status: LoadStatus;
  row: RecordRow | null;
  timeZone: string | null;
  /** It is being read, also again while a row is there; false while a read waits for a connection. */
  loading: boolean;
  error: MeetingRefusal | null;
  refetch(): void;
}

/** The free times, loaded 31 days at a time from now on. */
export interface MeetingFreeTimesState {
  status: LoadStatus;
  /** The business's zone; null before the first span is there. */
  timeZone: string | null;
  /** Those of every span loaded, in time order. */
  slots: MeetingSlot[];
  error: MeetingRefusal | null;
  /** The last day `YYYY-MM-DD`, in the business's zone, that is loaded; null before. */
  spanEnd: string | null;
  /** The loaded spans end with 180 days without a free time: no further span is asked for. */
  ended: boolean;
  /** A span is being read. */
  loading: boolean;
  /** Loads the spans up to the end of the month of `isoDay` (`YYYY-MM-DD`); only while open. */
  showMonth(isoDay: string): void;
  /**
   * The first free time: of those loaded, else further spans are read until one has a time (none
   * is read while closed). Null when there is none (`ended`) or a read failed (`error`).
   */
  findNext(): Promise<MeetingSlot | null>;
  /** Drops every span and reads again from the first. */
  reread(): Promise<void>;
}

export interface MeetingsAccess {
  /** The IANA time zone of the member's browser; `UTC` when the browser names none. */
  readonly timeZoneOfMember: string;
  /**
   * The member may change the configuration. It only chooses a sentence or a link; the server
   * decides every right.
   */
  readonly mayCustomize: boolean;
  useUpcoming(): MeetingUpcomingState;
  useBooking(bookingId: string | null): MeetingBookingState;
  /** Read only while `open`. */
  useFreeTimes(open: boolean): MeetingFreeTimesState;
  /**
   * The form of `key` (a lead's id, or `'page'`): kept in memory, never in the browser's storage.
   * `clear` empties it after a booking.
   */
  useForm(
    key: string,
  ): [form: MeetingForm, patch: (patch: Partial<MeetingForm>) => void, clear: () => void];
  /**
   * Books once and never rejects: the same input again after no answer books the same meeting, or
   * a new one when that was cancelled since. After
   * `schedule_slot_taken`, `schedule_slot_unavailable` and `schedule_day_full` the free times are
   * read again before it answers.
   */
  book(input: MeetingInput): Promise<MeetingBookResult>;
  /** The booking as it is after the cancel; rejects with a `MeetingRefusal`. */
  cancel(bookingId: string): Promise<RecordRow>;
}

/** The meetings, or null without the feature `schedule.core` or a client that calls it. */
export function useMeetings(): MeetingsAccess | null {
  return useBlockRuntime('useMeetings').meetings ?? null;
}
