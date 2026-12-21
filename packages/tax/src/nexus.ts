// The arithmetic of US economic nexus (autobuild/steps/T15J-contract.md, section 3; design R3):
// the date ranges a state's rule measures on a day, and whether totals per range reach the rule.
// The Gregorian calendar is done by hand, as the package may not use the clock or `Date`.
// Relative imports only; this file imports nothing.

export type NexusPeriodKind =
  | 'current_or_previous_calendar_year'
  | 'previous_calendar_year'
  | 'rolling_12_months'
  | 'previous_four_quarters';

/** The part of a pack's `NexusRule` that the arithmetic reads. */
export interface NexusRuleInput {
  /** USD minor units; `null` when the state has no sales threshold. */
  salesThreshold: number | null;
  transactionThreshold: number | null;
  combine: 'or' | 'and';
  period: NexusPeriodKind;
}

/** Days as `YYYY-MM-DD`, both included. */
export interface NexusRange {
  from: string;
  to: string;
}

export interface NexusTotal {
  range: NexusRange;
  sales: number;
  transactions: number;
}

const PERIODS: readonly string[] = [
  'current_or_previous_calendar_year',
  'previous_calendar_year',
  'rolling_12_months',
  'previous_four_quarters',
];

const DAY = /^\d{4}-\d{2}-\d{2}$/;

const MONTH_DAYS: readonly number[] = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function isLeap(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  return month === 2 && isLeap(year) ? 29 : (MONTH_DAYS[month - 1] as number);
}

function pad(n: number, width: number): string {
  let s = String(n);
  while (s.length < width) s = `0${s}`;
  return s;
}

function dayText(year: number, month: number, day: number): string {
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

/** The parts of a real day of the years `min` to 9999, or `null`. */
function parseDay(value: unknown, min: number): [number, number, number] | null {
  if (typeof value !== 'string' || !DAY.test(value)) return null;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (year < min || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    return null;
  }
  return [year, month, day];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** The date ranges that `rule.period` measures on `day` (1901-01-01 to 9999-12-31). */
export function nexusPeriod(rule: Pick<NexusRuleInput, 'period'>, day: string): NexusRange[] {
  if (!isObject(rule)) throw new TypeError('nexusPeriod: rule must be an object');
  const period = rule.period;
  if (typeof period !== 'string' || !PERIODS.includes(period)) {
    throw new RangeError(`nexusPeriod: unknown period ${String(period)}`);
  }
  const parts = parseDay(day, 1901);
  if (parts === null) throw new RangeError('nexusPeriod: day must be a day of 1901 to 9999');
  const [year, month, d] = parts;
  const previousYear: NexusRange = {
    from: dayText(year - 1, 1, 1),
    to: dayText(year - 1, 12, 31),
  };
  if (period === 'current_or_previous_calendar_year') {
    return [{ from: dayText(year, 1, 1), to: day }, previousYear];
  }
  if (period === 'previous_calendar_year') return [previousYear];
  if (period === 'rolling_12_months') {
    // The same day a year earlier (29 February reads as 28 February), then the day after it.
    let y = year - 1;
    let m = month;
    let n = Math.min(d, daysInMonth(y, m));
    if (n < daysInMonth(y, m)) {
      n += 1;
    } else if (m < 12) {
      m += 1;
      n = 1;
    } else {
      y += 1;
      m = 1;
      n = 1;
    }
    return [{ from: dayText(y, m, n), to: day }];
  }
  // previous_four_quarters: from the start of this quarter a year ago to the end of last quarter.
  const quarter = Math.floor((month - 1) / 3);
  const from = dayText(year - 1, quarter * 3 + 1, 1);
  const to =
    quarter === 0
      ? dayText(year - 1, 12, 31)
      : dayText(year, quarter * 3, daysInMonth(year, quarter * 3));
  return [{ from, to }];
}

function isThreshold(value: unknown): boolean {
  return value === null || (Number.isSafeInteger(value) && (value as number) >= 0);
}

/** Whether `totals` reach `rule`; names the range of the first total that does. */
export function nexusStatus(
  rule: NexusRuleInput,
  totals: readonly NexusTotal[],
): { reached: boolean; range: NexusRange | null } {
  if (!isObject(rule)) throw new TypeError('nexusStatus: rule must be an object');
  const { salesThreshold, transactionThreshold, combine, period } = rule;
  if (!isThreshold(salesThreshold)) {
    throw new RangeError('nexusStatus: salesThreshold must be null or a non-negative integer');
  }
  if (!isThreshold(transactionThreshold)) {
    throw new RangeError(
      'nexusStatus: transactionThreshold must be null or a non-negative integer',
    );
  }
  if (combine !== 'or' && combine !== 'and') {
    throw new RangeError("nexusStatus: combine must be 'or' or 'and'");
  }
  if (typeof period !== 'string' || !PERIODS.includes(period)) {
    throw new RangeError(`nexusStatus: unknown period ${String(period)}`);
  }
  if (!Array.isArray(totals)) throw new TypeError('nexusStatus: totals must be an array');
  // A hole anywhere is a TypeError before any total is checked (contract 3); each total and its
  // fields are then read once, so a getter cannot pass the checks with one value and be
  // evaluated with another (T15JS06), and the answer names the very range object read.
  const length = totals.length;
  for (let i = 0; i < length; i += 1) {
    if (!Object.hasOwn(totals, i)) {
      throw new TypeError(`nexusStatus: totals has a hole at ${i}`);
    }
  }
  const read: { range: NexusRange; sales: number; transactions: number }[] = [];
  for (let i = 0; i < length; i += 1) {
    const total: unknown = totals[i];
    if (!isObject(total)) throw new TypeError(`nexusStatus: totals[${i}] must be an object`);
    const { range, sales, transactions } = total;
    if (!isObject(range)) throw new TypeError(`nexusStatus: totals[${i}].range must be an object`);
    const { from, to } = range;
    if (parseDay(from, 1900) === null || parseDay(to, 1900) === null) {
      throw new RangeError(`nexusStatus: totals[${i}].range must hold two days of 1900 to 9999`);
    }
    if ((from as string) > (to as string)) {
      throw new RangeError(`nexusStatus: totals[${i}].range starts after it ends`);
    }
    if (!Number.isSafeInteger(sales)) {
      throw new RangeError(`nexusStatus: totals[${i}].sales must be an integer`);
    }
    if (!Number.isSafeInteger(transactions) || (transactions as number) < 0) {
      throw new RangeError(`nexusStatus: totals[${i}].transactions must be a non-negative integer`);
    }
    read.push({
      range: range as unknown as NexusRange,
      sales: sales as number,
      transactions: transactions as number,
    });
  }
  for (const total of read) {
    const s = salesThreshold === null ? null : total.sales >= salesThreshold;
    const t = transactionThreshold === null ? null : total.transactions >= transactionThreshold;
    let hit = false;
    if (s !== null && t !== null) hit = combine === 'or' ? s || t : s && t;
    else if (s !== null) hit = s;
    else if (t !== null) hit = t;
    if (hit) return { reached: true, range: total.range };
  }
  return { reached: false, range: null };
}
