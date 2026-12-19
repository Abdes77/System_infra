// The platform's symbol (`BrandMark`): decoration that takes its colours from the text around it
// and from the `signal` token, so a design pack and the dark sidebar recolour it.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { BrandMark } from '../src';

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

it('BrandMark is hidden from assistive technology and holds no colour of its own', () => {
  act(() => root.render(<BrandMark className="size-6" />));
  const svg = host.querySelector('svg[data-slot="brand-mark"]');
  expect(svg?.getAttribute('aria-hidden')).toBe('true');
  expect(svg?.getAttribute('class')).toContain('size-6');
  const pieces = [...host.querySelectorAll('polygon')].map((p) => p.getAttribute('class'));
  expect(pieces).toEqual([
    'fill-current stroke-current',
    'fill-current stroke-current',
    'fill-signal stroke-signal',
  ]);
  expect(host.innerHTML).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(|oklch\(/i);
});
