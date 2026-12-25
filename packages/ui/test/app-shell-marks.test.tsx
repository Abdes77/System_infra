// The small number and the lock at an entry, wherever the shell draws it: the side menu, a nested
// branch, the top bar and its menus, the bottom bar and "More"; what is seen, and the name a screen
// reader reads. And the menus of the phone's bottom bar: one list with every level open.
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { compile } from 'tailwindcss';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell, type AppShellProps, type NavGroup, type NavItem } from '../src';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;
const innerWidth = window.innerWidth;
const width = (value: number) =>
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value });

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  width(innerWidth);
});

const render = (node: ReactNode) => act(() => root.render(node));
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

function shell(nav: NavGroup[], props: Partial<AppShellProps> = {}) {
  render(
    <AppShell
      toggleLabel="Toggle"
      sidebarTitle="Sidebar"
      sidebarDescription="Mobile sidebar"
      closeLabel="Close"
      bottomNavLabel="Navigation"
      moreLabel="More"
      waitingLabel="Something is waiting"
      nav={nav}
      user={{ name: 'Sam Lee' }}
      brand={<b>Brand</b>}
      {...props}
    >
      <p>content</p>
    </AppShell>,
  );
}

/** The name from the content: what is hidden from screen readers is left out. */
function nameOf(el: Element | null | undefined): string {
  if (!el) throw new Error('no element to name');
  const copy = el.cloneNode(true) as Element;
  for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
  return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
}
/** What stands at an entry: the digits, the lock, the dot. */
const marksOf = (el: Element | null | undefined) => ({
  digits: el?.querySelector('[data-slot="nav-badge"]')?.textContent ?? null,
  lock: Boolean(el?.querySelector('[data-slot="nav-lock"]')),
  dot: Boolean(el?.querySelector('[data-slot="nav-dot"]')),
});
const link = (href: string, within: ParentNode = document) =>
  within.querySelector(`a[href="${href}"]`);

