// The accessible names of the calendar's day cells (T10CS06, found by the axe scan of
// e2e/a11y/calendar.spec.ts): a cell that shows entries must not carry a label that leaves their
// visible text out of its name (axe `label-content-name-mismatch`). A month cell names its date
// in its content; a week cell takes the date from its column header and the hour from its row.
import type { BlockNode } from '@erp/config';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  type BlockRegistry,
  BlockRuntimeContext,
  createRegistry,
  registerStandardBlocks,
} from '../../src';
import { calendarBlock } from '../../src/blocks/calendar/definition.ts';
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

const NODE_ID = '0190a2c4-0000-7000-8000-0000000000c6';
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

beforeAll(async () => {
  await calendarBlock.component();
});
beforeEach(() => {
  view = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
  setZone('Europe/Berlin');
});
afterEach(() => {
  view.unmount();
  vi.restoreAllMocks();
});

async function show(extra: Record<string, unknown> = {}) {
  const rows = [
    record(ITEM, { [DUE]: '2030-02-12', [TITLE]: 'Alpha' }),
    record(MEETING, { [AT]: '2030-02-12T09:00:00.000Z', [SUBJECT]: 'Gamma' }),
  ];
  const rt = calendarRuntime({ rows, now: '2030-02-12T12:00:00.000Z' });
  await view.render(
    <BlockRuntimeContext.Provider value={rt.runtime}>
      <BlockBoundary
        registry={registry}
        node={node({ ...settings, ...extra })}
        emit={() => undefined}
      />
    </BlockRuntimeContext.Provider>,
  );
  for (let i = 0; i < 100 && !view.host.querySelector('[data-slot="calendar-entry"]'); i++) {
    await wait(10);
  }
}
const all = (sel: string) => [...view.host.querySelectorAll<HTMLElement>(sel)];

/** The text a sighted user sees in an element: without `.sr-only` and `aria-hidden` parts. */
function visibleText(el: HTMLElement): string {
  const copy = el.cloneNode(true) as HTMLElement;
  for (const hidden of copy.querySelectorAll('.sr-only, [aria-hidden="true"]')) hidden.remove();
  return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
}

/** Cells whose label leaves out text they show: the finding axe reports. */
const mislabelled = () =>
  all('[role="gridcell"]').filter((c) => {
    const label = c.getAttribute('aria-label');
    const shown = visibleText(c);
    return label !== null && shown !== '' && !label.includes(shown);
  });

describe('calendar cell names', () => {
  it('month: a cell with entries keeps them in its name and names its date', async () => {
    await show();
    const cell = all('[data-slot="calendar-month"] [role="gridcell"][data-day="2030-02-12"]')[0];
    expect(visibleText(cell as HTMLElement)).toContain('Alpha');
    expect(mislabelled()).toEqual([]);
    expect(cell?.querySelector('.sr-only')?.textContent).toBe('Tuesday, February 12, 2030');
  });

  it('week: the all-day and hour cells with entries keep them in their name', async () => {
    await show({ view: 'week' });
    const allDay = all('[data-slot="calendar-all-day"] [data-day="2030-02-12"]')[0];
    expect(visibleText(allDay as HTMLElement)).toBe('Alpha');
    const at10 = all('[data-slot="calendar-week"] [data-hour="10"][data-day="2030-02-12"]')[0];
    expect(visibleText(at10 as HTMLElement)).toContain('Gamma');
    expect(mislabelled()).toEqual([]);
    // The column of 2030-02-12 is headed by its full date.
    const headers = all('[data-slot="calendar-week"] thead tr:first-child th[scope="col"]');
    expect(headers.map((h) => h.querySelector('.sr-only')?.textContent)).toContain(
      'Tuesday, February 12, 2030',
    );
  });

  it('keeps every cell focusable by the grid, also without a label', async () => {
    await show();
    const cell = all('[role="gridcell"][tabindex="0"]')[0] as HTMLElement;
    await act(async () => cell.focus());
    expect(document.activeElement).toBe(cell);
  });
});
