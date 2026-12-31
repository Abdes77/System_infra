// The board block in the page: a column per option, cards with their fields, the sums per column,
// the cardClick event, and the move of a card: `updateRecord` with the version the card has, and a
// message when the server refuses. The real drag is covered by e2e/blocks-board.spec.ts; here the
// drop is handed to the `onDragEnd` of the drag context, and the keyboard rules are tested as
// functions.
import type * as dnd from '@dnd-kit/core';
import { KeyboardSensor } from '@dnd-kit/core';
import type { BlockNode } from '@erp/config';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  type BlockRegistry,
  BlockRuntimeContext,
  createRegistry,
  type EventPayload,
  registerStandardBlocks,
} from '../../src';
import { boardBlock } from '../../src/blocks/board/definition.ts';
import {
  columnCollision,
  columnKeyboard,
  columnKeyboardOptions,
} from '../../src/blocks/board/dnd.ts';
import { ColumnKeyboardSensor } from '../../src/blocks/board/keyboard.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import {
  type BoardRuntime,
  boardRuntime,
  click,
  itemType,
  PRICE,
  QTY,
  row,
  STATUS,
  TITLE,
  TYPE,
  wait,
} from './helpers.tsx';

// Keep the real drag context but remember what the board gave it.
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

const NODE_ID = '0190a2c4-0000-7000-8000-0000000000b2';
const node = (settings: Record<string, unknown>): BlockNode =>
  ({ id: NODE_ID, type: 'board', v: 1, settings }) as BlockNode;
const settings = {
  typeId: TYPE,
  columnFieldId: STATUS,
  titleFieldId: TITLE,
  cardFieldIds: [QTY, PRICE],
};

let view: Mounted;
let registry: BlockRegistry;
let rt: BoardRuntime;
let emit: ReturnType<typeof vi.fn<(event: string, payload?: EventPayload) => void>>;

beforeAll(async () => {
  await boardBlock.component();
});
beforeEach(() => {
  view = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
  rt = boardRuntime();
  emit = vi.fn();
  captured.current = null;
});
afterEach(() => {
  view.unmount();
  vi.restoreAllMocks();
});

async function show(s: Record<string, unknown> = settings, runtime = rt) {
  await view.render(
    <BlockRuntimeContext.Provider value={runtime.runtime}>
      <BlockBoundary registry={registry} node={node(s)} emit={emit} />
    </BlockRuntimeContext.Provider>,
  );
  for (let i = 0; i < 100 && !q('[data-slot="board-block"]'); i++) await wait(10);
}
const q = (sel: string) => view.host.querySelector(sel);
const all = (sel: string) => [...view.host.querySelectorAll(sel)];
const texts = (sel: string) => all(sel).map((e) => e.textContent?.trim());
const cardsIn = (column: string) =>
  all(`[data-column-id="${column}"] [data-slot="board-card"]`).map((c) =>
    c.getAttribute('data-card-id'),
  );

/** What the drag context does when a card is dropped on a column (or on nothing). */
async function drop(cardId: string, overId: string | null) {
  const { onDragEnd } = captured.current ?? {};
  if (!onDragEnd) throw new Error('the board has no drag context');
  const { act } = await import('react');
  await act(async () => {
    onDragEnd({
      active: { id: cardId },
      over: overId ? { id: overId } : null,
    } as dnd.DragEndEvent);
  });
}

