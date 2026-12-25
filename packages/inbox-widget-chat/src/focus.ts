// Where the keyboard is inside the chat.

/** What Tab can reach in the panel, in its order. */
const reachable = (panel: Element): HTMLElement[] =>
  [...panel.querySelectorAll<HTMLElement>('button,input,textarea,[tabindex]')].filter(
    (element) => !gone(element),
  );

/** The key belongs to a composition: Safari ends one before the key that ended it, with code 229. */
export const composing = (event: KeyboardEvent): boolean =>
  event.isComposing || event.keyCode === 229;

/** It cannot keep the focus: taken out, hidden or switched off. */
export const gone = (element: Element): boolean =>
  !element.isConnected || element.closest('[hidden],:disabled') !== null;

/** Tab and Shift and Tab stay in the panel; between two of its stops the browser goes by itself. */
export function trap(event: KeyboardEvent, panel: Element, active: Element | null): void {
  const all = reachable(panel);
  if (event.shiftKey) all.reverse();
  if (all.includes(active as HTMLElement) && active !== all.at(-1)) return;
  event.preventDefault();
  all[0]?.focus();
}
