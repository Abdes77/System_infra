// `schedule`: meeting scheduling (docs/design/part-37.md sections 4 and 5; autobuild/SPEC.md
// Q37.33, Q37.35 and Q37.38; step TSCHS09). Thin handlers over `../schedule/*`. The request path
// has checked the procedure's feature key (`schedule.core`, `schedule.calendly` for
// `schedule.calendly.*`, `schedule.calendars` for `schedule.calendars.*`) and, for the
// administrator procedures, the grant `customize` before a handler runs. `calendars.connect` also
// asks for the grant of `connections.oauth.start`, whose sign-in it starts. The member procedures (`slots`, `book`, `cancel`, `bookings.upcoming`) read and
// write booking records only through the caller's own `ctx.store` (source `manual`), never the
// schedule's system store: a booking the caller may not read is `NOT_FOUND`, one they may not
// create or update `FORBIDDEN`. Errors are mapped as `procedures/inbox.ts` maps them. No answer
// holds a route key, a subscription URI, a signing key or a token.
import { ForbiddenError } from '@erp/db';
import { NotFoundError, type RecordStore } from '@erp/records';
import { publishedSchema } from '../binding/by-keys.ts';
import {
  ConnectionInputError,
  ConnectionNotFoundError,
  SecretsUnavailableError,
} from '../connectors/index.ts';
import { holdsGrant } from '../context.ts';
import { readable } from '../inbox/leads.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { stageRefusal } from '../middleware/stage.ts';
import {
  bindSchedule,
  readScheduleBinding,
  resolveScheduleBinding,
  type ScheduleBindings,
} from '../schedule/binding.ts';
import {
  type BookingCustomer,
  bookSlot,
  cancelBooking,
  ScheduleSlotTakenError,
  upcomingBookings,
} from '../schedule/book.ts';
import { readCalendarBusy } from '../schedule/calendars/busy.ts';
import {
  chooseCalendar,
  connectCalendar,
  disconnectCalendar,
  listCalendarLink,
} from '../schedule/calendars/link.ts';
import {
  type CalendlyRow,
  connectCalendly,
  disconnectCalendly,
  readCalendly,
  ScheduleCalendlyCallError,
  ScheduleCalendlyConnectedError,
} from '../schedule/calendly.ts';
import { ScheduleBindingError } from '../schedule/records.ts';
import {
  readScheduleSettings,
  ScheduleSettingsConflictError,
  setScheduleSettings,
} from '../schedule/settings.ts';
import { scheduleSlots } from '../schedule/slots.ts';
import { registerShellEntries } from '../shell/registry.ts';
import { impl } from './base.ts';
import { mapped as storeMapped } from './records.ts';

registerShellEntries({
  key: 'scheduling',
  place: 'settings',
  labelKey: 'meetings:settings.title',
  icon: 'calendar-clock',
  opens: { route: '/settings/scheduling' },
  feature: 'schedule.core',
  right: 'customize',
  order: 95,
});

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** The upcoming bookings answered when the caller names no limit. */
const UPCOMING_DEFAULT = 20;

/** The contract's error for a refusal of the schedule; null for anything else. */
function scheduleError(errors: unknown, error: unknown): Error | null {
  const raise = errors as Raise;
  const validation = (path: string, code: string, message?: string) =>
    raise.VALIDATION?.({
      data: { issues: [message === undefined ? { path, code } : { path, code, message }] },
    }) ?? null;
  const conflict = (reason: string) => raise.CONFLICT?.({ data: { reason } }) ?? null;
  if (error instanceof ScheduleBindingError) return validation('schedule', error.code);
  if (error instanceof ScheduleSlotTakenError) return conflict(error.reason);
  if (error instanceof ScheduleCalendlyConnectedError) return conflict(error.reason);
  if (error instanceof ScheduleSettingsConflictError) return conflict(error.code);
  if (error instanceof ScheduleCalendlyCallError) {
    // The operation and the call's code only (`current_user:http_401`): never a key or a URI.
    return validation('calendly', error.reason, `${error.operation}:${error.callCode}`);
  }
  if (error instanceof SecretsUnavailableError)
    return validation('calendly', 'secrets_unavailable');
  if (error instanceof ConnectionInputError) {
    return raise.VALIDATION?.({ data: { issues: error.issues } }) ?? null;
  }
  if (error instanceof ConnectionNotFoundError) return raise.NOT_FOUND?.() ?? null;
  return null;
}

/**
 * Runs a schedule call: its own refusals become the contract's errors above, the store's
 * `NOT_FOUND`, `FORBIDDEN`, `CONFLICT` and `VALIDATION` as in `records.*`.
 */
function guarded<T>(errors: unknown, fn: () => Promise<T>): Promise<T> {
  return storeMapped(errors as Record<string, unknown>, async () => {
    try {
      return await fn();
    } catch (error) {
      throw scheduleError(errors, error) ?? error;
    }
  });
}

/** The stored binding when it still fits the published types; `ScheduleBindingError` otherwise. */
async function boundSchedule(t: TenantContext): Promise<ScheduleBindings> {
  const state = await readScheduleBinding(t.db);
  if (state.bindings) return state.bindings;
  throw state.issues.length > 0
    ? new ScheduleBindingError('schedule_binding_stale', state.issues)
    : new ScheduleBindingError('schedule_not_bound');
}

