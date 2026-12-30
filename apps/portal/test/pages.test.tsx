// The company's pages in the portal (QU23.13 to QU23.19), with the app's real modules, runtime and
// blocks and the server answered here: the frame and its menu, the page a person lands on, how pages
// follow each other, changed rights, one answer of `portal.me` for the page and the runtime,
// references without a name, calculated fields, refused changes, and a portal that goes.
import type { AnyBlockDefinition } from '@erp/blocks';
import type { BlockNode, ResolvedConfig, ResolvedField, ResolvedPage } from '@erp/config';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ANNA, BO, later, portalServer } from './server';
import {
  answer,
  buttonOf,
  configOf,
  mountPortal,
  press,
  refusal,
  SERVER_TEXT,
  settle,
  stubFetch,
  unmountPortal,
} from './support';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const id = (n: number) => `0190b7d1-0000-7000-8000-${String(n).padStart(12, '0')}`;
const ME = 'rpc/portal/me';
const CONFIG = 'rpc/portal/config';
const LIST = 'rpc/portal/records/list';

const QUOTE = id(1);
const DEAL = id(2);
const NUMBER = id(11);
const OF_DEAL = id(12);
const TOTAL = id(13);
const DAYS = id(14);
const ENTITY = id(15);
const ALPHA = id(21);
const THE_DEAL = id(22);
const HOME = id(31);
const DETAIL = id(32);
const NEW = id(33);
const STAFF = id(34);

const field = (fieldId: string, type: string, name: string, more: object = {}) =>
  ({
    id: fieldId,
    key: `f${fieldId.slice(-2)}`,
    typeId: QUOTE,
    type,
    name: { en: name },
    order: 1,
    readonly: false,
    ...more,
  }) as ResolvedField;
const allowed = { allow: true } as const;

const node = (n: number, type: string, settings: object, more: object = {}): BlockNode =>
  ({ id: id(n), type, v: type === 'list' ? 2 : 1, settings, ...more }) as BlockNode;
const page = (pageId: string, title: string, root: BlockNode, more: object = {}) =>
  ({
    id: pageId,
    key: `p${pageId.slice(-2)}`,
    title: { en: title },
    params: [],
    vars: [],
    root,
    ...more,
  }) as ResolvedPage;
const fields = [NUMBER, OF_DEAL, TOTAL, DAYS, ENTITY];
const byId = { params: [{ name: 'id', type: 'id', required: true }] };

const PAGES: Record<string, ResolvedPage> = {
  home: page(
    HOME,
    'Quotes',
    node(
      41,
      'list',
      {
        typeId: QUOTE,
        columns: [NUMBER, OF_DEAL, TOTAL].map((f) => ({ field: f })),
        sort: [],
        pageSize: 10,
        userFilter: false,
      },
      {
        on: { rowClick: { do: 'openPage', pageId: DETAIL, params: { id: { field: 'id' } } } },
      },
    ),
  ),
  detail: page(
    DETAIL,
    'One quote',
    node(
      42,
      'detail',
      { typeId: QUOTE, recordId: { var: 'page.id' }, sections: [{ fields }] },
      {
        on: { edit: { do: 'openDrawer', pageId: NEW } },
      },
    ),
    byId,
  ),
  new: page(
    NEW,
    'New quote',
    node(43, 'form', { typeId: QUOTE, mode: 'create', sections: [{ fields: [NUMBER, TOTAL] }] }),
  ),
};

/** What the company shares: `names` of `PAGES`, those in `menu` with an entry. */
const shared = (
  menu = ['home', 'new'],
  names = Object.keys(PAGES),
  more: Partial<ResolvedConfig> = {},
) =>
  configOf({
    recordTypes: [
      {
        id: QUOTE,
        key: 'quote',
        name: { en: 'Quote' },
        pluralName: { en: 'Quotes' },
        storage: 'json',
        labelFieldId: NUMBER,
        fields: [
          field(NUMBER, 'text', 'Number', { required: true }),
          field(OF_DEAL, 'reference', 'Deal', { targetTypeId: DEAL }),
          field(TOTAL, 'number', 'Total', {
            readonly: true,
            computed: { formula: '', stored: true },
          }),
          field(DAYS, 'number', 'Days left', { readonly: true, computed: { formula: '' } }),
          field(ENTITY, 'legalEntity', 'Sold by'),
        ],
        access: { read: allowed, create: allowed, update: allowed, delete: allowed },
      },
    ] as ResolvedConfig['recordTypes'],
    pages: names.map((name) => PAGES[name] as ResolvedPage),
    navigation: menu.map((name, n) => ({
      id: id(50 + n),
      key: name,
      label: (PAGES[name] as ResolvedPage).title,
      pageId: (PAGES[name] as ResolvedPage).id,
      children: [],
    })),
    ...more,
  });

