// The builder opens ready (QNAV2.1 to QNAV2.4): the real client router of `src/router.tsx` (set
// up as in navigation.test.tsx: the API client is a fake, the host is a flag) is rendered with the
// real shell and the real `@erp/builder`, whose download the test holds (the module is mocked by a
// factory that waits for a gate, then gives the actual module). The fake API's `builder.draftGet`
// waits for a gate of its own. While the builder's code or its draft loads, the previous page and
// the shell stay; the builder then draws with its draft on its first paint, never its loading
// text; a user the page does not let in, a locked workspace, a signed-out user and the app host
// cause no download and no draft call. The fake stands in for the API link too: an answer of
// `UNAUTHENTICATED` raises the app's "session ended" event, as the link's interceptor does. Each
// test loads the app's modules afresh, so the router, the query cache and the chunk start empty.
import { readFileSync } from 'node:fs';
import { act, createElement, StrictMode } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileAppFirst } from './compile-app.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Gate = { promise: Promise<void>; release: () => void; fail: () => void };

const fake = vi.hoisted(() => ({
  host: { app: false },
  /** What `me.get` answers. */
  me: null as unknown,
  /** What `builder.draftGet` answers, or the error code it fails with. */
  draft: null as unknown,
  draftFailure: null as string | null,
  /** Set once a call answered `UNAUTHENTICATED`: from then on `me.get` answers it too. */
  sessionEnded: false,
  /** `me.get` answers `UNAUTHENTICATED` from the start (a signed-out visitor). */
  signedOut: false,
  /** The gate of the builder's chunk and of the draft call (null: not held). */
  chunkGate: null as Gate | null,
  draftGate: null as Gate | null,
  /** The gate of the answer to a save of the draft (null: not held). */
  applyGate: null as Gate | null,
  /** How often the builder's chunk was asked for. */
  chunkRequests: 0,
  /** How often each call was made, by `group.procedure`. */
  counts: {} as Record<string, number>,
  /** The "session ended" event of the app's freshly loaded `api` module. */
  emit: null as (() => void) | null,
}));

