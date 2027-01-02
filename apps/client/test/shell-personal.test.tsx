// An open browser follows the personal layer (TUP5S05a; docs/design/part-47.md section 8, last
// paragraph): the shell reads `config.resolved` again when `me` lists other features of the layer
// (the stop for everyone, a feature taken away), when the change feed names the subject of its
// settings and when a call of the layer was refused, and never without a cause. What one user made
// is dropped when `me` names another. The real client router and shell are rendered with a fake API
// under fake timers, as in shell-feed.test.tsx; the calls of `config.resolved` are counted on it.
import { readFileSync } from 'node:fs';
import type { ResolvedConfig } from '@erp/config';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => {
  const fn = () => vi.fn<(input?: unknown) => Promise<unknown>>();
  return {
    api: {
      me: { get: fn() },
      config: { resolved: fn() },
      branding: { get: fn() },
      device: { open: fn() },
      personal: { pages: { get: fn() } },
      tenants: { mine: fn() },
      changes: { since: fn() },
      // The runtime looks here for the calls of an import once `me` names `records.csv`; without
      // them it offers none (`useImportJobs`), and without `records` the shell cannot be drawn.
      records: {},
    },
  };
});

vi.mock('@orpc/client', () => ({ createORPCClient: () => fake.api }));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => false,
}));

const LAYER = ['personal.layout', 'personal.fields', 'personal.pages', 'personal.share'];
const FEED = 'changes.feed';

/** The role's app, with one menu item of the name `item`; `label`: a page the user made. */
const resolvedFor = (label: string | null, item = 'Deals') => ({
  version: 1,
  config: {
    recordTypes: [],
    navigation: [
      { id: 'nav-1', key: 'first', label: { en: item }, pageId: 'page-0', children: [] },
    ],
    pages: [],
    roles: [],
    heldRoleIds: [],
    grants: {},
  },
  ...(label === null
    ? {}
    : {
        personal: {
          can: { layout: true, fields: true, pages: true, share: 'off' },
          layouts: {},
          keep: [],
          fields: [],
          pages: [{ id: 'page-1', title: label, position: 1 }],
        },
      }),
});

interface MeOptions {
  user?: string;
  permissionsVersion?: number;
  stage?: string;
  kindsKey?: string;
}
const meWith = (
  features: string[],
  { user = 'u1', permissionsVersion = 1, stage = 'active', kindsKey }: MeOptions = {},
) => ({
  ...(kindsKey === undefined ? {} : { kindsKey }),
  user: { id: user, email: `${user}@example.test`, name: `Person ${user}` },
  tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
  roles: [],
  grants: {
    customize: false,
    manageMembers: false,
    'config.edit.pages': false,
    'config.edit.data': false,
    'config.edit.workflows': false,
    'config.edit.roles': false,
    'config.publish': false,
  },
  features,
  permissionsVersion,
  configVersion: 1,
  billingAlert: null,
  locked: false,
  stage,
  support: null,
});
const feedAnswer = (more: { subjects?: string[]; all?: boolean; reset?: boolean } = {}) => ({
  cursor: 'c',
  reset: false,
  all: false,
  types: [],
  subjects: [] as string[],
  permissionsVersion: 1,
  configVersion: 1,
  pollSeconds: 15,
  ...more,
});

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
let mounted: { root: Root; host: HTMLElement } | null = null;

const tick = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};
const configReads = () => fake.api.config.resolved.mock.calls.length;

