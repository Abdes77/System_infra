// The shell's menus are not modal (a modal menu hides a page whose links keep the focus), and do
// by themselves what a modal one did; one `main`; drawers keep the notch and home bar free.
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { AppShell, AuthLayout, Sheet, SheetContent, SheetTitle } from '../src';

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
});

async function render(node: ReactNode) {
  await act(async () => root.render(node));
}

/** Menus move and give back the focus a tick later. */
async function tick() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

const text = {
  toggleLabel: 'Toggle',
  sidebarTitle: 'Sidebar',
  sidebarDescription: 'Mobile sidebar',
  closeLabel: 'Close',
};
const shell = (
  <AppShell
    {...text}
    nav={[{ key: 'main', items: [{ key: 'home', label: 'Home', href: '/' }] }]}
    user={{ name: 'Sam Lee' }}
    userMenu={[{ key: 'out', label: 'Sign out', onSelect: () => {} }]}
  >
    <a href="/elsewhere">elsewhere</a>
  </AppShell>
);

const button = () => host.querySelector<HTMLButtonElement>('[data-slot="user-menu"]');
const menu = () => document.querySelector('[role="menu"]');
const shield = () => document.querySelector<HTMLElement>('[data-slot="menu-shield"]');

async function open() {
  await act(async () => {
    button()?.focus();
    button()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  await tick();
}

it('has one main, the content', async () => {
  await render(shell);
  expect(host.querySelectorAll('main')).toHaveLength(1);
  expect(host.querySelector('[data-slot="sidebar-inset"]')?.tagName).toBe('DIV');
});

it('opens the user menu without hiding the page, closes on Escape and gives the focus back', async () => {
  await render(shell);
  await open();
  expect(menu()).not.toBeNull();
  // Nothing of the page is hidden from screen readers while its links keep the focus.
  expect(document.querySelector('[aria-hidden="true"] a[href]')).toBeNull();
  expect(shield()).not.toBeNull();
  await act(async () => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
  });
  await tick();
  expect(menu()).toBeNull();
  expect(shield()).toBeNull();
  expect(document.activeElement).toBe(button());
});

it('closes on a press outside, which lands on the layer over the page, and gives the focus back', async () => {
  await render(shell);
  await open();
  await act(async () => {
    shield()?.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }),
    );
  });
  await tick();
  expect(menu()).toBeNull();
  expect(document.activeElement).toBe(button());
});

it('keeps the safe area of a drawer at each side, not twice where the caller pads itself', async () => {
  const drawer = (side: 'start' | 'end', className = '') => (
    <Sheet open>
      <SheetContent
        side={side}
        closeLabel="Close"
        className={className}
        aria-describedby={undefined}
      >
        <SheetTitle>Title</SheetTitle>
      </SheetContent>
    </Sheet>
  );
  const content = () => document.querySelector('[data-slot="sheet-content"]');
  const close = () => content()?.querySelector('button');
  await render(drawer('end'));
  expect(content()?.className).toContain('pt-[env(safe-area-inset-top,0px)]');
  expect(content()?.className).toContain('pb-[env(safe-area-inset-bottom,0px)]');
  expect(content()?.className).toContain('pe-[max(');
  expect(close()?.className).toContain('end-[calc(max(');
  await render(drawer('start'));
  expect(content()?.className).toContain('ps-[max(');
  expect(content()?.className).not.toContain('pe-[max(');
  expect(close()?.className).toContain('top-[calc(env(safe-area-inset-top,0px)+1rem)]');
  expect(close()?.className).not.toContain('end-[calc');
  // The side menu passes `p-0` and pads what it draws itself.
  await render(drawer('start', 'p-0'));
  expect(content()?.className).not.toContain('safe-area');
});

it('keeps the sign-in page inside the safe area', async () => {
  await render(<AuthLayout>form</AuthLayout>);
  const layout = host.querySelector('[data-slot="auth-layout"]');
  expect(layout?.className).toContain('pt-[max(1.5rem,env(safe-area-inset-top,0px))]');
  expect(layout?.className).toContain('pb-[max(1.5rem,env(safe-area-inset-bottom,0px))]');
});
