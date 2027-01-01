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
//
// Two orders that go wrong are healed by the hold (review G of chain F, G10 and G11):
//   - The record could not be written and the sweep gave the hold's time back after 10 minutes. The
//     delivery sent again writes the record and makes the hold live again (`repeat`), unless the
//     record was written once and deleted since: its command is in the command log then.
//   - Calendly cancelled the meeting before its record was here, or before this server heard of the
//     meeting at all. That is remembered as a cancelled Calendly hold without a command id (every
//     other Calendly hold has one), so a `created` event that comes later books nothing. The sweep
//     deletes it after `CANCEL_KEPT_DAYS` (`sweep.ts`); Calendly sends again for a day.
//
// A cancel and a create of one invitee may also run at the same time (deliveries that piled up come
// together). Whichever commits second sees the other: the write that makes the record asks for the
// hold in its own transaction and is not made when the cancel took the command id (`liveHold`); the
// cancel, which waits for that write, looks for its command and then cancels the record too.
import {
  type Actor,
  commitChange,
  ForbiddenError,
  getTenantDb,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import type { RecordStore, ValuesPatch } from '@erp/records';
import { plainLine } from '@erp/scheduling';
import { z } from 'zod';
import { askForRecords, roomForRecords } from '../limits/record-room.ts';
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
  /** A cancel of an invitee the tenant had no hold of: only the cancel is remembered. */
  | 'unknown'
  /** An event the platform does not handle, or a created event without valid times. */
  | 'ignored';

/** The audit actor of Calendly's writes: no user, the request id of the route. */
const ACTOR: Actor = { userId: null, staffId: null, requestId: 'schedule.hooks.calendly' };

interface Scope {
  db: TenantDb;
  store: RecordStore;
  bindings: ScheduleBindings;
  /** Whether the tenant's offer has bookings (`ScheduleRecords.offered`). */
  offered: boolean;
  /** Runs first in the transaction of the store's next write; set only by `writeRecord`. */
  guard: { check: ((tx: TenantWriteTx) => Promise<void>) | null };
}

/** Calendly cancelled the meeting between the read of its hold and the write of its record. */
class CancelledMeanwhile extends Error {}

/** Refuses the write unless the hold still has its command id; a cancel waits until it commits. */
const liveHold = (bookingId: string) => async (tx: TenantWriteTx) => {
  const rows = await tx.query(
    `select 1 from tenant.schedule_holds
      where tenant_id = $1::uuid and booking_id = $2::uuid and command_id is not null for share`,
    [tx.tenantId, bookingId],
  );
  if (rows.length === 0) throw new CancelledMeanwhile();
};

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
 * running at the same time wrote it first) or Calendly cancelled it meanwhile.
 */
async function writeRecord(
  scope: Scope,
  invitee: CalendlyInvitee,
  hold: HoldRow,
): Promise<'written' | 'there' | 'cancelled'> {
  const typeId = scope.bindings.schedule_booking.typeId;
  scope.guard.check = liveHold(hold.bookingId);
  try {
    await askForRecords(scope.db.tenantId);
    await scope.store.create(typeId, {
      id: hold.bookingId,
      values: bookingValues(scope.bindings, invitee, hold),
      ...(hold.commandId !== null ? { commandId: hold.commandId } : {}),
    });
    return 'written';
  } catch (error) {
    if (error instanceof CancelledMeanwhile) return 'cancelled';
    if ((await scope.store.get(typeId, hold.bookingId)) !== null) return 'there';
    throw error;
  } finally {
    scope.guard.check = null;
  }
}

/**
 * The invitee's hold exists: a repeat. Writes nothing, or the record a stop half way left out, with
 * the hold's ids; a hold the sweep cancelled for want of that record is made live again after it.
 */
