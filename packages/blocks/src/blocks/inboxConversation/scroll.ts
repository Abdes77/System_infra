// Where the timeline stands (TUI17, QU17.8): the newest message in view on opening, what is being
// read stays where it is when older messages come in above it or a new one below, and at the end
// the view follows. The place is put right before the browser paints; the browser's own scroll
// anchoring is switched off, because Safari has none and two corrections would add up.
import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { takeOpened } from '../../inbox/opened.ts';
import { useOpenLead } from './reply-context.ts';
import { hasNew } from './timeline-model.ts';

/** So near the end the view counts as standing at it, in pixels. */
const AT_END = 24;
/** So near the top the older messages are asked for. */
const NEAR_TOP = 160;

/** The index of the first of `count` rows, stacked in order, that ends below `y`; -1: none. */
export function firstBelow(count: number, endOf: (index: number) => number, y: number): number {
  let low = 0;
  let high = count;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (endOf(middle) > y) high = middle;
    else low = middle + 1;
  }
  return low < count ? low : -1;
}

/** Something in view, and where it stood in the content. */
interface Held {
  el: HTMLElement;
  /** Inside a message, whose rows alone are measured from the view. */
  isPart: boolean;
  top: number;
}

interface Place {
  /** The view stands at the end and follows what comes. */
  following: boolean;
  /** What holds the place, the best first; the first that is still there counts. */
  held: readonly Held[];
  /** The distance to the end of the content: for when none of them is there. */
  fromEnd: number;
  /** The height of the content then. */
  height: number;
}

const partTop = (view: HTMLElement, part: HTMLElement): number =>
  part.getBoundingClientRect().top - view.getBoundingClientRect().top + view.scrollTop;

/**
 * The first thing in `row` that begins below the top edge of the view, or the innermost one without
 * parts that the edge cuts; null: all it has stands above the edge.
 */
function partAt(row: Element, edge: number): HTMLElement | null {
  for (const part of row.children as HTMLCollectionOf<HTMLElement>) {
    const { top, bottom } = part.getBoundingClientRect();
    // What only a screen reader reads is one pixel high.
    if (bottom - top <= 1 || bottom <= edge) continue;
    const found = top >= edge || part.childElementCount === 0 ? part : partAt(part, edge);
    if (found) return found;
  }
  return null;
}

/**
 * Where the view stands; a message holds the place better than a day, which may move up. A message
 * the edge of the view cuts may become higher above that edge (a file that was checked is shown as
 * a picture): a part of it holds the place then, and when that part goes, the message below.
 */
function placeOf(view: HTMLElement, list: HTMLElement): Place {
  const rows = list.children as HTMLCollectionOf<HTMLElement>;
  const end = (index: number) => {
    const row = rows[index] as HTMLElement;
    return row.offsetTop + row.offsetHeight;
  };
  let at = firstBelow(rows.length, end, view.scrollTop);
  while (at >= 0 && at < rows.length && rows[at]?.dataset.messageId === undefined) at += 1;
  const row = rows[at];
  const held: Held[] = [];
  if (row) {
    const isCut = row.offsetTop < view.scrollTop;
    const part = isCut ? partAt(row, view.getBoundingClientRect().top) : null;
    if (part) held.push({ el: part, isPart: true, top: partTop(view, part) });
    let next = at + 1;
    while (next < rows.length && rows[next]?.dataset.messageId === undefined) next += 1;
    const below = isCut ? (rows[next] ?? (part ? null : row)) : row;
    if (below) held.push({ el: below, isPart: false, top: below.offsetTop });
  }
  const fromEnd = view.scrollHeight - view.scrollTop;
  return {
    following: fromEnd - view.clientHeight <= AT_END,
    held,
    fromEnd,
    height: view.scrollHeight,
  };
}