/** The fake `api`: every `api.<group>.<procedure>(input)` counts the call, then answers. */
function fakeApi(): unknown {
  const answer = async (name: string): Promise<unknown> => {
    fake.counts[name] = (fake.counts[name] ?? 0) + 1;
    // An answer comes from the network: never in the same task as the call.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const fail = (code: string): never => {
      if (code === 'UNAUTHENTICATED') {
        fake.sessionEnded = true;
        fake.emit?.();
      }
      throw Object.assign(new Error(code), { code });
    };
    switch (name) {
      case 'me.get':
        if (fake.signedOut || fake.sessionEnded) fail('UNAUTHENTICATED');
        return structuredClone(fake.me);
      case 'config.resolved':
        return RESOLVED;
      case 'branding.get':
        return { name: 'Acme', logoUrl: null };
      case 'tenants.mine':
        return [];
      case 'builder.draftGet':
        await fake.draftGate?.promise;
        if (fake.draftFailure) fail(fake.draftFailure);
        return structuredClone(fake.draft);
      case 'builder.draftApply':
        await fake.applyGate?.promise;
        return { ...structuredClone(draftOf(FIRST, 1)).draft };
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
          typeof procedure === 'string' ? () => answer(`${groupName}.${procedure}`) : undefined,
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

const RESOLVED = {
  version: 1,
  config: { recordTypes: [], navigation: [], pages: [], roles: [], heldRoleIds: [], grants: {} },
};
const GRANTS = {
  customize: true,
  manageMembers: true,
  'config.edit.pages': true,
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
  features: ['core', 'builder'],
  permissionsVersion: 1,
  configVersion: 1,
  billingAlert: null,
  locked: false,
  support: null,
  ...over,
});

const PAGE_ID = '0190f200-0000-7000-8000-0000000000d1';
/** The draft's answer: one page of the tenant, whose title the builder's page list shows. */
const draftOf = (title: string, rev = 0) => ({
  draft: {
    open: rev > 0,
    baseVersion: 1,
    rev,
    doc: {
      schemaVersion: 1,
      objects: [
        {
          id: PAGE_ID,
          kind: 'page',
          key: 'x_board',
          rev: 1,
          body: {
            title: { en: title },
            params: [],
            vars: [],
            root: {
              id: '0190f200-0000-7000-8000-0000000000d2',
              type: 'text',
              v: 1,
              settings: { text: { en: 'Hello' } },
            },
          },
        },
      ],
    },
    issues: [],
  },
  layers: [],
});
const FIRST = 'Quarterly board';
const SECOND = 'Annual review';

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as {
  builder: { loading: string; loadFailed: string };
  shell: { error: string };
};
const LOADING = en.builder.loading;
const LOAD_FAILED = en.builder.loadFailed;

function gate(): Gate {
  let release: () => void = () => {};
  let fail: () => void = () => {};
  const promise = new Promise<void>((resolve, reject) => {
    release = resolve;
    fail = () => reject(new Error('not loaded'));
  });
  // A gate nobody opens must not count as an unhandled rejection.
  promise.catch(() => {});
  return { promise, release, fail };
}

/**
 * The builder's module, once its gate opens: the actual one. A gate that fails gives a module
 * whose builder cannot be read, with the error a browser gives for a chunk it cannot fetch (an
 * error thrown by the factory itself would reach the app wrapped by vitest).
 */
async function builderModule() {
  fake.chunkRequests += 1;
  const failed = await (fake.chunkGate?.promise ?? Promise.resolve()).then(
    () => false,
    () => true,
  );
  const actual = await vi.importActual<typeof import('@erp/builder')>('@erp/builder');
  if (!failed) return actual;
  return {
    ...actual,
    get Builder(): never {
      throw new TypeError(
        'Failed to fetch dynamically imported module: http://acme.localhost/assets/builder.js',
      );
    },
  };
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

/** What one state of the screen showed. */
type Seen = { welcome: boolean; builder: boolean; text: string };

/** The app's modules, loaded afresh, rendered at `path` (in StrictMode when asked). */
async function mountApp(path: string, options: { strict?: boolean } = {}) {
  window.history.replaceState(null, '', path);
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClientProvider } = await import('@tanstack/react-query');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { createRoot } = await import('react-dom/client');
  const { queryClient, onAppEvent, emitAppEvent } = await import('../src/api.ts');
  const { router } = await import('../src/router.tsx');
  fake.emit = () => emitAppEvent('unauthenticated');
  const refreshes = { count: 0 };
  onAppEvent('refresh-required', () => {
    refreshes.count += 1;
  });
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  mounted = { root, host };
  const welcome = () =>
    [...host.querySelectorAll('h1')].find((h) => h.textContent === 'Welcome to Acme');
  const builder = () => host.querySelector('[data-slot="builder"]');
  /** Every state of the screen, recorded from now on by a `MutationObserver`. */
  const seen: Seen[] = [];
  const record = () =>
    seen.push({
      welcome: visible(welcome()),
      builder: visible(builder()),
      text: host.textContent ?? '',
    });
  const observer = new MutationObserver(record);
  observer.observe(host, { childList: true, subtree: true, characterData: true, attributes: true });
  mounted.observer = observer;
  const app = createElement(
    I18nextProvider,
    { i18n },
    createElement(
      QueryClientProvider,
      { client: queryClient },
      createElement(RouterProvider, { router }),
    ),
  );
  await act(async () => {
    root.render(options.strict ? createElement(StrictMode, null, app) : app);
  });
  await settle();
  const shell = () => host.querySelector('[data-slot="app-shell"]');
  const notFound = () =>
    [...host.querySelectorAll('h1')].find((h) => h.textContent === 'Page not found');
  /** Opens `to` the way an in-app link does, then lets the router settle (held gates stay held). */
  const go = async (to: string) => {
    await act(async () => {
      router.history.push(to);
    });
    await settle();
  };
  /** The app learns that another person is signed in, as from a poll of `me.get`. */
  const signsIn = async (me: unknown) => {
    fake.me = me;
    await act(async () => void queryClient.setQueryData(['me'], structuredClone(me)));
  };
  return { signsIn, host, router, refreshes, shell, welcome, builder, notFound, seen, go };
}

/** The states from the first one without the previous page on. */
function after(seen: Seen[], from: number): Seen[] {
  const rest = seen.slice(from);
  const start = rest.findIndex((s) => !s.welcome);
  return start < 0 ? [] : rest.slice(start);
}

compileAppFirst(() => vi.importActual('@erp/builder'));

beforeEach(() => {
  vi.resetModules();
  fake.host.app = false;
  fake.me = meOf();
  fake.draft = draftOf(FIRST);
  fake.draftFailure = null;
  fake.sessionEnded = false;
  fake.signedOut = false;
  fake.chunkGate = gate();
  fake.draftGate = gate();
  fake.applyGate = null;
  fake.chunkRequests = 0;
  fake.counts = {};
  fake.emit = null;
  // The builder's module is mocked again for each test (`vi.mock` that is not hoisted): a mocked
  // module stays loaded across `vi.resetModules`, and each test downloads the chunk anew.
  vi.doMock('@erp/builder', builderModule);
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ colors: {} }), { status: 200 })),
  );
});

