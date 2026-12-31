import { useRef } from 'react';

/**
 * The two focus handlers of a `SheetContent` or `DialogContent` that is opened by state: the
 * primitive gives the focus back only to a trigger of its own, so without these it is lost when
 * the drawer or dialog closes. The element that had the focus at the opening gets it back.
 *
 * What opened it may be gone by then (a save took its row out of a filtered list): `elsewhere` gives
 * what takes the focus in its place.
 *
 * No `autoFocus` inside: the focus has then left the opener before the primitive reports the
 * opening. The primitive focuses the first field by itself.
 */
export function useReturnFocus(elsewhere?: () => HTMLElement | null) {
  const opener = useRef<Element | null>(null);
  return {
    onOpenAutoFocus: () => {
      opener.current = document.activeElement;
    },
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      const { current } = opener;
      if (current instanceof HTMLElement && current.isConnected) current.focus();
      else elsewhere?.()?.focus();
    },
  };
}
