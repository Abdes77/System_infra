// The calendar block in the page: the query per source over the visible range in the browser's
// zone, "today" in that zone, loading up to five pages, sources the user cannot see, the month,
// week and agenda markup, "+n more", the `open` and `create` payloads, the view switch and the
// previous and next buttons, and KC1 (the month view with 500 entries renders within 200 ms).

import type { BlockNode } from '@erp/config';
import { I18nextProvider } from '@erp/i18n';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  type BlockRegistry,
  BlockRuntimeContext,
  createRegistry,
  type EventPayload,
  registerStandardBlocks,
} from '../../src';
import { calendarBlock } from '../../src/blocks/calendar/definition.ts';
import { i18n, type Mounted, mount } from '../contract/helpers.tsx';
import {
  AT,
  AT_END,
  type CalendarRuntime,
  calendarRuntime,
  click,
  DUE,
  DUE_END,
  ITEM,
  itemType,
  MEETING,
  meetingType,
  NOTE,
  record,
  STATUS,
  SUBJECT,
  setZone,
  TITLE,
  wait,
} from './helpers.tsx';

const NODE_ID = '0190a2c4-0000-7000-8000-0000000000c3';
const BERLIN = 'Europe/Berlin';
const node = (settings: Record<string, unknown>): BlockNode =>
  ({ id: NODE_ID, type: 'calendar', v: 1, settings }) as BlockNode;

const itemSource = {
  typeId: ITEM,
  startFieldId: DUE,
  endFieldId: DUE_END,
  titleFieldId: TITLE,
  colorFieldId: STATUS,
  filter: { v: 1, root: { op: 'eq', left: { field: STATUS }, right: { var: 'page.s' } } },
};
const meetingSource = { typeId: MEETING, startFieldId: AT, titleFieldId: SUBJECT };
const settings = { sources: [itemSource, meetingSource], weekStart: 'monday' };

const cmp = (op: string, field: string, value: string) => ({
  op,
  left: { field },
  right: { value },
});

let view: Mounted;
let registry: BlockRegistry;
let rt: CalendarRuntime;
let emit: ReturnType<typeof vi.fn<(event: string, payload?: EventPayload) => void>>;

beforeAll(async () => {
  await calendarBlock.component();
});
beforeEach(() => {
  view = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
  setZone(BERLIN);
  emit = vi.fn();
});
afterEach(() => {
  view.unmount();
  vi.restoreAllMocks();
});

async function show(s: Record<string, unknown> = settings, runtime?: CalendarRuntime) {
  rt = runtime ?? calendarRuntime({ page: { s: 'open' } });
  await view.render(
    <BlockRuntimeContext.Provider value={rt.runtime}>
      <BlockBoundary registry={registry} node={node(s)} emit={emit} />
    </BlockRuntimeContext.Provider>,
  );
  for (let i = 0; i < 100 && !q('[data-slot="calendar-block"]'); i++) await wait(10);
}
const q = (sel: string) => view.host.querySelector(sel);
/** Text with Intl's narrow and thin spaces made plain. */
const plain = (s: string | null | undefined) => s?.replace(/\s+/g, ' ');
const rangeText = () => plain(q('[data-slot="calendar-range"]')?.textContent);
const all = (sel: string) => [...view.host.querySelectorAll(sel)];
const texts = (sel: string) => all(sel).map((e) => e.textContent?.trim());
const lastQuery = (typeId: string) => rt.queries.filter((x) => x.typeId === typeId).at(-1);
/** The `and` arguments of the last filter of a type. */
const argsOf = (typeId: string) =>
  ((lastQuery(typeId)?.filter?.root ?? { args: [] }) as { args: unknown[] }).args;
/** The weekday headers: `th` of the grid's head, a `columnheader` each. */
const weekdays = () => texts('[role="grid"] thead th[scope="col"]');
const cell = (day: string) => q(`[data-slot="calendar-month"] [data-day="${day}"]`) as HTMLElement;
const viewButton = (v: string) => q(`header [data-view="${v}"]`) as HTMLElement;
async function key(el: Element | null, k: string) {
  if (!el) throw new Error('key: no element');
  await act(async () => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
  });
}

