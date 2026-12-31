// The `/` home redirect and the `/p/<pageId>` pages keep the previous content while their data
// loads (QDSN.8, TDSNS15): the real client router of `src/router.tsx` (set up as in
// page-data-settings.test.tsx: the API client is a fake, the host is a flag) is rendered with the
// real shell and the standard blocks. The fake API's record reads wait for gates the test opens,
// one per record type. `/` with a home page goes there from the route, the previous page and the
// shell staying until the home page has its data; a `/p/` page stays until the next page's
// declared reads have answered, which then draws with its data and without a block's loading text;
// a failed read is the block's own error state; `/` without a home page goes the same way to
// "Today" or the first page of the menu, and to no page of a locked module; `/` for a user with no
// page, the app host, a page that does not open, a signed-out visitor and a locked workspace read
// no page data. A
// `MutationObserver` records every state of the screen. Each test loads the app's modules afresh,
// so the router and the query caches start empty; a hook before the first test has them compiled.
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileAppFirst } from './compile-app.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Gate = { promise: Promise<void>; release: () => void };

const fake = vi.hoisted(() => ({
  host: { app: false },
  /** What `me.get` answers. */
  me: null as unknown,
  /** The home page the resolved configuration names, if any. */
  homePageId: undefined as string | undefined,
  /** The key of the second page: `today` makes it the page "Today". */
  secondKey: 'beta_page',
  /** No page is linked by the menu, so none opens. */
  noMenu: false,
  /** The page a click on a row of the first page opens, if any. */
  rowOpens: undefined as string | undefined,
  /** `me.get` answers `UNAUTHENTICATED` (a signed-out visitor). */
  signedOut: false,
  /** The error code a record read fails with, by `records.list:<typeId>`. */
  failures: {} as Record<string, string>,
  /** The gate of `me.get` or a record read, by `records.list:<typeId>` (missing: not held). */
  gates: {} as Record<string, Gate | null>,
  /** How often each call was made, by `group.procedure` (`records.list:<typeId>` for reads). */
  counts: {} as Record<string, number>,
}));

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as {
  shell: { chooseWorkspace: string; notFoundTitle: string; nothingSetUp: string };
  records: { list: { loading: string; loadFailed: string } };
};

const TYPE_A = '0190a2c4-0000-7000-8000-00000000000a';
const TYPE_B = '0190a2c4-0000-7000-8000-00000000000b';
const TITLE_A = '0190a2c4-0000-7000-8000-0000000000a1';
const TITLE_B = '0190a2c4-0000-7000-8000-0000000000b1';
const PAGE_A = '0190a2c4-0000-7000-8000-0000000000aa';
const PAGE_B = '0190a2c4-0000-7000-8000-0000000000bb';
/** In the configuration, but neither linked nor named by an action: it does not open. */
const PAGE_HIDDEN = '0190a2c4-0000-7000-8000-0000000000cc';
const ROW_A = 'Alpha row one';
const ROW_B = 'Beta row one';
const READ_A = `records.list:${TYPE_A}`;
const READ_B = `records.list:${TYPE_B}`;
const READS = [READ_A, READ_B];

const recordType = (id: string, key: string, title: string) => ({
  id,
  key,
  name: { en: key },
  pluralName: { en: key },
  storage: 'json',
  labelFieldId: title,
  fields: [
    {
      id: title,
      key: `${key}_title`,
      typeId: id,
      type: 'text',
      name: { en: 'Title' },
      order: 10,
      readonly: false,
    },
  ],
  access: {
    read: { allow: true },
    create: { allow: false },
    update: { allow: false },
    delete: { allow: false },
  },
});

const listPage = (
  id: string,
  title: string,
  typeId: string,
  field: string,
  rowOpens?: string | undefined,
) => ({
  id,
  key: title.toLowerCase().replace(/ /g, '_'),
  title: { en: title },
  params: [],
  vars: [],
  root: {
    id: `${id}-list`,
    type: 'list',
    v: 1,
    settings: { typeId, columns: [{ field }], sort: [], pageSize: 25 },
    ...(rowOpens ? { on: { rowClick: { do: 'openPage', pageId: rowOpens } } } : {}),
  },
});

const resolvedConfig = () => ({
  version: 1,
  config: {
    recordTypes: [recordType(TYPE_A, 'x_alpha', TITLE_A), recordType(TYPE_B, 'x_beta', TITLE_B)],
    navigation: fake.noMenu
      ? []
      : [
          { id: 'i-a', key: 'i_a', label: { en: 'Alpha' }, pageId: PAGE_A, children: [] },
          { id: 'i-b', key: 'i_b', label: { en: 'Beta' }, pageId: PAGE_B, children: [] },
        ],
    pages: [
      listPage(PAGE_A, 'Alpha page', TYPE_A, TITLE_A, fake.rowOpens),
      { ...listPage(PAGE_B, 'Beta page', TYPE_B, TITLE_B), key: fake.secondKey },
      listPage(PAGE_HIDDEN, 'Hidden page', TYPE_A, TITLE_A),
    ],
    roles: [],
    heldRoleIds: [],
    grants: {},
    ...(fake.homePageId ? { homePageId: fake.homePageId } : {}),
  },
});

const rowOf = (typeId: string, field: string, id: string, title: string) => ({
  id,
  typeId,
  ownerId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  createdBy: 'u1',
  updatedAt: '2026-01-01T00:00:00.000Z',
  updatedBy: 'u1',
  version: 1,
  values: { [field]: title },
});
const ROWS: Record<string, unknown> = {
  [TYPE_A]: [rowOf(TYPE_A, TITLE_A, 'ra', ROW_A)],
  [TYPE_B]: [rowOf(TYPE_B, TITLE_B, 'rb', ROW_B)],
};

