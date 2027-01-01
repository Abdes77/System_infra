// How a person writes in the formula editor: the browser's own value setter, the cursor at the
// end, then the input event; and the suggestions that stand open.
import { act } from 'react';

export async function typeFormula(area: HTMLTextAreaElement | null, text: string): Promise<void> {
  if (!area) throw new Error('typeFormula: no text area');
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
    set?.call(area, text);
    area.setSelectionRange(text.length, text.length);
    area.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
  });
}

export const options = () => [
  ...document.querySelectorAll<HTMLElement>('[role="listbox"]:not([hidden]) [role="option"]'),
];
