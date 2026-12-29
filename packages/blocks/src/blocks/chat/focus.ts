/**
 * True when what had the focus is gone. The focus is then on the page's body, or on the drawer or
 * window that holds the chat: it takes the focus on itself when something in it goes away with it.
 */
export function focusIsLost(at: Element | null): boolean {
  const { activeElement } = document;
  return activeElement === document.body || (activeElement !== at && !!activeElement?.contains(at));
}
