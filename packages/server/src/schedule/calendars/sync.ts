// The job `schedule.calendars.sync` (TSCH2S04; docs/design/part-37.md 4; autobuild/SPEC.md Q37.52
// and Q37.55): the tenant's chosen Google or Microsoft calendar and the schedule kept in step. It
// runs every 300 seconds and on `schedule.confirm`, `schedule.cancel` and
// `schedule.calendars.changed`. Every call goes through the provider layer (provider.ts), with no
// transaction open. A tenant without a chosen calendar does nothing.
//
// 1. The busy cache (not in a run started by a confirm or a cancel): the calendar's events from
//    now to the end of the last bookable day, 14 days at least, become the spans `readCalendarBusy`
//    answers. Only times are stored. The event of one of the tenant's own bookings is left out while
//    it lies inside that booking's time (`bookings` of `busyEvents`).
// 2. The events, one hold at a time, at most 20 a run: a confirmed manual or AI booking that has
//    not ended gets its event, a cancelled one loses it. Each hold is read when its turn comes, and
//    both writes are safe to repeat, so runs at the same time make one event and delete it once. A
//    hold cancelled while its event was made keeps the id, and a later run deletes the event.
//    A run writes to holds only while its calendar is still the tenant's: when another is chosen
//    meanwhile (link.ts), it stops and deletes the event it was making.
// The cache comes first: a booking whose event keeps failing must not leave the calendar unread.
//
// A failed call: a transient one is thrown and the queue tries the run again; when it is a call for
// an event, the run first goes on to the next holds, so one booking whose event always fails holds
// back no other, and it ends at once after three in a row (`writeEvents`). One about the event
// (`aboutTheEvent`) stores its code in the hold's `calendar_error_code`, so the hold is not taken
// again and the next one is; any other stores its code in the calendar's `error_code`: the cache
// stays as it is, and the next scheduled run tries again by itself. It ends the run (a refused
// sign-in, a connection that is off), unless only the busy time cannot be read (`BUSY_ONLY`: an
// answer that cannot be read, too many events): the events of the bookings are still written.
//
// The writes are committed with `commitChange(ctx.db, ...)`, not `ctx.commit`, which records the
// event of the run done with its first write: a run tried again, or continued, would do nothing.
import {
  type Change,
  commitChange,
  type JsonObject,
  platformApi,
  type TenantWriteTx,
} from '@erp/db';
import type { JobContext, JobResult } from '@erp/jobs';
import type { RecordRow } from '@erp/records';
import { busyIntervals, type Interval, inertLine, searchWindow } from '@erp/scheduling';
import { type RecordReaction, registerRecordReaction } from '../../assistant/reactions.ts';
import { MAX_TITLE } from '../../connectors/index.ts';
import { readScheduleBinding, type ScheduleBindings, scheduleTypeIdsOf } from '../binding.ts';
import type { HoldSource } from '../holds.ts';
import { ScheduleBindingError, scheduleRecords } from '../records.ts';
import { readScheduleSettings } from '../settings.ts';
import { bookingSpan, CALENDAR_EVENT_RULES, scheduleRulesOf } from '../slots.ts';
import { scheduleText } from '../text.ts';
import { CALENDARS_FEATURE } from './busy.ts';
import {
  type CalendarCall,
  CalendarCallError,
  type CalendarEventDraft,
  type CalendarProvider,
  calendarCall,
  calendarProvider,
} from './provider.ts';

export const SCHEDULE_CALENDARS_SYNC_JOB = 'schedule.calendars.sync';
/** How often the sync runs for every tenant with `schedule.calendars`. */
export const CALENDARS_SYNC_EVERY_SECONDS = 300;
/** A calendar was connected or chosen: the sync runs at once. */
export const SCHEDULE_CALENDARS_CHANGED = 'schedule.calendars.changed';
/** The events of a booking that changed: such a run only writes events. */
export const BOOKING_CONFIRMED = 'schedule.confirm';
export const BOOKING_CANCELLED = 'schedule.cancel';
const BOOKING_TOPICS: readonly string[] = [BOOKING_CONFIRMED, BOOKING_CANCELLED];
/** The most events one run creates or deletes. */
export const EVENT_BATCH = 20;
/** After this many holds in a row whose call failed in a way that may pass, the run ends. */
export const MAX_FAILED_IN_A_ROW = 3;
/** The most spans the cache holds. */
export const MAX_BUSY_SPANS = 2000;