const press = (el: Element | null | undefined, key: string) => {
  if (!el) throw new Error(`no element to press ${key} on`);
  return act(async () => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
};
/** A tap: the pointer events of a finger, then the click. */
const tap = (el: Element | null | undefined) => {
  if (!el) throw new Error('no element to tap');
  return act(async () => {
    const init = { bubbles: true, cancelable: true, button: 0, pointerType: 'touch' };
    el.dispatchEvent(new PointerEvent('pointerdown', init));
    el.dispatchEvent(new PointerEvent('pointerup', init));
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  });
};

const counted = (over: Partial<NavItem> = {}): NavItem => ({
  key: 'inbox',
  label: 'Inbox',
  href: '/p/inbox',
  badge: { count: 3, text: '3 unread' },
  ...over,
});
const locked = (over: Partial<NavItem> = {}): NavItem => ({
  key: 'calendar',
  label: 'Calendar',
  href: '/module/calendar',
  locked: { text: 'Not in your plan' },
  ...over,
});
const plain = (key: string): NavItem => ({ key, label: key, href: `/p/${key}` });
const group = (...items: NavItem[]): NavGroup[] => [{ key: 'main', items }];

const COUNTED = { digits: '3', lock: false, dot: false };
const LOCKED = { digits: null, lock: true, dot: false };

describe('a number and a lock', () => {
  it('stand in the side menu, at the top and in a branch inside a branch', () => {
    const nested = (item: NavItem): NavItem => ({
      key: `${item.key}-in`,
      label: 'Branch',
      active: true,
      children: [
        { key: 'deep', label: 'Deep', active: true, children: [{ ...item, active: true }] },
      ],
    });
    shell(group(counted(), locked(), plain('home')));
    expect(nameOf(link('/p/inbox', host))).toBe('Inbox 3 unread');
    expect(marksOf(link('/p/inbox', host))).toEqual(COUNTED);
    expect(nameOf(link('/module/calendar', host))).toBe('Calendar Not in your plan');
    expect(marksOf(link('/module/calendar', host))).toEqual(LOCKED);
    expect(nameOf(link('/p/home', host))).toBe('home');
    expect(marksOf(link('/p/home', host))).toEqual({ digits: null, lock: false, dot: false });

    act(() => root.unmount());
    root = createRoot(host);
    shell(group(nested(counted()), nested(locked())));
    expect(nameOf(link('/p/inbox', host))).toBe('Inbox 3 unread');
    expect(marksOf(link('/p/inbox', host))).toEqual(COUNTED);
    expect(link('/p/inbox', host)?.getAttribute('aria-current')).toBe('page');
    expect(nameOf(link('/module/calendar', host))).toBe('Calendar Not in your plan');
    expect(marksOf(link('/module/calendar', host))).toEqual(LOCKED);
  });

  it('stand in the top bar and in its menus', async () => {
    shell(
      group(counted(), locked(), {
        key: 'more',
        label: 'Office',
        children: [counted({ href: '/p/in' }), locked({ href: '/module/in' })],
      }),
      { layout: 'topbar' },
    );
    expect(nameOf(link('/p/inbox', host))).toBe('Inbox 3 unread');
    expect(marksOf(link('/p/inbox', host))).toEqual(COUNTED);
    expect(nameOf(link('/module/calendar', host))).toBe('Calendar Not in your plan');
    expect(marksOf(link('/module/calendar', host))).toEqual(LOCKED);
    await press(host.querySelector('[data-slot="top-nav"] button'), 'Enter');
    expect(nameOf(link('/p/in'))).toBe('Inbox 3 unread');
    expect(marksOf(link('/p/in'))).toEqual(COUNTED);
    expect(nameOf(link('/module/in'))).toBe('Calendar Not in your plan');
    expect(marksOf(link('/module/in'))).toEqual(LOCKED);
  });

  for (const [device, px] of [
    ['phone', 500],
    ['desktop', 1400],
  ] as const) {
    it(`stand in the bottom bar and under "More" (${device})`, async () => {
      width(px);
      const both = { navigation: { desktop: 'bottom', mobile: 'bottom' } } as const;
      shell(group(locked(), counted(), plain('home')), both);
      const bar = () => host.querySelector('[data-slot="bottom-nav"]') as Element;
      // Open entries first, the locked one after them.
      expect([...bar().querySelectorAll('a')].map(nameOf)).toEqual([
        'Inbox 3 unread',
        'home',
        'Calendar Not in your plan',
      ]);
      expect(marksOf(link('/p/inbox', bar()))).toEqual(COUNTED);
      expect(marksOf(link('/module/calendar', bar()))).toEqual(LOCKED);

      shell(
        group(plain('a'), plain('b'), plain('c'), plain('d'), locked(), plain('e'), counted()),
        both,
      );
      const more = bar().querySelector('[data-slot="bottom-nav-more"]');
      expect(link('/p/inbox', bar())).toBeNull();
      expect(nameOf(more)).toBe('More Something is waiting');
      expect(marksOf(more)).toEqual({ digits: null, lock: false, dot: true });
      await press(more, 'Enter');
      expect([...document.querySelectorAll('[role="menuitem"]')].map(nameOf).sort()).toEqual([
        'Calendar Not in your plan',
        'Inbox 3 unread',
        'e',
      ]);
      expect(marksOf(link('/p/inbox'))).toEqual(COUNTED);
      expect(marksOf(link('/module/calendar'))).toEqual(LOCKED);
    });
  }

  it('without a number under it "More" has no dot and says nothing', () => {
    shell(group(...['a', 'b', 'c', 'd', 'e', 'f'].map(plain)), {
      navigation: { desktop: 'bottom', mobile: 'bottom' },
    });
    const more = host.querySelector('[data-slot="bottom-nav-more"]');
    expect(nameOf(more)).toBe('More');
    expect(marksOf(more).dot).toBe(false);
  });

  it('a group of the bottom bar says that something waits under it', () => {
    const sales = (item: NavItem): NavItem => ({ key: 's', label: 'Sales', children: [item] });
    const props = { navigation: { desktop: 'bottom', mobile: 'bottom' } } as const;
    shell(group(sales({ key: 'in', label: 'In', children: [counted()] })), props);
    const button = () => host.querySelector('[data-slot="bottom-nav"] button');
    expect(nameOf(button())).toBe('Sales Something is waiting');
    expect(marksOf(button()).dot).toBe(true);
    shell(group(sales(plain('home'))), props);
    expect(nameOf(button())).toBe('Sales');
    expect(marksOf(button()).dot).toBe(false);
  });

  it('the label of a lock takes the colour of its row on the accent ground', async () => {
    // A workspace may set the accent to any colour; only the text of the row is readable on it.
    const labelOf = (at: Element | null) =>
      [...(at?.querySelectorAll('span') ?? [])].find((el) => el.textContent === 'Calendar');
    const inside: NavItem = { key: 'more', label: 'Office', children: [locked()] };
    const drawn: Record<string, string | undefined> = {};
    shell(group(locked({ active: true })));
    drawn.side = labelOf(link('/module/calendar', host))?.className;
    shell(group(locked({ active: true })), { layout: 'topbar' });
    drawn.top = labelOf(link('/module/calendar', host))?.className;
    shell(group(inside), { layout: 'topbar' });
    await press(host.querySelector('[data-slot="top-nav"] button'), 'Enter');
    drawn.menu = labelOf(link('/module/calendar'))?.className;

    const theme = '@theme { --color-sidebar-foreground: #111; --color-muted-foreground: #777; }';
    for (const [place, classes] of Object.entries(drawn)) {
      const css = (await compile(`${theme} @tailwind utilities;`)).build(
        (classes ?? '').split(/\s+/),
      );
      const muted = css.search(/color: (var\(--color-|color-mix)/);
      const row = css.indexOf(
        ':where(:is(a:is(:hover, :active, :focus, [data-active=true]))) .in-',
      );
      expect(muted, place).toBeGreaterThan(-1);
      // The later rule wins: both have the weight of one class.
      expect(row, `${place}\n${css}`).toBeGreaterThan(muted);
      expect(css.slice(row), place).toMatch(/^[^{]*\{\s*color: inherit;/);
    }
  });

  it('a number over 99 reads "99+"', () => {
    const digits = (count: number) => {
      shell(group(counted({ badge: { count, text: `${count}` } })));
      return marksOf(link('/p/inbox', host)).digits;
    };
    expect([1, 99, 100].map(digits)).toEqual(['1', '99', '99+']);
  });
});

describe('on a phone', () => {
  const sales: NavItem = {
    key: 'sales',
    label: 'Sales',
    children: [
      plain('companies'),
      { key: 'deals', label: 'Deals', children: [plain('board'), counted()] },
    ],
  };
  const both = { navigation: { desktop: 'side', mobile: 'bottom' } } as const;
  /** The open list: headings with `#`, a level deeper indented by one `>`. */
  const list = () => {
    const level = (el: Element) =>
      '>'.repeat(
        Math.max(0, Number.parseFloat((el as HTMLElement).style.paddingInlineStart || '0.5') - 0.5),
      );
    return [
      ...document.querySelectorAll('[role="menu"] [role="menuitem"], [role="menu"] [id^="_r_"]'),
    ].map((el) =>
      el.getAttribute('role') === 'menuitem'
        ? `${level(el)}${nameOf(el)}`
        : `${level(el)}# ${nameOf(el)}`,
    );
  };
  const SALES = ['# Sales', 'companies', '># Deals', '>board', '>Inbox 3 unread'];

  it('a group of the bar shows every level as one list, by touch, and opens a page', async () => {
    width(500);
    const onNavigate = vi.fn<(href: string) => void>();
    shell(group(plain('home'), sales), { ...both, onNavigate });
    expect(document.querySelector('[data-slot="sidebar-trigger"]')).toBeNull();
    await tap(host.querySelector('[data-slot="bottom-nav"] button'));
    await settle();
    expect(list()).toEqual(SALES);
    // Nothing opens at the side: no entry of the list opens another menu.
    expect(document.querySelector('[role="menu"] [aria-haspopup]')).toBeNull();
    // Each group is named by its heading.
    const names = [...document.querySelectorAll('[role="menu"] [role="group"]')].map(
      (el) => document.getElementById(el.getAttribute('aria-labelledby') ?? '')?.textContent,
    );
    expect(names).toEqual(['Sales', 'Deals']);
    await tap(link('/p/board'));
    expect(onNavigate).toHaveBeenCalledWith('/p/board');
    await settle();
    expect(document.querySelector('[role="menu"]')).toBeNull();
  });

  it('"More" shows its groups, and a labelled part of the menu, by keyboard', async () => {
    width(500);
    const onNavigate = vi.fn<(href: string) => void>();
    shell(
      [
        { key: 'main', items: [...['a', 'b', 'c', 'd'].map(plain), sales, plain('tasks')] },
        { key: 'admin', label: 'Administration', items: [plain('settings')] },
      ],
      { ...both, onNavigate },
    );
    const more = host.querySelector('[data-slot="bottom-nav-more"]');
    (more as HTMLElement).focus();
    await press(more, 'Enter');
    await settle();
    expect(list()).toEqual([...SALES, 'tasks', '# Administration', 'settings']);
    // The arrow keys go through every level; Enter opens the page.
    const walked: string[] = [];
    for (let i = 0; i < 5; i++) {
      walked.push(nameOf(document.activeElement));
      await press(document.activeElement, 'ArrowDown');
      await settle();
    }
    expect(walked).toEqual(['companies', 'board', 'Inbox 3 unread', 'tasks', 'settings']);
    await press(document.activeElement, 'ArrowUp');
    await settle();
    await press(document.activeElement, 'ArrowUp');
    await settle();
    expect(nameOf(document.activeElement)).toBe('Inbox 3 unread');
    await press(document.activeElement, 'Enter');
    expect(onNavigate).toHaveBeenCalledWith('/p/inbox');
    await settle();
    expect(document.querySelector('[role="menu"]')).toBeNull();
  });

  it('the header has the brand beside the menu button and the name for screen readers', () => {
    width(500);
    shell(group(plain('home')));
    const header = host.querySelector('header');
    expect(header?.children[0]?.getAttribute('data-slot')).toBe('sidebar-trigger');
    expect(header?.children[1]?.textContent).toBe('Brand');
    expect(header?.querySelector('[data-slot="user-menu"]')?.textContent).toContain('Sam Lee');
  });

  it('the drawer has a close button that is seen and closes it', async () => {
    width(500);
    shell(group(plain('home')));
    await act(async () =>
      (host.querySelector('[data-slot="sidebar-trigger"]') as HTMLElement).click(),
    );
    const drawer = () => document.querySelector('[data-slot="sidebar"][role="dialog"]');
    const close = [...(drawer()?.querySelectorAll('button') ?? [])].filter(
      (button) => button.textContent === 'Close',
    );
    expect(close).toHaveLength(1);
    expect(drawer()?.className).not.toContain('hidden');
    await act(async () => close[0]?.click());
    await settle();
    expect(drawer()).toBeNull();
  });
});
