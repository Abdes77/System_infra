// `RuntimeShell` with an answer of `me.shell`: a click on an entry stays in the app, icons are drawn
// in the side menu and the bottom bar, a phone reaches what lies in groups, a text of a namespace
// the app did not load at its start is loaded and never shown as its key, right to left, and
// without an answer everything is as it was.
import { readFileSync } from 'node:fs';
import type { MeShell } from '@erp/api-contract';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PageView, RuntimeShell, type RuntimeShellProps } from '../../src/index.ts';
import {
  click,
  config,
  type MountedApp,
  mountApp,
  nav,
  node,
  page,
  settle,
} from '../render/helpers.tsx';

type Entry = MeShell['menu'][number];
const shellOf = (menu: Entry[], numbers: MeShell['numbers'] = []): MeShell => ({
  user: [],
  settings: [],
  menu,
  numbers,
  ask: false,
});
/** An entry with a text the app loads at its start. */
const settingsEntry: Entry = {
  key: 'settings',
  labelKey: 'shell:settings.menu',
  to: '/settings',
  icon: 'settings',
  group: 'admin',
};

const catalog = (name: string) =>
  JSON.parse(readFileSync(`packages/i18n/locales/${name}.json`, 'utf8')) as Record<
    string,
    Record<string, Record<string, string>>
  >;
const en = catalog('en');
const xb = catalog('ar-XB');
/** A label in a namespace that is not loaded at the start (`NAMESPACES` of `@erp/i18n`). */
const LATE = 'knowledge:category.hours';
const late = (c: typeof en) => c.knowledge?.category?.hours as string;

const pages = [
  page('home', 'Home', node('text', { text: 'Welcome home' })),
  page('deals', 'Deals', node('text', { text: 'All deals' })),
  page('board', 'Board', node('text', { text: 'The board' })),
];
const navigation = [
  { ...nav('i-home', 'Home', 'home'), icon: 'home' },
  {
    ...nav('i-sales', 'Sales', undefined, [
      nav('i-deals', 'Deals', 'deals', [nav('i-board', 'Board', 'board')]),
    ]),
    icon: 'briefcase',
  },
];

let app: MountedApp | undefined;
/** Whether a click that reached the document was prevented, so that no document is loaded. */
let prevented: boolean[] = [];
const record = (event: Event) => {
  prevented.push(event.defaultPrevented);
  event.preventDefault();
};
const innerWidth = window.innerWidth;
beforeEach(() => {
  prevented = [];
  document.addEventListener('click', record);
});
afterEach(async () => {
  await app?.unmount();
  app = undefined;
  document.removeEventListener('click', record);
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: innerWidth });
  vi.restoreAllMocks();
});
const phone = () =>
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 500 });

const props: RuntimeShellProps = {
  user: { name: 'Ada' },
  toggleLabel: 'Toggle',
  sidebarTitle: 'Sidebar',
  sidebarDescription: 'Mobile sidebar',
  closeLabel: 'Close',
  bottomNavLabel: 'Navigation',
  moreLabel: 'More',
};
const open = async (more: Partial<RuntimeShellProps>, href = '/p/home') => {
  app = await mountApp(config(pages, navigation), href, {
    children: (
      <RuntimeShell {...props} {...more}>
        {more.children ?? <PageView />}
      </RuntimeShell>
    ),
  });
  return app;
};
const side = (selector: string) => document.querySelector(`[data-slot="sidebar"] ${selector}`);
const bar = (selector: string) => document.querySelector(`[data-slot="bottom-nav"] ${selector}`);
const both = { navigation: { desktop: 'both', mobile: 'bottom' } } as const;