// The assistant asks before it saves a booking: this job polls the confirmed ones and writes title,
// times and customer into a calendar outside the workspace. A stale binding counts, as in
// `../sweep.ts`: bound again, the job acts on what was saved meanwhile.
export const calendarsReact: RecordReaction = async (ctx, typeId) => {
  if (!ctx.features.includes(CALENDARS_FEATURE)) return false;
  const { stored } = await readScheduleBinding(ctx.db, ctx.schema);
  return stored !== null && Object.values(scheduleTypeIdsOf(stored)).includes(typeId);
};
registerRecordReaction('schedule.calendars', calendarsReact);

const DAY_MS = 24 * 3_600_000;
/** The calendar is read at least this far ahead. */
const BUSY_AHEAD_MS = 14 * DAY_MS;
/** No further event is started after this long: a run has 20 seconds. */
const EVENTS_BUDGET_MS = 8_000;
const AGAIN_AFTER_SECONDS = 1;
/** The longest event id a hold keeps (`schedule_holds_calendar_event_id_len`). */
const MAX_EVENT_ID = 500;

interface CalendarRow extends Record<string, unknown> {
  connectionId: string;
  provider: string;
  calendarId: string;
}

interface Run {
  ctx: JobContext;
  row: CalendarRow;
  provider: CalendarProvider;
  call: CalendarCall;
  now: Date;
}

interface HoldToSync extends Record<string, unknown> {
  bookingId: string;
  state: 'confirmed' | 'cancelled';
  source: HoldSource;
  callerKind: string | null;
  eventId: string | null;
}

/** One write of the run; `detail` (the audit row and the event) holds ids and codes only. */
function write<T>(
  ctx: JobContext,
  action: 'schedule.calendars.synced' | 'schedule.calendars.event',
  object: Change<T>['object'],
  detail: JsonObject,
  apply: (tx: TenantWriteTx) => Promise<T>,
): Promise<T> {
  if (ctx.signal.aborted)
    return Promise.reject(new Error(`${SCHEDULE_CALENDARS_SYNC_JOB}: cut off`));
  return commitChange(ctx.db, {
    actor: ctx.actor,
    action,
    object,
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => detail,
    events: () => [{ topic: action, payload: detail }],
  });
}

/** A write to the calendar's row, only while it still names the run's connection and calendar. */
const writeRow = (run: Run, detail: JsonObject, set: string, values: unknown[], where = '') =>
  write(
    run.ctx,
    'schedule.calendars.synced',
    { kind: 'schedule_calendar', id: run.row.connectionId },
    { connectionId: run.row.connectionId, ...detail },
    (tx) =>
      tx.query(
        `update tenant.schedule_calendars set ${set}
          where tenant_id = $1::uuid and connection_id = $2::uuid and calendar_id = $3 ${where}`,
        [tx.tenantId, run.row.connectionId, run.row.calendarId, ...values],
      ),
  );

/**
 * A write to the event columns of one hold; null, and nothing written, when the tenant's calendar
 * is no longer the run's. The calendar's row is locked first, as `chooseCalendar` does, so the
 * event of the old calendar is never kept on a hold that waits for its event in the new one.
 */
const writeHoldEvent = <T>(
  run: Run,
  hold: HoldToSync,
  detail: JsonObject,
  apply: (tx: TenantWriteTx) => Promise<T>,
): Promise<T | null> =>
  write(
    run.ctx,
    'schedule.calendars.event',
    { kind: 'schedule_booking', id: hold.bookingId },
    { bookingId: hold.bookingId, ...detail },
    async (tx) => {
      const chosen = await tx.query(
        `select 1 from tenant.schedule_calendars
          where tenant_id = $1::uuid and connection_id = $2::uuid and calendar_id = $3
          for share`,
        [tx.tenantId, run.row.connectionId, run.row.calendarId],
      );
      return chosen.length === 0 ? null : apply(tx);
    },
  );

