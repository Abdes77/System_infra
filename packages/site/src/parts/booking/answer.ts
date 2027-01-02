// What the server says to the part `booking` and reads of it (track TWS2). `@erp/site` exports these.
import { z } from 'zod';

/** The name of a `BookingOpen` in the data of the section: a loader of the server gives it. */
export const BOOKING_OPEN = 'booking.open';
/** Whether bookings are taken now; where they are not, the part says how else to reach the company. */
export interface BookingOpen {
  open: boolean;
}
export const bookingOpenSchema: z.ZodType<BookingOpen> = z.object({ open: z.boolean() });

/** The fields of a sending beside those of the door (`FORM_HIDDEN`). */
export const BOOKING_FIELDS = {
  /** The day from which times are wanted, `YYYY-MM-DD`. */
  from: 'from',
  /** The id of the booking to cancel. */
  booking: 'booking',
} as const;

/** The name of a `BookingAnswer` in the data of its section. */
export const BOOKING_ANSWER = 'booking.answer';

/** What the page says that answers a sending; only the server gives it, and to that person alone. */
export interface BookingAnswer {
  /**
   * `confirm`: the same once more, to be sent with a press on the button. `times`: the free ones.
   * `booked`: the booking this person has. `none`: no free time. `closed`: no bookings are taken.
   * `call_us`: no more times today. `cancelled`, `nothing`: a booking ended, or there was none.
   */
  state: 'confirm' | 'times' | 'booked' | 'none' | 'closed' | 'call_us' | 'cancelled' | 'nothing';
  /** What `confirm` asks about. */
  ask?: 'times' | 'cancel' | undefined;
  /** The business's time zone: every time is shown in it, and it is named. */
  timeZone?: string | undefined;
  slots?: readonly { id: string; startsAt: string; endsAt: string }[] | undefined;
  booking?: { bookingId: string; startsAt: string | null; endsAt: string | null } | undefined;
  /** With `confirm` and `cancel`: the id that was sent. */
  bookingId?: string | undefined;
  ticket?: string | null | undefined;
  /** Where the part stands that was pressed; without it the place of this page. */
  place?: { versionId: string; pageKey: string; sectionId: string } | null | undefined;
}

const at = z.iso.datetime();
export const bookingAnswerSchema: z.ZodType<BookingAnswer> = z.object({
  state: z.enum([
    ...['confirm', 'times', 'booked', 'none'],
    ...['closed', 'call_us', 'cancelled', 'nothing'],
  ] as BookingAnswer['state'][]),
  ask: z.enum(['times', 'cancel']).optional(),
  timeZone: z.string().optional(),
  slots: z.array(z.object({ id: z.string(), startsAt: at, endsAt: at })).optional(),
  booking: z
    .object({ bookingId: z.string(), startsAt: at.nullable(), endsAt: at.nullable() })
    .optional(),
  bookingId: z.string().optional(),
  ticket: z.string().nullish(),
  place: z.object({ versionId: z.string(), pageKey: z.string(), sectionId: z.string() }).nullish(),
});
