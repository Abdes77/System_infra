// The block `module_panels` (TIP14S02): one tab per panel a person is given, nothing of a panel
// loaded before its tab is opened, a failing panel kept inside its tab, and the class of a unit,
// which may be known later than the first render.
import type { BlockNode, ResolvedRecordType } from '@erp/config';
import { ThemeProvider } from '@erp/ui';
import { act, type ReactNode, StrictMode, useEffect, useSyncExternalStore } from 'react';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from 'vitest';
import {
  BlockBoundary,
  BlockRuntimeContext,
  createRegistry,
  loadBlock,
  PANEL_PLACES,
  type PanelClass,
  type PanelRecord,
  type RecordPanel,
  recordPanels,
  registerRecordPanel,
  ShowOnlyContext,
  setPanelClassReader,
} from '../src';
import { arrange } from '../src/blocks/module_panels/arrange.ts';
import { CLASS_WAIT_MS } from '../src/blocks/module_panels/Component.tsx';
import { modulePanelsBlock } from '../src/blocks/module_panels/definition.ts';
import { modulePanelsSettings } from '../src/blocks/module_panels/settings.ts';
import { fakeRuntime, type Mounted, mount } from './contract/helpers.tsx';

const TYPE = '0190a2c4-0000-7000-8000-000000000001';
const REC_A = '0190a2c4-0000-7000-8000-0000000000a1';
const REC_B = '0190a2c4-0000-7000-8000-0000000000b2';
const YES = { allow: true } as const;
const recordTypes = [
  {
    id: TYPE,
    key: 'x_item',
    fields: [],
    access: { read: YES, create: YES, update: YES, delete: YES },
  },
] as unknown as ResolvedRecordType[];

// ---------- the test's own panels and class reader ----------

const taken: (() => void)[] = [];
type Loader = RecordPanel['Component'];
/** The keys of the panels whose component was mounted, one entry per mount. */
let mounts: string[] = [];

/** Registers a panel whose component shows its key and its record; answers its watched loader. */
function panel(key: string, over: Partial<RecordPanel> = {}, load?: Loader) {
  const loader = vi.fn<Loader>(
    load ??
      (async () => ({
        default: function Shown({ typeId, recordId }: PanelRecord) {
          useEffect(() => {
            mounts.push(key);
          }, []);
          return (
            <p data-testid={key}>{`${key} ${typeId === TYPE ? 'own' : 'other'} ${recordId}`}</p>
          );
        },
      })),
  );
  taken.push(
    registerRecordPanel({
      on: 'customer',
      key,
      feature: 'core',
      labelKey: 'records:module_panels.settings.panel',
      order: 10,
      Component: loader,
      ...over,
    }),
  );
  return loader;
}
/** A panel on `unit` that wants something to store. */
const classPanel = (key: string, order: number) =>
  panel(key, { on: 'unit', order, needs: { class: { storable: true } } });

const STORABLE: PanelClass = { storable: true, measure: null };
let classes: Record<string, PanelClass | null | undefined> = {};
const listeners = new Set<() => void>();
const subscribe = (heard: () => void) => {
  listeners.add(heard);
  return () => listeners.delete(heard);
};
/** Sets a reader that answers from `classes`; call it before the first render. */
function withReader(first: typeof classes = {}) {
  classes = first;
  setPanelClassReader(function useClass({ recordId }) {
    return useSyncExternalStore(subscribe, () => classes[recordId]);
  });
}
const answer = (recordId: string, known: PanelClass | null) =>
  act(async () => {
    classes = { ...classes, [recordId]: known };
    for (const heard of listeners) heard();
  });

// ---------- drawing ----------

const views: Mounted[] = [];
let errors: MockInstance<typeof console.error>;
beforeAll(async () => {
  await loadBlock(modulePanelsBlock);
});
beforeEach(() => {
  mounts = [];
  window.history.replaceState(null, '', '/p/1');
  errors = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  for (const view of views.splice(0)) view.unmount();
  for (const away of taken.splice(0)) away();
  setPanelClassReader(null);
  for (const on of PANEL_PLACES) expect(recordPanels(on)).toEqual([]);
  vi.restoreAllMocks();
});

