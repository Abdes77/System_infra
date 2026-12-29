import { useRef } from 'react';

/**
 * The two focus handlers of a `SheetContent` or `DialogContent` that is opened by state: the
 * primitive gives the focus back only to a trigger of its own, so without these it is lost when
 * the drawer or dialog closes. The element that had the focus at the opening gets it back.
 *
 * No `autoFocus` inside: the focus has then left the opener before the primitive reports the
 * opening. The primitive focuses the first field by itself.
 */
export function useReturnFocus() {
  const opener = useRef<Element | null>(null);
  return {
    onOpenAutoFocus: () => {
      opener.current = document.activeElement;
    },
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      if (opener.current instanceof HTMLElement) opener.current.focus();
    },
  };
}