/** The app's modules, loaded afresh, rendered at `/`. */
async function mountApp() {
  window.history.replaceState(null, '', '/');
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClientProvider } = await import('@tanstack/react-query');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { createRoot } = await import('react-dom/client');
  const { emitAppEvent, queryClient } = await import('../src/api.ts');
  const { router } = await import('../src/router.tsx');
  // A start with own pages waits for the code of the layer, a chunk that arrives in real time.
  const { loadPersonalCode } = await import('@erp/runtime');
  await loadPersonalCode();
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  // Fake time from here: the modules are loaded with real timers.
  vi.useFakeTimers();
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  mounted = { root, host };
  await act(async () => {
    root.render(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(
          QueryClientProvider,
          { client: queryClient },
          createElement(RouterProvider, { router }),
        ),
      ),
    );
  });
  await tick(100);
  expect(host.querySelector('[data-slot="app-shell"]')).not.toBeNull();
  // The start reads the configuration once.
  expect(configReads()).toBe(1);
  /** Everything the app's client holds, as text. */
  const held = () =>
    JSON.stringify(
      queryClient
        .getQueryCache()
        .getAll()
        .map((query) => [query.queryKey, query.state.data]),
    );
  const shown = () => queryClient.getQueryData<{ personal?: unknown }>(['config']);
  /** The entries of the sidebar, in their order: [label, address, whether it is the open one]. */
  const menu = () =>
    [...host.querySelectorAll<HTMLAnchorElement>('[data-slot="sidebar"] a[href]')].map((a) => [
      a.textContent,
      a.getAttribute('href'),
      a.getAttribute('aria-current') ?? a.getAttribute('data-active'),
    ]);
  return { emitAppEvent, held, host, menu, router, shown };
}

beforeEach(() => {
  vi.resetModules();
  fake.api.me.get.mockReset().mockResolvedValue(meWith(['core', ...LAYER]));
  fake.api.config.resolved.mockReset().mockResolvedValue(resolvedFor('My week'));
  fake.api.branding.get.mockReset().mockResolvedValue({ name: 'Acme', logoUrl: null });
  fake.api.device.open.mockReset();
  fake.api.tenants.mine.mockReset().mockResolvedValue([]);
  fake.api.changes.since.mockReset().mockResolvedValue(feedAnswer());
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ colors: {} }), { status: 200 })),
  );
});

afterEach(async () => {
  if (mounted) {
    const { root, host } = mounted;
    await act(async () => root.unmount());
    host.remove();
    mounted = null;
  }
  vi.unstubAllGlobals();
  vi.useRealTimers();
  window.history.replaceState(null, '', '/');
});

const TEN_MINUTES = 600_000;

