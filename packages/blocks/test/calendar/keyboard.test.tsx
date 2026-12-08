// The calendar's keyboard grid (docs/design/part-10.md section 4.4): `focusAfterKey` for every
// row of the key table in both directions and both grid views, Page Up and Down over a year end
// and onto a shorter month, and the component: the focused cell moves and is the only one in the
// tab order, the visible range follows the focus, the entries of a cell are reached with Tab.
import type { BlockNode } from '@erp/config';
import { act } from 'react';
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
import { focusAfterKey } from '../../src/blocks/calendar/model.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import {
  AT,
  calendarRuntime,
  DUE,
  ITEM,
  MEETING,
  record,
  SUBJECT,
  setZone,
  TITLE,
  wait,
} from './helpers.tsx';

type Options = Parameters<typeof focusAfterKey>[2];
const MON = 1;
const SUN = 7;
const opts = (over: Partial<Options> = {}): Options => ({
  view: 'month',
  firstDay: MON,
  dir: 'ltr',
  ...over,
});

describe('focusAfterKey', () => {
  // 2030-02-13 is a Wednesday.
  it.each(['month', 'week'] as const)('moves by the keys of the table in the %s view', (view) => {
    const o = opts({ view });
    expect(focusAfterKey('2030-02-13', 'ArrowRight', o)).toBe('2030-02-14');
    expect(focusAfterKey('2030-02-13', 'ArrowLeft', o)).toBe('2030-02-12');
    expect(focusAfterKey('2030-02-13', 'ArrowDown', o)).toBe('2030-02-20');
    expect(focusAfterKey('2030-02-13', 'ArrowUp', o)).toBe('2030-02-06');
    expect(focusAfterKey('2030-02-13', 'Home', o)).toBe('2030-02-11');
    expect(focusAfterKey('2030-02-13', 'End', o)).toBe('2030-02-17');
  });

  it.each(['month', 'week'] as const)(
    'turns ArrowRight and ArrowLeft around in rtl (%s)',
    (view) => {
      const o = opts({ view, dir: 'rtl' });
      expect(focusAfterKey('2030-02-13', 'ArrowRight', o)).toBe('2030-02-12');
      expect(focusAfterKey('2030-02-13', 'ArrowLeft', o)).toBe('2030-02-14');
      // Down, up, Home and End do not depend on the direction.
      expect(focusAfterKey('2030-02-13', 'ArrowDown', o)).toBe('2030-02-20');
      expect(focusAfterKey('2030-02-13', 'ArrowUp', o)).toBe('2030-02-06');
      expect(focusAfterKey('2030-02-13', 'Home', o)).toBe('2030-02-11');
      expect(focusAfterKey('2030-02-13', 'End', o)).toBe('2030-02-17');
    },
  );

  it('takes Home and End from the first day of the week', () => {
    const sunday = opts({ firstDay: SUN });
    expect(focusAfterKey('2030-02-13', 'Home', sunday)).toBe('2030-02-10');
    expect(focusAfterKey('2030-02-13', 'End', sunday)).toBe('2030-02-16');
    // The first day itself and the last day stay where the week says.
    expect(focusAfterKey('2030-02-11', 'Home', opts())).toBe('2030-02-11');
    expect(focusAfterKey('2030-02-17', 'End', opts())).toBe('2030-02-17');
    // A week over a month end.
    expect(focusAfterKey('2030-03-01', 'Home', opts())).toBe('2030-02-25');
    expect(focusAfterKey('2030-03-01', 'End', opts())).toBe('2030-03-03');
  });

  it('crosses month and year ends with the arrows', () => {
    expect(focusAfterKey('2030-12-31', 'ArrowRight', opts())).toBe('2031-01-01');
    expect(focusAfterKey('2031-01-01', 'ArrowLeft', opts())).toBe('2030-12-31');
    expect(focusAfterKey('2030-12-28', 'ArrowDown', opts())).toBe('2031-01-04');
    expect(focusAfterKey('2030-03-01', 'ArrowLeft', opts({ dir: 'rtl' }))).toBe('2030-03-02');
  });

  it('goes a month with Page Up and Down in the month view, over a year end and onto a shorter month', () => {
    expect(focusAfterKey('2030-12-15', 'PageDown', opts())).toBe('2031-01-15');
    expect(focusAfterKey('2031-01-15', 'PageUp', opts())).toBe('2030-12-15');
    expect(focusAfterKey('2030-01-31', 'PageDown', opts())).toBe('2030-02-28');
    expect(focusAfterKey('2032-01-31', 'PageDown', opts())).toBe('2032-02-29');
    expect(focusAfterKey('2030-03-31', 'PageUp', opts())).toBe('2030-02-28');
    expect(focusAfterKey('2031-03-31', 'PageUp', opts({ dir: 'rtl' }))).toBe('2031-02-28');
  });

  it('goes a week with Page Up and Down in the week view, over a year end', () => {
    const o = opts({ view: 'week' });
    expect(focusAfterKey('2030-12-30', 'PageDown', o)).toBe('2031-01-06');
    expect(focusAfterKey('2031-01-02', 'PageUp', o)).toBe('2030-12-26');
    expect(focusAfterKey('2030-01-31', 'PageDown', o)).toBe('2030-02-07');
  });

  it('leaves every other key, and the agenda, alone', () => {
    for (const k of ['Enter', ' ', 'Tab', 'Escape', 'a', 'Shift']) {
      expect(focusAfterKey('2030-02-13', k, opts())).toBeNull();
    }
    expect(focusAfterKey('2030-02-13', 'ArrowRight', opts({ view: 'agenda' }))).toBeNull();
    expect(focusAfterKey('2030-02-13', 'PageDown', opts({ view: 'agenda' }))).toBeNull();
  });
});

