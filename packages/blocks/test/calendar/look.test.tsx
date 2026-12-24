// The look of the calendar (mock-up 23): the order of the toolbar, the words of the icon buttons
// kept as hidden text, 36 px controls, the grid in a card and today's filled circle.

import type { BlockNode } from '@erp/config';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  BlockRuntimeContext,
  createRegistry,
  registerStandardBlocks,
} from '../../src';
import { calendarBlock } from '../../src/blocks/calendar/definition.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import {
  AT,
  AT_END,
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

const NODE_ID = '0190a2c4-0000-7000-8000-0000000000c4';
const node = {
  id: NODE_ID,
  type: 'calendar',
  v: 1,
  settings: {
    sources: [
      { typeId: ITEM, startFieldId: DUE, titleFieldId: TITLE },
      { typeId: MEETING, startFieldId: AT, endFieldId: AT_END, titleFieldId: SUBJECT },
    ],
    weekStart: 'monday',
    label: { en: 'Plan' },
  },
} as BlockNode;

let view: Mounted;

beforeAll(async () => {
  await calendarBlock.component();
});
beforeEach(async () => {
  view = mount();
  setZone('Europe/Berlin');
  const registry = createRegistry();
  registerStandardBlocks(registry);
  // Today is Sunday, 10 February 2030.
  const rt = calendarRuntime({
    rows: [
      record(ITEM, { [DUE]: '2030-02-10', [TITLE]: 'Report' }),
      // 09:00 to 09:15 in Berlin.
      record(MEETING, {
        [AT]: '2030-02-10T08:00:00Z',
        [AT_END]: '2030-02-10T08:15:00Z',
        [SUBJECT]: 'Call',
      }),
    ],
  });
  const action = rt.runtime.useAction();
  // `printPage` makes the block show its PDF button.
  const runtime = { ...rt.runtime, useAction: () => ({ ...action, printPage: () => {} }) };
  await view.render(
    <BlockRuntimeContext.Provider value={runtime}>
      <BlockBoundary registry={registry} node={node} emit={() => {}} />
    </BlockRuntimeContext.Provider>,
  );
  const entries = () => view.host.querySelectorAll('[data-slot="calendar-entry"]').length;
  for (let i = 0; i < 100 && entries() < 2; i++) await wait(10);
});
afterEach(() => {
  view.unmount();
  vi.restoreAllMocks();
});

const q = (sel: string) => view.host.querySelector<HTMLElement>(sel);
const classes = (sel: string) => [...(q(sel)?.classList ?? [])];
const day = (d: string) => `[role="gridcell"][data-day="${d}"]`;

