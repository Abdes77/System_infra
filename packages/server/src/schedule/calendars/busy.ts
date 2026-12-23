// The busy time of the tenant's outside calendar, as the job `schedule.calendars.sync` (sync.ts)
// left it in `tenant.schedule_calendars.busy_cache` (TSCH2S04; autobuild/SPEC.md Q37.52): the
// required input `calendarBusy` of `scheduleSlots`, `scheduleSearch` and `bookSlot`. Nothing is
// asked of the calendar here.
import type { TenantDb } from '@erp/db';
import { type Interval, searchWindow } from '@erp/scheduling';
import { readScheduleSettings } from '../settings.ts';
import { scheduleRulesOf } from '../slots.ts';

export const CALENDARS_FEATURE = 'schedule.calendars';

/** The end of the span that stands for what the calendar was not asked about: the last instant. */
const NEVER = 8.64e15;

/**
 * The calendar's busy spans that end after `now`; none without the feature or a chosen calendar.
 * They are answered also when the last sync failed: an old calendar blocks more, never less. So
 * the time after the end of what the last read covered (`busy_until`) is busy too, as one span,
 * whenever a slot search at `now` reaches past it: nothing is known of that time, and a calendar
 * that has refused us for days would otherwise block less each day and in the end nothing
 * (F-3730). A calendar that was never read has no such end and blocks nothing.
 */
export async function readCalendarBusy(
  db: TenantDb,
  features: readonly string[],
  now: Date,
): Promise<Interval[]> {
  if (!features.includes(CALENDARS_FEATURE)) return [];
  const [row] = await db.read((tx) =>
    tx.query<{ busy: { start: string; end: string }[]; until: Date | null }>(
      `select busy_cache as busy, busy_until as until from tenant.schedule_calendars
        where tenant_id = $1::uuid and calendar_id is not null`,
      [tx.tenantId],
    ),
  );
  if (!row) return [];
  const spans: Interval[] = row.busy.map(({ start, end }) => ({
    start: Date.parse(start),
    end: Date.parse(end),
  }));
  if (row.until !== null) {
    const settings = await readScheduleSettings(db);
    const searched = searchWindow(scheduleRulesOf(settings), settings.rules.timeZone, now);
    const until = row.until.getTime();
    if (until < searched.end) spans.push({ start: until, end: NEVER });
  }
  return spans.filter((span) => span.end > now.getTime());
}
