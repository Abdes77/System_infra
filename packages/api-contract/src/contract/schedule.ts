// `schedule`: meeting scheduling (docs/design/part-37.md sections 4 and 5; autobuild/SPEC.md
// Q37.33, Q37.35 and Q37.38; step TSCHS09). The administrator procedures need the grant
// `customize`: the meeting rules and the binding to the booking type (`schedule.settings.*`,
// feature `schedule.core`) and the Calendly link (`schedule.calendly.*`, feature
// `schedule.calendly`). The member procedures (`schedule.slots`, `schedule.book`,
// `schedule.cancel`, `schedule.bookings.upcoming`, feature `schedule.core`) have no grant: every
// booking record is read and written through the caller's own record store, so a member who may
// not read a booking gets `NOT_FOUND` and one who may not create or update it gets `FORBIDDEN`.
// Every member procedure answers `VALIDATION` code `schedule_not_bound` or
// `schedule_binding_stale` (path `schedule`) when the schedule is not bound or its binding no
// longer fits. No answer holds a route key, a subscription URI, a signing key or a token.
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { recordRowSchema } from '../schemas/records.ts';
import { scheduleRulesSchema } from '../schemas/schedule.ts';

const admin = { feature: 'schedule.core', scope: 'tenant', grant: 'customize' } as const;
const calendlyAdmin = {
  feature: 'schedule.calendly',
  scope: 'tenant',
  grant: 'customize',
} as const;
/** The member procedures: no grant; the record rights of the caller's store decide. */
const member = { feature: 'schedule.core', scope: 'tenant' } as const;

/** The most local days `schedule.slots` answers at once. */
export const SCHEDULE_SLOT_DAYS_MAX = 31;
/** The largest page of `schedule.bookings.upcoming`. */
export const SCHEDULE_UPCOMING_LIMIT_MAX = 100;

/** A problem of the binding, by key (`schedule_booking`, `schedule_booking.starts_at`). */
export const scheduleBindingIssueSchema = z.object({ code: z.string(), key: z.string() });

/**
 * Whether the schedule is bound and still fits the published record types: `issues` holds
 * `schedule_binding_stale` per key for a stored binding that no longer fits, or what `bind` would
 * refuse when none is stored.
 */
export const scheduleBindingSchema = z.object({
  bound: z.boolean(),
  issues: z.array(scheduleBindingIssueSchema),
});

/**
 * The tenant's Calendly link: whether it is connected, through which connection, when the daily
 * check last found the subscription alive and the code of its last refusal. Never a route key, a
 * subscription URI or a key.
 */
export const scheduleCalendlySchema = z.object({
  connected: z.boolean(),
  connectionId: z.string().nullable(),
  syncedAt: z.string().nullable(),
  errorCode: z.string().nullable(),
});

/** The schedule's settings as the administrator sees them. */
export const scheduleSettingsSchema = z.object({
  rules: scheduleRulesSchema,
  /** Counts the administrator's saves and binds; `set` takes it as `expectedVersion`. */
  version: z.number().int(),
  binding: scheduleBindingSchema,
  calendly: scheduleCalendlySchema,
});

/** One free meeting time; `id` is what `schedule.book` takes. Times are ISO 8601 UTC. */
export const scheduleSlotSchema = z.object({
  id: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
});

export const schedule = {
  settings: {
    /** The meeting rules (defaults where none are saved), the version, the binding and Calendly. */
    get: procedure({ ...admin, effect: 'read' }).output(scheduleSettingsSchema),
    /**
     * Saves the meeting rules (a missing key takes its default). `CONFLICT` reason
     * `schedule_settings_version` when `expectedVersion` is not the stored version; nothing is
     * written then. Answers as `get`.
     */
    set: procedure({ ...admin, effect: 'change' })
      .input(z.object({ rules: scheduleRulesSchema, expectedVersion: z.number().int().min(0) }))
      .output(scheduleSettingsSchema),
    /**
     * Binds the schedule to the booking type `schedule_booking` of the published configuration.
     * `VALIDATION` with one issue per key (the key in `path`): `schedule_type_missing`,
     * `schedule_field_missing`, `schedule_field_type`.
     */
    bind: procedure({ ...admin, effect: 'change' }).output(
      z.object({ binding: scheduleBindingSchema }),
    ),
  },
  calendly: {
    /**
     * Connects the tenant's Calendly account through an integration connection of connector
     * `calendly`: a route, a signing key and a webhook subscription. `NOT_FOUND` for a connection
     * of another tenant or another connector; `CONFLICT` reason `schedule_calendly_connected` when
     * the tenant is connected already; `VALIDATION` path `calendly` code
     * `schedule_calendly_call_failed` (the operation and the call's code in `message`) when
     * Calendly refuses or fails.
     */
    connect: procedure({ ...calendlyAdmin, effect: 'change' })
      .input(z.object({ connectionId: z.string() }))
      .output(scheduleCalendlySchema),
    /**
     * Disconnects the tenant's Calendly account: the subscription deleted, the route released, the
     * link removed. A tenant without a link changes nothing. A transient failure of Calendly is
     * `VALIDATION` `schedule_calendly_call_failed` and changes nothing, so the call can be repeated.
     */
    disconnect: procedure({ ...calendlyAdmin, effect: 'change' }).output(scheduleCalendlySchema),
  },
  /**
   * The free meeting times from `from` (default now) on, for `days` local days (default up to the
   * last bookable day), in time order, read against the bookings the caller may read.
   * `VALIDATION` `invalid_date` (path `from`).
   */
  slots: procedure({ ...member, effect: 'read' })
    .input(
      z.object({
        from: z.string().optional(),
        days: z.number().int().min(1).max(SCHEDULE_SLOT_DAYS_MAX).optional(),
      }),
    )
    .output(z.object({ timeZone: z.string(), slots: z.array(scheduleSlotSchema) })),
  /**
   * Books a slot offered by `slots` for the caller, as a booking record (status `confirmed`,
   * source `manual`) written through the caller's own store; answers the booking row. The same
   * `commandId` again answers the first booking and books nothing. `VALIDATION` codes
   * `schedule_slot_unavailable` and `schedule_day_full` (path `slotId`), `invalid_format` (path
   * `commandId`); `CONFLICT` reason `schedule_slot_taken` when another booking took the time
   * meanwhile; `FORBIDDEN` without the create right on bookings.
   */
  book: procedure({ ...member, effect: 'change' })
    .input(
      z.object({
        slotId: z.string(),
        title: z.string(),
        customer: z.object({
          name: z.string(),
          email: z.string().optional(),
          phone: z.string().optional(),
        }),
        location: z.string().optional(),
        notes: z.string().optional(),
        commandId: z.string(),
      }),
    )
    .output(recordRowSchema),
  /**
   * Cancels a booking the caller may read and update (status `cancelled`) and gives its time
   * back; answers the booking row. A booking cancelled before changes nothing. `NOT_FOUND` for a
   * booking the caller may not read; `FORBIDDEN` without the update right.
   */
  cancel: procedure({ ...member, effect: 'change' })
    .input(z.object({ bookingId: z.string(), commandId: z.string().optional() }))
    .output(recordRowSchema),
  bookings: {
    /** The next held or confirmed bookings the caller may read, from now on, by start. */
    upcoming: procedure({ ...member, effect: 'read' })
      .input(
        z.object({ limit: z.number().int().min(1).max(SCHEDULE_UPCOMING_LIMIT_MAX).optional() }),
      )
      .output(z.object({ rows: z.array(recordRowSchema) })),
  },
};
