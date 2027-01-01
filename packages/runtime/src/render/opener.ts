// The element that had the focus when a modal window or the drawer opened, so the focus can go back
// to it when that closes. The page below a window can be drawn again while the window opens (the
// element is then a new one), so the element is also described by where it sits: in the window, in
// the drawer or in the page, in which block (`data-block-id`) or place for the page's buttons
// (`data-action-place`, where `MainAction` and `PageAction` draw them), and where within that.
import { useCallback, useEffect, useRef } from 'react';

/** Marks the content of the modal window. */
export const WINDOW = '[data-modal-host]';

/** What an element is found in again, and the name of one. */
const HOLDER = '[data-block-id], [data-action-place]';
const nameOf = (holder: Element): string =>
  holder.getAttribute('data-block-id') ?? `place:${holder.getAttribute('data-action-place')}`;

const DRAWER = '[data-slot="sheet-content"]';

/** What a pointer press can open a window from: the elements that can take the focus. */
const FOCUSABLE =
  'button, a[href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

/** What an element is drawn in. */
type Layer = 'window' | 'drawer' | 'page';
const layerOf = (element: Element): Layer =>
  element.closest(WINDOW) ? 'window' : element.closest(DRAWER) ? 'drawer' : 'page';

interface Opener {
  element: HTMLElement;
  layer: Layer;
  /** The block or place it is in. */
  holder: string | null;
  /** Position among the elements of the holder; -1 when the element is the holder itself. */
  index: number;
}

/** Notes an element as the opener; null for the page body. */
function describeOpener(element: EventTarget | null): Opener | null {
  if (!(element instanceof HTMLElement) || element === document.body) return null;
  const holder = element.closest<HTMLElement>(HOLDER);
  return {
    element,
    layer: layerOf(element),
    holder: holder ? nameOf(holder) : null,
    index: holder
      ? holder === element
        ? -1
        : [...holder.querySelectorAll('*')].indexOf(element)
      : -1,
  };
}

/** The opener as it is in the page now: the element itself, or its counterpart in a redrawn page. */
function currentOpener(opener: Opener): HTMLElement | null {
  if (opener.element.isConnected) return opener.element;
  if (opener.holder === null) return null;
  const holder = [...document.querySelectorAll<HTMLElement>(HOLDER)].find(
    (h) => nameOf(h) === opener.holder && layerOf(h) === opener.layer,
  );
  if (!holder) return null;
  if (opener.index < 0) return holder;
  const found = holder.querySelectorAll<HTMLElement>('*')[opener.index];
  return found?.tagName === opener.element.tagName ? found : null;
}

const DEPTH: Record<Layer, number> = { page: 0, drawer: 1, window: 2 };
/** Those in a layer below this one: of the window, what opened the window itself. */
const under = (layer: Layer, openers: Opener[]) =>
  openers.filter((o) => DEPTH[o.layer] < DEPTH[layer]);

/**
 * Gives the focus back when a window or the drawer closes; the result is its `onCloseAutoFocus`.
 * Neither has a trigger element: while it is closed the element that has the focus is noted (a
 * click on a button focuses it before the action runs). A pointer press notes the focusable element
 * pressed too: some browsers (Safari) do not focus a button on a click, and the opener would
 * otherwise be an element focused long before. A press on what cannot take the focus leaves nothing
 * noted in its layer, for the same reason.
 *
 * The drawer can be opened from the window, and Escape closes the window first: the window's own
 * opener is then kept behind the element in the window for as long as the window is open, for when
 * that element is gone. While the window is open nothing under it gets the focus. So is the opener
 * in the page kept behind an element in the drawer: where two hosts draw drawers (`StandardPage`),
 * the drawer of one can take the place of the other's, and the element in it is gone then.
 */
export function useFocusReturn(isOpen: boolean): (event: Event) => void {
  /** The newest first. */
  const openers = useRef<Opener[]>([]);
  useEffect(() => {
    if (isOpen) return;
    const note = (noted: Opener) => {
      openers.current = [noted, ...under(noted.layer, openers.current)];
    };
    const onFocus = (event: FocusEvent) => {
      const noted = describeOpener(event.target);
      if (noted) note(noted);
    };
    const onPress = (event: Event) => {
      const target = event.target instanceof Element ? event.target.closest(FOCUSABLE) : null;
      const noted = describeOpener(target);
      if (noted) note(noted);
      else {
        const pressed = event.target instanceof Element ? layerOf(event.target) : 'page';
        openers.current = under(pressed, openers.current);
      }
    };
    document.addEventListener('focusin', onFocus);
    document.addEventListener('pointerdown', onPress, true);
    return () => {
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('pointerdown', onPress, true);
    };
  }, [isOpen]);
  return useCallback((event) => {
    const noted = openers.current;
    const openWindow = document.querySelector(WINDOW);
    openers.current = openWindow ? under('window', noted) : [];
    for (const opener of noted) {
      const el = currentOpener(opener);
      if (!el || (openWindow && !openWindow.contains(el))) continue;
      event.preventDefault();
      el.focus();
      return;
    }
  }, []);
}
