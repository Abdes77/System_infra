// The user's own pages in the menu the layer draws (TUP1S12; docs/design/part-47.md section 6,
// Q47.103, Q47.110): one menu, in which an own page stands where the user put it, once and under its
// own address, and in which a page they hid does not come back. What draws the menu while the code of
// the layer is not there is `withOwnPages` (pages.test.ts). Every case loads the runtime afresh.
import type { MeShell } from '@erp/api-contract';
import { applyPersonalNav, type PersonalOrder } from '@erp/config';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PersonalLayer } from '../../src/index.ts';
import { deferred } from '../data/helpers.tsx';
import { click, config, type MountedApp, nav, node, page, settle } from '../render/helpers.tsx';

const WEEK = { id: 'own-week', title: 'My week', position: 0 };
const MONTH = { id: 'own-month', title: 'My month', position: 1 };
const entry = (order: string[], hidden: string[] = []): PersonalOrder => ({ order, hidden });
/** A layer with this order of the top of the menu, or none, and these own pages. */
const layer = (root?: PersonalOrder, pages = [WEEK, MONTH]): PersonalLayer => ({
  layouts: root ? { navigation: { root } } : {},
  fields: [],
  pages,
});

const navigation = [
  nav('i-home', 'Home', 'home'),
  nav('i-deals', 'Deals', 'deals'),
  nav('i-notes', 'Notes', 'notes'),
].map((item) => ({ ...item, icon: 'home' }));
const cfg = config(
  ['home', 'deals', 'notes'].map((id) => page(id, id, node('text', { text: `On ${id}` }))),
  navigation,
);
const meShell: MeShell = {
  user: [],
  settings: [],
  menu: [
    { key: 'inbox', labelKey: 'shell:ask', to: '/inbox' },
    { key: 'settings', labelKey: 'shell:settings.menu', to: '/settings', group: 'admin' },
  ],
  numbers: [],
  ask: false,
};

let app: MountedApp | undefined;
/** Each menu that was drawn, oldest first, one that stayed the same once. */
let seen: string[];
let watch: MutationObserver | undefined;

const entries = (slot: 'sidebar' | 'bottom-nav' = 'sidebar') =>
  [...document.querySelectorAll(`[data-slot="${slot}"] a[href]`)].map((a) => [
    a.textContent,
    a.getAttribute('href'),
  ]);
const labels = () => entries().map(([label]) => label);
/** The entries marked as the open one. */
const open = () =>
  [...document.querySelectorAll('[data-slot="sidebar"] a[aria-current="page"]')].map(
    (a) => a.textContent,
  );

const real = () => import('@erp/config');
const never = () => new Promise(() => {});
const gone = () => {
  throw new Error('the chunk is gone');
};

/**
 * The app as the client draws it for `personal`, whose code of the layer is what `code` gives.
 * `arrange` gives the shell and the runtime another layer, as another answer does. `given`: the pages
 * the shell is handed in place of those of `ownPagesOf`.
 */
