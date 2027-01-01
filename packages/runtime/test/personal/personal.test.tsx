// The user's own order and hiding as the runtime draws it (TUP1S07; docs/design/part-47.md section
// 6, Q47.110): the menu and a page on its three ways, what is read ahead, and what does not know the
// layer. How a layout is read is packages/config/test/personal-apply.test.ts.
import type { MeShell } from '@erp/api-contract';
import {
  type BlockDefinition,
  createRegistry,
  type PrintNode,
  registerStandardBlocks,
  useAction,
  useRecordOpener,
} from '@erp/blocks';
import type { BlockNode, PersonalLayout, PersonalOrder, ResolvedPage } from '@erp/config';
import type { NavItem } from '@erp/ui';
import { act, Suspense } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  itemType,
  PRICE,
  QTY,
  row,
  STATUS,
  TITLE,
  TYPE,
} from '../../../blocks/test/list/helpers.tsx';
import {
  AnswerScreen,
  createRuntimeQueryClient,
  loadPage,
  loadPersonalCode,
  menuOf,
  openablePages,
  PageView,
  type PersonalLayer,
  personalOf,
  RuntimeShell,
  useOpenPage,
  useRuntime,
} from '../../src/index.ts';
import { type Personal, usePersonal } from '../../src/personal/usePersonal.ts';
import { type FakeApi, fakeApi, meOf } from '../data/helpers.tsx';
import {
  button,
  click,
  config,
  h1,
  type MountedApp,
  mountApp,
  nav,
  node,
  page,
  settle,
  testRegistry,
} from '../render/helpers.tsx';

/** What `savePagePdf` hands to the renderer of the PDF. */
const printed: PrintNode[] = [];
vi.mock('../../src/print/pdf.tsx', () => ({
  renderPdf: async (root: PrintNode) => {
    printed.push(root);
    return new Blob(['%PDF-'], { type: 'application/pdf' });
  },
}));

let app: MountedApp | undefined;
// The code of the layer and of the standard blocks drawn here, so that a case waits for no import.
beforeAll(async () => {
  await loadPersonalCode();
  for (const type of ['list', 'detail', 'tabs', 'text']) await standard().get(type)?.component();
});
afterEach(async () => {
  await app?.unmount();
  app = undefined;
  printed.length = 0;
  vi.restoreAllMocks();
});

const entry = (order: string[], hidden: string[] = []): PersonalOrder => ({ order, hidden });
/** A layer with these layouts by target, and nothing of the user's own. */
const layer = (
  layouts: Record<string, PersonalLayout>,
  own: Partial<PersonalLayer> = {},
): PersonalLayer => ({ layouts, fields: [], pages: [], ...own });

const words = (id: string, text = id) => node('text', { text }, { id });
/** A page `id` with the texts `<id>-a`, `<id>-b` and `<id>-c` one under the other. */
const three = (id: string, title = id): ResolvedPage =>
  page(
    id,
    title,
    node(
      'stack',
      { testId: `stack-${id}` },
      { id: `${id}-root`, children: ['a', 'b', 'c'].map((n) => words(`${id}-${n}`)) },
    ),
  );
/** On the page `three(id)`: c first, b left out. */
const cThenA = (id: string) => ({
  [`${id}-root/children`]: entry([`${id}-c`, `${id}-a`], [`${id}-b`]),
});
const textsIn = (id: string) =>
  [...document.querySelectorAll(`[data-testid="stack-${id}"] > p`)].map((p) => p.textContent);
const idsOf = (root: BlockNode) => (root.children ?? []).map((child) => child.id);

