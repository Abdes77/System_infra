import { afterEach, describe, expect, it } from 'vitest';
import { PageView, RuntimeShell, toNavItems } from '../../src/index.ts';
import { click, config, h1, type MountedApp, mountApp, nav, node, page } from './helpers.tsx';

let app: MountedApp | undefined;
afterEach(async () => {
  await app?.unmount();
  app = undefined;
});

const pages = [
  page('home', 'Home', node('text', { text: 'Welcome home' })),
  page('deals', 'Deals', node('text', { text: 'All deals' })),
  page('report', 'Deal report', node('text', { text: 'The report' })),
  page('people', 'People', node('text', { text: 'All people' })),
];
// Home; group Sales > Deals (with the subpage Deal report) and People; an empty group.
const navigation = [
  nav('i-home', 'Home', 'home'),
  nav('i-sales', 'Sales', undefined, [
    nav('i-deals', 'Deals', 'deals', [nav('i-report', 'Deal report', 'report')]),
    nav('i-people', 'People', 'people'),
  ]),
  nav('i-empty', 'Empty group'),
];

const sidebarLinks = () =>
  [...document.querySelectorAll('[data-slot="sidebar"] a')].map((a) => [
    a.textContent,
    a.getAttribute('href'),
  ]);

describe('navigation', () => {
  it('nests groups, items and subpages into the sidebar tree', () => {
    const items = toNavItems(navigation, 'en', 'report');
    expect(items).toEqual([
      { key: 'i-home', label: 'Home', href: '/p/home', active: false },
      {
        key: 'i-sales',
        label: 'Sales',
        active: true,
        children: [
          {
            key: 'i-deals',
            label: 'Deals',
            active: true,
            children: [
              { key: 'i-deals:page', label: 'Deals', href: '/p/deals', active: false },
              { key: 'i-report', label: 'Deal report', href: '/p/report', active: true },
            ],
          },
          { key: 'i-people', label: 'People', href: '/p/people', active: false },
        ],
      },
    ]);
  });

  it('draws the nested sidebar with AppShell and opens the way to the open page', async () => {
    app = await mountApp(config(pages, navigation), '/p/report', {
      children: (
        <RuntimeShell
          user={{ name: 'Ada' }}
          toggleLabel="Toggle"
          sidebarTitle="Sidebar"
          sidebarDescription="Mobile sidebar"
          closeLabel="Close"
        >
          <p>content</p>
        </RuntimeShell>
      ),
    });
    const sidebar = document.querySelector('[data-slot="sidebar"]');
    expect(sidebar?.textContent).toContain('Sales');
    expect(sidebar?.textContent).not.toContain('Empty group');
    // The groups on the way to the subpage are open: its link and its parent's own page show.
    expect(sidebarLinks()).toEqual(
      expect.arrayContaining([
        ['Home', '/p/home'],
        ['Deals', '/p/deals'],
        ['Deal report', '/p/report'],
        ['People', '/p/people'],
      ]),
    );
    const report = document.querySelector('[data-slot="sidebar"] a[href="/p/report"]');
    expect(report?.getAttribute('data-active')).toBe('true');
  });

  it('opens a subpage from the sidebar inside the app', async () => {
    app = await mountApp(config(pages, navigation), '/p/deals', {
      children: (
        <RuntimeShell
          user={{ name: 'Ada' }}
          toggleLabel="Toggle"
          sidebarTitle="Sidebar"
          sidebarDescription="Mobile sidebar"
          closeLabel="Close"
        >
          <PageView />
        </RuntimeShell>
      ),
    });
    expect(h1()).toBe('Deals');
    await click(document.querySelector('[data-slot="sidebar"] a[href="/p/report"]'));
    expect(app.navigate).toHaveBeenLastCalledWith('/p/report');
    expect(h1()).toBe('Deal report');
    expect(document.body.textContent).toContain('The report');
  });
});
