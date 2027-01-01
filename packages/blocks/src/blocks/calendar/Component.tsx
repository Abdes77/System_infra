// The calendar block in the page: records of up to three sources by a date or date-time field in
// a month, week or agenda view. Each source is read with `useRecords` over the visible range (all
// pages up to five); the header and the empty grid show at once and entries appear as their
// sources load. A click on an entry emits `open`; a click on the empty part of a day (week view:
// of an hour), or Enter on a focused day, emits `create`. Date-times show in the browser's time
// zone; dates never shift.
//
// Moving (docs/design/part-10.md section 4.4): where the user may move a source's entries, an
// entry is dragged onto a day or an hour (a pointer sensor that starts after a few pixels, so a
// click still opens), or Enter on it opens a menu with "Open" and "Move to…" (`MoveDialog.tsx`).
// The move is saved with `updateRecord` and the version the entry was loaded with; a conflict
// says so and reloads the source, any other refusal shows the store's message. Where moving is
// not offered, Enter on an entry emits `open`.
//
// Without an action bound to `open` (`BlockProps.leads`) an entry that cannot be moved is plain
// text, and the menu of one that can holds "Move to…" alone and also opens by a click. Without one
// bound to `create` the days keep their focus and keys, and a click or Enter on them does nothing.
//
// A drop lands on the cell under the pointer when the button is released (`dropIdAt`): the drag
// context's `over` is the collision of the last pointer move it rendered, which on a busy page
// can be a cell the pointer only passed on its way.
//
// On a phone (`usePhone`) the month fits the screen: a day shows a dot and the number of its
// entries, and a press on it lists them under the day's week (`PhoneDay`).
import {
  type Announcements,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  type DragStartEvent,
  PointerSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { text as pickText, useTranslation } from '@erp/i18n';
import { Button, Card, cn } from '@erp/ui';
import {
  type ComponentProps,
  type CSSProperties,
  type FocusEvent,
  Fragment,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { BlockProps, RecordsQuery } from '../../contract.ts';
import {
  type BlockDataError,
  type RecordsState,
  useAction,
  usePageScope,
  useRecords,
} from '../../hooks.ts';
import { colorLabel, colorOf, entriesOf } from './entries.ts';
import MoveDialog from './MoveDialog.tsx';
import {
  addDays,
  type CalendarEntry,
  type CalendarView,
  type Day,
  dayOfInstant,
  firstDayOfWeek,
  focusAfterKey,
  instantOf,
  moveEntry,
  movePatch,
  type Placement,
  placeEntries,
  rangeBounds,
  shiftAnchor,
  startOfMonth,
  type VisibleRange,
  visibleRange,
  type Weekday,
} from './model.ts';
import {
  canMoveSource,
  type DropTarget,
  dayDropId,
  dragId,
  dropMove,
  entrySourceOf,
  hourDropId,
  isSamePlace,
  parseDragId,
  parseDropId,
  placeOf,
} from './move.ts';
import { usePhone } from './phone.ts';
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
  /** Reads the source again (after a conflict). */
  refetch(): void;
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
    { source, entries, truncated, failed: records.status === 'error', refetch: records.refetch },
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
    const weekdayNarrow = make({ weekday: 'narrow' });
    const count = new Intl.NumberFormat(lang);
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
      /** The shortest name of a weekday: one letter in most languages. */
      weekdayNarrow: (day: Day) => weekdayNarrow.format(dateOf(day)),
      count: (n: number) => count.format(n),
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

/** The arrow of Previous or Next, turned round where the text runs from right to left. */
function Chevron({ path }: { path: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="size-4 rtl:-scale-x-100"
    >
      <path d={path} />
    </svg>
  );
}

function Calendar({ id, settings, emit, leads, sources }: CalendarProps) {
  const { t, i18n } = useTranslation('calendar');
  const lang = i18n.language;
  const { scope } = usePageScope();
  const { printPage } = useAction();
  const timeZone = useMemo(browserTimeZone, []);
  const today = dayOfInstant(scope.now, timeZone);
  const firstDay = firstDayOfWeek(settings.weekStart, lang);
  const [view, setView] = useState<CalendarView>(settings.view);
  const [anchor, setAnchor] = useState<Day>(today);
  const [focused, setFocused] = useState<Day | null>(null);
  // Counts the presses on "Today": the week brings the day into view again, also when it is shown.
  const [todays, setTodays] = useState(0);
  // Set by a key that moves the focus: the grid puts the DOM focus on the new day once it shows.
  const moveFocus = useRef(false);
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

  /**
   * The grid's focus goes to `day`; the anchor follows when the day is outside the range, and
   * on Page Up or Down in the month view (`page`) always, so that month is the one shown even
   * when the day is a leading or trailing cell of the current grid.
   */
  const focusKey = (day: Day, page: boolean) => {
    moveFocus.current = true;
    setFocused(day);
    if (!inRange(day) || (page && view === 'month')) setAnchor(day);
  };

  const create =
    leads?.('create') === false
      ? undefined
      : (day: Day, minutes: number) =>
          emit('create', { date: day, start: instantOf(day, minutes, timeZone) });
  const open =
    leads?.('open') === false
      ? undefined
      : (entry: CalendarEntry) => emit('open', { id: entry.id, typeId: entry.typeId });
  const label = settings.label ? pickText(settings.label, lang) : '';

  return (
    <section
      data-slot="calendar-block"
      data-block-id={id}
      data-view={view}
      className="flex flex-col gap-3"
    >
      <header className="flex flex-wrap items-center justify-between gap-2.5">
        {label ? <h2 className="w-full wrap-anywhere text-base font-bold">{label}</h2> : null}
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
          <fieldset className="flex min-w-0 gap-1 border-0 p-0">
            <legend className="sr-only">{t('navigation')}</legend>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="bg-card"
              data-slot="calendar-previous"
              onClick={() => setAnchor(shiftAnchor(view, anchor, -1))}
            >
              <Chevron path="m15 18-6-6 6-6" />
              <span className="sr-only">{t('previous')}</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              className="bg-card font-semibold"
              data-slot="calendar-today"
              onClick={() => {
                setAnchor(today);
                setFocused(today);
                setTodays((n) => n + 1);
              }}
            >
              {t('today')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="bg-card"
              data-slot="calendar-next"
              onClick={() => setAnchor(shiftAnchor(view, anchor, 1))}
            >
              <Chevron path="m9 18 6-6-6-6" />
              <span className="sr-only">{t('next')}</span>
            </Button>
          </fieldset>
          <p data-slot="calendar-range" aria-live="polite" className="font-bold text-lg">
            {rangeLabel}
          </p>
        </div>
        <div className="ms-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
          <fieldset className="flex min-w-0 flex-wrap gap-0.5 rounded-lg border-0 bg-muted p-1 sm:min-h-9">
            <legend className="sr-only">{t('views.label')}</legend>
            {VIEWS.map((v) => (
              <Button
                key={v}
                type="button"
                variant="ghost"
                aria-pressed={v === view}
                data-view={v}
                onClick={() => setView(v)}
                className={cn(
                  'h-9 px-3 font-semibold text-[13px] sm:h-7',
                  v === view
                    ? 'bg-card text-foreground shadow-sm hover:bg-card'
                    : 'text-muted-foreground',
                )}
              >
                {t(`views.${v}`)}
              </Button>
            ))}
          </fieldset>
          {printPage ? (
            <Button
              type="button"
              variant="outline"
              className="bg-card font-semibold"
              data-slot="calendar-pdf"
              onClick={() => printPage()}
            >
              {t('pdf')}
            </Button>
          ) : null}
        </div>
      </header>
      <SourceChain sources={sources} queries={queries} index={0} loaded={[]}>
        {(loaded) => (
          <Body
            loaded={loaded}
            range={range}
            anchor={anchor}
            today={today}
            focusDay={focusDay}
            todays={todays}
            onFocusDay={setFocused}
            onMoveFocus={focusKey}
            moveFocus={moveFocus}
            firstDay={firstDay}
            rangeLabel={rangeLabel}
            gridLabel={label ? `${label}: ${rangeLabel}` : rangeLabel}
            fmt={fmt}
            open={open}
            create={create}
            allowMove={settings.allowMove}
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
  /** How often "Today" was pressed. */
  todays: number;
  onFocusDay(day: Day): void;
  /**
   * A key moved the focus to this day (the anchor follows when it is out of range, and on Page
   * Up or Down, `page`, in the month view).
   */
  onMoveFocus(day: Day, page: boolean): void;
  /** True from such a key until the grid has put the DOM focus on the day. */
  moveFocus: { current: boolean };
  firstDay: Weekday;
  rangeLabel: string;
  /** The grid's accessible name: the block label with the range, else the range. */
  gridLabel: string;
  fmt: Formats;
  /** Undefined when opening an entry leads nowhere. */
  open: ((entry: CalendarEntry) => void) | undefined;
  /** Undefined when creating on a day leads nowhere. */
  create: ((day: Day, minutes: number) => void) | undefined;
  allowMove: boolean;
}

/** An entry shown in one place: the button it is shown as and the day it is on. */
interface EntryPlace {
  entry: CalendarEntry;
  anchor: HTMLElement;
  day: Day;
}

/** What the views need to offer moving. */
interface Moving {
  /** Some source's entries may be moved: days and hours take drops. */
  canDrop: boolean;
  movable(entry: CalendarEntry): boolean;
  busy(entry: CalendarEntry): boolean;
  /** The menu of this entry, shown on this day, is open. */
  menuOpen(entry: CalendarEntry, day: Day): boolean;
  openMenu(entry: CalendarEntry, anchor: HTMLElement, day: Day): void;
}

/** Puts the focus back on an entry: its button, else the entry elsewhere, else its day. */
function focusBack(place: EntryPlace, root: Element | null) {
  if (place.anchor.isConnected) {
    place.anchor.focus();
    return;
  }
  const again =
    root?.querySelector<HTMLElement>(`[data-entry-key="${place.entry.key}"]`) ??
    root?.querySelector<HTMLElement>(`[role="gridcell"][data-day="${place.day}"]`) ??
    // The agenda has no days of its own to go to.
    root?.querySelector<HTMLElement>('[data-slot="calendar-today"]');
  again?.focus();
}

function Body(props: BodyProps) {
  const { t } = useTranslation('calendar');
  const { loaded, range, fmt, allowMove, open } = props;
  const { updateRecord } = useAction();
  const entries = loaded.flatMap((l) => l.entries);
  const placements = placeEntries(entries, range, fmt.timeZone);
  const bySource = new Map(loaded.map((l) => [l.source.index, l.source]));
  const truncated = loaded.some((l) => l.truncated);
  const failed = loaded.some((l) => l.failed);

  const movableSources = new Set(
    loaded.filter((l) => canMoveSource(allowMove, l.source)).map((l) => l.source.index),
  );
  const byKey = new Map(entries.map((e) => [e.key, e]));
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
  const busyRef = useRef(new Set<string>());
  const [message, setMessage] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const [menu, setMenu] = useState<(EntryPlace & { top: number; start: number }) | null>(null);
  const [dialog, setDialog] = useState<EntryPlace | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const rootRef = useRef<Element | null>(null);
  // The entry "Move to…" has moved: once its new rows arrive its old button is gone, and with it
  // the focus, which then goes on to the entry at its new place.
  const movedRef = useRef<EntryPlace | null>(null);
  useEffect(() => {
    const place = movedRef.current;
    if (!place || place.anchor.isConnected) return;
    movedRef.current = null;
    if (document.activeElement === document.body) focusBack(place, rootRef.current);
  });
  const dndId = useId();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  // The pointer of the drag in progress, kept from the native events as they arrive.
  const pointerRef = useRef<{ x: number; y: number } | null>(null);
  // The calendar the drag started in: a cell of another calendar on the page is not a drop target.
  const dragScopeRef = useRef<Element | null>(null);
  const stopTrackingRef = useRef<(() => void) | null>(null);
  const stopTracking = () => {
    stopTrackingRef.current?.();
    stopTrackingRef.current = null;
  };
  const trackPointer = (start: Event) => {
    stopTracking();
    pointerRef.current = pointOf(start);
    const follow = (ev: Event) => {
      pointerRef.current = pointOf(ev) ?? pointerRef.current;
    };
    window.addEventListener('pointermove', follow, true);
    window.addEventListener('pointerup', follow, true);
    stopTrackingRef.current = () => {
      window.removeEventListener('pointermove', follow, true);
      window.removeEventListener('pointerup', follow, true);
    };
  };
  useEffect(() => () => stopTrackingRef.current?.(), []);

  const titleOf = (entry: CalendarEntry) => entry.title || t('untitled');
  const setBusyKey = (key: string, on: boolean) => {
    if (on) busyRef.current.add(key);
    else busyRef.current.delete(key);
    setBusy(new Set(busyRef.current));
  };
  const movedText = (entry: CalendarEntry, start: string) => {
    const at = placeOf(entry.kind, start, fmt.timeZone);
    const title = titleOf(entry);
    return at.minutes === null
      ? t('moved', { title, date: fmt.full(at.day) })
      : t('movedTime', { title, date: fmt.full(at.day), time: fmt.time(at.minutes) });
  };

  /**
   * A refused move: the rows put the entry back, and the button that has the focus at the new place
   * goes with it. They may have done so already, or do it in a moment.
   */
  const followBack = (asked: EntryPlace) => {
    movedRef.current = null;
    const at = document.activeElement;
    if (at === document.body) focusBack(asked, rootRef.current);
    else if (at instanceof HTMLElement && at.dataset.entryKey === asked.entry.key)
      movedRef.current = { ...asked, anchor: at };
  };

  /**
   * Saves the move of an entry to a place, with the version it was loaded with. `asked` is where
   * "Move to…" was asked for: the focus goes along with the entry, there and back.
   */
  const save = (entry: CalendarEntry, target: DropTarget, asked?: EntryPlace) => {
    const source = bySource.get(entry.source);
    const from = loaded.find((l) => l.source.index === entry.source);
    if (!source || !from || !movableSources.has(entry.source)) return;
    if (busyRef.current.has(entry.key)) return;
    const moved = moveEntry(entry, target, fmt.timeZone);
    if (isSamePlace(entry, moved)) return;
    const patch = movePatch(entry, moved, entrySourceOf(source));
    setMessage('');
    setAnnouncement('');
    setBusyKey(entry.key, true);
    movedRef.current = asked ?? null;
    updateRecord(entry.typeId, entry.id, entry.version, patch)
      .then(
        () => setAnnouncement(movedText(entry, moved.start)),
        (error: BlockDataError | undefined) => {
          if (asked) followBack(asked);
          if (error?.code === 'CONFLICT') {
            setMessage(t('conflict', { title: titleOf(entry) }));
            from.refetch();
            return;
          }
          // A call that ended without an answer has only the browser's own words, and an error of
          // the device (offline, its queue full) only its code.
          const wordless = error?.code === 'UNKNOWN' || error?.message === error?.code;
          const why = wordless ? '' : error?.message;
          setMessage(why || t('moveFailed', { title: titleOf(entry) }));
        },
      )
      .finally(() => setBusyKey(entry.key, false));
  };

  const moving: Moving = {
    canDrop: movableSources.size > 0,
    movable: (entry) => movableSources.has(entry.source),
    busy: (entry) => busy.has(entry.key),
    menuOpen: (entry, day) => menu?.entry.key === entry.key && menu.day === day,
    openMenu: (entry, anchor, day) => {
      rootRef.current = anchor.closest('[data-slot="calendar-block"]');
      const rect = anchor.getBoundingClientRect();
      const rtl = getComputedStyle(anchor).direction === 'rtl';
      setMenu({
        entry,
        anchor,
        day,
        top: rect.bottom + 4,
        start: rtl ? window.innerWidth - rect.right : rect.left,
      });
    },
  };
  const closeMenu = (refocus: boolean) => {
    if (!menu) return;
    setMenu(null);
    if (refocus) focusBack(menu, rootRef.current);
  };

  const onDragStart = (e: DragStartEvent) => {
    setMessage('');
    setAnnouncement('');
    setMenu(null);
    setDragging(parseDragId(e.active.id)?.key ?? null);
    trackPointer(e.activatorEvent);
    const from = e.activatorEvent?.target;
    dragScopeRef.current =
      from instanceof Element ? from.closest('[data-slot="calendar-block"]') : null;
  };
  const onDragEnd = (e: DragEndEvent) => {
    setDragging(null);
    const point = pointerRef.current;
    stopTracking();
    pointerRef.current = null;
    const drag = parseDragId(e.active.id);
    const entry = drag ? byKey.get(drag.key) : undefined;
    if (!drag || !entry) return;
    const scope = dragScopeRef.current;
    dragScopeRef.current = null;
    const under = dropIdAt(point, scope);
    const over = under === undefined ? (e.over?.id ?? null) : under;
    const target = dropMove(entry, drag.origin, over, fmt.timeZone);
    if (target) save(entry, target);
  };
  const entryOf = (id: unknown) => {
    const drag = parseDragId(id);
    return drag ? byKey.get(drag.key) : undefined;
  };
  const announcements: Announcements = {
    onDragStart: ({ active }) => {
      const entry = entryOf(active.id);
      return entry ? t('drag.start', { title: titleOf(entry) }) : undefined;
    },
    onDragOver: ({ active, over }) => {
      const entry = entryOf(active.id);
      const target = parseDropId(over?.id);
      if (!entry || !target) return undefined;
      const title = titleOf(entry);
      return target.minutes === undefined
        ? t('drag.over', { title, date: fmt.full(target.day) })
        : t('drag.overTime', {
            title,
            date: fmt.full(target.day),
            time: fmt.time(target.minutes),
          });
    },
    // A move announces itself once it is saved.
    onDragEnd: () => undefined,
    onDragCancel: ({ active }) => {
      const entry = entryOf(active.id);
      return entry ? t('drag.cancel', { title: titleOf(entry) }) : undefined;
    },
  };
  const draggedEntry = dragging ? byKey.get(dragging) : undefined;

  const shared = { ...props, placements, bySource, moving };
  return (
    <>
      <p
        role="alert"
        data-slot="calendar-message"
        className="wrap-anywhere text-destructive text-sm empty:hidden"
      >
        {message}
      </p>
      <p role="status" data-slot="calendar-announcement" className="sr-only">
        {announcement}
      </p>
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
      <DndContext
        id={dndId}
        sensors={moving.canDrop ? sensors : []}
        collisionDetection={pointerWithin}
        accessibility={{
          announcements,
          // The first text names "open this entry": where that leads nowhere it would tell of it.
          screenReaderInstructions: { draggable: t(open ? 'instructions' : 'instructionsMove') },
        }}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => {
          stopTracking();
          dragScopeRef.current = null;
          pointerRef.current = null;
          setDragging(null);
        }}
      >
        {range.view === 'month' ? <MonthGrid {...shared} /> : null}
        {range.view === 'week' ? <WeekGrid {...shared} /> : null}
        {range.view === 'agenda' ? <Agenda {...shared} /> : null}
        <DragOverlay dropAnimation={null}>
          {draggedEntry ? (
            <div
              data-slot="calendar-drag-overlay"
              className="cursor-grabbing rounded-sm border-s-4 bg-background px-1 text-xs shadow-md"
              style={{ borderInlineStartColor: colorOf(draggedEntry) }}
            >
              {titleOf(draggedEntry)}
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
      {menu ? (
        <EntryMenu
          title={titleOf(menu.entry)}
          busy={busy.has(menu.entry.key)}
          top={menu.top}
          start={menu.start}
          onOpen={
            open &&
            (() => {
              closeMenu(true);
              open(menu.entry);
            })
          }
          onMove={() => {
            setMenu(null);
            setDialog(menu);
          }}
          onClose={closeMenu}
        />
      ) : null}
      {dialog ? (
        <MoveDialog
          key={dialog.entry.key}
          entry={dialog.entry}
          title={titleOf(dialog.entry)}
          timeZone={fmt.timeZone}
          onMove={(target) => save(dialog.entry, target, dialog)}
          onClose={() => setDialog(null)}
          onClosed={() => focusBack(dialog, rootRef.current)}
        />
      ) : null}
    </>
  );
}

/**
 * The small menu of a movable entry: "Open" (when that leads anywhere) and "Move to…", arrow keys
 * between them.
 */
function EntryMenu(props: {
  title: string;
  busy: boolean;
  top: number;
  start: number;
  onOpen: (() => void) | undefined;
  onMove(): void;
  onClose(refocus: boolean): void;
}) {
  const { t } = useTranslation('calendar');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, []);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      props.onClose(true);
      return;
    }
    const items = [
      ...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? []),
    ];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const last = items.length - 1;
    const next =
      e.key === 'ArrowDown'
        ? at >= last
          ? 0
          : at + 1
        : e.key === 'ArrowUp'
          ? at <= 0
            ? last
            : at - 1
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? last
              : -1;
    if (next < 0) return;
    e.preventDefault();
    items[next]?.focus();
  };
  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (!ref.current?.contains(e.relatedTarget as Node | null)) props.onClose(false);
  };
  const item =
    'flex w-full items-center rounded-sm px-2 py-1.5 text-start text-sm max-sm:min-h-9 hover:bg-accent focus:bg-accent focus:outline-hidden disabled:opacity-50';
  return (
    <div
      ref={ref}
      role="menu"
      aria-label={t('menu.label', { title: props.title })}
      data-slot="calendar-entry-menu"
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onBlur={onBlur}
      className="fixed z-50 flex min-w-32 flex-col rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
      style={{ top: props.top, insetInlineStart: props.start }}
    >
      {props.onOpen ? (
        <button
          type="button"
          role="menuitem"
          tabIndex={-1}
          data-slot="calendar-menu-open"
          className={item}
          onClick={props.onOpen}
        >
          {t('menu.open')}
        </button>
      ) : null}
      <button
        type="button"
        role="menuitem"
        tabIndex={-1}
        data-slot="calendar-menu-move"
        disabled={props.busy}
        className={item}
        onClick={props.onMove}
      >
        {t('menu.moveTo')}
      </button>
    </div>
  );
}

type ViewProps = BodyProps & {
  placements: Map<Day, Placement[]>;
  bySource: ReadonlyMap<number, VisibleSource>;
  moving: Moving;
};

/** The client position of a pointer or mouse event, `null` for any other event. */
function pointOf(ev: Event | null | undefined): { x: number; y: number } | null {
  const { clientX, clientY } = (ev ?? {}) as { clientX?: unknown; clientY?: unknown };
  return typeof clientX === 'number' && typeof clientY === 'number'
    ? { x: clientX, y: clientY }
    : null;
}

/**
 * The droppable id of the cell under a point (`data-drop-id`, set on the cells that take drops),
 * `null` when the point is over no such cell, `undefined` when it is not known (no point, or a
 * document without `elementsFromPoint`): the drag context's `over` decides then. A cell outside
 * `scope` (the calendar the drag started in, when known) belongs to another calendar: `null`.
 */
function dropIdAt(
  point: { x: number; y: number } | null,
  scope: Element | null,
): string | null | undefined {
  if (!point || typeof document.elementsFromPoint !== 'function') return undefined;
  for (const el of document.elementsFromPoint(point.x, point.y)) {
    const cell = el.closest('[data-drop-id]');
    const id = cell?.getAttribute('data-drop-id');
    if (cell && id) return scope && !scope.contains(cell) ? null : id;
  }
  return null;
}

/** A day or hour cell that takes a dropped entry where moving is offered. */
function DropCell({
  dropId,
  droppable,
  className,
  children,
  ...rest
}: ComponentProps<'td'> & { dropId: string; droppable: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: dropId, disabled: !droppable });
  return (
    <td
      ref={setNodeRef}
      {...rest}
      data-drop-id={droppable ? dropId : undefined}
      data-over={isOver ? '' : undefined}
      className={cn(className, isOver && 'ring-2 ring-ring ring-inset')}
    >
      {children}
    </td>
  );
}

// ---------- entries ----------

function Entry({
  placement,
  time,
  bySource,
  open,
  moving,
  origin,
  draggable = true,
  className,
  style,
}: {
  placement: Placement;
  time: string;
  bySource: ReadonlyMap<number, VisibleSource>;
  open: BodyProps['open'];
  moving: Moving;
  /** The droppable id of the place the entry is shown in. */
  origin: string;
  /** False where the view has no drag (the agenda). */
  draggable?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  const { t, i18n } = useTranslation('calendar');
  const { entry } = placement;
  const colour = colorLabel(entry, bySource.get(entry.source), i18n.language);
  const movable = moving.movable(entry);
  const busy = moving.busy(entry);
  const canDrag = draggable && movable && !busy;
  const drag = useDraggable({ id: dragId(entry.key, origin), disabled: !canDrag });
  const look =
    'flex w-full min-w-0 items-center gap-1.5 overflow-hidden whitespace-nowrap rounded-md border-s-4 bg-secondary px-1.5 py-0.5 text-start text-secondary-foreground text-xs';
  const colours = { borderInlineStartColor: colorOf(entry), ...style };
  const body = (
    <>
      {/* The time stays first in the entry's name; on the screen the title leads. */}
      {time ? (
        <span className="order-last min-w-0 truncate text-muted-foreground tabular-nums">
          {time}
        </span>
      ) : null}
      <span className="max-w-full shrink-0 truncate font-bold">{entry.title || t('untitled')}</span>
      {colour ? <span className="sr-only">{colour}</span> : null}
    </>
  );
  if (!movable && !open) {
    return (
      <div
        data-slot="calendar-entry"
        data-entry-key={entry.key}
        data-start-minutes={placement.allDay ? undefined : placement.startMinutes}
        data-end-minutes={placement.allDay ? undefined : placement.endMinutes}
        className={cn(look, 'cursor-default', className)}
        style={colours}
      >
        {body}
      </div>
    );
  }
  const openMenu = (anchor: HTMLElement) => {
    // While a move is saved "Move to…" is off: a menu of it alone would have nothing to focus.
    if (open || !busy) moving.openMenu(entry, anchor, placement.day);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== 'Enter' && !(movable && e.key === ' ')) return;
    e.preventDefault();
    e.stopPropagation();
    if (movable) openMenu(e.currentTarget);
    else open?.(entry);
  };
  return (
    <button
      ref={drag.setNodeRef}
      type="button"
      data-slot="calendar-entry"
      data-entry-key={entry.key}
      data-start-minutes={placement.allDay ? undefined : placement.startMinutes}
      data-end-minutes={placement.allDay ? undefined : placement.endMinutes}
      data-draggable={canDrag ? '' : undefined}
      data-busy={busy ? '' : undefined}
      aria-busy={busy || undefined}
      aria-haspopup={movable ? 'menu' : undefined}
      aria-expanded={movable ? moving.menuOpen(entry, placement.day) : undefined}
      aria-describedby={canDrag ? drag.attributes['aria-describedby'] : undefined}
      {...(canDrag ? drag.listeners : {})}
      onClick={(e) => (open ? open(entry) : openMenu(e.currentTarget))}
      onKeyDown={onKeyDown}
      className={cn(
        look,
        'hover:bg-secondary/80 focus-visible:outline-2 focus-visible:outline-ring',
        canDrag && 'cursor-grab',
        busy && 'opacity-60',
        drag.isDragging && 'opacity-40',
        className,
      )}
      style={colours}
    >
      {body}
    </button>
  );
}

/** The time an entry shows on a day: its start on the first day, nothing for a date entry. */
const startTime = (p: Placement, fmt: Formats) =>
  p.allDay || !p.first ? '' : fmt.time(p.startMinutes);

// ---------- days ----------

/**
 * The props of a day cell: focus, `create` by click on the empty part or Enter, today. A cell
 * has no `aria-label`: a label would hide the entries it shows (axe
 * `label-content-name-mismatch`); a month cell names its date in its content, a week cell takes
 * it from its column header and its hour from its row header.
 */
function dayCell(props: ViewProps, day: Day, minutes: number, focusable: boolean) {
  const { create } = props;
  return {
    role: 'gridcell',
    'data-day': day,
    'data-focusable': focusable ? '' : undefined,
    'aria-selected': focusable ? day === props.focusDay : undefined,
    tabIndex: focusable && day === props.focusDay ? 0 : -1,
    'aria-current': day === props.today ? ('date' as const) : undefined,
    onFocus: (e: FocusEvent<HTMLElement>) => {
      if (e.target === e.currentTarget) props.onFocusDay(day);
    },
    ...(create && {
      onClick: (e: MouseEvent<HTMLElement>) => {
        // An entry is no empty part of the day, also when it is no button.
        if ((e.target as HTMLElement).closest('button, [data-slot="calendar-entry"]')) return;
        create(day, minutes);
      },
      onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
        if (e.key !== 'Enter' || e.target !== e.currentTarget) return;
        e.preventDefault();
        create(day, minutes);
      },
    }),
  };
}