/**
 * The spans clipped to `window`, in order and merged. Past `MAX_BUSY_SPANS` the rest becomes one
 * span: it blocks more, never less.
 */
export function mergedSpans(spans: readonly Interval[], window: Interval): Interval[] {
  const out: { start: number; end: number }[] = [];
  const clipped = spans
    .map((s) => ({ start: Math.max(s.start, window.start), end: Math.min(s.end, window.end) }))
    .filter((s) => s.end > s.start)
    .sort((a, b) => a.start - b.start);
  for (const span of clipped) {
    const last = out.at(-1);
    if (last && (span.start <= last.end || out.length === MAX_BUSY_SPANS)) {
      last.end = Math.max(last.end, span.end);
    } else {
      out.push(span);
    }
  }
  return out;
}

/** The times of the tenant's bookings that meet `window`, by the id of their event, any state. */
async function bookedEvents(run: Run, from: Date, to: Date): Promise<Map<string, Interval>> {
  const rows = await run.ctx.db.read((tx) =>
    tx.query<{ eventId: string; startsAt: Date; endsAt: Date }>(
      `select calendar_event_id as "eventId", starts_at as "startsAt", ends_at as "endsAt"
         from tenant.schedule_holds
        where tenant_id = $1::uuid and calendar_event_id is not null
          and ends_at > $2::timestamptz and starts_at < $3::timestamptz`,
      [tx.tenantId, from.toISOString(), to.toISOString()],
    ),
  );
  return new Map(
    rows.map((r) => [r.eventId, { start: r.startsAt.getTime(), end: r.endsAt.getTime() }]),
  );
}

/** Reads the calendar and stores its busy time. An older run never replaces a newer one's. */
async function refreshBusy(run: Run): Promise<void> {
  const { now: from, row } = run;
  const settings = await readScheduleSettings(run.ctx.db);
  const { timeZone } = settings.rules;
  const lastDay = searchWindow(scheduleRulesOf(settings), timeZone, from).end;
  const to = new Date(Math.max(from.getTime() + BUSY_AHEAD_MS, lastDay));
  const bookings = await bookedEvents(run, from, to);
  const events = await run.provider.busyEvents(run.call, {
    calendarId: row.calendarId,
    from,
    to,
    bookings,
  });
  const spans = mergedSpans(busyIntervals(events, CALENDAR_EVENT_RULES, timeZone), {
    start: from.getTime(),
    end: to.getTime(),
  });
  const iso = (ms: number) => new Date(ms).toISOString();
  await writeRow(
    run,
    { result: 'synced' },
    `busy_cache = $4::jsonb, busy_from = $5::timestamptz, busy_until = $6::timestamptz,
     synced_at = $5::timestamptz, error_code = null, updated_at = now()`,
    [
      JSON.stringify(spans.map((s) => ({ start: iso(s.start), end: iso(s.end) }))),
      from.toISOString(),
      to.toISOString(),
    ],
    'and (synced_at is null or synced_at <= $5::timestamptz)',
  );
}

/** Failures of the busy read that say nothing about the connection. */
const BUSY_ONLY: readonly string[] = [
  'invalid_answer',
  'response_too_large',
  'schedule_calendar_too_many_events',
];

/** Stores the code of a refusal on the calendar's row; the cache stays. */
const writeRefusal = (run: Run, code: string) =>
  writeRow(run, { result: 'refused', code }, 'error_code = $4, updated_at = now()', [code]);

/** `refreshBusy`; a failure of `BUSY_ONLY` is stored and does not end the run. */
async function refreshBusyOrKeep(run: Run): Promise<void> {
  try {
    await refreshBusy(run);
  } catch (error) {
    if (!(error instanceof CalendarCallError) || !BUSY_ONLY.includes(error.code)) throw error;
    await writeRefusal(run, error.code);
  }
}

/** Whether a failed call is about the one event, so that another one may still be written. */
const aboutTheEvent = (code: string): boolean =>
  code === 'invalid_input' ||
  code === 'schedule_calendar_event_deleted' ||
  code === 'schedule_calendar_event_id' ||
  (/^http_4\d\d$/.test(code) && code !== 'http_401' && code !== 'http_403');