interface TimelineScroll {
  /** The element that scrolls; it is positioned, so that rows are measured from it. */
  view: RefObject<HTMLDivElement | null>;
  /** The list of rows in it; a message's element carries `data-message-id`. */
  list: RefObject<HTMLOListElement | null>;
  onScroll(): void;
  /** Something new came while the member reads further up. */
  behind: boolean;
  toEnd(): void;
}

export function useTimelineScroll(input: {
  /** The messages' ids, oldest first; the same array while they are the same. */
  ids: readonly string[];
  /** The newest press that has no answer: the view goes to it when it is new. */
  attempt: string | null;
  hasOlder: boolean;
  loadOlder(): void;
}): TimelineScroll {
  const view = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const place = useRef<Place>({ following: true, held: [], fromEnd: 0, height: 0 });
  const shown = useRef<{ ids: readonly string[]; attempt: string | null }>(null);
  /** The oldest message when older ones were last asked for by the scroll: once for each. */
  const askedAbove = useRef<string>(undefined);
  const [behind, setBehind] = useState(false);
  const latest = useRef(input);
  latest.current = input;

  /** Remembers the place, and reads on when its top is in view. */
  const look = useCallback((): void => {
    // Not on the screen (another tab of the page): there is no place.
    if (!view.current || !list.current || view.current.clientHeight === 0) return;
    place.current = placeOf(view.current, list.current);
    if (place.current.following) setBehind(false);
    const { ids, hasOlder, loadOlder } = latest.current;
    const oldest = ids[0] ?? '';
    if (!hasOlder || view.current.scrollTop > NEAR_TOP || askedAbove.current === oldest) return;
    askedAbove.current = oldest;
    loadOlder();
  }, []);

  /** Puts the place right after the content or the size changed. */
  const settle = useCallback((): void => {
    const el = view.current;
    if (!el || el.clientHeight === 0) return;
    const { following, held, fromEnd } = place.current;
    const by = held.find((h) => h.el.isConnected);
    if (following) el.scrollTop = el.scrollHeight;
    else if (by) {
      const moved = (by.isPart ? partTop(el, by.el) : by.el.offsetTop) - by.top;
      // A part is measured in fractions of a pixel.
      if (Math.abs(moved) >= 0.5) el.scrollTop += moved;
    } else el.scrollTop = el.scrollHeight - fromEnd;
    look();
  }, [look]);

  /**
   * The browser tells of a scroll a frame later, also of one made here. When the content grew in
   * between (the files of a message), that is no member who scrolled away from the end: the place
   * is put right first.
   */
  const onScroll = useCallback((): void => {
    const el = view.current;
    if (!el) return;
    const { following, fromEnd, height } = place.current;
    const wentUp = following && el.scrollTop < height - fromEnd - AT_END;
    if (el.scrollHeight === height || wentUp) look();
    else settle();
  }, [look, settle]);

  const { ids, attempt } = input;
  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = { ids, attempt };
    if (before && attempt !== null && attempt !== before.attempt) place.current.following = true;
    else if (before && !place.current.following && hasNew(before.ids, ids)) setBehind(true);
    settle();
  });
  // A picture that arrives, a window that turns, a tab that is opened.
  useLayoutEffect(() => {
    if (typeof ResizeObserver === 'undefined' || !view.current || !list.current) return;
    const observer = new ResizeObserver(settle);
    observer.observe(view.current);
    observer.observe(list.current);
    return () => observer.disconnect();
  }, [settle]);

  // Opened from the list, whose pressed row is gone: the keyboard goes on here. Nothing else takes
  // the focus, and the page stays where it stands.
  const leadId = useOpenLead();
  useEffect(() => {
    if (leadId !== null && takeOpened(leadId) && document.activeElement === document.body) {
      view.current?.focus({ preventScroll: true });
    }
  }, [leadId]);

  const toEnd = useCallback((): void => {
    place.current.following = true;
    settle();
    setBehind(false);
    // The button that was pressed goes away.
    view.current?.focus({ preventScroll: true });
  }, [settle]);

  return { view, list, onScroll, behind, toEnd };
}
