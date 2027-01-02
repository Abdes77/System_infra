/**
 * Whether nothing has the keyboard: what had it is gone, or is a button that was disabled under it.
 * The browser takes the focus from a disabled one with its next drawing and not at once, so an answer
 * that comes before that still finds the focus there.
 */
export function focusLost(): boolean {
  const at = document.activeElement;
  return at === null || at === document.body || at.matches(':disabled');
}