/** The event of a booking: its title and times, who it is with and who booked it; nothing else. */
export function draftOf(
  hold: Pick<HoldToSync, 'source' | 'callerKind'>,
  record: Pick<RecordRow, 'values'>,
  bindings: ScheduleBindings,
  timeZone: string,
): CalendarEventDraft {
  const span = bookingSpan(record, bindings);
  if (span === null) throw new CalendarCallError('invalid_input', false);
  const { fields } = bindings.schedule_booking;
  const textOf = (id: string, max?: number) => {
    const value = record.values[id];
    return inertLine(typeof value === 'string' ? value : null, max);
  };
  const lines = (['name', 'phone', 'email'] as const).flatMap((key) => {
    const value = textOf(fields[`customer_${key}`]);
    return value === '' ? [] : [scheduleText(`event.${key}`, { value })];
  });
  const by =
    hold.callerKind === 'website_visitor' ? 'website' : hold.source === 'ai' ? 'ai' : 'member';
  return {
    title: textOf(fields.title, MAX_TITLE) || scheduleText('event.title'),
    description: [...lines, scheduleText(`event.bookedBy.${by}`)].join('\n'),
    location: null,
    start: span.start,
    end: span.end,
    timeZone,
  };
}

/** Makes the event of `draft` and keeps its id on the hold, whatever the hold's state is by then. */
async function createEvent(run: Run, hold: HoldToSync, event: CalendarEventDraft): Promise<void> {
  const { calendarId } = run.row;
  const { bookingId } = hold;
  const { id } = await run.provider.createEvent(run.call, { calendarId, bookingId, event });
  const kept =
    id.length <= MAX_EVENT_ID &&
    (await writeHoldEvent(run, hold, { result: 'created' }, async (tx) => {
      const stored = await tx.query(
        `update tenant.schedule_holds set calendar_event_id = $3, calendar_error_code = null
          where tenant_id = $1::uuid and booking_id = $2::uuid and calendar_event_id is null
          returning booking_id`,
        [tx.tenantId, bookingId, id],
      );
      if (stored.length > 0) return true;
      // Another run stored it first.
      const same = await tx.query(
        `select 1 from tenant.schedule_holds
          where tenant_id = $1::uuid and booking_id = $2::uuid and calendar_event_id = $3`,
        [tx.tenantId, bookingId, id],
      );
      return same.length > 0;
    }));
  if (kept) return;
  // An event no hold names would stay for ever.
  await run.provider.deleteEvent(run.call, { calendarId, eventId: id });
  if (id.length > MAX_EVENT_ID) throw new CalendarCallError('schedule_calendar_event_id', false);
}

/** Deletes the event of a cancelled hold and forgets its id. */
async function deleteEvent(run: Run, hold: HoldToSync, eventId: string): Promise<void> {
  await run.provider.deleteEvent(run.call, { calendarId: run.row.calendarId, eventId });
  await writeHoldEvent(run, hold, { result: 'deleted' }, (tx) =>
    tx.query(
      `update tenant.schedule_holds set calendar_event_id = null
        where tenant_id = $1::uuid and booking_id = $2::uuid and calendar_event_id = $3`,
      [tx.tenantId, hold.bookingId, eventId],
    ),
  );
}

/**
 * Creates and deletes the events that are due; true when more are left. A failure that may pass
 * does not stop at its hold: the next one is taken, and the first such failure is thrown at the end
 * of the batch or after `MAX_FAILED_IN_A_ROW` of them in a row. Any other failure that is not about
 * the event (a refused sign-in) is thrown at once.
 */