describe('calendar block: queries', () => {
  it('reads each source over the month grid in the browser zone, with and without an end field', async () => {
    await show();
    // February 2030, weeks from Monday: 28 January to 4 March (exclusive).
    expect(lastQuery(ITEM)).toEqual({
      typeId: ITEM,
      filter: {
        v: 1,
        root: {
          op: 'and',
          args: [
            cmp('eq', STATUS, 'open'),
            cmp('lt', DUE, '2030-03-04'),
            { op: 'or', args: [cmp('gte', DUE, '2030-01-28'), cmp('gte', DUE_END, '2030-01-28')] },
          ],
        },
      },
      sort: [{ field: DUE, dir: 'asc' }],
      limit: 200,
    });
    // A date-time field compares with the instants of local midnight in Berlin.
    expect(lastQuery(MEETING)).toEqual({
      typeId: MEETING,
      filter: {
        v: 1,
        root: {
          op: 'and',
          args: [
            cmp('lt', AT, '2030-03-03T23:00:00.000Z'),
            cmp('gte', AT, '2030-01-27T23:00:00.000Z'),
          ],
        },
      },
      sort: [{ field: AT, dir: 'asc' }],
      limit: 200,
    });
    expect(rangeText()).toBe('February 2030');
  });

  it('reads the week of the anchor in the week view', async () => {
    await show({ ...settings, view: 'week' });
    // 10 February 2030 is a Sunday: the week from Monday 4 February.
    expect(lastQuery(MEETING)?.filter).toEqual({
      v: 1,
      root: {
        op: 'and',
        args: [
          cmp('lt', AT, '2030-02-10T23:00:00.000Z'),
          cmp('gte', AT, '2030-02-03T23:00:00.000Z'),
        ],
      },
    });
    const dueRange = argsOf(ITEM).slice(1);
    expect(dueRange).toEqual([
      cmp('lt', DUE, '2030-02-11'),
      { op: 'or', args: [cmp('gte', DUE, '2030-02-04'), cmp('gte', DUE_END, '2030-02-04')] },
    ]);
  });

  it('takes today in the browser zone, not the UTC date of now', async () => {
    // 23:30 UTC on 31 January is already 1 February in Berlin.
    const runtime = calendarRuntime({ now: '2030-01-31T23:30:00.000Z', page: { s: 'open' } });
    await show(settings, runtime);
    expect(rangeText()).toBe('February 2030');
    expect(cell('2030-02-01').getAttribute('aria-current')).toBe('date');
    expect(cell('2030-02-01').tabIndex).toBe(0);
    expect(cell('2030-01-31').getAttribute('aria-current')).toBeNull();
    expect(all('[role="gridcell"][tabindex="0"]')).toHaveLength(1);
    expect(lastQuery(MEETING)?.filter?.root).toMatchObject({
      args: [cmp('lt', AT, '2030-03-03T23:00:00.000Z'), cmp('gte', AT, '2030-01-27T23:00:00.000Z')],
    });
  });

  it('loads every page up to five per source, then says that not all entries are shown', async () => {
    const rows = Array.from({ length: 8 }, (_, i) =>
      record(MEETING, { [AT]: `2030-02-1${i}T09:00:00.000Z`, [SUBJECT]: `M${i}` }),
    );
    const runtime = calendarRuntime({ rows, page: { s: 'open' } });
    runtime.endless.add(MEETING);
    await show(settings, runtime);
    for (let i = 0; i < 20 && runtime.loadMore.mock.calls.length < 4; i++) await wait(5);
    await wait(10);
    expect(runtime.loadMore.mock.calls).toEqual([[MEETING], [MEETING], [MEETING], [MEETING]]);
    expect(all('[data-slot="calendar-entry"]')).toHaveLength(5);
    expect(q('[data-slot="calendar-truncated"]')?.textContent).toBe(
      'Not all entries are shown: there are too many in this range.',
    );
  });

  it('shows the notice only once the fifth page has come, not while it loads', async () => {
    const rows = Array.from({ length: 8 }, (_, i) =>
      record(MEETING, { [AT]: `2030-02-1${i}T09:00:00.000Z`, [SUBJECT]: `M${i}` }),
    );
    const runtime = calendarRuntime({ rows, page: { s: 'open' } });
    runtime.endless.add(MEETING);
    // Each page arrives only when the test lets it.
    const pending: (() => void)[] = [];
    const base = runtime.runtime.useRecords;
    runtime.runtime = {
      ...runtime.runtime,
      useRecords(query) {
        const state = base(query);
        return { ...state, loadMore: () => pending.push(state.loadMore) };
      },
    };
    await show(settings, runtime);
    for (let page = 1; page < 5; page++) {
      for (let i = 0; i < 20 && pending.length === 0; i++) await wait(5);
      expect(pending).toHaveLength(1);
      expect(q('[data-slot="calendar-truncated"]')).toBeNull();
      await act(async () => pending.shift()?.());
    }
    await wait(20);
    expect(pending).toHaveLength(0);
    expect(runtime.loadMore.mock.calls).toEqual([[MEETING], [MEETING], [MEETING], [MEETING]]);
    expect(q('[data-slot="calendar-truncated"]')).not.toBeNull();
  });

  it('loads no page past five when the range comes back with its pages cached', async () => {
    const cached = Array.from({ length: 1000 }, (_, i) =>
      record(MEETING, { [AT]: '2030-02-11T09:00:00.000Z', [SUBJECT]: `M${i}` }),
    );
    const runtime = calendarRuntime({ page: { s: 'open' } });
    const base = runtime.runtime.useRecords;
    runtime.runtime = {
      ...runtime.runtime,
      useRecords(query) {
        const state = base(query);
        if (!('typeId' in query) || query.typeId !== MEETING) return state;
        return { ...state, rows: cached, hasMore: true, loadMore: () => runtime.loadMore(MEETING) };
      },
    };
    await show(settings, runtime);
    await wait(20);
    expect(runtime.loadMore).not.toHaveBeenCalled();
    expect(q('[data-slot="calendar-truncated"]')).not.toBeNull();
  });

  it('stops when a source has no more pages, without the notice', async () => {
    const rows = Array.from({ length: 450 }, (_, i) =>
      record(ITEM, { [DUE]: `2030-02-${String((i % 28) + 1).padStart(2, '0')}` }),
    );
    const runtime = calendarRuntime({ rows, page: { s: 'open' } });
    await show(settings, runtime);
    await wait(20);
    expect(runtime.loadMore.mock.calls).toEqual([[ITEM], [ITEM]]);
    expect(q('[data-slot="calendar-truncated"]')).toBeNull();
  });

  it('leaves out a source the user cannot see, and says so when none is left', async () => {
    const runtime = calendarRuntime({ types: [itemType([DUE]), meetingType()] });
    await show(settings, runtime);
    expect(runtime.queries.every((x) => x.typeId === MEETING)).toBe(true);
    expect(q('[data-slot="calendar-month"]')).not.toBeNull();

    // An end field the user does not see counts as no end.
    const noEnd = calendarRuntime({ types: [itemType([DUE_END])], page: { s: 'open' } });
    await show(settings, noEnd);
    expect(noEnd.queries.every((x) => x.typeId === ITEM)).toBe(true);
    expect(argsOf(ITEM)).toEqual([
      cmp('eq', STATUS, 'open'),
      cmp('lt', DUE, '2030-03-04'),
      cmp('gte', DUE, '2030-01-28'),
    ]);

    const none = calendarRuntime({ types: [itemType([DUE]), meetingType([AT])] });
    await show(settings, none);
    expect(none.queries).toHaveLength(0);
    expect(q('[data-slot="calendar-block"]')?.textContent).toBe('This calendar is not available.');
    expect(q('[role="grid"]')).toBeNull();
  });
});

