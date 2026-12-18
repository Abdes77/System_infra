// Calendly deliveries to bookings (step TSCHS07b; docs/design/part-37.md M2 and 5;
// autobuild/SPEC.md Q37.36). The delivery parser is ported from the owner's repository
// https://github.com/Abdes77/customer-support, branch `claude/autobuild`, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1, `packages/scheduling/src/calendly/webhook.ts`
// (`CalendlyWebhookBody`, the invitee payload, `parseCalendlyDelivery`) and the time reading of
// `packages/scheduling/src/server/calendly-hook.ts` (`instant`); the owner's own code
// (THIRD_PARTY.md). Changes: no signature code (the workflow hooks' `verifyWebhookSignature` checks
// Calendly's header, which has the same form, with a window of 180 s); the scheduled event's
// `name` is read for the booking's title; an invitee URI longer than the hold's `external_id`
// (500 characters) is unreadable; the tracking token and link helpers are not ported (TSCH2).
//
// The state changes follow the source's `created` and `canceled`, onto the platform's pieces: a
// Calendly booking is a hold of `tenant.schedule_holds` (source `calendly`, `external_id` the
// invitee's URI) written by `writeHold` without the overlap and day checks (Calendly has booked
// the time already), and a record of the bound booking type written through the schedule's system
// store (`scheduleRecords`) with the ids the hold was written with. Each invitee is a booking of
// its own: a reschedule on Calendly is a cancel of the old invitee and a create of the new one.
// Every change is repeat-safe: a delivery sent again finds its hold by the invitee's URI.
import { type Actor, commitChange, getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { RecordStore, ValuesPatch } from '@erp/records';
import { z } from 'zod';
import { verifyWebhookSignature } from '../workflows/hook-signature.ts';
import type { ScheduleBindings } from './binding.ts';
import { cancelBooking } from './book.ts';
import { HOLD_COLUMNS, type HoldRow, setHoldState, writeHold } from './holds.ts';
import { type ScheduleRecordsOptions, scheduleRecords } from './records.ts';
import { readScheduleSettings } from './settings.ts';

/** The header Calendly signs its deliveries in (`t=<seconds>,v1=<hex>`), lower case. */
export const CALENDLY_SIGNATURE_HEADER = 'calendly-webhook-signature';
/** How far, either side, a delivery's signed time may be from the server's clock. */
export const CALENDLY_SIGNATURE_TOLERANCE_SECONDS = 180;
/** The features a tenant needs for its Calendly deliveries to be applied. */
export const CALENDLY_HOOK_FEATURES = ['schedule.core', 'schedule.calendly'] as const;
/** The longest invitee URI kept (`schedule_holds_external_id_len`). */
const MAX_URI = 500;
/** The longest title and customer name written; the record store takes 500 for a text. */
const MAX_TEXT = 200;
/** The title of a booking whose event has no name. A brand name, the same in every language. */
const DEFAULT_TITLE = 'Calendly';
/** The record store's own form of an email address (`@erp/records`, model/values.ts). */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const ScheduledEvent = z
  .object({
    uri: z.string().min(1),
    name: z.string().nullish(),
    start_time: z.string().min(1),
    end_time: z.string().min(1),
    event_type: z.string().nullish(),
    status: z.string().optional(),
  })
  .passthrough();

const InviteePayload = z
  .object({
    uri: z.string().min(1).max(MAX_URI),
    email: z.string().nullish(),
    name: z.string().nullish(),
    status: z.string().optional(),
    timezone: z.string().nullish(),
    rescheduled: z.boolean().optional(),
    old_invitee: z.string().nullish(),
    new_invitee: z.string().nullish(),
    reschedule_url: z.string().nullish(),
    cancel_url: z.string().nullish(),
    scheduled_event: ScheduledEvent,
    cancellation: z.object({ reason: z.string().nullish() }).passthrough().nullish(),
  })
  .passthrough();

export const CalendlyWebhookBody = z
  .object({
    event: z.string().min(1),
    created_at: z.string().optional(),
    created_by: z.string().nullish(),
    payload: z.unknown(),
  })
  .passthrough();

export type CalendlyInvitee = z.infer<typeof InviteePayload>;

export type CalendlyDelivery =
  | {
      readonly kind: 'invitee';
      readonly event: 'invitee.created' | 'invitee.canceled';
      readonly invitee: CalendlyInvitee;
    }
  | { readonly kind: 'ignored'; readonly event: string };

/** The delivery's event and invitee; any other event is `ignored`; null for an unreadable body. */
export function parseCalendlyDelivery(rawBody: string): CalendlyDelivery | null {
  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return null;
  }
  const body = CalendlyWebhookBody.safeParse(json);
  if (!body.success) return null;
  const event = body.data.event;
  if (event !== 'invitee.created' && event !== 'invitee.canceled') {
    return { kind: 'ignored', event };
  }
  const invitee = InviteePayload.safeParse(body.data.payload);
  if (!invitee.success) return null;
  return { kind: 'invitee', event, invitee: invitee.data };
}

