// The month the calendar declares before it renders (`BlockDefinition.data`), with the bounds
// typed for a start field in UTC. It gives what `rangeBounds(monthBounds(today), kind, 'UTC')` of
// `model.ts` gives (test/calendar/month.test.ts holds them equal), without importing `model.ts`:
// the shell loads the definition, and `model.ts` belongs to the component's chunk.

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/**
 * The 1st of the month of `today` (`YYYY-MM-DD`) and the 1st of the next month (exclusive): days
 * for a `date` field, the instants of their UTC midnight for a `dateTime` field.
 */
export function utcMonthBounds(
  today: string,
  kind: 'date' | 'dateTime',
): { start: string; end: string } {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const start = `${pad(year, 4)}-${pad(month)}-01`;
  const end = month === 12 ? `${pad(year + 1, 4)}-01-01` : `${pad(year, 4)}-${pad(month + 1)}-01`;
  if (kind === 'date') return { start, end };
  return { start: `${start}T00:00:00.000Z`, end: `${end}T00:00:00.000Z` };
}
