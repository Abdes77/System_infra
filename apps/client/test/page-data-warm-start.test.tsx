// A start from the device copy under QDSN.8's `/p/` loader (T13A, TDSNS14a): the real client
// router of `src/router.tsx` with the real shell and the standard blocks (set up as in
// page-data-pages.test.tsx: the API client is a fake, the host is a flag), started the way
// `main.tsx` starts it (`startDevice`, then `preloadStartScreen`) from a profile stored in an
// in-memory IndexedDB (fake-indexeddb, through the runtime's test helper). The fake API's record
// reads wait for gates the test opens. The first `/p/` load of a start from the copy waits for no
// read: (w1) the stored rows are on screen at the first paint while the list read is held, and
// neither `me.get` nor `config.resolved` was asked before them, also from `/` with a home page;
// (w2) a boot without stored rows for the page (none stored, or stored under an old role) draws
// the page and its list block at once while the read is held; (w3) after that first page, a
// navigation to another page keeps the previous page until its read answered (QDSN.8). A
// `MutationObserver` records every state of the screen. Each test loads the app's modules afresh.
import { readFileSync } from 'node:fs';
import { importDeviceKey, openDeviceStore, wipeAllDeviceCopies } from '@erp/runtime';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listKey } from '../../../packages/runtime/src/data/keys.ts';
import { rawKey } from '../../../packages/runtime/test/device/fake-idb.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Gate = { promise: Promise<void>; release: () => void };

const fake = vi.hoisted(() => ({
  /** What `me.get` answers. */
  me: null as unknown,
  /** The home page the resolved configuration names, if any. */
  homePageId: undefined as string | undefined,
  /** What `device.open` answers (none: the call fails). */
  deviceOpen: null as unknown,
  /** The gate of a record read, by `records.list:<typeId>` (missing: not held). */
  gates: {} as Record<string, Gate | null>,
  /** How often each call was made, by `group.procedure` (`records.list:<typeId>` for reads). */
  counts: {} as Record<string, number>,
}));

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as {
  records: { list: { loading: string } };
};

const TENANT = 't1';
const PROFILE = 't1:u1';
const STORE_ID = 'AAAAAAAAAAAAAAAAAAAAAA';
const DIGEST = 'digest-alpha-0001';
const TYPE_A = '0190a2c4-0000-7000-8000-00000000000a';
const TYPE_B = '0190a2c4-0000-7000-8000-00000000000b';
const TITLE_A = '0190a2c4-0000-7000-8000-0000000000a1';
const TITLE_B = '0190a2c4-0000-7000-8000-0000000000b1';
const PAGE_A = '0190a2c4-0000-7000-8000-0000000000aa';
const PAGE_B = '0190a2c4-0000-7000-8000-0000000000bb';
const ROW_A = 'Alpha row one';
const ROW_B = 'Beta row one';
const READ_A = `records.list:${TYPE_A}`;
const READ_B = `records.list:${TYPE_B}`;
/** The key the list block of page A reads under (its declared read: no filter, no sort, 25). */
const LIST_A = listKey(TENANT, { typeId: TYPE_A, sort: [], limit: 25 });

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

const listPage = (id: string, title: string, typeId: string, field: string) => ({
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
  },
});