/** The fake `api`: every `api.<group>.<procedure>(input)` counts the call, then answers. */
function fakeApi(): unknown {
  const answer = async (name: string, input: unknown): Promise<unknown> => {
    const typeId = (input as { typeId?: string } | undefined)?.typeId;
    const counted = name === 'records.list' ? `${name}:${typeId}` : name;
    fake.counts[counted] = (fake.counts[counted] ?? 0) + 1;
    // An answer comes from the network: never in the same task as the call.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const fail = (code: string): never => {
      throw Object.assign(new Error(code), { code });
    };
    switch (name) {
      case 'me.get':
        await fake.gates[counted]?.promise;
        if (fake.signedOut) fail('UNAUTHENTICATED');
        return structuredClone(fake.me);
      case 'config.resolved':
        return resolvedConfig();
      case 'branding.get':
        return { name: 'Acme', logoUrl: null };
      case 'tenants.mine':
        return { tenants: [] };
      case 'billing.status':
        return {
          plan: { key: 'gold', name: 'Gold plan' },
          seats: { used: 2, limit: 5 },
          pastDueSince: null,
          lockAt: null,
          locked: true,
          billingUser: false,
          payer: null,
        };
      case 'records.list': {
        await fake.gates[counted]?.promise;
        const code = fake.failures[counted];
        if (code) fail(code);
        return { rows: structuredClone(ROWS[typeId ?? ''] ?? []), nextCursor: null };
      }
      case 'shell.module':
        return {
          key: 'domain',
          labelKey: 'shell:domain.menu',
          aboutKey: 'shell:domain.about',
          icon: 'globe',
          reason: 'plan',
          plans: [],
          current: null,
          canBuy: false,
          payer: null,
        };
      case 'records.labels':
        return {};
      default:
        // A call this test does not stand in for (a page it never draws).
        throw Object.assign(new Error('NOT_FOUND'), { code: 'NOT_FOUND' });
    }
  };
  const group = (groupName: string) =>
    new Proxy(
      {},
      {
        get: (_, procedure) =>
          typeof procedure === 'string'
            ? (input: unknown) => answer(`${groupName}.${procedure}`, input)
            : undefined,
      },
    );
  return new Proxy(
    {},
    { get: (_, name) => (typeof name === 'string' && name !== 'then' ? group(name) : undefined) },
  );
}

vi.mock('@orpc/client', () => ({ createORPCClient: () => fakeApi() }));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => fake.host.app,
}));

const GRANTS = {
  customize: false,
  manageMembers: false,
  'config.edit.pages': false,
  'config.edit.data': false,
  'config.edit.workflows': false,
  'config.edit.roles': false,
  'config.publish': false,
};
const meOf = (over: Record<string, unknown> = {}) => ({
  user: { id: 'u1', email: 'a@b.c', name: 'A' },
  tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
  roles: [],
  grants: GRANTS,
  features: ['core'],
  permissionsVersion: 1,
  configVersion: 1,
  billingAlert: null,
  locked: false,
  support: null,
  ...over,
});

/** What `me.get` answers of the menu when the first page belongs to a locked module. */
const lockedPageA = () => ({
  menu: [
    { key: 'x', labelKey: 'shell:domain.menu', to: '/module/x', locked: 'plan', pageId: PAGE_A },
  ],
  user: [],
  settings: [],
  numbers: [],
});

function gate(): Gate {
  let release: () => void = () => {};
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

let mounted: { root: Root; host: HTMLElement; observer?: MutationObserver } | null = null;

/** True when the element is in the document and neither it nor an ancestor is hidden. */
function visible(element: Element | null | undefined): boolean {
  if (!element?.isConnected) return false;
  for (let node: Element | null = element; node; node = node.parentElement) {
    if (node.hasAttribute('hidden')) return false;
    if ((node as HTMLElement).style?.display === 'none') return false;
    if (getComputedStyle(node).display === 'none') return false;
  }
  return true;
}

/** Some turns of the event loop inside `act`, so the router and React settle. */
async function settle(n = 10): Promise<void> {
  for (let k = 0; k < n; k++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

/** Waits `ms` of real time inside `act`. */
async function pause(ms: number): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

/** One state of the screen. */
type Seen = {
  shell: boolean;
  /** The runtime page on screen (its id), with its title and whether its list shows its row. */
  pageId: string | null;
  title: string | null;
  rows: boolean;
  welcome: boolean;
  text: string;
  /** The address in the browser. */
  path: string;
};

const pageEl = (host: HTMLElement) => host.querySelector('article[data-slot="page"]');
const rowText = (pageId: string | null) =>
  pageId === PAGE_A ? ROW_A : pageId === PAGE_B ? ROW_B : null;

function stateOf(host: HTMLElement): Seen {
  const page = pageEl(host);
  const pageId = visible(page) ? (page?.getAttribute('data-page-id') ?? null) : null;
  const row = rowText(pageId);
  return {
    shell: visible(host.querySelector('[data-slot="app-shell"]')),
    pageId,
    title: pageId ? (page?.querySelector('h1')?.textContent ?? null) : null,
    rows: row !== null && page?.textContent?.includes(row) === true,
    welcome: [...host.querySelectorAll('h1')].some(
      (h) => h.textContent === 'Welcome to Acme' && visible(h),
    ),
    text: host.textContent ?? '',
    path: window.location.pathname,
  };
}

/** The app's modules, loaded afresh, rendered at `path`. */
async function mountApp(path: string) {
  window.history.replaceState(null, '', path);
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClientProvider } = await import('@tanstack/react-query');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { createRoot } = await import('react-dom/client');
  const { queryClient } = await import('../src/api.ts');
  const { router } = await import('../src/router.tsx');
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  mounted = { root, host };
  /** Every state of the screen, recorded from the first render on. */
  const seen: Seen[] = [];
  const observer = new MutationObserver(() => seen.push(stateOf(host)));
  observer.observe(host, { childList: true, subtree: true, characterData: true, attributes: true });
  mounted.observer = observer;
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
  await settle();
  const shell = () => host.querySelector('[data-slot="app-shell"]');
  /** Opens `to` the way an in-app link does, then lets the router settle (held gates stay held). */
  const go = async (to: string) => {
    await act(async () => {
      router.history.push(to);
    });
    await settle();
  };
  const resolved = () => router.state.resolvedLocation?.pathname;
  const now = () => stateOf(host);
  return { host, router, shell, seen, go, resolved, now };
}

/** Waits until the runtime page `pageId` is on screen with its row. */
async function pageWithData(app: Awaited<ReturnType<typeof mountApp>>, pageId: string) {
  await vi.waitFor(() => {
    const state = app.now();
    expect(state.pageId).toBe(pageId);
    expect(state.rows).toBe(true);
  });
}

async function unmount(): Promise<void> {
  if (!mounted) return;
  const { root, host, observer } = mounted;
  observer?.disconnect();
  await act(async () => root.unmount());
  host.remove();
  mounted = null;
}

/** A new app: modules afresh, state reset, `setup` applied. */
async function restart(setup: () => void = () => {}): Promise<void> {
  await unmount();
  vi.resetModules();
  fake.host.app = false;
  fake.me = meOf();
  fake.homePageId = undefined;
  fake.secondKey = 'beta_page';
  fake.noMenu = false;
  fake.rowOpens = undefined;
  fake.signedOut = false;
  fake.failures = {};
  fake.gates = {};
  fake.counts = {};
  setup();
}

// The app, the code of the pages' lists, and the pages that are chunks.
compileAppFirst(
  () => import('../../../packages/blocks/src/blocks/list/Component.tsx'),
  () => import('../src/screens/settings.tsx'),
  () => import('../src/screens/settings.staff-access.tsx'),
  () => import('../src/views/module.tsx'),
);

beforeEach(async () => {
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ colors: {} }), { status: 200 })),
  );
  await restart();
});