/**
 * Keys of a grid (month and week view): the arrow keys, Home, End, Page Up and Page Down on a
 * focused day move the focus (`focusAfterKey`); keys on an entry or its menu are not the grid's.
 * The DOM focus follows the focused day after each such key (roving tabindex: one cell is in
 * the tab order). The direction is the nearest `[dir]` of the event target, as the tabs block
 * reads it.
 */
function useGridKeys(props: ViewProps) {
  const ref = useRef<HTMLTableElement>(null);
  const { focusDay, moveFocus } = props;
  useLayoutEffect(() => {
    if (!moveFocus.current) return;
    const cell = ref.current?.querySelector<HTMLElement>(
      `[role="gridcell"][data-focusable][data-day="${focusDay}"]`,
    );
    if (!cell) return;
    moveFocus.current = false;
    cell.focus();
  });
  const onKeyDown = (e: KeyboardEvent<HTMLTableElement>) => {
    const target = e.target as HTMLElement;
    if (target.getAttribute('role') !== 'gridcell' || e.ctrlKey || e.altKey || e.metaKey) return;
    const day = target.getAttribute('data-day');
    if (!day) return;
    const dir = target.closest('[dir]')?.getAttribute('dir') === 'rtl' ? 'rtl' : 'ltr';
    const next = focusAfterKey(day, e.key, {
      view: props.range.view,
      firstDay: props.firstDay,
      dir,
    });
    if (next === null) return;
    e.preventDefault();
    props.onMoveFocus(next, e.key === 'PageDown' || e.key === 'PageUp');
  };
  return { ref, onKeyDown };
}

