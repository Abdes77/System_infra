// The calendar block in the page: records of up to three sources by a date or date-time field in
// a month, week or agenda view. Each source is read with `useRecords` over the visible range (all
// pages up to five); the header and the empty grid show at once and entries appear as their
// sources load. A click (or Enter) on an entry emits `open`; a click on the empty part of a day
// (week view: of an hour), or Enter on a focused day, emits `create`. Date-times show in the
// browser's time zone; dates never shift.
import { text as pickText, useTranslation } from '@erp/i18n';
import { Button, cn } from '@erp/ui';
import {
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type { BlockProps, RecordsQuery } from '../../contract.ts';
import { type RecordsState, usePageScope, useRecords } from '../../hooks.ts';
import { colorLabel, colorOf, entriesOf } from './entries.ts';
import {
  addDays,
  type CalendarEntry,
  type CalendarView,
  type Day,
  dayOfInstant,
  firstDayOfWeek,
  instantOf,
  type Placement,
  placeEntries,
  rangeBounds,
  shiftAnchor,
  startOfMonth,
  type VisibleRange,
  visibleRange,
} from './model.ts';
import {
  CALENDAR_MAX_PAGES,
  CALENDAR_PAGE_SIZE,
  sourceQuery,
  type VisibleSource,
  visibleSources,
} from './query.ts';
import type { CalendarSettings } from './settings.ts';

/** Entries a month cell shows before "+n more". */
const MONTH_SHOWN = 3;
const VIEWS: readonly CalendarView[] = ['month', 'week', 'agenda'];
const HOURS = Array.from({ length: 24 }, (_, h) => h);

/** The browser's IANA time zone: date-times are shown in it. */
function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export default function CalendarBlock(props: BlockProps<CalendarSettings>) {
  const { t } = useTranslation('calendar');
  const { recordTypes } = usePageScope();
  const sources = useMemo(
    () => visibleSources(props.settings, recordTypes),
    [props.settings, recordTypes],
  );
  if (sources.length === 0) {
    return (
      <section
        data-slot="calendar-block"
        data-block-id={props.id}
        className="text-muted-foreground"
      >
        {t('unavailable')}
      </section>
    );
  }
  return <Calendar {...props} sources={sources} />;
}

// ---------- loading every source ----------

interface Loaded {
  source: VisibleSource;
  entries: CalendarEntry[];
  /** More records exist than the five pages loaded. */
  truncated: boolean;
  failed: boolean;
}

interface ChainProps {
  sources: readonly VisibleSource[];
  queries: readonly RecordsQuery[];
  index: number;
  loaded: readonly Loaded[];
  children: (loaded: readonly Loaded[]) => ReactNode;
}

/** Reads the sources one after another down the tree, then renders with all of them. */
function SourceChain(props: ChainProps) {
  const source = props.sources[props.index];
  if (!source) return <>{props.children(props.loaded)}</>;
  return <SourceRecords key={source.index} {...props} />;
}

function SourceRecords(props: ChainProps) {
  const source = props.sources[props.index] as VisibleSource;
  const query = props.queries[props.index] as RecordsQuery;
  const records = useRecords(query);
  const truncated = useAllPages(records, JSON.stringify(query));
  const entries = useMemo(() => entriesOf(records.rows, source), [records.rows, source]);
  const loaded = [
    ...props.loaded,
    { source, entries, truncated, failed: records.status === 'error' },
  ];
  return <SourceChain {...props} index={props.index + 1} loaded={loaded} />;
}

/**
 * Loads the next page while there is one, up to `CALENDAR_MAX_PAGES` pages for a query; true
 * when the source still has more after that.
 */
function useAllPages(records: RecordsState, key: string): boolean {
  const [paging, setPaging] = useState({ key, calls: 0, at: -1 });
  const current = paging.key === key ? paging : { key, calls: 0, at: -1 };
  const { status, hasMore, rows, loadMore } = records;
  // The pages held: those asked for here, or more when the rows came from the cache (a range
  // shown before keeps every page it loaded).
  const pages = Math.max(current.calls + 1, Math.ceil(rows.length / CALENDAR_PAGE_SIZE));
  const done = pages >= CALENDAR_MAX_PAGES;
  // The last page asked for has not come yet: `hasMore` still tells of the page before it.
  const waiting = current.at === rows.length;
  useEffect(() => {
    // A page is asked for once: the next call waits until the rows have grown.
    if (status !== 'success' || !hasMore || done || waiting) return;
    setPaging({ key, calls: current.calls + 1, at: rows.length });
    loadMore();
  }, [key, status, hasMore, done, waiting, rows.length, loadMore, current.calls]);
  return status === 'success' && hasMore && done && !waiting;
}

// ---------- the calendar ----------

type CalendarProps = BlockProps<CalendarSettings> & { sources: readonly VisibleSource[] };

/** The Date of a day's UTC midnight: days are formatted in `UTC` so they never shift. */
const dateOf = (day: Day) => new Date(`${day}T00:00:00Z`);

function useFormats(lang: string, timeZone: string) {
  return useMemo(() => {
    const make = (options: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat(lang, { timeZone: 'UTC', ...options });
    const weekday = make({ weekday: 'short' });
    const weekdayLong = make({ weekday: 'long' });
    const dayNumber = make({ day: 'numeric' });
    const full = make({ dateStyle: 'full' });
    const month = make({ month: 'long', year: 'numeric' });
    const span = make({ day: 'numeric', month: 'short', year: 'numeric' });
    const clock = make({ hour: 'numeric', minute: '2-digit' });
    const hour = make({ hour: 'numeric' });
    return {
      timeZone,
      weekday: (day: Day) => weekday.format(dateOf(day)),
      weekdayLong: (day: Day) => weekdayLong.format(dateOf(day)),
      dayNumber: (day: Day) => dayNumber.format(dateOf(day)),
      full: (day: Day) => full.format(dateOf(day)),
      /** A wall-clock time, from minutes after midnight. */
      time: (minutes: number) => clock.format(new Date(minutes * 60_000)),
      hour: (h: number) => hour.format(new Date(h * 3_600_000)),
      /** The month of a day, with its year. */
      month: (day: Day) => month.format(dateOf(startOfMonth(day))),
      /** From one day to another, both shown. */
      span: (from: Day, to: Day) => span.formatRange(dateOf(from), dateOf(to)),
    };
  }, [lang, timeZone]);
}
type Formats = ReturnType<typeof useFormats>;

function Calendar({ id, settings, emit, sources }: CalendarProps) {
  const { t, i18n } = useTranslation('calendar');
  const lang = i18n.language;
  const { scope } = usePageScope();
  const timeZone = useMemo(browserTimeZone, []);
  const today = dayOfInstant(scope.now, timeZone);
  const firstDay = firstDayOfWeek(settings.weekStart, lang);
  const [view, setView] = useState<CalendarView>(settings.view);
  const [anchor, setAnchor] = useState<Day>(today);
  const [focused, setFocused] = useState<Day | null>(null);
  const range = useMemo(() => visibleRange(view, anchor, firstDay), [view, anchor, firstDay]);
  const queries = sources.map((s) => sourceQuery(s, rangeBounds(range, s.kind, timeZone), scope));
  const fmt = useFormats(lang, timeZone);
  const rangeLabel = monthOrWeekLabel(range, anchor, fmt);

  const inRange = (day: Day | null): day is Day =>
    day !== null && day >= range.start && day < range.end;
  const focusDay = inRange(focused)
    ? focused
    : inRange(today)
      ? today
      : view === 'week'
        ? range.start
        : startOfMonth(anchor);

  const create = (day: Day, minutes: number) =>
    emit('create', { date: day, start: instantOf(day, minutes, timeZone) });
  const open = (entry: CalendarEntry) => emit('open', { id: entry.id, typeId: entry.typeId });
  const label = settings.label ? pickText(settings.label, lang) : '';

  return (
    <section
      data-slot="calendar-block"
      data-block-id={id}
      data-view={view}
      className="flex flex-col gap-3"
    >
      <header className="flex flex-wrap items-center gap-2">
        {label ? <h2 className="text-base font-semibold">{label}</h2> : null}
        <p data-slot="calendar-range" aria-live="polite" className="font-medium">
          {rangeLabel}
        </p>
        <fieldset className="ms-auto flex min-w-0 gap-1 border-0 p-0">
          <legend className="sr-only">{t('navigation')}</legend>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-slot="calendar-previous"
            onClick={() => setAnchor(shiftAnchor(view, anchor, -1))}
          >
            {t('previous')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-slot="calendar-today"
            onClick={() => {
              setAnchor(today);
              setFocused(today);
            }}
          >
            {t('today')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-slot="calendar-next"
            onClick={() => setAnchor(shiftAnchor(view, anchor, 1))}
          >
            {t('next')}
          </Button>
        </fieldset>
        <fieldset className="flex min-w-0 gap-1 border-0 p-0">
          <legend className="sr-only">{t('views.label')}</legend>
          {VIEWS.map((v) => (
            <Button
              key={v}
              type="button"
              size="sm"
              variant={v === view ? 'secondary' : 'ghost'}
              aria-pressed={v === view}
              data-view={v}
              onClick={() => setView(v)}
            >
              {t(`views.${v}`)}
            </Button>
          ))}
        </fieldset>
      </header>
      <SourceChain sources={sources} queries={queries} index={0} loaded={[]}>
        {(loaded) => (
          <Body
            loaded={loaded}
            range={range}
            anchor={anchor}
            today={today}
            focusDay={focusDay}
            onFocusDay={setFocused}
            rangeLabel={rangeLabel}
            fmt={fmt}
            open={open}
            create={create}
          />
        )}
      </SourceChain>
    </section>
  );
}

/** The range in the header: the week's first and last day, or the anchor's month. */
function monthOrWeekLabel(range: VisibleRange, anchor: Day, fmt: Formats): string {
  if (range.view === 'week') return fmt.span(range.start, addDays(range.end, -1));
  return fmt.month(anchor);
}

interface BodyProps {
  loaded: readonly Loaded[];
  range: VisibleRange;
  anchor: Day;
  today: Day;
  focusDay: Day;
  onFocusDay(day: Day): void;
  rangeLabel: string;
  fmt: Formats;
  open(entry: CalendarEntry): void;
  create(day: Day, minutes: number): void;
}

function Body(props: BodyProps) {
  const { t } = useTranslation('calendar');
  const { loaded, range, fmt } = props;
  const entries = loaded.flatMap((l) => l.entries);
  const placements = placeEntries(entries, range, fmt.timeZone);
  const bySource = new Map(loaded.map((l) => [l.source.index, l.source]));
  const truncated = loaded.some((l) => l.truncated);
  const failed = loaded.some((l) => l.failed);
  const shared = { ...props, placements, bySource };
  return (
    <>
      {truncated ? (
        <p role="status" data-slot="calendar-truncated" className="text-muted-foreground text-sm">
          {t('truncated')}
        </p>
      ) : null}
      {failed ? (
        <p role="alert" data-slot="calendar-failed" className="text-destructive text-sm">
          {t('loadFailed')}
        </p>
      ) : null}
      {range.view === 'month' ? <MonthGrid {...shared} /> : null}
      {range.view === 'week' ? <WeekGrid {...shared} /> : null}
      {range.view === 'agenda' ? <Agenda {...shared} /> : null}
    </>
  );
}

type ViewProps = BodyProps & {
  placements: Map<Day, Placement[]>;
  bySource: ReadonlyMap<number, VisibleSource>;
};

// ---------- entries ----------

function EntryButton({
  placement,
  time,
  bySource,
  open,
  className,
  style,
}: {
  placement: Placement;
  time: string;
  bySource: ReadonlyMap<number, VisibleSource>;
  open(entry: CalendarEntry): void;
  className?: string;
  style?: CSSProperties;
}) {
  const { t, i18n } = useTranslation('calendar');
  const { entry } = placement;
  const colour = colorLabel(entry, bySource.get(entry.source), i18n.language);
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    e.stopPropagation();
    open(entry);
  };
  return (
    <button
      type="button"
      data-slot="calendar-entry"
      data-entry-key={entry.key}
      data-start-minutes={placement.allDay ? undefined : placement.startMinutes}
      data-end-minutes={placement.allDay ? undefined : placement.endMinutes}
      onClick={() => open(entry)}
      onKeyDown={onKeyDown}
      className={cn(
        'flex w-full min-w-0 items-center gap-1 rounded-sm border-s-4 bg-muted/60 px-1 text-start text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring',
        className,
      )}
      style={{ borderInlineStartColor: colorOf(entry), ...style }}
    >
      {time ? <span className="shrink-0 tabular-nums">{time}</span> : null}
      <span className="truncate">{entry.title || t('untitled')}</span>
      {colour ? <span className="sr-only">{colour}</span> : null}
    </button>
  );
}

/** The time an entry shows on a day: its start on the first day, nothing for a date entry. */
const startTime = (p: Placement, fmt: Formats) =>
  p.allDay || !p.first ? '' : fmt.time(p.startMinutes);

// ---------- days ----------

/** The props of a day cell: focus, `create` by click on the empty part or Enter, today. */
function dayCell(props: ViewProps, day: Day, minutes: number, focusable: boolean) {
  return {
    role: 'gridcell',
    'data-day': day,
    tabIndex: focusable && day === props.focusDay ? 0 : -1,
    'aria-current': day === props.today ? ('date' as const) : undefined,
    onFocus: (e: FocusEvent<HTMLElement>) => {
      if (e.target === e.currentTarget) props.onFocusDay(day);
    },
    onClick: (e: MouseEvent<HTMLElement>) => {
      if ((e.target as HTMLElement).closest('button')) return;
      props.create(day, minutes);
    },
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      if (e.key !== 'Enter' || e.target !== e.currentTarget) return;
      e.preventDefault();
      props.create(day, minutes);
    },
  };
}

function WeekdayHeaders({ days, fmt }: { days: readonly Day[]; fmt: Formats }) {
  return (
    <>
      {days.map((day) => (
        <th
          key={day}
          scope="col"
          abbr={fmt.weekdayLong(day)}
          className="px-1 py-1 text-center font-normal text-muted-foreground text-xs"
        >
          {fmt.weekday(day)}
        </th>
      ))}
    </>
  );
}

const CELL = 'border p-1 align-top focus-visible:outline-2 focus-visible:outline-ring';

function MonthGrid(props: ViewProps) {
  const { t } = useTranslation('calendar');
  const { range, placements, fmt, anchor } = props;
  const [expanded, setExpanded] = useState<Day | null>(null);
  const month = startOfMonth(anchor).slice(0, 7);
  return (
    <table
      // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the ARIA grid pattern on a table of days (arrow keys move between cells, T10CS05)
      role="grid"
      aria-label={props.rangeLabel}
      data-slot="calendar-month"
      className="w-full table-fixed border-collapse"
    >
      <thead>
        <tr>
          <WeekdayHeaders days={range.weeks[0] ?? []} fmt={fmt} />
        </tr>
      </thead>
      <tbody>
        {range.weeks.map((week) => (
          <tr key={week[0]}>
            {week.map((day) => {
              const list = placements.get(day) ?? [];
              const open = expanded === day;
              const shown = open ? list : list.slice(0, MONTH_SHOWN);
              const hidden = list.length - shown.length;
              const outside = day.slice(0, 7) !== month;
              return (
                <td
                  key={day}
                  {...dayCell(props, day, 0, true)}
                  aria-label={fmt.full(day)}
                  data-outside={outside ? '' : undefined}
                  className={cn(CELL, 'h-24', outside && 'bg-muted/30 text-muted-foreground')}
                >
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span
                      className={cn(
                        'self-end px-1 text-xs tabular-nums',
                        day === props.today && 'rounded-full bg-primary text-primary-foreground',
                      )}
                    >
                      {fmt.dayNumber(day)}
                    </span>
                    {shown.map((p) => (
                      <EntryButton
                        key={p.entry.key}
                        placement={p}
                        time={startTime(p, fmt)}
                        bySource={props.bySource}
                        open={props.open}
                      />
                    ))}
                    {hidden > 0 || open ? (
                      <button
                        type="button"
                        data-slot="calendar-more"
                        aria-expanded={open}
                        onClick={() => setExpanded(open ? null : day)}
                        className="self-start px-1 text-muted-foreground text-xs hover:underline"
                      >
                        {open ? t('less') : t('more', { count: hidden })}
                      </button>
                    ) : null}
                  </div>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function WeekGrid(props: ViewProps) {
  const { t } = useTranslation('calendar');
  const { range, placements, fmt } = props;
  const days = range.weeks[0] ?? [];
  // Per day, the date-time entries by the hour they start in on that day.
  const byHour = new Map<Day, Map<number, Placement[]>>();
  for (const day of days) {
    const hours = new Map<number, Placement[]>();
    for (const p of placements.get(day) ?? []) {
      if (p.allDay) continue;
      const h = Math.min(23, Math.floor(p.startMinutes / 60));
      hours.set(h, [...(hours.get(h) ?? []), p]);
    }
    byHour.set(day, hours);
  }
  const rowHeader = 'w-16 border px-1 text-end align-top font-normal text-muted-foreground text-xs';
  return (
    <div className="max-h-[40rem] overflow-y-auto">
      <table
        // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the ARIA grid pattern on a table of days and hours
        role="grid"
        aria-label={props.rangeLabel}
        data-slot="calendar-week"
        className="w-full table-fixed border-collapse"
      >
        <thead className="sticky top-0 z-10 bg-background">
          <tr>
            <td className="w-16 border">
              <span className="sr-only">{t('hour')}</span>
            </td>
            <WeekdayHeaders days={days} fmt={fmt} />
          </tr>
          <tr data-slot="calendar-day-numbers">
            <td className="w-16 border" />
            {days.map((day) => (
              <td key={day} className="border text-center text-xs tabular-nums">
                {fmt.dayNumber(day)}
              </td>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr data-slot="calendar-all-day">
            <th scope="row" className={rowHeader}>
              {t('allDay')}
            </th>
            {days.map((day) => (
              <td
                key={day}
                {...dayCell(props, day, 0, true)}
                aria-label={fmt.full(day)}
                className={cn(CELL, 'h-8')}
              >
                <div className="flex min-w-0 flex-col gap-0.5">
                  {(placements.get(day) ?? [])
                    .filter((p) => p.allDay)
                    .map((p) => (
                      <EntryButton
                        key={p.entry.key}
                        placement={p}
                        time=""
                        bySource={props.bySource}
                        open={props.open}
                      />
                    ))}
                </div>
              </td>
            ))}
          </tr>
          {HOURS.map((h) => (
            <tr key={h} data-hour={h}>
              <th scope="row" className={rowHeader}>
                {fmt.hour(h)}
              </th>
              {days.map((day) => {
                const starting = byHour.get(day)?.get(h) ?? [];
                return (
                  <td
                    key={day}
                    {...dayCell(props, day, h * 60, false)}
                    data-hour={h}
                    className={cn(CELL, 'relative h-12 p-0')}
                  >
                    {starting.map((p, i) => (
                      <EntryButton
                        key={p.entry.key}
                        placement={p}
                        time={startTime(p, fmt)}
                        bySource={props.bySource}
                        open={props.open}
                        className="absolute z-[1] items-start overflow-hidden"
                        style={{
                          top: `${((p.startMinutes % 60) / 60) * 100}%`,
                          height: `${Math.max(25, ((p.endMinutes - p.startMinutes) / 60) * 100)}%`,
                          insetInlineStart: `${(i / starting.length) * 100}%`,
                          width: `${100 / starting.length}%`,
                        }}
                      />
                    ))}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Agenda(props: ViewProps) {
  const { t } = useTranslation('calendar');
  const { range, placements, fmt } = props;
  const days = [...placements.entries()].filter(
    ([day, list]) => list.length > 0 && day >= range.start && day < range.end,
  );
  if (days.length === 0) {
    return (
      <p data-slot="calendar-agenda-empty" className="text-muted-foreground text-sm">
        {t('empty')}
      </p>
    );
  }
  const timeOf = (p: Placement) =>
    p.allDay ? t('allDay') : `${fmt.time(p.startMinutes)}–${fmt.time(p.endMinutes)}`;
  return (
    <ol data-slot="calendar-agenda" aria-label={props.rangeLabel} className="flex flex-col gap-3">
      {days.map(([day, list]) => (
        <li key={day} data-day={day} aria-current={day === props.today ? 'date' : undefined}>
          <h3 className="font-medium text-sm">{fmt.full(day)}</h3>
          <ul className="mt-1 flex flex-col gap-1">
            {list.map((p) => (
              <li key={p.entry.key}>
                <EntryButton
                  placement={p}
                  time={timeOf(p)}
                  bySource={props.bySource}
                  open={props.open}
                  className="py-1 text-sm"
                />
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}
