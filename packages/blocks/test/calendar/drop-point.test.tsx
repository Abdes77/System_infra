// A drag of a calendar entry lands on the cell under the pointer when the button is released
// (T10CS07). The drag context's `over` is the collision of the last pointer move it rendered: on a
// busy page the release can come before the last move rendered, and `over` is then a cell the
// pointer only passed (the browser suite once saved the day next to the target). The calendar
// follows the pointer from the native events itself and asks the document what is under it; only
// when it cannot tell (no point, no `elementsFromPoint`) does `over` decide.
import type * as dnd from '@dnd-kit/core';
import type { BlockNode } from '@erp/config';
import type { RecordRow } from '@erp/records/model';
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
  type CalendarRuntime,
  calendarRuntime,
  DUE,
  DUE_END,
  ITEM,
  record,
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

const NODE_ID = '0190a2c4-0000-7000-8000-0000000000c5';
const settings = {
  sources: [{ typeId: ITEM, startFieldId: DUE, endFieldId: DUE_END, titleFieldId: TITLE }],
  weekStart: 'monday',
};
const node = { id: NODE_ID, type: 'calendar', v: 1, settings } as BlockNode;

let view: Mounted;
let registry: BlockRegistry;
let rt: CalendarRuntime;
/** What `document.elementsFromPoint` answers, by the point asked for ("x,y"). */
let under: Map<string, Element[]>;
let asked: string[];

beforeAll(async () => {
  await calendarBlock.component();
});
beforeEach(() => {
  view = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
  setZone('Europe/Berlin');
  captured.current = null;
  under = new Map();
  asked = [];
  // jsdom has no layout: the test says which elements are under which point.
  Object.defineProperty(document, 'elementsFromPoint', {
    configurable: true,
    value: (x: number, y: number) => {
      asked.push(`${x},${y}`);
      return under.get(`${x},${y}`) ?? [];
    },
  });
});
afterEach(() => {
  view.unmount();
  Reflect.deleteProperty(document, 'elementsFromPoint');
  vi.restoreAllMocks();
});

async function show(rows: RecordRow[]) {
  rt = calendarRuntime({ rows });
  await view.render(
    <BlockRuntimeContext.Provider value={rt.runtime}>
      <BlockBoundary registry={registry} node={node} emit={vi.fn()} />
    </BlockRuntimeContext.Provider>,
  );
  for (let i = 0; i < 100 && !q('[data-slot="calendar-block"]'); i++) await wait(10);
}
const q = (sel: string) => view.host.querySelector(sel);
const cell = (day: string) => q(`[role="gridcell"][data-day="${day}"]`) as HTMLElement;
const context = () => {
  const props = captured.current;
  if (!props?.onDragStart || !props.onDragEnd || !props.onDragCancel)
    throw new Error('the calendar has no drag context');
  return props as Required<Pick<dnd.DndContextProps, 'onDragStart' | 'onDragEnd' | 'onDragCancel'>>;
};
const pointer = (type: string, x: number, y: number) =>
  new MouseEvent(type, { clientX: x, clientY: y, bubbles: true });

/** A drag of `row` from the day `origin`: started at (1,1), moved along `moves`, then released. */
async function drag(
  row: RecordRow,
  origin: string,
  moves: Array<[number, number]>,
  release: [number, number] | null,
  over: string | null,
) {
  const active = { id: `0:${row.id}|day:${origin}` };
  await act(async () => {
    context().onDragStart({ active, activatorEvent: pointer('pointerdown', 1, 1) } as never);
  });
  for (const [x, y] of moves) window.dispatchEvent(pointer('pointermove', x, y));
  if (release) window.dispatchEvent(pointer('pointerup', release[0], release[1]));
  await act(async () => {
    context().onDragEnd({ active, over: over ? { id: over } : null } as dnd.DragEndEvent);
  });
  await wait(0);
}