const resolvedConfig = () => ({
  version: 1,
  config: {
    recordTypes: [recordType(TYPE_A, 'x_alpha', TITLE_A), recordType(TYPE_B, 'x_beta', TITLE_B)],
    navigation: [
      { id: 'i-a', key: 'i_a', label: { en: 'Alpha' }, pageId: PAGE_A, children: [] },
      { id: 'i-b', key: 'i_b', label: { en: 'Beta' }, pageId: PAGE_B, children: [] },
    ],
    pages: [
      listPage(PAGE_A, 'Alpha page', TYPE_A, TITLE_A),
      listPage(PAGE_B, 'Beta page', TYPE_B, TITLE_B),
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
const ROWS: Record<string, unknown[]> = {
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
        await fake.gates[name]?.promise;
        return structuredClone(fake.me);
      case 'connections.list':
        return { connections: [] };
      case 'connections.types':
        return { types: [] };
      case 'config.resolved':
        return resolvedConfig();
      case 'branding.get':
        return { name: 'Acme', logoUrl: null };
      case 'device.open':
        return fake.deviceOpen ? structuredClone(fake.deviceOpen) : fail('NOT_FOUND');
      case 'records.list':
        await fake.gates[counted]?.promise;
        return { rows: structuredClone(ROWS[typeId ?? ''] ?? []), nextCursor: null };
      case 'records.labels':
        return {};
      default:
        // A call this test does not stand in for.
        return fail('NOT_FOUND');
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
  isAppHost: () => false,
}));

const meOf = (over: Record<string, unknown> = {}) => ({
  user: { id: 'u1', email: 'a@b.c', name: 'A' },
  tenant: { id: TENANT, name: 'Acme', subdomain: 'acme' },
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
  features: ['core', 'device.copy'],
  permissionsVersion: 1,
  configVersion: 1,
  billingAlert: null,
  locked: false,
  support: null,
  ...over,
});

function gate(): Gate {
  let release: () => void = () => {};
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

/**
 * Stores the profile of `t1:u1` as a past visit of page A left it: `me` and the configuration,
 * and with `rows` the list of page A; the last screen is page A. Returns the key `device.open`
 * hands out for it.
 */
async function storeProfile(rows: boolean): Promise<string> {
  const { raw } = rawKey();
  const store = await openDeviceStore(PROFILE, await importDeviceKey(raw));
  await store.setProfile({ storeId: STORE_ID, branding: null });
  const versions = { permissionsVersion: 1, configVersion: 1, items: [], digest: null };
  expect(await store.put(['me'], 'me', null, meOf(), versions)).toBe(true);
  expect(await store.put(['config'], 'config', null, resolvedConfig(), versions)).toBe(true);
  const keys: unknown[][] = [['me'], ['config']];
  if (rows) {
    const value = { pages: [{ rows: ROWS[TYPE_A], nextCursor: null }], pageParams: [null] };
    const items = [{ t: TYPE_A, i: 'ra', v: 1 }];
    expect(
      await store.put(LIST_A, 'list', TYPE_A, value, { ...versions, items, digest: DIGEST }),
    ).toBe(true);
    keys.push([...LIST_A]);
  }
  await store.writeLastScreen({ path: `/p/${PAGE_A}`, keys });
  await store.writeIndex();
  return raw;
}

/** What `device.open` answers for the stored profile: nothing of type A changed since. */
const openAnswer = (raw: string, me = meOf()) => ({
  mode: 'device',
  storeId: STORE_ID,
  key: raw,
  fresh: false,
  me,
  types: [{ typeId: TYPE_A, digest: DIGEST, offDevice: [] }],
  same: [{ typeId: TYPE_A, ids: ['ra'] }],
  changed: [],
  checkedAt: '2026-12-18T00:00:00.000Z',
});

let mounted: {
  root: Root;
  host: HTMLElement;
  observer?: MutationObserver;
  /** Stops the app's device copy from writing (so nothing of it reaches the next test). */
  stopCopy?: () => Promise<void>;
} | null = null;

/** True when the element is in the document and neither it nor an ancestor is hidden. */
function visible(element: Element | null | undefined): boolean {
  if (!element?.isConnected) return false;
  for (let node: Element | null = element; node; node = node.parentElement) {
    if (node.hasAttribute('hidden')) return false;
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
  /** The list block of the page is in the content area. */
  list: boolean;
  text: string;
  /** `me.get` and `config.resolved` calls made by then. */
  asked: number;
};

function stateOf(host: HTMLElement): Seen {
  const page = host.querySelector('article[data-slot="page"]');
  const pageId = visible(page) ? (page?.getAttribute('data-page-id') ?? null) : null;
  const row = pageId === PAGE_A ? ROW_A : pageId === PAGE_B ? ROW_B : null;
  return {
    shell: visible(host.querySelector('[data-slot="app-shell"]')),
    pageId,
    title: pageId ? (page?.querySelector('h1')?.textContent ?? null) : null,
    rows: row !== null && page?.textContent?.includes(row) === true,
    list: visible(page?.querySelector('[data-slot="list-block"]')),
    text: host.textContent ?? '',
    asked: (fake.counts['me.get'] ?? 0) + (fake.counts['config.resolved'] ?? 0),
  };
}

/**
 * The app's modules, loaded afresh and started as `main.tsx` starts them (the device copy first,
 * then the code of the start screen's blocks), rendered at `path`.
 */
async function startApp(path: string) {
  window.history.replaceState(null, '', path);
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClientProvider } = await import('@tanstack/react-query');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { createRoot } = await import('react-dom/client');
  const { queryClient } = await import('../src/api.ts');
  const device = await import('../src/device.ts');
  const { router } = await import('../src/router.tsx');
  const { loadBlocks, registry } = await import('../src/views/shell.tsx');
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  await device.startDevice();
  await device.preloadStartScreen(registry, undefined, loadBlocks());
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  mounted = { root, host, stopCopy: device.stopDeviceCopy };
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
  /** Opens `to` the way an in-app link does, then lets the router settle (held gates stay held). */
  const go = async (to: string) => {
    await act(async () => {
      router.history.push(to);
    });
    await settle();
  };
  const resolved = () => router.state.resolvedLocation?.pathname;
  const now = () => stateOf(host);
  return { host, device, router, seen, go, resolved, now };
}

async function unmount(): Promise<void> {
  if (!mounted) return;
  const { root, host, observer, stopCopy } = mounted;
  observer?.disconnect();
  await act(async () => root.unmount());
  host.remove();
  await stopCopy?.();
  mounted = null;
}

beforeEach(async () => {
  await unmount();
  vi.resetModules();
  await wipeAllDeviceCopies();
  fake.me = meOf();
  fake.homePageId = undefined;
  fake.deviceOpen = null;
  fake.gates = {};
  fake.counts = {};
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ colors: {} }), { status: 200 })),
  );
});

