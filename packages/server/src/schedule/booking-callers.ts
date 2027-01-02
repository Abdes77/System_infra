// Booking for a caller (step TSCH2S05a2; autobuild/SPEC.md Q37.55, Q37.58): offer times, book an
// offered one and cancel, for an inbox lead, a website visitor or a signed-in user. The inbox AI
// (TSCH2S05b), the website (TWS2) and the assistant (part 46) call it; it knows none of them.
//
// - Who calls comes from the server, never from an input: a lead's ids from the server's own
//   claim, a visitor from a token of which only the hash is kept, a user from their own actor. The
//   tenant is `caller.db`'s.
// - A lead and a visitor act through the schedule's system store (`scheduleRecords`) and hold one
//   future booking; a user acts only through their own store and actor, so never gets more than
//   their own rights.
// - A lead that was merged into another while its call ran books nothing (`gone`, asked under the
//   booking lock): its bookings are the other lead's by then, and so is the next call.
// - Only a slot offered to that same caller (offers.ts) and free at that moment is booked; a lead
//   or visitor cancels only the bookings the system made for them (`callerBookings`), and the one they
//   name when they have several (after a merge of two leads): none is cancelled for the other's sake.
// - A lead only a website chat knows (`visitor`, TINB4S08f) is booked for when a name and an email
//   address or phone number were given, and within the limits of holds.ts (`visitorLimit`): so many a
//   day for all of them, and one ahead per address or number. Past them a person has to confirm.
// - A refusal is an answer (`refused` and a code), the same for "unknown" and "not yours". What
//   the record store refuses is thrown unchanged. No answer, audit row, event or error holds a
//   token, its hash, a lead's id or a caller's key.
//
// Ported from https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1, packages/scheduling/src/server/bookings.ts: the rules of
// `offerTimes` (the preference read on the local clock of each slot, the label), `book` (the same
// slot again is the same booking) and `cancel`. Changes: callers instead of conversations; the
// slot must have been offered to the caller; the search, the booking and the cancel are slots.ts
// and book.ts; a second booking is refused, not a move; codes instead of text for a model; no
// Calendly link, lead gate or change cutoff.
import { createHash } from 'node:crypto';
import { type Actor, ForbiddenError, type TenantDb, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { ConflictError, type RecordRow, type RecordStore } from '@erp/records';
import {
  localMoment,
  meetingLabel,
  minutesOf,
  parsePreference,
  parseSlotId,
  pickOffers,
  type Slot,
  slotIdOf,
  weekdayOf,
} from '@erp/scheduling';
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { z } from 'zod';
import { isRecordsFull } from '../limits/record-room.ts';
import { isPortalToken, newPortalToken, portalTokenHash } from '../portal/session.ts';
import { readScheduleBinding, type ScheduleBindings } from './binding.ts';
import {
  type BookingCustomer,
  bookSlot,
  callerBookings,
  cancelBooking,
  holdOfCommand,
  ScheduleSlotTakenError,
} from './book.ts';
import { readCalendarBusy } from './calendars/busy.ts';
import { type HoldCaller, visitorLimit } from './holds.ts';
import { isOffered, keepOffers, type OfferCaller } from './offers.ts';
import { ScheduleBindingError, scheduleRecords } from './records.ts';
import { readScheduleSettings, type ScheduleSettings } from './settings.ts';
import { BUSY_STATUSES, bookingSpan, type ScheduleSlot, scheduleSlots } from './slots.ts';

export type BookingCaller =
  | {
      kind: 'inbox_lead';
      db: TenantDb;
      features: readonly string[];
      leadId: string;
      conversationId: string;
      /** Whether the lead is part of another by now (`HoldCaller.gone`): the inbox knows. */
      gone: NonNullable<HoldCaller['gone']>;
      /**
       * Nothing but a website chat says who the lead is (no proven identity): a booking needs a name and
       * a contact detail, and has the limits of `visitorLimit`.
       */
      visitor?: boolean;
    }
  | {
      kind: 'website_visitor';
      db: TenantDb;
      features: readonly string[];
      visitorToken: string;
      /**
       * For `bookOffered`: the server's own id of what is being booked (an entry of the website), never
       * one a visitor sent. The same command finds the booking it made, whatever its time is by then,
       * and makes no second one, also when that booking was cancelled since.
       */
      command?: string;
    }
  | {
      kind: 'user';
      db: TenantDb;
      features: readonly string[];
      store: RecordStore;
      actor: Actor;
    };

export type BookingRefusal =
  | 'schedule_unavailable'
  | 'schedule_no_times'
  | 'schedule_slot_not_offered'
  | 'schedule_slot_taken'
  | 'schedule_slot_unavailable'
  | 'schedule_day_full'
  | 'schedule_caller_booked'
  | 'schedule_several_bookings'
  /** A website visitor gave no name, or neither an email address nor a phone number. */
  | 'schedule_contact_missing'
  /** The AI books nothing more for such a visitor now: a person has to confirm the time. */
  | 'schedule_visitor_limit'
  | 'schedule_nothing_to_cancel';

/** One of the caller's own bookings; the times are null when the caller may not read them. */
export interface CallerBooking {
  bookingId: string;
  startsAt: string | null;
  endsAt: string | null;
  /** The start in the business's time zone, for example "Tuesday, March 4 at 9:00 AM". */
  label: string | null;
}
export interface Refused {
  status: 'refused';
  code: BookingRefusal;
  /** With `schedule_caller_booked`: the booking the caller has, when its record can be read. */
  booking?: CallerBooking;
  /** Beside `booking`: the caller's other live bookings, when a merge left them more than one. */
  others?: CallerBooking[];
  /** For a caller with a `command`: the id of the booking that command made, cancelled since. */
  cancelledId?: string;
}

export interface OfferTimesInput {
  /** How many times to offer, 1 to 50. */
  count: number;
  /** The customer's words ("Tuesday after 3"), read in the business's time zone. */
  preference?: string;
  from?: Date;
  days?: number;
}
export interface Offered {
  status: 'offered';
  timeZone: string;
  matchedPreference: boolean;
  /** For a website visitor: the AI would book none of them now (`visitorLimit`), a person confirms. */
  teamConfirms?: true;
  slots: { id: string; label: string; startsAt: string; endsAt: string }[];
}

export interface BookOfferedInput {
  slotId: string;
  customer: BookingCustomer;
  title: string;
  location?: string;
  notes?: string;
  /** For a user only: the same id again answers the first booking. Ignored for the others. */
  commandId?: string;
}
export interface Booked {
  status: 'booked';
  /** The caller had this booking already; nothing was written. */
  repeated: boolean;
  booking: CallerBooking;
}
export interface Cancelled {
  status: 'cancelled';
  bookings: CallerBooking[];
}
export interface Live {
  status: 'live';
  /** The caller's next live future booking (more than one only after a merge); null without one. */
  booking: CallerBooking | null;
  /** Their other live future bookings, by start; absent without any. */
  others?: CallerBooking[];
}

const SCHEDULE_FEATURE = 'schedule.core';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SYSTEM: Actor = { userId: null, staffId: null, requestId: 'schedule' };

// ---------- inputs ----------

/** The most local days `offerTimes` looks at with `days`, as the procedure `schedule.slots`. */
const OFFER_DAYS_MAX = 31;
/** The times `from` may name: what is outside has no local date to search. */
const FROM_MIN = new Date(0);
const FROM_MAX = new Date('9000-01-01T00:00:00Z');

/** Text the database can store: a visitor's text comes from the open internet. */
const text = (max: number, min = 0) =>
  z
    .string()
    .min(min)
    .max(max)
    .refine((v) => !v.includes('\0') && !/\p{Surrogate}/u.test(v), 'invalid_format');

const OfferInput = z.object({
  count: z.number().int().min(1).max(50),
  preference: z.string().max(200).optional(),
  from: z.date().min(FROM_MIN).max(FROM_MAX).optional(),
  days: z.number().int().min(1).max(OFFER_DAYS_MAX).optional(),
});
const BookInput = z.object({
  slotId: z.string().max(100),
  customer: z.object({
    name: text(200, 1),
    email: text(320).optional(),
    phone: text(40).optional(),
  }),
  title: text(200, 1),
  location: text(300).optional(),
  notes: text(2000).optional(),
});
const CancelInput = z.object({ bookingId: z.string().max(100).optional() });
const CommandId = z.object({ commandId: z.string().regex(UUID).optional() });

/** The input as `schema` reads it, other keys dropped; `ValidationError` with paths and codes. */
function checked<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (parsed.success) return parsed.data;
  throw new ValidationError(
    parsed.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      code: issue.code === 'custom' ? issue.message : issue.code,
    })),
  );
}