const address = (query: string) => window.history.replaceState(null, '', `/p/1${query}`);

const node = (settings: Record<string, unknown> = {}): BlockNode =>
  ({
    id: '0190a2c4-0000-7000-8000-00000000000a',
    type: 'module_panels',
    v: 1,
    settings: { on: 'customer', typeId: TYPE, recordId: { var: 'page.item' }, ...settings },
  }) as BlockNode;

/** One block on a page whose parameter `item` names the record. */
function block(
  settings: Record<string, unknown> = {},
  item: string | null = REC_A,
  def = modulePanelsBlock,
): ReactNode {
  const registry = createRegistry();
  registry.register(def);
  const scope = {
    pageId: 'p1',
    scope: { user: { id: 'u1' }, now: '2030-01-01T00:00:00.000Z', page: { item }, vars: {} },
    recordTypes,
    setVariable: () => {},
  };
  return (
    <BlockRuntimeContext.Provider value={{ ...fakeRuntime(['core']), usePageScope: () => scope }}>
      <BlockBoundary registry={registry} node={node(settings)} />
    </BlockRuntimeContext.Provider>
  );
}

const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });
async function draw(what: ReactNode, view = mount()) {
  if (!views.includes(view)) views.push(view);
  const render = view.render(<StrictMode>{what}</StrictMode>);
  if (vi.isFakeTimers()) {
    let drawn = false;
    render.finally(() => {
      drawn = true;
    });
    // Each round of `mount` waits for a timer; a few of the 3,000 ms pass here.
    while (!drawn) await vi.advanceTimersByTimeAsync(1);
  }
  await render;
  await settle();
  return view;
}
const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

const tabsOf = (host: ParentNode) =>
  [...host.querySelectorAll('[role="tab"]')].map((t) => t.getAttribute('data-tab-id'));
const activeOf = (host: ParentNode) =>
  host.querySelector('[role="tab"][aria-selected="true"]')?.getAttribute('data-tab-id') ?? null;
const openOf = (host: ParentNode) =>
  [...host.querySelectorAll('[data-panel]')].map((p) => p.getAttribute('data-panel'));
const tab = (host: ParentNode, key: string) =>
  host.querySelector(`[data-tab-id="${key}"]`) as HTMLElement;
const tabPanel = (host: ParentNode) => host.querySelector('[role="tabpanel"]') as HTMLElement;
const isLoading = (host: ParentNode) =>
  host.querySelector('[data-slot="panel-loading"][aria-busy="true"]') !== null;

/** Radix opens a tab on `mousedown`, not on `click`. */
async function open(host: ParentNode, key: string) {
  await act(async () => {
    tab(host, key).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
  });
  await settle();
}
async function press(key: string) {
  await act(async () => {
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    // The roving focus moves in a timer of its own.
    if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(1);
    else await new Promise((r) => setTimeout(r, 1));
  });
  await settle();
}
async function retry(host: ParentNode) {
  await act(async () => {
    (host.querySelector('[data-slot="panel-failed"] button') as HTMLButtonElement).click();
  });
  await settle();
}
const logged = () => errors.mock.calls.map((c) => c.map(String).join(' ')).join('\n');

describe('the room around the block', () => {
  it('is that of the slot it stands in: the block has no margin of its own', async () => {
    panel('one');
    const { host } = await draw(block());
    const own = host.querySelector('[data-slot="module-panels-block"]');
    expect([...(own?.classList ?? [])]).toEqual(['min-w-0']);
  });
});

