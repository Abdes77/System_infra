// The element that had the focus when a modal window opened, so the focus can go back to it when
// the window closes. The page below a window can be drawn again while the window opens (the
// element is then a new one), so the element is also described by where it sits: in the drawer or
// in the page, in which block (`data-block-id`) or place for the page's buttons
// (`data-action-place`, where `MainAction` and `PageAction` draw them), and where within that.

/** Marks the content of the modal window; the focus inside it is never the opener. */
export const MODAL_HOST_ATTR = 'data-modal-host';

/** What an element is found in again, and the name of one. */
const HOLDER = '[data-block-id], [data-action-place]';
const nameOf = (holder: Element): string =>
  holder.getAttribute('data-block-id') ?? `place:${holder.getAttribute('data-action-place')}`;

const DRAWER = '[data-slot="sheet-content"]';

/** What a pointer press can open a window from: the elements that can take the focus. */
export const FOCUSABLE =
  'button, a[href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

export interface Opener {
  element: HTMLElement;
  inDrawer: boolean;
  /** The block or place it is in. */
  holder: string | null;
  /** Position among the elements of the holder; -1 when the element is the holder itself. */
  index: number;
}

/** Notes an element as the opener; null for the page body and for what sits in the window. */
export function describeOpener(element: EventTarget | null): Opener | null {
  if (!(element instanceof HTMLElement) || element === document.body) return null;
  if (element.closest(`[${MODAL_HOST_ATTR}]`)) return null;
  const holder = element.closest<HTMLElement>(HOLDER);
  return {
    element,
    inDrawer: element.closest(DRAWER) !== null,
    holder: holder ? nameOf(holder) : null,
    index: holder
      ? holder === element
        ? -1
        : [...holder.querySelectorAll('*')].indexOf(element)
      : -1,
  };
}

/** The opener as it is in the page now: the element itself, or its counterpart in a redrawn page. */
export function currentOpener(opener: Opener): HTMLElement | null {
  if (opener.element.isConnected) return opener.element;
  if (opener.holder === null) return null;
  const holder = [...document.querySelectorAll<HTMLElement>(HOLDER)].find(
    (h) =>
      nameOf(h) === opener.holder &&
      (h.closest(DRAWER) !== null) === opener.inDrawer &&
      h.closest(`[${MODAL_HOST_ATTR}]`) === null,
  );
  if (!holder) return null;
  if (opener.index < 0) return holder;
  const found = holder.querySelectorAll<HTMLElement>('*')[opener.index];
  return found?.tagName === opener.element.tagName ? found : null;
}
