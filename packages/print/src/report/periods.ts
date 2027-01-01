// The initial periods of a report page (design part 10, 2.23): the dates of a period on a day, and
// the variables a page starts with. Entry `@erp/print/report/periods`, loaded with the first
// page that has a `report.params` (`packages/runtime/src/render/periods.ts`), so it reaches neither
// the formula parser nor zod: types only, from anywhere (packages/print/test/report/
// periods-entry.test.ts). ./range.ts exports the periods on and shares the plain UTC dates and the
// `Intl` clock below.
import type { BlockNode } from '@erp/config';
import type { Scope } from '@erp/records/expr';
import { offeredNodes, throughNodes } from '../nodes.ts';
import type { ReportPeriod } from './settings/common.ts';

export const DAY_MS = 86_400_000;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The UTC midnight of a real date `YYYY-MM-DD` in epoch ms; `null` for anything else. */
export function dayMs(text: unknown): number | null {
  if (typeof text !== 'string') return null;
  const m = DATE.exec(text);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const at = new Date(0);
  at.setUTCFullYear(y, mo - 1, d);
  if (at.getUTCFullYear() !== y || at.getUTCMonth() !== mo - 1 || at.getUTCDate() !== d) {
    return null;
  }
  return at.getTime();
}

/** `YYYY-MM-DD` of a UTC midnight; `null` outside the years 0000 to 9999. */
export function dayText(ms: number): string | null {
  const iso = new Date(ms).toISOString();
  return /^\d{4}-/.test(iso) ? iso.slice(0, 10) : null;
}

/** The date of year `y`, month `m` (1 to 12, overflowing into other years) and day `d`. */
function ymd(y: number, m: number, d: number): number {
  const at = new Date(0);
  at.setUTCFullYear(y, m - 1, d);
  return at.getTime();
}

/** The same date a year earlier or later; 29 February becomes 28 February. */
export function shiftYear(ms: number, years: number): number {
  const at = new Date(ms);
  const [y, m, d] = [at.getUTCFullYear(), at.getUTCMonth() + 1, at.getUTCDate()];
  const last = new Date(ymd(y + years, m + 1, 0)).getUTCDate();
  return ymd(y + years, m, Math.min(d, last));
}

// ---------- time zones ----------

const zoneFormats = new Map<string, Intl.DateTimeFormat>();

/** The wall-clock parts formatter of a zone; `UTC` for a zone `Intl` does not know. */
export function zoneFormat(timeZone: string): Intl.DateTimeFormat {
  const known = zoneFormats.get(timeZone);
  if (known) return known;
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    format = zoneFormat('UTC');
  }
  zoneFormats.set(timeZone, format);
  return format;
}

/** The wall-clock time in the zone at an instant, written as if it were UTC (epoch ms). */
export function wallClock(instant: number, format: Intl.DateTimeFormat): number {
  const parts: Record<string, number> = {};
  for (const p of format.formatToParts(new Date(instant))) {
    if (p.type !== 'literal') parts[p.type] = Number(p.value);
  }
  const at = new Date(0);
  at.setUTCFullYear(parts.year ?? 1970, (parts.month ?? 1) - 1, parts.day ?? 1);
  at.setUTCHours(parts.hour ?? 0, parts.minute ?? 0, parts.second ?? 0, 0);
  return at.getTime();
}

/** The day (`YYYY-MM-DD`) it is in a zone at an instant (ISO); in UTC for a zone `Intl` does not know. */
export function dayIn(instant: string, timeZone: string): string {
  const at = Date.parse(instant);
  return new Date(wallClock(at, zoneFormat(timeZone))).toISOString().slice(0, 10);
}

// ---------- periods ----------

/**
 * The dates of an initial period of `report.params` on `today` (both inclusive); `null` for
 * `'none'` or a `today` that is no real date. `last12Months` is the twelve months up to and
 * including today: from the day after the same date a year earlier.
 */
