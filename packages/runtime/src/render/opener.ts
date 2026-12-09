// The element that had the focus when a modal window opened, so the focus can go back to it when
// the window closes. The page below a window can be drawn again while the window opens (the
// element is then a new one), so the element is also described by where it sits: in the drawer or
// in the page, in which block (`data-block-id`), and at which place within that block.

/** Marks the content of the modal window; the focus inside it is never the opener. */
export const MODAL_HOST_ATTR = 'data-modal-host';

const DRAWER = '[data-slot="sheet-content"]';

/** What a pointer press can open a window from: the elements that can take the focus. */
export const FOCUSABLE =
  'button, a[href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

export interface Opener {
  element: HTMLElement;
  inDrawer: boolean;
  blockId: string | null;
  /** Position among the elements of the block; -1 when the element is the block itself. */
  index: number;
}

/** Notes an element as the opener; null for the page body and for what sits in the window. */
export function describeOpener(element: EventTarget | null): Opener | null {
  if (!(element instanceof HTMLElement) || element === document.body) return null;
  if (element.closest(`[${MODAL_HOST_ATTR}]`)) return null;
  const block = element.closest<HTMLElement>('[data-block-id]');
  return {
    element,
    inDrawer: element.closest(DRAWER) !== null,
    blockId: block?.getAttribute('data-block-id') ?? null,
    index: block
      ? block === element
        ? -1
        : [...block.querySelectorAll('*')].indexOf(element)
      : -1,
  };
}

/** The opener as it is in the page now: the element itself, or its counterpart in a redrawn page. */
export function currentOpener(opener: Opener): HTMLElement | null {
  if (opener.element.isConnected) return opener.element;
  if (opener.blockId === null) return null;
  const blocks = [...document.querySelectorAll<HTMLElement>('[data-block-id]')].filter(
    (b) =>
      b.getAttribute('data-block-id') === opener.blockId &&
      (b.closest(DRAWER) !== null) === opener.inDrawer &&
      b.closest(`[${MODAL_HOST_ATTR}]`) === null,
  );
  const block = blocks[0];
  if (!block) return null;
  if (opener.index < 0) return block;
  const found = block.querySelectorAll<HTMLElement>('*')[opener.index];
  return found?.tagName === opener.element.tagName ? found : null;
}
