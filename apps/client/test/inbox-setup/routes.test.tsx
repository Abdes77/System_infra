// The table of the inbox's setup pages (TUI18S02, QU18.17): the one place that names them, drawn
// by the app's real router with the real shell, its data loaded before the page shows, and closed
// to everyone the page does not let in.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { RouterProvider } from '@tanstack/react-router';
import { act } from 'react';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PageMe } from '../../src/page-chunk';
import {
  callsOf,
  en,
  FEATURES,
  fake,
  meOf,
  mount,
  refusal,
  settle,
  stubBuild,
  unmount,
} from './harness';

const onHost = vi.hoisted(() => ({ app: false }));
vi.mock('@orpc/client/fetch', () => import('./harness'));
vi.mock('../../src/host', async (original) => ({
  ...(await original<object>()),
  isAppHost: () => onHost.app,
}));

stubBuild();
vi.stubGlobal(
  'fetch',
  vi.fn(async () => new Response(JSON.stringify({ colors: {} }), { status: 200 })),
);
const { queryClient } = await import('../../src/api');
const { router } = await import('../../src/router');
const table = await import('../../src/views/settings/inbox-setup/routes');
const { SETUP_PAGES, SetupPending } = table;
const { Loading } = await import('../../src/views/settings/inbox-setup/parts/loading');
const { mayOpen } = await import('../../src/views/settings/inbox-setup/parts/access');
// Compiled here once, so that no case waits for it.
for (const { page, ...entry } of SETUP_PAGES) await page.load(entry);

const SRC = 'apps/client/src';
const TABLE = 'views/settings/inbox-setup/routes.tsx';
const label = (key: string): string =>
  key
    .replace(':', '.')
    .split('.')
    .reduce((at, step) => at[step], en);

let visiting = false;

/** Opens `path` in the app, and answers what it shows as its page. */
async function visit(path: string, me: unknown = meOf()) {
  fake.answers = {
    'me.get': () => me,
    'config.resolved': () => ({
      version: 1,
      config: {
        recordTypes: [],
        navigation: [],
        pages: [],
        roles: [],
        heldRoleIds: [],
        grants: {},
      },
    }),
    'branding.get': () => ({ name: 'Acme', logoUrl: null }),
    'tenants.mine': () => [],
    'inbox.settings.get': () => ({ bound: true, bindings: {}, issues: [] }),
    'inbox.channels.list': () => ({ items: [] }),
    'knowledge.items.list': () => ({ items: [] }),
    'inbox.ai.settings.get': () => ({ settings: { enabled: false }, version: 0, issues: [] }),
  };
  visiting = true;
  const { host } = await mount(<RouterProvider router={router} />, queryClient);
  await act(async () => router.history.push(path));
  await vi.waitFor(async () => {
    await settle();
    expect(router.state.resolvedLocation?.pathname).toBe(path);
    expect(host.querySelector('h1')).not.toBeNull();
  });
  return host;
}
/** Ends a visit on the start page: a router that is drawn again begins with the page it had. */
async function leave() {
  onHost.app = false;
  // Only a router that is drawn goes anywhere; not every case draws one.
  if (visiting) {
    await act(async () => {
      await router.navigate({ to: '/' });
    });
    await settle();
  }
  visiting = false;
  await unmount();
  queryClient.clear();
}
const inboxCalls = () => fake.calls.filter((c) => /^(inbox|knowledge)\./.test(c.name));

beforeEach(() => {
  onHost.app = false;
  queryClient.clear();
});
afterEach(leave);
afterAll(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('the table', () => {
  it('names the pages with their label, feature and right', () => {
    expect(SETUP_PAGES.map(({ page: _, ...entry }) => entry)).toEqual([
      {
        path: '/settings/channels',
        labelKey: 'channels:menu.channels',
        feature: 'inbox.core',
        right: 'customize',
      },
      {
        path: '/settings/ai-replies',
        labelKey: 'channels:menu.ai',
        feature: 'inbox.ai.reply',
        right: 'customize',
      },
      {
        path: '/settings/knowledge',
        labelKey: 'channels:menu.knowledge',
        feature: 'knowledge.core',
        right: 'customize',
      },
    ]);
    for (const { labelKey } of SETUP_PAGES) expect(typeof label(labelKey)).toBe('string');
  });

  it('is the only file of the app that names their addresses', () => {
    const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((f) =>
      /\.tsx?$/.test(f),
    );
    expect(files.length).toBeGreaterThan(40);
    for (const { path } of SETUP_PAGES) {
      const naming = files.filter((f) => readFileSync(join(SRC, f), 'utf8').includes(path));
      expect(naming.map((f) => relative('.', f))).toEqual([TABLE]);
    }
  });

  it('opens a page only with its feature and its right', () => {
    const [page] = SETUP_PAGES;
    const may = (over: object) => mayOpen(meOf(over) as unknown as PageMe, page);
    expect(may({})).toBe(true);
    expect(may({ features: ['core'] })).toBe(false);
    expect(may({ grants: { customize: false } })).toBe(false);
    expect(may({ grants: { manageMembers: true } })).toBe(false);
    expect(mayOpen(undefined, page)).toBe(false);
  });
});

describe('the router', () => {
  it('shows the same loading state before a page as inside it', async () => {
    const { host } = await mount(<SetupPending />);
    const before = host.innerHTML;
    expect(host.querySelector('[role="status"]')?.textContent).toBe(en.channels.loading);
    await unmount();
    expect((await mount(<Loading />)).host.innerHTML).toBe(before);
  });

  it('draws each entry in the shell, with its label as the title', async () => {
    for (const { path, labelKey } of SETUP_PAGES) {
      const host = await visit(path);
      expect(host.querySelector('h1')?.textContent, path).toBe(label(labelKey));
      expect(host.querySelector('[data-slot="app-shell"]'), path).not.toBeNull();
      expect(router.state.resolvedLocation?.pathname).toBe(path);
      await leave();
    }
  });

  it('has the data in place before the page shows', async () => {
    const host = await visit('/settings/channels');
    expect(host.querySelector('[data-slot="readiness"]')?.getAttribute('data-state')).toBe('ready');
    expect(callsOf('inbox.settings.get')).toHaveLength(1);
  });

  it('shows the not-found page, and calls nothing, without the feature, the grant or on the app host', async () => {
    for (const { path, feature } of SETUP_PAGES) {
      for (const [why, me, app] of [
        ['feature', meOf({ features: FEATURES.filter((f) => f !== feature) }), false],
        ['grant', meOf({ grants: { customize: false } }), false],
        ['app host', meOf(), true],
      ] as const) {
        onHost.app = app;
        const host = await visit(path, me);
        expect(host.querySelector('h1')?.textContent, `${path} ${why}`).toBe(
          en.shell.notFoundTitle,
        );
        expect(inboxCalls(), `${path} ${why}`).toEqual([]);
        await leave();
      }
    }
  });

  it('draws a failed reading in the page, not in its place', async () => {
    const answers = visit('/settings/channels');
    fake.answers['inbox.settings.get'] = () => {
      throw refusal('SERVICE_UNAVAILABLE');
    };
    const host = await answers;
    expect(host.querySelector('h1')?.textContent).toBe('Channels');
    expect(host.textContent).toContain(en.channels.errors.SERVICE_UNAVAILABLE);
  });
});