async function writeEvents(run: Run): Promise<boolean> {
  const { ctx } = run;
  let records: Awaited<ReturnType<typeof scheduleRecords>> | null = null;
  try {
    records = await scheduleRecords(ctx.tenantId);
  } catch (error) {
    // Without a binding no booking can be read; the events of cancelled ones still go.
    if (!(error instanceof ScheduleBindingError)) throw error;
  }
  const typeId = records?.bindings.schedule_booking.typeId ?? null;
  const { timeZone } = (await readScheduleSettings(ctx.db)).rules;
  const started = Date.now();
  const seen: string[] = [];
  let wrote = false;
  let failed: CalendarCallError | null = null;
  let failedInARow = 0;
  const end = (more: boolean): boolean => {
    if (failed !== null) throw failed;
    return more;
  };
  for (;;) {
    const [hold] = await ctx.db.read((tx) =>
      tx.query<HoldToSync>(
        `select booking_id as "bookingId", state, source, caller_kind as "callerKind",
                calendar_event_id as "eventId"
           from tenant.schedule_holds
          where tenant_id = $1::uuid and calendar_error_code is null
            and booking_id <> all($2::uuid[])
            and ((state = 'cancelled' and calendar_event_id is not null)
                 or (state = 'confirmed' and calendar_event_id is null and ends_at > $3::timestamptz
                     and source in ('manual', 'ai') and type_id = $4::uuid))
            and exists (select 1 from tenant.schedule_calendars
                         where tenant_id = $1::uuid and connection_id = $5::uuid
                           and calendar_id = $6)
          order by created_at, booking_id
          limit 1`,
        [
          tx.tenantId,
          seen,
          run.now.toISOString(),
          typeId,
          run.row.connectionId,
          run.row.calendarId,
        ],
      ),
    );
    if (hold === undefined) return end(false);
    // One call that timed out uses the whole budget. When it was the first of the run, one more
    // hold is taken: every run would stop at the same one otherwise.
    const spent = Date.now() - started > EVENTS_BUDGET_MS && (wrote || failedInARow !== 1);
    // More are left. A run that wrote nothing is not continued: the next one finds the same holds.
    if (seen.length === EVENT_BATCH || spent) return end(wrote);
    seen.push(hold.bookingId);
    try {
      if (hold.eventId !== null) {
        await deleteEvent(run, hold, hold.eventId);
      } else {
        const bindings = records?.bindings;
        const record = typeId && (await records?.store.get(typeId, hold.bookingId));
        // The record went or was cancelled and the hold not yet: `schedule.holds.sweep` follows.
        if (!bindings || !record) continue;
        if (record.values[bindings.schedule_booking.fields.status] === 'cancelled') continue;
        await createEvent(run, hold, draftOf(hold, record, bindings, timeZone));
      }
    } catch (error) {
      if (!(error instanceof CalendarCallError)) throw error;
      if (error.transient) {
        failed ??= error;
        failedInARow += 1;
        if (failedInARow === MAX_FAILED_IN_A_ROW) throw failed;
        continue;
      }
      if (!aboutTheEvent(error.code)) throw error;
      const { code } = error;
      await writeHoldEvent(run, hold, { result: 'failed', code }, (tx) =>
        tx.query(
          `update tenant.schedule_holds set calendar_error_code = $3
            where tenant_id = $1::uuid and booking_id = $2::uuid
              and calendar_event_id is not distinct from $4`,
          [tx.tenantId, hold.bookingId, code, hold.eventId],
        ),
      );
    }
    wrote = true;
    failedInARow = 0;
  }
}

/** The handler of `schedule.calendars.sync`. */
export async function syncCalendars(
  ctx: JobContext,
  clock: () => Date = () => new Date(),
): Promise<JobResult> {
  const now = clock();
  const features = (await platformApi().tenant_runtime(ctx.tenantId))?.features ?? [];
  if (!features.includes(CALENDARS_FEATURE)) return undefined;
  const [row] = await ctx.db.read((tx) =>
    tx.query<CalendarRow>(
      `select connection_id as "connectionId", provider, calendar_id as "calendarId"
         from tenant.schedule_calendars
        where tenant_id = $1::uuid and calendar_id is not null`,
      [tx.tenantId],
    ),
  );
  const provider = row && calendarProvider(row.provider);
  if (!row || !provider) return undefined;
  const call = calendarCall(ctx.db, ctx.actor, { connectionId: row.connectionId, features });
  const run: Run = { ctx, row, provider, call, now };
  try {
    if (!BOOKING_TOPICS.includes(ctx.event?.topic ?? '')) await refreshBusyOrKeep(run);
    const more = await writeEvents(run);
    return more ? { again: { afterSeconds: AGAIN_AFTER_SECONDS } } : undefined;
  } catch (error) {
    if (!(error instanceof CalendarCallError) || error.transient) throw error;
    await writeRefusal(run, error.code);
    return undefined;
  }
}