/**
 * Whether `header` proves `rawBody` (the exact text received) was signed with `signingKey` within
 * 180 s of `now`, either side: `verifyWebhookSignature` of the workflow hooks, which compares in
 * constant time.
 */
export function checkCalendlySignature(
  signingKey: string,
  header: string | null,
  rawBody: string,
  now: Date,
): boolean {
  return verifyWebhookSignature(
    signingKey,
    header,
    rawBody,
    now,
    CALENDLY_SIGNATURE_TOLERANCE_SECONDS,
  ).ok;
}

/** An instant Calendly wrote (`2026-11-12T16:00:00.000000Z`), or null. */
function instant(value: string): Date | null {
  const date = new Date(value.replace(/(\.\d{3})\d+/, '$1'));
  return Number.isNaN(date.getTime()) ? null : date;
}

/** `value` on one line, trimmed and cut to `MAX_TEXT` characters; empty when there is none. */
function plainLine(value: string | null | undefined): string {
  if (typeof value !== 'string') return '';
  // Control characters (line breaks included) become spaces: a text field holds one line.
  const line = Array.from(value, (ch) => (ch.charCodeAt(0) < 0x20 || ch === '\u007f' ? ' ' : ch))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(line).slice(0, MAX_TEXT).join('').trim();
}

/** What a delivery did. */
export type CalendlyOutcome =
  /** A hold and a booking record were written. */
  | 'booked'
  /** The hold was there already without its record (a stop half way): the record was written. */
  | 'finished'
  /** The record was cancelled, or a hold without its record. */
  | 'cancelled'
  /** A repeat: nothing changed. */
  | 'unchanged'
  /** A cancel of an invitee the tenant has no hold of: nothing changed. */
  | 'unknown'
  /** An event the platform does not handle, or a created event without valid times. */
  | 'ignored';

/** The audit actor of Calendly's writes: no user, the request id of the route. */
const ACTOR: Actor = { userId: null, staffId: null, requestId: 'schedule.hooks.calendly' };

interface Scope {
  db: TenantDb;
  store: RecordStore;
  bindings: ScheduleBindings;
}

/** The hold of an invitee, by its URI. */
async function holdOfInvitee(db: TenantDb, uri: string): Promise<HoldRow | null> {
  const [row] = await db.read((tx) =>
    tx.query<HoldRow>(
      `select ${HOLD_COLUMNS} from tenant.schedule_holds
        where tenant_id = $1::uuid and external_id = $2`,
      [tx.tenantId, uri],
    ),
  );
  return row ?? null;
}

const isUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23505';

/** The values of the booking record of an invitee on the span of its hold. */
function bookingValues(
  bindings: ScheduleBindings,
  invitee: CalendlyInvitee,
  hold: Pick<HoldRow, 'startsAt' | 'endsAt'>,
): ValuesPatch {
  const f = bindings.schedule_booking.fields;
  const values: ValuesPatch = {
    [f.title]: plainLine(invitee.scheduled_event.name) || DEFAULT_TITLE,
    [f.starts_at]: hold.startsAt.toISOString(),
    [f.ends_at]: hold.endsAt.toISOString(),
    [f.status]: 'confirmed',
    [f.source]: 'calendly',
  };
  const name = plainLine(invitee.name);
  if (name !== '') values[f.customer_name] = name;
  const email = typeof invitee.email === 'string' ? invitee.email.trim() : '';
  if (email.length <= 254 && EMAIL.test(email)) values[f.customer_email] = email;
  return values;
}

/**
 * Writes the record of a live hold with the hold's ids, unless it is there already (a repeat
 * running at the same time wrote it first). Answers whether this call wrote it.
 */
async function writeRecord(
  scope: Scope,
  invitee: CalendlyInvitee,
  hold: HoldRow,
): Promise<boolean> {
  const typeId = scope.bindings.schedule_booking.typeId;
  try {
    await scope.store.create(typeId, {
      id: hold.bookingId,
      values: bookingValues(scope.bindings, invitee, hold),
      ...(hold.commandId !== null ? { commandId: hold.commandId } : {}),
    });
    return true;
  } catch (error) {
    if ((await scope.store.get(typeId, hold.bookingId)) !== null) return false;
    throw error;
  }
}

/**
 * The invitee's hold exists: a repeat. Writes nothing, or the record a stop half way left out
 * (the hold live, its record missing), with the hold's ids.
 */
