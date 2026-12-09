// Pure rules of moving a calendar entry (docs/design/part-10.md section 4.4, "Move"): when a
// source's entries may be moved, the ids of the drag and drop places, where a drop sends an entry
// and what the "Move to…" dialog's input holds. No React here; the component imports this file.
import type { ResolvedField } from '@erp/config';
import {
  addDays,
  type CalendarEntry,
  type Day,
  dayOfInstant,
  daysBetween,
  type EntrySource,
  isDay,
  minutesOfDay,
} from './model.ts';
import type { VisibleSource } from './query.ts';

/**
 * True when the user may move the entries of a source: moving is allowed by the settings, the
 * type allows update, the start field is not read-only and, when the source names an end field,
 * that field is visible, of the start field's type and not read-only (a move never shifts the
 * start and leaves a hidden or locked end behind). A row rule may still refuse one record; the
 * server says so.
 */
export function canMoveSource(allowMove: boolean, source: VisibleSource): boolean {
  if (!allowMove || !source.type.access.update.allow) return false;
  const start: ResolvedField | undefined = source.type.fields.find(
    (f) => f.id === source.source.startFieldId,
  );
  if (!start || start.readonly) return false;
  if (source.source.endFieldId === undefined) return true;
  // `source.end` is set only for a visible end field of the start field's type.
  return source.end !== undefined && !source.end.readonly;
}

/** The `EntrySource` `movePatch` of `model.ts` takes for a visible source. */
export function entrySourceOf(source: VisibleSource): EntrySource {
  return {
    index: source.index,
    typeId: source.type.id,
    startFieldId: source.source.startFieldId,
    ...(source.end ? { endFieldId: source.end.id } : {}),
  };
}

// ---------- drag and drop places ----------

/** Where an entry can be dropped: a day (month cell, week all-day cell) or an hour of a day. */
export interface DropTarget {
  day: Day;
  /** Minutes after local midnight: set for an hour row of the week view. */
  minutes?: number;
}

/** The droppable id of a day cell. */
export const dayDropId = (day: Day) => `day:${day}`;
/** The droppable id of an hour cell of the week view. */
export const hourDropId = (day: Day, hour: number) => `hour:${day}:${hour}`;

/** The place a droppable id stands for, or `null` for anything else. */
export function parseDropId(id: unknown): DropTarget | null {
  if (typeof id !== 'string') return null;
  const [kind, day, hour, ...rest] = id.split(':');
  if (rest.length > 0 || !isDay(day)) return null;
  if (kind === 'day' && hour === undefined) return { day };
  if (kind !== 'hour' || hour === undefined || !/^\d{1,2}$/.test(hour)) return null;
  const h = Number(hour);
  return h < 24 ? { day, minutes: h * 60 } : null;
}

/** The draggable id of an entry shown in a place (an entry spanning days is shown in several). */
export const dragId = (entryKey: string, origin: string) => `${entryKey}|${origin}`;

/** The entry key and the droppable id of the place a draggable id was taken from. */
export function parseDragId(id: unknown): { key: string; origin: string } | null {
  if (typeof id !== 'string') return null;
  const at = id.indexOf('|');
  if (at <= 0) return null;
  return { key: id.slice(0, at), origin: id.slice(at + 1) };
}

/** The local day an entry starts on: its start for a date entry, in `timeZone` for a date-time. */
export function startDayOf(entry: CalendarEntry, timeZone: string): Day {
  return entry.kind === 'date' ? entry.start : dayOfInstant(entry.start, timeZone);
}

/**
 * Where a drop sends an entry: the part of the entry that was grabbed lands on the drop's day, so
 * an entry grabbed on its second day starts the day before the drop. A drop on an hour keeps the
 * hour. `null` when the drop is on the place the entry was taken from or on no place.
 */
export function dropMove(
  entry: CalendarEntry,
  origin: string,
  over: unknown,
  timeZone: string,
): DropTarget | null {
  if (over === origin) return null;
  const target = parseDropId(over);
  const from = parseDropId(origin);
  if (!target || !from) return null;
  const offset = daysBetween(startDayOf(entry, timeZone), from.day);
  const day = addDays(target.day, -offset);
  return target.minutes === undefined ? { day } : { day, minutes: target.minutes };
}

// ---------- the "Move to…" input ----------

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * What the dialog's input shows for an entry: the day of a date entry; for a date-time entry its
 * local wall time in `timeZone` as a `datetime-local` value (`YYYY-MM-DDTHH:mm`), as
 * `instantToLocalInput` of `fields/format.ts` gives in the browser's zone.
 */
export function inputValueOf(entry: CalendarEntry, timeZone: string): string {
  if (entry.kind === 'date') return entry.start;
  const minutes = minutesOfDay(entry.start, timeZone);
  return `${dayOfInstant(entry.start, timeZone)}T${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

const LOCAL_RE = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/;

/** The place an input value names, or `null` when it is empty or not one. */
export function targetOfInput(kind: CalendarEntry['kind'], value: string): DropTarget | null {
  const text = value.trim();
  if (kind === 'date') return isDay(text) ? { day: text } : null;
  const m = LOCAL_RE.exec(text);
  if (!m || !isDay(m[1])) return null;
  const h = Number(m[2]);
  const min = Number(m[3]);
  if (h > 23 || min > 59) return null;
  return { day: m[1], minutes: h * 60 + min };
}

/** True when a move leaves the entry where it is (the length stays, so the start tells). */
export function isSamePlace(entry: CalendarEntry, moved: { start: string }): boolean {
  return moved.start === entry.start;
}

/** The instant (date-time) or day (date) a moved entry starts, as a day and wall-clock minutes. */
export function placeOf(
  kind: CalendarEntry['kind'],
  start: string,
  timeZone: string,
): { day: Day; minutes: number | null } {
  if (kind === 'date') return { day: start, minutes: null };
  return { day: dayOfInstant(start, timeZone), minutes: minutesOfDay(start, timeZone) };
}