const at = '2030-01-01T00:00:00.000Z';
const quote = {
  id: ALPHA,
  typeId: QUOTE,
  ownerId: null,
  createdAt: at,
  createdBy: null,
  updatedAt: at,
  updatedBy: null,
  version: 3,
  values: { [NUMBER]: 'Q-7', [OF_DEAL]: THE_DEAL, [TOTAL]: 990, [ENTITY]: id(23) },
};

const main = () => document.querySelector('main') as HTMLElement;
const heading = () => document.querySelector('h1')?.textContent;
const address = (): string => window.location.pathname + window.location.search;
const shown = (): string => document.body.textContent ?? '';
const menu = () =>
  [...document.querySelectorAll<HTMLElement>('[data-slot="top-nav"] a')].map((a) => a.textContent);
const cell = (fieldId: string) =>
  document.querySelector(`[data-field="${fieldId}"] [data-slot="field-value"]`)?.textContent;
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const open = (label: string) =>
  act(async () => {
    [...document.querySelectorAll<HTMLElement>('header a')]
      .find((a) => a.textContent === label)
      ?.click();
  });
/** Until `done`, for what a chunk of a block or a transition brings. */
async function until(done: () => boolean): Promise<void> {
  for (let k = 0; k < 200 && !done(); k++) await settle(2);
  if (!done()) throw new Error(`never happened; on the page: ${shown()}`);
}
const typeInto = (fieldId: string, text: string) =>
  act(async () => {
    const input = document.querySelector(`[data-field="${fieldId}"] input`) as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });

let server: ReturnType<typeof portalServer>;

beforeAll(async () => {
  stubFetch(() => refusal(404, 'NOT_FOUND'));
  const { registry } = await import('../src/registry');
  await Promise.all([import('../src/pages'), ...registry.list().map((block) => block.component())]);
  vi.unstubAllGlobals();
}, 120_000);

beforeEach(() => {
  server = portalServer();
  server.cookie = ANNA;
  server.config = () => answer(shared());
  server.data = {
    'records/list': () => answer({ rows: [quote], nextCursor: null }),
    'records/get': () => answer(quote),
    'records/labels': () => answer({}),
    'records/computed': () => answer({ [ALPHA]: { [DAYS]: { value: 12, partial: false } } }),
  };
});

afterEach(async () => {
  const text = shown();
  vi.useRealTimers();
  await unmountPortal();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.doUnmock('../src/runtime-api');
  expect(text).not.toContain(SERVER_TEXT);
});

