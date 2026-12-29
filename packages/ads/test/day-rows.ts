// The rows of the days an item ran, as a caller keeps them (Q41.110): in order, one for each day. `itemAfter` and
// the helpers here keep them so, and a new day comes behind them or is one of the last.
import type { GuardItem } from '../src/guard.ts';

type Rows = GuardItem['days'];

export const copyOf = (days: Rows): Rows => days.map(({ day, maxMinor }) => ({ day, maxMinor }));

/** This budget was in force on the day too: of two budgets of one day the higher one counts. Changes `rows`. */
export function addRow(rows: Rows, day: string, minor: number): void {
  let n = rows.length;
  while (n > 0 && (rows[n - 1] as Rows[number]).day >= day) n -= 1;
  const known = rows[n];
  if (known?.day === day) known.maxMinor = Math.max(known.maxMinor, minor);
  else rows.splice(n, 0, { day, maxMinor: Math.max(0, minor) });
}