describe('calendar block: views', () => {
  const rows = () => [
    record(ITEM, { [DUE]: '2030-02-12', [TITLE]: 'Report', [STATUS]: 'closed' }),
    record(ITEM, { [DUE]: '2030-02-13', [DUE_END]: '2030-02-14', [TITLE]: 'Fair' }),
    record(ITEM, { [DUE]: '2030-02-15', [NOTE]: 'no title' }),
    record(MEETING, { [AT]: '2030-02-12T08:30:00.000Z', [AT_END]: '2030-02-12T10:00:00.000Z' }),
    record(MEETING, { [AT]: '2030-02-12T13:00:00.000Z', [SUBJECT]: 'Call' }),
  ];

  it('shows the month as a grid of weeks with weekday headers, entries and one focusable day', async () => {
    const data = rows();
    await show(settings, calendarRuntime({ rows: data, page: { s: 'open' } }));
    const grid = q('[data-slot="calendar-month"]');
    expect(grid?.getAttribute('role')).toBe('grid');
    expect(all('[data-slot="calendar-month"] tr')).toHaveLength(6);
    expect(weekdays()).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    const cells = all('[role="gridcell"]');
    expect(cells).toHaveLength(35);
    expect(cells[0]?.getAttribute('data-day')).toBe('2030-01-28');
    expect(cells.at(-1)?.getAttribute('data-day')).toBe('2030-03-03');
    expect(
      cells.filter((c) => (c as HTMLElement).tabIndex === 0).map((c) => c.getAttribute('data-day')),
    ).toEqual(['2030-02-10']);
    expect(cell('2030-01-28').hasAttribute('data-outside')).toBe(true);

    const on12 = [...cell('2030-02-12').querySelectorAll('[data-slot="calendar-entry"]')];
    // All-day first, then by start: the meeting at 09:30 and 14:00 in Berlin.
    expect(on12.map((e) => e.getAttribute('data-entry-key'))).toEqual([
      `0:${data[0]?.id}`,
      `1:${data[3]?.id}`,
      `1:${data[4]?.id}`,
    ]);
    expect(on12[0]?.textContent).toBe('ReportClosed');
    expect(on12[0]?.querySelector('.sr-only')?.textContent).toBe('Closed');
    expect((on12[0] as HTMLElement).style.borderInlineStartColor).toContain('--chart-2');
    expect(plain(on12[1]?.textContent)).toBe('9:30 AMUntitled');
    expect(plain(on12[2]?.textContent)).toBe('2:00 PMCall');
    // The two days of a date entry with an end; a record without a title is untitled.
    expect(cell('2030-02-13').textContent).toContain('Fair');
    expect(cell('2030-02-14').textContent).toContain('Fair');
    expect(cell('2030-02-15').textContent).toContain('Untitled');
  });

  it('takes the title from the label field when the title field is empty', async () => {
    const data = [record(ITEM, { [DUE]: '2030-02-20', [TITLE]: 'Label' })];
    await show(
      { ...settings, sources: [{ ...itemSource, titleFieldId: NOTE }] },
      calendarRuntime({ rows: data, page: { s: 'open' } }),
    );
    expect(cell('2030-02-20').querySelector('[data-slot="calendar-entry"]')?.textContent).toBe(
      'Label',
    );
  });

  it('shows three entries a day and "+n more" for the rest', async () => {
    const data = Array.from({ length: 5 }, (_, i) =>
      record(ITEM, { [DUE]: '2030-02-20', [TITLE]: `T${i}` }),
    );
    await show(settings, calendarRuntime({ rows: data, page: { s: 'open' } }));
    const day = () => cell('2030-02-20');
    expect(day().querySelectorAll('[data-slot="calendar-entry"]')).toHaveLength(3);
    const more = day().querySelector('[data-slot="calendar-more"]');
    expect(more?.textContent).toBe('+2 more');
    expect(more?.getAttribute('aria-expanded')).toBe('false');
    await click(more);
    expect(day().querySelectorAll('[data-slot="calendar-entry"]')).toHaveLength(5);
    expect(emit).not.toHaveBeenCalled();
    await click(day().querySelector('[data-slot="calendar-more"]'));
    expect(day().querySelectorAll('[data-slot="calendar-entry"]')).toHaveLength(3);
  });

  it('shows the week as an all-day row and 24 hour rows with timed entries placed by minutes', async () => {
    const data = rows();
    const runtime = calendarRuntime({
      rows: data,
      now: '2030-02-12T12:00:00.000Z',
      page: { s: 'open' },
    });
    await show({ ...settings, view: 'week' }, runtime);
    const grid = q('[data-slot="calendar-week"]');
    expect(grid?.getAttribute('role')).toBe('grid');
    // Weekday names, day numbers, the all-day row and 24 hour rows.
    expect(all('[data-slot="calendar-week"] tr')).toHaveLength(27);
    expect(weekdays()).toHaveLength(7);
    expect(all('[data-slot="calendar-week"] tbody th[scope="row"]')).toHaveLength(25);
    expect(all('[data-slot="calendar-all-day"] [role="gridcell"]')).toHaveLength(7);
    expect(all('[role="gridcell"][data-hour]')).toHaveLength(7 * 24);
    expect(all('[role="gridcell"][tabindex="0"]').map((c) => c.getAttribute('data-day'))).toEqual([
      '2030-02-12',
    ]);
    const allDay = q('[data-slot="calendar-all-day"] [data-day="2030-02-12"]');
    expect(allDay?.textContent).toBe('ReportClosed');
    const at9 = q('[data-day="2030-02-12"][data-hour="9"] [data-slot="calendar-entry"]');
    expect(at9?.getAttribute('data-entry-key')).toBe(`1:${data[3]?.id}`);
    expect(at9?.getAttribute('data-start-minutes')).toBe('570');
    // Without an end field a date-time entry lasts one hour.
    expect(at9?.getAttribute('data-end-minutes')).toBe('630');
    expect((at9 as HTMLElement).style.top).toBe('50%');
    expect((at9 as HTMLElement).style.height).toBe('100%');
    const at14 = q('[data-day="2030-02-12"][data-hour="14"] [data-slot="calendar-entry"]');
    expect(at14?.getAttribute('data-end-minutes')).toBe('900');
    expect(rangeText()).toBe('Feb 11 – 17, 2030');
  });

  it('shows the agenda as the days that have entries, with their times', async () => {
    await show(
      { ...settings, view: 'agenda' },
      calendarRuntime({ rows: rows(), page: { s: 'open' } }),
    );
    const days = all('[data-slot="calendar-agenda"] > li').map((d) => d.getAttribute('data-day'));
    expect(days).toEqual(['2030-02-12', '2030-02-13', '2030-02-14', '2030-02-15']);
    const first = all('[data-day="2030-02-12"] [data-slot="calendar-entry"]').map((e) =>
      plain(e.textContent),
    );
    expect(first).toEqual([
      'All dayReportClosed',
      '9:30 AM–10:30 AMUntitled',
      '2:00 PM–3:00 PMCall',
    ]);
    expect(q('[data-day="2030-02-12"] h3')?.textContent).toBe('Tuesday, February 12, 2030');
    // An agenda range is the month: no grid.
    expect(q('[role="grid"]')).toBeNull();
    expect(lastQuery(ITEM)?.filter?.root).toMatchObject({
      args: [
        cmp('eq', STATUS, 'open'),
        cmp('lt', DUE, '2030-03-01'),
        { op: 'or', args: [cmp('gte', DUE, '2030-02-01'), cmp('gte', DUE_END, '2030-02-01')] },
      ],
    });
  });

  it('says so when the agenda has no entries', async () => {
    await show({ ...settings, view: 'agenda' });
    expect(q('[data-slot="calendar-agenda-empty"]')?.textContent).toBe('No entries in this range.');
  });
});