async function start(
  personal: PersonalLayer | undefined,
  { code = real, given }: { code?: () => unknown; given?: PersonalLayer['pages'] } = {},
) {
  vi.resetModules();
  vi.doMock('../../src/personal/laying.ts', async () => (await code()) as object);
  const { mountApp } = await import('../render/helpers.tsx');
  const runtime = await import('../../src/index.ts');
  const { useSyncExternalStore } = await import('react');
  let now = personal;
  const told = new Set<() => void>();
  const Shell = () => {
    const mine = useSyncExternalStore(
      (on) => {
        told.add(on);
        return () => told.delete(on);
      },
      () => now,
    );
    return (
      <runtime.RuntimeShell
        user={{ name: 'Ada' }}
        toggleLabel="Toggle"
        sidebarTitle="Sidebar"
        sidebarDescription="Mobile sidebar"
        closeLabel="Close"
        bottomNavLabel="Navigation"
        moreLabel="More"
        navigation={{ desktop: 'both', mobile: 'bottom' }}
        shell={meShell}
        ownPages={given ?? runtime.ownPagesOf(mine)}
      >
        <runtime.PageView />
      </runtime.RuntimeShell>
    );
  };
  seen = [];
  watch = new MutationObserver(() => {
    const menu = labels().join();
    if (menu !== '' && menu !== seen.at(-1)) seen.push(menu);
  });
  watch.observe(document.body, { childList: true, subtree: true });
  const mounted = await mountApp(cfg, '/p/home', {
    children: <Shell />,
    ...(personal ? { personal } : {}),
  });
  app = mounted;
  return {
    runtime,
    mounted,
    arrange: async (to: PersonalLayer) => {
      now = to;
      await act(async () => {
        for (const on of told) on();
      });
      await mounted.arrange(to);
    },
  };
}
/** Waits until the menu is this one. */
const menuIs = (want: string[]) =>
  vi.waitFor(async () => {
    await settle();
    expect(labels()).toEqual(want);
  });

beforeEach(() => {
  vi.spyOn(window.location, 'assign').mockImplementation(() => {});
});
afterEach(async () => {
  watch?.disconnect();
  await app?.unmount();
  app = undefined;
  vi.doUnmock('../../src/personal/laying.ts');
  vi.resetModules();
  vi.restoreAllMocks();
});

