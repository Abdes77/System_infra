// What the settings pages share for their controls and lists: the look of a native select and of a
// table's head, and whether the screen is a phone.
import { useSyncExternalStore } from 'react';

/** A native select styled like `Input`. */
export const SELECT_CLASS =
  'h-9 w-full min-w-0 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30';

/** The head cells of a table. */
export const TABLE_HEAD_CLASS =
  'bg-background px-3 text-xs font-bold tracking-[0.06em] text-muted-foreground uppercase rtl:tracking-normal';

const PHONE = '(max-width: 639px)';

/** Below the phone width a row is a card instead of a table row. */
export function usePhone(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const media = window.matchMedia(PHONE);
      media.addEventListener('change', changed);
      return () => media.removeEventListener('change', changed);
    },
    () => window.matchMedia(PHONE).matches,
  );
}