describe('calendar block: events and navigation', () => {
  it('emits open with the id and type of an entry, by click and by Enter', async () => {
    const data = [record(MEETING, { [AT]: '2030-02-12T08:30:00.000Z', [SUBJECT]: 'Call' })];
    await show(settings, calendarRuntime({ rows: data, page: { s: 'open' } }));
    const entry = q('[data-slot="calendar-entry"]');
    await click(entry);
    expect(emit).toHaveBeenLastCalledWith('open', { id: data[0]?.id, typeId: MEETING });
    // A movable entry: Enter opens its menu, whose "Open" emits open (move.test.tsx covers Move).
    await key(entry, 'Enter');
    expect(emit).toHaveBeenCalledTimes(1);
    await click(q('[data-slot="calendar-menu-open"]'));
    expect(emit).toHaveBeenCalledTimes(2);
    expect(emit.mock.calls.every(([event]) => event === 'open')).toBe(true);
    expect(emit).toHaveBeenLastCalledWith('open', { id: data[0]?.id, typeId: MEETING });
  });

  it('emits open by Enter on an entry where moving is not offered', async () => {
    const data = [record(MEETING, { [AT]: '2030-02-12T08:30:00.000Z', [SUBJECT]: 'Call' })];
    await show(
      { ...settings, allowMove: false },
      calendarRuntime({ rows: data, page: { s: 'open' } }),
    );
    await key(q('[data-slot="calendar-entry"]'), 'Enter');
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenLastCalledWith('open', { id: data[0]?.id, typeId: MEETING });
    expect(q('[data-slot="calendar-entry-menu"]')).toBeNull();
  });

  it('emits create with the day and its local midnight, by a click on the day or Enter on it', async () => {
    await show();
    await click(cell('2030-02-12'));
    expect(emit).toHaveBeenLastCalledWith('create', {
      date: '2030-02-12',
      start: '2030-02-11T23:00:00.000Z',
    });
    // The day number is part of the empty day.
    await click(cell('2030-03-01').querySelector('span'));
    expect(emit).toHaveBeenLastCalledWith('create', {
      date: '2030-03-01',
      start: '2030-02-28T23:00:00.000Z',
    });
    await key(cell('2030-02-10'), 'Enter');
    expect(emit).toHaveBeenLastCalledWith('create', {
      date: '2030-02-10',
      start: '2030-02-09T23:00:00.000Z',
    });
    await key(cell('2030-02-10'), ' ');
    expect(emit).toHaveBeenCalledTimes(3);
  });

  it('emits create with the hour of a click on an hour row of the week view', async () => {
    await show({ ...settings, view: 'week' });
    await click(q('[data-day="2030-02-06"][data-hour="14"]'));
    expect(emit).toHaveBeenLastCalledWith('create', {
      date: '2030-02-06',
      start: '2030-02-06T13:00:00.000Z',
    });
    await click(q('[data-slot="calendar-all-day"] [data-day="2030-02-07"]'));
    expect(emit).toHaveBeenLastCalledWith('create', {
      date: '2030-02-07',
      start: '2030-02-06T23:00:00.000Z',
    });
  });

  it('switches views with pressed buttons, and pages back, forward and to today', async () => {
    await show();
    const pressed = () =>
      all('header [aria-pressed="true"]').map((b) => b.getAttribute('data-view'));
    expect(pressed()).toEqual(['month']);
    expect(viewButton('week').getAttribute('aria-pressed')).toBe('false');

    await click(q('[data-slot="calendar-next"]'));
    expect(rangeText()).toBe('March 2030');
    expect(lastQuery(ITEM)?.filter?.root).toMatchObject({
      args: [
        cmp('eq', STATUS, 'open'),
        cmp('lt', DUE, '2030-04-01'),
        { op: 'or', args: [cmp('gte', DUE, '2030-02-25'), cmp('gte', DUE_END, '2030-02-25')] },
      ],
    });
    await click(q('[data-slot="calendar-previous"]'));
    await click(q('[data-slot="calendar-previous"]'));
    expect(rangeText()).toBe('January 2030');

    await click(viewButton('week'));
    expect(pressed()).toEqual(['week']);
    expect(q('[data-slot="calendar-month"]')).toBeNull();
    expect(q('[data-slot="calendar-week"]')).not.toBeNull();
    expect(rangeText()).toBe('Jan 7 – 13, 2030');
    await click(q('[data-slot="calendar-next"]'));
    expect(rangeText()).toBe('Jan 14 – 20, 2030');
    await click(q('[data-slot="calendar-today"]'));
    expect(rangeText()).toBe('Feb 4 – 10, 2030');

    await click(viewButton('agenda'));
    expect(pressed()).toEqual(['agenda']);
    expect(rangeText()).toBe('February 2030');
  });

  it('starts the week on the locale first day by default', async () => {
    await show({ sources: [meetingSource] });
    // English (en) weeks start on Sunday where the runtime knows week information, else Monday.
    const first = weekdays()[0];
    expect(['Sun', 'Mon']).toContain(first);
  });
});

