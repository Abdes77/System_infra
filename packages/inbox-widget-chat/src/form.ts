// The start form: a name, and an e-mail address and a phone number for who wants to give them.

import type { WidgetProfile } from '@erp/inbox-widget-client';
import { type Add, addFault, type ChatTexts } from './dom.ts';

/** Each with its kind of field; `email` and `tel` are also what a browser fills in by itself. */
const FIELDS = [
  ['name', 'text'],
  ['email', 'email'],
  ['phone', 'tel'],
] as const;

export function createForm(
  add: Add,
  parent: Node,
  texts: ChatTexts,
  start: (profile: WidgetProfile) => void,
) {
  const element = add(parent, 'form', 'form');
  // The browser's own words would stand outside the chat and in another language.
  element.noValidate = true;
  const faults = {} as Record<keyof WidgetProfile, () => void>;
  const inputs = FIELDS.map(([name, type]) => {
    if (name === 'email') add(element, 'p', 'hint', texts.optional);
    const label = add(element, 'label', 'label', texts[name]);
    const input = add(element, 'input', 'input');
    input.id = name;
    input.type = type;
    input.autocomplete = type === 'text' ? name : type;
    input.required = type === 'text';
    label.htmlFor = name;
    faults[name] = addFault(add, element, input, texts.errors[name]);
    return input;
  });
  const button = add(element, 'button', 'main', texts.start);
  let ready = false;
  element.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!ready) return;
    const profile: WidgetProfile = {};
    FIELDS.forEach(([name], i) => {
      const value = inputs[i]?.value ?? '';
      // The client refuses an empty text; only the name must be there.
      if (name === 'name' || value.trim()) profile[name] = value;
    });
    start(profile);
  });
  return {
    element,
    first: inputs[0] as HTMLInputElement,
    faults,
    draw(can: boolean): void {
      ready = can;
      button.disabled = !can;
    },
  };
}
