// The shell's `me` polling with and without the change feed (T06AS08; docs/design/part-06.md 4.1
// "Browser"): without `changes.feed` the shell asks `me.get` every 30 seconds as before; with it
// the shell follows the runtime's rule (every 300 seconds, and when an answer of the feed carries
// other versions), so the shell and the runtime do not both poll `me.get` every 30 seconds. The
// real client router and shell are rendered (set up as in navigation.test.tsx) with a fake API
// client under fake timers. The shell's own reads are counted on the app's query client (the
// runtime's `me` lives in its own client); the calls of both on the fake API.
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileAppFirst } from './compile-app.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => {
  const fn = () => vi.fn<(input?: unknown) => Promise<unknown>>();
  return {
    api: {
      me: { get: fn() },
      config: { resolved: fn() },
      branding: { get: fn() },
      device: { open: fn() },
      tenants: { mine: fn() },
      changes: { since: fn() },
    },
  };
});

vi.mock('@orpc/client', () => ({ createORPCClient: () => fake.api }));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => false,
}));

const RESOLVED = {
  version: 1,
  config: { recordTypes: [], navigation: [], pages: [], roles: [], heldRoleIds: [], grants: {} },
};
const meWith = (features: string[], permissionsVersion = 1) => ({
  user: { id: 'u1', email: 'a@b.c', name: 'A' },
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
  support: null,
});
const feedAnswer = (permissionsVersion = 1) => ({
  cursor: 'c',
  reset: false,
  all: false,
  types: [],
  subjects: [],
  permissionsVersion,
  configVersion: 1,
  pollSeconds: 15,
});

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
let mounted: { root: Root; host: HTMLElement } | null = null;

const tick = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

/** The app's modules, loaded afresh, rendered at `/`; returns how often the shell read `me`. */
async function mountApp() {
  window.history.replaceState(null, '', '/');
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClientProvider } = await import('@tanstack/react-query');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { createRoot } = await import('react-dom/client');
  const { queryClient } = await import('../src/api.ts');
  const { router } = await import('../src/router.tsx');
  // `Root` loads it once it is there.
  await import('../src/session-signal.ts');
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
  const shellReads = () => queryClient.getQueryState(['me'])?.dataUpdateCount ?? 0;
  const shell = () => host.querySelector('[data-slot="app-shell"]');
  return { shellReads, shell };
}

compileAppFirst();

beforeEach(() => {
  vi.resetModules();
  fake.api.config.resolved.mockReset().mockResolvedValue(RESOLVED);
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

describe("the shell's me on focus", () => {
  const focus = () => window.dispatchEvent(new Event('focus'));

  it.each([
    ['with', ['core', 'changes.feed']],
    ['without', ['core']],
  ])('%s the feed key: read when the user comes back, at most once in 5 seconds', async (_, on) => {
    fake.api.me.get.mockReset().mockResolvedValue(meWith(on));
    const app = await mountApp();
    const drawn = app.shell();
    expect(app.shellReads()).toBe(1);
    focus();
    await tick(100);
    expect(app.shellReads()).toBe(2);
    focus();
    await tick(4_000);
    expect(app.shellReads()).toBe(2);
    await tick(1_000);
    expect(app.shellReads()).toBe(3);
    // The same person: the shell stands as it stood.
    expect(app.shell()).toBe(drawn);
  });
});

describe("the shell's me polling", () => {
  it('without the feed key asks me.get every 30 seconds, as before', async () => {
    fake.api.me.get.mockReset().mockResolvedValue(meWith(['core']));
    const app = await mountApp();
    expect(app.shell()).not.toBeNull();
    expect(app.shellReads()).toBe(1);
    await tick(TEN_MINUTES);
    // The first read and one every 30 seconds.
    expect(app.shellReads()).toBe(1 + TEN_MINUTES / 30_000);
    expect(fake.api.changes.since).not.toHaveBeenCalled();
  });

  it('with the feed key asks me.get only as the runtime does: every 300 seconds', async () => {
    fake.api.me.get.mockReset().mockResolvedValue(meWith(['core', 'changes.feed']));
    const app = await mountApp();
    expect(app.shell()).not.toBeNull();
    expect(app.shellReads()).toBe(1);
    expect(fake.api.changes.since).toHaveBeenCalled();
    await tick(TEN_MINUTES);
    // The first read and one at 300 and 600 seconds.
    expect(app.shellReads()).toBe(1 + TEN_MINUTES / 300_000);
    // The shell and the runtime together: their first reads and one each per 300 seconds.
    expect(fake.api.me.get.mock.calls.length).toBeLessThanOrEqual(2 * (1 + TEN_MINUTES / 300_000));
  });

  it('with the feed key reads me again when an answer carries another version', async () => {
    fake.api.me.get.mockReset().mockResolvedValue(meWith(['core', 'changes.feed']));
    const app = await mountApp();
    expect(app.shellReads()).toBe(1);
    fake.api.me.get.mockResolvedValue(meWith(['core', 'changes.feed'], 2));
    fake.api.changes.since.mockResolvedValue(feedAnswer(2));
    // The next poll of the feed (60 seconds without input) carries version 2.
    await tick(61_000);
    expect(app.shellReads()).toBe(2);
    // The same version again: nothing more until the 300-second mark.
    await tick(120_000);
    expect(app.shellReads()).toBe(2);
  });
});
