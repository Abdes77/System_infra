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
 * How long a chosen calendar may wait for its first read before it blocks every time (F-3732).
 * `choose` queues that read at once and it takes seconds; a queue that tries a failed run again
 * needs longer. Measured on the database's clock from the row's last change (`updated_at`).
 */
export const FIRST_READ_GRACE_SECONDS = 120;

/**
 * The calendar's busy spans that end after `now`; none without the feature or a chosen calendar.
 * They are answered also when the last sync failed: an old calendar blocks more, never less. So
 * the time after the end of what the last read covered (`busy_until`) is busy too, as one span,
 * whenever a slot search at `now` reaches past it: nothing is known of that time, and a calendar
 * that has refused us for days would otherwise block less each day and in the end nothing
 * (F-3730). A calendar whose first read was refused blocks everything, for the same reason. One
 * that was only just chosen, neither read nor refused yet, blocks nothing: its first read is queued.
 * When that read has still not worked after `FIRST_READ_GRACE_SECONDS` it blocks everything too
 * (F-3732): a failure that may pass (a timeout, `http_503`, `http_429`) stores no code, so a vendor
 * that stays down, or a queue that stands still, would otherwise leave the calendar unread and
 * every time free for as long as it lasts.
 */
export async function readCalendarBusy(
  db: TenantDb,
  features: readonly string[],
  now: Date,
): Promise<Interval[]> {
  if (!features.includes(CALENDARS_FEATURE)) return [];
  const [row] = await db.read((tx) =>
    tx.query<{
      busy: { start: string; end: string }[];
      until: Date | null;
      refused: boolean;
      overdue: boolean;
    }>(
      `select busy_cache as busy, busy_until as until, error_code is not null as refused,
              updated_at < now() - make_interval(secs => $2::int) as overdue
         from tenant.schedule_calendars
        where tenant_id = $1::uuid and calendar_id is not null`,
      [tx.tenantId, FIRST_READ_GRACE_SECONDS],
    ),
  );
  if (!row) return [];
  const spans: Interval[] = row.busy.map(({ start, end }) => ({
    start: Date.parse(start),
    end: Date.parse(end),
  }));
  if (row.until === null) {
    if (row.refused || row.overdue) spans.push({ start: now.getTime(), end: NEVER });
  } else {
    const settings = await readScheduleSettings(db);
    const searched = searchWindow(scheduleRulesOf(settings), settings.rules.timeZone, now);
    const until = row.until.getTime();
    if (until < searched.end) spans.push({ start: until, end: NEVER });
  }
  return spans.filter((span) => span.end > now.getTime());
}
