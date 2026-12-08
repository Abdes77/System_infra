// Pure date rules of the calendar block: views and their ranges, the first day of the week, entries
// from records, where entries are placed and how a move changes them. No React here, and no
// reading of the machine's time zone: every function that turns an instant into a day or back
// takes the IANA zone as an argument. A `date` value has no zone and never shifts; a date-time is
// shown in the zone it is given (the component passes the browser's).
import type { RecordRow } from '@erp/records/model';

/** A calendar day `YYYY-MM-DD`, without a zone. */
export type Day = string;
export type CalendarView = 'month' | 'week' | 'agenda';
export type WeekStartSetting = 'locale' | 'monday' | 'sunday';
/** ISO weekday: 1 Monday to 7 Sunday. */
export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY_MS = 24 * HOUR;

// ---------- days (no zone: computed on UTC dates only) ----------

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

function utcDate(y: number, m0: number, d: number): Date {
  const at = new Date(0);
  at.setUTCFullYear(y, m0, d);
  return at;
}

function dayOfUtc(at: Date): Day {
  return `${pad(at.getUTCFullYear(), 4)}-${pad(at.getUTCMonth() + 1)}-${pad(at.getUTCDate())}`;
}

function partsOf(day: Day): [number, number, number] {
  const m = DAY_RE.exec(day);
  if (!m || !isDay(day)) throw new RangeError(`not a day: ${day}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** True for a real calendar day in the form `YYYY-MM-DD` (`2027-02-30` is not one). */
export function isDay(value: unknown): value is Day {
  if (typeof value !== 'string') return false;
  const m = DAY_RE.exec(value);
  if (!m) return false;
  return dayOfUtc(utcDate(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) === value;
}

/** Milliseconds of a day's UTC midnight; only used to count days, never shown. */
function epochOf(day: Day): number {
  const [y, m, d] = partsOf(day);
  return utcDate(y, m - 1, d).getTime();
}

export function addDays(day: Day, n: number): Day {
  const [y, m, d] = partsOf(day);
  return dayOfUtc(utcDate(y, m - 1, d + n));
}

/** Moves by whole months; a day past the target month's end becomes its last day. */
export function addMonths(day: Day, n: number): Day {
  const [y, m, d] = partsOf(day);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = total - ny * 12;
  const last = utcDate(ny, nm + 1, 0).getUTCDate();
  return dayOfUtc(utcDate(ny, nm, Math.min(d, last)));
}

/** Days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: Day, to: Day): number {
  return Math.round((epochOf(to) - epochOf(from)) / DAY_MS);
}

export function weekdayOf(day: Day): Weekday {
  const [y, m, d] = partsOf(day);
  const js = utcDate(y, m - 1, d).getUTCDay();
  return (js === 0 ? 7 : js) as Weekday;
}

/** The 1st of the day's month. */
export function startOfMonth(day: Day): Day {
  const [y, m] = partsOf(day);
  return `${pad(y, 4)}-${pad(m)}-01`;
}

/** The day on or before `day` that is the week's first day. */
export function startOfWeek(day: Day, firstDay: Weekday): Day {
  return addDays(day, -((weekdayOf(day) - firstDay + 7) % 7));
}

/** The later of two days (days compare as text). */
export const laterDay = (a: Day, b: Day): Day => (a > b ? a : b);
/** The earlier of two days. */
export const earlierDay = (a: Day, b: Day): Day => (a < b ? a : b);

/** Every day from `start` up to, not including, `end`. */
export function daysOf(start: Day, end: Day): Day[] {
  const out: Day[] = [];
  for (let d = start; d < end; d = addDays(d, 1)) out.push(d);
  return out;
}

// ---------- first day of the week ----------

interface WeekInfo {
  firstDay?: unknown;
}
/** `Intl.Locale` with the week information of Intl Locale Info (not in the ES2023 types). */
type LocaleWithWeekInfo = Intl.Locale & {
  getWeekInfo?: () => WeekInfo;
  readonly weekInfo?: WeekInfo;
};

function isWeekday(n: unknown): n is Weekday {
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 7;
}

/**
 * `monday` 1, `sunday` 7; `locale` asks `Intl.Locale` (`getWeekInfo()` where it exists, else the
 * older `weekInfo` getter) and falls back to Monday when neither exists, the locale is refused
 * or the answer is not 1 to 7.
 */
export function firstDayOfWeek(setting: WeekStartSetting, locale: string): Weekday {
  if (setting === 'monday') return 1;
  if (setting === 'sunday') return 7;
  try {
    const loc = new Intl.Locale(locale) as LocaleWithWeekInfo;
    const info = typeof loc.getWeekInfo === 'function' ? loc.getWeekInfo() : loc.weekInfo;
    const first = info?.firstDay;
    return isWeekday(first) ? first : 1;
  } catch {
    return 1;
  }
}

// ---------- views ----------

export interface VisibleRange {
  view: CalendarView;
  start: Day;
  /** Exclusive. */
  end: Day;
  /** Rows of seven days (month: 4 to 6 rows, week: one row, agenda: none). */
  weeks: Day[][];
}

function rowsOf(start: Day, end: Day): Day[][] {
  const days = daysOf(start, end);
  const weeks: Day[][] = [];
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7));
  return weeks;
}

/** The days a view shows around `anchor`. */
export function visibleRange(view: CalendarView, anchor: Day, firstDay: Weekday): VisibleRange {
  if (view === 'week') {
    const start = startOfWeek(anchor, firstDay);
    const end = addDays(start, 7);
    return { view, start, end, weeks: rowsOf(start, end) };
  }
  const first = startOfMonth(anchor);
  const next = addMonths(first, 1);
  if (view === 'agenda') return { view, start: first, end: next, weeks: [] };
  const start = startOfWeek(first, firstDay);
  const end = addDays(startOfWeek(addDays(next, -1), firstDay), 7);
  return { view, start, end, weeks: rowsOf(start, end) };
}

/** The anchor one page on (`1`) or back (`-1`): a month for month and agenda, a week for week. */
export function shiftAnchor(view: CalendarView, anchor: Day, step: 1 | -1): Day {
  return view === 'week' ? addDays(anchor, 7 * step) : addMonths(anchor, step);
}

/** The reading direction of the page: `rtl` turns ArrowRight and ArrowLeft around. */
export type Direction = 'ltr' | 'rtl';

/**
 * The day the grid's focus goes to after `key` on the focused `day`, or `null` when the key is
 * not one the grid moves by (Enter, Tab and every other key stay with the browser or the cell).
 * ArrowRight and ArrowLeft step a day with the reading direction (in `rtl` ArrowRight goes back
 * in time), ArrowDown and ArrowUp a week; Home and End go to the first and the last day of the
 * focused week (by `firstDay`); PageDown and PageUp go a month on (the month view; a day past the
 * target month's end becomes its last day) or a week on (the week view). The agenda has no grid.
 */
export function focusAfterKey(
  day: Day,
  key: string,
  options: { view: CalendarView; firstDay: Weekday; dir: Direction },
): Day | null {
  const { view, firstDay, dir } = options;
  if (view === 'agenda') return null;
  const step = dir === 'rtl' ? -1 : 1;
  switch (key) {
    case 'ArrowRight':
      return addDays(day, step);
    case 'ArrowLeft':
      return addDays(day, -step);
    case 'ArrowDown':
      return addDays(day, 7);
    case 'ArrowUp':
      return addDays(day, -7);
    case 'Home':
      return startOfWeek(day, firstDay);
    case 'End':
      return addDays(startOfWeek(day, firstDay), 6);
    case 'PageDown':
      return view === 'week' ? addDays(day, 7) : addMonths(day, 1);
    case 'PageUp':
      return view === 'week' ? addDays(day, -7) : addMonths(day, -1);
    default:
      return null;
  }
}

/** The month of `today`: its 1st to the 1st of the next month (exclusive). */
export function monthBounds(today: Day): { start: Day; end: Day } {
  const start = startOfMonth(today);
  return { start, end: addMonths(start, 1) };
}

/**
 * The values a start field is compared with to load a range: the two days for a `date` field;
 * for a `dateTime` field the instants of local midnight of both days in `timeZone`.
 */
export function rangeBounds(
  range: { start: Day; end: Day },
  kind: 'date' | 'dateTime',
  timeZone: string,
): { start: string; end: string } {
  if (kind === 'date') return { start: range.start, end: range.end };
  return { start: instantOf(range.start, 0, timeZone), end: instantOf(range.end, 0, timeZone) };
}

// ---------- instants in a time zone ----------

const INSTANT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

/** Milliseconds of an ISO instant, or `null` when it is not one. */
function parseInstant(value: unknown): number | null {
  if (typeof value !== 'string' || !INSTANT_RE.test(value)) return null;
  const ms = new Date(value).getTime();
  return Number.isNaN(ms) ? null : ms;
}

function msOf(iso: string): number {
  const ms = parseInstant(iso);
  if (ms === null) throw new RangeError(`not an instant: ${iso}`);
  return ms;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterOf(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

interface Wall {
  y: number;
  m: number;
  d: number;
  h: number;
  min: number;
  s: number;
}

/** The wall clock of an instant in a zone. */
function wallOf(ms: number, timeZone: string): Wall {
  const parts: Record<string, number> = {};
  for (const p of formatterOf(timeZone).formatToParts(new Date(ms))) {
    if (p.type !== 'literal') parts[p.type] = Number(p.value);
  }
  return {
    y: parts.year ?? 1970,
    m: parts.month ?? 1,
    d: parts.day ?? 1,
    h: (parts.hour ?? 0) % 24,
    min: parts.minute ?? 0,
    s: parts.second ?? 0,
  };
}

/** The zone's offset from UTC at an instant, in milliseconds (wall time minus UTC). */
function offsetAt(ms: number, timeZone: string): number {
  const w = wallOf(ms, timeZone);
  const asUtc = utcDate(w.y, w.m - 1, w.d).getTime() + w.h * HOUR + w.min * MINUTE + w.s * 1000;
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/** The local day of an instant in `timeZone`. */
export function dayOfInstant(iso: string, timeZone: string): Day {
  const w = wallOf(msOf(iso), timeZone);
  return `${pad(w.y, 4)}-${pad(w.m)}-${pad(w.d)}`;
}

/** Wall-clock minutes after local midnight of an instant in `timeZone` (0 to 1439). */
export function minutesOfDay(iso: string, timeZone: string): number {
  const w = wallOf(msOf(iso), timeZone);
  return w.h * 60 + w.min;
}

/**
 * The instant of the local wall time `minutes` after midnight of `day` in `timeZone`. A wall time
 * the clocks skipped is moved forward by the gap; one that happens twice takes the earlier instant.
 */
export function instantOf(day: Day, minutes: number, timeZone: string): string {
  const wall = epochOf(day) + minutes * MINUTE;
  const before = offsetAt(wall - DAY_MS, timeZone);
  const after = offsetAt(wall + DAY_MS, timeZone);
  const valid = [before, after]
    .map((offset) => wall - offset)
    .filter((t) => wall - t === offsetAt(t, timeZone))
    .sort((a, b) => a - b);
  // No valid instant: the wall time fell in a gap. With the offset before the change it lands
  // as far after the gap as it was into it.
  const t = valid[0] ?? wall - before;
  return new Date(t).toISOString();
}

// ---------- entries ----------

export interface EntrySource {
  index: number;
  typeId: string;
  startFieldId: string;
  endFieldId?: string;
  titleFieldId?: string;
  colorFieldId?: string;
}

export interface CalendarEntry {
  /** `${source}:${id}`. */
  key: string;
  source: number;
  typeId: string;
  id: string;
  version: number;
  kind: 'date' | 'dateTime';
  /** A day for `date`, an ISO instant (UTC, `toISOString()` form) for `dateTime`. */
  start: string;
  /** Exclusive: the day after the last day, or the instant the entry ends. */
  end: string;
  /** False when the end is the default length (no end, or an end not after the start). */
  hasEnd: boolean;
  title: string;
  /** Index of the colour field's option in `colorOptions`, or `null`. */
  color: number | null;
}

type FieldKind = 'date' | 'dateTime';

/** A stored value of the kind as the entry holds it, or `null` when missing or invalid. */
function readValue(value: unknown, kind: FieldKind): string | null {
  if (kind === 'date') return isDay(value) ? value : null;
  const ms = parseInstant(value);
  return ms === null ? null : new Date(ms).toISOString();
}

/** The calendar entry of a record, or `null` when its start value is missing or invalid. */
export function toEntry(
  row: RecordRow,
  source: EntrySource,
  fields: { start: FieldKind; end?: FieldKind; colorOptions?: readonly string[] },
): CalendarEntry | null {
  const kind = fields.start;
  const start = readValue(row.values[source.startFieldId], kind);
  if (start === null) return null;

  let end: string | null = null;
  if (source.endFieldId !== undefined && fields.end === kind) {
    const stored = readValue(row.values[source.endFieldId], kind);
    if (stored !== null) {
      // A stored end date is the last day; the entry's end is exclusive.
      const exclusive = kind === 'date' ? addDays(stored, 1) : stored;
      const after = kind === 'date' ? exclusive > start : msOf(exclusive) > msOf(start);
      if (after) end = exclusive;
    }
  }
  const hasEnd = end !== null;
  if (end === null) {
    end = kind === 'date' ? addDays(start, 1) : new Date(msOf(start) + HOUR).toISOString();
  }

  const rawTitle = source.titleFieldId ? row.values[source.titleFieldId] : undefined;
  const title =
    typeof rawTitle === 'string' ? rawTitle : typeof rawTitle === 'number' ? String(rawTitle) : '';

  let color: number | null = null;
  const rawColor = source.colorFieldId ? row.values[source.colorFieldId] : undefined;
  const option = Array.isArray(rawColor) ? rawColor[0] : rawColor;
  if (typeof option === 'string' && fields.colorOptions) {
    const at = fields.colorOptions.indexOf(option);
    color = at >= 0 ? at : null;
  }

  return {
    key: `${source.index}:${row.id}`,
    source: source.index,
    typeId: row.typeId,
    id: row.id,
    version: row.version,
    kind,
    start,
    end,
    hasEnd,
    title,
    color,
  };
}

// ---------- placement ----------

export interface Placement {
  entry: CalendarEntry;
  day: Day;
  /** The entry starts on this day. */
  first: boolean;
  /** The entry ends on this day. */
  last: boolean;
  /** Every date entry; a date-time entry never. */
  allDay: boolean;
  /** Wall-clock minutes on this day, clipped to 0 and 1440. */
  startMinutes: number;
  endMinutes: number;
}

function compareStart(a: CalendarEntry, b: CalendarEntry): number {
  if (a.kind === 'dateTime' && b.kind === 'dateTime') return msOf(a.start) - msOf(b.start);
  return a.start < b.start ? -1 : a.start > b.start ? 1 : 0;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function comparePlacements(a: Placement, b: Placement): number {
  if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
  return (
    compareStart(a.entry, b.entry) ||
    compareText(a.entry.title, b.entry.title) ||
    compareText(a.entry.id, b.entry.id) ||
    compareText(a.entry.key, b.entry.key)
  );
}

/**
 * Each entry on every day of `range` it covers: a date entry by its days (no zone), a date-time
 * entry by its days in `timeZone`. Every day of the range has a list (empty when nothing is on
 * it): all-day entries first, then by start, title and id.
 */
export function placeEntries(
  entries: readonly CalendarEntry[],
  range: { start: Day; end: Day },
  timeZone: string,
): Map<Day, Placement[]> {
  const out = new Map<Day, Placement[]>();
  for (const day of daysOf(range.start, range.end)) out.set(day, []);

  for (const entry of entries) {
    if (entry.kind === 'date') {
      const from = laterDay(entry.start, range.start);
      const to = earlierDay(entry.end, range.end);
      for (const day of daysOf(from, to)) {
        out.get(day)?.push({
          entry,
          day,
          first: day === entry.start,
          last: addDays(day, 1) === entry.end,
          allDay: true,
          startMinutes: 0,
          endMinutes: 1440,
        });
      }
      continue;
    }
    const startDay = dayOfInstant(entry.start, timeZone);
    const endDay = dayOfInstant(entry.end, timeZone);
    // The end is exclusive: an entry ending at local midnight ends on the day before.
    const lastOn = dayOfInstant(new Date(msOf(entry.end) - 1).toISOString(), timeZone);
    const from = laterDay(startDay, range.start);
    const to = earlierDay(addDays(lastOn, 1), range.end);
    for (const day of daysOf(from, to)) {
      const first = day === startDay;
      const last = day === lastOn;
      const startMinutes = first ? minutesOfDay(entry.start, timeZone) : 0;
      const endMinutes = last && endDay === day ? minutesOfDay(entry.end, timeZone) : 1440;
      out.get(day)?.push({
        entry,
        day,
        first,
        last,
        allDay: false,
        startMinutes,
        // When the clocks go back, a short entry in the repeated hour can end at an earlier wall
        // time than it starts (02:30 CEST to 02:15 CET); it never ends before it starts here.
        endMinutes: Math.max(endMinutes, startMinutes),
      });
    }
  }

  for (const list of out.values()) list.sort(comparePlacements);
  return out;
}

// ---------- moving ----------

/**
 * The new stored start and end of an entry dropped on `target`; the length stays. A date entry
 * moves to the day (minutes are ignored) and its stored end (the inclusive last day) by the same
 * number of days. A date-time entry starts at `target.minutes` on that day, or at its own time
 * of day when none is given, and ends after its old length. `end` is `null` without `hasEnd`.
 */
export function moveEntry(
  entry: CalendarEntry,
  target: { day: Day; minutes?: number },
  timeZone: string,
): { start: string; end: string | null } {
  if (entry.kind === 'date') {
    const shift = daysBetween(entry.start, target.day);
    return {
      start: target.day,
      end: entry.hasEnd ? addDays(entry.end, shift - 1) : null,
    };
  }
  const minutes = target.minutes ?? minutesOfDay(entry.start, timeZone);
  const start = instantOf(target.day, minutes, timeZone);
  const length = msOf(entry.end) - msOf(entry.start);
  return {
    start,
    end: entry.hasEnd ? new Date(msOf(start) + length).toISOString() : null,
  };
}

/** The values `updateRecord` receives for a move. */
export function movePatch(
  _entry: CalendarEntry,
  moved: { start: string; end: string | null },
  source: EntrySource,
): Record<string, string> {
  const patch: Record<string, string> = { [source.startFieldId]: moved.start };
  if (moved.end !== null && source.endFieldId !== undefined) {
    patch[source.endFieldId] = moved.end;
  }
  return patch;
}