describe('the settings', () => {
  it('take the eleven places, a record, and up to 60 keys, also of a panel nobody has', () => {
    const base = { on: 'unit', typeId: TYPE, recordId: { value: REC_A } };
    for (const on of PANEL_PLACES) {
      expect(modulePanelsSettings.safeParse({ ...base, on }).success).toBe(true);
    }
    expect(modulePanelsSettings.parse({ ...base, order: ['gone'], hidden: ['lost'] })).toEqual({
      ...base,
      order: ['gone'],
      hidden: ['lost'],
    });
    const many = Array.from({ length: 61 }, (_, i) => `k${i}`);
    for (const bad of [{ on: 'boat' }, { typeId: 'x' }, { order: many }, { hidden: many }]) {
      expect(modulePanelsSettings.safeParse({ ...base, ...bad }).success).toBe(false);
    }
  });

  it('arrange: `order` first, the others as registered, `hidden` wins, unknown keys do nothing', () => {
    const all = ['a', 'b', 'c', 'd'].map((key) => ({ key }) as RecordPanel);
    const keys = (order?: string[], hidden?: string[]) =>
      arrange(all, { order, hidden }).map((p) => p.key);
    expect(keys()).toEqual(['a', 'b', 'c', 'd']);
    expect(keys(['c', 'gone', 'a', 'c'])).toEqual(['c', 'a', 'b', 'd']);
    expect(keys(['c', 'a'], ['c', 'lost'])).toEqual(['a', 'b', 'd']);
    expect(keys(undefined, ['a', 'b', 'c', 'd'])).toEqual([]);
  });
});

describe('what is loaded', () => {
  it('loads only the open panel, never on hover, and each panel once', async () => {
    const one = panel('one');
    const two = panel('two', { order: 20 });
    const three = panel('three', { order: 30 });
    const { host } = await draw(block());
    expect(tabsOf(host)).toEqual(['one', 'two', 'three']);
    expect(host.querySelector('[data-slot="module-panels-block"]')).not.toBeNull();
    expect(host.querySelector('[role="tablist"]')?.getAttribute('aria-label')).toBe(
      'Parts of this record',
    );
    expect(openOf(host)).toEqual(['one']);
    expect(tabPanel(host).textContent).toBe(`one own ${REC_A}`);
    await act(async () => {
      for (const type of ['pointerover', 'pointerenter', 'mouseover', 'mouseenter', 'mousemove']) {
        tab(host, 'two').dispatchEvent(new MouseEvent(type, { bubbles: true }));
      }
    });
    await settle();
    expect(one).toHaveBeenCalledTimes(1);
    expect(two).toHaveBeenCalledTimes(0);
    expect(three).toHaveBeenCalledTimes(0);

    await open(host, 'two');
    expect(openOf(host)).toEqual(['two']);
    expect(host.querySelector('[data-testid="one"]')).toBeNull();
    await open(host, 'one');
    expect(openOf(host)).toEqual(['one']);
    await open(host, 'two');
    expect(tabPanel(host).textContent).toBe(`two own ${REC_A}`);
    expect([one, two, three].map((l) => l.mock.calls.length)).toEqual([1, 1, 0]);
  });

  it('shows the loading state, with words, until the component is there', async () => {
    let arrive: (m: Awaited<ReturnType<Loader>>) => void = () => {};
    panel('slow', {}, () => new Promise((r) => (arrive = r)));
    const { host } = await draw(block());
    expect(isLoading(tabPanel(host))).toBe(true);
    expect(tabPanel(host).textContent).toBe('Loading…');
    await act(async () => arrive({ default: () => <p>here</p> }));
    await settle();
    expect(isLoading(host)).toBe(false);
    expect(tabPanel(host).textContent).toBe('here');
  });

  it('is absent without a panel, and its own component is not loaded', async () => {
    const component = vi.fn(modulePanelsBlock.component);
    const def = { ...modulePanelsBlock, component };
    const loaders = [
      panel('hidden'),
      panel('off', { feature: 'records.pdf' }),
      panel('needy', { needs: { fields: ['x_secret'] } }),
      panel('elsewhere', { on: 'sale' }),
    ];
    const { host } = await draw(block({ hidden: ['hidden'] }, REC_A, def));
    expect(host.innerHTML).toBe('');
    expect(component).toHaveBeenCalledTimes(0);
    for (const loader of loaders) expect(loader).toHaveBeenCalledTimes(0);
  });

  it('keeps the tab and the tab panel of an allowed panel that draws nothing', async () => {
    const empty = panel('empty', {}, async () => ({ default: () => null }));
    panel('other', { order: 20 });
    const { host } = await draw(block());
    expect(empty).toHaveBeenCalledTimes(1);
    expect(tabsOf(host)).toEqual(['empty', 'other']);
    expect(activeOf(host)).toBe('empty');
    expect(openOf(host)).toEqual(['empty']);
    expect(isLoading(host)).toBe(false);
    expect(tabPanel(host).innerHTML).toBe('');
  });

  it('draws nothing without a record', async () => {
    const one = panel('one');
    for (const item of [null, 'no id']) {
      const { host } = await draw(block({}, item));
      expect(host.innerHTML).toBe('');
    }
    expect(one).toHaveBeenCalledTimes(0);
  });

  it('follows `order` and `hidden`, and passes over keys nobody has', async () => {
    for (const [i, key] of ['a', 'b', 'c', 'd'].entries()) panel(key, { order: i });
    const { host } = await draw(block({ order: ['c', 'gone', 'b'], hidden: ['b', 'lost'] }));
    expect(tabsOf(host)).toEqual(['c', 'a', 'd']);
    expect(activeOf(host)).toBe('c');
  });
});