/**
 * The column headers. In the week view (`dated`) a column is one day: its header is named by the
 * full date, which a screen reader announces with each cell of the column (the cells carry no
 * label of their own, so their entries stay part of their name). `narrow` (the month on a phone)
 * shows the shortest weekday name and keeps the long one for the screen reader.
 */
function WeekdayHeaders({
  days,
  fmt,
  dated = false,
  narrow = false,
}: {
  days: readonly Day[];
  fmt: Formats;
  dated?: boolean;
  narrow?: boolean;
}) {
  return (
    <>
      {days.map((day) => (
        <th
          key={day}
          scope="col"
          abbr={dated ? fmt.full(day) : fmt.weekdayLong(day)}
          className={cn(
            'border-e border-b px-2.5 py-2 text-start font-bold text-muted-foreground text-xs uppercase tracking-wider last:border-e-0',
            narrow && 'px-0 text-center',
          )}
        >
          {dated || narrow ? (
            <>
              <span aria-hidden="true">{narrow ? fmt.weekdayNarrow(day) : fmt.weekday(day)}</span>
              <span className="sr-only">{narrow ? fmt.weekdayLong(day) : fmt.full(day)}</span>
            </>
          ) : (
            fmt.weekday(day)
          )}
        </th>
      ))}
    </>
  );
}