describe('the frame', () => {
  it('has the title, the menu of the company and the menu of the person', async () => {
    await mountPortal(`/p/${HOME}`);
    expect(document.querySelector('[data-slot="app-shell"]')?.getAttribute('data-layout')).toBe(
      'topbar',
    );
    expect(document.querySelector('header a[href="/"]')?.textContent).toBe('Acme Trading');
    expect(menu()).toEqual(['Quotes', 'New quote']);
    const person = document.querySelector('[data-slot="user-menu"]') as HTMLElement;
    expect(person.textContent).toContain('Anna Alpha');
    await act(async () => {
      person.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    expect(items.map((item) => item.textContent)).toEqual(['Your profile', 'Sign out']);
    await act(async () => items[0]?.click());
    await settle();
    expect(address()).toBe('/profile');
    expect(heading()).toBe('Your profile');
    expect(menu()).toEqual(['Quotes', 'New quote']);
  });

  it('has no menu for a company without one', async () => {
    server.config = () => answer(shared([], ['home'], { homePageId: HOME }));
    await mountPortal('/');
    await until(() => heading() === 'Quotes');
    expect(
      document.querySelector('[data-slot="top-nav"]')?.closest('[class*="top-nav]]:hidden"]'),
    ).not.toBeNull();
    expect(document.querySelector('[data-slot="user-menu"]')).not.toBeNull();
  });
});

describe('the frame on a phone', () => {
  const wide = window.innerWidth;
  const sheet = () => document.querySelector<HTMLElement>('[role="dialog"]');
  const trigger = () => document.querySelector<HTMLElement>('[data-slot="sidebar-trigger"]');
  const inSheet = (label: string) =>
    [...(sheet()?.querySelectorAll('a') ?? [])].find((a) => a.textContent === label);
  beforeEach(() => {
    window.innerWidth = 360;
  });
  afterEach(() => {
    window.innerWidth = wide;
  });

  it('has the menu in a sheet, which goes with a press on an entry or on the title', async () => {
    await mountPortal(`/p/${HOME}`);
    expect(menu()).toEqual([]);
    await act(async () => trigger()?.click());
    await act(async () => inSheet('New quote')?.click());
    await until(() => heading() === 'New quote');
    expect(address()).toBe(`/p/${NEW}`);
    await until(() => sheet() === null);
    await act(async () => trigger()?.click());
    await act(async () => inSheet('Acme Trading')?.click());
    await until(() => heading() === 'Quotes');
    await until(() => sheet() === null);
  });

  it('has no button for a menu that is not there', async () => {
    server.config = () => answer(configOf());
    await mountPortal('/');
    expect(heading()).toBe('Hello, Anna Alpha');
    expect(trigger()).toBeNull();
    expect(document.querySelector('[data-slot="user-menu"]')).not.toBeNull();
  });
});

describe('the page a person lands on', () => {
  it.each<[string, () => ResolvedConfig, string]>([
    [
      'the home page of their role',
      () => shared(['new', 'home'], undefined, { homePageId: HOME }),
      HOME,
    ],
    ['else the first page of the menu', () => shared(['new', 'home']), NEW],
  ])('%s', async (_name, config, landing) => {
    server.config = () => answer(config());
    const entries = window.history.length;
    await mountPortal('/');
    await until(() => address() === `/p/${landing}`);
    await until(() => heading() === (landing === HOME ? 'Quotes' : 'New quote'));
    // `/` was replaced: the back button does not lead into a circle.
    expect(window.history.length).toBe(entries);
  });

  it('says kindly that nothing is shared, and leads on as soon as something is', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    server.config = () => answer(configOf());
    await mountPortal('/');
    expect(heading()).toBe('Hello, Anna Alpha');
    expect(main().textContent).toContain('Nothing has been shared with you yet.');
    expect(address()).toBe('/');
    server.config = () => answer(shared());
    server.cookie = { ...ANNA, permissionsVersion: 2 };
    await pass(30_000);
    await until(() => heading() === 'Quotes');
    expect(address()).toBe(`/p/${HOME}`);
  });

  it('waits for the configuration, and says so when it cannot be read', async () => {
    server.config = () => refusal(503, 'SERVICE_UNAVAILABLE');
    await mountPortal('/');
    expect(heading()).toBe('The portal could not be loaded');
    server.config = () => answer(shared());
    await press('Try again');
    await until(() => heading() === 'Quotes');
  });
});

describe('from page to page', () => {
  it('the last page stays until the next has its data; a row and the back button work', async () => {
    const { router } = await mountPortal(`/p/${HOME}`);
    await until(() => shown().includes('Q-7'));
    const record = later();
    server.data['records/get'] = record.reply;
    await act(async () => (document.querySelector('[data-row-id]') as HTMLElement).click());
    await settle();
    expect(heading()).toBe('Quotes');
    expect(address()).toBe(`/p/${HOME}`);
    await act(async () => record.give(answer(quote)));
    await until(() => heading() === 'One quote');
    expect(address()).toBe(`/p/${DETAIL}?id=${ALPHA}`);
    expect(cell(NUMBER)).toBe('Q-7');
    await act(async () => router.history.back());
    await until(() => heading() === 'Quotes');
  });

  it('a page that is not shared is not found; one without its parameter says so itself', async () => {
    await mountPortal(`/p/${STAFF}`);
    expect(heading()).toBe('Page not found');
    expect(menu()).toHaveLength(2);
    await unmountPortal();
    await mountPortal(`/p/${DETAIL}`);
    await until(() => main().textContent?.includes('No record is chosen.') === true);
    expect(server.count('rpc/portal/records/get')).toBe(0);
  });
});

describe('what a record shows', () => {
  it('names no record the customer cannot see, and no id, before and after the answer', async () => {
    const names = later();
    server.data['records/labels'] = names.reply;
    await mountPortal(`/p/${DETAIL}?id=${ALPHA}`);
    await until(() => cell(NUMBER) === 'Q-7');
    expect(cell(OF_DEAL)).toBe('');
    expect(cell(ENTITY)).toBe('—');
    // The customer reads nothing of the type it points to.
    await act(async () => names.give(refusal(404, 'NOT_FOUND')));
    await settle();
    expect(cell(OF_DEAL)).toBe('A record you cannot see');
    expect(shown()).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
    await unmountPortal();
    server.data['records/labels'] = () => answer({ [THE_DEAL]: 'Alpha heat pumps' });
    await mountPortal(`/p/${DETAIL}?id=${ALPHA}`);
    await until(() => cell(OF_DEAL) === 'Alpha heat pumps');
  });

  it('has calculated values: a stored one from the record, another from `records.computed`', async () => {
    await mountPortal(`/p/${DETAIL}?id=${ALPHA}`);
    await until(() => cell(DAYS) === '12');
    expect(cell(TOTAL)).toBe('990');
    expect(server.lastBody('rpc/portal/records/computed')).toEqual({
      json: { typeId: QUOTE, ids: [ALPHA] },
    });
  });

  it('of which a form says that they come with the save', async () => {
    await mountPortal(`/p/${NEW}`);
    await until(() => document.querySelector(`[data-field="${TOTAL}"]`) !== null);
    expect(document.querySelector(`[data-field="${TOTAL}"]`)?.textContent).toContain(
      'Calculated after saving',
    );
    expect(server.count('rpc/portal/records/computed')).toBe(0);
  });
});

describe('a change that is refused', () => {
  const said = () => [...document.querySelectorAll('[role="alert"]')].map((e) => e.textContent);
  const toasts = () =>
    [...document.querySelectorAll('[data-sonner-toast]')].map((toast) => toast.textContent);
  const typed = () =>
    (document.querySelector(`[data-field="${NUMBER}"] input`) as HTMLInputElement).value;

  it.each<[string, () => Response, string, string | undefined]>([
    [
      'the limit of records',
      () => refusal(402, 'QUOTA_EXCEEDED'),
      'The record could not be saved.',
      'Nothing more can be added at the moment. Your change was not saved.',
    ],
    [
      'a company that can only be read',
      () => refusal(403, 'TENANT_READ_ONLY'),
      'The record could not be saved.',
      'Nothing can be changed at the moment. Your change was not saved.',
    ],
    [
      'a rule of the company',
      () =>
        refusal(400, 'VALIDATION', {
          issues: [{ path: '', code: 'rule_failed', ruleId: id(60) }],
        }),
      'A rule of this record type does not hold, so the record was not saved.',
      undefined,
    ],
  ])('by %s says so and keeps what was typed', async (_name, refused, sentence, toast) => {
    server.data['records/create'] = refused;
    await mountPortal(`/p/${NEW}`);
    await until(() => document.querySelector(`[data-field="${NUMBER}"] input`) !== null);
    await typeInto(NUMBER, 'Q-8');
    await press('Save');
    await until(() => said().length > 0);
    expect(said()).toContain(sentence);
    if (toast) await until(() => toasts().includes(toast));
    expect(typed()).toBe('Q-8');
    // A change is sent once.
    expect(server.count('rpc/portal/records/create')).toBe(1);
  });

  it('by a change of somebody else offers "Reload" and keeps what was typed', async () => {
    const edit = page(
      NEW,
      'Change',
      node(43, 'form', {
        typeId: QUOTE,
        mode: 'edit',
        recordId: { var: 'page.id' },
        sections: [{ fields: [NUMBER] }],
      }),
      byId,
    );
    server.config = () => answer({ ...shared(), pages: [edit] });
    const theirs = { ...quote, version: 4, values: { ...quote.values, [NUMBER]: 'Q-9' } };
    server.data['records/update'] = () => refusal(409, 'CONFLICT', { current: theirs });
    await mountPortal(`/p/${NEW}?id=${ALPHA}`);
    await until(() => document.querySelector(`[data-field="${NUMBER}"] input`) !== null);
    await typeInto(NUMBER, 'Q-8');
    server.data['records/get'] = () => answer(theirs);
    await press('Save');
    await until(() => said().length > 0);
    expect(said()[0]).toContain('Someone else changed this record. Your input is kept');
    expect(typed()).toBe('Q-8');
    await press('Reload');
    await until(() => typed() === 'Q-9');
  });
});

describe('portal.me with a page open', () => {
  it('is asked once in each period for the page and the runtime, and never in a hidden tab', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await mountPortal(`/p/${HOME}`);
    await until(() => shown().includes('Q-7'));
    for (let period = 1; period <= 4; period++) {
      expect(server.count(ME)).toBe(period);
      const lists = server.count(LIST);
      await pass(30_000);
      expect(server.count(LIST)).toBeGreaterThan(lists);
    }
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    const before = server.requests.length;
    await pass(150_000);
    expect(server.requests.length).toBe(before);
    // At the front again both hear one answer.
    visibility.mockReturnValue('visible');
    await act(
      async () => void document.dispatchEvent(new Event('visibilitychange', { bubbles: true })),
    );
    await settle();
    expect(server.requests.slice(before).filter(({ path }) => path === ME)).toHaveLength(1);
    // The configuration holds as long as the rights do.
    expect(server.count(CONFIG)).toBe(1);
  });

  it('a failure is not asked for twice in a period either, and the page stays', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await mountPortal(`/p/${HOME}`);
    await until(() => shown().includes('Q-7'));
    server.me = () => refusal(503, 'SERVICE_UNAVAILABLE');
    await pass(30_000);
    await pass(20_000);
    expect(server.count(ME)).toBe(2);
    expect(heading()).toBe('Quotes');
  });

  it('with other rights reads configuration and records anew, and a page that is gone leads on', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await mountPortal(`/p/${HOME}`);
    await until(() => shown().includes('Q-7'));
    server.cookie = { ...ANNA, permissionsVersion: 2, configVersion: 2 };
    server.config = () => answer(shared(['new'], ['new', 'detail']));
    server.data['records/list'] = () => refusal(404, 'NOT_FOUND');
    await pass(30_000);
    await until(() => heading() === 'New quote');
    expect(address()).toBe(`/p/${NEW}`);
    expect(menu()).toEqual(['New quote']);
    expect(shown()).not.toContain('Q-7');
    expect(server.count(CONFIG)).toBe(2);
  });

  it('reaches the runtime in the same moment, whatever its own clock says', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const config = later();
    server.config = config.reply;
    await mountPortal(`/p/${HOME}`);
    // The runtime begins 15 s after the page, so its own clock is due 15 s after the page's.
    await pass(15_000);
    server.config = () => answer(shared());
    await act(async () => config.give(answer(shared())));
    await until(() => shown().includes('Q-7'));
    server.cookie = { ...ANNA, permissionsVersion: 2 };
    server.data['records/list'] = () => answer({ rows: [], nextCursor: null });
    await pass(15_000);
    await settle();
    expect(server.count(ME)).toBe(2);
    expect(shown()).not.toContain('Q-7');
  });

  it('with other rights asks for a configuration that cannot be read again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await mountPortal(`/p/${HOME}`);
    await until(() => shown().includes('Q-7'));
    server.cookie = { ...ANNA, permissionsVersion: 2 };
    server.config = () => refusal(503, 'SERVICE_UNAVAILABLE');
    await pass(30_000);
    expect(menu()).toHaveLength(2);
    server.config = () => answer(shared(['home']));
    await pass(30_000);
    await until(() => menu().length === 1);
  });

  it('a new version of the configuration brings its calculated fields with it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { recordTypes, ...rest } = shared();
    const plain = recordTypes.map((type) => ({
      ...type,
      fields: type.fields.map(({ computed: _none, ...f }) => f),
    }));
    server.config = () => answer({ ...rest, recordTypes: plain });
    await mountPortal(`/p/${DETAIL}?id=${ALPHA}`);
    await until(() => cell(NUMBER) === 'Q-7');
    expect(cell(DAYS)).toBe('—');
    // The runtime hears of the version before the configuration has come.
    const config = later();
    server.config = config.reply;
    server.cookie = { ...ANNA, permissionsVersion: 2, configVersion: 2 };
    await pass(30_000);
    await act(async () => config.give(answer(shared())));
    await until(() => cell(DAYS) === '12');
  });
});