describe('which tab is open', () => {
  it('reads `panel.<on>`, writes it for a person only, and falls back to the first', async () => {
    panel('one');
    panel('two', { order: 20 });
    address('?panel.customer=two&item=7#here');
    const { host } = await draw(block());
    expect(activeOf(host)).toBe('two');
    await open(host, 'one');
    expect(window.location.search).toBe('?panel.customer=one&item=7');
    expect(window.location.hash).toBe('#here');

    address('?panel.customer=nobody');
    const second = await draw(block());
    expect(activeOf(second.host)).toBe('one');
    // The tab that opened by itself is not written.
    expect(window.location.search).toBe('?panel.customer=nobody');
  });

  it('keeps a tab of its own for a page and for a drawer over it', async () => {
    for (const on of ['customer', 'person'] as const) {
      panel('one', { on });
      panel('two', { on, order: 20 });
    }
    address('?panel.person=two');
    const both = (
      <>
        <div data-testid="page">{block()}</div>
        <div data-testid="drawer">{block({ on: 'person' })}</div>
      </>
    );
    const { host } = await draw(both);
    const page = host.querySelector('[data-testid="page"]') as HTMLElement;
    const drawer = host.querySelector('[data-testid="drawer"]') as HTMLElement;
    expect([activeOf(page), activeOf(drawer)]).toEqual(['one', 'two']);
    await open(page, 'two');
    await open(drawer, 'one');
    expect([activeOf(page), activeOf(drawer)]).toEqual(['two', 'one']);
    const query = new URLSearchParams(window.location.search);
    expect([query.get('panel.customer'), query.get('panel.person')]).toEqual(['two', 'one']);
  });

  it('neither reads nor writes the address on a surface that only shows', async () => {
    panel('one');
    panel('two', { order: 20 });
    panel('three', { order: 30 });
    address('?panel.customer=two');
    const { host } = await draw(
      <ShowOnlyContext.Provider value>{block()}</ShowOnlyContext.Provider>,
    );
    expect(activeOf(host)).toBe('one');
    await open(host, 'three');
    expect(activeOf(host)).toBe('three');
    expect(window.location.search).toBe('?panel.customer=two');
  });

  describe('another place while the block stays mounted', () => {
    const shows = (text: string) => async () => ({ default: () => <p>{text}</p> });
    beforeEach(() => {
      for (const on of ['customer', 'person'] as const) {
        panel('info', { on }, shows(`info of a ${on}`));
        panel('more', { on, order: 20 }, shows(`more of a ${on}`));
      }
    });

    it('draws the panel of the new place where both have the same key', async () => {
      const view = await draw(block());
      expect(tabPanel(view.host).textContent).toBe('info of a customer');
      await draw(block({ on: 'person' }), view);
      expect(tabPanel(view.host).textContent).toBe('info of a person');
      await draw(block(), view);
      expect(tabPanel(view.host).textContent).toBe('info of a customer');
    });

    it('opens the tab the address names for the new place, not the one of the old', async () => {
      address('?panel.customer=more');
      const view = await draw(block());
      expect(activeOf(view.host)).toBe('more');
      await draw(block({ on: 'person' }), view);
      expect(activeOf(view.host)).toBe('info');
      expect(window.location.search).toBe('?panel.customer=more');
      await draw(block(), view);
      expect(activeOf(view.host)).toBe('more');
    });
  });

  it('keeps the open tab for another record and mounts its panel anew', async () => {
    panel('one');
    const two = panel('two', { order: 20 });
    const view = await draw(block());
    await open(view.host, 'two');
    mounts = [];
    await draw(block({}, REC_B), view);
    expect(activeOf(view.host)).toBe('two');
    expect(tabPanel(view.host).textContent).toBe(`two own ${REC_B}`);
    expect(mounts).toContain('two');
    expect(two).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['ltr', 'ArrowRight', 'ArrowLeft'],
    ['rtl', 'ArrowLeft', 'ArrowRight'],
  ] as const)('moves with the keys in %s', async (dir, forward, back) => {
    for (const [i, key] of ['a', 'b', 'c'].entries()) panel(key, { order: i });
    const root = document.createElement('div');
    const { host } = await draw(
      <ThemeProvider lang="en" dir={dir} root={root}>
        {block()}
      </ThemeProvider>,
    );
    await act(async () => tab(host, 'a').focus());
    const seen: (string | null)[] = [];
    for (const key of [forward, forward, forward, back, 'Home', 'End', back]) {
      await press(key);
      expect(document.activeElement).toBe(tab(host, activeOf(host) as string));
      seen.push(activeOf(host));
    }
    expect(seen).toEqual(['b', 'c', 'a', 'c', 'a', 'c', 'b']);
    expect(tab(host, 'b').tabIndex).toBe(0);
    expect(tab(host, 'a').tabIndex).toBe(-1);
  });

  it('brings the open tab into view by moving its row only', async () => {
    for (const [i, key] of ['a', 'b'].entries()) panel(key, { order: i });
    const { host } = await draw(block());
    const row = host.querySelector('[data-slot="module-panels-row"]') as HTMLElement;
    const into = vi.spyOn(Element.prototype, 'scrollIntoView');
    const at = (el: HTMLElement, left: number, right: number) => {
      el.getBoundingClientRect = () => ({ left, right }) as DOMRect;
    };
    at(row, 0, 100);
    at(tab(host, 'b'), 150, 230);
    at(tab(host, 'a'), -40, 40);
    await open(host, 'b');
    expect(row.scrollLeft).toBe(130);
    await open(host, 'a');
    expect(row.scrollLeft).toBe(90);
    expect(into).not.toHaveBeenCalled();
  });
});