/** The binding as `settings.get` answers it: what `bind` would refuse when none is stored. */
async function bindingOf(t: TenantContext) {
  const schema = await publishedSchema(t.db.tenantId);
  const state = await readScheduleBinding(t.db, schema);
  const issues = state.stored === null ? resolveScheduleBinding(schema).issues : state.issues;
  return {
    bound: state.bindings !== null,
    issues: issues.map((i) => ({ code: i.code, key: i.key })),
  };
}

/** The link as answered: the connection, the check's time and code; never a key or a URI. */
function calendlyOf(row: CalendlyRow | null) {
  return {
    connected: row !== null,
    connectionId: row?.connectionId ?? null,
    syncedAt: row?.syncedAt ? row.syncedAt.toISOString() : null,
    errorCode: row?.errorCode ?? null,
  };
}

/** The settings answer of `get` and `set`. */
async function settingsOf(t: TenantContext) {
  const settings = await readScheduleSettings(t.db);
  return {
    rules: settings.rules,
    version: settings.version,
    binding: await bindingOf(t),
    calendly: calendlyOf(await readCalendly(t.db)),
  };
}

/** The booking `id` when the caller's store returns it; `NotFoundError` otherwise. */
async function readableBooking(store: RecordStore, b: ScheduleBindings, id: string) {
  const row = await readable(store, b.schedule_booking.typeId, id);
  if (!row) throw new NotFoundError();
  return row;
}

export const schedule = {
  settings: {
    get: impl.schedule.settings.get.handler(async ({ context }) =>
      settingsOf(tenantContext(context)),
    ),

    set: impl.schedule.settings.set.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        await setScheduleSettings(t.db, t.actor, input.rules, input.expectedVersion);
        return settingsOf(t);
      });
    }),

    bind: impl.schedule.settings.bind.handler(async ({ context, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        await bindSchedule(t.db, t.actor, await publishedSchema(t.db.tenantId));
        return { binding: await bindingOf(t) };
      });
    }),
  },

  calendly: {
    connect: impl.schedule.calendly.connect.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        await connectCalendly(t.db, t.actor, {
          connectionId: input.connectionId,
          features: t.features,
        });
        return calendlyOf(await readCalendly(t.db));
      });
    }),

    disconnect: impl.schedule.calendly.disconnect.handler(async ({ context, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        await disconnectCalendly(t.db, t.actor);
        return calendlyOf(await readCalendly(t.db));
      });
    }),
  },

  calendars: {
    list: impl.schedule.calendars.list.handler(async ({ context, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, () =>
        listCalendarLink(t.db, t.actor, {
          features: t.features,
          // A call to the vendor writes (its record, a refreshed token): not while read-only.
          mayCall: stageRefusal({ effect: 'change' }, t.runtime.billing.stage) === null,
        }),
      );
    }),

    connect: impl.schedule.calendars.connect.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        if (!(await holdsGrant(t, 'config.edit.workflows'))) throw new ForbiddenError();
        return connectCalendar(t.db, t.actor, {
          connectionId: input.connectionId,
          userId: t.user.id,
          host: t.tenant.host,
          features: t.features,
        });
      });
    }),

    choose: impl.schedule.calendars.choose.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, () =>
        chooseCalendar(t.db, t.actor, {
          calendarId: input.calendarId,
          features: t.features,
          now: new Date(),
        }),
      );
    }),

    disconnect: impl.schedule.calendars.disconnect.handler(async ({ context, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, () => disconnectCalendar(t.db, t.actor));
    }),
  },

  slots: impl.schedule.slots.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    return guarded(errors, async () => {
      const bindings = await boundSchedule(t);
      const settings = await readScheduleSettings(t.db);
      const now = new Date();
      const slots = await scheduleSlots({
        store: t.store,
        bindings,
        settings,
        now,
        calendarBusy: await readCalendarBusy(t.db, t.features, now),
        ...(input.from !== undefined ? { from: new Date(input.from) } : {}),
        ...(input.days !== undefined ? { days: input.days } : {}),
      });
      return { timeZone: settings.rules.timeZone, slots };
    });
  }),

  book: impl.schedule.book.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    return guarded(errors, async () => {
      const bindings = await boundSchedule(t);
      const settings = await readScheduleSettings(t.db);
      const customer: BookingCustomer = { name: input.customer.name };
      if (input.customer.email !== undefined) customer.email = input.customer.email;
      if (input.customer.phone !== undefined) customer.phone = input.customer.phone;
      const now = new Date();
      return bookSlot({
        db: t.db,
        store: t.store,
        bindings,
        settings,
        actor: t.actor,
        now,
        calendarBusy: await readCalendarBusy(t.db, t.features, now),
        slotId: input.slotId,
        customer,
        title: input.title,
        ...(input.location !== undefined ? { location: input.location } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        commandId: input.commandId,
        source: 'manual',
      });
    });
  }),

  cancel: impl.schedule.cancel.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    return guarded(errors, async () => {
      const bindings = await boundSchedule(t);
      // A booking the caller cannot read is NOT_FOUND before anything is written, also when the
      // caller has no read right on the type at all.
      await readableBooking(t.store, bindings, input.bookingId);
      return cancelBooking({
        db: t.db,
        store: t.store,
        bindings,
        actor: t.actor,
        bookingId: input.bookingId,
        ...(input.commandId !== undefined ? { commandId: input.commandId } : {}),
      });
    });
  }),

  bookings: {
    upcoming: impl.schedule.bookings.upcoming.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        const bindings = await boundSchedule(t);
        const rows = await upcomingBookings({
          store: t.store,
          bindings,
          now: new Date(),
          limit: input.limit ?? UPCOMING_DEFAULT,
        });
        return { rows };
      });
    }),
  },
};