export function periodOf(
  initial: ReportPeriod,
  today: string,
): { from: string; to: string } | null {
  const t = dayMs(today);
  if (t === null) return null;
  const now = new Date(t);
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth() + 1;
  const q = Math.floor((m - 1) / 3) * 3 + 1;
  const range = (start: number, end: number) => {
    const s = dayText(start);
    const e = dayText(end);
    return s !== null && e !== null ? { from: s, to: e } : null;
  };
  switch (initial) {
    case 'thisMonth':
      return range(ymd(y, m, 1), ymd(y, m + 1, 0));
    case 'lastMonth':
      return range(ymd(y, m - 1, 1), ymd(y, m, 0));
    case 'thisQuarter':
      return range(ymd(y, q, 1), ymd(y, q + 3, 0));
    case 'lastQuarter':
      return range(ymd(y, q - 3, 1), ymd(y, q, 0));
    case 'thisYear':
      return range(ymd(y, 1, 1), ymd(y, 12, 31));
    case 'lastYear':
      return range(ymd(y - 1, 1, 1), ymd(y - 1, 12, 31));
    case 'last12Months':
      return range(shiftYear(t, -1) + DAY_MS, t);
    case 'none':
      return null;
  }
}

type Vars = NonNullable<Scope['vars']>;

/** Every period, by name: `REPORT_PERIODS` stands beside the zod schemas. The type keeps it whole. */
const PERIODS: Readonly<Record<ReportPeriod, true>> = {
  thisMonth: true,
  lastMonth: true,
  thisQuarter: true,
  lastQuarter: true,
  thisYear: true,
  lastYear: true,
  last12Months: true,
  none: true,
};
const isPeriod = (value: unknown): value is ReportPeriod =>
  typeof value === 'string' && Object.hasOwn(PERIODS, value);

/** `NAME_PATTERN` of `@erp/config`, whose entry brings zod; the entry's test holds them equal. */
export const VARIABLE_NAME = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

/** Whether the page declares the variable and it is empty; a name `vars` does not hold is not declared. */
const isEmpty = (vars: Vars, name: string): boolean =>
  Object.hasOwn(vars, name) && (vars[name] ?? null) === null;

/**
 * The page variables with the initial period of every period item of every `report.params` of
 * the page set, for an item whose two variables are **both** null (spec default: the initial
 * period applies only then). `vars` holds every variable the page declares, empty ones as null: an
 * item that names one it does not hold is passed over, since no block may set it and an export that
 * sent it would be refused. The settings are read as stored; anything that is not a period item
 * with two variable names and a known period is passed over. `vars` itself is not changed.
 *
 * `sent` are the names of the variables a request gave (an export): an item one of whose two
 * variables was sent, also as empty, keeps both as they are, so "All time" and a single date stay
 * what the person chose. Absent, no variable counts as sent (the start of a page).
 *
 * A tab whose feature is not in `features` is passed over: nobody sees its bar. Absent, every tab
 * counts.
 */
export function withInitialPeriods(
  root: BlockNode,
  vars: Vars,
  today: string,
  sent: readonly string[] = [],
  features?: readonly string[],
): Vars {
  const out: Vars = { ...vars };
  const visit = (node: BlockNode): void => {
    if (node.type === 'report.params') {
      const items = (node.settings as { items?: unknown } | undefined)?.items;
      for (const item of Array.isArray(items) ? items : []) {
        if (typeof item !== 'object' || item === null) continue;
        const { kind, fromVar, toVar, initial } = item as Record<string, unknown>;
        if (kind !== 'period' || !isPeriod(initial)) continue;
        if (typeof fromVar !== 'string' || typeof toVar !== 'string') continue;
        if (!VARIABLE_NAME.test(fromVar) || !VARIABLE_NAME.test(toVar)) continue;
        if (sent.includes(fromVar) || sent.includes(toVar)) continue;
        if (!isEmpty(out, fromVar) || !isEmpty(out, toVar)) continue;
        const period = periodOf(initial, today);
        if (!period) continue;
        out[fromVar] = period.from;
        out[toVar] = period.to;
      }
    }
    for (const child of features ? offeredNodes(node, features) : throughNodes(node)) visit(child);
  };
  visit(root);
  return out;
}
