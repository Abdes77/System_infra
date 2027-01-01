// The list block on a page: columns, server-side sort, the user's filter, load more, the totals
// row, and the events rowClick and create. The runtime is a fake that records every query.
import type { BlockNode } from '@erp/config';
import { AppShell, PageHeader } from '@erp/ui';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  type BlockRegistry,
  BlockRuntimeContext,
  createRegistry,
  type EventPayload,
  registerStandardBlocks,
} from '../../src';
import { listBlock } from '../../src/blocks/list/definition.ts';
import { FILTER_DELAY_MS } from '../../src/blocks/list/FilterEditor.tsx';
import { type Mounted, mount } from '../contract/helpers.tsx';
import {
  click,
  itemType,
  type ListRuntime,
  listRuntime,
  PRICE,
  QTY,
  row,
  SECRET,
  STATUS,
  setValue,
  TITLE,
  TYPE,
  wait,
} from './helpers.tsx';

const NODE_ID = '0190a2c4-0000-7000-8000-0000000000b1';
const node = (settings: Record<string, unknown>): BlockNode =>
  ({ id: NODE_ID, type: 'list', v: 1, settings }) as BlockNode;
const settings = {
  typeId: TYPE,
  columns: [
    { field: TITLE, total: 'count' },
    { field: QTY, total: 'sum' },
    { field: PRICE, total: 'sum' },
    { field: STATUS },
    { field: SECRET },
  ],
  sort: [{ field: QTY, dir: 'asc' }],
  pageSize: 10,
};

let view: Mounted;
let registry: BlockRegistry;
let rt: ListRuntime;
let emit: ReturnType<typeof vi.fn<(event: string, payload?: EventPayload) => void>>;