describe('personalRoot', () => {
  it('root 1: without a layer, and for a page it says nothing of, it is the root of the page itself', async () => {
    let seen: Personal | undefined;
    const Look = () => {
      seen = usePersonal();
      return null;
    };
    const home = three('home');
    app = await mountApp(config([home], [nav('i', 'Home', 'home')]), '/p/home', {
      children: <Look />,
    });
    expect(seen?.personalRoot(home)).toBe(home.root);
    expect(seen?.personalMenu).toEqual({});
    expect(personalOf(layer({})).personalRoot(home)).toBe(home.root);
  });

  it('root 2: the blocks stand in the order of the user, without the hidden ones', () => {
    const home = three('home');
    const root = personalOf(layer({ home: cThenA('home') })).personalRoot(home);
    expect(idsOf(root)).toEqual(['home-c', 'home-a']);
    // The page of the configuration is as it was.
    expect(idsOf(home.root)).toEqual(['home-a', 'home-b', 'home-c']);
  });

  it('root 3: a second drawing gets the same object; another layer or page object its own', async () => {
    const home = three('home');
    const mine = layer({ home: cThenA('home') });
    const roots: unknown[] = [];
    const menus: unknown[] = [];
    const Look = () => {
      const { personalRoot, personalMenu } = usePersonal();
      roots.push(personalRoot(home));
      menus.push(personalMenu);
      return null;
    };
    app = await mountApp(config([home], [nav('i', 'Home', 'home')]), '/p/home', {
      personal: mine,
      // Drawn again with each address.
      children: <Look />,
    });
    await app.go('/p/home?again=1');
    await app.go('/p/home?again=2');
    expect(roots.length).toBeGreaterThan(2);
    expect(new Set(roots).size).toBe(1);
    expect(new Set(menus).size).toBe(1);
    expect(personalOf(mine).personalRoot(home)).toBe(roots[0]);
    const other = personalOf(
      layer({ home: { 'home-root/children': entry(['home-b', 'home-a']) } }),
    );
    expect(idsOf(other.personalRoot(home))).toEqual(['home-b', 'home-c', 'home-a']);
    expect(other.personalRoot(three('home'))).not.toBe(other.personalRoot(home));
  });

  it('root 4: the layout of another page, and one called as a member of every object, change nothing', () => {
    const [home, other] = [three('home'), three('other')];
    const { personalRoot } = personalOf(layer({ other: cThenA('home') }));
    expect(personalRoot(home)).toBe(home.root);
    expect(personalRoot(other)).toBe(other.root);
    const named = three('constructor');
    expect(personalRoot(named)).toBe(named.root);
  });

  it('root 5: an own field stands as a column where the user put it, by the type of the list', () => {
    const OWN = '0190a2c4-0000-7000-8000-0000000000e1';
    const list = node('list', { typeId: TYPE, columns: [{ field: TITLE }] }, { id: 'l' });
    const home = page('home', 'Home', list);
    const layouts = { home: { 'l#columns': entry([OWN, TITLE]) } };
    const columnsWith = (typeId: string) =>
      personalOf(layer(layouts, { fields: [{ id: OWN, typeId } as never] })).personalRoot(home)
        .settings.columns;
    expect(columnsWith(TYPE)).toEqual([{ field: OWN }, { field: TITLE }]);
    expect(columnsWith('another-type')).toEqual([{ field: TITLE }]);
  });

  // `RuntimeShared.ours` counts on it: an arrangement is drawn inside a page that ships with the app.
  it('root 6: a layer holds no action: whatever stands in it, an event does what the page says', () => {
    const OWN = '0190a2c4-0000-7000-8000-0000000000e1';
    const evil = { press: { do: 'openPage', pageId: 'evil' } };
    const press = { press: { do: 'openPage', pageId: 'home' } } as never;
    const home = page(
      'home',
      'Home',
      node(
        'stack',
        { testId: 's' },
        {
          id: 'top',
          children: [
            node('button', { label: 'Go' }, { id: 'go', on: press }),
            node('list', { typeId: TYPE, columns: [{ field: TITLE }] }, { id: 'l' }),
          ],
        },
      ),
    );
    const said = (order: string[]) => ({ ...entry(order), on: evil });
    const layouts = {
      home: {
        'top/children': said(['l', 'go']),
        'l#columns': said([OWN]),
        'go#on': said(['press']),
      },
    };
    const own = { fields: [{ id: OWN, typeId: TYPE, on: evil } as never] };
    const root = personalOf(layer({ ...layouts, on: evil } as never, own)).personalRoot(home);
    expect(idsOf(root)).toEqual(['l', 'go']);
    expect(root.children?.[1]?.on).toBe(press);
    expect(JSON.stringify(root)).toContain(OWN);
    expect(JSON.stringify(root)).not.toContain('evil');
  });
});

