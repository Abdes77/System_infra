// The picture of a design pack on the two design pickers (owner's mockups 27 and 28): decoration
// hidden from assistive technology, drawn with token classes inside a box that sets the pack's own
// colour variables from the data it is given, with no colour of its own in the markup.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { DesignPreview, DesignSwatches } from '../src';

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

const COLORS = {
  background: 'oklch(0.9 0 0)',
  sidebar: 'oklch(0.2 0 0)',
  primary: 'oklch(0.4 0.1 250)',
};

it('sets the given colours as variables on its own box and draws the sidebar layout', () => {
  act(() => root.render(<DesignPreview colors={COLORS} layout="sidebar" />));
  const box = host.querySelector<HTMLElement>('[data-slot="design-preview"]');
  expect(box?.getAttribute('aria-hidden')).toBe('true');
  expect(box?.getAttribute('data-layout')).toBe('sidebar');
  expect(box?.style.getPropertyValue('--background')).toBe(COLORS.background);
  expect(box?.style.getPropertyValue('--sidebar')).toBe(COLORS.sidebar);
  expect(box?.querySelector('.bg-sidebar')).not.toBeNull();
  // No colour of its own: only the variables carry colours.
  const markup = (box?.innerHTML ?? '').replace(/style="[^"]*"/g, '');
  expect(markup).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(|oklch\(/i);
});

it('draws a bar in the header and no sidebar for the top bar layout', () => {
  act(() => root.render(<DesignPreview colors={COLORS} layout="topbar" />));
  const box = host.querySelector<HTMLElement>('[data-slot="design-preview"]');
  expect(box?.getAttribute('data-layout')).toBe('topbar');
  expect(box?.querySelector('.bg-sidebar')).toBeNull();
  expect(box?.querySelector('.bg-card')).not.toBeNull();
});

it('shows five swatches, each with its own colour variable, hidden from assistive technology', () => {
  act(() => root.render(<DesignSwatches colors={COLORS} />));
  const swatches = host.querySelector('[data-slot="design-swatches"]');
  expect(swatches?.getAttribute('aria-hidden')).toBe('true');
  const tokens = [...host.querySelectorAll<HTMLElement>('[data-token]')];
  expect(tokens.map((s) => s.dataset.token)).toEqual([
    'sidebar',
    'primary',
    'ring',
    'signal',
    'background',
  ]);
  expect(tokens[0]?.style.getPropertyValue('--sidebar')).toBe(COLORS.sidebar);
});
