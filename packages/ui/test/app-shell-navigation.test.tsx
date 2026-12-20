// The navigation of the shell per device class (owner, 17 and 18 December 2026): the side menu,
// the bottom bar or both, chosen apart for a phone and for a wider window. Without a choice the
// shell is as before: the side menu and no bottom bar.
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AppShell, BOTTOM_NAV_MAX, type NavGroup, type ShellNavigation } from '../src';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;
const innerWidth = window.innerWidth;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: innerWidth,
  });
});

function render(node: ReactNode) {
  act(() => root.render(node));
}

const text = {
  toggleLabel: 'Toggle',
  sidebarTitle: 'Sidebar',
  sidebarDescription: 'Mobile sidebar',
  closeLabel: 'Close',
  bottomNavLabel: 'Navigation',
  moreLabel: 'More',
};

/** `count` pages; the second is a branch with two pages of its own. */
function navOf(count: number): NavGroup[] {
  return [
    {
      key: 'main',
      items: Array.from({ length: count }, (_, i) =>
        i === 1
          ? {
              key: 'p1',
              label: 'Sales',
              children: [
                { key: 'p1a', label: 'Deals', href: '/p/deals' },
                { key: 'p1b', label: 'Quotes', href: '/p/quotes' },
              ],
            }
          : { key: `p${i}`, label: `Page ${i}`, href: `/p/${i}`, active: i === 0 },
      ),
    },
  ];
}

function shell(
  navigation: ShellNavigation | undefined,
  count = 3,
  onNavigate?: (href: string) => void,
) {
  render(
    <AppShell
      {...text}
      nav={navOf(count)}
      user={{ name: 'Sam Lee' }}
      brand={<b data-testid="brand">Brand</b>}
      {...(navigation ? { navigation } : {})}
      {...(onNavigate ? { onNavigate } : {})}
    >
      <p>content</p>
    </AppShell>,
  );
}

const q = (selector: string) => host.querySelector(selector);
const mode = () => q('[data-slot="app-shell"]')?.getAttribute('data-navigation');
const phone = () =>
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 500 });

it('without a choice shows the side menu and no bottom bar', () => {
  shell(undefined);
  expect(mode()).toBe('side');
  expect(q('[data-slot="sidebar-trigger"]')).not.toBeNull();
  expect(q('[data-slot="bottom-nav"]')).toBeNull();
  expect(q('[data-slot="top-brand"]')).toBeNull();
});

it('bottom bar alone in a wide window: floating, no side menu, the brand in the header', () => {
  shell({ desktop: 'bottom', mobile: 'side' });
  expect(mode()).toBe('bottom');
  expect(q('[data-slot="sidebar-trigger"]')).toBeNull();
  expect(q('[data-slot="sidebar"]')).toBeNull();
  expect(q('header [data-slot="top-brand"] [data-testid="brand"]')).not.toBeNull();
  const bar = q('[data-slot="bottom-nav"]');
  expect(bar?.getAttribute('data-floating')).toBe('true');
  expect(bar?.getAttribute('aria-label')).toBe('Navigation');
  // A page is a link, the open one is marked; a branch is a button that opens its pages.
  const first = bar?.querySelector('a[href="/p/0"]');
  expect(first?.getAttribute('aria-current')).toBe('page');
  expect(first?.getAttribute('data-active')).toBe('true');
  expect(bar?.querySelector('a[href="/p/2"]')?.getAttribute('aria-current')).toBeNull();
  expect(bar?.querySelectorAll('li')).toHaveLength(3);
  expect(bar?.querySelector('button')?.textContent).toContain('Sales');
  expect(q('[data-slot="bottom-nav-more"]')).toBeNull();
  expect(host.textContent).toContain('content');
});

it('both in a wide window: the side menu and the bottom bar', () => {
  shell({ desktop: 'both', mobile: 'side' });
  expect(mode()).toBe('both');
  expect(q('[data-slot="sidebar-trigger"]')).not.toBeNull();
  expect(q('[data-slot="bottom-nav"]')).not.toBeNull();
  expect(q('[data-slot="top-brand"]')).toBeNull();
});

it(`shows every entry up to ${BOTTOM_NAV_MAX}, and one less plus "More" beyond that`, () => {
  shell({ desktop: 'bottom', mobile: 'bottom' }, BOTTOM_NAV_MAX);
  expect(host.querySelectorAll('[data-slot="bottom-nav"] li')).toHaveLength(BOTTOM_NAV_MAX);
  expect(q('[data-slot="bottom-nav-more"]')).toBeNull();
  shell({ desktop: 'bottom', mobile: 'bottom' }, BOTTOM_NAV_MAX + 3);
  expect(host.querySelectorAll('[data-slot="bottom-nav"] li')).toHaveLength(BOTTOM_NAV_MAX);
  expect(q('[data-slot="bottom-nav-more"]')?.textContent).toBe('More');
  expect(q(`[data-slot="bottom-nav"] a[href="/p/${BOTTOM_NAV_MAX - 1}"]`)).toBeNull();
});

it('an entry without an icon shows its first letter, hidden from assistive technology', () => {
  shell({ desktop: 'bottom', mobile: 'bottom' });
  const letter = q('[data-slot="bottom-nav"] a[href="/p/0"] span[aria-hidden="true"]');
  expect(letter?.textContent).toBe('P');
});

it('on a phone the phone choice applies: the bar is attached to the edge', () => {
  phone();
  shell({ desktop: 'side', mobile: 'bottom' });
  expect(mode()).toBe('bottom');
  expect(q('[data-slot="sidebar-trigger"]')).toBeNull();
  expect(q('[data-slot="bottom-nav"]')?.getAttribute('data-floating')).toBeNull();
});

it('on a phone with both: the menu button and the bar', () => {
  phone();
  shell({ desktop: 'bottom', mobile: 'both' });
  expect(mode()).toBe('both');
  expect(q('[data-slot="sidebar-trigger"]')).not.toBeNull();
  expect(q('[data-slot="bottom-nav"]')).not.toBeNull();
});

it('a click on a page of the bar goes through onNavigate', () => {
  const onNavigate = vi.fn<(href: string) => void>();
  shell({ desktop: 'bottom', mobile: 'bottom' }, 3, onNavigate);
  act(() => {
    (q('[data-slot="bottom-nav"] a[href="/p/2"]') as HTMLElement).click();
  });
  expect(onNavigate).toHaveBeenCalledWith('/p/2');
});

it('with the top-bar layout the bottom bar alone takes the navigation out of the header', () => {
  render(
    <AppShell
      {...text}
      layout="topbar"
      nav={navOf(3)}
      user={{ name: 'Sam Lee' }}
      navigation={{ desktop: 'bottom', mobile: 'side' }}
    >
      <p>content</p>
    </AppShell>,
  );
  expect(q('[data-slot="top-nav"]')).toBeNull();
  expect(q('[data-slot="bottom-nav"]')).not.toBeNull();
});