// ---------- the menu ----------

type Entry = MeShell['menu'][number];
const shellOf = (...menu: Entry[]): MeShell => ({
  user: [],
  settings: [],
  menu,
  numbers: [],
  ask: false,
});
const inbox: Entry = { key: 'inbox', labelKey: 'Inbox', to: '/inbox' };
/** The entry of a module that is not in the plan, whose page is `pageId`. */
const lockedOf = (pageId: string): Entry => ({
  key: 'calendar',
  labelKey: 'Calendar',
  to: '/module/calendar',
  locked: 'plan',
  pageId,
});
const lines = (items: readonly NavItem[], indent = ''): string[] =>
  items.flatMap((i) => [`${indent}${i.label}`, ...lines(i.children ?? [], `${indent}  `)]);
/** The menu's lines with this layout of it. */
const menuWith = (
  layout: PersonalLayout,
  shell?: MeShell,
  navigation = [
    nav('a', 'A', 'p-a'),
    nav('b', 'B', 'p-b'),
    nav('g', 'Group', undefined, [nav('g1', 'G1', 'p-1'), nav('g2', 'G2', 'p-2')]),
  ],
) =>
  lines(
    menuOf(navigation, shell, {
      lang: 'en',
      t: (key) => key,
      pathname: '/',
      ...personalOf(layer({ navigation: layout })).personalMenu,
    }).flatMap((group) => group.items),
  );

describe('personalMenu', () => {
  it('menu 1: the top level in the order of the user, an entry of a module among it', () => {
    expect(menuWith({}, shellOf(inbox))).toEqual(['A', 'B', 'Group', '  G1', '  G2', 'Inbox']);
    expect(menuWith({ root: entry(['b', 'inbox', 'g', 'a']) }, shellOf(inbox))).toEqual([
      'B',
      'Inbox',
      'Group',
      '  G1',
      '  G2',
      'A',
    ]);
  });

  it('menu 2: an item the user hid, and an entry of a module, are not drawn', () => {
    expect(menuWith({ root: entry([], ['b', 'inbox']) }, shellOf(inbox))).toEqual([
      'A',
      'Group',
      '  G1',
      '  G2',
    ]);
    // An item the order does not name follows the hidden one before it: the top level is laid once.
    expect(menuWith({ root: entry(['inbox', 'b', 'a'], ['b']) }, shellOf(inbox))).toEqual([
      'Inbox',
      'Group',
      '  G1',
      '  G2',
      'A',
    ]);
  });

  it('menu 3: order and hiding inside a group, at any depth', () => {
    expect(menuWith({ g: entry(['g2', 'g1']) })).toEqual(['A', 'B', 'Group', '  G2', '  G1']);
    const deep = [
      nav('g', 'Group', undefined, [
        nav('h', 'Inner', undefined, [
          nav('h1', 'H1', '1'),
          nav('h2', 'H2', '2'),
          nav('h3', 'H3', '3'),
        ]),
        nav('g1', 'G1', '4'),
      ]),
    ];
    expect(
      menuWith({ g: entry(['g1', 'h']), h: entry(['h3', 'h1'], ['h2']) }, undefined, deep),
    ).toEqual(['Group', '  G1', '  Inner', '    H3', '    H1']);
  });

  it('menu 4: a group of which everything is hidden is left out, also where the order names it', () => {
    expect(menuWith({ root: entry(['g', 'b', 'a']), g: entry([], ['g1', 'g2']) })).toEqual([
      'B',
      'A',
    ]);
  });

  it('menu 5: a hidden top item of a locked module does not come back as the entry of the module', () => {
    const shell = shellOf(inbox, lockedOf('p-b'));
    expect(menuWith({}, shell)).toEqual(['A', 'B', 'Group', '  G1', '  G2', 'Inbox']);
    expect(menuWith({ root: entry([], ['b']) }, shell)).toEqual([
      'A',
      'Group',
      '  G1',
      '  G2',
      'Inbox',
    ]);
  });

  it('menu 6: nor does a hidden item of a locked module inside a group', () => {
    const shell = shellOf(lockedOf('p-2'));
    expect(menuWith({ g: entry([], ['g2']) }, shell)).toEqual(['A', 'B', 'Group', '  G1']);
    expect(menuWith({ g: entry([], ['g1', 'g2']) }, shell)).toEqual(['A', 'B']);
  });
});

