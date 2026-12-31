// Where the focus goes when an action took away the button that held it.
import { type RefObject, useEffect, useRef } from 'react';

/**
 * Once `working` ends and the focus is nowhere (its button is gone), focuses `target` (an element
 * with `tabIndex={-1}`), so a keyboard and a screen reader go on from there and not from the top.
 */
export function useFocusAfter(working: boolean, target: RefObject<HTMLElement | null>): void {
  const was = useRef(working);
  useEffect(() => {
    const ended = was.current && !working;
    was.current = working;
    const held = document.activeElement;
    if (ended && (held === null || held === document.body)) target.current?.focus();
  }, [working, target]);
}