describe('RuntimeShell with the entries of the server', () => {
  it('opens an entry with a route in the app, without loading a document', async () => {
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
    const { navigate } = await open({ shell: shellOf([settingsEntry]), ...both });
    expect(side('[data-slot="sidebar-group-label"]')?.textContent).toBe('Administration');
    await click(side('a[href="/settings"]'));
    expect(navigate.mock.calls).toEqual([['/settings']]);
    expect(prevented).toEqual([true]);
    expect(side('a[href="/settings"]')?.getAttribute('aria-current')).toBe('page');
    await click(bar('a[href="/settings"]'));
    expect(navigate).toHaveBeenCalledTimes(2);
    expect(assign).not.toHaveBeenCalled();
  });

  it('draws the company item’s icon in the side menu and in the bottom bar', async () => {
    await open(both);
    for (const at of [side, bar]) {
      expect(at('a[href="/p/home"] svg')?.getAttribute('class')).toContain('lucide-house');
      expect(at('button svg')?.getAttribute('class')).toContain('lucide-briefcase');
    }
  });

  it('shows numbers and locks with their words', async () => {
    await open(
      {
        shell: shellOf(
          [
            {
              key: 'calendar',
              labelKey: 'shell:navigation.menu',
              to: '/module/calendar',
              locked: 'plan',
              pageId: 'home',
            },
          ],
          [{ key: 'deals', pageId: 'deals', count: 4, textKey: 'common:items' }],
        ),
      },
      '/p/deals',
    );
    expect(side('a[href="/p/home"]')).toBeNull();
    expect(side('a[href="/module/calendar"]')?.textContent).toBe('Home Not in your plan');
    expect(side('a[href="/p/deals"]')?.textContent).toBe('Deals 4 items4');
  });

  it('on a phone reaches a page inside a group of the bar, and closes the list', async () => {
    phone();
    const { navigate } = await open(both);
    expect(document.querySelector('[data-slot="sidebar-trigger"]')).toBeNull();
    const group = bar('button') as HTMLElement;
    group.focus();
    await act(async () => {
      group.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    await settle();
    const list = document.querySelector('[role="menu"]');
    expect([...(list?.querySelectorAll('a') ?? [])].map((a) => a.getAttribute('href'))).toEqual([
      '/p/deals',
      '/p/board',
    ]);
    await click(list?.querySelector('a[href="/p/board"]'));
    expect(navigate).toHaveBeenLastCalledWith('/p/board');
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(document.body.textContent).toContain('The board');
  });

  it('without an answer is the company’s menu; another address loads the document', async () => {
    const { navigate } = await open({
      navLabel: 'Work',
      children: <a href="/settings">Elsewhere</a>,
    });
    const links = [...document.querySelectorAll('[data-slot="sidebar"] a')];
    expect(links.map((a) => a.textContent)).toEqual(['Home']);
    const labels = [...document.querySelectorAll('[data-slot="sidebar-group-label"]')];
    expect(labels.map((el) => el.textContent)).toEqual(['Work']);
    await click(side('a[href="/p/home"]'));
    await click(document.querySelector('main a[href="/settings"]'));
    expect(navigate.mock.calls).toEqual([['/p/home']]);
    expect(prevented).toEqual([true, false]);
  });

  it('carries right to left to the shell with the menu in the language', async () => {
    await open({ shell: shellOf([settingsEntry]), lang: 'ar-XB' });
    expect(document.querySelector('[data-slot="app-shell"]')?.getAttribute('dir')).toBe('rtl');
    expect(side('a[href="/settings"]')).not.toBeNull();
  });
});

describe('an entry whose text is in a namespace the app did not load', () => {
  const lateEntry: Entry = { key: 'hours', labelKey: LATE, to: '/hours' };

  it('shows its text and never its key, also after a change of language; one file a language', async () => {
    const urls: string[] = [];
    let answer: () => void = () => {};
    let held: Promise<void> | undefined;
    const i18n = await initI18n({
      fetcher: async (url) => {
        urls.push(url);
        await held;
        return { ok: true, json: async () => (url === '/locales/en.json' ? en : xb) };
      },
    });
    const seen = new Set<string>();
    const look = () => {
      for (const el of document.querySelectorAll('[data-slot="sidebar"] a')) {
        seen.add(el.textContent ?? '');
      }
    };
    const watch = new MutationObserver(look);
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    app = await mountApp(config(pages, navigation), '/p/home', {
      children: (
        <I18nextProvider i18n={i18n}>
          <RuntimeShell {...props} shell={shellOf([lateEntry, settingsEntry])}>
            <PageView />
          </RuntimeShell>
        </I18nextProvider>
      ),
    });
    expect(side('a[href="/hours"]')?.textContent).toBe(late(en));

    // While the file of the next language is on its way, the old text stands.
    held = new Promise((resolve) => {
      answer = resolve;
    });
    let changed: Promise<unknown> = Promise.resolve();
    await act(async () => {
      changed = i18n.changeLanguage('ar-XB');
    });
    await settle();
    expect(side('a[href="/hours"]')?.textContent).toBe(late(en));
    await act(async () => {
      answer();
      await changed;
    });
    await settle();
    expect(side('a[href="/hours"]')?.textContent).toBe(late(xb));
    expect(late(xb)).not.toBe(late(en));

    look();
    watch.disconnect();
    expect([...seen].filter((text) => text.includes('category') || text.includes(':'))).toEqual([]);
    expect(urls.filter((url) => url === '/locales/en.json')).toHaveLength(1);
    expect(urls.filter((url) => url === '/locales/ar-XB.json')).toHaveLength(1);
  });

  it('is not drawn while its text is missing', async () => {
    await open({ shell: shellOf([{ ...lateEntry, labelKey: 'no-such:text' }, settingsEntry]) });
    expect(side('a[href="/hours"]')).toBeNull();
    expect(side('a[href="/settings"]')).not.toBeNull();
    expect(document.body.textContent).not.toContain('no-such');
  });
});

describe('RuntimeShell with the user’s own pages', () => {
  const ownPages = [
    { id: 'p-two', title: 'Second', position: 2 },
    { id: 'p-one', title: 'First', position: 1 },
  ];
  const links = () =>
    [...document.querySelectorAll('[data-slot="sidebar"] a')].map((a) => [
      a.textContent,
      a.getAttribute('href'),
      a.getAttribute('aria-current'),
    ]);

  it('own pages: the prop absent draws what is drawn today', async () => {
    await open({ shell: shellOf([settingsEntry]) });
    const today = links();
    expect(today.map(([, href]) => href)).toEqual(['/p/home', '/settings']);
    await app?.unmount();
    await open({ shell: shellOf([settingsEntry]), ownPages: [] });
    expect(links()).toEqual(today);
  });

  it('own pages: stand behind the menu in the group with its label, the open one marked', async () => {
    await open({ ownPages, navLabel: 'Work' }, '/my/p-one');
    expect(links()).toEqual([
      ['Home', '/p/home', null],
      ['First', '/my/p-one', 'page'],
      ['Second', '/my/p-two', null],
    ]);
    const labels = [...document.querySelectorAll('[data-slot="sidebar-group-label"]')];
    expect(labels.map((el) => el.textContent)).toEqual(['Work']);
  });

  it('own pages: an entry opens in the app without loading the document', async () => {
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
    const { navigate } = await open({ ownPages, ...both });
    await click(side('a[href="/my/p-two"]'));
    expect(navigate.mock.calls).toEqual([['/my/p-two']]);
    expect(prevented).toEqual([true]);
    expect(side('a[href="/my/p-two"]')?.getAttribute('aria-current')).toBe('page');
    await click(bar('a[href="/my/p-one"]'));
    expect(navigate).toHaveBeenLastCalledWith('/my/p-one');
    expect(assign).not.toHaveBeenCalled();
  });

  it('own pages: an address that is no given page is not taken into the app', async () => {
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
    const { navigate } = await open({ ownPages });
    // Only the menu hands an address to the shell, so one of its links is pointed elsewhere.
    for (const address of ['/my/nobody', '/my/p-one/x']) {
      const link = side('a[href^="/my/"]') as HTMLAnchorElement;
      link.setAttribute('href', address);
      await click(link);
      expect(assign).toHaveBeenLastCalledWith(address);
    }
    expect(navigate).not.toHaveBeenCalled();
  });
});
