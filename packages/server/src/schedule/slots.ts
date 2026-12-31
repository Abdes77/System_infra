// Free meeting times (step TSCHS05; docs/design/part-37.md M3 and 4; autobuild/SPEC.md Q37.35):
// computed on request from the tenant's meeting rules (settings.ts) and the busy spans of its
// bookings, never stored. The availability engine is `@erp/scheduling` (TSCHS01); this file only
// maps the settings onto its rules and reads the busy spans through the record store the caller
// gives (a member's own store, or the schedule's system store). The busy spans and the count per
// day follow the source's `ownBusy` and `perDay` (https://github.com/Abdes77/customer-support,
// branch claude/autobuild, commit 5e75fe36b576617e6b0c1c77781239d5c18196c1,
// packages/scheduling/src/server/bookings.ts): each held or confirmed booking of the bound type
// is busy with its buffered span.
import { ValidationError } from '@erp/db';
import type { ExprNode, RecordRow, RecordStore } from '@erp/records';
import {
  addDays,
  bufferedSpan,
  freeSlots,
  type Interval,
  localMoment,
  type SchedulingValues,
  type SlotRules,
  type SlotSearch,
  searchWindow,
  slotRules,
} from '@erp/scheduling';
import type { ScheduleBindings } from './binding.ts';
import type { ScheduleSettings } from './settings.ts';

/** One free time: `id` is `slotIdOf` of its start; times are ISO 8601 UTC. */
export interface ScheduleSlot {
  id: string;
  startsAt: string;
  endsAt: string;
}

/** The booking statuses that hold time. */
export const BUSY_STATUSES = ['held', 'confirmed'] as const;
/**
 * How the events of the outside calendar block time (`busyIntervals`): a tentative event is busy,
 * an all-day one is what it is marked as.
 */
export const CALENDAR_EVENT_RULES = {
  'scheduling.tentative_events': 'busy',
  'scheduling.all_day_events': 'as_marked',
} as const satisfies Partial<SchedulingValues>;
/** The page size of the busy read (the store's `LIST_LIMIT_MAX`). */
const PAGE = 200;

/**
 * The rules of `@erp/scheduling` for the tenant's meeting rules: its own weekly hours, no
 * holidays, no travel rule, no arrival window.
 */
export function scheduleRulesOf(settings: Pick<ScheduleSettings, 'rules'>): SlotRules {
  const { rules } = settings;
  const values: SchedulingValues = {
    'hours.weekly': rules.weekly,
    'hours.holidays': [],
    'hours.us_federal_holidays': false,
    'scheduling.slot_minutes': rules.meetingMinutes,
    'scheduling.slot_interval_minutes': rules.slotStepMinutes,
    'scheduling.buffer_before_minutes': rules.bufferBeforeMinutes,
    'scheduling.buffer_after_minutes': rules.bufferAfterMinutes,
    'scheduling.min_lead_time_hours': rules.minLeadHours,
    'scheduling.max_days_ahead': rules.maxDaysAhead,
    'scheduling.hours_source': 'custom',
    'scheduling.custom_hours': rules.weekly,
    'scheduling.skip_holidays': false,
    'scheduling.max_meetings_per_day': rules.maxPerDay,
    'scheduling.arrival_window_minutes': null,
    'scheduling.travel_rules': [],
    ...CALENDAR_EVENT_RULES,
  };
  return slotRules(values, { zip: null });
}

const field = (id: string) => ({ field: id });
const value = (v: string) => ({ value: v });

/**
 * The held and confirmed bookings of the bound type whose span meets `window`, read through
 * `store` page by page to the end of the window. Only records the store lets the caller read.
 */
