// The month of the calendar on a phone (below 640 px, TUI09S05a): it fits the screen, a day with
// entries shows a dot and their number, and a press on it lists the day's titles under its week.
// At desktop width nothing of this shows.
import type { BlockNode } from '@erp/config';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  BlockRuntimeContext,
  createRegistry,
  type EventPayload,
  registerStandardBlocks,
} from '../../src';
import { calendarBlock } from '../../src/blocks/calendar/definition.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import {
  AT,
  AT_END,
  type CalendarRuntime,
  calendarRuntime,
  click,
  DUE,
  ITEM,
  MEETING,
  record,
  SUBJECT,
  setZone,
  TITLE,
  wait,
} from './helpers.tsx';

const node = {
  id: '0190a2c4-0000-7000-8000-0000000000c5',
  type: 'calendar',
  v: 1,
  settings: {
    sources: [
      { typeId: ITEM, startFieldId: DUE, titleFieldId: TITLE },
      { typeId: MEETING, startFieldId: AT, endFieldId: AT_END, titleFieldId: SUBJECT },
    ],
    weekStart: 'monday',
  },
} as BlockNode;

/** A `matchMedia` whose only answer is whether the window is a phone; `resize` changes it. */
function screen(phone: boolean) {
  const listeners = new Set<() => void>();
  const asked = new Set<string>();
  const state = { phone };
  vi.stubGlobal('matchMedia', (media: string) => {
    asked.add(media);
    return {
      media,
      get matches() {
        return state.phone;
      },
      addEventListener: (_: string, f: () => void) => listeners.add(f),
      removeEventListener: (_: string, f: () => void) => listeners.delete(f),
    };
  });
  return {
    asked,
    listeners,
    resize: (to: boolean) =>
      act(async () => {
        state.phone = to;
        for (const f of listeners) f();
      }),
  };
}

let view: Mounted;
let rt: CalendarRuntime;
let emit: ReturnType<typeof vi.fn<(event: string, payload?: EventPayload) => void>>;