const NODE_ID = '0190a2c4-0000-7000-8000-0000000000c5';
const node = (settings: Record<string, unknown>): BlockNode =>
  ({ id: NODE_ID, type: 'calendar', v: 1, settings }) as BlockNode;
const settings = {
  sources: [
    { typeId: ITEM, startFieldId: DUE, titleFieldId: TITLE },
    { typeId: MEETING, startFieldId: AT, titleFieldId: SUBJECT },
  ],
  weekStart: 'monday',
};

let view: Mounted;
let registry: BlockRegistry;
let emit: ReturnType<typeof vi.fn<(event: string, payload?: EventPayload) => void>>;

beforeAll(async () => {
  await calendarBlock.component();
});
beforeEach(() => {
  view = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
  setZone('Europe/Berlin');
  emit = vi.fn();
});
afterEach(() => {
  view.unmount();
  vi.restoreAllMocks();
});

async function show(extra: Record<string, unknown> = {}, dir?: 'rtl' | 'ltr') {
  const rows = [
    record(ITEM, { [DUE]: '2030-02-12', [TITLE]: 'Alpha' }),
    record(ITEM, { [DUE]: '2030-02-12', [TITLE]: 'Beta' }),
    record(MEETING, { [AT]: '2030-02-12T09:00:00.000Z', [SUBJECT]: 'Gamma' }),
  ];
  const rt = calendarRuntime({ rows });
  const block = (
    <BlockRuntimeContext.Provider value={rt.runtime}>
      <BlockBoundary registry={registry} node={node({ ...settings, ...extra })} emit={emit} />
    </BlockRuntimeContext.Provider>
  );
  await view.render(dir ? <div dir={dir}>{block}</div> : block);
  for (let i = 0; i < 100 && !q('[data-slot="calendar-block"]'); i++) await wait(10);
  return rt;
}
const q = (sel: string) => view.host.querySelector(sel);
const all = (sel: string) => [...view.host.querySelectorAll<HTMLElement>(sel)];
const cell = (day: string) =>
  q(`[role="gridcell"][data-focusable][data-day="${day}"]`) as HTMLElement;
const tabStops = () =>
  all('[role="gridcell"][tabindex="0"]').map((c) => c.getAttribute('data-day'));
const rangeText = () => q('[data-slot="calendar-range"]')?.textContent?.replace(/\s+/g, ' ');

async function press(el: Element, k: string) {
  await act(async () => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  });
}
/** Presses `k` on the focused element and returns the day of the cell that holds the focus. */
async function pressOnFocused(k: string) {
  await press(document.activeElement as Element, k);
  return (document.activeElement as HTMLElement).getAttribute('data-day');
}