describe('a panel that fails', () => {
  const failing = { order: 20 };
  const shows = () => ({ default: () => <p>works</p> });

  /** Opens the failing tab beside a good one, tries again, and looks at all that must hold. */
  async function failsThenWorks(host: HTMLElement) {
    await open(host, 'bad');
    expect(openOf(host)).toEqual(['bad']);
    expect(tabPanel(host).querySelector('[role="alert"]')?.textContent).toBe(
      'This part could not be shown.',
    );
    expect(host.querySelector('[data-slot="block-placeholder"]')).toBeNull();
    await open(host, 'good');
    expect(tabPanel(host).textContent).toBe(`good own ${REC_A}`);
    expect(host.querySelector('[role="alert"]')).toBeNull();
  }

  it('a failed chunk: logged, kept in its tab, loaded again by "Try again"', async () => {
    let broken = true;
    panel('good');
    const bad = panel('bad', failing, async () => {
      if (broken) throw new Error('chunk is gone');
      return shows();
    });
    const { host } = await draw(block());
    await failsThenWorks(host);
    expect(logged()).toContain('panel "bad" on "customer": its component could not be loaded');
    // Coming back tries again by itself, and fails again.
    await open(host, 'bad');
    expect(bad).toHaveBeenCalledTimes(2);
    expect(tabPanel(host).querySelector('[role="alert"]')).not.toBeNull();
    broken = false;
    await retry(host);
    expect(bad).toHaveBeenCalledTimes(3);
    expect(tabPanel(host).textContent).toBe('works');
    expect(document.activeElement).toBe(tabPanel(host));
    expect(logged()).not.toContain(REC_A);
  });

  it.each<[string, unknown]>([
    ['no default', { Overview: () => null }],
    ['nothing', undefined],
    ['a text as default', { default: 'Overview' }],
    ['null as default', { default: null }],
    ['an element as default', { default: <p>drawn already</p> }],
  ])('a load that answers %s says how a panel is registered', async (_name, answered) => {
    let module = answered;
    panel('good');
    panel('bad', failing, async () => module as never);
    const { host } = await draw(block());
    await failsThenWorks(host);
    expect(logged()).toContain('panel "bad" on "customer"');
    expect(logged()).toContain(
      'must be a loader whose module has the component as its default export',
    );
    await open(host, 'bad');
    module = shows();
    await retry(host);
    expect(tabPanel(host).textContent).toBe('works');
    expect(document.activeElement).toBe(tabPanel(host));
  });

  it('an error while drawing: caught in its tab, our log without the message', async () => {
    let broken = true;
    panel('good');
    const bad = panel('bad', failing, async () => ({
      default: ({ recordId }: PanelRecord) => {
        if (broken) throw new TypeError(`value of ${recordId}`);
        return <p>works</p>;
      },
    }));
    const { host } = await draw(block());
    await failsThenWorks(host);
    const own = errors.mock.calls.filter((c) => String(c[0]).startsWith('panel "'));
    expect(own.length).toBeGreaterThan(0);
    expect(own[0]?.[0]).toBe('panel "bad" on "customer" failed while drawn: TypeError');
    expect(JSON.stringify(own)).not.toContain(REC_A);
    await open(host, 'bad');
    broken = false;
    await retry(host);
    expect(tabPanel(host).textContent).toBe('works');
    expect(document.activeElement).toBe(tabPanel(host));
    expect(bad).toHaveBeenCalledTimes(1);
  });

  it('a panel that waits for something of its own leaves the strip standing', async () => {
    const never = new Promise<never>(() => {});
    panel('good');
    panel('bad', failing, async () => ({
      default: () => {
        throw never;
      },
    }));
    const { host } = await draw(block());
    await open(host, 'bad');
    expect(tabsOf(host)).toEqual(['good', 'bad']);
    expect(isLoading(tabPanel(host))).toBe(true);
  });

  it('the tab panel can take the focus and shows it', async () => {
    panel('good');
    const { host } = await draw(block());
    expect(tabPanel(host).tabIndex).toBe(0);
    await act(async () => tabPanel(host).focus());
    expect(document.activeElement).toBe(tabPanel(host));
    expect(tabPanel(host).className).toMatch(/(^| )focus-visible:ring-/);
  });
});

