// The card of the sign-in pages (`AuthLayout`) and what stands above it (`AuthBrand`).
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { AuthBrand, AuthLayout } from '../src';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;
const slot = (name: string) => host.querySelector(`[data-slot="${name}"]`);

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

it('AuthLayout puts the logo above the card and the footer under it', () => {
  act(() =>
    root.render(
      <AuthLayout logo="logo" title="title" footer={<p>footer</p>}>
        content
      </AuthLayout>,
    ),
  );
  const parts = [...(slot('auth-layout')?.children ?? [])].map((el) => el.textContent);
  expect(parts).toEqual(['logo', 'titlecontent', 'footer']);
});

it('AuthLayout without logo, title and footer is the card alone', () => {
  act(() => root.render(<AuthLayout footer={null}>content</AuthLayout>));
  expect(slot('auth-layout')?.children).toHaveLength(1);
  expect(slot('card-title')).toBeNull();
});

it('AuthBrand without a logo: the symbol, 48 by 40 px, and the name, never cut', () => {
  act(() => root.render(<AuthBrand name="Vanyre" logoUrl={null} />));
  expect(slot('brand-mark')?.getAttribute('class')).toContain('h-10 w-12');
  const name = slot('auth-brand')?.querySelector(':scope > span');
  expect(name?.textContent).toBe('Vanyre');
  expect(name?.getAttribute('aria-hidden')).toBeNull();
  expect(name?.getAttribute('class')).toContain('text-[2.125rem]');
  expect(name?.getAttribute('class')).not.toContain('truncate');
});

it('AuthBrand with a logo: the name is on screen once and read aloud once', () => {
  act(() => root.render(<AuthBrand name="Acme" logoUrl="/logo.png" />));
  expect(host.querySelector('img')?.getAttribute('alt')).toBe('Acme');
  expect(slot('brand-mark')).toBeNull();
  const name = slot('auth-brand')?.querySelector(':scope > span');
  expect(name?.textContent).toBe('Acme');
  expect(name?.getAttribute('aria-hidden')).toBe('true');
});
