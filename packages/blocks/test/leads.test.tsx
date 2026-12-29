// A control whose event leads nowhere is not drawn (`BlockProps.leads`, QU10.2): the four blocks
// with such controls, each with the event bound, unbound and with `leads` absent (the builder's
// canvas: absent means yes), by mouse and by keyboard. What is not drawn is not reachable either:
// `useAll` presses Enter and Space at every stop of the Tab key and clicks everything.
import type { BlockNode, ResolvedRecordType } from '@erp/config';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  type BlockRegistry,
  type BlockRuntime,
  BlockRuntimeContext,
  createRegistry,
  type EventPayload,
  loadBlock,
  registerStandardBlocks,
} from '../src';
import * as board from './board/helpers.tsx';
import * as calendar from './calendar/helpers.tsx';
import { type Mounted, mount } from './contract/helpers.tsx';
import * as form from './form/helpers.tsx';
import {
  click,
  itemType,
  listRuntime,
  PRICE,
  QTY,
  row,
  STATUS,
  TITLE,
  TYPE,
} from './list/helpers.tsx';

type Leads = ((event: string) => boolean) | undefined;
/** Every event is bound but these. */
const without =
  (...events: string[]): Leads =>
  (event) =>
    !events.includes(event);
/** The two ways an event leads somewhere. */
const YES: [string, Leads][] = [
  ['bound', () => true],
  ['absent', undefined],
];

let view: Mounted;
let registry: BlockRegistry;
let emit: ReturnType<typeof vi.fn<(event: string, payload?: EventPayload) => void>>;

beforeAll(async () => {
  const all = createRegistry();
  registerStandardBlocks(all);
  await Promise.all(all.list().map(loadBlock));
}, 60_000);
beforeEach(() => {
  view = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
  emit = vi.fn();
  calendar.setZone('Europe/Berlin');
});
afterEach(() => {
  view.unmount();
  vi.restoreAllMocks();
});

async function show(
  type: string,
  settings: Record<string, unknown>,
  runtime: BlockRuntime,
  leads: Leads,
): Promise<void> {
  const node = { id: '0190a2c4-0000-7000-8000-0000000000b9', type, v: 1, settings } as BlockNode;
  await view.render(
    <BlockRuntimeContext.Provider value={runtime}>
      <BlockBoundary registry={registry} node={node} emit={emit} {...(leads ? { leads } : {})} />
    </BlockRuntimeContext.Provider>,
  );
  expect(q(`[data-slot="${type}-block"]`)).not.toBeNull();
}

const all = (sel: string) => [...view.host.querySelectorAll<HTMLElement>(sel)];
const q = (sel: string) => view.host.querySelector<HTMLElement>(sel);
const buttons = () => all('button').map((b) => b.textContent);
const events = () => emit.mock.calls.map(([event]) => event);

const STOPS =
  'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex]';
/** Where the Tab key stops, in order. */
const stops = () => all(STOPS).filter((el) => el.getAttribute('tabindex') !== '-1');

/** A key as the browser gives it: one nobody took presses a native button. */
async function key(el: HTMLElement, name: string): Promise<boolean> {
  const code = name === ' ' ? 'Space' : name;
  const event = new KeyboardEvent('keydown', { key: name, code, bubbles: true, cancelable: true });
  await act(async () => {
    el.dispatchEvent(event);
  });
  if (!event.defaultPrevented && (name === ' ' || name === 'Enter') && el.matches('button')) {
    await click(el);
  }
  return event.defaultPrevented;
}

/** An element by what it is, since a table draws its head anew when it is sorted. */
const markOf = (el: Element) => `${(el.cloneNode(false) as Element).outerHTML}|${el.textContent}`;
const MOST = 3000;

/**
 * Tab through the whole block with Enter and Space at each stop, then a click on every element: an
 * open menu first, then the rows, cards and days, then the rest (which sorts them and turns pages).
 */