// ---------- drawn ----------

/** The app's shell with the open page in it. */
const shell = (
  <RuntimeShell
    user={{ name: 'Ada' }}
    toggleLabel="Toggle"
    sidebarTitle="Sidebar"
    sidebarDescription="Mobile sidebar"
    closeLabel="Close"
    bottomNavLabel="Navigation"
    moreLabel="More"
    navigation={{ desktop: 'both', mobile: 'bottom' }}
  >
    <PageView />
  </RuntimeShell>
);
const linksIn = (slot: string) =>
  [...document.querySelectorAll(`[data-slot="${slot}"] a[href^="/p/"]`)].map((a) => a.textContent);
const standard = () => {
  const registry = createRegistry();
  registerStandardBlocks(registry);
  return registry;
};

describe('what the user sees', () => {
  const pages = [three('home'), three('deals'), three('notes')];
  const navigation = [
    { ...nav('i-home', 'Home', 'home'), icon: 'home' },
    { ...nav('i-deals', 'Deals', 'deals'), icon: 'briefcase' },
    { ...nav('i-notes', 'Notes', 'notes'), icon: 'inbox' },
  ];
  const mine = layer({
    navigation: { root: entry(['i-notes', 'i-home'], ['i-deals']) },
    home: cThenA('home'),
    deals: cThenA('deals'),
  });
  const open = async (href: string, personal: PersonalLayer | undefined = mine) => {
    app = await mountApp(config(pages, navigation), href, {
      children: shell,
      ...(personal ? { personal } : {}),
    });
  };

  it('drawn 1: the side menu', async () => {
    await open('/p/home');
    expect(linksIn('sidebar')).toEqual(['Notes', 'Home']);
  });

  it('drawn 2: the bottom bar of a phone', async () => {
    await open('/p/home');
    expect(linksIn('bottom-nav')).toEqual(['Notes', 'Home']);
  });

  it('drawn 3: a page; a page without a layout is the role’s', async () => {
    await open('/p/home');
    expect(textsIn('home')).toEqual(['home-c', 'home-a']);
    await app?.go('/p/notes');
    expect(textsIn('notes')).toEqual(['notes-a', 'notes-b', 'notes-c']);
  });

  it('drawn 4: a page in the drawer', async () => {
    await open('/p/notes?drawer=deals');
    expect(document.querySelector('[data-slot="drawer-page"]')).not.toBeNull();
    expect(textsIn('deals')).toEqual(['deals-c', 'deals-a']);
  });

  it('drawn 5: a page in the modal window', async () => {
    await open('/p/notes?modal=deals');
    expect(document.querySelector('[data-slot="modal-page"]')).not.toBeNull();
    expect(textsIn('deals')).toEqual(['deals-c', 'deals-a']);
  });

  it('drawn 6: the tabs of a page and the fields of its sections', async () => {
    const detail = node(
      'detail',
      {
        typeId: TYPE,
        recordId: { value: row(7).id },
        sections: [
          { title: { en: 'First' }, fields: [TITLE, QTY] },
          { title: { en: 'Second' }, fields: [PRICE, STATUS] },
        ],
      },
      { id: 'd' },
    );
    const say = (id: string) => node('text', { text: { en: id } }, { id });
    const tabs = node(
      'tabs',
      {
        variable: 'tab',
        tabs: ['one', 'two', 'three'].map((id) => ({ id, label: { en: `Tab ${id}` } })),
      },
      { id: 't', slots: { one: [say('x')], two: [detail], three: [say('y')] } },
    );
    const home = page('home', 'Home', tabs, { vars: [{ name: 'tab', type: 'text' }] });
    const cfg = { ...config([home], [nav('i', 'Home', 'home')]), recordTypes: [itemType()] };
    app = await mountApp(cfg, '/p/home', {
      api: fakeApi([row(7)]).api,
      registry: standard(),
      personal: layer({
        home: {
          't#tabs': entry(['two', 'one'], ['three']),
          'd#fields': entry([QTY, TITLE], [PRICE]),
        },
      }),
    });
    await settle();
    const all = (selector: string) =>
      [...document.querySelectorAll(selector)].map((el) => el.textContent?.trim());
    expect(all('[role="tab"]')).toEqual(['Tab two', 'Tab one']);
    // The first of them is open, with the fields of each section in the user's order.
    expect(all('[data-block-id="d"] dt')).toEqual(['Quantity', 'Title', 'Status']);
  });
});

