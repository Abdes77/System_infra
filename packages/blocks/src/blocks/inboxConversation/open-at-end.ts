// Where the page stands when a conversation is opened (TUI17). On a desktop the block is as high as
// the screen (`Component.tsx`), and nothing moves. On a phone, and under a long header, it is
// higher: without this the reply would stand over the newest message, or both be out of sight.
import { type RefObject, useLayoutEffect, useRef } from 'react';

/** What a member does on the page: from then on the page is theirs. */
const ACTS = ['pointerdown', 'touchstart', 'wheel', 'keydown'] as const;
/** So long after the opening a scroll without such an act is the app's, which begins at the top. */
const OPENING_MS = 1_000;

/**
 * Brings the end of the conversation into view, once `ready` says that all of it is drawn, and
 * again when it grows after that (the state of the AI is read later) or when the router puts the
 * page to its top (after a conversation that was kept is drawn), until the member does something.
 * Only where the page opens with the conversation: it begins in the upper half of the
 * screen. A page with something else above it, or one that was scrolled meanwhile, stays as it is.
 * One that was kept is drawn at once, while the browser still stands where the list was scrolled to:
 * that is no scroll of this page, and the router undoes it.
 */
export function useOpenAtEnd(ready: boolean): RefObject<HTMLElement | null> {
  const frame = useRef<HTMLElement>(null);
  const state = useRef<'waiting' | 'following' | 'done'>('waiting');
  const isFirstDraw = useRef(true);
  useLayoutEffect(() => {
    const atOnce = isFirstDraw.current;
    isFirstDraw.current = false;
    const el = frame.current;
    if (!ready || !el || state.current === 'done') return;
    let { top } = el.getBoundingClientRect();
    const begins = atOnce && top < 0 ? top + window.scrollY : top;
    if (state.current === 'waiting' && (begins < 0 || begins >= window.innerHeight / 2)) {
      state.current = 'done';
      return;
    }
    state.current = 'following';
    const opened = Date.now();
    const stop = () => {
      state.current = 'done';
      leave();
    };
    const follow = () => {
      const now = el.getBoundingClientRect();
      // Scrolled back without any of these acts, by the scroll bar for one.
      if (now.top > top + 1 && Date.now() - opened > OPENING_MS) return stop();
      if (now.bottom > window.innerHeight) el.scrollIntoView({ block: 'end' });
      top = el.getBoundingClientRect().top;
    };
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(follow);
    follow();
    observer?.observe(el);
    window.addEventListener('scroll', follow, { passive: true });
    for (const act of ACTS) window.addEventListener(act, stop, { capture: true, passive: true });
    const leave = () => {
      observer?.disconnect();
      window.removeEventListener('scroll', follow);
      for (const act of ACTS) window.removeEventListener(act, stop, true);
    };
    return leave;
  }, [ready]);
  return frame;
}
