// Days as numbers (spec Q41.203, points 1 and 5). The only file of `src` that may use `Date`, and
// only `Date.UTC` and `new Date(n)`: no clock and no time zone takes part.
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Days from 1970-01-01 to `day`, a text that `isDay` accepts. */
export function dayNumber(day: string): number {
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  return Date.UTC(year, month - 1, Number(day.slice(8, 10))) / 86400000;
}

/** Whether `text` is a day `YYYY-MM-DD` that exists in the calendar, from 1970 on. */
export function isDay(text: unknown): text is string {
  if (typeof text !== 'string' || !DAY.test(text) || text < '1970') return false;
  // `Date.UTC` carries a day or month that does not exist into the next one.
  const date = new Date(dayNumber(text) * 86400000);
  return (
    date.getUTCMonth() + 1 === Number(text.slice(5, 7)) &&
    date.getUTCDate() === Number(text.slice(8, 10))
  );
}
