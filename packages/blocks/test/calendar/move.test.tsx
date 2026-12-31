// Moving calendar entries (T10CS04): a drop on a month day or a week hour saves the moved start
// (and the end, when the record has one) with `updateRecord` and the version the entry was loaded
// with; a conflict shows the catalog text and reloads the source, another refusal shows the
// store's message; moving is offered only where the user may change the start and the end; the
// keyboard path Enter → "Move to…" → a new value → Move saves the same patch. The real drag is
// covered in the browser (T10CS06); here the drop is handed to the `onDragEnd` of the drag
// context, as the board's tests do.
import type * as dnd from '@dnd-kit/core';
import type { BlockNode, ResolvedRecordType } from '@erp/config';
import type { RecordRow } from '@erp/records/model';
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
import type { CalendarEntry } from '../../src/blocks/calendar/model.ts';
import {
  canMoveSource,
  dropMove,
  inputValueOf,
  parseDragId,
  parseDropId,
  targetOfInput,
} from '../../src/blocks/calendar/move.ts';
import { visibleSources } from '../../src/blocks/calendar/query.ts';
import type { CalendarSettings } from '../../src/blocks/calendar/settings.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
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
  record,
  SUBJECT,
  setValue,
  setZone,
  TITLE,
  wait,
} from './helpers.tsx';

// Keep the real drag context but remember what the calendar gave it.
const captured: { current: dnd.DndContextProps | null } = { current: null };
vi.mock('@dnd-kit/core', async (importOriginal) => {
  const real = await importOriginal<typeof import('@dnd-kit/core')>();
  const { createElement } = await import('react');
  return {
    ...real,
    DndContext: (props: dnd.DndContextProps) => {
      captured.current = props;
      return createElement(real.DndContext, props);
    },
  };
});

const NODE_ID = '0190a2c4-0000-7000-8000-0000000000c4';
const BERLIN = 'Europe/Berlin';
const node = (settings: Record<string, unknown>): BlockNode =>
  ({ id: NODE_ID, type: 'calendar', v: 1, settings }) as BlockNode;

const itemSource = { typeId: ITEM, startFieldId: DUE, endFieldId: DUE_END, titleFieldId: TITLE };
const meetingSource = {
  typeId: MEETING,
  startFieldId: AT,
  endFieldId: AT_END,
  titleFieldId: SUBJECT,
};
const settings = { sources: [itemSource, meetingSource], weekStart: 'monday' };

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
  captured.current = null;
});
afterEach(() => {
  view.unmount();
  vi.restoreAllMocks();
});

/** Draws the page, also once more when the rows of the runtime have changed. */
const draw = (s: Record<string, unknown> = settings) =>
  view.render(
    <BlockRuntimeContext.Provider value={rt.runtime}>
      <BlockBoundary registry={registry} node={node(s)} emit={emit} />
    </BlockRuntimeContext.Provider>,
  );
async function show(
  rows: RecordRow[],
  s: Record<string, unknown> = settings,
  options: Parameters<typeof calendarRuntime>[0] = {},
) {
  rt = calendarRuntime({ rows, ...options });
  await draw(s);
  for (let i = 0; i < 100 && !q('[data-slot="calendar-block"]'); i++) await wait(10);
}
const q = (sel: string) => view.host.querySelector(sel);
const doc = (sel: string) => document.querySelector(sel);
const entryOf = (row: RecordRow, source = row.typeId === ITEM ? 0 : 1) =>
  q(`[data-entry-key="${source}:${row.id}"]`) as HTMLElement;
const message = () => q('[data-slot="calendar-message"]')?.textContent;
const announced = () => q('[data-slot="calendar-announcement"]')?.textContent;

