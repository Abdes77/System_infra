import { act, type ReactNode, use } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AppShell, AuthLayout, directionOf, ThemeProvider } from '../src';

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
  document.documentElement.removeAttribute('style');
  document.documentElement.removeAttribute('dir');
  document.documentElement.removeAttribute('lang');
});

function render(node: ReactNode) {
  act(() => root.render(node));
}

const nav = [
  {
    key: 'main',
    label: 'Main',
    items: [
      { key: 'home', label: 'Home', href: '/' },
      {
        key: 'sales',
        label: 'Sales',
        active: true,
        children: [{ key: 'orders', label: 'Orders', href: '/orders', active: true }],
      },
    ],
  },
];

for (const dir of ['ltr', 'rtl'] as const) {
  it(`AppShell renders with dir="${dir}"`, () => {
    render(
      <AppShell {...text} nav={nav} user={{ name: 'Sam Lee' }} dir={dir} brand={<b>Brand</b>}>
        <p>content</p>
      </AppShell>,
    );
    const shell = host.querySelector('[data-slot="app-shell"]');
    expect(shell?.getAttribute('dir')).toBe(dir);
    expect(host.textContent).toContain('Home');
    expect(host.textContent).toContain('Orders');
    expect(host.textContent).toContain('content');
    expect(host.querySelector('[data-slot="user-menu"]')).not.toBeNull();
  });
}

const text = {
  toggleLabel: 'Toggle',
  sidebarTitle: 'Sidebar',
  sidebarDescription: 'Mobile sidebar',
  closeLabel: 'Close',
};

it('AppShell nests a branch in a branch without putting a list item in a list item', () => {
  const deep = [
    {
      key: 'main',
      items: [
        {
          key: 'sales',
          label: 'Sales',
          active: true,
          children: [
            {
              key: 'deals',
              label: 'Deals',
              active: true,
              children: [{ key: 'board', label: 'Board', href: '/board', active: true }],
            },
            { key: 'companies', label: 'Companies', href: '/companies' },
          ],
        },
      ],
    },
  ];
  render(
    <AppShell {...text} nav={deep} user={{ name: 'Sam Lee' }}>
      <p>content</p>
    </AppShell>,
  );
  expect(host.textContent).toContain('Deals');
  expect(host.textContent).toContain('Board');
  expect(host.querySelector('a[href="/board"]')).not.toBeNull();
  expect(host.querySelectorAll('li > li')).toHaveLength(0);
});

it('keeps the shell drawn while its content suspends', async () => {
  let release: () => void = () => {};
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  function Waiting() {
    use(ready);
    return <p>late content</p>;
  }
  // The content suspends from the start: only the content area is blank, the shell is drawn.
  await act(async () =>
    root.render(
      <AppShell {...text} nav={nav} user={{ name: 'Sam Lee' }} brand={<b>Brand</b>}>
        <Waiting />
      </AppShell>,
    ),
  );
  const shell = host.querySelector('[data-slot="app-shell"]');
  expect(shell).not.toBeNull();
  expect(host.textContent).toContain('Brand');
  expect(host.textContent).toContain('Home');
  expect(host.textContent).toContain('Sam Lee');
  expect(host.querySelector('a[href="/"]')).not.toBeNull();
  expect(host.querySelector('[data-slot="user-menu"]')).not.toBeNull();
  // The content area: the `<main>` inside the sidebar inset (a `div`: one `main` on the page).
  const main = host.querySelector('[data-slot="sidebar-inset"] main');
  expect(main).not.toBeNull();
  expect(main?.textContent).toBe('');

  // The content arrives in the same content area of the same shell.
  release();
  await vi.waitFor(async () => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.querySelector('[data-slot="sidebar-inset"] main')?.textContent).toBe(
      'late content',
    );
  });
  expect(host.querySelector('[data-slot="app-shell"]')).toBe(shell);
});

it('ThemeProvider sets the colour variables and dir/lang', () => {
  render(
    <ThemeProvider colors={{ primary: '#112233', accent: '#ffeedd' }} lang="ar-XB">
      <span>x</span>
    </ThemeProvider>,
  );
  const el = document.documentElement;
  expect(el.style.getPropertyValue('--primary')).toBe('#112233');
  expect(el.style.getPropertyValue('--accent')).toBe('#ffeedd');
  expect(el.style.getPropertyValue('--primary-foreground')).toBe('#ffffff');
  expect(el.getAttribute('dir')).toBe('rtl');
  expect(el.getAttribute('lang')).toBe('ar-XB');

  render(
    <ThemeProvider colors={{ primary: '#abcdef' }} lang="en">
      <span>x</span>
    </ThemeProvider>,
  );
  expect(el.style.getPropertyValue('--primary')).toBe('#abcdef');
  expect(el.style.getPropertyValue('--accent')).toBe('');
  expect(el.getAttribute('dir')).toBe('ltr');
});

it('AuthLayout shows the logo slot and children', () => {
  render(
    <AuthLayout logo={<i data-testid="logo" />} title="Sign in">
      <p>form</p>
    </AuthLayout>,
  );
  expect(host.querySelector('[data-slot="auth-logo"] [data-testid="logo"]')).not.toBeNull();
  expect(host.textContent).toContain('form');
});

it('directionOf reads the language', () => {
  expect(directionOf('ar')).toBe('rtl');
  expect(directionOf('ar-XB')).toBe('rtl');
  expect(directionOf('en-GB')).toBe('ltr');
});