// ---------- read ahead ----------

const rowsSettings = z.object({ type: z.string() });
/** A block that declares the reading of the type its settings name. */
const rowsBlock: BlockDefinition<z.infer<typeof rowsSettings>> = {
  type: 'rows',
  version: 1,
  feature: 'core',
  settings: rowsSettings,
  migrate: (s) => rowsSettings.parse(s),
  data: (s) => [{ source: 'records', kind: 'list', typeId: s.type, sort: [], limit: 10 }],
  component: async () => ({ default: () => <p>rows</p> }),
};

describe('what is read ahead', () => {
  const two = page(
    'two',
    'Two',
    node(
      'stack',
      { testId: 'two' },
      {
        id: 'two-root',
        children: [
          node('rows', { type: 'shown' }, { id: 'r1' }),
          node('rows', { type: 'unwanted' }, { id: 'r2' }),
        ],
      },
    ),
  );
  const cfg = config([three('home'), two], [nav('i-h', 'Home', 'home'), nav('i-t', 'Two', 'two')]);
  const registry = testRegistry();
  registry.register(rowsBlock);
  const hides = layer({ two: { 'two-root/children': entry([], ['r2']) } });
  const asked = (api: FakeApi) =>
    api.list.mock.calls.map(([input]) => (input as { typeId: string }).typeId);
  /** An API that never answers for the block the user hid. */
  const slow = () => {
    const api = fakeApi();
    api.list.mockImplementation((input: { typeId: string }) =>
      input.typeId === 'unwanted'
        ? new Promise(() => {})
        : Promise.resolve({ rows: [], nextCursor: null }),
    );
    return api;
  };
  const hover = async (href: string) => {
    const link = document.querySelector(`[data-slot="sidebar"] a[href="${href}"]`);
    await act(async () => {
      link?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    });
    await settle();
  };

  it('prefetch 1: the reading of a hidden block is neither sent nor waited for', async () => {
    const api = slow();
    const client = createRuntimeQueryClient();
    const source = { config: cfg, registry, api: api.api, openable: openablePages(cfg) };
    await loadPage({ ...source, rootOf: personalOf(hides).personalRoot }, client, '/p/two', meOf());
    expect(asked(api)).toEqual(['shown']);
    client.clear();
    // From the menu, by what the runtime shares.
    const pointed = slow();
    app = await mountApp(cfg, '/p/home', {
      api: pointed.api,
      registry,
      personal: hides,
      children: shell,
    });
    await hover('/p/two');
    expect(asked(pointed)).toEqual(['shown']);
  });

  it('prefetch 2: a list with totals whose columns were moved is asked once, under the key the block reads', async () => {
    const block = node(
      'list',
      {
        typeId: TYPE,
        columns: [
          { field: TITLE, total: 'count' },
          { field: QTY, total: 'sum' },
        ],
        sort: [],
        pageSize: 10,
      },
      { id: 'l', v: 2 },
    );
    const items = {
      ...config(
        [three('home'), page('items', 'Items', block)],
        [nav('i-h', 'Home', 'home'), nav('i-i', 'Items', 'items')],
      ),
      recordTypes: [itemType()],
    };
    const api = fakeApi([row(1)]);
    api.totals.mockResolvedValue({ groups: [{ key: null, values: [41, 1] }], truncated: false });
    const both = createRegistry();
    registerStandardBlocks(both);
    app = await mountApp(items, '/p/home', {
      api: api.api,
      registry: both,
      personal: layer({ items: { 'l#columns': entry([QTY, TITLE]) } }),
      children: shell,
    });
    await hover('/p/items');
    expect(api.list).toHaveBeenCalledTimes(1);
    expect(api.totals).toHaveBeenCalledTimes(1);
    // From here on nothing answers: what the page shows is what was read ahead.
    api.list.mockImplementation(() => new Promise(() => {}));
    api.totals.mockImplementation(() => new Promise(() => {}));
    await click(document.querySelector('[data-slot="sidebar"] a[href="/p/items"]'));
    await settle();
    const list = document.querySelector('[data-block-id="l"]');
    const heads = [...(list?.querySelectorAll('thead th') ?? [])];
    expect(heads.map((th) => th.textContent)).toEqual(['Quantity', 'Title']);
    expect(list?.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(list?.querySelector('tfoot')?.textContent).toMatch(/41.*1/);
    // The block refreshes what it draws, with the same question and no other one.
    for (const read of [api.list, api.totals]) {
      expect(new Set(read.mock.calls.map((call) => JSON.stringify(call[0]))).size).toBe(1);
    }
    // It is that of the user's order.
    const [question] = api.totals.mock.calls[0] as unknown as [{ measures: { fn: string }[] }];
    expect(question.measures.map((m) => m.fn)).toEqual(['sum', 'count']);
  });

  it('prefetch 3: without a layer the requests are those of before', async () => {
    const api = fakeApi();
    app = await mountApp(cfg, '/p/home', { api: api.api, registry, children: shell });
    await hover('/p/two');
    expect(asked(api)).toEqual(['shown', 'unwanted']);
  });
});

// ---------- what does not know the layer ----------

describe('what stays the role’s', () => {
  it('unchanged 1: a page the user hid still opens, and a record is still shown by a page whose detail they hid', async () => {
    const detail = node(
      'detail',
      { typeId: TYPE, recordId: { var: 'page.id' }, sections: [{ fields: [TITLE] }] },
      { id: 'd' },
    );
    const root = node('stack', { testId: 'item' }, { id: 'item-root', children: [detail] });
    const item = page('item', 'Item', root, { params: [{ name: 'id', type: 'id' }] });
    const cfg = config(
      [three('home'), item],
      [nav('i-h', 'Home', 'home'), nav('i-i', 'Item', 'item')],
    );
    let openable: ReadonlySet<string> | undefined;
    let given: unknown;
    let href: string | null | undefined;
    const Look = () => {
      ({ openable, config: given } = useRuntime());
      href = useRecordOpener()?.hrefOf(TYPE, 'r1');
      return null;
    };
    app = await mountApp(cfg, '/p/home', {
      personal: layer({
        navigation: { root: entry([], ['i-i']) },
        item: { 'item-root/children': entry([], ['d']) },
      }),
      children: <Look />,
    });
    expect(given).toBe(cfg);
    expect(openable).toEqual(openablePages(cfg));
    expect(openable?.has('item')).toBe(true);
    expect(href).toBe('/p/item?id=r1');
  });

  it('unchanged 2: the address of a page the user hid opens it', async () => {
    app = await mountApp(
      config(
        [three('home'), three('deals')],
        [nav('i-h', 'Home', 'home'), nav('i-d', 'Deals', 'deals')],
      ),
      '/p/deals',
      { personal: layer({ navigation: { root: entry([], ['i-d']) } }), children: shell },
    );
    expect(linksIn('sidebar')).toEqual(['Home']);
    expect(document.querySelector('[data-slot="page-not-found"]')).toBeNull();
    expect(textsIn('deals')).toEqual(['deals-a', 'deals-b', 'deals-c']);
  });

  it('unchanged 3: the PDF of a page has the order of the company and what the user hid', async () => {
    const nothing = z.object({});
    const pdfButton: BlockDefinition<object> = {
      type: 'pdf',
      version: 1,
      feature: 'core',
      settings: nothing,
      migrate: () => ({}),
      component: async () => ({
        default: () => {
          const { printPage } = useAction();
          return (
            <button type="button" onClick={() => printPage?.()}>
              PDF
            </button>
          );
        },
      }),
    };
    const registry = standard();
    registry.register(pdfButton);
    const say = (id: string) => node('text', { text: { en: id } }, { id });
    const root = node(
      'text',
      { text: { en: 'top' } },
      { id: 'root', children: [say('a'), say('b'), say('c'), node('pdf', {}, { id: 'pdf' })] },
    );
    const api = fakeApi();
    api.me.mockImplementation(async () => ({ ...meOf(), features: ['core', 'records.pdf'] }));
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
    app = await mountApp(
      config([page('home', 'Home', root)], [nav('i', 'Home', 'home')]),
      '/p/home',
      {
        api: api.api,
        registry,
        personal: layer({ home: { 'root/children': entry(['c', 'a'], ['b']) } }),
      },
    );
    const drawn = [...document.querySelectorAll('[data-block-id="root"] p')];
    expect(drawn.map((p) => p.textContent)).toEqual(['top', 'c', 'a']);
    await click(button('PDF'));
    await vi.waitFor(() => expect(printed).toHaveLength(1));
    const texts = (n: PrintNode): string[] =>
      'children' in n ? n.children.flatMap(texts) : n.kind === 'text' ? [n.text] : [];
    expect(printed.flatMap(texts)).toEqual(['top', 'a', 'b', 'c']);
  });

  it('unchanged 4: the page an action in a hidden container names opens, and its own actions run', async () => {
    const opens = (id: string, label: string, pageId: string) =>
      node('button', { label }, { id, on: { press: { do: 'openPage', pageId } } });
    const box = node(
      'stack',
      { testId: 'box' },
      { id: 'box', children: [opens('b1', 'Go', 'target')] },
    );
    const root = node('stack', { testId: 'home' }, { id: 'root', children: [words('x'), box] });
    const target = page('target', 'Target', opens('b2', 'Back', 'home'));
    app = await mountApp(
      config([page('home', 'Home', root), target], [nav('i', 'Home', 'home')]),
      '/p/home',
      { personal: layer({ home: { 'root/children': entry([], ['box']) } }) },
    );
    expect(h1()).toBe('Home');
    expect(button('Go')).toBeUndefined();
    // Nothing but the hidden action leads to it.
    await app.go('/p/target');
    expect(h1()).toBe('Target');
    await click(button('Back'));
    expect(app.href()).toBe('/p/home');
  });

  it('unchanged 5: a screen of the assistant is drawn as it was made, whatever a layout calls its ids', async () => {
    const say = (id: string) => ({ id, type: 'text', v: 1, settings: { text: { en: id } } });
    const root = { ...say('screen'), children: [say('s1'), say('s2'), say('s3')] };
    app = await mountApp(config([three('home')], [nav('i', 'Home', 'home')]), '/p/home', {
      registry: standard(),
      personal: layer({ screen: { 'screen/children': entry(['s3', 's1'], ['s2']) } }),
      children: (
        <Suspense fallback={null}>
          <AnswerScreen screen={{ format: 1, title: 'A screen', root } as never} />
        </Suspense>
      ),
    });
    // The screen's own code is loaded when it is first drawn, which takes longer on a busy machine.
    await vi.waitFor(async () => {
      await settle();
      const drawn = [...document.querySelectorAll('[data-slot="answer-screen"] p')];
      expect(drawn.map((p) => p.textContent)).toEqual(['screen', 's1', 's2', 's3']);
    });
  });

  it('unchanged 6: the title of a page is the company’s, and the open page is that of the configuration', async () => {
    let open: ResolvedPage | undefined;
    const look: BlockDefinition<object> = {
      type: 'look',
      version: 1,
      feature: 'core',
      settings: z.object({}),
      migrate: () => ({}),
      component: async () => ({
        default: () => {
          open = useOpenPage().page;
          return null;
        },
      }),
    };
    const registry = testRegistry();
    registry.register(look);
    const root = node(
      'stack',
      { testId: 'stack-home' },
      { id: 'root', children: [words('a'), node('look', {}, { id: 'look' })] },
    );
    const home = page('home', 'The company’s home', root);
    app = await mountApp(config([home], [nav('i', 'Home', 'home')]), '/p/home', {
      registry,
      personal: layer({ home: { 'root/children': entry(['look'], ['a']) } }),
    });
    expect(textsIn('home')).toEqual([]);
    expect(h1()).toBe('The company’s home');
    expect(open).toBe(home);
  });
});