/** What the drag context does when the entry taken from `origin` is dropped on `over`. */
async function drop(row: RecordRow, origin: string, over: string | null) {
  const { onDragEnd } = captured.current ?? {};
  if (!onDragEnd) throw new Error('the calendar has no drag context');
  const source = row.typeId === ITEM ? 0 : 1;
  await act(async () => {
    onDragEnd({
      active: { id: `${source}:${row.id}|${origin}` },
      over: over ? { id: over } : null,
    } as dnd.DragEndEvent);
  });
  await wait(0);
}
async function key(el: Element | null, k: string) {
  if (!el) throw new Error('key: no element');
  await act(async () => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
  });
}
async function submit(el: Element | null) {
  const form = el?.closest('form');
  if (!form) throw new Error('submit: no form');
  await act(async () => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  await wait(0);
}

describe('calendar move: drops', () => {
  it('moves a date entry dropped on a month day, its end by the same days, with type, id and version', async () => {
    const withEnd = record(ITEM, { [DUE]: '2030-02-12', [DUE_END]: '2030-02-13', [TITLE]: 'Fair' });
    const noEnd = record(ITEM, { [DUE]: '2030-02-15', [TITLE]: 'Report' });
    await show([withEnd, noEnd]);
    expect(entryOf(withEnd).hasAttribute('data-draggable')).toBe(true);
    await drop(withEnd, 'day:2030-02-12', 'day:2030-02-20');
    expect(rt.updateRecord).toHaveBeenLastCalledWith(ITEM, withEnd.id, 2, {
      [DUE]: '2030-02-20',
      [DUE_END]: '2030-02-21',
    });
    // No end on the record: only the start is sent.
    await drop(noEnd, 'day:2030-02-15', 'day:2030-02-18');
    expect(rt.updateRecord).toHaveBeenLastCalledWith(ITEM, noEnd.id, 2, { [DUE]: '2030-02-18' });
    expect(rt.updateRecord).toHaveBeenCalledTimes(2);
    expect(announced()).toBe('Report moved to Monday, February 18, 2030.');
    expect(message()).toBe('');
  });

  it('keeps the time of day and the length of a date-time entry dropped on a month day', async () => {
    const withEnd = record(MEETING, {
      [AT]: '2030-02-12T08:30:00.000Z',
      [AT_END]: '2030-02-12T10:00:00.000Z',
      [SUBJECT]: 'Review',
    });
    const noEnd = record(MEETING, { [AT]: '2030-02-13T13:00:00.000Z', [SUBJECT]: 'Call' });
    await show([withEnd, noEnd]);
    await drop(withEnd, 'day:2030-02-12', 'day:2030-02-20');
    expect(rt.updateRecord).toHaveBeenLastCalledWith(MEETING, withEnd.id, 2, {
      [AT]: '2030-02-20T08:30:00.000Z',
      [AT_END]: '2030-02-20T10:00:00.000Z',
    });
    expect(announced()).toBe('Review moved to Wednesday, February 20, 2030, 9:30 AM.');
    await drop(noEnd, 'day:2030-02-13', 'day:2030-02-04');
    expect(rt.updateRecord).toHaveBeenLastCalledWith(MEETING, noEnd.id, 2, {
      [AT]: '2030-02-04T13:00:00.000Z',
    });
  });

  it('sets the hour of a drop on a week hour row; a date entry moves to the day only', async () => {
    const meeting = record(MEETING, {
      [AT]: '2030-02-12T08:30:00.000Z',
      [AT_END]: '2030-02-12T10:00:00.000Z',
    });
    const item = record(ITEM, { [DUE]: '2030-02-12', [TITLE]: 'Report' });
    await show([meeting, item], { ...settings, view: 'week' }, { now: '2030-02-12T12:00:00.000Z' });
    expect(q('[data-day="2030-02-12"][data-hour="9"] [data-slot="calendar-entry"]')).toBe(
      entryOf(meeting),
    );
    await drop(meeting, 'hour:2030-02-12:9', 'hour:2030-02-14:15');
    // 15:00 in Berlin (UTC+1); the hour and a half stays.
    expect(rt.updateRecord).toHaveBeenLastCalledWith(MEETING, meeting.id, 2, {
      [AT]: '2030-02-14T14:00:00.000Z',
      [AT_END]: '2030-02-14T15:30:00.000Z',
    });
    await drop(item, 'day:2030-02-12', 'hour:2030-02-16:15');
    expect(rt.updateRecord).toHaveBeenLastCalledWith(ITEM, item.id, 2, { [DUE]: '2030-02-16' });
    // A drop on the all-day row keeps a date-time entry's time of day.
    await drop(meeting, 'hour:2030-02-12:9', 'day:2030-02-11');
    expect(rt.updateRecord).toHaveBeenLastCalledWith(MEETING, meeting.id, 2, {
      [AT]: '2030-02-11T08:30:00.000Z',
      [AT_END]: '2030-02-11T10:00:00.000Z',
    });
  });

  it('moves an entry grabbed on a later day by the days between the two places', async () => {
    const fair = record(ITEM, { [DUE]: '2030-02-12', [DUE_END]: '2030-02-14', [TITLE]: 'Fair' });
    await show([fair]);
    await drop(fair, 'day:2030-02-13', 'day:2030-02-20');
    expect(rt.updateRecord).toHaveBeenLastCalledWith(ITEM, fair.id, 2, {
      [DUE]: '2030-02-19',
      [DUE_END]: '2030-02-21',
    });
  });

  it('does nothing for a drop on its own place, on no place or on the same start', async () => {
    const item = record(ITEM, { [DUE]: '2030-02-12', [TITLE]: 'Report' });
    const meeting = record(MEETING, { [AT]: '2030-02-12T08:30:00.000Z' });
    await show([item, meeting], { ...settings, view: 'week' }, { now: '2030-02-12T12:00:00.000Z' });
    await drop(item, 'day:2030-02-12', 'day:2030-02-12');
    await drop(item, 'day:2030-02-12', null);
    await drop(item, 'day:2030-02-12', 'hour:2030-02-12:10');
    await drop(meeting, 'hour:2030-02-12:9', 'hour:2030-02-12:9');
    await drop(meeting, 'hour:2030-02-12:9', 'day:2030-02-12');
    expect(rt.updateRecord).not.toHaveBeenCalled();
  });

  it('marks the entry busy while the move is saved and does not move it again', async () => {
    const item = record(ITEM, { [DUE]: '2030-02-12', [TITLE]: 'Report' });
    let finish: (row: RecordRow) => void = () => {};
    await show([item]);
    rt.updateRecord.mockImplementationOnce(
      () =>
        new Promise<RecordRow>((resolve) => {
          finish = resolve;
        }),
    );
    await drop(item, 'day:2030-02-12', 'day:2030-02-20');
    expect(entryOf(item).getAttribute('aria-busy')).toBe('true');
    expect(entryOf(item).hasAttribute('data-draggable')).toBe(false);
    await drop(item, 'day:2030-02-12', 'day:2030-02-21');
    expect(rt.updateRecord).toHaveBeenCalledTimes(1);
    await act(async () => finish(item));
    await wait(0);
    expect(entryOf(item).hasAttribute('aria-busy')).toBe(false);
    expect(entryOf(item).hasAttribute('data-draggable')).toBe(true);
  });
});

describe('calendar move: refusals', () => {
  it('shows the conflict text of the catalog and reads the source again', async () => {
    const item = record(ITEM, { [DUE]: '2030-02-12', [TITLE]: 'Report' });
    await show([item]);
    rt.updateRecord.mockRejectedValueOnce({ code: 'CONFLICT', message: 'Version mismatch' });
    await drop(item, 'day:2030-02-12', 'day:2030-02-20');
    const region = q('[data-slot="calendar-message"]');
    expect(region?.getAttribute('role')).toBe('alert');
    expect(message()).toBe(
      'Report was changed by someone else in the meantime and was not moved. It is shown as it is now; move it again if needed.',
    );
    expect(rt.refetch).toHaveBeenCalledWith(ITEM);
    expect(rt.refetch).not.toHaveBeenCalledWith(MEETING);
    expect(announced()).toBe('');
    expect(entryOf(item).hasAttribute('aria-busy')).toBe(false);
  });

  it("shows the store's message on any other refusal", async () => {
    const item = record(ITEM, { [DUE]: '2030-02-12', [TITLE]: 'Report' });
    await show([item]);
    rt.updateRecord.mockRejectedValueOnce({
      code: 'FORBIDDEN',
      message: 'You may not change this record.',
    });
    await drop(item, 'day:2030-02-12', 'day:2030-02-20');
    expect(message()).toBe('You may not change this record.');
    expect(rt.refetch).not.toHaveBeenCalled();
    // The next move clears the message.
    await drop(item, 'day:2030-02-12', 'day:2030-02-21');
    expect(message()).toBe('');
    expect(announced()).toBe('Report moved to Thursday, February 21, 2030.');
  });
});

describe('calendar move: when moving is offered', () => {
  const withField = (
    type: ResolvedRecordType,
    id: string,
    change: Record<string, unknown>,
  ): ResolvedRecordType => ({
    ...type,
    fields: type.fields.map((f) => (f.id === id ? { ...f, ...change } : f)),
  });
  const cases: [string, Record<string, unknown>, ResolvedRecordType][] = [
    ['allowMove is false', { allowMove: false }, itemType()],
    [
      'the type does not allow update',
      {},
      { ...itemType(), access: { ...itemType().access, update: { allow: false } } },
    ],
    ['the start field is read-only', {}, withField(itemType(), DUE, { readonly: true })],
    ['the end field is hidden', {}, itemType([DUE_END])],
    ['the end field is read-only', {}, withField(itemType(), DUE_END, { readonly: true })],
    ['the end field is of another type', {}, withField(itemType(), DUE_END, { type: 'dateTime' })],
  ];

  for (const [name, extra, type] of cases) {
    it(`offers no drag and no "Move to…" when ${name}`, async () => {
      const item = record(ITEM, { [DUE]: '2030-02-12', [TITLE]: 'Report' });
      await show(
        [item],
        { sources: [itemSource], weekStart: 'monday', ...extra },
        {
          types: [type, meetingType()],
        },
      );
      const entry = entryOf(item);
      expect(entry.hasAttribute('data-draggable')).toBe(false);
      expect(entry.hasAttribute('aria-haspopup')).toBe(false);
      expect(captured.current?.sensors).toEqual([]);
      await drop(item, 'day:2030-02-12', 'day:2030-02-20');
      expect(rt.updateRecord).not.toHaveBeenCalled();
      await key(entry, 'Enter');
      expect(q('[data-slot="calendar-entry-menu"]')).toBeNull();
      expect(emit).toHaveBeenLastCalledWith('open', { id: item.id, typeId: ITEM });
    });
  }

  it('offers moving per source: a movable source beside one that is not', async () => {
    const item = record(ITEM, { [DUE]: '2030-02-12', [TITLE]: 'Report' });
    const meeting = record(MEETING, { [AT]: '2030-02-12T08:30:00.000Z' });
    await show([item, meeting], settings, {
      types: [withField(itemType(), DUE, { readonly: true }), meetingType()],
    });
    expect(entryOf(item).hasAttribute('data-draggable')).toBe(false);
    expect(entryOf(meeting).hasAttribute('data-draggable')).toBe(true);
    expect(captured.current?.sensors).toHaveLength(1);
  });

  it('has no drag in the agenda view, but the menu', async () => {
    const item = record(ITEM, { [DUE]: '2030-02-12', [TITLE]: 'Report' });
    await show([item], { ...settings, view: 'agenda' });
    expect(entryOf(item).hasAttribute('data-draggable')).toBe(false);
    expect(entryOf(item).getAttribute('aria-haspopup')).toBe('menu');
  });
});

describe('calendar move: keyboard', () => {
  it('Enter opens a menu with Open and Move to…, arrow keys move between them, Escape returns', async () => {
    const item = record(ITEM, { [DUE]: '2030-02-12', [TITLE]: 'Report' });
    await show([item]);
    const entry = entryOf(item);
    expect(entry.getAttribute('aria-expanded')).toBe('false');
    entry.focus();
    await key(entry, 'Enter');
    const menu = q('[data-slot="calendar-entry-menu"]');
    expect(menu?.getAttribute('role')).toBe('menu');
    expect(menu?.getAttribute('aria-label')).toBe('Entry Report');
    const items = [...(menu?.querySelectorAll('[role="menuitem"]') ?? [])];
    expect(items.map((i) => i.textContent)).toEqual(['Open', 'Move to…']);
    expect(entry.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(items[0]);
    await key(document.activeElement, 'ArrowDown');
    expect(document.activeElement).toBe(items[1]);
    await key(document.activeElement, 'ArrowDown');
    expect(document.activeElement).toBe(items[0]);
    await key(document.activeElement, 'Escape');
    expect(q('[data-slot="calendar-entry-menu"]')).toBeNull();
    expect(document.activeElement).toBe(entry);
    expect(emit).not.toHaveBeenCalled();
    // Space opens it as well.
    await key(entry, ' ');
    expect(q('[data-slot="calendar-entry-menu"]')).not.toBeNull();
  });

  it('Move to… with a new date saves the same patch as a drop on that day', async () => {
    const item = record(ITEM, { [DUE]: '2030-02-12', [DUE_END]: '2030-02-13', [TITLE]: 'Fair' });
    await show([item]);
    await key(entryOf(item), 'Enter');
    await click(q('[data-slot="calendar-menu-move"]'));
    const dialog = doc('[data-slot="calendar-move-dialog"]');
    expect(dialog?.getAttribute('role')).toBe('dialog');
    const input = doc('[data-slot="calendar-move-input"]') as HTMLInputElement;
    expect(input.type).toBe('date');
    expect(input.value).toBe('2030-02-12');
    expect(doc(`label[for="${input.id}"]`)?.textContent).toBe('New date');
    expect(doc('[data-slot="calendar-move-submit"]')?.textContent).toBe('Move');
    expect(doc('[data-slot="calendar-move-cancel"]')?.textContent).toBe('Cancel');
    await setValue(input, '2030-02-20');
    await submit(input);
    expect(rt.updateRecord).toHaveBeenCalledTimes(1);
    expect(rt.updateRecord).toHaveBeenLastCalledWith(ITEM, item.id, 2, {
      [DUE]: '2030-02-20',
      [DUE_END]: '2030-02-21',
    });
    expect(doc('[data-slot="calendar-move-dialog"]')).toBeNull();
    expect(announced()).toBe('Fair moved to Wednesday, February 20, 2030.');
  });

  it('Move to… a date-time entry takes a local date and time in the browser zone', async () => {
    const meeting = record(MEETING, {
      [AT]: '2030-02-12T08:30:00.000Z',
      [AT_END]: '2030-02-12T10:00:00.000Z',
      [SUBJECT]: 'Review',
    });
    await show([meeting]);
    await key(entryOf(meeting), 'Enter');
    await click(q('[data-slot="calendar-menu-move"]'));
    const input = doc('[data-slot="calendar-move-input"]') as HTMLInputElement;
    expect(input.type).toBe('datetime-local');
    expect(input.value).toBe('2030-02-12T09:30');
    expect(doc(`label[for="${input.id}"]`)?.textContent).toBe('New date and time');
    await setValue(input, '2030-02-14T15:00');
    await submit(input);
    // The same patch as a drop on the 15:00 row of 14 February.
    expect(rt.updateRecord).toHaveBeenLastCalledWith(MEETING, meeting.id, 2, {
      [AT]: '2030-02-14T14:00:00.000Z',
      [AT_END]: '2030-02-14T15:30:00.000Z',
    });
  });

  it('Escape and Cancel save nothing and return the focus to the entry', async () => {
    const item = record(ITEM, { [DUE]: '2030-02-12', [TITLE]: 'Report' });
    await show([item]);
    const entry = entryOf(item);

    entry.focus();
    await key(entry, 'Enter');
    await click(q('[data-slot="calendar-menu-move"]'));
    const input = doc('[data-slot="calendar-move-input"]');
    await setValue(input, '2030-02-20');
    await key(input, 'Escape');
    await wait(10);
    expect(doc('[data-slot="calendar-move-dialog"]')).toBeNull();
    expect(document.activeElement).toBe(entry);

    await key(entry, 'Enter');
    await click(q('[data-slot="calendar-menu-move"]'));
    await setValue(doc('[data-slot="calendar-move-input"]'), '2030-02-21');
    await click(doc('[data-slot="calendar-move-cancel"]'));
    await wait(10);
    expect(doc('[data-slot="calendar-move-dialog"]')).toBeNull();
    expect(document.activeElement).toBe(entry);

    expect(rt.updateRecord).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  /** "Move to…" by keyboard: the rows have the new day once `arrive` is called. */
  async function moveBy(day: string) {
    const item = record(ITEM, { [DUE]: '2030-02-12', [TITLE]: 'Report' });
    await show([item]);
    let arrive = () => {};
    rt.updateRecord.mockImplementationOnce(
      () =>
        new Promise<RecordRow>((resolve) => {
          arrive = () => {
            const moved = { ...item, version: 3, values: { ...item.values, [DUE]: day } };
            rt.rows.set(ITEM, [moved]);
            resolve(moved);
          };
        }),
    );
    const before = entryOf(item);
    before.focus();
    await key(before, 'Enter');
    await click(q('[data-slot="calendar-menu-move"]'));
    await setValue(doc('[data-slot="calendar-move-input"]'), day);
    await submit(doc('[data-slot="calendar-move-input"]'));
    await wait(10);
    expect(document.activeElement).toBe(before);
    return {
      item,
      before,
      arrive: async () => {
        await act(async () => arrive());
        await draw();
        await wait(0);
      },
    };
  }

  it('Move to… takes the focus along to the new day', async () => {
    const { item, before, arrive } = await moveBy('2030-02-20');
    await arrive();
    expect(before.isConnected).toBe(false);
    expect(entryOf(item).closest('[data-day]')?.getAttribute('data-day')).toBe('2030-02-20');
    expect(document.activeElement).toBe(entryOf(item));
  });

  it('Move to… a day that is not shown leaves the focus on the day the entry stood on', async () => {
    const { item, arrive } = await moveBy('2030-06-20');
    await arrive();
    expect(entryOf(item)).toBeNull();
    expect(document.activeElement).toBe(q('[role="gridcell"][data-day="2030-02-12"]'));
  });

  it('Move to… does not take the focus from where the person has gone meanwhile', async () => {
    const { item, arrive } = await moveBy('2030-02-20');
    const today = q('[data-slot="calendar-today"]') as HTMLElement;
    today.focus();
    await arrive();
    expect(entryOf(item)).not.toBeNull();
    expect(document.activeElement).toBe(today);
  });

  /** As the runtime does it: the rows have the new day at once, and a refusal puts them back. */
  async function refuseMove(day: string, order: 'rows first' | 'refusal first') {
    const item = record(ITEM, { [DUE]: '2030-02-12', [TITLE]: 'Report' });
    await show([item]);
    let refuse = (_: unknown) => {};
    rt.updateRecord.mockImplementationOnce(() => {
      rt.rows.set(ITEM, [{ ...item, values: { ...item.values, [DUE]: day } }]);
      return new Promise<RecordRow>((_, reject) => {
        refuse = reject;
      });
    });
    entryOf(item).focus();
    await key(entryOf(item), 'Enter');
    await click(q('[data-slot="calendar-menu-move"]'));
    await setValue(doc('[data-slot="calendar-move-input"]'), day);
    await submit(doc('[data-slot="calendar-move-input"]'));
    await draw();
    await wait(10);
    const end = async () => {
      const back = async () => {
        rt.rows.set(ITEM, [item]);
        await draw();
      };
      if (order === 'rows first') await back();
      await act(async () => refuse({ code: 'VALIDATION', message: 'No.' }));
      if (order === 'refusal first') await back();
      await wait(0);
    };
    return { item, end };
  }

  for (const order of ['rows first', 'refusal first'] as const) {
    it(`Move to… that is refused takes the focus back to the old day, ${order}`, async () => {
      const { item, end } = await refuseMove('2030-02-20', order);
      expect(entryOf(item).closest('[data-day]')?.getAttribute('data-day')).toBe('2030-02-20');
      expect(document.activeElement).toBe(entryOf(item));
      await end();
      expect(q('[data-slot="calendar-message"]')?.textContent).toBe('No.');
      expect(entryOf(item).closest('[data-day]')?.getAttribute('data-day')).toBe('2030-02-12');
      expect(document.activeElement).toBe(entryOf(item));
    });

    it(`Move to… that is refused leaves the focus where the person has gone, ${order}`, async () => {
      const { end } = await refuseMove('2030-02-20', order);
      const today = q('[data-slot="calendar-today"]') as HTMLElement;
      today.focus();
      await end();
      expect(document.activeElement).toBe(today);
    });
  }

  it('Move to… the place it has does not wait for the entry to go later', async () => {
    const item = record(ITEM, { [DUE]: '2030-02-12', [TITLE]: 'Report' });
    await show([item]);
    entryOf(item).focus();
    await key(entryOf(item), 'Enter');
    await click(q('[data-slot="calendar-menu-move"]'));
    await submit(doc('[data-slot="calendar-move-input"]'));
    await wait(10);
    expect(rt.updateRecord).not.toHaveBeenCalled();
    entryOf(item).blur();
    // Somebody else moves it, long after: the page does not take a focus nobody has.
    rt.rows.set(ITEM, [{ ...item, values: { ...item.values, [DUE]: '2030-02-20' } }]);
    await draw();
    await wait(0);
    expect(document.activeElement).toBe(document.body);
  });

  it('Move to… out of the agenda leaves the focus in the calendar', async () => {
    const item = record(ITEM, { [DUE]: '2030-02-12', [TITLE]: 'Report' });
    await show([item], { ...settings, view: 'agenda' });
    rt.updateRecord.mockImplementationOnce(async () => {
      const moved = { ...item, version: 3, values: { ...item.values, [DUE]: '2031-02-12' } };
      rt.rows.set(ITEM, [moved]);
      return moved;
    });
    entryOf(item).focus();
    await key(entryOf(item), 'Enter');
    await click(q('[data-slot="calendar-menu-move"]'));
    await setValue(doc('[data-slot="calendar-move-input"]'), '2031-02-12');
    await submit(doc('[data-slot="calendar-move-input"]'));
    await draw();
    await wait(10);
    expect(entryOf(item)).toBeNull();
    expect(document.activeElement).toBe(q('[data-slot="calendar-today"]'));
  });

  it('offers no Move to… while the entry is being saved', async () => {
    const item = record(ITEM, { [DUE]: '2030-02-12', [TITLE]: 'Report' });
    await show([item]);
    rt.updateRecord.mockImplementationOnce(() => new Promise<RecordRow>(() => {}));
    await drop(item, 'day:2030-02-12', 'day:2030-02-20');
    await key(entryOf(item), 'Enter');
    expect((q('[data-slot="calendar-menu-move"]') as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('calendar move: pure rules', () => {
  const dateEntry: CalendarEntry = {
    key: '0:a',
    source: 0,
    typeId: ITEM,
    id: 'a',
    version: 1,
    kind: 'date',
    start: '2030-02-12',
    end: '2030-02-15',
    hasEnd: true,
    title: '',
    color: null,
  };
  const timeEntry: CalendarEntry = {
    ...dateEntry,
    key: '1:b',
    kind: 'dateTime',
    start: '2030-02-12T23:30:00.000Z',
    end: '2030-02-13T01:00:00.000Z',
  };

  it('reads drop and drag ids', () => {
    expect(parseDropId('day:2030-02-12')).toEqual({ day: '2030-02-12' });
    expect(parseDropId('hour:2030-02-12:0')).toEqual({ day: '2030-02-12', minutes: 0 });
    expect(parseDropId('hour:2030-02-12:23')).toEqual({ day: '2030-02-12', minutes: 1380 });
    for (const bad of ['hour:2030-02-12:24', 'day:2030-02-30', 'agenda:2030-02-12', 'x', 7, null]) {
      expect(parseDropId(bad)).toBeNull();
    }
    expect(parseDragId('0:a|day:2030-02-12')).toEqual({ key: '0:a', origin: 'day:2030-02-12' });
    expect(parseDragId('nothing')).toBeNull();
  });

  it('lands the grabbed day on the drop, in the zone for a date-time', () => {
    expect(dropMove(dateEntry, 'day:2030-02-14', 'day:2030-02-20', BERLIN)).toEqual({
      day: '2030-02-18',
    });
    // 23:30 UTC is 00:30 on the 13th in Berlin: that is its first day there.
    expect(dropMove(timeEntry, 'day:2030-02-13', 'hour:2030-02-15:8', BERLIN)).toEqual({
      day: '2030-02-15',
      minutes: 480,
    });
    expect(dropMove(timeEntry, 'day:2030-02-13', 'day:2030-02-13', BERLIN)).toBeNull();
    expect(dropMove(timeEntry, 'day:2030-02-13', 'agenda:2030-02-13', BERLIN)).toBeNull();
  });

  it('fills and reads the dialog input', () => {
    expect(inputValueOf(dateEntry, BERLIN)).toBe('2030-02-12');
    expect(inputValueOf(timeEntry, BERLIN)).toBe('2030-02-13T00:30');
    expect(targetOfInput('date', '2030-02-20')).toEqual({ day: '2030-02-20' });
    expect(targetOfInput('date', '')).toBeNull();
    expect(targetOfInput('dateTime', '2030-02-20T07:05')).toEqual({
      day: '2030-02-20',
      minutes: 425,
    });
    expect(targetOfInput('dateTime', '2030-02-20T07:05:00')).toEqual({
      day: '2030-02-20',
      minutes: 425,
    });
    expect(targetOfInput('dateTime', '2030-02-20')).toBeNull();
    expect(targetOfInput('dateTime', '2030-02-20T24:00')).toBeNull();
  });

  it('decides per source whether its entries may be moved', () => {
    const s = { sources: [itemSource, { typeId: MEETING, startFieldId: AT }] } as CalendarSettings;
    const [item, meeting] = visibleSources(s, [itemType(), meetingType()]);
    if (!item || !meeting) throw new Error('both sources are visible');
    expect(canMoveSource(true, item)).toBe(true);
    expect(canMoveSource(true, meeting)).toBe(true);
    expect(canMoveSource(false, item)).toBe(false);
    const [hiddenEnd] = visibleSources(s, [itemType([DUE_END])]);
    if (!hiddenEnd) throw new Error('the source is visible');
    expect(canMoveSource(true, hiddenEnd)).toBe(false);
  });
});