beforeAll(async () => {
  await calendarBlock.component();
});
beforeEach(() => {
  view = mount();
  setZone('Europe/Berlin');
  emit = vi.fn();
});
afterEach(() => {
  view.unmount();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const DAY = '2030-02-14';
const report = record(ITEM, { [DUE]: DAY, [TITLE]: 'Quarterly report to the board' });
const call = record(MEETING, {
  [AT]: `${DAY}T08:00:00Z`,
  [AT_END]: `${DAY}T09:00:00Z`,
  [SUBJECT]: 'Call',
});
const next = record(ITEM, { [DUE]: '2030-02-15', [TITLE]: 'Invoice' });

async function show(rows = [report, call, next]) {
  const registry = createRegistry();
  registerStandardBlocks(registry);
  rt = calendarRuntime({ rows });
  await view.render(
    <BlockRuntimeContext.Provider value={rt.runtime}>
      <BlockBoundary registry={registry} node={node} emit={emit} />
    </BlockRuntimeContext.Provider>,
  );
  for (let i = 0; i < 100 && !q('[data-slot="calendar-month"]'); i++) await wait(10);
}
const q = (sel: string) => view.host.querySelector<HTMLElement>(sel);
const all = (sel: string) => [...view.host.querySelectorAll<HTMLElement>(sel)];
const cell = (day: string) => q(`[role="gridcell"][data-day="${day}"]`);
const more = (day: string) => cell(day)?.querySelector<HTMLElement>('[data-slot="calendar-more"]');
const panel = () => q('[data-slot="calendar-day"]');
const titles = (root: Element | null) =>
  [...(root?.querySelectorAll('[data-slot="calendar-entry"] .font-bold') ?? [])].map(
    (e) => e.textContent,
  );

describe('calendar block: the month on a phone', () => {
  it('fits the screen and shows each day by its number and the number of its entries', async () => {
    const { asked } = screen(true);
    await show();
    expect([...asked]).toEqual(['(width < 40rem)']);
    const grid = q('[data-slot="calendar-month"]');
    expect(grid?.classList.contains('min-w-160')).toBe(false);
    expect(grid?.classList.contains('min-w-0')).toBe(true);
    expect(grid?.querySelectorAll('[data-slot="calendar-entry"]')).toHaveLength(0);

    // Two entries, one, none: a dot and the number, said as a number of items.
    const shown = (day: string) =>
      [...(more(day)?.querySelectorAll('[aria-hidden="true"]') ?? [])].map((e) => e.textContent);
    expect(shown(DAY)).toEqual(['', '2']);
    expect(more(DAY)?.querySelector('.sr-only')?.textContent).toBe('2 items');
    expect(more('2030-02-15')?.querySelector('.sr-only')?.textContent).toBe('1 item');
    expect(more('2030-02-16')).toBeNull();
    // 36 px high, and every day keeps its full date for the screen reader.
    expect(more(DAY)?.classList.contains('h-9')).toBe(true);
    expect(cell(DAY)?.querySelector('.sr-only')?.textContent).toBe('Thursday, February 14, 2030');
    // The weekday heads are one letter, their names in full for the screen reader.
    const heads = all('thead th');
    expect(heads.map((h) => h.querySelector('[aria-hidden]')?.textContent).join('')).toBe(
      'MTWTFSS',
    );
    expect(heads[0]?.querySelector('.sr-only')?.textContent).toBe('Monday');
  });

  it("shows a day's titles one press away, under its week, one day at a time", async () => {
    screen(true);
    await show();
    expect(panel()).toBeNull();
    expect(more(DAY)?.getAttribute('aria-expanded')).toBe('false');
    await click(more(DAY));
    expect(more(DAY)?.getAttribute('aria-expanded')).toBe('true');
    expect(more(DAY)?.getAttribute('aria-controls')).toBe(panel()?.id);
    expect(titles(panel())).toEqual(['Quarterly report to the board', 'Call']);
    expect(panel()?.textContent).toMatch(/9:00/);
    // Named by the full date and placed right after the row of its week.
    const name = document.getElementById(panel()?.getAttribute('aria-labelledby') ?? '');
    expect(name?.textContent).toBe('Thursday, February 14, 2030');
    expect(panel()?.closest('tr')?.previousElementSibling).toBe(cell(DAY)?.closest('tr'));
    // Opening a day is not making a record on it.
    expect(emit).not.toHaveBeenCalled();

    await click(more('2030-02-15'));
    expect(titles(panel())).toEqual(['Invoice']);
    expect(more(DAY)?.getAttribute('aria-expanded')).toBe('false');
    await click(more('2030-02-15'));
    expect(panel()).toBeNull();
  });

  it('opens an entry of the list, and still makes a record on the empty part of a day', async () => {
    screen(true);
    await show();
    await click(more(DAY));
    await click(panel()?.querySelector('[data-slot="calendar-entry"]') ?? null);
    expect(emit).toHaveBeenLastCalledWith('open', { id: report.id, typeId: ITEM });
    // The open list is not a day: a click beside its entries makes nothing.
    emit.mockClear();
    await click(panel()?.querySelector('h3') ?? null);
    expect(emit).not.toHaveBeenCalled();
    await click(cell(DAY));
    expect(emit).toHaveBeenLastCalledWith('create', expect.objectContaining({ date: DAY }));
  });

  it('closes the list with its month and leaves the arrow keys to the days', async () => {
    screen(true);
    await show();
    await click(more(DAY));
    const press = (key: string) =>
      act(async () => {
        document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      });
    await act(async () => cell(DAY)?.focus());
    await press('ArrowDown');
    expect(document.activeElement).toBe(cell('2030-02-21'));
    expect(titles(panel())).toHaveLength(2);
    await click(q('[data-slot="calendar-next"]'));
    expect(panel()).toBeNull();
  });

  it('follows the width of the window and stops listening when it goes', async () => {
    const { resize, listeners } = screen(false);
    await show();
    // The desktop month: titles in the cells, no count, the grid at least 640 px wide.
    expect(titles(cell(DAY))).toEqual(['Quarterly report to the board', 'Call']);
    expect(more(DAY)).toBeNull();
    expect(q('[data-slot="calendar-month"]')?.classList.contains('min-w-160')).toBe(true);
    await resize(true);
    expect(titles(cell(DAY))).toEqual([]);
    expect(more(DAY)).not.toBeNull();
    await resize(false);
    expect(titles(cell(DAY))).toHaveLength(2);
    expect(listeners.size).toBeGreaterThan(0);
    await view.render(null);
    expect(listeners.size).toBe(0);
  });
});

describe('calendar block: the week on a phone', () => {
  // As in Chromium at 390 px: a card of 358 px over the hours' column of 64 and seven days of 82.
  const CARD = { left: 16, right: 374 };
  const [HOURS, DAY_WIDTH] = [64, 82];
  /** Lays the week out as a browser does, from either side, moved by the card's own scroll. */
  function layOut(rtl: boolean) {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const at = (left: number, right: number) => ({ left, right }) as DOMRect;
      const card = this.closest('[data-slot="card"]');
      if (!card) return at(0, 0);
      if (this === card) return at(CARD.left, CARD.right);
      const column = [...(this.parentElement?.children ?? [])].indexOf(this) - 1;
      const from = HOURS + column * DAY_WIDTH;
      return rtl
        ? at(CARD.right - from - DAY_WIDTH - card.scrollLeft, CARD.right - from - card.scrollLeft)
        : at(CARD.left + from - card.scrollLeft, CARD.left + from + DAY_WIDTH - card.scrollLeft);
    });
  }
  const week = () => q('[data-slot="calendar-week"]') as HTMLElement;
  const card = () => week().parentElement as HTMLElement;
  const inView = (day: string) => {
    const { left, right } = (
      week().querySelector(`[role="gridcell"][data-day="${day}"]`) as Element
    ).getBoundingClientRect();
    return left >= CARD.left && right <= CARD.right;
  };

  for (const [name, rtl] of [
    ['left to right', false],
    ['right to left', true],
  ] as const) {
    it(`opens with today in view, and "Today" brings it back, ${name}`, async () => {
      screen(true);
      layOut(rtl);
      await show();
      // Today is Sunday the 10th, the last day of a week that begins on Monday.
      await click(q('button[data-view="week"]'));
      expect(inView('2030-02-10')).toBe(true);
      expect(inView('2030-02-04')).toBe(false);

      card().scrollLeft = 0;
      expect(inView('2030-02-10')).toBe(false);
      await click(q('[data-slot="calendar-today"]'));
      expect(inView('2030-02-10')).toBe(true);

      // Another week, which has no today, begins at its first day.
      await click(q('[data-slot="calendar-next"]'));
      expect(inView('2030-02-11')).toBe(true);
    });
  }

  it('does not move under a press on a day that is half in view', async () => {
    screen(true);
    layOut(false);
    await show();
    await click(q('button[data-view="week"]'));
    card().scrollLeft = 0;
    const thursday = week().querySelector<HTMLElement>('[role="gridcell"][data-day="2030-02-07"]');
    expect(inView('2030-02-07')).toBe(false);
    await act(async () => thursday?.focus());
    expect(thursday?.tabIndex).toBe(0);
    expect(card().scrollLeft).toBe(0);
  });

  it('gives the entries of the agenda and the items of their menu 36 px', async () => {
    screen(true);
    await show();
    await click(q('button[data-view="agenda"]'));
    const entries = all('[data-slot="calendar-agenda"] [data-slot="calendar-entry"]');
    expect(entries).toHaveLength(3);
    for (const e of entries) expect(e.classList.contains('max-sm:min-h-9')).toBe(true);
    await act(async () => {
      entries[0]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    const items = all('[role="menuitem"]');
    expect(items).toHaveLength(2);
    for (const i of items) expect(i.classList.contains('max-sm:min-h-9')).toBe(true);
  });
});
