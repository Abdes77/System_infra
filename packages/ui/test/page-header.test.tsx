// The head of a page (TUI01S20, point 1): without a trail and a badge it is, to the attribute, what
// it was before it could have them; with them the trail stands above the title and the badge after
// it, and the buttons of the page keep their places when either arrives.
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { AppShell, Badge, MainAction, PageAction, PageHeader } from '../src';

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
const render = (node: ReactNode) => act(() => root.render(node));
const q = (selector: string) => host.querySelector<HTMLElement>(selector);

const PLAIN =
  '<div data-slot="page-header" class="flex flex-wrap items-center justify-end gap-2 md:min-h-[2.25rem]">' +
  '<h1 id="t" class="min-w-0 grow text-[1.625rem] leading-8 font-bold tracking-tight wrap-break-word">Deals</h1>' +
  '<div data-slot="page-actions-page" data-action-place="page" class="empty:hidden flex flex-wrap items-center gap-2 max-md:w-full"></div>' +
  '<div data-slot="page-actions-main" data-action-place="main" class="empty:hidden"></div></div>';

it('without a trail and a badge it draws what it drew before', () => {
  render(<PageHeader title="Deals" titleId="t" />);
  expect(host.innerHTML).toBe(PLAIN);
  render(<PageHeader title="Deals" titleId="t" trail={[]} badge={undefined} />);
  expect(host.innerHTML).toBe(PLAIN);
});

it('has the trail above the title, with a link only where one leads on, and the badge after it', () => {
  render(
    <PageHeader
      title="Big deal"
      trail={[{ label: 'Sales', href: '/p/sales' }, { label: 'Deal' }]}
      trailLabel="Breadcrumb"
      badge={<Badge>Won</Badge>}
    />,
  );
  const head = q('[data-slot="page-header"]');
  expect(
    [...(head?.children ?? [])].map((el) => el.getAttribute('data-slot') ?? el.tagName),
  ).toEqual(['breadcrumb', 'H1', 'page-badge', 'page-actions-page', 'page-actions-main']);
  const nav = q('nav');
  expect(nav?.getAttribute('aria-label')).toBe('Breadcrumb');
  // A row of its own.
  expect(nav?.className.split(' ')).toContain('basis-full');
  const steps = [...host.querySelectorAll('[data-slot="breadcrumb-item"]')];
  expect(steps.map((el) => el.textContent)).toEqual(['Sales', 'Deal']);
  expect([...host.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['/p/sales']);
  // The arrows are drawn only, and point the way the text runs.
  for (const arrow of host.querySelectorAll('[data-slot="breadcrumb-separator"]')) {
    expect(arrow.getAttribute('aria-hidden')).toBe('true');
    expect(arrow.className.split(' ')).toContain('rtl:rotate-180');
  }
  // The title is the name alone: neither the trail nor the badge is read with it.
  expect(host.querySelectorAll('h1')).toHaveLength(1);
  expect(q('h1')?.textContent).toBe('Big deal');
  expect(q('[data-slot="page-badge"]')?.textContent).toBe('Won');
});

it('keeps the buttons of the page when a trail and a badge arrive', () => {
  const page = (head: ReactNode) =>
    render(
      <AppShell
        nav={[]}
        user={{ name: 'Sam Lee' }}
        toggleLabel="Toggle"
        sidebarTitle="Sidebar"
        sidebarDescription="Sidebar"
        closeLabel="Close"
      >
        {head}
        <MainAction>Edit</MainAction>
        <PageAction>PDF</PageAction>
      </AppShell>,
    );
  const button = (name: string) =>
    [...host.querySelectorAll('button')].find((b) => b.textContent === name);
  page(<PageHeader title="Deal" />);
  const [edit, pdf] = [button('Edit'), button('PDF')];
  edit?.focus();
  page(<PageHeader title="Big deal" trail={[{ label: 'Deal' }]} badge={<Badge>Won</Badge>} />);
  expect(button('Edit')).toBe(edit);
  expect(button('PDF')).toBe(pdf);
  expect(document.activeElement).toBe(edit);
  expect(q('[data-slot="page-header"]')?.contains(edit ?? null)).toBe(true);
});
