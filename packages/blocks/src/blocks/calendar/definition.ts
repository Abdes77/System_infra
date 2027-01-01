// The calendar block: records of up to three record types by a date or date-time field, in a
// month, week or agenda view. A click on an entry emits `open`, a click on an empty day `create`.
// The shell loads this file: it imports the settings and the pure query helpers only (not
// `model.ts`, which would join the shell: the print reads the rows' values itself).
import { text as pickText } from '@erp/i18n';
import { defineBlock, type PrintContext, type PrintNode } from '../../contract.ts';
import { printValue } from '../../fields/printValue.ts';
import { utcMonthBounds } from './month.ts';
import { calendarNeeds, sourceQuery, visibleSources } from './query.ts';
import { type CalendarSettings, calendarSettings } from './settings.ts';

/** The zone a print runs in: the browser's. */
const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const text = (value: unknown) =>
  typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';

/** The date or time of an instant in a zone, as Intl formats it in `lang`. */
const inZone = (iso: string, lang: string, zone: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(lang, { ...options, timeZone: zone }).format(new Date(iso));

/** A sortable local time `YYYY-MM-DDTHH:mm` of an instant in a zone. */
function wallKey(iso: string, zone: string): string {
  const p: Record<string, string> = {};
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(iso));
  for (const x of parts) p[x.type] = x.value;
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/**
 * The calendar in a printed page: the label, then an agenda table of the entries of the month of
 * `scope.today` that `ctx.list` gives (date-times shown in `timeZone`), in start order: a day's
 * all-day entries first. Without entries (a context without `list`, or nothing in the month)
 * only the label is printed.
 */
export function calendarPrint(
  settings: CalendarSettings,
  ctx: PrintContext,
  timeZone: string,
): PrintNode {
  const children: PrintNode[] = [];
  const label = settings.label ? pickText(settings.label, ctx.lang) : '';
  if (label) children.push({ kind: 'text', text: label, style: 'heading' });

  const today = ctx.scope.today ?? ctx.scope.now.slice(0, 10);
  const lines: Array<{ key: string; id: string; row: string[] }> = [];
  for (const source of visibleSources(settings, ctx.recordTypes)) {
    const start = source.type.fields.find((f) => f.id === source.source.startFieldId);
    const query = sourceQuery(source, utcMonthBounds(today, source.kind), ctx.scope);
    for (const row of ctx.list?.(query) ?? []) {
      const at = row.values[source.source.startFieldId];
      const date = source.kind === 'date';
      if (typeof at !== 'string' || !start) continue;
      if (date ? !DAY.test(at) : Number.isNaN(Date.parse(at))) continue;
      const title = text(row.values[source.title?.id ?? '']) || ctx.t('field.empty');
      lines.push({
        key: date ? at : wallKey(at, timeZone),
        id: row.id,
        row: [
          date
            ? printValue(start, at, ctx)
            : inZone(at, ctx.lang, timeZone, { dateStyle: 'medium' }),
          date
            ? ctx.t('calendar.print.allDay')
            : inZone(at, ctx.lang, timeZone, { timeStyle: 'short' }),
          title,
          pickText(source.type.name, ctx.lang),
        ],
      });
    }
  }
  lines.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.id < b.id ? -1 : 1));
  if (lines.length > 0) {
    const columns = ['date', 'time', 'title', 'type'].map((k) => ctx.t(`calendar.print.${k}`));
    children.push({ kind: 'table', columns, rows: lines.map((l) => l.row) });
  }
  return { kind: 'stack', children };
}

export const calendarBlock = defineBlock<CalendarSettings>({
  type: 'calendar',
  version: 1,
  feature: 'calendar.view',
  settings: calendarSettings,
  migrate: (settings) => calendarSettings.parse(settings),
  // The month in UTC is what a print reads. The screen reads the days it shows in the browser's zone
  // and the reader's first day of the week, so a prefetch (`env`) of the print's month would be a
  // read nothing uses.
  data: (settings, scope, recordTypes, _views, env) =>
    env ? [] : calendarNeeds(settings, scope, recordTypes),
  events: ['open', 'create'],
  print: ({ settings }, ctx) => calendarPrint(settings, ctx, browserTimeZone()),
  component: () => import('./Component.tsx'),
});