describe('board block', () => {
  it('scrolls its columns in their own box, whose width does not come from them', async () => {
    await show();
    // Without the containment the columns widen a page with a sidebar (e2e/a11y/views.spec.ts).
    const box = q('[data-slot="board-columns"]');
    expect(box?.classList.contains('overflow-x-auto')).toBe(true);
    expect(box?.classList.contains('contain-inline-size')).toBe(true);
  });

  it('can be scrolled by keys without a card: the row of columns then takes the focus', async () => {
    await show();
    // With cards the keys reach every column through them.
    expect(q('[data-slot="board-columns"]')?.hasAttribute('tabindex')).toBe(false);
    rt.state.rows = [];
    view.unmount();
    view = mount();
    await show();
    const box = q('[data-slot="board-columns"]') as HTMLElement;
    expect(all('[data-slot="board-card"]')).toHaveLength(0);
    expect(box.tabIndex).toBe(0);
    expect(box.getAttribute('role')).toBe('group');
    expect(box.getAttribute('aria-label')).toBe('Items');
  });

  it('shows a column per option with the cards of that value and their fields', async () => {
    await show();
    expect(texts('[data-slot="board-column"] h3')).toEqual(['Open', 'Closed']);
    expect(cardsIn('open')).toEqual([row(1).id, row(3).id]);
    expect(cardsIn('closed')).toEqual([row(2).id]);
    expect(texts('[data-slot="board-column-count"]')).toEqual(['2', '1']);
    expect(texts('[data-slot="board-card-title"]')).toEqual(['Item 1', 'Item 3', 'Item 2']);
    const first = q('[data-slot="board-card"]');
    expect(first?.textContent).toContain('Quantity');
    expect(first?.textContent).toContain('1');
    expect(first?.textContent).toContain('Price');
    expect(first?.textContent).toContain('€10.00');
    expect(rt.records.at(-1)).toEqual({ typeId: TYPE, limit: 100 });
    expect(rt.totals).toHaveLength(0);
  });

  it('sums the money field per column from the server totals', async () => {
    rt.totalsState = {
      status: 'success',
      truncated: false,
      error: null,
      groups: [
        { key: 'open', values: [[{ currency: 'EUR', amount: 4000 }]] },
        { key: 'closed', values: [[{ currency: 'EUR', amount: 2000 }]] },
      ],
    };
    await show({ ...settings, sumFieldId: PRICE });
    expect(rt.totals.at(-1)).toEqual({
      typeId: TYPE,
      groupBy: { field: STATUS },
      measures: [{ fn: 'sum', field: PRICE }],
    });
    expect(texts('[data-slot="board-column-total"]')).toEqual(['€40.00', '€20.00']);
  });

  it('leaves out a card field the user cannot see, and says so when the column field is hidden', async () => {
    await show({ ...settings, cardFieldIds: [QTY, TYPE] });
    expect(all('[data-slot="board-card"]')[0]?.querySelectorAll('[data-field-id]')).toHaveLength(1);
    await show({ ...settings, columnFieldId: TITLE });
    expect(q('[data-slot="board-block"]')?.textContent).toBe('This board is not available.');
    await show({ ...settings, typeId: '0190a2c4-0000-7000-8000-0000000000ee' });
    expect(q('[data-slot="board-block"]')?.textContent).toBe('This board is not available.');
  });

  it('emits cardClick with the id, version and values of the card, by click and by Enter', async () => {
    await show();
    await click(q('[data-slot="board-card"]'));
    expect(emit).toHaveBeenLastCalledWith(
      'cardClick',
      expect.objectContaining({ id: row(1).id, version: 3, [TITLE]: 'Item 1', [QTY]: 1 }),
    );
    const card = q('[data-slot="board-card"]') as HTMLElement;
    const { act } = await import('react');
    await act(async () => {
      card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(emit).toHaveBeenCalledTimes(2);
  });

  it('lets a user who may update drag the cards', async () => {
    await show();
    expect(all('[data-slot="board-card"][data-draggable]')).toHaveLength(3);
    expect(q('[data-slot="board-card"]')?.getAttribute('aria-roledescription')).toBe('draggable');
    expect(captured.current?.sensors?.length).toBe(3);
    // The keyboard drag uses the board's sensor, which takes the keys pressed right after the lift
    // (keyboard-listen.test.ts), with the board's keys and column rule.
    const keyboard = captured.current?.sensors?.find((d) => d.sensor === ColumnKeyboardSensor);
    expect(keyboard?.options).toBe(columnKeyboardOptions);
    expect(captured.current?.sensors?.some((d) => d.sensor === KeyboardSensor)).toBe(false);
  });

  it('does not let a user without the right to update drag, but still opens the cards', async () => {
    const type = itemType();
    await show(
      settings,
      boardRuntime({ type: { ...type, access: { ...type.access, update: { allow: false } } } }),
    );
    expect(all('[data-slot="board-card"][data-draggable]')).toHaveLength(0);
    expect(q('[data-slot="board-card"]')?.getAttribute('aria-roledescription')).toBeNull();
    expect(captured.current?.sensors).toEqual([]);
    await click(q('[data-slot="board-card"]'));
    expect(emit).toHaveBeenCalledTimes(1);
  });

  it('moves a card to another column with updateRecord and the version the card has', async () => {
    await show();
    await drop(row(1).id, 'column:closed');
    expect(rt.updateRecord).toHaveBeenCalledTimes(1);
    expect(rt.updateRecord).toHaveBeenCalledWith(TYPE, row(1).id, 3, { [STATUS]: 'closed' });
    expect(q('[role="alert"]')).toBeNull();
  });

  it('changes nothing when the card is dropped where it is, outside the columns or on a closed one', async () => {
    await show();
    await drop(row(1).id, 'column:open');
    await drop(row(1).id, null);
    await drop(row(1).id, 'column:gone');
    await drop('0190a2c4-0000-7000-8000-0000000000ee', 'column:closed');
    expect(rt.updateRecord).not.toHaveBeenCalled();
  });

  it('says so when the server refuses the move, and clears the message on the next one', async () => {
    rt.updateRecord.mockRejectedValueOnce({ code: 'FORBIDDEN', message: 'no' });
    await show();
    await drop(row(1).id, 'column:closed');
    expect(q('[role="alert"]')?.textContent).toBe(
      'Item 1 could not be moved to Closed; it is back where it was.',
    );
    rt.updateRecord.mockRejectedValueOnce({ code: 'CONFLICT', message: 'changed' });
    await drop(row(2).id, 'column:open');
    expect(q('[role="alert"]')?.textContent).toBe(
      'Item 2 was changed by someone else and was not moved.',
    );
    await drop(row(3).id, 'column:closed');
    expect(q('[role="alert"]')).toBeNull();
  });

  it('announces the keyboard drag in the language of the catalog', async () => {
    await show();
    const a = captured.current?.accessibility?.announcements;
    const active = { id: row(1).id } as dnd.Active;
    const over = { id: 'column:closed' } as dnd.Over;
    expect(a?.onDragStart({ active })).toBe('Lifted Item 1.');
    expect(a?.onDragOver({ active, over })).toBe('Item 1 is over Closed.');
    expect(a?.onDragEnd({ active, over })).toBe('Item 1 was dropped on Closed.');
    expect(a?.onDragCancel({ active, over: null })).toBe('Moving Item 1 was cancelled.');
    expect(captured.current?.accessibility?.screenReaderInstructions?.draggable).toContain(
      'Press Space',
    );
  });
});

describe('board drag geometry', () => {
  const rect = (left: number) => ({
    left,
    width: 100,
    top: 0,
    height: 400,
    right: left + 100,
    bottom: 400,
  });
  const containers = (ids: string[]) =>
    Object.assign([...ids.map((id) => ({ id }))], {
      getEnabled: () => ids.map((id) => ({ id })),
    }) as never;
  const rects = new Map([
    ['column:a', rect(0)],
    ['column:b', rect(200)],
    ['column:c', rect(400)],
  ]);

  it('picks the column nearest to the pointer, or to the card in a keyboard drag', () => {
    const base = {
      active: { id: 'x' },
      collisionRect: rect(380),
      droppableRects: rects,
      droppableContainers: containers(['column:a', 'column:b', 'column:c']),
    } as unknown as Parameters<typeof columnCollision>[0];
    expect(columnCollision({ ...base, pointerCoordinates: { x: 260, y: 900 } })[0]?.id).toBe(
      'column:b',
    );
    expect(columnCollision({ ...base, pointerCoordinates: null })[0]?.id).toBe('column:c');
    expect(columnCollision({ ...base, droppableContainers: containers([]) })).toEqual([]);
  });

  it('moves a keyboard drag to the next column on the arrow key and ignores other keys', () => {
    const context = {
      collisionRect: rect(0),
      droppableRects: rects,
      droppableContainers: containers(['column:a', 'column:b', 'column:c']),
    };
    const get = (code: string, left = 0) =>
      columnKeyboard(
        { code } as KeyboardEvent,
        {
          active: 'x',
          currentCoordinates: { x: left, y: 0 },
          context: { ...context, collisionRect: rect(left) },
        } as unknown as Parameters<typeof columnKeyboard>[1],
      );
    expect(get('ArrowRight')).toEqual({ x: 200, y: 0 });
    expect(get('ArrowRight', 200)).toEqual({ x: 400, y: 0 });
    expect(get('ArrowRight', 400)).toBeUndefined();
    expect(get('ArrowLeft', 200)).toEqual({ x: 0, y: 0 });
    expect(get('ArrowLeft')).toBeUndefined();
    expect(get('ArrowDown')).toBeUndefined();
  });

  it('scrolls at once in a keyboard drag, so the column announced is the one dropped on', () => {
    // A smooth scroll kept moving the columns under the card after the announcement
    // (e2e/blocks-board.spec.ts, "a board wider than the screen").
    expect(columnKeyboardOptions.scrollBehavior).toBe('instant');
    expect(columnKeyboardOptions.coordinateGetter).toBe(columnKeyboard);
    expect(columnKeyboardOptions.keyboardCodes).toEqual({
      start: ['Space'],
      cancel: ['Escape'],
      end: ['Space', 'Enter'],
    });
  });
});
