import { act, type ReactNode, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import {
  type AppliedDesign,
  DEFAULT_APPLIED_DESIGN,
  ThemeProvider,
  themeVariables,
  useDesign,
  useTheme,
} from '../src';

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

/** The custom properties in the root's inline style, sorted. */
function inlineVariables(): string[] {
  const names: string[] = [];
  for (let i = 0; i < el.style.length; i++) {
    const name = el.style.item(i);
    if (name.startsWith('--')) names.push(name);
  }
  return names.sort();
}

const branding = { primary: '#112233', accent: '#ffeedd' };
const brandingNames = Object.keys(themeVariables(branding)).sort();

const packA: AppliedDesign = {
  key: 'pack-a',
  mode: 'light',
  variables: {
    '--radius': '0.25rem',
    '--primary': 'oklch(0.5 0.2 250)',
    '--background': '#fafafa',
  },
  layout: 'sidebar',
  sidebarVariant: 'floating',
};
const packB: AppliedDesign = {
  key: 'pack-b',
  mode: 'dark',
  variables: { '--spacing': '0.3rem', '--font-sans': 'system-ui', '--sidebar': '#101010' },
  layout: 'topbar',
  sidebarVariant: 'inset',
};

it('without a design the root has data-design="default", no dark mode and only the branding', () => {
  render(
    <ThemeProvider colors={branding} lang="en">
      <span>x</span>
    </ThemeProvider>,
  );
  expect(el.getAttribute('data-design')).toBe('default');
  expect(el.classList.contains('dark')).toBe(false);
  expect(el.style.colorScheme).toBe('');
  expect(el.style.getPropertyValue('color-scheme')).toBe('');
  expect(inlineVariables()).toEqual(brandingNames);
  expect(el.style.length).toBe(brandingNames.length);
});

it('sets a design’s variables; mode dark adds the class and colorScheme dark', () => {
  render(
    <ThemeProvider lang="en" design={packA}>
      <span>x</span>
    </ThemeProvider>,
  );
  expect(el.getAttribute('data-design')).toBe('pack-a');
  for (const [k, v] of Object.entries(packA.variables)) {
    expect(el.style.getPropertyValue(k)).toBe(v);
  }
  expect(el.classList.contains('dark')).toBe(false);
  expect(el.style.colorScheme).toBe('');

  render(
    <ThemeProvider lang="en" design={packB}>
      <span>x</span>
    </ThemeProvider>,
  );
  expect(el.getAttribute('data-design')).toBe('pack-b');
  for (const [k, v] of Object.entries(packB.variables)) {
    expect(el.style.getPropertyValue(k)).toBe(v);
  }
  expect(el.classList.contains('dark')).toBe(true);
  expect(el.style.colorScheme).toBe('dark');
});

it('a branding primary wins over the pack’s --primary', () => {
  render(
    <ThemeProvider colors={{ primary: '#abcdef' }} lang="en" design={packA}>
      <span>x</span>
    </ThemeProvider>,
  );
  expect(el.style.getPropertyValue('--primary')).toBe('#abcdef');
  expect(el.style.getPropertyValue('--sidebar-primary')).toBe('#abcdef');
  expect(el.style.getPropertyValue('--radius')).toBe('0.25rem');
});

function Counter({ nodes }: { nodes: HTMLElement[] }) {
  const [count, setCount] = useState(0);
  const ref = useRef<HTMLButtonElement>(null);
  const design = useDesign();
  return (
    <button
      type="button"
      data-slot="counter"
      data-design-key={design.key}
      ref={(node) => {
        ref.current = node;
        if (node && !nodes.includes(node)) nodes.push(node);
      }}
      onClick={() => setCount((c) => c + 1)}
    >
      {count}
    </button>
  );
}

it('switching A to B to default removes what was set and never remounts a child', () => {
  const nodes: HTMLElement[] = [];
  const tree = (design?: AppliedDesign) => (
    <ThemeProvider colors={branding} lang="en" design={design}>
      <Counter nodes={nodes} />
    </ThemeProvider>
  );
  render(tree(packA));
  const button = host.querySelector<HTMLButtonElement>('[data-slot="counter"]');
  if (!button) throw new Error('counter missing');
  for (let i = 0; i < 3; i++) act(() => button.click());
  expect(button.textContent).toBe('3');
  expect(button.getAttribute('data-design-key')).toBe('pack-a');

  const check = (key: string) => {
    const now = host.querySelector('[data-slot="counter"]');
    expect(now).toBe(button);
    expect(nodes).toEqual([button]);
    expect(now?.textContent).toBe('3');
    expect(now?.getAttribute('data-design-key')).toBe(key);
  };

  render(tree(packB));
  check('pack-b');
  for (const k of Object.keys(packA.variables)) {
    if (!(k in packB.variables) && !brandingNames.includes(k)) {
      expect(el.style.getPropertyValue(k)).toBe('');
    }
  }
  expect(el.style.getPropertyValue('--primary')).toBe(branding.primary);
  expect(el.classList.contains('dark')).toBe(true);
  expect(el.style.colorScheme).toBe('dark');

  render(tree());
  check('default');
  expect(el.getAttribute('data-design')).toBe('default');
  expect(el.classList.contains('dark')).toBe(false);
  expect(el.style.colorScheme).toBe('');
  expect(inlineVariables()).toEqual(brandingNames);
  expect(el.style.length).toBe(brandingNames.length);
  for (const [k, v] of Object.entries(themeVariables(branding))) {
    expect(el.style.getPropertyValue(k)).toBe(v);
  }

  render(tree(DEFAULT_APPLIED_DESIGN));
  check('default');
});

it('unmount removes everything the provider set', () => {
  render(
    <ThemeProvider colors={branding} lang="en" design={packB}>
      <span>x</span>
    </ThemeProvider>,
  );
  expect(el.style.length).toBeGreaterThan(0);
  act(() => root.unmount());
  root = createRoot(host);
  expect(el.hasAttribute('data-design')).toBe(false);
  expect(el.classList.contains('dark')).toBe(false);
  expect(el.style.colorScheme).toBe('');
  expect(el.style.length).toBe(0);
});

it('keeps a dark class it did not add', () => {
  el.classList.add('dark');
  render(
    <ThemeProvider lang="en" design={packB}>
      <span>x</span>
    </ThemeProvider>,
  );
  act(() => root.unmount());
  root = createRoot(host);
  expect(el.classList.contains('dark')).toBe(true);
});

it('useTheme returns the design and keeps the same value for an equal design', () => {
  const seen: ReturnType<typeof useTheme>[] = [];
  function Probe() {
    seen.push(useTheme());
    return null;
  }
  render(
    <ThemeProvider lang="en" design={packA}>
      <Probe />
    </ThemeProvider>,
  );
  expect(seen.at(-1)?.design).toEqual(packA);
  expect(seen.at(-1)?.dir).toBe('ltr');
  // A new object with the same key, mode and variables does not give a new context value.
  render(
    <ThemeProvider lang="en" design={{ ...packA }}>
      <Probe />
    </ThemeProvider>,
  );
  expect(seen.at(-1)).toBe(seen.at(-2));
  expect(DEFAULT_APPLIED_DESIGN).toEqual({
    key: 'default',
    mode: 'light',
    variables: {},
    layout: 'sidebar',
    sidebarVariant: 'sidebar',
  });
});