describe('calendar move: the drop is where the pointer is released', () => {
  it('saves the day under the pointer when the drag context still has the cell passed before', async () => {
    const item = record(ITEM, { [DUE]: '2030-02-05', [TITLE]: 'Report' });
    await show([item]);
    const target = cell('2030-02-13');
    const passed = cell('2030-02-14');
    expect(target.getAttribute('data-drop-id')).toBe('day:2030-02-13');
    // The entry (inside the cell) and the cell are under the release point.
    under.set('300,400', [target.firstElementChild ?? target, target]);
    under.set('320,400', [passed]);

    await drag(item, '2030-02-05', [[320, 400]], [300, 400], 'day:2030-02-14');
    expect(asked).toEqual(['300,400']);
    expect(rt.updateRecord).toHaveBeenCalledTimes(1);
    expect(rt.updateRecord).toHaveBeenLastCalledWith(ITEM, item.id, 2, { [DUE]: '2030-02-13' });
  });

  it('follows the last pointer move when no release point came in', async () => {
    const item = record(ITEM, { [DUE]: '2030-02-05', [TITLE]: 'Report' });
    await show([item]);
    under.set('50,60', [cell('2030-02-20')]);
    await drag(
      item,
      '2030-02-05',
      [
        [40, 60],
        [50, 60],
      ],
      null,
      'day:2030-02-19',
    );
    expect(rt.updateRecord).toHaveBeenLastCalledWith(ITEM, item.id, 2, { [DUE]: '2030-02-20' });
  });

  it('moves nothing when the pointer is released over no day, whatever the context passed last', async () => {
    const item = record(ITEM, { [DUE]: '2030-02-05', [TITLE]: 'Report' });
    await show([item]);
    await drag(item, '2030-02-05', [[900, 900]], [900, 900], 'day:2030-02-14');
    expect(rt.updateRecord).not.toHaveBeenCalled();
  });

  it('lets the drag context decide when the document cannot say what is under the pointer', async () => {
    const item = record(ITEM, { [DUE]: '2030-02-05', [TITLE]: 'Report' });
    await show([item]);
    Reflect.deleteProperty(document, 'elementsFromPoint');
    await drag(item, '2030-02-05', [[10, 10]], [10, 10], 'day:2030-02-07');
    expect(rt.updateRecord).toHaveBeenLastCalledWith(ITEM, item.id, 2, { [DUE]: '2030-02-07' });
  });

  it('moves nothing when released over a day of another calendar on the page', async () => {
    const item = record(ITEM, { [DUE]: '2030-02-05', [TITLE]: 'Report' });
    await show([item]);
    const other = document.createElement('div');
    other.setAttribute('data-slot', 'calendar-block');
    other.innerHTML =
      '<table><tr><td data-drop-id="day:2030-02-21"><span>x</span></td></tr></table>';
    document.body.append(other);
    try {
      under.set('60,70', [other.querySelector('span') as Element]);
      const active = { id: `0:${item.id}|day:2030-02-05` };
      // The drag starts on an element of this calendar.
      const down = pointer('pointerdown', 1, 1);
      cell('2030-02-05').dispatchEvent(down);
      await act(async () => {
        context().onDragStart({ active, activatorEvent: down } as never);
      });
      window.dispatchEvent(pointer('pointerup', 60, 70));
      await act(async () => {
        context().onDragEnd({ active, over: { id: 'day:2030-02-09' } } as dnd.DragEndEvent);
      });
      await wait(0);
      expect(asked).toEqual(['60,70']);
      expect(rt.updateRecord).not.toHaveBeenCalled();
    } finally {
      other.remove();
    }
  });

  it('stops following the pointer once the drag ends or is cancelled', async () => {
    const item = record(ITEM, { [DUE]: '2030-02-05', [TITLE]: 'Report' });
    await show([item]);
    const active = { id: `0:${item.id}|day:2030-02-05` };
    await act(async () => {
      context().onDragStart({ active, activatorEvent: pointer('pointerdown', 1, 1) } as never);
    });
    await act(async () => {
      context().onDragCancel({ active, over: null } as never);
    });
    // After the cancel, moves are not followed: a drop without a pointer of its own uses `over`.
    window.dispatchEvent(pointer('pointermove', 77, 77));
    under.set('77,77', [cell('2030-02-25')]);
    await act(async () => {
      context().onDragEnd({ active, over: { id: 'day:2030-02-08' } } as dnd.DragEndEvent);
    });
    await wait(0);
    expect(asked).toEqual([]);
    expect(rt.updateRecord).toHaveBeenLastCalledWith(ITEM, item.id, 2, { [DUE]: '2030-02-08' });
  });
});