async function useAll(): Promise<void> {
  for (const how of ['keys', 'mouse'] as const) {
    const seen = new Set<string>();
    const next = () => {
      const reach = how === 'keys' ? stops() : all('*');
      const inside = reach.filter((el) => el.closest('tbody, ol, [data-slot="board-columns"]'));
      const items = all('[role="menuitem"]:not(:disabled)');
      return [...items, ...inside, ...reach].find((el) => !seen.has(markOf(el)));
    };
    for (let el = next(); el; el = next()) {
      seen.add(markOf(el));
      if (seen.size > MOST) throw new Error('the block has no end');
      if (how === 'mouse') {
        // An icon in a button has no `click()`: a press on it reaches the button as an event.
        const target: Element = el;
        if (target instanceof HTMLElement) await click(target);
        else {
          const press = new MouseEvent('click', { bubbles: true, cancelable: true });
          await act(async () => void target.dispatchEvent(press));
        }
        continue;
      }
      await act(async () => el?.focus());
      for (const name of ['Enter', ' ', 'Escape']) if (el.isConnected) await key(el, name);
    }
  }
}

/** The type of the list and the board for a person with or without these rights. */
const typeFor = (rights: { create?: boolean; update?: boolean } = {}): ResolvedRecordType => {
  const base = itemType(rights.create ?? true);
  return { ...base, access: { ...base.access, update: { allow: rights.update ?? true } } };
};

describe('list', () => {
  const settings = {
    typeId: TYPE,
    columns: [{ field: TITLE }, { field: QTY }],
    userFilter: true,
  };
  const csv = { exportCsv: vi.fn(), importCsv: vi.fn() };
  const draw = (leads: Leads, type = typeFor()) =>
    show('list', settings, { ...listRuntime({ type }).runtime, csv } as BlockRuntime, leads);

  it.each(YES)('%s: offers "New record" and rows that open', async (_way, leads) => {
    await draw(leads);
    expect(buttons()).toContain('New record');
    const first = q('tbody tr') as HTMLElement;
    expect(first.tabIndex).toBe(0);
    expect(first.className).toContain('cursor-pointer');
    await click(first);
    expect(await key(first, 'Enter')).toBe(true);
    expect(emit.mock.calls).toEqual([
      ['rowClick', expect.objectContaining({ id: row(1).id, version: 3 })],
      ['rowClick', expect.objectContaining({ id: row(1).id, version: 3 })],
    ]);
    emit.mockClear();
    await useAll();
    expect(new Set(events())).toEqual(new Set(['rowClick', 'create']));
  });

  it('without `create`: no "New record", the filter, the import and the rows stay', async () => {
    await draw(without('create'));
    expect(buttons()).not.toContain('New record');
    expect(buttons()).toEqual(expect.arrayContaining(['Filter', 'Export', 'Import']));
    await useAll();
    expect(new Set(events())).toEqual(new Set(['rowClick']));
  });

  it('without `rowClick`: plain rows, and "New record" stays', async () => {
    await draw(without('rowClick'));
    expect(all('tbody tr')).toHaveLength(3);
    for (const tr of all('tbody tr')) {
      expect(tr.hasAttribute('tabindex')).toBe(false);
      expect(tr.hasAttribute('role')).toBe(false);
      expect(tr.className).not.toContain('cursor-pointer');
      expect(await key(tr, 'Enter')).toBe(false);
      expect(await key(tr, ' ')).toBe(false);
    }
    expect(stops().filter((el) => el.closest('tbody'))).toEqual([]);
    await useAll();
    expect(new Set(events())).toEqual(new Set(['create']));
  });

  it('draws no toolbar for a button that is not there', async () => {
    const { runtime } = listRuntime();
    const bare = { typeId: TYPE, columns: [{ field: TITLE }], userFilter: false };
    await show('list', bare, runtime, without('create'));
    expect(q('[data-slot="list-toolbar"]')).toBeNull();
  });

  it('stops at the table itself when nothing in it is a stop, so that it can be scrolled', async () => {
    const base = typeFor();
    // A column nobody sorts by: its field is not published yet.
    const fields = base.fields.map((f) => ({ ...f, unpublished: true }));
    const type = { ...base, fields } as ResolvedRecordType;
    await draw(without('rowClick'), type);
    const table = q('table') as HTMLElement;
    expect(all('thead button')).toEqual([]);
    expect(stops().filter((el) => el.closest('[data-slot="table-container"]'))).toEqual([table]);
    expect(table.getAttribute('aria-label')).toBe('Items');
    // With sort buttons or rows to stop at, it is none.
    await draw(without('rowClick'));
    expect(q('table')?.hasAttribute('tabindex')).toBe(false);
    await draw(() => true, type);
    expect(q('table')?.hasAttribute('tabindex')).toBe(false);
  });

  it.each([...YES, ['unbound', without('create')] as [string, Leads]])(
    '%s: no "New record" for a person who may not create',
    async (_way, leads) => {
      await draw(leads, typeFor({ create: false }));
      expect(buttons()).not.toContain('New record');
      await useAll();
      expect(events()).not.toContain('create');
    },
  );
});