export async function busyBookings(
  store: RecordStore,
  bindings: ScheduleBindings,
  window: Interval,
): Promise<RecordRow[]> {
  const b = bindings.schedule_booking;
  const f = b.fields;
  const filter: ExprNode = {
    op: 'and',
    args: [
      { op: 'in', left: field(f.status), right: BUSY_STATUSES.map(value) },
      { op: 'lt', left: field(f.starts_at), right: value(new Date(window.end).toISOString()) },
      { op: 'gt', left: field(f.ends_at), right: value(new Date(window.start).toISOString()) },
    ],
  };
  const rows: RecordRow[] = [];
  let cursor: string | undefined;
  for (;;) {
    const page = await store.list({
      typeId: b.typeId,
      filter: { v: 1, root: filter },
      sort: [{ field: f.starts_at, dir: 'asc' }],
      limit: PAGE,
      ...(cursor !== undefined ? { cursor } : {}),
    });
    rows.push(...page.rows);
    if (page.nextCursor === null) return rows;
    cursor = page.nextCursor;
  }
}

/** A booking's span, or null when its times are missing or not times. */
export function bookingSpan(
  row: Pick<RecordRow, 'values'>,
  bindings: ScheduleBindings,
): { start: Date; end: Date } | null {
  const f = bindings.schedule_booking.fields;
  const start = new Date(String(row.values[f.starts_at] ?? ''));
  const end = new Date(String(row.values[f.ends_at] ?? ''));
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return null;
  return { start, end };
}

/**
 * What `freeSlots` and `findSlot` of `@erp/scheduling` need: the rules and the busy spans, the
 * bookings' and those of the outside calendar (`readCalendarBusy` of calendars/busy.ts). The
 * calendar's are required, so no caller can leave them out unnoticed.
 */
export async function scheduleSearch(input: {
  store: RecordStore;
  bindings: ScheduleBindings;
  settings: Pick<ScheduleSettings, 'rules'>;
  now: Date;
  calendarBusy: readonly Interval[];
}): Promise<SlotSearch> {
  const { settings, now } = input;
  const rules = scheduleRulesOf(settings);
  const timeZone = settings.rules.timeZone;
  const rows = await busyBookings(input.store, input.bindings, searchWindow(rules, timeZone, now));
  const busy: Interval[] = [...input.calendarBusy];
  const bookingsPerDay = new Map<string, number>();
  for (const row of rows) {
    const span = bookingSpan(row, input.bindings);
    if (!span) continue;
    busy.push(bufferedSpan(rules, span.start, span.end));
    const date = localMoment(span.start, timeZone).date;
    bookingsPerDay.set(date, (bookingsPerDay.get(date) ?? 0) + 1);
  }
  return { rules, timeZone, now, busy, bookingsPerDay };
}

/**
 * The free slots from `from` (default `now`) on, of `days` local days counted from the local date
 * of `from` (default: up to the last bookable day), in time order. Ids come from `slotIdOf`.
 */
export async function scheduleSlots(input: {
  store: RecordStore;
  bindings: ScheduleBindings;
  settings: Pick<ScheduleSettings, 'rules'>;
  now: Date;
  calendarBusy: readonly Interval[];
  from?: Date;
  days?: number;
}): Promise<ScheduleSlot[]> {
  const { from, days } = input;
  const issues = [];
  if (from !== undefined && (!(from instanceof Date) || Number.isNaN(from.getTime()))) {
    issues.push({ path: 'from', code: 'invalid_date' });
  }
  if (days !== undefined && (!Number.isInteger(days) || days < 1)) {
    issues.push({ path: 'days', code: 'too_small' });
  }
  if (issues.length > 0) throw new ValidationError(issues);
  const search = await scheduleSearch(input);
  const start = from ?? input.now;
  const firstDate = localMoment(start, search.timeZone).date;
  const endDate = days === undefined ? null : addDays(firstDate, days);
  return freeSlots(search)
    .filter((slot) => Date.parse(slot.start) >= start.getTime())
    .filter((slot) => endDate === null || slot.date < endDate)
    .map((slot) => ({ id: slot.id, startsAt: slot.start, endsAt: slot.end }));
}
