// A message that is going when its page is taken down: without `endToasts` the library's timer fires
// once `window` is gone, and the run is red by an error of no test ("window is not defined").
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { Toaster, toast } from '../src/components/ui/toaster-view.tsx';
import { endToasts } from './toasts-end.ts';

it('the messages have ended before the page does', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(<Toaster />));
  await act(async () => void toast.success('Saved'));
  const shown = () => document.querySelector('[data-sonner-toast]');
  await vi.waitFor(() => expect(shown()).not.toBeNull());
  await act(async () => void toast.dismiss());
  await vi.waitFor(() => expect(shown()?.getAttribute('data-removed')).toBe('true'));
  await act(async () => root.unmount());
  host.remove();

  await endToasts();
  // The page goes, as at the end of a file; whatever still asks for it is an uncaught error.
  const page = Object.getOwnPropertyDescriptor(globalThis, 'window') as PropertyDescriptor;
  Reflect.deleteProperty(globalThis, 'window');
  try {
    expect('window' in globalThis).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 300));
  } finally {
    Object.defineProperty(globalThis, 'window', page);
    vi.unstubAllGlobals();
  }
});