afterEach(async () => {
  if (mounted) {
    const { root, host, observer } = mounted;
    observer?.disconnect();
    await act(async () => root.unmount());
    host.remove();
    mounted = null;
  }
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

/** Opens both gates. */
async function releaseAll(): Promise<void> {
  await act(async () => {
    fake.chunkGate?.release();
    fake.draftGate?.release();
  });
  await settle();
}

describe('the builder route loads its code and draft first', () => {
  it('keeps the previous page visible until the builder and its draft are ready', async () => {
    const app = await mountApp('/');
    await vi.waitFor(() => expect(visible(app.welcome())).toBe(true));
    const shell = app.shell();

    await app.go('/builder');
    // Neither the code nor the draft is there: the welcome page and the shell stay.
    expect(fake.chunkRequests).toBe(1);
    expect(visible(app.welcome())).toBe(true);
    expect(app.builder()).toBeNull();
    expect(app.router.state.resolvedLocation?.pathname).toBe('/');

    // The code arrives, the draft is still on its way: still the welcome page.
    await act(async () => fake.chunkGate?.release());
    await settle();
    await vi.waitFor(() => expect(fake.counts['builder.draftGet']).toBe(1));
    expect(visible(app.welcome())).toBe(true);
    expect(app.builder()).toBeNull();
    expect(app.host.textContent).not.toContain(LOADING);
    expect(app.router.state.resolvedLocation?.pathname).toBe('/');

    // The draft arrives: the builder, with it, in the same shell.
    await act(async () => fake.draftGate?.release());
    await settle();
    await vi.waitFor(() => expect(visible(app.builder())).toBe(true));
    expect(app.builder()?.textContent).toContain(FIRST);
    expect(app.welcome()).toBeUndefined();
    expect(app.shell()).toBe(shell);
    expect(app.router.state.resolvedLocation?.pathname).toBe('/builder');
  });

  it('draws the builder with its draft on first paint, without a loading text', async () => {
    const app = await mountApp('/');
    await vi.waitFor(() => expect(visible(app.welcome())).toBe(true));
    const from = app.seen.length;
    await app.go('/builder');
    await releaseAll();
    await vi.waitFor(() => expect(visible(app.builder())).toBe(true));
    const states = after(app.seen, from);
    expect(states.length).toBeGreaterThan(0);
    for (const state of states) {
      expect(state.builder).toBe(true);
      expect(state.text).toContain(FIRST);
    }
    for (const state of app.seen.slice(from)) expect(state.text).not.toContain(LOADING);
  });

  it('fetches nothing for a user without the feature or a config grant and still shows NotFound', async () => {
    const noConfigGrant = Object.fromEntries(
      Object.entries(GRANTS).map(([key, held]) => [key, key.startsWith('config.') ? false : held]),
    );
    const users = [
      { name: 'no feature', me: meOf({ features: ['core'] }) },
      { name: 'no config grant', me: meOf({ grants: noConfigGrant }) },
    ];
    for (const user of users) {
      vi.resetModules();
      vi.doMock('@erp/builder', builderModule);
      fake.me = user.me;
      fake.counts = {};
      fake.chunkRequests = 0;
      if (mounted) {
        const { root, host, observer } = mounted;
        observer?.disconnect();
        await act(async () => root.unmount());
        host.remove();
        mounted = null;
      }
      const app = await mountApp('/');
      await vi.waitFor(() => expect(visible(app.welcome()), user.name).toBe(true));
      await app.go('/builder');
      await vi.waitFor(() => expect(visible(app.notFound()), user.name).toBe(true));
      expect(app.router.state.resolvedLocation?.pathname, user.name).toBe('/builder');
      expect(visible(app.shell()), user.name).toBe(true);
      expect(fake.chunkRequests, user.name).toBe(0);
      expect(fake.counts['builder.draftGet'] ?? 0, user.name).toBe(0);
    }
  });

  it('fetches nothing for a locked workspace, a signed-out user or the app host', async () => {
    const cases = [
      { name: 'locked', at: '/billing', set: () => (fake.me = meOf({ locked: true })) },
      { name: 'signed out', at: '/login', set: () => (fake.signedOut = true) },
      { name: 'app host', at: '/builder', set: () => (fake.host.app = true) },
    ];
    for (const c of cases) {
      vi.resetModules();
      vi.doMock('@erp/builder', builderModule);
      fake.me = meOf();
      fake.signedOut = false;
      fake.host.app = false;
      fake.counts = {};
      fake.chunkRequests = 0;
      c.set();
      if (mounted) {
        const { root, host, observer } = mounted;
        observer?.disconnect();
        await act(async () => root.unmount());
        host.remove();
        mounted = null;
      }
      // Each gate open: whatever was asked for would arrive.
      fake.chunkGate?.release();
      fake.draftGate?.release();
      const app = await mountApp('/builder');
      await vi.waitFor(() =>
        expect(app.router.state.resolvedLocation?.pathname, c.name).toBe(c.at),
      );
      await settle();
      if (c.name === 'app host') expect(visible(app.notFound()), c.name).toBe(true);
      expect(app.builder(), c.name).toBeNull();
      expect(fake.chunkRequests, c.name).toBe(0);
      expect(fake.counts['builder.draftGet'] ?? 0, c.name).toBe(0);
      if (c.name === 'app host') expect(fake.counts['me.get'] ?? 0, c.name).toBe(0);
    }
  });

  it("shows the builder's own error when the draft cannot be loaded", async () => {
    fake.draftFailure = 'INTERNAL_SERVER_ERROR';
    const app = await mountApp('/');
    await vi.waitFor(() => expect(visible(app.welcome())).toBe(true));
    const from = app.seen.length;
    await app.go('/builder');
    expect(visible(app.welcome())).toBe(true);
    await releaseAll();
    await vi.waitFor(() => expect(app.host.textContent).toContain(LOAD_FAILED));
    const alert = [...app.host.querySelectorAll('[role="alert"]')].find((a) =>
      a.textContent?.includes(LOAD_FAILED),
    );
    expect(visible(alert)).toBe(true);
    expect(visible(app.shell())).toBe(true);
    expect(app.host.textContent).not.toContain(en.shell.error);
    for (const state of app.seen.slice(from)) expect(state.text).not.toContain(LOADING);
    // From the first state without the welcome page, the error is there.
    for (const state of after(app.seen, from)) expect(state.text).toContain(LOAD_FAILED);
    await settle();
    expect(fake.counts['builder.draftGet']).toBe(1);
  });

  it('shows the error view in the content area when the builder chunk cannot be loaded', async () => {
    const app = await mountApp('/');
    await vi.waitFor(() => expect(visible(app.welcome())).toBe(true));
    const shell = app.shell();
    const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {});
    await app.go('/builder');
    await act(async () => fake.chunkGate?.fail());
    await settle();
    await vi.waitFor(() => expect(app.refreshes.count).toBe(1));
    const errorView = [...app.host.querySelectorAll('section[role="alert"]')].find(
      (s) => s.querySelector('h1')?.textContent === en.shell.error,
    );
    expect(visible(errorView)).toBe(true);
    expect(app.shell()).toBe(shell);
    expect(visible(shell)).toBe(true);
    expect(shell?.querySelector('main')?.contains(errorView ?? null)).toBe(true);
    expect(visible(app.host.querySelector('[data-slot="refresh-prompt"]'))).toBe(true);
    expect(app.builder()).toBeNull();
    expect(fake.counts['builder.draftGet'] ?? 0).toBe(0);
    expect(reload).not.toHaveBeenCalled();
    reload.mockRestore();
  });

  it('asks for the draft once on a navigation', async () => {
    const app = await mountApp('/');
    await vi.waitFor(() => expect(visible(app.welcome())).toBe(true));
    const meBefore = fake.counts['me.get'] ?? 0;
    await app.go('/builder');
    await releaseAll();
    await vi.waitFor(() => expect(visible(app.builder())).toBe(true));
    await settle();
    expect(fake.counts['builder.draftGet']).toBe(1);
    // Once for the grants of the draft load, once for the builder's own feature list: as before.
    expect((fake.counts['me.get'] ?? 0) - meBefore).toBe(2);
  });

  it('waits again for a fresh draft on a second visit and never shows the previous one', async () => {
    const app = await mountApp('/');
    await vi.waitFor(() => expect(visible(app.welcome())).toBe(true));
    await app.go('/builder');
    await releaseAll();
    await vi.waitFor(() => expect(app.builder()?.textContent).toContain(FIRST));
    await app.go('/');
    await vi.waitFor(() => expect(visible(app.welcome())).toBe(true));

    // The draft changed elsewhere; its answer is held.
    fake.draft = draftOf(SECOND, 1);
    fake.draftGate = gate();
    const from = app.seen.length;
    await app.go('/builder');
    await vi.waitFor(() => expect(fake.counts['builder.draftGet']).toBe(2));
    await pause(200);
    expect(visible(app.welcome())).toBe(true);
    expect(app.builder()).toBeNull();
    expect(app.router.state.resolvedLocation?.pathname).toBe('/');

    await act(async () => fake.draftGate?.release());
    await settle();
    await vi.waitFor(() => expect(app.builder()?.textContent).toContain(SECOND));
    for (const state of app.seen.slice(from)) expect(state.text).not.toContain(FIRST);
    expect(fake.counts['builder.draftGet']).toBe(2);
  });

  it('hands the preloaded draft over once under StrictMode', async () => {
    const app = await mountApp('/', { strict: true });
    await vi.waitFor(() => expect(visible(app.welcome())).toBe(true));
    const from = app.seen.length;
    await app.go('/builder');
    await releaseAll();
    await vi.waitFor(() => expect(visible(app.builder())).toBe(true));
    for (const state of after(app.seen, from)) {
      expect(state.builder).toBe(true);
      expect(state.text).toContain(FIRST);
    }
    for (const state of app.seen.slice(from)) expect(state.text).not.toContain(LOADING);
    await settle();
    expect(fake.counts['builder.draftGet']).toBe(1);
  });

  it("shows the builder's loading text as pending component only after the router's pending delay", async () => {
    const app = await mountApp('/');
    await vi.waitFor(() => expect(visible(app.welcome())).toBe(true));
    await app.go('/builder');
    await act(async () => fake.chunkGate?.release());
    await settle();
    await vi.waitFor(() => expect(fake.counts['builder.draftGet']).toBe(1));
    // Well within the router's pending delay (1000 ms): the welcome page, no loading text.
    await pause(500);
    expect(app.host.textContent).not.toContain(LOADING);
    expect(visible(app.welcome())).toBe(true);
    // Past it, the draft still held: the builder's loading text, in the shell.
    await pause(700);
    await vi.waitFor(() => expect(app.host.textContent).toContain(LOADING));
    const pending = [...app.host.querySelectorAll('p')].find((p) => p.textContent === LOADING);
    expect(visible(pending)).toBe(true);
    expect(pending?.className).toBe('text-sm text-muted-foreground');
    expect(visible(app.shell())).toBe(true);
    // The draft arrives: the builder with it.
    await act(async () => fake.draftGate?.release());
    await settle();
    await vi.waitFor(() => expect(app.builder()?.textContent).toContain(FIRST), { timeout: 2000 });
    expect(fake.counts['builder.draftGet']).toBe(1);
  });

  it('sends a cold start to the sign-in page when the draft call answers UNAUTHENTICATED', async () => {
    fake.draftFailure = 'UNAUTHENTICATED';
    fake.chunkGate?.release();
    fake.draftGate?.release();
    const app = await mountApp('/builder');
    await vi.waitFor(() => expect(app.router.state.resolvedLocation?.pathname).toBe('/login'));
    expect(fake.counts['builder.draftGet']).toBeGreaterThan(0);
    expect(app.shell()).toBeNull();
    expect(app.builder()).toBeNull();
    expect(app.host.textContent).not.toContain(en.shell.error);
  });
});

describe('somebody else signs in while the builder is open or on its way', () => {
  type Store = import('@erp/builder').DraftStore;
  type Source = import('@erp/builder').DraftSource;
  /** Each builder that was mounted: what it was handed, and its store. */
  let builders: { source: Source | undefined; store?: Store }[];
  const SECOND_USER = meOf({ user: { id: 'u2', email: 'b@b.c', name: 'B' } });

  beforeEach(() => {
    builders = [];
    // The real store and source under a builder without a screen, so the test makes the edits.
    vi.doMock('@erp/builder', async () => {
      const actual = await vi.importActual<typeof import('@erp/builder')>('@erp/builder');
      const { useMemo, useState } = await import('react');
      return {
        ...actual,
        Builder: ({ api, source }: { api: never; source?: Source }) => {
          const [mine] = useState(() => {
            const made: (typeof builders)[number] = { source };
            builders.push(made);
            return made;
          });
          mine.store = actual.useDraftStore(
            useMemo(() => source ?? actual.tenantSource(api), [source, api]),
          );
          return null;
        },
      };
    });
  });

  const retitle = (title: string) => (body: import('@erp/config').PageBody) => ({
    ...body,
    title: { en: title },
  });

  it.each(['handed over', 'loaded by the page'])(
    'sends no edit that still waited, and reads nothing for the first (draft %s)',
    async (how) => {
      const app = await mountApp('/');
      fake.draftGate?.release();
      await app.go('/builder');
      if (how === 'loaded by the page') {
        // A second mount without a loader run finds nothing handed over.
        await app.signsIn(meOf({ user: { id: 'u0', email: 'z@b.c', name: 'Z' } }));
        await settle();
      }
      const first = builders.at(-1);
      expect(first?.source === undefined).toBe(how === 'loaded by the page');
      expect(first?.store?.status).toBe('ready');

      fake.applyGate = gate();
      await act(async () => first?.store?.editPage(PAGE_ID, retitle('One')));
      await settle();
      expect(fake.counts['builder.draftApply']).toBe(1);
      // Typed while the first save is on its way: it goes with the next one.
      await act(async () => {
        first?.store?.editPage(PAGE_ID, retitle('Two'));
        void first?.store?.applyOps([{ op: 'remove', id: PAGE_ID } as never]);
      });
      await app.signsIn(SECOND_USER);
      await settle();
      const reads = fake.counts['builder.draftGet'];
      fake.applyGate.release();
      await settle();
      expect(fake.counts['builder.draftApply']).toBe(1);
      expect(fake.counts['builder.draftGet']).toBe(reads);
    },
  );

  it('hands no draft that was being loaded to the next person', async () => {
    const app = await mountApp('/');
    await app.go('/builder');
    expect(fake.counts['builder.draftGet']).toBe(1);
    await app.signsIn(SECOND_USER);
    await settle();
    await releaseAll();
    await vi.waitFor(() => expect(builders.length).toBeGreaterThan(0));
    expect(builders.map((b) => b.source)).toEqual(builders.map(() => undefined));
  });

  it.each([
    ['is taken by the person it was loaded for', false],
    ['is not taken by the next person', true],
  ])('a draft that was ready before the page opened %s', async (_, other) => {
    const app = await mountApp('/');
    fake.draftGate?.release();
    const { BuilderPage, loadBuilderPage } = await import('../src/views/builder.tsx');
    const { queryClient } = await import('../src/api.ts');
    const { QueryClientProvider } = await import('@tanstack/react-query');
    const { createRoot } = await import('react-dom/client');
    await act(async () => loadBuilderPage());
    if (other) await app.signsIn(SECOND_USER);
    const root = createRoot(document.createElement('div'));
    const page = createElement(BuilderPage);
    await act(async () =>
      root.render(createElement(QueryClientProvider, { client: queryClient }, page)),
    );
    await settle();
    await act(async () => root.unmount());
    expect(builders.map((b) => b.source === undefined)).toEqual([other]);
  });
});
