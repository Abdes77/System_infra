import { act, type ReactNode, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  type AppliedDesign,
  AppShell,
  type AppShellProps,
  DEFAULT_APPLIED_DESIGN,
  type NavGroup,
  ThemeProvider,
} from '../src';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  const el = document.documentElement;
  el.removeAttribute('style');
  el.removeAttribute('class');
  el.removeAttribute('dir');
  el.removeAttribute('lang');
  el.removeAttribute('data-design');
});

function render(node: ReactNode) {
  act(() => root.render(node));
}

const text = {
  toggleLabel: 'Toggle',
  sidebarTitle: 'Sidebar',
  sidebarDescription: 'Mobile sidebar',
  closeLabel: 'Close',
};

const nav: NavGroup[] = [
  {
    key: 'main',
    label: 'Main',
    items: [
      { key: 'home', label: 'Home', href: '/' },
      {
        key: 'sales',
        label: 'Sales',
        children: [
          {
            key: 'deals',
            label: 'Deals',
            children: [{ key: 'board', label: 'Board', href: '/board', active: true }],
          },
          { key: 'companies', label: 'Companies', href: '/companies' },
        ],
      },
    ],
  },
  { key: 'more', label: 'More', items: [{ key: 'reports', label: 'Reports', href: '/reports' }] },
];

function Shell(props: Partial<AppShellProps>) {
  return (
    <AppShell {...text} nav={nav} user={{ name: 'Sam Lee' }} brand={<b>Brand</b>} {...props}>
      <p>content</p>
    </AppShell>
  );
}

const shell = () => document.querySelector('[data-slot="app-shell"]');

async function key(el: Element | null | undefined, k: string) {
  if (!el) throw new Error(`key ${k}: no element`);
  await act(async () => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
  });
}

/** The trigger (a button opening a menu) or sub-menu trigger whose text is `label`. */
function triggerOf(label: string): Element | undefined {
  return [
    ...document.querySelectorAll(
      '[data-slot="dropdown-menu-trigger"], [data-slot="dropdown-menu-sub-trigger"]',
    ),
  ].find((el) => el.textContent?.trim() === label);
}

it('topbar draws no sidebar and reaches every label and link of a nested nav by keyboard', async () => {
  render(<Shell layout="topbar" />);
  expect(shell()?.getAttribute('data-layout')).toBe('topbar');
  expect(document.querySelector('[data-slot="sidebar"]')).toBeNull();
  expect(document.querySelector('[data-slot="sidebar-trigger"]')).toBeNull();
  const bar = host.querySelector('header [data-slot="top-nav"]');
  expect(bar).not.toBeNull();
  // The brand comes first in the header, then the bar, then the user menu.
  const header = host.querySelector('header');
  expect(header?.firstElementChild?.textContent).toBe('Brand');
  expect(header?.lastElementChild?.getAttribute('data-slot')).toBe('user-menu');
  expect(bar?.textContent).toContain('Main');
  expect(bar?.textContent).toContain('More');
  expect(bar?.querySelector('a[href="/"]')?.textContent).toBe('Home');
  expect(bar?.querySelector('a[href="/reports"]')?.textContent).toBe('Reports');
  expect(document.querySelector('a[href="/board"]')).toBeNull();

  // A branch is a menu button; Enter opens it, its nested branch is a sub-menu.
  const sales = triggerOf('Sales');
  expect(sales?.getAttribute('aria-haspopup')).toBe('menu');
  expect(sales?.getAttribute('data-active')).toBe('true');
  await key(sales, 'Enter');
  expect(sales?.getAttribute('aria-expanded')).toBe('true');
  expect(document.querySelector('a[href="/companies"]')?.textContent).toBe('Companies');
  const deals = triggerOf('Deals');
  expect(deals).toBeDefined();
  await key(deals, 'ArrowRight');
  const board = document.querySelector('a[href="/board"]');
  expect(board?.textContent).toBe('Board');
  expect(board?.getAttribute('aria-current')).toBe('page');
  expect(board?.getAttribute('role')).toBe('menuitem');
  expect(document.querySelector('a[href="/companies"]')?.hasAttribute('aria-current')).toBe(false);
});

it('a leaf of the top bar is a link marked as the current page when active', () => {
  render(
    <Shell
      layout="topbar"
      nav={[{ key: 'main', items: [{ key: 'home', label: 'Home', href: '/', active: true }] }]}
    />,
  );
  const home = host.querySelector('[data-slot="top-nav"] a[href="/"]');
  expect(home?.getAttribute('aria-current')).toBe('page');
});

it('data-layout follows the prop, and sidebar is the default', () => {
  render(<Shell />);
  expect(shell()?.getAttribute('data-layout')).toBe('sidebar');
  expect(host.querySelector('[data-slot="sidebar"]')).not.toBeNull();
  expect(host.querySelector('[data-slot="top-nav"]')).toBeNull();
  render(<Shell layout="topbar" />);
  expect(shell()?.getAttribute('data-layout')).toBe('topbar');
  render(<Shell layout="sidebar" />);
  expect(shell()?.getAttribute('data-layout')).toBe('sidebar');
});

