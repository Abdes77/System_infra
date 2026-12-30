// Whether the calendar is on a phone: narrower than `sm`, the width from which its toolbar is as on
// a desktop. `useIsMobile` of `@erp/ui` is not used: it turns at 768 px, where the month grid with
// its titles still fits, says "desktop" on the first render, and fails without `matchMedia`.
import { useSyncExternalStore } from 'react';

const PHONE = '(width < 40rem)';

const query = () => (typeof window.matchMedia === 'function' ? window.matchMedia(PHONE) : null);

function subscribe(changed: () => void): () => void {
  const list = query();
  list?.addEventListener('change', changed);
  return () => list?.removeEventListener('change', changed);
}

/** True below 640 px, also after the window is resized; false without `matchMedia`. */
export const usePhone = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => query()?.matches ?? false,
    () => false,
  );