describe('the end of a session or a portal, with a page open', () => {
  /** Every text and value on the page, the drawer's too. */
  const all = () => document.body.innerHTML;
  const openDrawer = async () => {
    await mountPortal(`/p/${DETAIL}?id=${ALPHA}`);
    await until(() => cell(NUMBER) === 'Q-7');
    await act(async () => buttonOf('Edit').click());
    await until(() => document.querySelector('[role="dialog"]') !== null);
    expect(address()).toContain(`drawer=${NEW}`);
  };

  it.each([ME, CONFIG])(
    '%s says the portal is gone: menu, name, page and drawer go',
    async (path) => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      await openDrawer();
      const portal = later();
      server.bootstrap = portal.reply;
      if (path === ME) server.me = () => refusal(404, 'NOT_FOUND');
      else {
        server.cookie = { ...ANNA, permissionsVersion: 2 };
        server.config = () => refusal(402, 'TENANT_LOCKED');
      }
      await pass(30_000);
      await settle();
      expect(document.querySelector('header, [role="dialog"], form, a, h1')).toBeNull();
      expect(all()).not.toMatch(/Anna|Q-7|One quote/);
      const asked = server.requests.length;
      await act(async () => portal.give(refusal(404, 'NOT_FOUND')));
      await settle();
      expect(heading()).toBe('There is no portal at this address');
      await pass(60_000);
      // Nobody asks for the records of the page that went.
      expect(server.requests.length).toBe(asked);
    },
  );

  it('a sign-out asks for no record of the person any more', async () => {
    await openDrawer();
    server.signout = () => {
      throw new TypeError('Failed to fetch');
    };
    const before = server.requests.length;
    const { signOut } = await import('../src/session');
    await act(async () => void (await signOut()));
    await settle();
    expect(address()).toBe('/signin?left=1');
    expect(all()).not.toMatch(/Anna|Q-7/);
    expect(server.requests.slice(before).map(({ path }) => path)).toEqual(['portal/signout']);
  });

  it('another person gets pages and records of their own', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await mountPortal(`/p/${HOME}`);
    await until(() => shown().includes('Q-7'));
    server.cookie = BO;
    server.data['records/list'] = () =>
      answer({
        rows: [{ ...quote, id: id(24), values: { [NUMBER]: 'Q-of-Bo' } }],
        nextCursor: null,
      });
    await pass(30_000);
    expect(shown()).not.toMatch(/Anna|Q-7/);
    await until(() => shown().includes('Q-of-Bo'));
    expect(document.querySelector('[data-slot="user-menu"]')?.textContent).toContain('Bo Beta');
  });
});