describe('the shell and the personal layer', () => {
  it('shell personal: without the feed the stop is seen within 75 s', async () => {
    const app = await mountApp();
    expect(app.shown()?.personal).toBeDefined();
    fake.api.me.get.mockResolvedValue(meWith(['core']));
    fake.api.config.resolved.mockResolvedValue(resolvedFor(null));
    await tick(75_000);
    expect(configReads()).toBe(2);
    expect(app.shown()?.personal).toBeUndefined();
    expect(app.held()).not.toContain('My week');
  });

  it('shell personal: with the feed the stop is seen within 345 s', async () => {
    fake.api.me.get.mockResolvedValue(meWith(['core', FEED, ...LAYER]));
    const app = await mountApp();
    fake.api.me.get.mockResolvedValue(meWith(['core', FEED]));
    fake.api.config.resolved.mockResolvedValue(resolvedFor(null));
    await tick(345_000);
    expect(configReads()).toBe(2);
    expect(app.shown()?.personal).toBeUndefined();
  });

  it('shell personal: one feature taken away, or given back, reads the configuration again', async () => {
    await mountApp();
    fake.api.me.get.mockResolvedValue(
      meWith(['core', ...LAYER.filter((key) => key !== 'personal.fields')]),
    );
    await tick(31_000);
    expect(configReads()).toBe(2);
    // The same keys in another order, and another feature, are no change of the layer.
    fake.api.me.get.mockResolvedValue(
      meWith(['personal.share', 'personal.pages', 'personal.layout', 'records.csv', 'core']),
    );
    await tick(31_000);
    expect(configReads()).toBe(2);
    fake.api.me.get.mockResolvedValue(meWith(['core', ...LAYER]));
    await tick(31_000);
    expect(configReads()).toBe(3);
  });

  it('shell personal: several reasons in one answer of me lead to one reading', async () => {
    await mountApp();
    fake.api.me.get.mockResolvedValue(
      meWith(['core'], { permissionsVersion: 2, stage: 'restricted' }),
    );
    await tick(31_000);
    expect(configReads()).toBe(2);
    // Each reason alone is one too.
    fake.api.me.get.mockResolvedValue(
      meWith(['core'], { permissionsVersion: 3, stage: 'restricted' }),
    );
    await tick(31_000);
    expect(configReads()).toBe(3);
    fake.api.me.get.mockResolvedValue(meWith(['core'], { permissionsVersion: 3 }));
    await tick(31_000);
    expect(configReads()).toBe(4);
  });

  it('shell kinds: a plan that is paid, and other kinds, are read at once and once more when no server holds the old ones', async () => {
    fake.api.me.get.mockResolvedValue(meWith(['core'], { kindsKey: 'contact task' }));
    const app = await mountApp();
    // The same kinds again and again are no change.
    await tick(120_000);
    expect(configReads()).toBe(1);
    // Paid: no text any more, and nothing else in `me` changed. The first reading is answered by a
    // server that does not know it yet.
    fake.api.me.get.mockResolvedValue(meWith(['core']));
    fake.api.config.resolved
      .mockResolvedValueOnce(resolvedFor(null, 'Kinds of before'))
      .mockResolvedValue(resolvedFor(null, 'Every kind'));
    await tick(31_000);
    expect(configReads()).toBe(2);
    expect(app.host.textContent).toContain('Kinds of before');
    await tick(35_000);
    expect(configReads()).toBe(3);
    expect(app.host.textContent).toContain('Every kind');
    await tick(TEN_MINUTES);
    expect(configReads()).toBe(3);
    // An offer that names kinds, for a page that was told of none; then another one.
    for (const kindsKey of ['contact task', 'contact']) {
      const before = configReads();
      fake.api.me.get.mockResolvedValue(meWith(['core'], { kindsKey }));
      await tick(31_000);
      expect(configReads()).toBe(before + 1);
      await tick(120_000);
      expect(configReads()).toBe(before + 2);
    }
  });

  it('shell kinds: with another stage in the same answer, one reading and the later one', async () => {
    fake.api.me.get.mockResolvedValue(meWith(['core'], { kindsKey: 'contact' }));
    await mountApp();
    fake.api.me.get.mockResolvedValue(
      meWith(['core'], { stage: 'restricted', permissionsVersion: 2 }),
    );
    await tick(31_000);
    expect(configReads()).toBe(2);
    await tick(120_000);
    expect(configReads()).toBe(3);
  });

  it('shell kinds: another user, whose kinds are others, leads to one reading', async () => {
    fake.api.me.get.mockResolvedValue(meWith(['core'], { kindsKey: 'contact' }));
    await mountApp();
    fake.api.me.get.mockResolvedValue(meWith(['core'], { user: 'u2' }));
    await tick(31_000);
    expect(configReads()).toBe(2);
    await tick(120_000);
    expect(configReads()).toBe(2);
  });

  it('shell personal: the subject of the feed reads the configuration again within a minute', async () => {
    fake.api.me.get.mockResolvedValue(meWith(['core', FEED, ...LAYER]));
    await mountApp();
    fake.api.changes.since.mockResolvedValueOnce(feedAnswer({ subjects: ['personal'] }));
    await tick(61_000);
    expect(configReads()).toBe(2);
    // Named once, read once.
    await tick(120_000);
    expect(configReads()).toBe(2);
  });

  it("shell personal: another module's subject reads nothing", async () => {
    fake.api.me.get.mockResolvedValue(meWith(['core', FEED, ...LAYER]));
    await mountApp();
    fake.api.changes.since.mockResolvedValue(feedAnswer({ subjects: ['inbox', 'personalised'] }));
    const asked = fake.api.changes.since.mock.calls.length;
    await tick(200_000);
    expect(fake.api.changes.since.mock.calls.length).toBeGreaterThan(asked + 1);
    expect(configReads()).toBe(1);
  });

  it('shell personal: a workspace without the layer asks nothing more, also when the feed re-reads everything', async () => {
    fake.api.me.get.mockResolvedValue(meWith(['core', FEED]));
    fake.api.config.resolved.mockResolvedValue(resolvedFor(null));
    await mountApp();
    fake.api.changes.since
      .mockResolvedValueOnce(feedAnswer({ all: true }))
      .mockResolvedValueOnce(feedAnswer({ reset: true }))
      .mockResolvedValue(feedAnswer({ subjects: ['personal'] }));
    await tick(TEN_MINUTES);
    expect(configReads()).toBe(1);
  });

  it('shell personal: a refused call reads the configuration again at once, and calls refused together once', async () => {
    const app = await mountApp();
    fake.api.config.resolved.mockResolvedValue(resolvedFor(null));
    await act(async () => {
      for (let i = 0; i < 5; i += 1) app.emitAppEvent('personal-refused');
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(configReads()).toBe(2);
    expect(app.shown()?.personal).toBeUndefined();
    // The next refusal is a new cause, and the reading itself causes none.
    await act(async () => app.emitAppEvent('personal-refused'));
    await tick(20_000);
    expect(configReads()).toBe(3);
  });

  it.each([
    ['without', []],
    ['with', [FEED]],
  ])(
    'shell personal: %s the feed nothing is read in 10 minutes without a cause',
    async (_name, feed) => {
      fake.api.me.get.mockResolvedValue(meWith(['core', ...feed, ...LAYER]));
      await mountApp();
      const asked = fake.api.me.get.mock.calls.length;
      await tick(TEN_MINUTES);
      // `me` was read meanwhile, and nothing in it had changed.
      expect(fake.api.me.get.mock.calls.length).toBeGreaterThan(asked);
      expect(configReads()).toBe(1);
    },
  );

  it("shell personal: when me names another user nothing of the first one's layer is drawn or kept", async () => {
    fake.api.config.resolved.mockResolvedValue(resolvedFor('Week of A', 'Menu of A'));
    const app = await mountApp();
    expect(app.held()).toContain('Week of A');
    expect(app.host.textContent).toContain('Menu of A');
    // B signed in in another tab: the same workspace, role, features and versions.
    fake.api.me.get.mockResolvedValue(meWith(['core', ...LAYER], { user: 'u2' }));
    let answer: (value: unknown) => void = () => {};
    fake.api.config.resolved.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    await tick(31_000);
    expect(app.held()).toContain('Person u2');
    // Asked for B, and nothing of A is there while the answer is on its way.
    expect(configReads()).toBe(2);
    expect(app.held()).not.toContain('Week of A');
    expect(app.host.textContent).not.toContain('Menu of A');
    await act(async () => {
      answer(resolvedFor('Week of B', 'Menu of B'));
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(configReads()).toBe(2);
    expect(app.held()).toContain('Week of B');
    expect(app.host.textContent).toContain('Menu of B');
    expect(app.host.textContent).not.toContain('Menu of A');
    // B's own `me` again and again is no other user.
    await tick(120_000);
    expect(configReads()).toBe(2);
  });

  it('shell personal: another user with other features and versions leads to one reading', async () => {
    await mountApp();
    // Answered at once: the reading is over before the shell compares what `me` says of B.
    fake.api.config.resolved.mockResolvedValue(resolvedFor(null));
    fake.api.me.get.mockResolvedValue(
      meWith(['core'], { user: 'u2', permissionsVersion: 2, stage: 'restricted' }),
    );
    await tick(31_000);
    expect(configReads()).toBe(2);
    // From here B's own values are what the next answer is compared with.
    fake.api.me.get.mockResolvedValue(
      meWith(['core', ...LAYER], { user: 'u2', permissionsVersion: 2, stage: 'restricted' }),
    );
    await tick(31_000);
    expect(configReads()).toBe(3);
  });

  it('shell personal: a configuration held for nobody known, or for another workspace, is dropped', async () => {
    const { meQuery, queryClient } = await import('../src/api.ts');
    const readMe = () => queryClient.fetchQuery({ ...meQuery(), staleTime: 0 });
    const hold = () => queryClient.setQueryData(['config'], resolvedFor('Week of A') as never);
    const held = () => queryClient.getQueryData(['config']);
    hold();
    await readMe();
    expect(held()).toBeUndefined();
    hold();
    const other = meWith(['core', ...LAYER]);
    fake.api.me.get.mockResolvedValue({ ...other, tenant: { ...other.tenant, id: 't2' } });
    await readMe();
    expect(held()).toBeUndefined();
    // The same user of the same workspace keeps it.
    hold();
    await readMe();
    expect(held()).toBeDefined();
  });
});

/** An answer with the role's app and these own pages. */
const withPages = (...pages: { id: string; title: string; position: number }[]) => {
  const answer = resolvedFor('unused');
  return { ...answer, personal: { ...answer.personal, pages } };
};
const WEEK = { id: '01a2a0eb-d988-7462-a296-0a6f2349fdc3', title: 'My week', position: 0 };
const MONTH = { id: '01a2a0eb-d988-7487-a30c-f8ad4a428266', title: 'My month', position: 1 };
const hrefs = (entries: (string | null)[][]) => entries.map(([, href]) => href);
const PAGE_HREFS = [`/my/${WEEK.id}`, `/my/${MONTH.id}`];

describe('the menu and the own pages', () => {
  it("own pages menu: they stand behind the role's entries, in their order", async () => {
    fake.api.config.resolved.mockResolvedValue(withPages(MONTH, WEEK));
    const app = await mountApp();
    expect(hrefs(app.menu())).toEqual(['/p/page-0', ...PAGE_HREFS]);
    expect(app.menu().map(([label]) => label)).toEqual(['Deals', 'My week', 'My month']);
    // They are no pages of the app: not in its configuration, not among what can be opened.
    const config = (app.shown() as unknown as { config: ResolvedConfig }).config;
    const { openablePages } = await import('@erp/runtime');
    expect(JSON.stringify(config)).not.toContain(WEEK.id);
    expect([...openablePages(config)]).not.toContain(WEEK.id);
    // And the app does not land on one.
    expect(window.location.pathname).not.toContain('/my/');
  });

  it('own pages menu: a page named twice stands once', async () => {
    fake.api.config.resolved.mockResolvedValue(withPages(WEEK, WEEK, MONTH));
    const app = await mountApp();
    expect(hrefs(app.menu())).toEqual(['/p/page-0', ...PAGE_HREFS]);
  });

  it('own pages menu: an entry opens in the app and is the active one', async () => {
    fake.api.config.resolved.mockResolvedValue(withPages(WEEK, MONTH));
    fake.api.personal.pages.get.mockResolvedValue({
      title: 'My week',
      screen: null,
      removed: 0,
      version: 1,
    });
    const app = await mountApp();
    const active = () => app.menu().filter(([, , on]) => on !== null && on !== 'false');
    expect(hrefs(active())).not.toContain(PAGE_HREFS[0]);
    const link = app.host.querySelector<HTMLAnchorElement>(`a[href="${PAGE_HREFS[0]}"]`);
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    await act(async () => {
      link?.dispatchEvent(click);
    });
    // The page is a chunk: it arrives in real time.
    vi.useRealTimers();
    await vi.waitFor(async () => {
      await act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
      expect(fake.api.personal.pages.get).toHaveBeenCalledTimes(1);
    });
    // Not loaded by the browser.
    expect(click.defaultPrevented).toBe(true);
    expect(app.router.state.location.pathname).toBe(PAGE_HREFS[0]);
    expect(fake.api.personal.pages.get.mock.calls[0]?.[0]).toEqual({ id: WEEK.id });
    expect(hrefs(active())).toEqual([PAGE_HREFS[0]]);
  });

  it('own pages menu: without the feature none, though the answer still names them', async () => {
    fake.api.me.get.mockResolvedValue(
      meWith(['core', ...LAYER.filter((key) => key !== 'personal.pages')]),
    );
    fake.api.config.resolved.mockResolvedValue(withPages(WEEK, MONTH));
    const app = await mountApp();
    expect(app.shown()?.personal).toBeDefined();
    expect(hrefs(app.menu())).toEqual(['/p/page-0']);
  });

  it('own pages menu: an answer without `personal` has none', async () => {
    fake.api.config.resolved.mockResolvedValue(resolvedFor(null));
    const app = await mountApp();
    expect(hrefs(app.menu())).toEqual(['/p/page-0']);
  });

  it('own pages menu: the menu follows a change the feed names', async () => {
    fake.api.me.get.mockResolvedValue(meWith(['core', FEED, ...LAYER]));
    fake.api.config.resolved.mockResolvedValue(withPages(WEEK));
    const app = await mountApp();
    fake.api.config.resolved.mockResolvedValue(withPages(WEEK, MONTH));
    fake.api.changes.since.mockResolvedValueOnce(feedAnswer({ subjects: ['personal'] }));
    await tick(61_000);
    expect(hrefs(app.menu())).toEqual(['/p/page-0', ...PAGE_HREFS]);
  });
});