describe('detail', () => {
  const settings = {
    typeId: TYPE,
    recordId: { var: 'page.item' },
    sections: [{ fields: [TITLE] }],
  };
  const draw = (leads: Leads, options: { update?: boolean; pdf?: boolean } = {}) => {
    const { runtime } = form.formRuntime({
      type: form.formType({ update: options.update ?? true }),
    });
    const actions = runtime.useAction();
    const useAction = () => (options.pdf ? { ...actions, printPage: async () => {} } : actions);
    return show('detail', { ...settings, showPdf: true }, { ...runtime, useAction }, leads);
  };

  it.each(YES)('%s: offers "Edit"', async (_way, leads) => {
    await draw(leads);
    expect(buttons()).toEqual(['Edit']);
    await useAll();
    expect(new Set(events())).toEqual(new Set(['edit']));
  });

  it('without `edit`: no "Edit" and no empty row of buttons', async () => {
    await draw(without('edit'));
    expect(buttons()).toEqual([]);
    const block = q('[data-slot="detail-block"]') as HTMLElement;
    expect([...block.children].map((el) => (el as HTMLElement).dataset.slot)).toEqual([
      'detail-section',
    ]);
    expect(stops()).toEqual([]);
  });

  it('without `edit`: the PDF button stays', async () => {
    await draw(without('edit'), { pdf: true });
    expect(buttons()).toEqual(['Download PDF']);
    await useAll();
    expect(events()).toEqual([]);
  });

  it.each([...YES, ['unbound', without('edit')] as [string, Leads]])(
    '%s: no "Edit" for a person who may not update',
    async (_way, leads) => {
      await draw(leads, { update: false });
      expect(buttons()).toEqual([]);
    },
  );
});

describe('board', () => {
  const settings = {
    typeId: TYPE,
    columnFieldId: STATUS,
    titleFieldId: TITLE,
    cardFieldIds: [QTY, PRICE],
  };
  const draw = (leads: Leads, update: boolean) =>
    show('board', settings, board.boardRuntime({ type: typeFor({ update }) }).runtime, leads);
  const cards = () => all('[data-slot="board-card"]');
  const lifted = () => document.querySelector('[data-slot="board-card-overlay"]') !== null;

  it.each(YES.flatMap(([way, leads]) => [true, false].map((move) => [way, move, leads] as const)))(
    '%s, movable %s: a card opens by click and by Enter',
    async (_way, move, leads) => {
      await draw(leads, move);
      const card = cards()[0] as HTMLElement;
      expect(card.getAttribute('role')).toBe('button');
      expect(card.tabIndex).toBe(0);
      expect(card.className).toContain(move ? 'cursor-grab' : 'cursor-pointer');
      await click(card);
      await key(card, 'Enter');
      expect(events()).toEqual(['cardClick', 'cardClick']);
    },
  );

  it('without `cardClick`, not movable: a card is no button and no tab stop', async () => {
    await draw(without('cardClick'), false);
    expect(cards()).toHaveLength(3);
    for (const card of cards()) {
      expect(card.hasAttribute('role')).toBe(false);
      expect(card.hasAttribute('tabindex')).toBe(false);
      expect(card.className).not.toMatch(/cursor-(pointer|grab)/);
      expect(await key(card, 'Enter')).toBe(false);
      expect(await key(card, ' ')).toBe(false);
      expect(lifted()).toBe(false);
    }
    await useAll();
    expect(emit).not.toHaveBeenCalled();
  });

  it('without `cardClick`, not movable: the keyboard still reaches each column to scroll it', async () => {
    await draw(without('cardClick'), false);
    expect(stops().map((el) => el.getAttribute('aria-label') ?? el.textContent)).toEqual([
      'Open',
      'Closed',
      'Load more',
    ]);
    for (const card of cards()) {
      expect(card.parentElement?.getAttribute('tabindex')).toBe('0');
      expect(card.parentElement?.className).toContain('overflow-y-auto');
    }
  });

  it.each([
    ['bound', false, () => true],
    ['unbound', true, without('cardClick')],
  ] as [string, boolean, Leads][])(
    '%s, movable %s: where the cards are stops, the columns are none',
    async (_way, move, leads) => {
      await draw(leads, move);
      expect(cards()).toHaveLength(3);
      for (const card of cards()) {
        expect(card.parentElement?.hasAttribute('tabindex')).toBe(false);
      }
    },
  );

  it('without `cardClick`, movable: the card keeps role, stop and drag keys and opens nothing', async () => {
    await draw(without('cardClick'), true);
    const card = cards()[0] as HTMLElement;
    expect(card.getAttribute('role')).toBe('button');
    expect(card.tabIndex).toBe(0);
    expect(card.dataset.draggable).toBe('');
    await click(card);
    await key(card, 'Enter');
    expect(lifted()).toBe(false);
    await key(card, ' ');
    expect(lifted()).toBe(true);
    await key(card, 'Escape');
    expect(lifted()).toBe(false);
    await useAll();
    expect(emit).not.toHaveBeenCalled();
  });
});