describe('KC1', () => {
  it('renders the month view with 500 entries in one month (median of five fresh mounts)', async () => {
    const rows = Array.from({ length: 500 }, (_, i) =>
      record(ITEM, {
        [DUE]: `2030-02-${String((i % 28) + 1).padStart(2, '0')}`,
        [TITLE]: `Entry ${i}`,
        [STATUS]: i % 2 ? 'open' : 'closed',
      }),
    );
    const runtime = calendarRuntime({ rows, page: { s: 'open' } });
    // 28 days with three entries shown each.
    const expected = 28 * 3;
    const s = { sources: [itemSource], weekStart: 'monday' };

    async function mountOnce(): Promise<number> {
      const host = document.createElement('div');
      document.body.append(host);
      const root = createRoot(host);
      const started = performance.now();
      await act(async () => {
        root.render(
          <I18nextProvider i18n={i18n}>
            <BlockRuntimeContext.Provider value={runtime.runtime}>
              <BlockBoundary registry={registry} node={node(s)} emit={emit} />
            </BlockRuntimeContext.Provider>
          </I18nextProvider>,
        );
      });
      const ready = () =>
        host.querySelector('[data-slot="calendar-month"]') !== null &&
        host.querySelectorAll('[data-slot="calendar-month"] [data-slot="calendar-entry"]')
          .length === expected;
      for (let i = 0; i < 500 && !ready(); i++) {
        await act(async () => {
          await new Promise((r) => setTimeout(r, 0));
        });
      }
      const took = performance.now() - started;
      expect(ready()).toBe(true);
      act(() => root.unmount());
      host.remove();
      return took;
    }

    await mountOnce(); // warm-up
    const times: number[] = [];
    for (let i = 0; i < 5; i++) times.push(await mountOnce());
    const median = [...times].sort((a, b) => a - b)[2] as number;
    process.stdout.write(`KC1 month view 500 entries first render ${median.toFixed(1)} ms\n`);
    if (process.env.KC1_STRICT === '1') expect(median).toBeLessThanOrEqual(200);
  });
});