describe('calendar block: keyboard grid', () => {
  it('moves the focus and the only tab stop with the arrow keys (month view)', async () => {
    await show();
    // "Today" is 10 February 2030 (a Sunday).
    expect(tabStops()).toEqual(['2030-02-10']);
    await act(async () => cell('2030-02-10').focus());
    expect(await pressOnFocused('ArrowRight')).toBe('2030-02-11');
    expect(tabStops()).toEqual(['2030-02-11']);
    expect(cell('2030-02-11').getAttribute('aria-selected')).toBe('true');
    expect(cell('2030-02-10').getAttribute('aria-selected')).toBe('false');
    expect(await pressOnFocused('ArrowDown')).toBe('2030-02-18');
    expect(await pressOnFocused('ArrowLeft')).toBe('2030-02-17');
    expect(await pressOnFocused('ArrowUp')).toBe('2030-02-10');
    expect(await pressOnFocused('Home')).toBe('2030-02-04');
    expect(await pressOnFocused('End')).toBe('2030-02-10');
    expect(tabStops()).toEqual(['2030-02-10']);
    expect(all('[role="gridcell"][tabindex="0"]')).toHaveLength(1);
    expect(document.activeElement).toBe(cell('2030-02-10'));
  });

  it('follows the reading direction in a page read in rtl', async () => {
    await show({}, 'rtl');
    await act(async () => cell('2030-02-10').focus());
    expect(await pressOnFocused('ArrowRight')).toBe('2030-02-09');
    expect(await pressOnFocused('ArrowLeft')).toBe('2030-02-10');
    expect(await pressOnFocused('ArrowLeft')).toBe('2030-02-11');
    expect(await pressOnFocused('ArrowDown')).toBe('2030-02-18');
  });

  it('shows the month of the focus: Page Down, Page Up and a day past the range', async () => {
    await show();
    await act(async () => cell('2030-02-10').focus());
    expect(await pressOnFocused('PageDown')).toBe('2030-03-10');
    expect(rangeText()).toBe('March 2030');
    expect(tabStops()).toEqual(['2030-03-10']);
    expect(await pressOnFocused('PageUp')).toBe('2030-02-10');
    expect(await pressOnFocused('PageUp')).toBe('2030-01-10');
    expect(rangeText()).toBe('January 2030');
    // The January grid ends on 3 February: four weeks down from the 10th leaves it.
    expect(await pressOnFocused('ArrowDown')).toBe('2030-01-17');
    expect(await pressOnFocused('ArrowDown')).toBe('2030-01-24');
    expect(await pressOnFocused('ArrowDown')).toBe('2030-01-31');
    expect(await pressOnFocused('ArrowDown')).toBe('2030-02-07');
    expect(rangeText()).toBe('February 2030');
    expect(tabStops()).toEqual(['2030-02-07']);
  });

  it('shows the new month on Page Up and Down even when the day is a cell of the current grid', async () => {
    await show();
    // The February 2030 grid runs from Monday 28 January to Sunday 3 March.
    await act(async () => cell('2030-02-01').focus());
    expect(await pressOnFocused('PageDown')).toBe('2030-03-01');
    expect(rangeText()).toBe('March 2030');
    expect(tabStops()).toEqual(['2030-03-01']);
    expect(await pressOnFocused('PageUp')).toBe('2030-02-01');
    expect(rangeText()).toBe('February 2030');
    await act(async () => cell('2030-02-28').focus());
    expect(await pressOnFocused('PageUp')).toBe('2030-01-28');
    expect(rangeText()).toBe('January 2030');
    // An arrow onto a trailing cell keeps the month shown (the day is visible).
    await act(async () => cell('2030-01-31').focus());
    expect(await pressOnFocused('ArrowRight')).toBe('2030-02-01');
    expect(rangeText()).toBe('January 2030');
  });

  it('goes onto a shorter month and over a year end, the range following', async () => {
    const rt = calendarRuntime({ now: '2030-12-31T12:00:00.000Z' });
    await view.render(
      <BlockRuntimeContext.Provider value={rt.runtime}>
        <BlockBoundary registry={registry} node={node(settings)} emit={emit} />
      </BlockRuntimeContext.Provider>,
    );
    for (let i = 0; i < 100 && !q('[data-slot="calendar-block"]'); i++) await wait(10);
    await act(async () => cell('2030-12-31').focus());
    expect(await pressOnFocused('PageDown')).toBe('2031-01-31');
    expect(rangeText()).toBe('January 2031');
    expect(await pressOnFocused('PageDown')).toBe('2031-02-28');
    expect(rangeText()).toBe('February 2031');
    expect(await pressOnFocused('ArrowDown')).toBe('2031-03-07');
    expect(rangeText()).toBe('March 2031');
    expect(rt.queries.some((x) => JSON.stringify(x).includes('2031-03'))).toBe(true);
  });

  it('moves in the week view and the range follows into the next week', async () => {
    await show({ view: 'week' });
    expect(tabStops()).toEqual(['2030-02-10']);
    await act(async () => cell('2030-02-10').focus());
    expect(await pressOnFocused('ArrowRight')).toBe('2030-02-11');
    expect(
      all('[data-slot="calendar-week"] [role="gridcell"][data-focusable]')[0]?.getAttribute(
        'data-day',
      ),
    ).toBe('2030-02-11');
    expect(tabStops()).toEqual(['2030-02-11']);
    expect(await pressOnFocused('PageUp')).toBe('2030-02-04');
    expect(await pressOnFocused('End')).toBe('2030-02-10');
    expect(await pressOnFocused('PageDown')).toBe('2030-02-17');
    expect(tabStops()).toEqual(['2030-02-17']);
    expect(
      all('[data-slot="calendar-week"] [role="gridcell"][data-focusable]')[0]?.getAttribute(
        'data-day',
      ),
    ).toBe('2030-02-11');
    expect(await pressOnFocused('ArrowLeft')).toBe('2030-02-16');
    expect(await pressOnFocused('Home')).toBe('2030-02-11');
    // The rtl week reads right to left: ArrowRight goes back in time.
  });

  it('reads the week right to left: ArrowRight goes back in time', async () => {
    await show({ view: 'week' }, 'rtl');
    await act(async () => cell('2030-02-10').focus());
    expect(await pressOnFocused('ArrowRight')).toBe('2030-02-09');
    expect(await pressOnFocused('ArrowRight')).toBe('2030-02-08');
    expect(await pressOnFocused('ArrowLeft')).toBe('2030-02-09');
  });

  it('names the grid and every day by Intl, and gives the hour cells a date too', async () => {
    await show();
    expect(q('[data-slot="calendar-month"]')?.getAttribute('aria-label')).toBe(rangeText());
    // A month cell names its full date in its content (no label, which would hide its entries).
    expect(cell('2030-02-13').hasAttribute('aria-label')).toBe(false);
    expect(cell('2030-02-13').querySelector('.sr-only')?.textContent).toMatch(
      /Wednesday, February 13, 2030/,
    );
    await act(async () => (q('header [data-view="week"]') as HTMLElement).click());
    // A week cell is named by its column header (the full date) and its row header (the hour).
    const hourCell = q('[data-slot="calendar-week"] [data-hour="9"][data-day="2030-02-08"]');
    expect(hourCell?.hasAttribute('aria-label')).toBe(false);
    const column = [...(hourCell?.parentElement?.children ?? [])].indexOf(hourCell as Element);
    const header = all('[data-slot="calendar-week"] thead tr:first-child > *')[column];
    expect(header?.querySelector('.sr-only')?.textContent).toMatch(/Friday, February 8, 2030/);
    expect(header?.getAttribute('abbr')).toMatch(/Friday, February 8, 2030/);
    expect(hourCell?.parentElement?.querySelector('th[scope="row"]')?.textContent).toMatch(/^9/);
    expect(hourCell?.hasAttribute('aria-selected')).toBe(false);
  });

  it('does not move on keys of an entry, and Tab from the cell reaches its entries', async () => {
    await show();
    const day = cell('2030-02-12');
    const entries = [...day.querySelectorAll<HTMLElement>('[data-slot="calendar-entry"]')];
    expect(entries.map((e) => e.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining('Alpha'), expect.stringContaining('Beta')]),
    );
    expect(entries.length).toBeGreaterThanOrEqual(3);
    // The entries are buttons in the cell: the next stops of the tab order after the cell.
    await act(async () => day.focus());
    const order = all('[role="gridcell"][tabindex="0"], button:not([tabindex="-1"])');
    const at = order.indexOf(day);
    expect(at).toBeGreaterThanOrEqual(0);
    // The cell is the only tab stop among cells; its entries follow it directly.
    expect(order.slice(at + 1, at + 1 + entries.length)).toEqual(entries);
    // Arrow keys pressed on an entry are the entry's, not the grid's.
    const first = entries[0] as HTMLElement;
    await act(async () => first.focus());
    await press(first, 'ArrowRight');
    expect(document.activeElement).toBe(first);
    expect(tabStops()).toEqual(['2030-02-12']);
  });

  it('opens an entry with Enter where moving is off, and creates on Enter on a day', async () => {
    await show({ allowMove: false });
    const day = cell('2030-02-12');
    const entry = day.querySelector<HTMLElement>('[data-slot="calendar-entry"]') as HTMLElement;
    await act(async () => entry.focus());
    await press(entry, 'Enter');
    expect(emit).toHaveBeenCalledWith(
      'open',
      expect.objectContaining({ typeId: expect.any(String) }),
    );
    await act(async () => day.focus());
    await press(day, 'Enter');
    expect(emit).toHaveBeenCalledWith('create', expect.objectContaining({ date: '2030-02-12' }));
  });

  it('leaves the agenda a list of buttons with no grid keys', async () => {
    await show({ view: 'agenda' });
    expect(q('[role="grid"]')).toBeNull();
    expect(all('[data-slot="calendar-agenda"] button[data-slot="calendar-entry"]').length).toBe(3);
  });
});