describe('panels that need the class of the unit', () => {
  const unit = { on: 'unit' };
  const plain = (key: string, order: number) => panel(key, { on: 'unit', order });

  it('no reader: a page with only such panels is empty', async () => {
    const stock = classPanel('stock', 10);
    const component = vi.fn(modulePanelsBlock.component);
    const { host } = await draw(block(unit, REC_A, { ...modulePanelsBlock, component }));
    expect(host.innerHTML).toBe('');
    expect(component).toHaveBeenCalledTimes(0);
    expect(stock).toHaveBeenCalledTimes(0);
  });

  it.each(['', '?panel.unit=stock'])(
    'no reader: a plain panel opens at once (address "%s")',
    async (query) => {
      const stock = classPanel('stock', 10);
      const info = plain('info', 20);
      address(query);
      const { host } = await draw(block(unit));
      expect(tabsOf(host)).toEqual(['info']);
      expect(tabPanel(host).textContent).toBe(`info own ${REC_A}`);
      expect(info).toHaveBeenCalledTimes(1);
      expect(stock).toHaveBeenCalledTimes(0);
    },
  );

  it('not known, then met: the open tab stays, also when the new one comes before it', async () => {
    withReader();
    const stock = classPanel('stock', 10);
    plain('info', 20);
    plain('more', 30);
    const { host } = await draw(block(unit));
    expect(tabsOf(host)).toEqual(['info', 'more']);
    expect(activeOf(host)).toBe('info');
    mounts = [];
    await answer(REC_A, STORABLE);
    expect(tabsOf(host)).toEqual(['stock', 'info', 'more']);
    expect(activeOf(host)).toBe('info');
    expect(mounts).toEqual([]);
    expect(stock).toHaveBeenCalledTimes(0);
    expect(window.location.search).toBe('');
  });

  it('named by the address: nothing else is loaded until the class is known', async () => {
    withReader();
    const stock = classPanel('stock', 30);
    const info = plain('info', 20);
    address('?panel.unit=stock');
    const { host } = await draw(block(unit));
    expect(tabsOf(host)).toEqual(['info']);
    expect(activeOf(host)).toBeNull();
    expect(isLoading(host)).toBe(true);
    expect(openOf(host)).toEqual([]);
    await answer(REC_A, STORABLE);
    await settle();
    expect(activeOf(host)).toBe('stock');
    expect(tabPanel(host).textContent).toBe(`stock own ${REC_A}`);
    expect(stock).toHaveBeenCalledTimes(1);
    expect(info).toHaveBeenCalledTimes(0);
  });

  it.each<[string, PanelClass | null]>([
    ['none', null],
    ['not what the panel needs', { storable: false, measure: 'piece' }],
  ])('the class is %s: the panel is absent and the first one opens', async (_name, known) => {
    withReader();
    const stock = classPanel('stock', 10);
    plain('info', 20);
    address('?panel.unit=stock');
    const { host } = await draw(block(unit));
    expect(isLoading(host)).toBe(true);
    await answer(REC_A, known);
    await settle();
    expect(tabsOf(host)).toEqual(['info']);
    expect(tabPanel(host).textContent).toBe(`info own ${REC_A}`);
    expect(stock).toHaveBeenCalledTimes(0);
  });

  it('not known for 3 seconds: the first panel opens, and stays when the answer comes', async () => {
    vi.useFakeTimers();
    withReader();
    const stock = classPanel('stock', 10);
    const info = plain('info', 20);
    address('?panel.unit=stock');
    const { host } = await draw(block(unit));
    await pass(CLASS_WAIT_MS - 100);
    expect(isLoading(host)).toBe(true);
    expect(info).toHaveBeenCalledTimes(0);
    await pass(100);
    await settle();
    expect(CLASS_WAIT_MS).toBe(3_000);
    expect(tabPanel(host).textContent).toBe(`info own ${REC_A}`);
    await answer(REC_A, STORABLE);
    expect(tabsOf(host)).toEqual(['stock', 'info']);
    expect(activeOf(host)).toBe('info');
    expect(stock).toHaveBeenCalledTimes(0);
  });

  it('only such panels, one named by the address: empty until the class is met', async () => {
    withReader();
    const stock = classPanel('stock', 10);
    classPanel('places', 20);
    address('?panel.unit=places');
    const { host } = await draw(block(unit));
    expect(host.innerHTML).toBe('');
    await answer(REC_A, STORABLE);
    await settle();
    expect(tabsOf(host)).toEqual(['stock', 'places']);
    expect(activeOf(host)).toBe('places');
    expect(stock).toHaveBeenCalledTimes(0);
  });

  it('another record: the tab stays, and its class gets 3 seconds of its own', async () => {
    vi.useFakeTimers();
    withReader({ [REC_A]: STORABLE });
    const stock = classPanel('stock', 10);
    const info = plain('info', 20);
    const view = await draw(block(unit));
    const { host } = view;
    expect(activeOf(host)).toBe('stock');
    await pass(CLASS_WAIT_MS * 2);
    await draw(block(unit, REC_B), view);
    expect(isLoading(host)).toBe(true);
    expect(activeOf(host)).toBeNull();
    await pass(CLASS_WAIT_MS - 100);
    expect(info).toHaveBeenCalledTimes(0);
    mounts = [];
    await answer(REC_B, STORABLE);
    await settle();
    expect(activeOf(host)).toBe('stock');
    expect(tabPanel(host).textContent).toBe(`stock own ${REC_B}`);
    expect(mounts).toContain('stock');
    expect(stock).toHaveBeenCalledTimes(1);

    // A third record whose class stays unknown: its own wait runs out, not one of before.
    await draw(block(unit, TYPE), view);
    await pass(CLASS_WAIT_MS - 100);
    expect(isLoading(host)).toBe(true);
    await pass(100);
    await settle();
    expect(tabPanel(host).textContent).toBe(`info own ${TYPE}`);
  });

  it('another record during the wait: the time already waited does not count', async () => {
    vi.useFakeTimers();
    withReader();
    classPanel('stock', 10);
    const info = plain('info', 20);
    address('?panel.unit=stock');
    const view = await draw(block(unit));
    await pass(CLASS_WAIT_MS - 1_000);
    await draw(block(unit, REC_B), view);
    await pass(CLASS_WAIT_MS - 1_000);
    expect(isLoading(view.host)).toBe(true);
    expect(info).toHaveBeenCalledTimes(0);
    await pass(1_000);
    await settle();
    expect(tabPanel(view.host).textContent).toBe(`info own ${REC_B}`);
  });

  it('focus on the strip during the wait opens nothing; Enter still chooses', async () => {
    withReader();
    classPanel('stock', 10);
    const info = plain('info', 20);
    const more = plain('more', 30);
    address('?panel.unit=stock');
    const { host } = await draw(block(unit));
    await act(async () => tab(host, 'info').focus());
    await press('ArrowRight');
    expect(document.activeElement).toBe(tab(host, 'more'));
    expect(activeOf(host)).toBeNull();
    expect(info).toHaveBeenCalledTimes(0);
    expect(more).toHaveBeenCalledTimes(0);
    expect(window.location.search).toBe('?panel.unit=stock');
    await press('Enter');
    expect(activeOf(host)).toBe('more');
    expect(more).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe('?panel.unit=more');
    await answer(REC_A, STORABLE);
    expect(activeOf(host)).toBe('more');
  });

  it('a tab focused during the wait: the open tab is the tab stop once the class is known', async () => {
    withReader();
    classPanel('stock', 10);
    const info = plain('info', 20);
    address('?panel.unit=stock');
    const { host } = await draw(block(unit));
    await act(async () => tab(host, 'info').focus());
    expect(tab(host, 'info').tabIndex).toBe(0);
    await answer(REC_A, STORABLE);
    await settle();
    expect(document.activeElement).toBe(tab(host, 'stock'));
    expect([tab(host, 'stock').tabIndex, tab(host, 'info').tabIndex]).toEqual([0, -1]);
    expect(openOf(host)).toEqual(['stock']);
    expect(info).toHaveBeenCalledTimes(0);
    expect(window.location.search).toBe('?panel.unit=stock');
  });

  it('a tab focused and left during the wait: no longer a tab stop, and no focus is taken', async () => {
    withReader();
    classPanel('stock', 10);
    const info = plain('info', 20);
    address('?panel.unit=stock');
    const { host } = await draw(
      <>
        <input data-testid="elsewhere" />
        {block(unit)}
      </>,
    );
    const elsewhere = host.querySelector('[data-testid="elsewhere"]') as HTMLElement;
    await act(async () => tab(host, 'info').focus());
    await act(async () => elsewhere.focus());
    await answer(REC_A, STORABLE);
    await settle();
    expect(document.activeElement).toBe(elsewhere);
    expect(tab(host, 'info').tabIndex).toBe(-1);
    // The list itself takes the next Tab, and hands it to the open tab.
    const list = host.querySelector('[role="tablist"]') as HTMLElement;
    expect(list.tabIndex).toBe(0);
    await act(async () => list.focus());
    expect(document.activeElement).toBe(tab(host, 'stock'));
    expect(tab(host, 'stock').tabIndex).toBe(0);
    expect(openOf(host)).toEqual(['stock']);
    expect(info).toHaveBeenCalledTimes(0);
    expect(window.location.search).toBe('?panel.unit=stock');
  });
});
