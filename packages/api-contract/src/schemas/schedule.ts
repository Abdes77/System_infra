// The meeting rules of the schedule (autobuild/SPEC.md Q37.33, step TSCHS04b): one zod schema
// shared by the server (`packages/server/src/schedule/settings.ts`) and the API contract. Limits
// and defaults are those of the keys of the same meaning in the source's
// `packages/settings/src/registry/scheduling.ts` (`scheduling.slot_minutes`,
// `.slot_interval_minutes`, `.buffer_before_minutes`, `.buffer_after_minutes`,
// `.min_lead_time_hours`, `.max_days_ahead`, `.max_meetings_per_day`, `.custom_hours`). The time
// zone has no key there (the source takes it from the business) and starts as UTC.
import { z } from 'zod';

export const WEEKDAYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/** Most open intervals of one weekday. */
export const SCHEDULE_INTERVALS_MAX = 4;

const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const minutesOf = (time: string): number =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** True when `Intl.DateTimeFormat` knows `zone` as a named (IANA) zone, not as an offset. */
export function isKnownTimeZone(zone: string): boolean {
  if (zone.length === 0 || zone.length > 64 || /^[+-]/.test(zone)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

export const timeZoneSchema = z.string().refine(isKnownTimeZone, 'unknown time zone');

const timeSchema = z.string().regex(TIME, 'time must be HH:MM');

/** A whole number of minutes or hours or days, a multiple of `step` when `step` is given. */
const whole = (min: number, max: number, step = 1) =>
  z
    .number()
    .int()
    .min(min)
    .max(max)
    .refine((n) => n % step === 0, `must be a multiple of ${step}`);

export const intervalSchema = z.strictObject({ open: timeSchema, close: timeSchema });
export type ScheduleInterval = z.infer<typeof intervalSchema>;

/** Up to four intervals, each open before its close, none overlapping another. */
export const dayIntervalsSchema = z
  .array(intervalSchema)
  .max(SCHEDULE_INTERVALS_MAX)
  .superRefine((intervals, ctx) => {
    intervals.forEach((interval, index) => {
      if (TIME.test(interval.open) && TIME.test(interval.close)) {
        if (minutesOf(interval.open) >= minutesOf(interval.close)) {
          ctx.addIssue({ code: 'custom', path: [index, 'close'], message: 'close before open' });
        }
      }
    });
    const valid = intervals
      .map((interval, index) => ({ interval, index }))
      .filter(
        ({ interval }) =>
          TIME.test(interval.open) &&
          TIME.test(interval.close) &&
          minutesOf(interval.open) < minutesOf(interval.close),
      )
      .sort((a, b) => minutesOf(a.interval.open) - minutesOf(b.interval.open));
    for (let i = 1; i < valid.length; i++) {
      const before = valid[i - 1];
      const after = valid[i];
      if (before && after && minutesOf(after.interval.open) < minutesOf(before.interval.close)) {
        ctx.addIssue({ code: 'custom', path: [after.index, 'open'], message: 'overlap' });
      }
    }
  });

export type ScheduleWeekly = Record<Weekday, ScheduleInterval[]>;

/** Monday to Friday 09:00 to 16:00, as the source's `scheduling.custom_hours`. */
export const defaultWeekly = (): ScheduleWeekly => {
  const weekly = {} as ScheduleWeekly;
  for (const day of WEEKDAYS) {
    weekly[day] = ['saturday', 'sunday'].includes(day) ? [] : [{ open: '09:00', close: '16:00' }];
  }
  return weekly;
};

export const weeklySchema = z.strictObject(
  Object.fromEntries(WEEKDAYS.map((day) => [day, dayIntervalsSchema])) as Record<
    Weekday,
    typeof dayIntervalsSchema
  >,
);

/** The schedule's meeting rules. A missing key takes its default. */
export const scheduleRulesSchema = z.strictObject({
  timeZone: timeZoneSchema.default('UTC'),
  weekly: weeklySchema.default(defaultWeekly),
  /** `scheduling.slot_minutes` */
  meetingMinutes: whole(10, 480, 5).default(60),
  /** `scheduling.slot_interval_minutes` */
  slotStepMinutes: whole(5, 240, 5).default(30),
  /** `scheduling.buffer_before_minutes` */
  bufferBeforeMinutes: whole(0, 240, 5).default(0),
  /** `scheduling.buffer_after_minutes` */
  bufferAfterMinutes: whole(0, 240, 5).default(30),
  /** `scheduling.min_lead_time_hours` */
  minLeadHours: whole(0, 720).default(24),
  /** `scheduling.max_days_ahead` */
  maxDaysAhead: whole(1, 180).default(14),
  /** `scheduling.max_meetings_per_day`: null is no limit. */
  maxPerDay: whole(1, 50).nullable().default(null),
});
export type ScheduleRules = z.output<typeof scheduleRulesSchema>;
export type ScheduleRulesInput = z.input<typeof scheduleRulesSchema>;
export type ScheduleRulesKey = keyof ScheduleRules;
