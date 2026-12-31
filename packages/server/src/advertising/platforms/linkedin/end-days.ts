// End days (Q41.1591) and the first day of what is made (Q41.1593). Days are `YYYY-MM-DD` in UTC,
// `now` is an instant as ISO text in UTC, and `endAt` is LinkedIn's end in epoch milliseconds: the
// first instant that no longer belongs to the run, or null when there is none.

const DAY_MS = 86_400_000;

const isOver = (endAt: number | null, now: string) => endAt !== null && endAt <= Date.parse(now);

/**
 * Whether a new end day has to start the LinkedIn campaign again. Never when our row says that
 * somebody paused it: the word `COMPLETED` may hide that pause.
 */
export function startsAgain({
  word,
  endAt,
  pausedBy,
  now,
}: {
  word: string | null;
  endAt: number | null;
  pausedBy: string | null;
  now: string;
}): boolean {
  if (pausedBy !== null) return false;
  return word === 'COMPLETED' || (word === 'ACTIVE' && isOver(endAt, now));
}

/** Our row says that the group is paused and LinkedIn that it runs: nothing starts again below it. */
export function groupRefusal({
  rowPaused,
  word,
}: {
  rowPaused: boolean;
  word: string | null;
}): 'changed_outside' | null {
  return rowPaused && word === 'ACTIVE' ? 'changed_outside' : null;
}

/** Whether a new end day may be sent at all; asked before `startsAgain`. */
export function runRefusal({
  word,
  endAt,
  pausedBy,
  endDay,
  now,
}: {
  word: string | null;
  endAt: number | null;
  pausedBy: string | null;
  endDay: string;
  now: string;
}): 'end_day_over' | 'changed_outside' | null {
  const start = Date.parse(`${endDay}T00:00:00.000Z`);
  // Written so that a day or an instant that cannot be read is refused too. 30 February is no day,
  // though `Date.parse` reads it as one of March.
  const isDay = !Number.isNaN(start) && new Date(start).toISOString().slice(0, 10) === endDay;
  if (!isDay || !(start + DAY_MS > Date.parse(now))) return 'end_day_over';
  // The later end alone could start what somebody paused, even without a status beside it.
  return word === 'ACTIVE' && isOver(endAt, now) && pausedBy !== null ? 'changed_outside' : null;
}

/**
 * The first day of a create: the later of the plan's day and today, or the day that was written down
 * after LinkedIn found today too early.
 */
export function startDay({
  planDay,
  startDayDone,
  now,
}: {
  planDay: string;
  startDayDone: string | null;
  now: string;
}): string {
  if (startDayDone !== null) return startDayDone;
  const today = new Date(now).toISOString().slice(0, 10);
  return planDay > today ? planDay : today;
}

/** The last day lies before the first one. One day is a run. */
export function endsBefore(firstDay: string, endDay: string): boolean {
  return endDay < firstDay;
}