afterEach(async () => {
  for (const g of Object.values(fake.gates)) g?.release();
  await unmount();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

/**
 * Every state with the shell shows page A, and its list block, whenever it is there, with the
 * stored row and never a loading text; neither `me.get` nor `config.resolved` was asked before the
 * stored row was on screen. (`preloadStartScreen` waits at most `START_BLOCKS_WAIT_MS` for the
 * block's code, so on a busy machine the page may come a moment before its list.)
 */
function expectStoredRowsAtFirstPaint(seen: Seen[]): void {
  const shown = seen.filter((s) => s.shell);
  expect(shown.length).toBeGreaterThan(0);
  for (const state of shown) {
    expect(state).toMatchObject({ pageId: PAGE_A, title: 'Alpha page' });
    expect(state.text).not.toContain(en.records.list.loading);
    if (state.list) expect(state.rows).toBe(true);
  }
  expect(shown.find((s) => s.rows)?.asked).toBe(0);
}

/** Waits up to 5 s (a busy machine) until the screen matches `state`. */
const until = (app: { now: () => Seen }, state: Partial<Seen>) =>
  vi.waitFor(() => expect(app.now()).toMatchObject(state), { timeout: 5000 });

// Each case starts the app from a stored profile; on a busy machine that takes a few seconds.
describe('a start from the device copy under the /p/ loader (T13A, QDSN.8, TDSNS14a)', {
  timeout: 20_000,
}, () => {
  it('(w1) the stored rows are drawn at the first paint of /p/<page> while the list read is held', async () => {
    fake.deviceOpen = openAnswer(await storeProfile(true));
    fake.gates[READ_A] = gate();
    const app = await startApp(`/p/${PAGE_A}`);
    expect(app.device.currentDeviceBoot()).not.toBeNull();

    await until(app, { pageId: PAGE_A, rows: true });
    // The route resolved, and the read is still held: the loader waited for nothing.
    expect(app.resolved()).toBe(`/p/${PAGE_A}`);
    expectStoredRowsAtFirstPaint(app.seen);
    await pause(200);
    expect(app.now()).toMatchObject({ pageId: PAGE_A, rows: true });
    expect(fake.counts['device.open']).toBe(1);
  });

  it('(w1) from / with a home page, the start reaches /p/<home> with its stored rows under the same rule', async () => {
    fake.homePageId = PAGE_A;
    fake.deviceOpen = openAnswer(await storeProfile(true));
    fake.gates[READ_A] = gate();
    const app = await startApp('/');

    await until(app, { pageId: PAGE_A, rows: true });
    expect(app.resolved()).toBe(`/p/${PAGE_A}`);
    expect(window.location.pathname).toBe(`/p/${PAGE_A}`);
    // `preloadStartScreen` loads the code of the blocks at the start's own address (`/`), so the
    // home page's list may come a moment after the page: then with its stored rows, no loading
    // text, and nothing of `me.get` or `config.resolved` asked before.
    expectStoredRowsAtFirstPaint(app.seen);
  });

  it('(w2) a boot without stored rows for the page draws the page and its list block at once while the read is held', async () => {
    fake.deviceOpen = openAnswer(await storeProfile(false));
    fake.gates[READ_A] = gate();
    const app = await startApp(`/p/${PAGE_A}`);
    expect(app.device.currentDeviceBoot()).not.toBeNull();

    await until(app, { pageId: PAGE_A, list: true });
    expect(app.resolved()).toBe(`/p/${PAGE_A}`);
    expect(app.now().rows).toBe(false);
    expect(fake.counts[READ_A]).toBeGreaterThan(0);

    // And once the read answers, its rows.
    await act(async () => fake.gates[READ_A]?.release());
    await until(app, { pageId: PAGE_A, rows: true });
  });

  it('(w2) after a role change the rows stored under the old role are not shown, and the page and its block draw at once', async () => {
    const promoted = meOf({ permissionsVersion: 2 });
    fake.me = promoted;
    fake.deviceOpen = openAnswer(await storeProfile(true), promoted);
    fake.gates[READ_A] = gate();
    const app = await startApp(`/p/${PAGE_A}`);
    expect(app.device.currentDeviceBoot()).not.toBeNull();

    await until(app, { pageId: PAGE_A, list: true });
    expect(app.resolved()).toBe(`/p/${PAGE_A}`);
    await pause(200);
    // Nothing stored under the old role is on screen, at any moment.
    for (const state of app.seen) expect(state.rows).toBe(false);
    expect(app.now()).toMatchObject({ pageId: PAGE_A, list: true, rows: false });
  });

  it('(w3) after the first page, a navigation to another /p/ page keeps the previous page until its read answered', async () => {
    fake.deviceOpen = openAnswer(await storeProfile(true));
    fake.gates[READ_A] = gate();
    const app = await startApp(`/p/${PAGE_A}`);
    await until(app, { pageId: PAGE_A, rows: true });
    await act(async () => fake.gates[READ_A]?.release());
    await settle();
    expect(app.device.currentDeviceBoot()).not.toBeNull();

    fake.gates[READ_B] = gate();
    const from = app.seen.length;
    await app.go(`/p/${PAGE_B}`);
    expect(fake.counts[READ_B]).toBe(1);
    expect(app.resolved()).toBe(`/p/${PAGE_A}`);
    expect(app.now()).toMatchObject({ pageId: PAGE_A, title: 'Alpha page', rows: true });
    await pause(1200);
    // Past the router's pending delay: still the previous page.
    expect(app.now()).toMatchObject({ pageId: PAGE_A, title: 'Alpha page', rows: true });
    expect(app.host.textContent).not.toContain('Beta page');

    await act(async () => fake.gates[READ_B]?.release());
    await settle();
    await until(app, { pageId: PAGE_B, rows: true });
    expect(app.resolved()).toBe(`/p/${PAGE_B}`);
    // Never an empty content area or a loading text on the way.
    for (const state of app.seen.slice(from)) {
      expect(state.shell).toBe(true);
      expect(state.pageId).not.toBeNull();
      expect(state.rows).toBe(true);
      expect(state.text).not.toContain(en.records.list.loading);
    }
  });

  it('(w4) a stored me without shell shows /settings/connections after the fresh answer, never "Page not found" before it', async () => {
    const grants = { ...meOf().grants, 'config.edit.workflows': true };
    const old = meOf({ grants, features: ['core', 'device.copy', 'connectors.core'] });
    fake.deviceOpen = openAnswer(await storeProfile(false), old);
    fake.me = {
      ...old,
      shell: {
        user: [],
        settings: [
          { key: 'connections', labelKey: 'connectors:menu', to: '/settings/connections' },
        ],
        menu: [{ key: 'settings', labelKey: 'shell:settings.menu', to: '/settings' }],
        numbers: [],
        ask: false,
      },
    };
    fake.gates['me.get'] = gate();
    const app = await startApp('/settings/connections');
    const section = () => app.host.querySelector('section[aria-labelledby="connections-title"]');
    await vi.waitFor(() => expect(fake.counts['me.get']).toBeGreaterThan(0), { timeout: 5000 });
    // The stored answer cannot say: nothing is decided, and nothing of the page is read.
    await pause(1200);
    expect(section()).toBeNull();
    expect(fake.counts['connections.list']).toBeUndefined();

    await act(async () => fake.gates['me.get']?.release());
    await vi.waitFor(() => expect(visible(section())).toBe(true), { timeout: 5000 });
    for (const state of app.seen) expect(state.text).not.toContain('Page not found');
  });
});
