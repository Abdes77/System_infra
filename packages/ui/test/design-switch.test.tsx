// Switching design packs live (TDSNS11, QDSN.4–QDSN.6): the real built-in packs `default` and
// `compact-dark-topbar`, applied by the real `appliedDesign` of `@erp/config/design`, change the
// colours, the density, the dark mode and the shell's layout at once; the branding stays on top and
// the page keeps its state and DOM node.
import {
  appliedDesign,
  DESIGN_COLOR_TOKENS,
  type DesignPack,
  designPack,
} from '@erp/config/design';
import { act, type ReactNode, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { type AppliedDesign, AppShell, type NavGroup, ThemeProvider, themeVariables } from '../src';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;
const el = document.documentElement;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  el.removeAttribute('style');
  el.removeAttribute('class');
  el.removeAttribute('dir');
  el.removeAttribute('lang');
  el.removeAttribute('data-design');
});

function render(node: ReactNode) {
  act(() => root.render(node));
}

function pack(key: string): DesignPack {
  const found = designPack(key);
  if (!found) throw new Error(`no pack ${key}`);
  return found;
}

const defaultPack = pack('default');
const compact = pack('compact-dark-topbar');

/** The custom properties in the root's inline style, sorted. */
function inlineVariables(): string[] {
  const names: string[] = [];
  for (let i = 0; i < el.style.length; i++) {
    const name = el.style.item(i);
    if (name.startsWith('--')) names.push(name);
  }
  return names.sort();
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
];

const branding = { primary: '#112233' };
const brandingVars = themeVariables(branding);
const brandingNames = Object.keys(brandingVars).sort();

function Page() {
  const [count, setCount] = useState(0);
  return (
    <button type="button" data-testid="page" onClick={() => setCount((c) => c + 1)}>
      {count}
    </button>
  );
}

const app = (design: AppliedDesign) => (
  <ThemeProvider colors={branding} lang="en" design={design}>
    <AppShell {...text} nav={nav} user={{ name: 'Sam Lee' }} brand={<b>Brand</b>}>
      <Page />
    </AppShell>
  </ThemeProvider>
);

const shell = () => host.querySelector('[data-slot="app-shell"]');

it('default → compact-dark-topbar → default switches the whole look live and remounts nothing', () => {
  const plain = appliedDesign(defaultPack);
  const dark = appliedDesign(compact);
  expect(plain.variables).toEqual({});
  expect(dark.variables['--spacing']).toBe('0.2rem');

  render(app(plain));
  expect(el.getAttribute('data-design')).toBe('default');
  expect(el.classList.contains('dark')).toBe(false);
  expect(el.style.colorScheme).toBe('');
  expect(el.style.getPropertyValue('--spacing')).toBe('');
  expect(inlineVariables()).toEqual(brandingNames);
  expect(shell()?.getAttribute('data-layout')).toBe('sidebar');
  expect(host.querySelector('[data-slot="sidebar"]')).not.toBeNull();
  expect(el.style.getPropertyValue('--primary')).toBe(branding.primary);

  const page = host.querySelector<HTMLButtonElement>('[data-testid="page"]');
  if (!page) throw new Error('page missing');
  act(() => page.click());
  act(() => page.click());
  expect(page.textContent).toBe('2');

  render(app(dark));
  expect(el.getAttribute('data-design')).toBe('compact-dark-topbar');
  expect(el.classList.contains('dark')).toBe(true);
  expect(el.style.colorScheme).toBe('dark');
  expect(el.style.getPropertyValue('--spacing')).toBe('0.2rem');
  expect(el.style.getPropertyValue('--radius')).toBe(compact.radius);
  for (const [name, value] of Object.entries(dark.variables)) {
    // The branding wins where it sets the same variable.
    expect(el.style.getPropertyValue(name)).toBe(brandingVars[name] ?? value);
  }
  expect(dark.variables['--primary']).toBeDefined();
  expect(el.style.getPropertyValue('--primary')).toBe(branding.primary);
  expect(el.style.getPropertyValue('--sidebar-primary')).toBe(brandingVars['--sidebar-primary']);
  expect(el.style.getPropertyValue('--destructive')).toBe(compact.colors.dark.destructive);
  expect(shell()?.getAttribute('data-layout')).toBe('topbar');
  expect(host.querySelector('[data-slot="sidebar"]')).toBeNull();
  expect(host.querySelector('header [data-slot="top-nav"]')).not.toBeNull();
  expect(host.querySelector('[data-testid="page"]')).toBe(page);
  expect(page.textContent).toBe('2');
  act(() => page.click());
  expect(page.textContent).toBe('3');

  render(app(plain));
  expect(el.getAttribute('data-design')).toBe('default');
  expect(el.classList.contains('dark')).toBe(false);
  expect(el.style.colorScheme).toBe('');
  expect(el.style.getPropertyValue('--spacing')).toBe('');
  expect(inlineVariables()).toEqual(brandingNames);
  for (const [name, value] of Object.entries(brandingVars)) {
    expect(el.style.getPropertyValue(name)).toBe(value);
  }
  expect(shell()?.getAttribute('data-layout')).toBe('sidebar');
  expect(host.querySelector('[data-slot="sidebar"]')).not.toBeNull();
  expect(host.querySelector('[data-slot="top-nav"]')).toBeNull();
  expect(host.querySelector('[data-testid="page"]')).toBe(page);
  expect(page.textContent).toBe('3');
});

it('compact-dark-topbar in light mode gives its light set with the top bar', () => {
  const light = appliedDesign(compact, 'light');
  expect(light.mode).toBe('light');
  expect(light.layout).toBe('topbar');
  expect(light.variables['--spacing']).toBe('0.2rem');
  // Over the stylesheet's light set (default's), the variables give exactly the pack's light set.
  for (const token of DESIGN_COLOR_TOKENS) {
    const shown = light.variables[`--${token}`] ?? defaultPack.colors.light[token];
    expect(shown, token).toBe(compact.colors.light[token]);
  }

  render(app(light));
  expect(el.getAttribute('data-design')).toBe('compact-dark-topbar');
  expect(el.classList.contains('dark')).toBe(false);
  expect(el.style.colorScheme).toBe('');
  expect(el.style.getPropertyValue('--spacing')).toBe('0.2rem');
  expect(el.style.getPropertyValue('--primary')).toBe(branding.primary);
  expect(shell()?.getAttribute('data-layout')).toBe('topbar');
  expect(host.querySelector('[data-slot="sidebar"]')).toBeNull();
});