afterEach(async () => {
  await unmount();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

/** The record reads made so far: `[read, count]` of those made. */
const pageReads = () => Object.entries(fake.counts).filter(([call]) => READS.includes(call));

/**
 * Every state from `from` on shows the shell and a runtime page with its title and its data:
 * never an empty content area, never a block's loading text.
 */
function expectNoGap(seen: Seen[], from: number, label: string): void {
  const states = seen.slice(from);
  expect(states.length, label).toBeGreaterThan(0);
  for (const state of states) {
    expect(state.shell, label).toBe(true);
    expect(state.pageId, label).not.toBeNull();
    expect(state.title, label).toMatch(/^(Alpha|Beta) page$/);
    expect(state.rows, label).toBe(true);
    expect(state.welcome, label).toBe(false);
    expect(state.text, label).not.toContain(en.records.list.loading);
  }
}

describe('the / home redirect and the /p/ pages load their data first (QDSN.8)', () => {
  it('(a) from another page to / with a home page: the previous page stays, then the home page draws with its data, the history entry replaced', async () => {
    await restart(() => {
      fake.homePageId = PAGE_B;
    });
    const app = await mountApp(`/p/${PAGE_A}`);
    await pageWithData(app, PAGE_A);
    const shell = app.shell();
    const entries = window.history.length;
    fake.gates[READ_B] = gate();
    const from = app.seen.length;

    await app.go('/');
    // The home page's read is held: the previous page, its data and the shell stay.
    expect(fake.counts[READ_B]).toBe(1);
    expect(app.now()).toMatchObject({ pageId: PAGE_A, title: 'Alpha page', rows: true });
    expect(app.resolved()).toBe(`/p/${PAGE_A}`);
    await pause(200);
    expect(app.now()).toMatchObject({ pageId: PAGE_A, rows: true, welcome: false });

    await act(async () => fake.gates[READ_B]?.release());
    await settle();
    await pageWithData(app, PAGE_B);
    expect(app.resolved()).toBe(`/p/${PAGE_B}`);
    expect(window.location.pathname).toBe(`/p/${PAGE_B}`);
    expect(app.shell()).toBe(shell);
    expectNoGap(app.seen, from, 'to / with a home page');
    // The `/` entry was replaced by the home page: one new entry, and back is the previous page.
    expect(window.history.length).toBe(entries + 1);
    await act(async () => app.router.history.back());
    await settle();
    await pageWithData(app, PAGE_A);
    expect(app.resolved()).toBe(`/p/${PAGE_A}`);
  });

  it('(a) a first load of / with a home page draws the home page with its data at first paint', async () => {
    await restart(() => {
      fake.homePageId = PAGE_B;
    });
    const app = await mountApp('/');
    await pageWithData(app, PAGE_B);
    expect(app.resolved()).toBe(`/p/${PAGE_B}`);
    for (const state of app.seen) {
      // Before the shell there is nothing; from the shell on, the home page with its data.
      if (state.shell) {
        expect(state.pageId).toBe(PAGE_B);
        expect(state.rows).toBe(true);
      }
      expect(state.welcome).toBe(false);
      expect(state.text).not.toContain(en.records.list.loading);
    }
  });

  it('(b) / without a home page goes to "Today" with its data, though it is not first in the menu, and reads no other page', async () => {
    await restart(() => {
      fake.secondKey = 'today';
    });
    const app = await mountApp('/');
    await pageWithData(app, PAGE_B);
    expect(app.resolved()).toBe(`/p/${PAGE_B}`);
    expect(app.seen.some((s) => s.welcome || (s.shell && s.pageId !== PAGE_B))).toBe(false);
    expect(pageReads().map(([call]) => call)).toEqual([READ_B]);
  });

  it('(b) / without a home page and without "Today" goes to the first page of the menu that is not locked', async () => {
    let app = await mountApp('/');
    await pageWithData(app, PAGE_A);
    expect(app.resolved()).toBe(`/p/${PAGE_A}`);
    // From another page the same way, the history entry replaced.
    await app.go(`/p/${PAGE_B}`);
    await pageWithData(app, PAGE_B);
    const entries = window.history.length;
    const from = app.seen.length;
    await app.go('/');
    await pageWithData(app, PAGE_A);
    expect(window.location.pathname).toBe(`/p/${PAGE_A}`);
    expect(window.history.length).toBe(entries + 1);
    expectNoGap(app.seen, from, 'to / without a home page');

    // The first page belongs to a locked module, also when it is the home page or "Today".
    for (const homePageId of [undefined, PAGE_A]) {
      await restart(() => {
        fake.homePageId = homePageId;
        fake.me = meOf({ shell: lockedPageA() });
      });
      app = await mountApp('/');
      await pageWithData(app, PAGE_B);
      expect(app.resolved()).toBe(`/p/${PAGE_B}`);
      expect(fake.counts[READ_A]).toBeUndefined();
    }
  });

  it('(b) / without a page shows the welcome text, and the app host the picker, reading no page data', async () => {
    await restart(() => {
      fake.noMenu = true;
    });
    let app = await mountApp('/');
    await vi.waitFor(() => expect(app.now().welcome).toBe(true));
    expect(app.host.textContent).toContain(en.shell.nothingSetUp);
    expect(app.resolved()).toBe('/');
    await settle();
    expect(pageReads()).toEqual([]);

    // From another address to `/`: the welcome text, nothing read for it.
    await restart(() => {
      fake.noMenu = true;
    });
    app = await mountApp(`/p/${PAGE_A}`);
    await vi.waitFor(() => expect(app.host.textContent).toContain(en.shell.notFoundTitle));
    await app.go('/');
    await vi.waitFor(() => expect(app.now().welcome).toBe(true));
    expect(app.resolved()).toBe('/');
    expect(pageReads()).toEqual([]);

    // The app host, even with a home page configured: the picker; no page data, no `me`.
    await restart(() => {
      fake.host.app = true;
      fake.homePageId = PAGE_B;
    });
    app = await mountApp('/');
    await vi.waitFor(() => expect(app.host.textContent).toContain(en.shell.chooseWorkspace));
    expect(app.resolved()).toBe('/');
    await settle();
    expect(pageReads()).toEqual([]);
    expect(fake.counts['me.get'] ?? 0).toBe(0);
  });

  it("(c) from one /p/ page to another: the previous page stays until the next page's reads answered, which then draws with its data", async () => {
    const app = await mountApp(`/p/${PAGE_A}`);
    await pageWithData(app, PAGE_A);
    const shell = app.shell();
    fake.gates[READ_B] = gate();
    const from = app.seen.length;

    await app.go(`/p/${PAGE_B}`);
    expect(fake.counts[READ_B]).toBe(1);
    expect(app.resolved()).toBe(`/p/${PAGE_A}`);
    expect(app.now()).toMatchObject({ pageId: PAGE_A, title: 'Alpha page', rows: true });
    await pause(1200);
    // Past the router's pending delay: still the previous page (no pending view on this route).
    expect(app.now()).toMatchObject({ pageId: PAGE_A, title: 'Alpha page', rows: true });
    expect(app.host.textContent).not.toContain('Beta page');

    await act(async () => fake.gates[READ_B]?.release());
    await settle();
    await pageWithData(app, PAGE_B);
    expect(app.now().title).toBe('Beta page');
    expect(app.resolved()).toBe(`/p/${PAGE_B}`);
    expect(app.shell()).toBe(shell);
    expectNoGap(app.seen, from, 'from one page to another');
    // The first state with the next page already has its data.
    const first = app.seen.slice(from).find((s) => s.pageId === PAGE_B);
    expect(first?.rows).toBe(true);

    // And back: the first page's answer is cached, so it shows at once with its data.
    const back = app.seen.length;
    await app.go(`/p/${PAGE_A}`);
    await pageWithData(app, PAGE_A);
    expectNoGap(app.seen, back, 'back to a visited page');
  });

  it("(c) a sidebar link (the runtime's own navigation) changes the address and the page together, once the next page has its data", async () => {
    const app = await mountApp(`/p/${PAGE_A}`);
    await pageWithData(app, PAGE_A);
    const shell = app.shell();
    fake.gates[READ_B] = gate();
    const link = app.host.querySelector<HTMLAnchorElement>(
      `[data-slot="sidebar"] a[href="/p/${PAGE_B}"]`,
    );
    expect(link).not.toBeNull();
    const from = app.seen.length;

    await act(async () => link?.click());
    await settle();
    // The next page's read is held: the previous page and its address stay.
    expect(fake.counts[READ_B]).toBe(1);
    expect(window.location.pathname).toBe(`/p/${PAGE_A}`);
    expect(app.now()).toMatchObject({ pageId: PAGE_A, title: 'Alpha page', rows: true });

    await act(async () => fake.gates[READ_B]?.release());
    await settle();
    await pageWithData(app, PAGE_B);
    await vi.waitFor(() => expect(app.resolved()).toBe(`/p/${PAGE_B}`));
    expect(window.location.pathname).toBe(`/p/${PAGE_B}`);
    expect(app.shell()).toBe(shell);
    expectNoGap(app.seen, from, 'a sidebar link');
    // Never the next address with the previous page, nor the next page under the previous address.
    for (const state of app.seen.slice(from)) {
      expect(state.pageId === PAGE_B, state.path).toBe(state.path === `/p/${PAGE_B}`);
    }
  });

  it('(c) of two quick sidebar clicks, only the last one opens', async () => {
    const app = await mountApp(`/p/${PAGE_A}`);
    await pageWithData(app, PAGE_A);
    fake.gates[READ_B] = gate();
    const link = (id: string) =>
      app.host.querySelector<HTMLAnchorElement>(`[data-slot="sidebar"] a[href="/p/${id}"]`);
    const from = app.seen.length;
    // To the next page (its read held), then back to this one before it loaded.
    await act(async () => link(PAGE_B)?.click());
    await act(async () => link(PAGE_A)?.click());
    await settle();
    await act(async () => fake.gates[READ_B]?.release());
    await settle();
    await pause(100);
    expect(window.location.pathname).toBe(`/p/${PAGE_A}`);
    expect(app.resolved()).toBe(`/p/${PAGE_A}`);
    expect(app.now()).toMatchObject({ pageId: PAGE_A, rows: true });
    for (const state of app.seen.slice(from)) {
      expect(state.pageId).toBe(PAGE_A);
      expect(state.path).toBe(`/p/${PAGE_A}`);
    }
  });

  it('(c) a sidebar click still loading is dropped when the address changes another way meanwhile', async () => {
    const app = await mountApp(`/p/${PAGE_A}`);
    await pageWithData(app, PAGE_A);
    fake.gates[READ_B] = gate();
    const link = app.host.querySelector<HTMLAnchorElement>(
      `[data-slot="sidebar"] a[href="/p/${PAGE_B}"]`,
    );
    // To the next page (its read held), then to `/` through the router before it loaded: that
    // leads to the first page of the menu, the open one.
    await act(async () => link?.click());
    await settle();
    expect(fake.counts[READ_B]).toBe(1);
    await app.go('/');
    await vi.waitFor(() => expect(app.resolved()).toBe(`/p/${PAGE_A}`));
    await act(async () => fake.gates[READ_B]?.release());
    await settle();
    await pause(100);
    // The late page does not take the user away from where they went.
    expect(window.location.pathname).toBe(`/p/${PAGE_A}`);
    expect(app.resolved()).toBe(`/p/${PAGE_A}`);
    expect(app.now()).toMatchObject({ pageId: PAGE_A, rows: true, welcome: false });
  });

  it("(d) a failed read leaves that block's own error state, never a blank page", async () => {
    await restart(() => {
      fake.failures[READ_B] = 'INTERNAL_SERVER_ERROR';
    });
    const app = await mountApp(`/p/${PAGE_A}`);
    await pageWithData(app, PAGE_A);
    fake.gates[READ_B] = gate();
    const from = app.seen.length;

    await app.go(`/p/${PAGE_B}`);
    expect(app.now()).toMatchObject({ pageId: PAGE_A, rows: true });
    await act(async () => fake.gates[READ_B]?.release());
    await settle();
    await vi.waitFor(() => expect(app.host.textContent).toContain(en.records.list.loadFailed));
    expect(app.now()).toMatchObject({ pageId: PAGE_B, title: 'Beta page', shell: true });
    expect(app.resolved()).toBe(`/p/${PAGE_B}`);
    expect(app.host.textContent).not.toContain('Something went wrong');
    // Never an empty content area: the previous page or the next one, in the shell, throughout.
    for (const state of app.seen.slice(from)) {
      expect(state.shell).toBe(true);
      expect(state.pageId).not.toBeNull();
      expect(state.title).toMatch(/^(Alpha|Beta) page$/);
    }
  });

  it('(e) a signed-out visitor and a locked workspace read no page data and end at /login and /billing', async () => {
    for (const path of ['/', `/p/${PAGE_A}`]) {
      await restart(() => {
        fake.signedOut = true;
        fake.homePageId = PAGE_B;
      });
      let app = await mountApp(path);
      await vi.waitFor(() => expect(app.resolved(), `signed out ${path}`).toBe('/login'));
      await settle();
      expect(pageReads(), `signed out ${path}`).toEqual([]);
      expect(app.shell(), `signed out ${path}`).toBeNull();

      await restart(() => {
        fake.me = meOf({ locked: true });
        fake.homePageId = PAGE_B;
      });
      app = await mountApp(path);
      await vi.waitFor(() => expect(app.resolved(), `locked ${path}`).toBe('/billing'));
      await vi.waitFor(() =>
        expect(
          app.host.querySelector('[data-slot="billing-page"]'),
          `locked ${path}`,
        ).not.toBeNull(),
      );
      await settle();
      expect(pageReads(), `locked ${path}`).toEqual([]);
      expect(fake.counts['config.resolved'] ?? 0, `locked ${path}`).toBe(0);
    }
  });

  it('(f) a page that does not open reads nothing and shows PageNotFound', async () => {
    const app = await mountApp(`/p/${PAGE_A}`);
    await pageWithData(app, PAGE_A);
    const before = pageReads();
    for (const id of [PAGE_HIDDEN, 'no-such-page']) {
      await app.go(`/p/${id}`);
      await vi.waitFor(() =>
        expect(
          [...app.host.querySelectorAll('h1')].some(
            (h) => h.textContent === en.shell.notFoundTitle && visible(h),
          ),
          id,
        ).toBe(true),
      );
      expect(app.resolved(), id).toBe(`/p/${id}`);
      expect(visible(app.shell()), id).toBe(true);
      expect(pageEl(app.host), id).toBeNull();
    }
    await settle();
    expect(pageReads()).toEqual(before);

    // A first load of a page that does not open: the same.
    await restart();
    const cold = await mountApp(`/p/${PAGE_HIDDEN}`);
    await vi.waitFor(() => expect(cold.host.textContent).toContain(en.shell.notFoundTitle));
    await settle();
    expect(pageReads()).toEqual([]);
  });

  it('(g) the page of a locked module reads nothing, from another page and on a first load', async () => {
    // The page is in the configuration and linked, so only the lock keeps its list from being read.
    const lockedB = () =>
      meOf({
        shell: {
          user: [],
          settings: [],
          menu: [
            {
              key: 'domain',
              labelKey: 'shell:domain.menu',
              to: '/module/domain',
              locked: 'plan',
              pageId: PAGE_B,
            },
          ],
          numbers: [],
          ask: false,
        },
      });
    await restart(() => {
      fake.me = lockedB();
    });
    const app = await mountApp(`/p/${PAGE_A}`);
    await pageWithData(app, PAGE_A);
    await app.go(`/p/${PAGE_B}`);
    await vi.waitFor(() => expect(app.resolved()).toBe(`/p/${PAGE_B}`), { timeout: 5000 });
    // The module page stands in its place: it asks what the module is, and nothing of the page.
    await vi.waitFor(() => expect(fake.counts['shell.module']).toBe(1), { timeout: 5000 });
    await settle();
    expect(pageEl(app.host)).toBeNull();
    expect(fake.counts[READ_B]).toBeUndefined();

    await restart(() => {
      fake.me = lockedB();
    });
    const cold = await mountApp(`/p/${PAGE_B}`);
    await vi.waitFor(() => expect(fake.counts['shell.module']).toBe(1), { timeout: 5000 });
    await settle();
    expect(pageEl(cold.host)).toBeNull();
    expect(pageReads()).toEqual([]);
  });

  it('(h) another user in the same page gets a runtime of their own: no row read for the user before stays on screen', async () => {
    const app = await mountApp(`/p/${PAGE_A}`);
    await pageWithData(app, PAGE_A);
    await settle();
    const before = fake.counts[READ_A] ?? 0;
    expect(before).toBeGreaterThan(0);
    // Somebody else signed in in another tab: the shell's next `me` names them. Their own read of
    // the list is held, so whatever is on screen meanwhile was read for the user before.
    const other = meOf({ user: { id: 'u2', email: 'b@b.c', name: 'B' } });
    fake.me = other;
    fake.gates[READ_A] = gate();
    const { meQuery, queryClient } = await import('../src/api.ts');
    await act(async () => {
      queryClient.setQueryData(meQuery().queryKey, other as never);
    });
    await settle();
    expect(app.now().text).not.toContain(ROW_A);
    // Their runtime begins with an empty cache: the list is read again, for them.
    await vi.waitFor(() => expect(fake.counts[READ_A]).toBe(before + 1));
    expect(app.now().text).not.toContain(ROW_A);
    await act(async () => fake.gates[READ_A]?.release());
    await pageWithData(app, PAGE_A);
  });
});

describe("an address of the runtime that another route draws keeps the open page until that route's page is there (QDSN.8)", () => {
  const SETTINGS = '../src/screens/settings.tsx';
  const MODULE = '../src/views/module.tsx';
  const shellOf = (menu: unknown[], settings: unknown[] = []) => ({
    user: [],
    settings,
    menu,
    numbers: [],
    ask: false,
  });
  const entry = (key: string, to: string, more: Record<string, unknown> = {}) => ({
    key,
    labelKey: `shell:${key}.menu`,
    to,
    ...more,
  });

  /** A user with "Settings" in the side menu and something in it. */
  const settingsMe = () =>
    meOf({
      shell: shellOf([entry('settings', '/settings')], [entry('members', '/settings/members')]),
    });

  /** The chunk of a page, held from the next `restart` on: the actual module once it is released. */
  function hold(module: string): Gate & { asked: () => number } {
    const held = gate();
    let asked = 0;
    vi.doMock(module, async () => {
      asked += 1;
      await held.promise;
      // A mock must name what is read of it: a screen need not export these.
      const optional = { entry: undefined, access: undefined, Pending: undefined };
      return { ...optional, ...(await vi.importActual<Record<string, unknown>>(module)) };
    });
    return { ...held, asked: () => asked };
  }
  afterEach(() => {
    vi.doUnmock(SETTINGS);
    vi.doUnmock(MODULE);
  });

  const headings = (host: HTMLElement) =>
    [...host.querySelectorAll('h1')].filter(visible).map((h) => h.textContent);
  const menuLink = (host: HTMLElement, to: string) =>
    host.querySelector<HTMLAnchorElement>(`[data-slot="sidebar"] a[href="${to}"]`);
  /** The first page is open; `seen` holds the states from here on. */
  async function onFirstPage(setup: () => void) {
    await restart(setup);
    const app = await mountApp(`/p/${PAGE_A}`);
    await pageWithData(app, PAGE_A);
    const from = app.seen.length;
    return { ...app, since: () => app.seen.slice(from) };
  }
  /** The next route asks who the user is again, and that answer is held. */
  async function holdMe(): Promise<void> {
    const { meQuery, queryClient } = await import('../src/api.ts');
    await queryClient.invalidateQueries({ queryKey: meQuery().queryKey, refetchType: 'none' });
    fake.gates['me.get'] = gate();
  }
  const releaseMe = async () => {
    await act(async () => fake.gates['me.get']?.release());
    await settle();
  };
  /** One step back or forward in the browser's history. */
  const step = async (app: { router: { history: { go: (n: number) => void } } }, n: 1 | -1) => {
    await act(async () => app.router.history.go(n));
    await settle();
  };
  /** Whether the second page is open in a drawer, which is drawn outside the shell's element. */
  const drawer = () => document.querySelector('[data-slot="drawer-page"]') !== null;
  const firstPage = { shell: true, pageId: PAGE_A, title: 'Alpha page', rows: true };
  /** Each state is the first page with its rows, or, from one on, the next page; no gap between. */
  function expectOneChange(states: Seen[], next: (state: Seen) => boolean): void {
    const at = states.findIndex((s) => s.pageId !== PAGE_A);
    expect(at).toBeGreaterThanOrEqual(0);
    for (const state of states.slice(0, at)) expect(state).toMatchObject(firstPage);
    for (const state of states.slice(at)) {
      expect(state.shell).toBe(true);
      expect(next(state), state.text).toBe(true);
    }
  }

  it('"Settings" of the side menu: never "Page not found" while its chunk loads', async () => {
    let chunk = hold(SETTINGS);
    const app = await onFirstPage(() => {
      chunk = hold(SETTINGS);
      fake.me = meOf({
        shell: shellOf(
          [entry('settings', '/settings', { group: 'admin' })],
          [entry('members', '/settings/members')],
        ),
      });
    });
    await act(async () => menuLink(app.host, '/settings')?.click());
    await settle();
    await vi.waitFor(() => expect(chunk.asked()).toBe(1));
    expect(window.location.pathname).toBe('/settings');
    expect(app.resolved()).toBe(`/p/${PAGE_A}`);
    expect(app.now()).toMatchObject(firstPage);

    await act(async () => chunk.release());
    await settle();
    await vi.waitFor(() => expect(headings(app.host)).toEqual(['Settings']));
    expect(app.resolved()).toBe('/settings');
    expect(app.host.querySelector('[data-setting="members"]')).not.toBeNull();
    for (const state of app.since()) expect(state.text).not.toContain(en.shell.notFoundTitle);
    expectOneChange(app.since(), (s) => s.text.includes('Members'));
  });

  it('a locked module of the side menu: the open page, then its module page with the lock', async () => {
    let chunk = hold(MODULE);
    const app = await onFirstPage(() => {
      chunk = hold(MODULE);
      fake.me = meOf({ shell: shellOf([entry('domain', '/module/domain', { locked: 'plan' })]) });
    });
    await act(async () => menuLink(app.host, '/module/domain')?.click());
    await settle();
    await vi.waitFor(() => expect(chunk.asked()).toBe(1));
    expect(app.now()).toMatchObject(firstPage);

    await act(async () => chunk.release());
    await settle();
    await vi.waitFor(() => expect(headings(app.host)).toEqual(['Domain']));
    expect(app.host.querySelector('[data-slot="module-page"]')?.textContent).toContain(
      'Not in your plan',
    );
    expect(app.resolved()).toBe('/module/domain');
    for (const state of app.since()) expect(state.text).not.toContain(en.shell.notFoundTitle);
    expectOneChange(app.since(), (s) => s.pageId === null);
  });

  it("an action that opens a locked module's page: the open page, then the module page in its place", async () => {
    let chunk = hold(MODULE);
    const app = await onFirstPage(() => {
      chunk = hold(MODULE);
      fake.rowOpens = PAGE_B;
      fake.me = meOf({
        shell: shellOf([entry('domain', '/module/domain', { locked: 'plan', pageId: PAGE_B })]),
      });
    });
    const row = [...app.host.querySelectorAll<HTMLElement>('td, button')].find((el) =>
      el.textContent?.includes(ROW_A),
    );
    await act(async () => row?.click());
    await settle();
    await vi.waitFor(() => expect(chunk.asked()).toBe(1));
    expect(window.location.pathname).toBe(`/p/${PAGE_B}`);
    expect(app.now()).toMatchObject(firstPage);

    await act(async () => chunk.release());
    await settle();
    await vi.waitFor(() => expect(headings(app.host)).toEqual(['Domain']));
    expect(app.resolved()).toBe(`/p/${PAGE_B}`);
    expect(fake.counts[READ_B]).toBeUndefined();
    // Never an empty content area while the chunk of the module page loads.
    expectOneChange(app.since(), (s) => s.pageId === null && s.text.length > 0);
  });

  it('"Settings" right after a page of the side menu whose route still loads: that page stays, not the one before', async () => {
    let chunk = hold(SETTINGS);
    const app = await onFirstPage(() => {
      chunk = hold(SETTINGS);
      fake.me = settingsMe();
    });
    await holdMe();
    await act(async () => menuLink(app.host, `/p/${PAGE_B}`)?.click());
    await pageWithData(app, PAGE_B);
    expect(app.resolved()).toBe(`/p/${PAGE_A}`);
    const from = app.seen.length;

    await act(async () => menuLink(app.host, '/settings')?.click());
    await settle();
    expect(window.location.pathname).toBe('/settings');
    expect(app.now()).toMatchObject({ pageId: PAGE_B, title: 'Beta page', rows: true });
    await act(async () => {
      fake.gates['me.get']?.release();
      chunk.release();
    });
    await settle();
    await vi.waitFor(() => expect(headings(app.host)).toEqual(['Settings']));
    for (const state of app.seen.slice(from)) {
      expect(state.pageId).not.toBe(PAGE_A);
      expect(state.text).not.toContain(en.shell.notFoundTitle);
    }
  });

  it('a page left with Back before its route loaded does not come back while "Settings" loads', async () => {
    let chunk = hold(SETTINGS);
    const app = await onFirstPage(() => {
      chunk = hold(SETTINGS);
      fake.me = settingsMe();
    });
    await holdMe();
    await act(async () => menuLink(app.host, `/p/${PAGE_B}`)?.click());
    await pageWithData(app, PAGE_B);
    await step(app, -1);
    expect(app.now()).toMatchObject({ ...firstPage, path: `/p/${PAGE_A}` });
    const from = app.seen.length;

    await act(async () => menuLink(app.host, '/settings')?.click());
    await settle();
    expect(app.now()).toMatchObject({ ...firstPage, path: '/settings' });
    chunk.release();
    await releaseMe();
    await vi.waitFor(() => expect(headings(app.host)).toEqual(['Settings']));
    expectOneChange(app.seen.slice(from), (s) => s.text.includes('Members'));
  });

  it('a page left with Back does not come back with another Back, to a page of another route', async () => {
    const app = await onFirstPage(() => {
      fake.me = settingsMe();
    });
    await app.go('/settings');
    await vi.waitFor(() => expect(headings(app.host)).toEqual(['Settings']));
    await act(async () => menuLink(app.host, `/p/${PAGE_A}`)?.click());
    await pageWithData(app, PAGE_A);
    await vi.waitFor(() => expect(app.resolved()).toBe(`/p/${PAGE_A}`));
    await holdMe();
    await act(async () => menuLink(app.host, `/p/${PAGE_B}`)?.click());
    await pageWithData(app, PAGE_B);
    await step(app, -1);
    expect(app.now()).toMatchObject({ ...firstPage, path: `/p/${PAGE_A}` });
    const from = app.seen.length;

    await step(app, -1);
    expect(app.now()).toMatchObject({ ...firstPage, path: '/settings' });
    await releaseMe();
    await vi.waitFor(() => expect(headings(app.host)).toEqual(['Settings']));
    expectOneChange(app.seen.slice(from), (s) => s.pageId === null);
  });

  it('a drawer closed with Back does not open again while "Settings" loads', async () => {
    const app = await onFirstPage(() => {
      fake.me = settingsMe();
    });
    await app.go(`/p/${PAGE_A}?drawer=${PAGE_B}`);
    await vi.waitFor(() => expect(drawer()).toBe(true));
    expect(app.router.state.resolvedLocation?.href).toContain('drawer=');
    await holdMe();
    await step(app, -1);
    await vi.waitFor(() => expect(drawer()).toBe(false));

    await act(async () => app.router.history.push('/settings'));
    await settle();
    expect(app.now()).toMatchObject({ ...firstPage, path: '/settings' });
    expect(drawer()).toBe(false);
    await releaseMe();
    await vi.waitFor(() => expect(headings(app.host)).toEqual(['Settings']));
  });

  it('an open drawer stays while "Settings" loads, then goes with its page', async () => {
    let chunk = hold(SETTINGS);
    const app = await onFirstPage(() => {
      chunk = hold(SETTINGS);
      fake.me = settingsMe();
    });
    await app.go(`/p/${PAGE_A}?drawer=${PAGE_B}`);
    await vi.waitFor(() => expect(drawer()).toBe(true));
    await act(async () => menuLink(app.host, '/settings')?.click());
    await settle();
    expect(window.location.pathname).toBe('/settings');
    expect(app.resolved()).toBe(`/p/${PAGE_A}`);
    expect(drawer()).toBe(true);
    await act(async () => chunk.release());
    await vi.waitFor(() => expect(headings(app.host)).toEqual(['Settings']));
    await vi.waitFor(() => expect(drawer()).toBe(false));
  });

  it('a path that does not exist, under one that does, takes the page before it away with its drawer and its mark in the menu', async () => {
    for (const to of [`/p/${PAGE_B}/more`, '/settings/nope', '/module/x/y']) {
      const app = await onFirstPage(() => {
        fake.me = settingsMe();
      });
      const marked = () => menuLink(app.host, `/p/${PAGE_A}`)?.getAttribute('aria-current');
      expect(marked(), to).toBe('page');
      await app.go(`/p/${PAGE_A}?drawer=${PAGE_B}`);
      await vi.waitFor(() => expect(drawer(), to).toBe(true));
      await app.go(to);
      await vi.waitFor(() => expect(headings(app.host), to).toEqual([en.shell.notFoundTitle]));
      await vi.waitFor(() => expect(drawer(), to).toBe(false));
      expect(marked(), to).toBeNull();
    }
  });

  it('a page whose address ends with a slash comes back with Forward, and with Back from another route', async () => {
    const slash = `/p/${PAGE_B}/`;
    const app = await onFirstPage(() => {
      fake.me = meOf({
        shell: shellOf(
          [entry('domain', slash), entry('settings', '/settings')],
          [entry('members', '/settings/members')],
        ),
      });
    });
    await act(async () => menuLink(app.host, slash)?.click());
    await pageWithData(app, PAGE_B);
    await step(app, -1);
    await pageWithData(app, PAGE_A);
    await step(app, 1);
    expect(window.location.pathname).toBe(slash);
    await pageWithData(app, PAGE_B);

    await act(async () => menuLink(app.host, '/settings')?.click());
    await vi.waitFor(() => expect(headings(app.host)).toEqual(['Settings']));
    await vi.waitFor(() => expect(app.resolved()).toBe('/settings'));
    const from = app.seen.length;
    await step(app, -1);
    await pageWithData(app, PAGE_B);
    for (const state of app.seen.slice(from)) {
      expect(state.text).not.toContain(en.shell.notFoundTitle);
    }
  });

  it('Forward to a page the side menu opened before waits for its route, like any other step', async () => {
    const app = await onFirstPage(() => {});
    await act(async () => menuLink(app.host, `/p/${PAGE_B}`)?.click());
    await pageWithData(app, PAGE_B);
    await vi.waitFor(() => expect(app.resolved()).toBe(`/p/${PAGE_B}`));
    await step(app, -1);
    await vi.waitFor(() => expect(app.resolved()).toBe(`/p/${PAGE_A}`));
    await pageWithData(app, PAGE_A);
    await holdMe();
    const from = app.seen.length;

    await step(app, 1);
    expect(app.now()).toMatchObject({ ...firstPage, path: `/p/${PAGE_B}` });
    await releaseMe();
    await pageWithData(app, PAGE_B);
    expectOneChange(app.seen.slice(from), (s) => s.pageId === PAGE_B && s.rows);
  });

  it('a page the runtime opens with parameters is drawn with its address, a path under a page once its route is there', async () => {
    // A slash of the query is no part of the path.
    const withQuery = `/p/${PAGE_B}?from=a/b`;
    const under = `/p/${PAGE_B}/more`;
    const app = await onFirstPage(() => {
      fake.me = meOf({ shell: shellOf([entry('settings', withQuery), entry('domain', under)]) });
    });
    await holdMe();
    await act(async () => menuLink(app.host, under)?.click());
    await settle();
    expect(app.now()).toMatchObject({ ...firstPage, path: under });

    await act(async () => menuLink(app.host, withQuery)?.click());
    await settle();
    expect(window.location.search).toBe('?from=a/b');
    expect(app.resolved()).toBe(`/p/${PAGE_A}`);
    expect(app.now()).toMatchObject({ pageId: PAGE_B, title: 'Beta page', rows: true });
    await releaseMe();
    await vi.waitFor(() => expect(app.resolved()).toBe(`/p/${PAGE_B}`));
    for (const state of app.since()) expect(state.text).not.toContain(en.shell.notFoundTitle);
  });

  it('an address that does not exist, or is not the user\'s, says "Page not found"', async () => {
    const cases = [
      // Without a route of its own the address is the root's: no shell around it.
      { name: 'no route', to: '/nowhere', inShell: false },
      { name: 'a path under a page', to: `/p/${PAGE_B}/more`, inShell: true },
      { name: 'no such page', to: '/p/no-such-page', inShell: true },
      // The screen follows the entry of the members, which this user does not have.
      { name: 'a closed screen', to: '/settings/staff-access', inShell: true },
    ];
    for (const { name, to, inShell } of cases) {
      const app = await onFirstPage(() => {
        fake.me = meOf({ shell: shellOf([entry('settings', to)]) });
      });
      await act(async () => menuLink(app.host, to)?.click());
      await vi.waitFor(() => expect(headings(app.host), name).toEqual([en.shell.notFoundTitle]));
      await vi.waitFor(() => expect(app.resolved(), name).toBe(to));
      await settle();
      expect(headings(app.host), name).toEqual([en.shell.notFoundTitle]);
      expect(visible(app.shell()), name).toBe(inShell);
    }
  });
});