describe('calendar block: the look of mock-up 23', () => {
  it('orders the toolbar: previous, today, next, the range, the views, the PDF button', () => {
    const order = [
      ...view.host.querySelectorAll(
        'header h2, header button, header [data-slot="calendar-range"]',
      ),
    ].map(
      (e) =>
        e.getAttribute('data-view') ?? (e.tagName === 'H2' ? 'label' : e.getAttribute('data-slot')),
    );
    expect(order).toEqual([
      'label',
      'calendar-previous',
      'calendar-today',
      'calendar-next',
      'calendar-range',
      'month',
      'week',
      'agenda',
      'calendar-pdf',
    ]);
    expect(classes('[data-slot="calendar-range"]')).toEqual(
      expect.arrayContaining(['text-lg', 'font-bold']),
    );
  });

  it('keeps the words of previous and next as hidden text beside a mirrored icon', () => {
    for (const [slot, word] of [
      ['calendar-previous', 'Previous'],
      ['calendar-next', 'Next'],
    ]) {
      const button = q(`[data-slot="${slot}"]`);
      expect(button?.textContent).toBe(word);
      expect(button?.querySelector('span')?.classList.contains('sr-only')).toBe(true);
      const icon = button?.querySelector('svg');
      expect(icon?.getAttribute('aria-hidden')).toBe('true');
      expect(icon?.classList.contains('rtl:-scale-x-100')).toBe(true);
      expect(button?.hasAttribute('title')).toBe(false);
    }
  });

  it('gives the controls 36 px', () => {
    for (const slot of ['calendar-previous', 'calendar-next']) {
      expect(classes(`[data-slot="${slot}"]`)).toContain('size-9');
    }
    expect(classes('[data-slot="calendar-today"]')).toContain('h-9');
    expect(classes('[data-slot="calendar-pdf"]')).toContain('h-9');
    // The segmented control is 36 px as a whole from a tablet on; on a phone each part is. It
    // grows with its parts where they wrap, so that none lies over the PDF button.
    const views = q('button[data-view="month"]')?.parentElement;
    expect(views?.classList.contains('sm:min-h-9')).toBe(true);
    expect(views?.classList.contains('sm:h-9')).toBe(false);
    expect(views?.classList.contains('bg-muted')).toBe(true);
    for (const v of ['month', 'week', 'agenda']) {
      expect(classes(`button[data-view="${v}"]`)).toContain('h-9');
    }
  });

  it('puts the month and week grids in a card that scrolls by itself', async () => {
    for (const grid of ['month', 'week']) {
      await click(q(`button[data-view="${grid}"]`));
      const table = q(`[data-slot="calendar-${grid}"]`);
      expect(table?.parentElement?.getAttribute('data-slot')).toBe('card');
      expect(table?.parentElement?.classList.contains('overflow-auto')).toBe(true);
      // Without it the hidden texts of far cells widen the page on a phone.
      expect(table?.parentElement?.classList.contains('relative')).toBe(true);
      expect(table?.classList.contains('min-w-160')).toBe(true);
    }
  });

  it("draws today's number in a filled primary circle, in the month and in the week", async () => {
    const circle = ['h-6', 'w-6', 'rounded-full', 'bg-primary', 'text-primary-foreground'];
    const filled = () =>
      [...view.host.querySelectorAll('[data-slot^="calendar-"] .rounded-full.bg-primary')].map(
        (e) => e.textContent,
      );
    const today = q(`${day('2030-02-10')} [aria-hidden="true"]`);
    expect(today?.textContent).toBe('10');
    expect([...(today?.classList ?? [])]).toEqual(expect.arrayContaining(circle));
    expect(filled()).toEqual(['10']);
    await click(q('button[data-view="week"]'));
    expect(filled()).toEqual(['10']);
    // The other numbers of the week stand under their weekday as today's does, not in the middle.
    const numbers = [
      ...view.host.querySelectorAll('[data-slot="calendar-day-numbers"] td > span'),
    ].map((e) => [e.textContent, e.classList.contains('w-fit')]);
    expect(numbers).toEqual([
      ...['4', '5', '6', '7', '8', '9'].map((n) => [n, true]),
      ['10', false],
    ]);
  });

  it('keeps the text of a quarter-hour entry of the week at its top, without padding', async () => {
    await click(q('button[data-view="week"]'));
    const entry = q('tr[data-hour="9"] [data-slot="calendar-entry"]');
    expect(entry?.textContent).toContain('Call');
    expect(entry?.style.height).toBe('25%');
    expect(entry?.classList.contains('py-0')).toBe(true);
    expect(entry?.classList.contains('py-0.5')).toBe(false);
  });

  it('shows days outside the month on the muted colour and the title of an entry first', () => {
    expect(classes(day('2030-01-28'))).toContain('bg-muted');
    expect(classes(day('2030-02-01'))).not.toContain('bg-muted');
    const [dated, timed] = [...view.host.querySelectorAll('[data-slot="calendar-entry"]')];
    expect(dated?.classList.contains('bg-secondary')).toBe(true);
    expect(dated?.querySelector('.font-bold')?.textContent).toBe('Report');
    // The time is first in the entry's name and last on the screen, muted.
    const [time, title] = [...(timed?.children ?? [])];
    expect(time?.textContent).toMatch(/9:00/);
    expect([...(time?.classList ?? [])]).toEqual(
      expect.arrayContaining(['order-last', 'text-muted-foreground']),
    );
    expect(title?.textContent).toBe('Call');
  });
});
