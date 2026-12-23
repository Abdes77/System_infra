// The busy time of the tenant's outside calendar, as the job `schedule.calendars.sync` (sync.ts)
// left it in `tenant.schedule_calendars.busy_cache` (TSCH2S04; autobuild/SPEC.md Q37.52): the
// required input `calendarBusy` of `scheduleSlots`, `scheduleSearch` and `bookSlot`. Nothing is
// asked of the calendar here.
import type { TenantDb } from '@erp/db';
import type { Interval } from '@erp/scheduling';

export const CALENDARS_FEATURE = 'schedule.calendars';

/**
 * The calendar's busy spans that end after `now`; none without the feature or a chosen calendar.
 * They are answered also when the last sync failed: an old calendar blocks more, never less.
 */
export async function readCalendarBusy(
  db: TenantDb,
  features: readonly string[],
  now: Date,
): Promise<Interval[]> {
  if (!features.includes(CALENDARS_FEATURE)) return [];
  const [row] = await db.read((tx) =>
    tx.query<{ busy: { start: string; end: string }[] }>(
      `select busy_cache as busy from tenant.schedule_calendars
        where tenant_id = $1::uuid and calendar_id is not null`,
      [tx.tenantId],
    ),
  );
  return (row?.busy ?? [])
    .map(({ start, end }) => ({ start: Date.parse(start), end: Date.parse(end) }))
    .filter((span) => span.end > now.getTime());
}
