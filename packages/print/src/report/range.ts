// Date ranges of the report blocks (design part 10, 2.23 and 10.2). A block with a `range` reads
// its two page variables (dates, both inclusive) and adds two conditions with literal values to
// its own filter: `gte` the first day and `lt` the day after the last, as `YYYY-MM-DD` for a date
// field and as stored instants (midnight in the person's time zone, in UTC) for a date-time
// field. The range conditions are always the last members of a top-level `and`, the block's own
// filter its first member: the shape TS9 recognises. Plain UTC dates and `Intl` only.
import { type BlockNode, NAME_PATTERN, type ResolvedRecordType } from '@erp/config';
import type { Expr, ExprNode, Operand, Scope } from '@erp/records/expr';
import { type PrintNeedsEnv, throughNodes } from '../walk.ts';
import { reportField } from './common.ts';
import {
  REPORT_PERIODS,
  type ReportFilter,
  type ReportPeriod,
  type ReportRange,
} from './settings/common.ts';

const DAY_MS = 86_400_000;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The UTC midnight of a real date `YYYY-MM-DD` in epoch ms; `null` for anything else. */
function dayMs(text: unknown): number | null {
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
function dayText(ms: number): string | null {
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
function shiftYear(ms: number, years: number): number {
  const at = new Date(ms);
  const [y, m, d] = [at.getUTCFullYear(), at.getUTCMonth() + 1, at.getUTCDate()];
  const last = new Date(ymd(y + years, m + 1, 0)).getUTCDate();
  return ymd(y + years, m, Math.min(d, last));
}

// ---------- time zones ----------

const zoneFormats = new Map<string, Intl.DateTimeFormat>();

/** The wall-clock parts formatter of a zone; `UTC` for a zone `Intl` does not know. */
function zoneFormat(timeZone: string): Intl.DateTimeFormat {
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
function wallClock(instant: number, format: Intl.DateTimeFormat): number {
  const parts: Record<string, number> = {};
  for (const p of format.formatToParts(new Date(instant))) {
    if (p.type !== 'literal') parts[p.type] = Number(p.value);
  }
  const at = new Date(0);
  at.setUTCFullYear(parts.year ?? 1970, (parts.month ?? 1) - 1, parts.day ?? 1);
  at.setUTCHours(parts.hour ?? 0, parts.minute ?? 0, parts.second ?? 0, 0);
  return at.getTime();
}

/**
 * The first instant of a day in a zone (epoch ms). Each offset the zone has within a day and a
 * half of that midnight gives a candidate; the earliest whose wall-clock date is the day wins.
 * So a day that starts at 01:00 because the clock skips midnight (a change of summer time at
 * midnight) starts at the change, and a change later in the day does not move midnight.
 */
function startOfDay(day: number, timeZone: string): number {
  const format = zoneFormat(timeZone);
  const offsets = new Set<number>();
  for (let h = -36; h <= 36; h += 6) {
    const probe = day + h * 3_600_000;
    offsets.add(wallClock(probe, format) - Math.floor(probe / 1000) * 1000);
  }
  let best: number | null = null;
  for (const offset of offsets) {
    const candidate = day - offset;
    const wall = wallClock(candidate, format);
    if (Math.floor(wall / DAY_MS) * DAY_MS !== day) continue;
    if (best === null || candidate < best) best = candidate;
  }
  return best ?? day - (wallClock(day, format) - day);
}

// ---------- the filter ----------

/** A comparison of a field with a literal, built from its members (see `eqNode` of `print.lines`). */
function compareNode(op: 'gte' | 'lt', fieldId: string, value: string): ExprNode {
  const field: Operand = { field: fieldId };
  const literal: Operand = { value };
  return Object.fromEntries([
    ['op', op],
    ['left', field],
    ['right', literal],
  ]) as ExprNode;
}

/** A bound of the range as a literal: the day (plus `addDays`) as a date or as an instant. */
function bound(
  type: 'date' | 'dateTime',
  value: string | null,
  addDays: number,
  timeZone: string,
): string | null {
  const day = dayMs(value);
  if (day === null) return null;
  const at = day + addDays * DAY_MS;
  if (dayText(at) === null) return null;
  if (type === 'date') return dayText(at);
  const instant = new Date(startOfDay(at, timeZone)).toISOString();
  return /^\d{4}-/.test(instant) ? instant : null;
}

/**
 * The filter of a block with a date range (design part 10, 2.23 and 10.2): `gte` `from` and
 * `lt` the day after `to`, as literal values, `YYYY-MM-DD` for a date field and the instants of
 * midnight in `timeZone` (summer time included) in the stored UTC form for a date-time field.
 * The result is a top-level `and` with the block's own filter root first and the range
 * conditions last. A variable that is not a real date (unset, or of another type) adds no
 * condition; with no condition the filter is returned as it is (`undefined` without one).
 */
export function rangeFilter(
  field: { id: string; type: 'date' | 'dateTime' },
  from: string | null,
  to: string | null,
  timeZone: string,
  filter?: Expr,
): Expr | undefined {
  const conditions: ExprNode[] = [];
  const a = bound(field.type, from, 0, timeZone);
  if (a !== null) conditions.push(compareNode('gte', field.id, a));
  const b = bound(field.type, to, 1, timeZone);
  if (b !== null) conditions.push(compareNode('lt', field.id, b));
  if (conditions.length === 0) return filter;
  return {
    v: 1,
    root: { op: 'and', args: [...(filter ? [filter.root] : []), ...conditions] },
  };
}

/** The value of a page variable: a string, else `null` (a variable that does not fit is null). */
function varText(scope: Scope, name: string): string | null {
  const vars = scope.vars;
  const value = vars && Object.hasOwn(vars, name) ? vars[name] : null;
  return typeof value === 'string' ? value : null;
}

/**
 * The filter a report block sends for its settings: its own filter with its range. `null` when
 * the block has a range whose field the person cannot see or that is no date or date-time field:
 * the block then reads nothing, rather than every date.
 */
export function blockFilter(
  settings: { typeId: string; filter?: ReportFilter | undefined; range?: ReportRange | undefined },
  scope: Scope,
  env: PrintNeedsEnv | undefined,
): { filter: Expr | undefined } | null {
  const own = settings.filter as Expr | undefined;
  if (!settings.range) return { filter: own };
  const recordTypes: readonly ResolvedRecordType[] = env?.recordTypes ?? [];
  const field = reportField(recordTypes, settings.typeId, settings.range.fieldId);
  if (!field || (field.type !== 'date' && field.type !== 'dateTime')) return null;
  return {
    filter: rangeFilter(
      { id: settings.range.fieldId, type: field.type },
      varText(scope, settings.range.fromVar),
      varText(scope, settings.range.toVar),
      env?.timeZone ?? 'UTC',
      own,
    ),
  };
}

// ---------- comparisons and periods ----------

/**
 * The earlier range `report.compare` reads: `previousPeriod` is the same number of days just
 * before `from`; `previousYear` the same dates a year earlier (29 February becomes 28). Both
 * dates are inclusive. `null` unless both are real dates and `from` is not after `to`.
 */
export function comparisonRange(
  kind: 'previousPeriod' | 'previousYear',
  from: string | null,
  to: string | null,
): { from: string; to: string } | null {
  const a = dayMs(from);
  const b = dayMs(to);
  if (a === null || b === null || a > b) return null;
  let start: number;
  let end: number;
  if (kind === 'previousYear') {
    start = shiftYear(a, -1);
    end = shiftYear(b, -1);
  } else {
    end = a - DAY_MS;
    start = end - (b - a);
  }
  const s = dayText(start);
  const e = dayText(end);
  return s !== null && e !== null ? { from: s, to: e } : null;
}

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

const isPeriod = (value: unknown): value is ReportPeriod =>
  typeof value === 'string' && (REPORT_PERIODS as readonly string[]).includes(value);

const isUnset = (vars: Vars, name: string): boolean => {
  const value = Object.hasOwn(vars, name) ? vars[name] : undefined;
  return value === null || value === undefined;
};

/**
 * The page variables with the initial period of every period item of every `report.params` of
 * the page set, for an item whose two variables are **both** null (spec default: the initial
 * period applies only then). The settings are read as stored; anything that is not a period item
 * with two variable names and a known period is passed over. `vars` itself is not changed.
 *
 * `sent` are the names of the variables a request gave (an export): an item one of whose two
 * variables was sent, also as empty, keeps both as they are, so "All time" and a single date stay
 * what the person chose. Absent, no variable counts as sent (the start of a page).
 */
export function withInitialPeriods(
  root: BlockNode,
  vars: Vars,
  today: string,
  sent: readonly string[] = [],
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
        if (!NAME_PATTERN.test(fromVar) || !NAME_PATTERN.test(toVar)) continue;
        if (sent.includes(fromVar) || sent.includes(toVar)) continue;
        if (!isUnset(out, fromVar) || !isUnset(out, toVar)) continue;
        const period = periodOf(initial, today);
        if (!period) continue;
        out[fromVar] = period.from;
        out[toVar] = period.to;
      }
    }
    for (const child of throughNodes(node)) visit(child);
  };
  visit(root);
  return out;
}