describe('calendar', () => {
  const { AT, calendarRuntime, DUE, ITEM, MEETING, record, SUBJECT } = calendar;
  const settings = {
    sources: [
      {
        typeId: ITEM,
        startFieldId: DUE,
        titleFieldId: calendar.TITLE,
        colorFieldId: calendar.STATUS,
      },
      { typeId: MEETING, startFieldId: AT, titleFieldId: SUBJECT },
    ],
    weekStart: 'monday',
  };
  const draw = async (leads: Leads, allowMove: boolean, more: Record<string, unknown> = {}) => {
    const rows = [
      record(ITEM, { [calendar.TITLE]: 'Pay', [DUE]: '2030-02-12', [calendar.STATUS]: 'open' }),
      record(MEETING, { [SUBJECT]: 'Talk', [AT]: '2030-02-13T09:00:00.000Z' }),
    ];
    const rt = calendarRuntime({ rows, now: '2030-02-12T12:00:00.000Z' });
    await show('calendar', { ...settings, ...more, allowMove }, rt.runtime, leads);
    return rt;
  };
  const entries = () => all('[data-slot="calendar-entry"]');
  const day = (iso: string) =>
    q(`[role="gridcell"][data-focusable][data-day="${iso}"]`) as HTMLElement;
  const menu = () => all('[role="menuitem"]').map((el) => el.textContent);
  /** What a screen reader is told of an entry beside its name. */
  const instructions = (entry: HTMLElement) =>
    document.getElementById(entry.getAttribute('aria-describedby') ?? '')?.textContent;

  it.each(YES)('%s: an entry opens, a day creates', async (_way, leads) => {
    await draw(leads, false);
    const entry = entries()[0] as HTMLElement;
    expect(entry.tagName).toBe('BUTTON');
    await click(entry);
    await key(entry, 'Enter');
    expect(events()).toEqual(['open', 'open']);
    await click(day('2030-02-14'));
    await key(day('2030-02-14'), 'Enter');
    expect(events()).toEqual(['open', 'open', 'create', 'create']);
  });

  it.each(YES)('%s: a movable entry has both ways in its menu', async (_way, leads) => {
    await draw(leads, true);
    const entry = entries()[0] as HTMLElement;
    await click(entry);
    expect(events()).toEqual(['open']);
    expect(menu()).toEqual([]);
    await key(entry, 'Enter');
    expect(menu()).toEqual(['Open', 'Move to…']);
    expect(instructions(entry)).toContain('open this entry');
  });

  it.each(['month', 'week', 'agenda'])(
    'without `open`, not movable (%s): an entry is plain, with the same words and look',
    async (shown) => {
      const looks = () =>
        entries().map((el) => ({
          words: el.textContent,
          style: el.getAttribute('style'),
          start: el.dataset.startMinutes,
          look: el.className
            .split(' ')
            .filter((c) => !/^(hover:|focus|cursor-)/.test(c))
            .sort(),
        }));
      await draw(() => true, false, { view: shown });
      const before = looks();
      expect(before).toHaveLength(2);
      await draw(without('open'), false, { view: shown });
      expect(looks()).toEqual(before);
      for (const entry of entries()) {
        expect(entry.tagName).toBe('DIV');
        expect(entry.hasAttribute('tabindex')).toBe(false);
        expect(entry.hasAttribute('role')).toBe(false);
        expect(entry.className).not.toMatch(/hover:|focus|cursor-(pointer|grab)/);
        expect(await key(entry, 'Enter')).toBe(false);
      }
      expect(stops().some((el) => el.closest('[data-slot="calendar-entry"]'))).toBe(false);
    },
  );

  it.each(['month', 'week'])(
    'a click on an entry that is no button does not create (%s)',
    async (shown) => {
      await draw(without('open'), false, { view: shown });
      for (const entry of entries()) {
        await click(entry);
        for (const part of entry.children) await click(part);
      }
      expect(emit).not.toHaveBeenCalled();
      await click(day('2030-02-12'));
      expect(events()).toEqual(['create']);
    },
  );

  it.each(['month', 'week', 'agenda'])(
    'without `open`, not movable (%s): nothing in the block opens',
    async (shown) => {
      await draw(without('open'), false, { view: shown });
      await useAll();
      expect(new Set(events())).toEqual(new Set(['create']));
    },
    30_000,
  );

  it('without `open`, movable: a button whose menu, by key or click, has only "Move to…"', async () => {
    await draw(without('open'), true);
    const entry = entries()[0] as HTMLElement;
    expect(entry.tagName).toBe('BUTTON');
    expect(entry.getAttribute('aria-haspopup')).toBe('menu');
    expect(entry.dataset.draggable).toBe('');
    for (const press of [() => key(entry, 'Enter'), () => key(entry, ' '), () => click(entry)]) {
      await press();
      expect(menu()).toEqual(['Move to…']);
      expect(document.activeElement?.textContent).toBe('Move to…');
      await key(document.activeElement as HTMLElement, 'Escape');
      expect(menu()).toEqual([]);
    }
    await key(entry, 'Enter');
    await click(q('[data-slot="calendar-menu-move"]'));
    expect(document.querySelector('[role="dialog"] input')).not.toBeNull();
    expect(emit).not.toHaveBeenCalled();
    // What a screen reader is told of the entry says nothing of opening it either.
    expect(instructions(entry)).toBe(
      'Press Enter for a menu to move this entry to another day, or drag it with the pointer onto another day or hour.',
    );
    expect(instructions(entry)).not.toMatch(/open/i);
  });

  it('without `open`: no menu opens while the move is saved, which would hold nothing', async () => {
    const rt = await draw(without('open'), true);
    let done: () => void = () => {};
    rt.updateRecord.mockImplementation(
      () => new Promise((resolve) => (done = () => resolve({} as never))),
    );
    const entry = entries()[0] as HTMLElement;
    await key(entry, 'Enter');
    await click(q('[data-slot="calendar-menu-move"]'));
    await calendar.setValue(document.querySelector('[role="dialog"] input'), '2030-02-15');
    await click(document.querySelector('[role="dialog"] [type="submit"]'));
    const busy = q('[data-slot="calendar-entry"][data-busy]') as HTMLElement;
    expect(busy).not.toBeNull();
    await key(busy, 'Enter');
    await click(busy);
    expect(menu()).toEqual([]);
    await act(async () => done());
    await click(entries()[0]);
    expect(menu()).toEqual(['Move to…']);
  });

  it('without `create`: the days keep focus and arrow keys, and create nothing', async () => {
    await draw(without('create'), false);
    const from = day('2030-02-12');
    expect(from.tabIndex).toBe(0);
    await act(async () => from.focus());
    await click(from);
    await key(from, 'Enter');
    await key(from, 'ArrowRight');
    expect(document.activeElement).toBe(day('2030-02-13'));
    expect(day('2030-02-13').tabIndex).toBe(0);
    await key(day('2030-02-13'), 'ArrowDown');
    expect(document.activeElement).toBe(day('2030-02-20'));
    expect(emit).not.toHaveBeenCalled();
    await useAll();
    expect(new Set(events())).toEqual(new Set(['open']));
  }, 30_000);

  it.each(['month', 'week', 'agenda'])(
    'without both, movable (%s): nothing in the block opens or creates',
    async (shown) => {
      await draw(without('open', 'create'), true, { view: shown });
      await useAll();
      expect(emit).not.toHaveBeenCalled();
      emit.mockClear();
      // The same hands on the same block with both: they reach the two events.
      await draw(() => true, true, { view: shown });
      await useAll();
      expect(new Set(events())).toEqual(new Set(['open', 'create']));
    },
    30_000,
  );
});