/** A cell's lines are inside the grid only: the card around the grid draws its edge. */
const CELL =
  'border-e border-b p-1.5 align-top last:border-e-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring';

/**
 * The card around a grid: a grid wider than it scrolls inside it, the page does not. `relative`
 * keeps the hidden texts of the cells, which are positioned, inside the scroll.
 */
const GRID_CARD = 'relative block overflow-auto py-0 shadow-none';

/** The grid keeps a readable width on a narrow screen and drops the lines of its last row. */
const GRID = 'w-full min-w-160 table-fixed border-collapse [&_tbody_tr:last-child>*]:border-b-0';

/** A day's number; today's stands in a filled circle. */
const dayNumberClass = (today: boolean) =>
  cn(
    'flex h-6 min-w-6 items-center justify-center text-xs tabular-nums',
    today
      ? 'w-6 rounded-full bg-primary font-bold text-primary-foreground'
      : 'w-fit px-1 font-semibold',
  );

/**
 * The entries of a day in the month on a phone: a dot and their number, 36 px high. A press on it
 * shows and hides the day's titles (`PhoneDay`, `controls` is its id).
 */
function PhoneDayCount(props: {
  count: number;
  fmt: Formats;
  open: boolean;
  controls: string;
  onToggle(): void;
}) {
  const { t } = useTranslation('common');
  return (
    <button
      type="button"
      data-slot="calendar-more"
      aria-expanded={props.open}
      aria-controls={props.open ? props.controls : undefined}
      onClick={props.onToggle}
      className={cn(
        'flex h-9 w-full items-center justify-center gap-1 rounded-md font-semibold text-foreground text-xs tabular-nums focus-visible:outline-2 focus-visible:outline-ring',
        props.open && 'bg-secondary text-secondary-foreground',
      )}
    >
      <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-primary" />
      <span aria-hidden="true">{props.fmt.count(props.count)}</span>
      <span className="sr-only">{t('items', { count: props.count })}</span>
    </button>
  );
}

