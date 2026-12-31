// For what takes a focused button away: where the keyboard goes then.
import { type RefObject, useLayoutEffect, useRef } from 'react';

/**
 * Calls `onLost` when the element is taken away while the focus is on it or in it, just before it
 * goes: the browser would leave a keyboard at the top of the page.
 */
export function useFocusLost<T extends HTMLElement>(
  element: RefObject<T | null>,
  onLost: (element: T) => void,
): void {
  const lost = useRef(onLost);
  lost.current = onLost;
  useLayoutEffect(() => {
    const el = element.current;
    return () => {
      if (el?.contains(document.activeElement)) lost.current(el);
    };
  }, [element]);
}