beforeAll(async () => {
  await listBlock.component();
});
beforeEach(() => {
  view = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
  rt = listRuntime();
  emit = vi.fn();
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
  // The component is a lazy chunk: wait until it has rendered.
  for (let i = 0; i < 100 && !q('[data-slot="list-block"]'); i++) await wait(10);
}
const q = (sel: string) => view.host.querySelector(sel);
const all = (sel: string) => [...view.host.querySelectorAll(sel)];
const texts = (sel: string) => all(sel).map((e) => e.textContent?.trim());
const button = (name: string) =>
  all('button').find((b) => b.textContent?.trim() === name) as HTMLButtonElement | undefined;
const lastRecords = () => rt.records.at(-1);

describe('list block', () => {
  it('scrolls its table in its own box, whose width does not come from the columns', async () => {
    await show();
    // Without the containment a wide table widens a page with a sidebar.
    expect(q('[data-slot="table-container"]')).not.toBeNull();
    expect(q('[data-slot="list-block"]')?.className).toContain(
      '[&_[data-slot=table-container]]:contain-inline-size',
    );
  });

  it('shows the visible columns with their labels and a row per record', async () => {
    await show();
    expect(texts('thead th')).toEqual(['Title', 'Quantity↑', 'Price', 'Status']);
    expect(all('tbody tr')).toHaveLength(3);
    expect(texts(`tbody tr td[data-column="${TITLE}"]`)).toEqual(['Item 1', 'Item 2', 'Item 3']);
    expect(texts(`tbody tr td[data-column="${STATUS}"]`)).toEqual(['Open', 'Closed', 'Open']);
    expect(lastRecords()).toEqual({
      typeId: TYPE,
      sort: [{ field: QTY, dir: 'asc' }],
      limit: 10,
    });
    expect(q(`th[data-column="${QTY}"]`)?.getAttribute('aria-sort')).toBe('ascending');
  });

  it('shows a choice as a badge, and no other value', async () => {
    await show();
    const badges = all('tbody [data-variant="secondary"]');
    expect(badges.map((b) => b.textContent)).toEqual(['Open', 'Closed', 'Open']);
    expect(badges.every((b) => b.closest('td')?.getAttribute('data-column') === STATUS)).toBe(true);
  });

  it('stands in a card, with a small head, and its buttons are high enough for a finger', async () => {
    await show();
    const card = q('[data-slot="list-card"]');
    expect(card?.className.split(' ')).toEqual(
      expect.arrayContaining(['rounded-lg', 'border', 'bg-card']),
    );
    expect(card?.querySelectorAll('table')).toHaveLength(1);
    // Capitals by the style alone: the text stays what a screen reader reads (the test above).
    for (const head of all('thead th')) {
      expect(head.className.split(' ')).toEqual(
        expect.arrayContaining(['uppercase', 'text-xs', 'font-bold', 'text-muted-foreground']),
      );
    }
    // On a phone the button that sorts by a column fills its head: 36 px.
    const sorts = all('thead th button');
    expect(sorts.length).toBeGreaterThan(0);
    for (const sort of sorts) expect(sort.className.split(' ')).toContain('max-sm:min-h-9');
    for (const name of ['Filter', 'New record', 'Load more']) {
      expect(button(name)?.dataset.size, name).toBe('default');
      expect(button(name)?.className, name).toContain('max-md:min-h-[2.75rem]');
    }
    // The card cuts what stands out of it: the line of the focus lies inside the row.
    expect(q('tbody tr')?.className).toContain('-outline-offset-2');
  });

  it('asks without a stored sort on a field the type does not have', async () => {
    // `created_at` is no field (the system field is `createdAt`) and `secret` is hidden from the
    // user: the record store would refuse either.
    await show({
      ...settings,
      sort: [
        { field: 'created_at', dir: 'desc' },
        { field: SECRET, dir: 'asc' },
        { field: QTY, dir: 'desc' },
      ],
    });
    expect(lastRecords()?.sort).toEqual([{ field: QTY, dir: 'desc' }]);
    expect(all('tbody tr')).toHaveLength(3);
  });

  it('sorts on the server by a click on a column header', async () => {
    await show();
    await click(q(`th[data-column="${QTY}"] button`));
    expect(lastRecords()?.sort).toEqual([{ field: QTY, dir: 'desc' }]);
    expect(q(`th[data-column="${QTY}"]`)?.getAttribute('aria-sort')).toBe('descending');
    await click(q(`th[data-column="${TITLE}"] button`));
    expect(lastRecords()?.sort).toEqual([{ field: TITLE, dir: 'asc' }]);
    expect(q(`th[data-column="${QTY}"]`)?.getAttribute('aria-sort')).toBeNull();
  });

  it('loads the next page with load more and hides it on the last page', async () => {
    await show();
    await click(button('Load more'));
    expect(rt.loadMore).toHaveBeenCalledTimes(1);
    rt.state.hasMore = false;
    rt.state.rows = [1, 2, 3, 4, 5].map(row);
    await show({ ...settings, pageSize: 11 });
    expect(button('Load more')).toBeUndefined();
    expect(all('tbody tr')).toHaveLength(5);
  });

  it('closes the table with the totals computed on the server', async () => {
    await show();
    expect(rt.totals.at(-1)).toEqual({
      typeId: TYPE,
      measures: [{ fn: 'count' }, { fn: 'sum', field: QTY }, { fn: 'sum', field: PRICE }],
    });
    const cell = (f: string) => q(`tfoot td[data-column="${f}"]`)?.textContent;
    expect(cell(TITLE)).toBe('30');
    expect(cell(QTY)).toBe('465');
    expect(cell(PRICE)).toBe('€46,500.00');
    expect(cell(STATUS)).toBe('Total');
  });

  it('has no totals row when no column has a total', async () => {
    await show({ ...settings, columns: [{ field: TITLE }, { field: QTY }] });
    expect(q('tfoot')).toBeNull();
    expect(rt.totals).toHaveLength(0);
  });

  it('emits rowClick with the id, version and values of the row, by click and by Enter', async () => {
    await show();
    await click(all('tbody tr')[1]);
    expect(emit).toHaveBeenCalledWith('rowClick', {
      id: row(2).id,
      version: 3,
      [TITLE]: 'Item 2',
      [QTY]: 2,
      [STATUS]: 'closed',
    });
    emit.mockClear();
    const first = all('tbody tr')[0] as HTMLElement;
    first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(emit).toHaveBeenCalledWith('rowClick', expect.objectContaining({ id: row(1).id }));
  });

  it('emits create from the toolbar when the user may create records of the type', async () => {
    await show();
    await click(button('New record'));
    expect(emit).toHaveBeenCalledWith('create');
    view.unmount();
    view = mount();
    rt = listRuntime({ type: itemType(false) });
    await show(settings, rt);
    expect(button('New record')).toBeUndefined();
  });

  describe('"New record" on a page in the shell', () => {
    const phoneWidth = 390;
    const wide = window.innerWidth;
    const setWidth = (value: number) =>
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value });
    afterEach(() => setWidth(wide));

    async function showPage(blocks: ReactNode, count: number) {
      await view.render(
        <AppShell
          nav={[]}
          user={{ name: 'Sam Lee' }}
          toggleLabel="Toggle"
          sidebarTitle="Sidebar"
          sidebarDescription="Sidebar"
          closeLabel="Close"
        >
          <BlockRuntimeContext.Provider value={rt.runtime}>
            <PageHeader title="Items" />
            {blocks}
          </BlockRuntimeContext.Provider>
        </AppShell>,
      );
      for (let i = 0; i < 100 && all('[data-slot="list-block"]').length < count; i++) {
        await wait(10);
      }
    }
    const list = (id: string, more: Record<string, unknown> = {}) => (
      <BlockBoundary
        key={id}
        registry={registry}
        node={{ ...node({ ...settings, ...more }), id }}
        emit={(event, payload) => emit(`${id} ${event}`, payload)}
      />
    );
    /** The slot around each "New record", in the order of the document. */
    const places = () =>
      all('button')
        .filter((b) => b.textContent === 'New record')
        .map((b) => b.parentElement?.getAttribute('data-slot'));

    it('stands in the title row with one list, and in each toolbar with several', async () => {
      await showPage([list('a', { userFilter: false })], 1);
      expect(places()).toEqual(['page-actions-main']);
      // Nothing is left in the toolbar, so it takes no space.
      const toolbar = q('[data-slot="list-toolbar"]');
      expect(toolbar?.childNodes).toHaveLength(0);
      expect(toolbar?.className).toContain('empty:hidden');
      await click(button('New record'));
      expect(emit).toHaveBeenCalledWith('a create', undefined);

      await showPage([list('a'), list('b')], 2);
      expect(places()).toEqual(['list-toolbar', 'list-toolbar']);
      emit.mockClear();
      await click(all('button').filter((b) => b.textContent === 'New record')[1]);
      expect(emit).toHaveBeenCalledWith('b create', undefined);
    });

    it('stands in the bar at the bottom on a phone', async () => {
      setWidth(phoneWidth);
      await showPage([list('a')], 1);
      expect(places()).toEqual(['page-actions-bar']);
      await click(button('New record'));
      expect(emit).toHaveBeenCalledWith('a create', undefined);
    });
  });

  it('filters on the server with the expression the filter editor builds', async () => {
    const pageItem = {
      v: 1,
      root: { op: 'empty', arg: { var: 'page.item' } },
    };
    await show({ ...settings, filter: pageItem });
    expect(lastRecords()?.filter).toEqual(pageItem);
    await click(button('Filter'));
    await click(button('Add condition'));
    await setValue(q('.rule-fields'), QTY);
    await setValue(q('.rule-operators'), 'gt');
    await setValue(q('.rule-value'), '25');
    await wait(FILTER_DELAY_MS + 50);
    const expected = {
      v: 1,
      root: {
        op: 'and',
        args: [pageItem.root, { op: 'gt', left: { field: QTY }, right: { value: 25 } }],
      },
    };
    expect(lastRecords()?.filter).toEqual(expected);
    expect(rt.totals.at(-1)?.filter).toEqual(expected);
    // Only the fields the user sees are offered.
    const offered = all('.rule-fields option').map((o) => (o as HTMLOptionElement).value);
    expect(offered).toEqual([TITLE, QTY, PRICE, STATUS]);
    await click(button('Clear filter'));
    await wait(FILTER_DELAY_MS + 50);
    expect(lastRecords()?.filter).toEqual(pageItem);
  });

  it('hides the filter editor when users may not filter', async () => {
    await show({ ...settings, userFilter: false });
    expect(button('Filter')).toBeUndefined();
  });

  it('says so when there is nothing, when loading fails and when the type is not visible', async () => {
    rt.state.rows = [];
    rt.state.hasMore = false;
    await show();
    expect(q('[data-slot="list-empty"]')?.textContent).toBe('No records match.');
    rt.state.status = 'error';
    await show({ ...settings, pageSize: 12 });
    expect(q('[role="alert"]')?.textContent).toBe('The records could not be loaded.');
    await show({ ...settings, typeId: '0190a2c4-0000-7000-8000-0000000000c1' });
    expect(q('[data-slot="list-block"]')?.textContent).toBe('This list is not available.');
  });
});