/** What is no part of an address as people type or paste one ("<a@b.com>," or "mailto:a@b.com"). */
const EMAIL = /^([^\s@<>()[\]\\,;:"]+)@([\p{L}\p{M}\p{N}.-]+\.[\p{L}\p{M}\p{N}-]+)$/u;
const AROUND_EMAIL = /^[<("'[]+|[>)"'\].,;:]+$/g;
/** What follows a phone number and is no part of it ("ext. 5"). */
const EXTENSION = /(?:ext|x|#|;|,).*$/i;

/** A contact detail of a website visitor: as the booking's record takes it, and what tells it apart. */
export interface Detail {
  value: string;
  same: string;
}

/** What a visitor typed without what cannot be seen: another form of a letter, a mark of no width. */
const written = (value: string): string =>
  value
    .normalize('NFKC')
    .replace(/\p{Cf}/gu, '')
    .trim();

/** An email address, and the mailbox without what does not make it another one; null when it is none. */
export function emailDetail(typed: string): Detail | null {
  const bare = (text: string) => text.replace(AROUND_EMAIL, '').trim();
  const value = bare(bare(written(typed).toLowerCase()).replace(/^mailto:\s*/, ''));
  const [, local = '', domain = ''] = EMAIL.exec(value) ?? [];
  if (domain === '' || value.length > 254) return null;
  const plain = local.replace(/(?!^)\+.*$/, '');
  const google = domain === 'gmail.com' || domain === 'googlemail.com';
  return { value, same: google ? `${plain.replaceAll('.', '')}@gmail.com` : `${plain}@${domain}` };
}

/**
 * A phone number, and its last eight digits, which are the same however it is written: with the country
 * code, with a zero or with neither. Two numbers may share them; the second visitor waits for a person.
 */
export function phoneDetail(typed: string): Detail | null {
  const text = written(typed).replace(/^00/, '+');
  // The country only says how to read a number written without one, not whose it is.
  const parsed = parsePhoneNumberFromString(text, 'US');
  const digits = text.replace(EXTENSION, '').replace(/\D/g, '');
  const national = parsed?.nationalNumber ?? digits;
  if (national.length < 7 || digits.length < 7 || digits.length > 15) return null;
  return { value: text.startsWith('+') ? `+${digits}` : digits, same: national.slice(-8) };
}

/** What is booked for a website visitor: their contact details, and the keys of them. */
interface VisitorDetails extends Pick<BookingCustomer, 'email' | 'phone'> {
  /** For `HoldCaller.visitorKeys`: hashes, so that a hold holds no address or number. */
  keys: string[];
}

/** The contact details among what the visitor gave; null without a name, or without any detail. */
function visitorDetails(tenantId: string, given: BookingCustomer): VisitorDetails | null {
  const email = given.email === undefined ? null : emailDetail(given.email);
  const phone = given.phone === undefined ? null : phoneDetail(given.phone);
  if (given.name.trim() === '' || (email === null && phone === null)) return null;
  const keyOf = (kind: string, detail: Detail | null) =>
    detail === null
      ? []
      : [createHash('sha256').update(`${tenantId}\0${kind}\0${detail.same}`).digest('hex')];
  return {
    keys: [...keyOf('email', email), ...keyOf('phone', phone)],
    ...(email === null ? {} : { email: email.value }),
    ...(phone === null ? {} : { phone: phone.value }),
  };
}

// ---------- the caller ----------

/** A caller whose proof was checked. */
interface Proof {
  offers: OfferCaller;
  /** For whom the system books; null when a user books for themselves. */
  holder: HoldCaller | null;
}

/** Checks the caller's proof; `ForbiddenError`, which names nothing, otherwise. */
function proofOf(caller: BookingCaller): Proof {
  const id = (value: unknown): string => {
    if (typeof value === 'string' && UUID.test(value)) return value;
    throw new ForbiddenError();
  };
  switch (caller.kind) {
    case 'inbox_lead': {
      const key = id(caller.leadId);
      return {
        offers: { kind: 'inbox_lead', key: id(caller.conversationId) },
        holder: { kind: 'inbox_lead', key, gone: caller.gone },
      };
    }
    case 'website_visitor': {
      if (!isPortalToken(caller.visitorToken)) throw new ForbiddenError();
      const key = portalTokenHash(caller.visitorToken);
      return {
        offers: { kind: 'website_visitor', key },
        holder: { kind: 'website_visitor', key },
      };
    }
    case 'user':
      return { offers: { kind: 'user', key: id(caller.actor?.userId) }, holder: null };
    default:
      throw new ForbiddenError();
  }
}

/** Whether nothing but a website chat says who the caller is. */
const isVisitor = (caller: BookingCaller): boolean =>
  caller.kind === 'inbox_lead' && caller.visitor === true;

/** What a call works with: the caller's own reach, nothing wider. */
interface Reach extends Proof {
  db: TenantDb;
  store: RecordStore;
  bindings: ScheduleBindings;
  actor: Actor;
  settings: ScheduleSettings;
}

/** The caller's reach; null when the tenant has no usable schedule. */
async function reachOf(caller: BookingCaller): Promise<Reach | null> {
  const proof = proofOf(caller);
  const { db } = caller;
  if (!caller.features.includes(SCHEDULE_FEATURE)) return null;
  // The one place that chooses a store: a user's own, the system's for the other two.
  if (caller.kind === 'user') {
    const { bindings } = await readScheduleBinding(db);
    if (bindings === null) return null;
    const settings = await readScheduleSettings(db);
    return { ...proof, db, store: caller.store, actor: caller.actor, bindings, settings };
  }
  try {
    const { store, bindings } = await scheduleRecords(db.tenantId);
    return {
      ...proof,
      db,
      store,
      bindings,
      actor: SYSTEM,
      settings: await readScheduleSettings(db),
    };
  } catch (error) {
    if (error instanceof ScheduleBindingError) return null;
    throw error;
  }
}

// ---------- answers ----------

const refused = (
  code: BookingRefusal,
  [booking, ...others]: readonly CallerBooking[] = [],
): Refused => ({
  status: 'refused',
  code,
  ...(booking ? { booking } : {}),
  ...(others.length > 0 ? { others } : {}),
});

/** What an answered booking is read with. */
type Reading = Pick<Reach, 'bindings' | 'settings'>;

function labelOf(reach: Reading, start: Date): string {
  const { timeZone } = reach.settings.rules;
  return meetingLabel({
    start,
    arrivalWindowMinutes: null,
    timeZone,
    businessTimeZone: timeZone,
  });
}

function bookingOf(reach: Reading, record: RecordRow): CallerBooking {
  const span = bookingSpan(record, reach.bindings);
  return {
    bookingId: record.id,
    startsAt: span?.start.toISOString() ?? null,
    endsAt: span?.end.toISOString() ?? null,
    label: span ? labelOf(reach, span.start) : null,
  };
}

const isCancelled = (reach: Reach, record: RecordRow): boolean =>
  record.values[reach.bindings.schedule_booking.fields.status] === 'cancelled';

/**
 * The live future bookings the system made for a lead or a visitor, as `callerBookings` decides it
 * for every function here: by the record, never by its hold. None for a user.
 */
async function ownBookings(reach: Reach, now: Date): Promise<RecordRow[]> {
  const { db, store, bindings, holder } = reach;
  return holder === null ? [] : callerBookings({ db, store, bindings, caller: holder, now });
}

// ---------- offer ----------

/** A free time with its local moment, as `pickOffers` reads it. */
function slotAt(slot: ScheduleSlot, timeZone: string): Slot {
  const { date, time } = localMoment(new Date(slot.startsAt), timeZone);
  return {
    id: slot.id,
    start: slot.startsAt,
    end: slot.endsAt,
    date,
    weekday: weekdayOf(date),
    minutes: minutesOf(time),
  };
}

/**
 * Offers up to `count` free times, those of the preference first choice, and keeps them as
 * offered to the caller. A lead or visitor with a live future booking gets that booking instead
 * (`schedule_caller_booked`).
 */
export async function offerTimes(
  caller: BookingCaller,
  input: OfferTimesInput,
  now: Date,
): Promise<Offered | Refused> {
  const reach = await reachOf(caller);
  if (reach === null) return refused('schedule_unavailable');
  const { count, preference, from, days } = checked(OfferInput, input);
  const { db, store, bindings, settings } = reach;
  const own = await ownBookings(reach, now);
  if (own.length > 0) {
    return refused(
      'schedule_caller_booked',
      own.map((record) => bookingOf(reach, record)),
    );
  }

  const { timeZone } = settings.rules;
  const free = await scheduleSlots({
    store,
    bindings,
    settings,
    now,
    calendarBusy: await readCalendarBusy(db, caller.features, now),
    ...(from !== undefined ? { from } : {}),
    ...(days !== undefined ? { days } : {}),
  });
  if (free.length === 0) return refused('schedule_no_times');
  const { offers, matchedPreference } = pickOffers(
    free.map((slot) => slotAt(slot, timeZone)),
    {
      count,
      spread: true,
      preference: parsePreference(preference ?? '', localMoment(now, timeZone).date),
    },
  );
  await keepOffers(
    db,
    reach.actor,
    reach.offers,
    offers.map((slot) => slot.id),
    now,
  );
  const teamConfirms = isVisitor(caller) && (await db.read((tx) => visitorLimit(tx, [])));
  return {
    status: 'offered',
    timeZone,
    matchedPreference,
    ...(teamConfirms ? { teamConfirms } : {}),
    slots: offers.map((slot) => ({
      id: slot.id,
      label: labelOf(reach, new Date(slot.start)),
      startsAt: slot.start,
      endsAt: slot.end,
    })),
  };
}

// ---------- book ----------

const BOOK_REFUSALS: readonly string[] = [
  'schedule_slot_unavailable',
  'schedule_day_full',
  'schedule_caller_booked',
  'schedule_visitor_limit',
] satisfies BookingRefusal[];

/** The code of a refusal of `bookSlot`; null for the store's refusals and every other error. */
function refusalOf(error: unknown): BookingRefusal | null {
  if (error instanceof ScheduleSlotTakenError) return error.reason;
  if (error instanceof ScheduleBindingError) return 'schedule_unavailable';
  // How many records a company keeps is nothing a lead, a visitor or the assistant learns.
  if (isRecordsFull(error)) return 'schedule_unavailable';
  if (!(error instanceof ValidationError)) return null;
  const [issue] = error.issues;
  if (issue?.path === 'slotId' && issue.code === 'schedule_caller_gone') {
    return 'schedule_unavailable';
  }
  return issue?.path === 'slotId' && BOOK_REFUSALS.includes(issue.code)
    ? (issue.code as BookingRefusal)
    : null;
}

/** Between two looks for the record of a booking being written, and the most looks. */
const LOOK_AGAIN_MS = 50;
const LOOKS = 100;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The caller's bookings after `bookSlot` refused. A call of the same caller for the same slot may
 * have taken the lock first and not have written its record yet: that record is waited for, no
 * transaction open. A hold older than 30 seconds stopped half way (the sweep ends it) and is not.
 */
async function ownBookingsAfter(reach: Reach, start: Date, now: Date): Promise<RecordRow[]> {
  const { db, holder } = reach;
  if (holder === null) return [];
  for (let look = 1; ; look += 1) {
    // First the hold, then the records: a hold no longer `held` has its record.
    const writing = await db.read((tx) =>
      tx.query(
        `select 1 from tenant.schedule_holds
          where tenant_id = $1::uuid and state = 'held' and caller_kind = $2 and caller_key = $3
            and starts_at = $4::timestamptz and updated_at > now() - interval '30 seconds'`,
        [tx.tenantId, holder.kind, holder.key, start.toISOString()],
      ),
    );
    const own = await ownBookings(reach, now);
    if (own.length > 0 || writing.length === 0 || look === LOOKS) return own;
    await sleep(LOOK_AGAIN_MS);
  }
}

/** The answer of a caller who has a booking: that one when it is on `slotId`, else a refusal. */
function answerOf(
  reach: Reach,
  own: readonly RecordRow[],
  slotId: string,
): Booked | Refused | null {
  const same = own.find((record) => {
    const span = bookingSpan(record, reach.bindings);
    return span !== null && slotIdOf(span.start) === slotId;
  });
  if (same) return { status: 'booked', repeated: true, booking: bookingOf(reach, same) };
  if (own.length === 0) return null;
  return refused(
    'schedule_caller_booked',
    own.map((record) => bookingOf(reach, record)),
  );
}

/**
 * The booking this call's own command wrote for a lead or visitor before it failed: the record is
 * there and only its hold was not confirmed (the sweep does that). Null when it wrote none, or
 * when that cannot be read either.
 */
async function writtenBy(reach: Reach, commandId: string, now: Date): Promise<RecordRow | null> {
  if (reach.holder === null) return null;
  try {
    const hold = await holdOfCommand(reach.db, reach.actor.userId, commandId);
    if (hold === null) return null;
    return (await ownBookings(reach, now)).find((record) => record.id === hold.bookingId) ?? null;
  } catch {
    // The caller throws the first error.
    return null;
  }
}

/** The refusal of a command whose hold or booking was cancelled; it names the booking there was. */
async function refusedCommand(reach: Reach, bookingId: string): Promise<Refused> {
  const record = await reach.store.get(reach.bindings.schedule_booking.typeId, bookingId);
  return {
    ...refused('schedule_slot_unavailable'),
    ...(record !== null && isCancelled(reach, record) ? { cancelledId: bookingId } : {}),
  };
}

/**
 * Books a slot that was offered to this caller and is still free (`bookSlot` checks again). A lead
 * or visitor who holds that very slot gets their booking (`repeated`), also when the lock refused
 * the second of two calls at once; one with another booking `schedule_caller_booked`, without a
 * `booking` while its record cannot be read as live (a member cancelled the record alone: the
 * sweep ends its hold). An unexpected error after their record was written is answered `booked`, so
 * the caller knows of it and can cancel it. A website visitor of whom no name, or neither an address nor
 * a number, is known gets `schedule_contact_missing`; past a limit `schedule_visitor_limit`. A user's `commandId` sent again answers the first
 * booking, or `schedule_slot_unavailable` when that one was cancelled since; so does the `command` of a
 * website visitor, which asks neither whether the time is still offered nor what else the visitor has.
 */
export async function bookOffered(
  caller: BookingCaller,
  input: BookOfferedInput,
  now: Date,
): Promise<Booked | Refused> {
  const reach = await reachOf(caller);
  if (reach === null) return refused('schedule_unavailable');
  const visitor = isVisitor(caller) ? visitorDetails(reach.db.tenantId, input.customer) : null;
  if (isVisitor(caller) && visitor === null) return refused('schedule_contact_missing');
  const { slotId, customer: given, title, location, notes } = checked(BookInput, input);
  const { db, store, bindings, settings, actor } = reach;
  const customer: BookingCustomer = visitor
    ? { name: given.name, email: visitor.email, phone: visitor.phone }
    : given;
  const holder =
    reach.holder && visitor ? { ...reach.holder, visitorKeys: visitor.keys } : reach.holder;
  // `bookSlot` finds a command of the system by its id alone, so an id a lead or visitor sends
  // could answer another caller's booking: only a user's is used.
  const own = caller.kind === 'website_visitor' ? caller.command : undefined;
  const sent = holder === null ? checked(CommandId, input).commandId : own;

  const start = parseSlotId(slotId);
  if (start === null) return refused('schedule_slot_not_offered');
  const made = own === undefined ? null : await holdOfCommand(db, actor.userId, own);
  // A hold is cancelled for a booking that was cancelled, and for one that was never written.
  if (made?.state === 'cancelled') return refusedCommand(reach, made.bookingId);
  if (made === null) {
    if (!(await isOffered(db, reach.offers, slotId, now))) {
      return refused('schedule_slot_not_offered');
    }
    const before = answerOf(reach, await ownBookings(reach, now), slotId);
    if (before) return before;
  }
  const holdOfSent = async () =>
    sent === undefined ? undefined : (await holdOfCommand(db, actor.userId, sent))?.state;
  const first = await holdOfSent();
  const commandId = sent ?? newId();

  let record: RecordRow;
  try {
    record = await bookSlot({
      db,
      store,
      bindings,
      settings,
      actor,
      now,
      calendarBusy: await readCalendarBusy(db, caller.features, now),
      slotId,
      customer: {
        name: customer.name,
        ...(customer.email !== undefined ? { email: customer.email } : {}),
        ...(customer.phone !== undefined ? { phone: customer.phone } : {}),
      },
      title,
      ...(location !== undefined ? { location } : {}),
      ...(notes !== undefined ? { notes } : {}),
      commandId,
      source: caller.kind === 'inbox_lead' ? 'ai' : 'manual',
      ...(holder ? { caller: holder } : {}),
    });
  } catch (error) {
    const code = refusalOf(error);
    if (code === null) {
      const written = await writtenBy(reach, commandId, now);
      if (written === null) throw error;
      return { status: 'booked', repeated: false, booking: bookingOf(reach, written) };
    }
    const own = await ownBookingsAfter(reach, start, now);
    return answerOf(reach, own, slotId) ?? refused(code);
  }
  // A command whose booking was cancelled since: never answered as if it were live. The hold says
  // so when the user's store hides the status.
  if (
    isCancelled(reach, record) ||
    (first === 'cancelled' && (await holdOfSent()) === 'cancelled')
  ) {
    return own === undefined
      ? refused('schedule_slot_unavailable')
      : refusedCommand(reach, record.id);
  }
  return { status: 'booked', repeated: first === 'confirmed', booking: bookingOf(reach, record) };
}

// ---------- cancel ----------

/** How often a cancel is tried when the record changed between its read and its write. */
const CANCEL_TRIES = 3;

/** `cancelBooking` for the system: a record someone changed at the same moment is read again. */
async function cancelOwn(
  reach: Pick<Reach, 'db' | 'store' | 'bindings' | 'actor'>,
  bookingId: string,
): Promise<RecordRow> {
  const { db, store, bindings, actor } = reach;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await cancelBooking({ db, store, bindings, actor, bookingId });
    } catch (error) {
      if (!(error instanceof ConflictError) || attempt === CANCEL_TRIES) throw error;
    }
  }
}

/**
 * Cancels: for a lead or visitor their live future booking, or of several the one `bookingId` names
 * (an unknown id and another's are the same `schedule_nothing_to_cancel`); for a user the booking
 * `bookingId`, as far as their own store lets them read and update it. A lead or visitor with several
 * who names none cancels nothing (`schedule_several_bookings`, with all of them): they may mean one,
 * and "another time" is a cancel first.
 */
export async function cancelBookings(
  caller: BookingCaller,
  input: { bookingId?: string },
  now: Date,
): Promise<Cancelled | Refused> {
  const reach = await reachOf(caller);
  if (reach === null) return refused('schedule_unavailable');
  const { bookingId } = checked(CancelInput, input);
  const { db, store, bindings, actor, holder } = reach;
  if (holder === null) {
    if (bookingId === undefined) {
      throw new ValidationError([{ path: 'bookingId', code: 'required' }]);
    }
    const record = await cancelBooking({ db, store, bindings, actor, bookingId });
    return { status: 'cancelled', bookings: [bookingOf(reach, record)] };
  }
  const own = (await ownBookings(reach, now)).filter(
    (record) => bookingId === undefined || record.id === bookingId,
  );
  if (own.length === 0) return refused('schedule_nothing_to_cancel');
  if (own.length > 1) {
    return refused(
      'schedule_several_bookings',
      own.map((record) => bookingOf(reach, record)),
    );
  }
  const bookings: CallerBooking[] = [];
  for (const { id } of own) bookings.push(bookingOf(reach, await cancelOwn(reach, id)));
  return { status: 'cancelled', bookings };
}

/**
 * Cancels a booking of a website visitor whom nobody can follow up, for the server alone: what it was
 * made for has ended meanwhile (`sites/booking/finish.ts`). The caller knows that the booking is its own.
 */
export async function cancelForSystem(db: TenantDb, bookingId: string): Promise<void> {
  const { store, bindings } = await scheduleRecords(db.tenantId);
  await cancelOwn({ db, store, bindings, actor: SYSTEM }, bookingId);
}

// ---------- read ----------

/** Whether the booking's own time is over; not while its times cannot be read. */
const isOver = ({ endsAt }: CallerBooking, now: Date): boolean =>
  endsAt !== null && Date.parse(endsAt) <= now.getTime();

/**
 * The live future booking the system made for a lead or a visitor, read now; none for a user, who
 * reads bookings through their own store.
 */
export async function liveBooking(caller: BookingCaller, now: Date): Promise<Live | Refused> {
  const reach = await reachOf(caller);
  if (reach === null) return refused('schedule_unavailable');
  const own = await ownBookings(reach, now);
  const [booking = null, ...others] = own.map((record) => bookingOf(reach, record));
  return { status: 'live', booking, ...(others.length > 0 ? { others } : {}) };
}

/**
 * The booking `bookingId` as `store`, a member's own, gives it now: null when they may not read it
 * or its status, when it is cancelled (with `cancelled`: when it is not) or over, or without a bound
 * schedule.
 */
export async function bookingSeenBy(
  db: TenantDb,
  store: RecordStore,
  bookingId: string,
  now: Date,
  cancelled = false,
): Promise<CallerBooking | null> {
  if (!UUID.test(bookingId)) return null;
  const { bindings } = await readScheduleBinding(db);
  if (bindings === null) return null;
  const { typeId, fields } = bindings.schedule_booking;
  const [record] = await store.getMany(typeId, [bookingId]);
  const status = record?.values[fields.status];
  const wanted: readonly unknown[] = cancelled ? ['cancelled'] : BUSY_STATUSES;
  if (!record || !wanted.includes(status)) return null;
  const booking = bookingOf({ bindings, settings: await readScheduleSettings(db) }, record);
  return isOver(booking, now) ? null : booking;
}

/**
 * A new token for a website visitor: 32 random bytes, base64url. The website keeps it with the
 * visitor; here only its hash is ever stored.
 */
export function newVisitorToken(): string {
  return newPortalToken();
}
