// What the pictures of the shell showed beside the owner's mock-ups (TUI01S07): the header is the
// white of a card with a short line beside what stands at its start, the initials are readable, the
// phone's drawer has no light edge, and a loading placeholder is never the workspace's accent.
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { AppShell, type AppShellProps, PageHeader, Skeleton } from '../src';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;
const innerWidth = window.innerWidth;
const setWidth = (value: number) =>
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value });

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  setWidth(innerWidth);
});

const render = (node: ReactNode) => act(() => root.render(node));
const shell = (props: Partial<AppShellProps> = {}) =>
  render(
    <AppShell
      toggleLabel="Toggle"
      sidebarTitle="Sidebar"
      sidebarDescription="Mobile sidebar"
      closeLabel="Close"
      nav={[{ key: 'main', items: [{ key: 'p', label: 'Page', href: '/p/1' }] }]}
      user={{ name: 'Sam Lee' }}
      brand={<b>Brand</b>}
      headerStart={<i data-slot="start">start</i>}
      {...props}
    />,
  );
const header = () => host.querySelector('header');
const slots = () => [...(header()?.children ?? [])].map((el) => el.getAttribute('data-slot'));
const classes = (el: Element | null | undefined) => el?.className.split(/\s+/) ?? [];

it('draws the header as a card, with a line of 16 px after what stands at its start', () => {
  setWidth(1440);
  shell();
  expect(classes(header())).toEqual(expect.arrayContaining(['bg-card', 'text-card-foreground']));
  // The side menu holds the brand; the line follows its button.
  expect(slots()).toEqual(['sidebar-trigger', 'separator', 'start', 'user-menu']);
  const line = classes(header()?.querySelector('[data-slot="separator"]'));
  // The height the separator has by itself is that of the whole row; this one replaces it.
  expect(line).toContain('data-[orientation=vertical]:h-4');
  expect(line).not.toContain('data-[orientation=vertical]:h-full');

  shell({ navigation: { desktop: 'bottom', mobile: 'bottom' } });
  expect(slots()).toEqual(['top-brand', 'separator', 'start', 'user-menu']);

  // Beside the navigation in the header there is no line.
  shell({ layout: 'topbar', navigation: { desktop: 'side', mobile: 'side' } });
  expect(slots()).toEqual(['top-brand', 'top-nav', 'start', 'user-menu']);
});

it('writes the initials in the text colour of their own ground', () => {
  shell();
  const initials = classes(header()?.querySelector('[data-slot="avatar-fallback"]'));
  expect(initials).toEqual(expect.arrayContaining(['bg-secondary', 'text-secondary-foreground']));
  expect(initials).not.toContain('text-muted-foreground');
});

it('opens the drawer of a phone without a light edge', async () => {
  setWidth(390);
  shell();
  await act(async () =>
    header()?.querySelector<HTMLElement>('[data-slot="sidebar-trigger"]')?.click(),
  );
  const drawer = classes(document.querySelector('[data-slot="sidebar"][data-mobile="true"]'));
  expect(drawer).toContain('border-0');
  expect(drawer).not.toContain('border-e');
});

it('names a section by the title of its page', () => {
  render(<PageHeader titleId="title" title="Settings" />);
  expect(host.querySelector('h1#title')?.textContent).toBe('Settings');
});

it('draws a loading placeholder in the neutral colour, not in the accent of the workspace', () => {
  render(<Skeleton className="h-4" />);
  const placeholder = classes(host.querySelector('[data-slot="skeleton"]'));
  expect(placeholder).toContain('bg-muted');
  expect(placeholder).not.toContain('bg-accent');
});