async function repeat(
  scope: Scope,
  invitee: CalendlyInvitee,
  hold: HoldRow,
): Promise<CalendlyOutcome> {
  // Calendly cancelled it before its record was here.
  if (hold.commandId === null) return 'unchanged';
  const { typeId, fields } = scope.bindings.schedule_booking;
  const record = await scope.store.get(typeId, hold.bookingId);
  if (record !== null) {
    // The record is here and the hold is not live: a stop between the two writes below.
    const left = hold.state === 'cancelled' && record.values[fields.status] !== 'cancelled';
    return left && (await reviveHold(scope, hold)) ? 'finished' : 'unchanged';
  }
  const { commandId } = hold;
  if (await scope.db.read((tx) => recordWasWritten(tx, commandId))) return 'unchanged';
  // The record first: the sweep would cancel a live hold as old as this one again without it.
  const written = await writeRecord(scope, invitee, hold);
  if (written === 'cancelled') return 'unchanged';
  const revived = hold.state === 'cancelled' && (await reviveHold(scope, hold));
  return written === 'written' || revived ? 'finished' : 'unchanged';
}

/** Whether the booking's create was committed once: a record that is not there was deleted. */
async function recordWasWritten(tx: TenantReadTx, commandId: string): Promise<boolean> {
  const rows = await tx.query(
    `select 1 from tenant.command_log
      where tenant_id = $1::uuid and command_id = $2::uuid limit 1`,
    [tx.tenantId, commandId],
  );
  return rows.length > 0;
}

/**
 * Makes a hold the sweep cancelled live again, whatever stands at its time by now, as `created`
 * does. False when it is live already, or when the booking was cancelled meanwhile: a cancel that
 * found the hold not live left it, so the record is read after the hold and has the last word.
 */
async function reviveHold(scope: Scope, hold: HoldRow): Promise<boolean> {
  const { rules } = await readScheduleSettings(scope.db);
  const { typeId, fields } = scope.bindings.schedule_booking;
  const revived = await commitChange(scope.db, {
    actor: ACTOR,
    action: 'schedule.book',
    object: { kind: 'schedule_booking', id: hold.bookingId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      // The tenant's schedule lock first, as every writer of a hold takes it (`writeHold`).
      await tx.query(
        'select 1 from tenant.schedule_settings where tenant_id = $1::uuid for update',
        [tx.tenantId],
      );
      const still = await tx.query(
        `select 1 from tenant.schedule_holds
          where tenant_id = $1::uuid and booking_id = $2::uuid and state = 'cancelled' for update`,
        [tx.tenantId, hold.bookingId],
      );
      if (still.length === 0) return false;
      await writeHold(
        tx,
        {
          bookingId: hold.bookingId,
          typeId: hold.typeId,
          startsAt: hold.startsAt,
          endsAt: hold.endsAt,
          state: 'confirmed',
          source: 'calendly',
        },
        { rules, refuseOverlap: false, dayLimit: false },
      );
      return true;
    },
    audit: (changed) => ({ state: 'confirmed', source: 'calendly', changed }),
    events: () => [
      { topic: 'schedule.book', payload: { bookingId: hold.bookingId, typeId: hold.typeId } },
    ],
  });
  if (!revived) return false;
  const record = await scope.store.get(typeId, hold.bookingId);
  if (record?.values[fields.status] !== 'cancelled') return true;
  await cancelRecord(scope, hold.bookingId);
  return false;
}

/** Cancels the booking's record, unless it is cancelled already, and then its hold. */
async function cancelRecord(scope: Scope, bookingId: string): Promise<void> {
  const { db, store, bindings } = scope;
  await cancelBooking({ db, store, bindings, actor: ACTOR, bookingId });
}

/**
 * Remembers the cancel of an invitee this server has not heard of: a cancelled hold without a
 * command id. False when a hold of the invitee was written meanwhile, or the event has no span.
 */
async function rememberCancel(scope: Scope, invitee: CalendlyInvitee): Promise<boolean> {
  const startsAt = instant(invitee.scheduled_event.start_time);
  const endsAt = instant(invitee.scheduled_event.end_time);
  if (startsAt === null || endsAt === null || endsAt <= startsAt) return true;
  const bookingId = newId();
  try {
    await commitChange(scope.db, {
      actor: ACTOR,
      action: 'schedule.cancel',
      object: { kind: 'schedule_booking', id: bookingId },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) =>
        tx.query(
          `insert into tenant.schedule_holds
             (tenant_id, booking_id, type_id, starts_at, ends_at, state, source, external_id)
           values ($1::uuid, $2::uuid, $3::uuid, $4::timestamptz, $5::timestamptz, 'cancelled',
             'calendly', $6)`,
          [
            tx.tenantId,
            bookingId,
            scope.bindings.schedule_booking.typeId,
            startsAt.toISOString(),
            endsAt.toISOString(),
            invitee.uri,
          ],
        ),
      audit: () => ({ state: 'cancelled', changed: true, source: 'calendly' }),
      events: () => [{ topic: 'schedule.cancel', payload: { bookingId, state: 'cancelled' } }],
    });
    return true;
  } catch (error) {
    if (isUniqueViolation(error)) return false;
    throw error;
  }
}

