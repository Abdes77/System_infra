// The defaults of the scheduling values, as the source's settings registry has them
// (https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1, packages/settings/src/registry/hours.ts and
// scheduling.ts): the starting point the availability cases override.
import type { SchedulingValues } from '../src/rules.ts';
import { WEEKDAYS, type Weekday, type WeeklyHours } from '../src/time.ts';

const WORKDAYS: readonly Weekday[] = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];

/** The same hours on the given days, closed on the others. */
export function sameHoursOn(days: readonly Weekday[], open: string, close: string): WeeklyHours {
  const hours = {} as Record<Weekday, { open: string; close: string }[]>;
  for (const day of WEEKDAYS) hours[day] = days.includes(day) ? [{ open, close }] : [];
  return hours;
}

export const DEFAULTS: SchedulingValues = {
  'hours.weekly': sameHoursOn(WORKDAYS, '08:00', '17:00'),
  'hours.holidays': [],
  'hours.us_federal_holidays': true,
  'scheduling.slot_minutes': 60,
  'scheduling.slot_interval_minutes': 30,
  'scheduling.buffer_before_minutes': 0,
  'scheduling.buffer_after_minutes': 30,
  'scheduling.min_lead_time_hours': 24,
  'scheduling.max_days_ahead': 14,
  'scheduling.hours_source': 'business_hours',
  'scheduling.custom_hours': sameHoursOn(WORKDAYS, '09:00', '16:00'),
  'scheduling.skip_holidays': true,
  'scheduling.max_meetings_per_day': null,
  'scheduling.arrival_window_minutes': null,
  'scheduling.travel_rules': [],
  'scheduling.tentative_events': 'busy',
  'scheduling.all_day_events': 'as_marked',
};
