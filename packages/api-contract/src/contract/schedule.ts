// `schedule`: meeting scheduling (docs/design/part-37.md sections 4 and 5; autobuild/SPEC.md
// Q37.33, Q37.35 and Q37.38; step TSCHS09). The administrator procedures need the grant
// `customize`: the meeting rules and the binding to the booking type (`schedule.settings.*`,
// feature `schedule.core`), the Calendly link (`schedule.calendly.*`, feature
// `schedule.calendly`) and the tenant's Google or Microsoft calendar (`schedule.calendars.*`,
// feature `schedule.calendars`; TSCH2S06, Q37.54). The member procedures (`schedule.slots`, `schedule.book`,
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
const calendarsAdmin = {
  feature: 'schedule.calendars',
  scope: 'tenant',
  grant: 'customize',
} as const;
/** The member procedures: no grant; the record rights of the caller's store decide. */
const member = { feature: 'schedule.core', scope: 'tenant' } as const;

/** The most local days `schedule.slots` answers at once. */
export const SCHEDULE_SLOT_DAYS_MAX = 31;
/** The largest page of `schedule.bookings.upcoming`. */
export const SCHEDULE_UPCOMING_LIMIT_MAX = 100;

/** The longest id of an outside calendar. */
export const SCHEDULE_CALENDAR_ID_MAX = 500;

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

/**
 * The tenant's calendar link: the connection, the chosen calendar and its zone, when its busy time
 * was last read, the code of the last refusal, and whether the connection is signed in. Never a
 * token.
 */
export const scheduleCalendarLinkSchema = z.object({
  connected: z.boolean(),
  provider: z.enum(['google_calendar', 'microsoft_calendar']).nullable(),
  connectionId: z.string().nullable(),
  calendarId: z.string().nullable(),
  timeZone: z.string().nullable(),
  syncedAt: z.string().nullable(),
  errorCode: z.string().nullable(),
  signedIn: z.boolean(),
});

/** One calendar of the signed-in account; only one with `canWrite` can be chosen. */
export const scheduleCalendarSchema = z.object({
  id: z.string(),
  name: z.string(),
  primary: z.boolean(),
  canWrite: z.boolean(),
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
  calendars: {
    /**
     * The calendar link and the calendars of its account. `calendars` is null when the connection
     * is not signed in, in a read-only workspace, and, with `errorCode`
     * `schedule_calendar_call_failed`, when the vendor refused or failed.
     */
    list: procedure({ ...calendarsAdmin, effect: 'read' }).output(
      scheduleCalendarLinkSchema.extend({ calendars: z.array(scheduleCalendarSchema).nullable() }),
    ),
    /**
     * Links a `google_calendar` or `microsoft_calendar` connection of the tenant, in place of any
     * other, and answers the vendor's sign-in URL. The connection that is linked already is only
     * signed in again: its chosen calendar and busy time stay. The caller also needs the grant
     * `config.edit.workflows` (`FORBIDDEN`), as for `connections.oauth.start`. `NOT_FOUND` for no
     * connection of the tenant. `VALIDATION` codes at `connectionId`:
     * `schedule_calendar_connector`, and those of `connections.oauth.start` (`oauth_off` also when
     * the workspace does not have `connectors.oauth`).
     */
    connect: procedure({ ...calendarsAdmin, effect: 'change' })
      .input(z.object({ connectionId: z.string() }))
      .output(z.object({ url: z.string() })),
    /**
     * Chooses the calendar whose busy time counts and which gets the booked meetings; both are
     * brought up to date at once. Events already in another calendar stay there. `VALIDATION`
     * codes `schedule_calendar_not_connected` and `schedule_calendar_call_failed` (the call's code
     * in `message`) at `calendar`, `schedule_calendar_unknown` at `calendarId` for a calendar the
     * account does not have or may not write to.
     */
    choose: procedure({ ...calendarsAdmin, effect: 'change' })
      .input(z.object({ calendarId: z.string().min(1).max(SCHEDULE_CALENDAR_ID_MAX) }))
      .output(scheduleCalendarLinkSchema),
    /**
     * Removes the link; the connection and the events in the calendar stay. A tenant without a
     * link changes nothing.
     */
    disconnect: procedure({ ...calendarsAdmin, effect: 'change' }).output(
      scheduleCalendarLinkSchema,
    ),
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