/** `invitee.created`: the hold in one change, then the record with the same ids. */
async function created(scope: Scope, invitee: CalendlyInvitee): Promise<CalendlyOutcome> {
  const startsAt = instant(invitee.scheduled_event.start_time);
  const endsAt = instant(invitee.scheduled_event.end_time);
  if (startsAt === null || endsAt === null || endsAt <= startsAt) return 'ignored';

  const first = await holdOfInvitee(scope.db, invitee.uri);
  if (first) return repeat(scope, invitee, first);
  // The offer has no bookings: refused before a hold takes the time. Calendly sends it again for a
  // day, so a tenant that has them by then gets the booking.
  if (!scope.offered) throw new ForbiddenError();
  // No room for another record: the same. `writeRecord` asks again, and counts.
  if (!(await roomForRecords(scope.db.tenantId))) await askForRecords(scope.db.tenantId);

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
  return (await writeRecord(scope, invitee, hold)) === 'cancelled' ? 'unchanged' : 'booked';
}

/** `invitee.canceled`: the record `cancelled`, then its hold; one without a record is remembered. */
async function canceled(scope: Scope, invitee: CalendlyInvitee): Promise<CalendlyOutcome> {
  let hold = await holdOfInvitee(scope.db, invitee.uri);
  if (hold === null) {
    if (await rememberCancel(scope, invitee)) return 'unknown';
    // Its `created` event was applied at the same time.
    hold = await holdOfInvitee(scope.db, invitee.uri);
    if (hold === null) return 'unknown';
  }
  const b = scope.bindings.schedule_booking;
  const record = await scope.store.get(b.typeId, hold.bookingId);
  if (record !== null) {
    if (record.values[b.fields.status] === 'cancelled' && hold.state === 'cancelled') {
      return 'unchanged';
    }
    await cancelRecord(scope, hold.bookingId);
    return 'cancelled';
  }
  if (hold.commandId === null) return 'unchanged';
  const { bookingId, commandId } = hold;
  // A hold whose record a stop half way left out: the hold alone gives its time back, and without
  // its command id it says that Calendly cancelled it, so a late `created` does not revive it.
  const written = await commitChange(scope.db, {
    actor: ACTOR,
    action: 'schedule.cancel',
    object: { kind: 'schedule_booking', id: bookingId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      // Waits for a write of the record that asked for the hold first (`liveHold`).
      await tx.query(
        `select 1 from tenant.schedule_holds
          where tenant_id = $1::uuid and booking_id = $2::uuid for update`,
        [tx.tenantId, bookingId],
      );
      const there = await recordWasWritten(tx, commandId);
      await setHoldState(tx, bookingId, 'cancelled');
      if (there) return true;
      await tx.query(
        `update tenant.schedule_holds set command_id = null, updated_at = now()
          where tenant_id = $1::uuid and booking_id = $2::uuid`,
        [tx.tenantId, bookingId],
      );
      return false;
    },
    audit: (there) => ({ state: 'cancelled', changed: !there }),
    events: () => [{ topic: 'schedule.cancel', payload: { bookingId, state: 'cancelled' } }],
  });
  // The record is here after all; one deleted since has nothing left to cancel.
  if (written && (await scope.store.get(b.typeId, bookingId)) !== null) {
    await cancelRecord(scope, bookingId);
  }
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
  const guard: Scope['guard'] = { check: null };
  const { store, bindings, offered } = await scheduleRecords(tenantId, {
    ...options,
    beforeWrite: async (tx) => guard.check?.(tx),
  });
  const scope: Scope = { db: getTenantDb(tenantId), store, bindings, offered, guard };
  return delivery.event === 'invitee.created'
    ? created(scope, delivery.invitee)
    : canceled(scope, delivery.invitee);
}
