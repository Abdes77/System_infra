// Pure helpers of the calendar component: the entries of a source's records and the texts that
// go with them. Only the component imports this file (the shell does not need it).

import { text as pickText } from '@erp/i18n';
import type { RecordRow } from '@erp/records/model';
import { namesThings } from '../../fields/format.ts';
import { type CalendarEntry, type EntrySource, toEntry } from './model.ts';
import type { VisibleSource } from './query.ts';

/** The chart palette (as `chart/Component.tsx`): an entry's colour by its option's position. */
export const CALENDAR_COLORS = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
] as const;

/** The colour of an entry: its option's palette colour, or the muted text colour without one. */
export function colorOf(entry: CalendarEntry): string {
  if (entry.color === null) return 'var(--muted-foreground)';
  return CALENDAR_COLORS[entry.color % CALENDAR_COLORS.length] as string;
}

/** The label of an entry's colour option in `lang`, so the colour is never the only sign. */
export function colorLabel(
  entry: CalendarEntry,
  source: VisibleSource | undefined,
  lang: string,
): string {
  if (entry.color === null) return '';
  const option = source?.color?.options?.[entry.color];
  return option ? pickText(option.label, lang) : '';
}

const textOf = (value: unknown): string =>
  typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';

/**
 * The entries of a source's records. The title comes from the title field, else from the type's
 * label field; an entry without either keeps an empty title (the component shows "untitled").
 */
export function entriesOf(rows: readonly RecordRow[], source: VisibleSource): CalendarEntry[] {
  const entrySource: EntrySource = {
    index: source.index,
    typeId: source.type.id,
    startFieldId: source.source.startFieldId,
    ...(source.end ? { endFieldId: source.end.id } : {}),
    ...(source.title ? { titleFieldId: source.title.id } : {}),
    ...(source.color ? { colorFieldId: source.color.id } : {}),
  };
  const fields = {
    start: source.kind,
    ...(source.end ? { end: source.kind } : {}),
    ...(source.color ? { colorOptions: (source.color.options ?? []).map((o) => o.id) } : {}),
  };
  const labelFieldId = source.type.fields.some(
    (f) => f.id === source.type.labelFieldId && namesThings(f.type),
  )
    ? source.type.labelFieldId
    : undefined;
  const out: CalendarEntry[] = [];
  for (const row of rows) {
    const entry = toEntry(row, entrySource, fields);
    if (!entry) continue;
    if (entry.title === '' && labelFieldId) entry.title = textOf(row.values[labelFieldId]);
    out.push(entry);
  }
  return out;
}
