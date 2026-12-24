// Where the page stands when a conversation is opened (TUI17). The header, the timeline and the
// reply are together higher than most screens: without this the page would show the header, and on a
// phone the reply over what is left, and the newest message would be out of sight.
import { type RefObject, useLayoutEffect, useRef } from 'react';

/**
 * Brings the end of the conversation into view, once, when `ready` says that all of it is drawn.
 * Only where the page opens with the conversation: it begins in the upper half of the screen. A
 * page with something else above it, or one the member has scrolled meanwhile, stays as it is.
 */
export function useOpenAtEnd(ready: boolean): RefObject<HTMLElement | null> {
  const frame = useRef<HTMLElement>(null);
  const isDone = useRef(false);
  useLayoutEffect(() => {
    if (!ready || isDone.current || !frame.current) return;
    isDone.current = true;
    const { top, bottom } = frame.current.getBoundingClientRect();
    if (top >= 0 && top < window.innerHeight / 2 && bottom > window.innerHeight) {
      frame.current.scrollIntoView({ block: 'end' });
    }
  }, [ready]);
  return frame;
}