async function repeat(
  scope: Scope,
  invitee: CalendlyInvitee,
  hold: HoldRow,
): Promise<CalendlyOutcome> {
  if (hold.state === 'cancelled') return 'unchanged';
  const typeId = scope.bindings.schedule_booking.typeId;
  if ((await scope.store.get(typeId, hold.bookingId)) !== null) return 'unchanged';
  return (await writeRecord(scope, invitee, hold)) ? 'finished' : 'unchanged';
}

/** `invitee.created`: the hold in one change, then the record with the same ids. */
async function created(scope: Scope, invitee: CalendlyInvitee): Promise<CalendlyOutcome> {
  const startsAt = instant(invitee.scheduled_event.start_time);
  const endsAt = instant(invitee.scheduled_event.end_time);
  if (startsAt === null || endsAt === null || endsAt <= startsAt) return 'ignored';

  const first = await holdOfInvitee(scope.db, invitee.uri);
  if (first) return repeat(scope, invitee, first);

  const typeId = scope.bindings.schedule_booking.typeId;
  const hold: HoldRow = {
    bookingId: newId(),
    typeId,
    startsAt,
    endsAt,
    state: 'confirmed',
    source: 'calendly',
    commandId: newId(),
    createdBy: null,
  };
  const { rules } = await readScheduleSettings(scope.db);
  try {
    await commitChange(scope.db, {
      actor: ACTOR,
      action: 'schedule.book',
      object: { kind: 'schedule_booking', id: hold.bookingId },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) =>
        writeHold(
          tx,
          {
            bookingId: hold.bookingId,
            typeId,
            startsAt,
            endsAt,
            state: 'confirmed',
            source: 'calendly',
            externalId: invitee.uri,
            commandId: hold.commandId,
            createdBy: null,
          },
          // Calendly has booked the time: the hold is written even over another booking.
          { rules, refuseOverlap: false, dayLimit: false },
        ),
      audit: () => ({
        typeId,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        source: 'calendly',
      }),
      events: () => [{ topic: 'schedule.book', payload: { bookingId: hold.bookingId, typeId } }],
    });
  } catch (error) {
    // The same delivery at the same time: its hold was written first.
    if (isUniqueViolation(error)) {
      const again = await holdOfInvitee(scope.db, invitee.uri);
      if (again) return repeat(scope, invitee, again);
    }
    throw error;
  }
  await writeRecord(scope, invitee, hold);
  return 'booked';
}

/** `invitee.canceled`: the record `cancelled`, then its hold; an unknown invitee changes nothing. */
async function canceled(scope: Scope, invitee: CalendlyInvitee): Promise<CalendlyOutcome> {
  const hold = await holdOfInvitee(scope.db, invitee.uri);
  if (hold === null) return 'unknown';
  const b = scope.bindings.schedule_booking;
  const record = await scope.store.get(b.typeId, hold.bookingId);
  if (record !== null) {
    if (record.values[b.fields.status] === 'cancelled' && hold.state === 'cancelled') {
      return 'unchanged';
    }
    await cancelBooking({
      db: scope.db,
      store: scope.store,
      bindings: scope.bindings,
      actor: ACTOR,
      bookingId: hold.bookingId,
    });
    return 'cancelled';
  }
  if (hold.state === 'cancelled') return 'unchanged';
  // A hold whose record a stop half way left out: the hold alone gives its time back.
  await commitChange(scope.db, {
    actor: ACTOR,
    action: 'schedule.cancel',
    object: { kind: 'schedule_booking', id: hold.bookingId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => setHoldState(tx, hold.bookingId, 'cancelled'),
    audit: (row) => ({ state: 'cancelled', changed: row !== null }),
    events: () => [
      { topic: 'schedule.cancel', payload: { bookingId: hold.bookingId, state: 'cancelled' } },
    ],
  });
  return 'cancelled';
}

/**
 * Applies a proven delivery to the tenant the route found it for. Records are written only
 * through the schedule's system store (`scheduleRecords`), holds only through `writeHold` and the
 * cancel of `book.ts`. Throws `ScheduleBindingError` for a tenant without a usable binding.
 */
export async function applyCalendlyDelivery(
  tenantId: string,
  delivery: CalendlyDelivery,
  options: ScheduleRecordsOptions = {},
): Promise<CalendlyOutcome> {
  if (delivery.kind === 'ignored') return 'ignored';
  const { store, bindings } = await scheduleRecords(tenantId, options);
  const scope: Scope = { db: getTenantDb(tenantId), store, bindings };
  return delivery.event === 'invitee.created'
    ? created(scope, delivery.invitee)
    : canceled(scope, delivery.invitee);
}
