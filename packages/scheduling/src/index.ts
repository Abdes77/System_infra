// `@erp/scheduling`: the availability engine. Pure: no database, no network, no tenant; the
// rules, busy spans and clock are arguments (design part 37, M1).
export {
  busyIntervals,
  type CalendarEvent,
  type CalendarEventStatus,
  type Interval,
  overlaps,
} from './busy.ts';
export {
  type GoogleDateOrTime,
  type GoogleEvent,
  googleEventId,
  isGoogleBookingEvent,
  normalizeGoogleEvent,
} from './calendars/google.ts';
export {
  allDayDate,
  type GraphDateTime,
  type GraphEvent,
  normalizeGraphEvent,
  statusOf as graphStatusOf,
  utcInstant,
} from './calendars/microsoft.ts';
export { type HoursValues, hoursOn, type SpecialDay, usFederalHolidays } from './hours.ts';
export { type Preference, parsePreference, type SlotMoment } from './preference.ts';
export {
  type SchedulingValues,
  type SlotRules,
  STREET_WORDS,
  slotRules,
  type TravelRule,
  type TravelRuleMatch,
  travelRuleFor,
  zipCodeOf,
} from './rules.ts';
export {
  bufferedSpan,
  findSlot,
  freeSlots,
  lastBookableDate,
  parseSlotId,
  pickOffers,
  type Slot,
  type SlotSearch,
  searchWindow,
  slotIdOf,
} from './slots.ts';
export { inertLine, plainLine } from './text.ts';
export {
  addDays,
  clock,
  dayLabel,
  HOUR_MS,
  isValidTimeZone,
  type LocalMoment,
  localMoment,
  MINUTE_MS,
  meetingLabel,
  minutesOf,
  startOfLocalDay,
  type TimeInterval,
  timeOf,
  WEEKDAYS,
  type Weekday,
  type WeeklyHours,
  wallClockInstant,
  weekdayOf,
  zoneAbbreviation,
  zonedInstant,
} from './time.ts';