/**
 * The row under a week of the month on a phone: the open day, named, and its entries over the
 * whole width. It is brought into view when it opens, also for another day of the same week.
 */
function PhoneDay({ id, day, view }: { id: string; day: Day; view: ViewProps }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView?.({ block: 'nearest' });
  }, [day]);
  return (
    <tr>
      <td colSpan={7} className="border-b p-2">
        <section ref={ref} id={id} aria-labelledby={`${id}-name`} data-slot="calendar-day">
          <h3 id={`${id}-name`} className="font-medium text-sm">
            {view.fmt.full(day)}
          </h3>
          <ul className="mt-1 flex flex-col gap-1">
            {(view.placements.get(day) ?? []).map((p) => (
              <li key={p.entry.key}>
                <Entry
                  placement={p}
                  time={startTime(p, view.fmt)}
                  bySource={view.bySource}
                  open={view.open}
                  moving={view.moving}
                  origin={dayDropId(day)}
                  className="min-h-9 text-sm"
                />
              </li>
            ))}
          </ul>
        </section>
      </td>
    </tr>
  );
}

function MonthGrid(props: ViewProps) {
  const { t } = useTranslation('calendar');
  const { range, placements, fmt, anchor } = props;
  const [expanded, setExpanded] = useState<Day | null>(null);
  const keys = useGridKeys(props);
  const phone = usePhone();
  const dayId = useId();
  const month = startOfMonth(anchor).slice(0, 7);
  return (
    <Card className={GRID_CARD}>
      <table
        // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the ARIA grid pattern on a table of days (arrow keys move between cells, T10CS05)
        role="grid"
        aria-label={props.gridLabel}
        ref={keys.ref}
        onKeyDown={keys.onKeyDown}
        data-slot="calendar-month"
        className={cn(GRID, phone && 'min-w-0')}
      >
        <thead className="bg-muted">
          <tr>
            <WeekdayHeaders days={range.weeks[0] ?? []} fmt={fmt} narrow={phone} />
          </tr>
        </thead>
        <tbody>
          {range.weeks.map((week) => (
            <Fragment key={week[0]}>
              <tr>
                {week.map((day) => {
                  const list = placements.get(day) ?? [];
                  const open = expanded === day;
                  const shown = phone ? [] : open ? list : list.slice(0, MONTH_SHOWN);
                  const hidden = list.length - shown.length;
                  const outside = day.slice(0, 7) !== month;
                  return (
                    <DropCell
                      key={day}
                      dropId={dayDropId(day)}
                      droppable={props.moving.canDrop}
                      {...dayCell(props, day, 0, true)}
                      data-outside={outside ? '' : undefined}
                      className={cn(
                        CELL,
                        phone ? 'h-18 p-1' : 'h-26',
                        outside && 'bg-muted text-muted-foreground',
                      )}
                    >
                      <div className="flex min-w-0 flex-col gap-[3px]">
                        <span className="sr-only">{fmt.full(day)}</span>
                        <span
                          aria-hidden="true"
                          className={cn(
                            phone ? 'self-center' : 'self-start',
                            dayNumberClass(day === props.today),
                          )}
                        >
                          {fmt.dayNumber(day)}
                        </span>
                        {shown.map((p) => (
                          <Entry
                            key={p.entry.key}
                            placement={p}
                            time={startTime(p, fmt)}
                            bySource={props.bySource}
                            open={props.open}
                            moving={props.moving}
                            origin={dayDropId(day)}
                          />
                        ))}
                        {phone && list.length > 0 ? (
                          <PhoneDayCount
                            count={list.length}
                            fmt={fmt}
                            open={open}
                            controls={dayId}
                            onToggle={() => setExpanded(open ? null : day)}
                          />
                        ) : null}
                        {!phone && (hidden > 0 || open) ? (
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
                    </DropCell>
                  );
                })}
              </tr>
              {phone && expanded && week.includes(expanded) && placements.get(expanded)?.length ? (
                <PhoneDay id={dayId} day={expanded} view={props} />
              ) : null}
            </Fragment>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function WeekGrid(props: ViewProps) {
  const { t } = useTranslation('calendar');
  const { range, placements, fmt, focusDay, todays } = props;
  const keys = useGridKeys(props);
  const shownDay = useRef(focusDay);
  shownDay.current = focusDay;
  // Where the week is wider than its card (a phone), the day in focus is brought into view when the
  // week opens or changes and on "Today". Not on every focus: a press on a day that is half in view
  // would move it from under the finger.
  useLayoutEffect(() => {
    const table = keys.ref.current;
    const day = table?.querySelector(`[role="gridcell"][data-day="${shownDay.current}"]`);
    const card = table?.parentElement;
    if (!card || !day) return;
    const [view, column] = [card.getBoundingClientRect(), day.getBoundingClientRect()];
    if (column.right > view.right) card.scrollLeft += Math.ceil(column.right - view.right);
    else if (column.left < view.left) card.scrollLeft -= Math.ceil(view.left - column.left);
  }, [range.start, todays]);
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
  const rowHeader =
    'w-16 border-e border-b px-1 text-end align-top font-normal text-muted-foreground text-xs';
  return (
    <Card className={cn(GRID_CARD, 'max-h-160')}>
      <table
        // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the ARIA grid pattern on a table of days and hours
        role="grid"
        aria-label={props.gridLabel}
        ref={keys.ref}
        onKeyDown={keys.onKeyDown}
        data-slot="calendar-week"
        className={GRID}
      >
        <thead className="sticky top-0 z-10 bg-muted">
          <tr>
            <td className="w-16 border-e border-b">
              <span className="sr-only">{t('hour')}</span>
            </td>
            <WeekdayHeaders days={days} fmt={fmt} dated />
          </tr>
          <tr data-slot="calendar-day-numbers">
            <td className="w-16 border-e border-b" />
            {days.map((day) => (
              <td key={day} className="border-e border-b px-1.5 py-1 last:border-e-0">
                <span className={dayNumberClass(day === props.today)}>{fmt.dayNumber(day)}</span>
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
              <DropCell
                key={day}
                dropId={dayDropId(day)}
                droppable={props.moving.canDrop}
                {...dayCell(props, day, 0, true)}
                className={cn(CELL, 'h-8')}
              >
                <div className="flex min-w-0 flex-col gap-0.5">
                  {(placements.get(day) ?? [])
                    .filter((p) => p.allDay)
                    .map((p) => (
                      <Entry
                        key={p.entry.key}
                        placement={p}
                        time=""
                        bySource={props.bySource}
                        open={props.open}
                        moving={props.moving}
                        origin={dayDropId(day)}
                      />
                    ))}
                </div>
              </DropCell>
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
                  <DropCell
                    key={day}
                    dropId={hourDropId(day, h)}
                    droppable={props.moving.canDrop}
                    {...dayCell(props, day, h * 60, false)}
                    data-hour={h}
                    className={cn(CELL, 'relative h-12 p-0')}
                  >
                    {starting.map((p, i) => (
                      <Entry
                        key={p.entry.key}
                        placement={p}
                        time={startTime(p, fmt)}
                        bySource={props.bySource}
                        open={props.open}
                        moving={props.moving}
                        origin={hourDropId(day, h)}
                        className="absolute z-[1] items-start overflow-hidden py-0"
                        style={{
                          top: `${((p.startMinutes % 60) / 60) * 100}%`,
                          height: `${Math.max(25, ((p.endMinutes - p.startMinutes) / 60) * 100)}%`,
                          insetInlineStart: `${(i / starting.length) * 100}%`,
                          width: `${100 / starting.length}%`,
                        }}
                      />
                    ))}
                  </DropCell>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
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
                <Entry
                  placement={p}
                  time={timeOf(p)}
                  bySource={props.bySource}
                  open={props.open}
                  moving={props.moving}
                  origin={`agenda:${day}`}
                  draggable={false}
                  className="py-1 text-sm max-sm:min-h-9"
                />
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}