it('the shell carries dir="rtl" in both layouts', () => {
  render(<Shell layout="topbar" dir="rtl" />);
  expect(shell()?.getAttribute('dir')).toBe('rtl');
  render(<Shell layout="topbar" lang="ar" />);
  expect(shell()?.getAttribute('dir')).toBe('rtl');
  render(<Shell layout="sidebar" dir="rtl" />);
  expect(shell()?.getAttribute('dir')).toBe('rtl');
});

it('sidebarVariant reaches the sidebar', () => {
  render(<Shell />);
  expect(host.querySelector('[data-slot="sidebar"]')?.getAttribute('data-variant')).toBe('sidebar');
  render(<Shell sidebarVariant="inset" />);
  expect(host.querySelector('[data-slot="sidebar"]')?.getAttribute('data-variant')).toBe('inset');
  render(<Shell sidebarVariant="floating" />);
  expect(host.querySelector('[data-slot="sidebar"]')?.getAttribute('data-variant')).toBe(
    'floating',
  );
});

it('without the props the layout and variant come from the surrounding ThemeProvider design', () => {
  const design = (over: Partial<AppliedDesign>): AppliedDesign => ({
    ...DEFAULT_APPLIED_DESIGN,
    key: 'pack-x',
    ...over,
  });
  render(
    <ThemeProvider lang="en" design={design({ layout: 'topbar' })}>
      <Shell />
    </ThemeProvider>,
  );
  expect(shell()?.getAttribute('data-layout')).toBe('topbar');
  expect(document.querySelector('[data-slot="sidebar"]')).toBeNull();

  render(
    <ThemeProvider lang="en" design={design({ layout: 'sidebar', sidebarVariant: 'floating' })}>
      <Shell />
    </ThemeProvider>,
  );
  expect(shell()?.getAttribute('data-layout')).toBe('sidebar');
  expect(host.querySelector('[data-slot="sidebar"]')?.getAttribute('data-variant')).toBe(
    'floating',
  );

  // A prop wins over the design.
  render(
    <ThemeProvider lang="en" design={design({ layout: 'topbar', sidebarVariant: 'floating' })}>
      <Shell layout="sidebar" sidebarVariant="inset" />
    </ThemeProvider>,
  );
  expect(shell()?.getAttribute('data-layout')).toBe('sidebar');
  expect(host.querySelector('[data-slot="sidebar"]')?.getAttribute('data-variant')).toBe('inset');
});

function Counter() {
  const [count, setCount] = useState(0);
  return (
    <button type="button" data-testid="counter" onClick={() => setCount((c) => c + 1)}>
      {count}
    </button>
  );
}

it('switching sidebar → topbar → sidebar keeps the content state and its DOM node', () => {
  const page = (layout: 'sidebar' | 'topbar') => (
    <AppShell {...text} nav={nav} user={{ name: 'Sam Lee' }} layout={layout}>
      <Counter />
    </AppShell>
  );
  render(page('sidebar'));
  const counter = host.querySelector('[data-testid="counter"]') as HTMLButtonElement;
  const inset = host.querySelector('[data-slot="sidebar-inset"]');
  act(() => counter.click());
  act(() => counter.click());
  expect(counter.textContent).toBe('2');

  render(page('topbar'));
  expect(shell()?.getAttribute('data-layout')).toBe('topbar');
  expect(host.querySelector('[data-testid="counter"]')).toBe(counter);
  expect(host.querySelector('[data-slot="sidebar-inset"]')).toBe(inset);
  expect(counter.textContent).toBe('2');
  act(() => counter.click());

  render(page('sidebar'));
  expect(shell()?.getAttribute('data-layout')).toBe('sidebar');
  expect(host.querySelector('[data-testid="counter"]')).toBe(counter);
  expect(host.querySelector('[data-slot="sidebar-inset"]')).toBe(inset);
  expect(counter.textContent).toBe('3');
});

it('a nested branch’s chevron is the sub-trigger’s last child and turns round right to left', async () => {
  render(
    <ThemeProvider lang="ar" dir="rtl">
      <Shell layout="topbar" />
    </ThemeProvider>,
  );
  await key(triggerOf('Sales'), 'Enter');
  const deals = triggerOf('Deals');
  // The sub-menu opens towards the end (left in RTL); the chevron must point the same way.
  expect(deals?.lastElementChild?.tagName.toLowerCase()).toBe('svg');
  expect(deals?.className.split(/\s+/)).toContain('rtl:[&>svg:last-child]:rotate-180');
  expect(deals?.closest('[dir="rtl"]')).not.toBeNull();
});

it('topbar follows a plain click on a bar link or a menu link through onNavigate (merge of TNAV)', async () => {
  const onNavigate = vi.fn<(href: string) => void>();
  render(<Shell layout="topbar" onNavigate={onNavigate} />);
  const click = (el: Element | null | undefined) => {
    if (!el) throw new Error('click: no element');
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    act(() => {
      el.dispatchEvent(event);
    });
    return event.defaultPrevented;
  };
  const bar = host.querySelector('header [data-slot="top-nav"]');
  expect(click(bar?.querySelector('a[href="/reports"]'))).toBe(true);
  await key(triggerOf('Sales'), 'Enter');
  expect(click(document.querySelector('a[href="/companies"]'))).toBe(true);
  expect(onNavigate.mock.calls).toEqual([['/reports'], ['/companies']]);
  expect(window.location.pathname).toBe('/');
});
