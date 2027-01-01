// The inbox's setup pages (TUI18S02, QU18.17) as screens of the shell: their table, which has the
// addresses of the files in `screens/` and is the one place of the app that writes them; drawn by
// the app's real router with the real shell, their data loaded before the page shows, listed in
// Settings, and closed to everyone the shell's answer or the page does not let in. That the
// server's entries are the table's: `packages/server/test/shell/setup-pages.test.ts`.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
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
const { SETUP_PAGES } = await import('../../src/views/settings/inbox-setup/routes');
const { mayOpen } = await import('../../src/views/settings/inbox-setup/parts/access');
/** The files of the shell's that draw the pages, in the table's order; compiled here once. */
const SCREENS = [
  await import('../../src/screens/settings.channels'),
  await import('../../src/screens/settings.ai-replies'),
  await import('../../src/screens/settings.knowledge'),
];
await import('../../src/views/settings/index');

const SRC = 'apps/client/src';
const TABLE = 'views/settings/inbox-setup/routes.ts';
const label = (key: string): string =>
  key
    .replace(':', '.')
    .split('.')
    .reduce((at, step) => at[step], en);

let visiting = false;
let trips = 0;
let underWay: Promise<void> = Promise.resolve();

/**
 * Starts a trip with `start` and stays with it until it `arrived`, however long a busy machine
 * draws: a wait that gives up on the way leaves the router standing for the next cases. Never one
 * `act` around the trip: a slow page shows its loading state first, which React draws only between
 * two of them. The trip back in `leave` ends one whose case ran out of time and begins after it: two
 * `act`s at once never end. A case makes its trips one after the other, and `afterEach` the last.
 */
async function travel(start: () => void, arrived: () => boolean): Promise<void> {
  const mine = ++trips;
  await underWay;
  const trip = (async () => {
    await act(async () => start());
    do await settle();
    while (!arrived() && trips === mine);
  })();
  underWay = trip.catch(() => {});
  await trip;
}

/** Goes to `path`, until the router says that it is done. */
async function go(path: string) {
  let there = false;
  await travel(
    () => {
      void router.navigate({ to: path }).finally(() => {
        there = true;
      });
    },
    () => there,
  );
}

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
  // A case whose time runs out in here goes no further: its trip would end the one in `leave`.
  const mine = trips;
  const drawn = mount(<RouterProvider router={router} />, queryClient);
  underWay = drawn.then(
    () => {},
    () => {},
  );
  const { host } = await drawn;
  if (trips !== mine) throw new Error('the case is over its time');
  await go(path);
  expect(router.state.resolvedLocation?.pathname).toBe(path);
  expect(host.querySelector('h1')).not.toBeNull();
  return host;
}
/** Ends a visit on the start page: a router that is drawn again begins with the page it had. */
async function leave() {
  onHost.app = false;
  // Only a router that is drawn goes anywhere; not every case draws one.
  if (visiting) await go('/');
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
    expect(SETUP_PAGES).toEqual([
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

  it('has a file of the shell for each address, with a page, its data and a loading state', () => {
    for (const [at, { path }] of SETUP_PAGES.entries()) {
      const file = `${path.slice(1).replaceAll('/', '.')}.tsx`;
      expect(existsSync(join(SRC, 'screens', file)), file).toBe(true);
      expect(Object.keys(SCREENS[at] as object).sort(), file).toEqual([
        'Pending',
        'default',
        'loadData',
      ]);
    }
  });

  it('is the only file of the app that writes their addresses', () => {
    const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((f) =>
      /\.tsx?$/.test(f),
    );
    expect(files.length).toBeGreaterThan(40);
    for (const { path } of SETUP_PAGES) {
      // The head of `router.tsx` lists every address in a comment.
      const naming = files.filter((f) =>
        readFileSync(join(SRC, f), 'utf8')
          .replace(/^ *\/\/.*$/gm, '')
          .includes(path),
      );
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
  it('says that a page loads while its data is slow', async () => {
    for (const { Pending } of SCREENS) {
      const { host } = await mount(<Pending />);
      expect(host.querySelector('[role="status"]')?.textContent).toBe(en.channels.loading);
      await unmount();
    }
  });

  it.each(SETUP_PAGES)(
    'draws $path in the shell, with its label as the title',
    async ({ path, labelKey }) => {
      const host = await visit(path);
      expect(host.querySelector('h1')?.textContent, path).toBe(label(labelKey));
      expect(host.querySelector('[data-slot="app-shell"]'), path).not.toBeNull();
      expect(router.state.resolvedLocation?.pathname).toBe(path);
    },
  );

  it('has the data in place before the page shows', async () => {
    const host = await visit('/settings/channels');
    expect(host.querySelector('[data-slot="readiness"]')?.getAttribute('data-state')).toBe('ready');
    expect(callsOf('inbox.settings.get')).toHaveLength(1);
  });

  const listed = (host: HTMLElement) =>
    [...host.querySelectorAll('a[data-setting]')].map((a) => a.getAttribute('data-setting'));

  it('lists in Settings the pages this member may open, each of which opens from there', async () => {
    const host = await visit('/settings');
    expect(listed(host)).toEqual(['channels', 'ai-replies', 'knowledge']);
    const link = host.querySelector<HTMLAnchorElement>('a[data-setting="ai-replies"]');
    await travel(
      () => link?.click(),
      // At rest wherever the link led: the lines below say whether that is right.
      () =>
        router.state.status === 'idle' &&
        router.state.resolvedLocation?.href === router.state.location.href,
    );
    expect(host.querySelector('h1')?.textContent).toBe(en.channels.menu.ai);
    expect(router.state.location.pathname).toBe('/settings/ai-replies');
  });

  it('lists in Settings no page whose feature is off', async () => {
    const without = meOf({ features: FEATURES.filter((f) => f !== 'inbox.ai.reply') });
    expect(listed(await visit('/settings', without))).toEqual(['channels', 'knowledge']);
  });

  /** Who may not open a page: the answer they get, and whether they are on the app host. */
  const CLOSED: Record<string, (feature: string) => { me: unknown; app?: boolean }> = {
    'without the feature': (feature) => ({
      me: meOf({ features: FEATURES.filter((f) => f !== feature) }),
    }),
    'without the grant': () => ({ me: meOf({ grants: { customize: false } }) }),
    // The page itself holds, also where the shell's answer still has the entry.
    'without the feature, by the page': (feature) => ({
      me: { ...meOf({ features: FEATURES.filter((f) => f !== feature) }), shell: meOf().shell },
    }),
    'without the grant, by the page': () => ({
      me: { ...meOf({ grants: { customize: false } }), shell: meOf().shell },
    }),
    "without the shell's entry": () => ({
      me: meOf({ shell: { ...meOf().shell, settings: [] } }),
    }),
    'on the app host': () => ({ me: meOf(), app: true }),
  };
  it.each(
    SETUP_PAGES.flatMap(({ path, feature }) =>
      Object.keys(CLOSED).map((why) => ({ path, feature, why })),
    ),
  )('shows the not-found page for $path, and calls nothing, $why', async (at) => {
    const { me, app = false } = CLOSED[at.why](at.feature);
    onHost.app = app;
    const host = await visit(at.path, me);
    expect(host.querySelector('h1')?.textContent).toBe(en.shell.notFoundTitle);
    expect(inboxCalls()).toEqual([]);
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