describe('a later screen of the portal (QU23.19)', () => {
  it('needs a block, its page and menu item, and its group in the adapter', async () => {
    const offers = vi.fn(async () => [{ name: 'Spring offer' }]);
    vi.resetModules();
    vi.doMock('../src/runtime-api', async (original) => {
      const own = await original<typeof import('../src/runtime-api')>();
      return {
        ...own,
        portalRuntimeApi: (...args: Parameters<typeof own.portalRuntimeApi>) => ({
          ...own.portalRuntimeApi(...args),
          offers: { list: offers },
        }),
      };
    });
    const OFFERS = id(35);
    server.cookie = { ...ANNA, features: ['core', 'portal', 'portal.links'] };
    const shop = page(OFFERS, 'Offers', node(44, 'offers', { text: { en: '' } }));
    const more = shared();
    server.config = () =>
      answer({
        ...more,
        pages: [...more.pages, shop],
        navigation: [
          ...more.navigation,
          { id: id(59), key: 'offers', label: shop.title, pageId: OFFERS, children: [] },
        ],
      });
    const { registry } = await register(offers);
    expect(registry.get('offers')?.audiences).toContain('portal');
    await until(() => menu().includes('Offers'));
    await open('Offers');
    await until(() => shown().includes('Spring offer'));
    expect(heading()).toBe('Offers');
    expect(offers).toHaveBeenCalled();
  });

  /** Draws the portal with a made-up block in its registry, which reads from the made-up group. */
  async function register(offers: () => Promise<{ name: string }[]>) {
    const app = await mountPortal(`/p/${HOME}`, 'en', async () => {
      const { registry } = await import('../src/registry');
      const { useRuntime } = await import('@erp/runtime');
      const { useEffect, useState } = await import('react');
      // The settings are of no interest here: those of the block `text`.
      const text = registry.get('text') as AnyBlockDefinition;
      registry.register({
        ...text,
        type: 'offers',
        feature: 'portal.links',
        audiences: ['members', 'portal'],
        component: async () => ({
          default: function Offers() {
            const { api } = useRuntime('Offers') as unknown as {
              api: { offers: { list: typeof offers } };
            };
            const [names, setNames] = useState<string[]>([]);
            useEffect(() => {
              void api.offers.list().then((list) => setNames(list.map((o) => o.name)));
            }, [api]);
            return <p>{names.join()}</p>;
          },
        }),
      });
    });
    const { registry } = await import('../src/registry');
    return { ...app, registry };
  }
});
