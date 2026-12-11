// The click rule of the shells (QNAV.1, QNAV.5): a plain click on a sidebar link goes through the
// shell's `onNavigate`; modified clicks, new-tab and download links, other origins and hash-only
// links stay with the browser. happy-dom follows an unprevented anchor click, so a bubbling
// listener on `document` records whether the shell prevented the click and then prevents it, so
// the test document never leaves.
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AppShell, inAppHref } from '../src';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;
/** `defaultPrevented` of every click that reached `document`, in order. */
let prevented: boolean[];

function record(event: Event) {
  prevented.push(event.defaultPrevented);
  event.preventDefault();
}

const innerWidth = window.innerWidth;

beforeEach(() => {
  prevented = [];
  document.addEventListener('click', record);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.removeEventListener('click', record);
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: innerWidth,
  });
  history.replaceState(null, '', '/');
});

const text = {
  toggleLabel: 'Toggle',
  sidebarTitle: 'Sidebar',
  sidebarDescription: 'Mobile sidebar',
  closeLabel: 'Close',
};

// A leaf, a sub-entry and a nested sub-entry, plus an external and a hash-only entry.
const nav = [
  {
    key: 'main',
    label: 'Main',
    items: [
      { key: 'home', label: 'Home', href: '/home' },
      {
        key: 'sales',
        label: 'Sales',
        active: true,
        children: [
          { key: 'orders', label: 'Orders', href: '/orders?status=open#top', active: true },
          {
            key: 'deals',
            label: 'Deals',
            active: true,
            children: [{ key: 'board', label: 'Board', href: '/board', active: true }],
          },
        ],
      },
      { key: 'docs', label: 'Docs', href: 'https://docs.example.com/guide' },
      { key: 'top', label: 'Top', href: '#top' },
    ],
  },
];

function render(node: ReactNode) {
  act(() => root.render(node));
}

function shell(onNavigate?: (href: string) => void) {
  render(
    <AppShell {...text} nav={nav} user={{ name: 'Sam Lee' }} onNavigate={onNavigate}>
      <p>content</p>
    </AppShell>,
  );
}

const link = (href: string) => {
  const el = document.querySelector(`[data-slot="sidebar"] a[href="${href}"]`);
  if (!el) throw new Error(`no sidebar link ${href}`);
  return el as HTMLAnchorElement;
};

function click(el: Element, init: MouseEventInit = {}) {
  act(() => {
    el.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init }),
    );
  });
}

it('follows a plain click on a sidebar link through onNavigate without a document load', () => {
  const onNavigate = vi.fn<(href: string) => void>();
  shell(onNavigate);
  // Clicked on the link itself: happy-dom follows a link while a click on its label bubbles through
  // it, before the listeners above it ran (a browser follows it after); the label case is below.
  click(link('/home'));
  click(link('/orders?status=open#top'));
  click(link('/board'));
  expect(onNavigate.mock.calls).toEqual([['/home'], ['/orders?status=open#top'], ['/board']]);
  expect(prevented).toEqual([true, true, true]);
  expect(window.location.pathname).toBe('/');
  // The links stay plain links (open in a new tab, assistive technology).
  expect(link('/home').getAttribute('href')).toBe('/home');
});

it('leaves ctrl, meta, shift, alt and middle clicks to the browser', () => {
  const onNavigate = vi.fn<(href: string) => void>();
  shell(onNavigate);
  for (const init of [
    { ctrlKey: true },
    { metaKey: true },
    { shiftKey: true },
    { altKey: true },
    { button: 1 },
  ]) {
    click(link('/home'), init);
    click(link('/board'), init);
  }
  expect(onNavigate).not.toHaveBeenCalled();
  expect(prevented).toEqual(Array(10).fill(false));
});

it('leaves target=_blank, download, external and hash-only links to the browser', () => {
  const onNavigate = vi.fn<(href: string) => void>();
  shell(onNavigate);
  link('/home').setAttribute('target', '_blank');
  click(link('/home'));
  link('/board').setAttribute('download', '');
  click(link('/board'));
  click(link('https://docs.example.com/guide'));
  click(link('#top'));
  expect(onNavigate).not.toHaveBeenCalled();
  expect(prevented).toEqual([false, false, false, false]);
  // `_self` is the same frame: that link stays in the app.
  link('/home').setAttribute('target', '_self');
  click(link('/home'));
  expect(onNavigate).toHaveBeenCalledWith('/home');
});

it('keeps the plain links when the shell is given no onNavigate', () => {
  shell();
  click(link('/home'));
  click(link('/board'));
  expect(prevented).toEqual([false, false]);
  expect(link('/home').getAttribute('href')).toBe('/home');
});

it('closes the mobile sidebar after an in-app click', async () => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 500 });
  const onNavigate = vi.fn<(href: string) => void>();
  shell(onNavigate);
  const sheet = () => document.querySelector('[data-slot="sidebar"][data-mobile="true"]');
  expect(sheet()).toBeNull();
  await act(async () => {
    (document.querySelector('[data-slot="sidebar-trigger"]') as HTMLElement).click();
  });
  expect(sheet()?.getAttribute('data-state')).toBe('open');
  await act(async () => {
    link('/board').click();
  });
  expect(onNavigate).toHaveBeenCalledWith('/board');
  expect(prevented.at(-1)).toBe(true);
  expect(sheet()?.getAttribute('data-state') ?? 'closed').toBe('closed');
});

it('inAppHref resolves the path of a same-origin link and refuses the rest', () => {
  const anchor = (attrs: Record<string, string>) => {
    const a = document.createElement('a');
    for (const [name, value] of Object.entries(attrs)) a.setAttribute(name, value);
    a.append(document.createElement('span'));
    host.append(a);
    return a;
  };
  const plain = {
    defaultPrevented: false,
    button: 0,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
  };
  const on = (target: EventTarget | null, more: Partial<typeof plain> = {}) => ({
    ...plain,
    ...more,
    target,
  });
  const origin = window.location.origin;

  const page = anchor({ href: '/p/deals?x=1#a' });
  expect(inAppHref(on(page))).toBe('/p/deals?x=1#a');
  expect(inAppHref(on(page.firstElementChild))).toBe('/p/deals?x=1#a');
  expect(inAppHref(on(anchor({ href: `${origin}/p/report` })))).toBe('/p/report');
  expect(inAppHref(on(anchor({ href: '/p/x', target: '_self' })))).toBe('/p/x');
  expect(inAppHref(on(page), origin)).toBe('/p/deals?x=1#a');
  expect(inAppHref(on(page), 'https://other.example.com')).toBeNull();
  expect(inAppHref(on(page, { defaultPrevented: true }))).toBeNull();
  expect(inAppHref(on(page, { button: 2 }))).toBeNull();
  expect(inAppHref(on(anchor({ href: '/p/x', target: 'other' })))).toBeNull();
  expect(inAppHref(on(anchor({ href: '/file.csv', download: 'file.csv' })))).toBeNull();
  expect(inAppHref(on(anchor({ href: 'mailto:sam@example.com' })))).toBeNull();
  expect(inAppHref(on(anchor({ href: `blob:${origin}/1f0c2a7e` })))).toBeNull();
  expect(inAppHref(on(anchor({})))).toBeNull();
  expect(inAppHref(on(host))).toBeNull();
  expect(inAppHref(on(null))).toBeNull();
});