describe('own pages in the menu the user arranged', () => {
  it('own menu 1: a page stands where the user put it, and is not added again behind the menu', async () => {
    const root = entry(['i-notes', WEEK.id, 'i-home']);
    await start(layer(root));
    // `Deals`, which the order does not name, follows `Home`; the module follows the last item of
    // the company's own order; a page without a place stands at the end, before the administration.
    await menuIs(['Notes', 'Ask', 'My week', 'Home', 'Deals', 'My month', 'Settings']);
    const bar = entries('bottom-nav').map(([, href]) => href);
    expect(bar.slice(0, 3)).toEqual(['/p/notes', '/inbox', `/my/${WEEK.id}`]);
    // Without the entries of the modules it is the order `applyPersonalNav` gives.
    const laid = applyPersonalNav(navigation, { root }, layer(root)).map(({ id }) => id);
    expect(laid).toEqual(['i-notes', WEEK.id, 'i-home', 'i-deals', MONTH.id]);
    await app?.unmount();
    // First, and last; a page is an entry like any other to the one behind it.
    await start(layer(entry([MONTH.id, 'i-home', 'i-deals', 'i-notes', WEEK.id])));
    await menuIs(['My month', 'Home', 'Deals', 'Notes', 'Ask', 'My week', 'Settings']);
  });

  it('own menu 2: it has its title and the address /my/<id>, is the open one there, and is no page of the app', async () => {
    const { runtime, mounted } = await start(layer(entry([WEEK.id, 'i-home'])));
    await menuIs(['My week', 'Home', 'Deals', 'Notes', 'Ask', 'My month', 'Settings']);
    expect(entries()[0]).toEqual(['My week', `/my/${WEEK.id}`]);
    expect(entries()[5]).toEqual(['My month', `/my/${MONTH.id}`]);
    expect(open()).toEqual(['Home']);
    await click(document.querySelector(`[data-slot="sidebar"] a[href="/my/${WEEK.id}"]`));
    // In the app, not loaded by the browser.
    expect(mounted.navigate.mock.calls).toEqual([[`/my/${WEEK.id}`]]);
    expect(window.location.assign).not.toHaveBeenCalled();
    expect(open()).toEqual(['My week']);
    await mounted.go(`/my/${MONTH.id}/`);
    expect(open()).toEqual(['My month']);
    // An address below one, and the address of a page of the app with its id, are not it.
    for (const other of [`/my/${WEEK.id}/x`, `/p/${WEEK.id}`]) {
      await mounted.go(other);
      expect(open(), other).toEqual([]);
    }
    expect([...runtime.openablePages(cfg)].sort()).toEqual(['deals', 'home', 'notes']);
    expect(runtime.landingPageOf(cfg)).toBe('home');
  });

  it('own menu 3: a page the user hid is nowhere in it, and comes back when it is shown', async () => {
    const { arrange } = await start(layer(entry(['i-home', WEEK.id], [WEEK.id])));
    await menuIs(['Home', 'Deals', 'Notes', 'Ask', 'My month', 'Settings']);
    expect(document.querySelectorAll(`a[href="/my/${WEEK.id}"]`)).toHaveLength(0);
    await arrange(layer(entry(['i-home', WEEK.id], [WEEK.id, MONTH.id])));
    await menuIs(['Home', 'Deals', 'Notes', 'Ask', 'Settings']);
    await arrange(layer(entry(['i-home', WEEK.id], [MONTH.id])));
    await menuIs(['Home', 'Deals', 'Notes', 'Ask', 'My week', 'Settings']);
    await app?.unmount();
    // Whatever the shell is handed: nothing is added to a menu the layer draws.
    await start(layer(entry(['i-home', WEEK.id], [WEEK.id])), { given: [WEEK, MONTH] });
    await menuIs(['Home', 'Deals', 'Notes', 'Ask', 'My month', 'Settings']);
  });

  it('own menu 4: each page stands once: named twice by the answer, by the layout, and while the code loads', async () => {
    const gate = deferred<undefined>();
    const twice = layer(entry(['i-home', WEEK.id, WEEK.id, 'i-deals', WEEK.id]), [
      WEEK,
      MONTH,
      WEEK,
      MONTH,
    ]);
    // The app is on screen before the user has anything of their own.
    const { arrange } = await start(undefined, {
      code: async () => {
        await gate.promise;
        return real();
      },
    });
    await arrange(twice);
    const role = ['Home', 'Deals', 'Notes', 'Ask'];
    expect(labels()).toEqual([...role, 'My week', 'My month', 'Settings']);
    await act(async () => gate.resolve(undefined));
    await menuIs(['Home', 'My week', 'Deals', 'Notes', 'Ask', 'My month', 'Settings']);
    expect(seen.filter((menu) => /My week.*My week|My month.*My month/.test(menu))).toEqual([]);
  });

  it('own menu 5: without the layer they stand behind the menu of the role, but for one the user hid', async () => {
    const role = ['Home', 'Deals', 'Notes', 'Ask'];
    // The feature of the order is off: the answer holds no layout, so nothing is hidden either.
    await start(layer());
    await menuIs([...role, 'My week', 'My month', 'Settings']);
    await app?.unmount();
    // The code of the layer cannot be loaded.
    await start(layer(entry(['i-notes', MONTH.id], [WEEK.id, 'i-deals'])), { code: gone });
    await menuIs([...role, 'My month', 'Settings']);
    expect(seen.filter((menu) => menu.includes('My week'))).toEqual([]);
  });

  it('own menu 6: a start with own pages waits for the code, and one without anything does not', async () => {
    const gate = deferred<undefined>();
    await start(layer(), {
      code: async () => {
        await gate.promise;
        return real();
      },
    });
    expect(app?.host.textContent).toBe('loading');
    await act(async () => gate.resolve(undefined));
    const full = ['Home', 'Deals', 'Notes', 'Ask', 'My week', 'My month', 'Settings'];
    await menuIs(full);
    expect(seen).toEqual([full.join()]);
    await app?.unmount();
    // Nothing of their own, and a layer in which nothing is.
    for (const nothing of [undefined, layer(undefined, [])]) {
      await start(nothing, { code: never });
      expect(labels()).toEqual(['Home', 'Deals', 'Notes', 'Ask', 'Settings']);
      await app?.unmount();
    }
  });
});
