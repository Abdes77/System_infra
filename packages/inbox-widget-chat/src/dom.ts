// The few ways the chat makes elements. Text enters only as `textContent`, never as markup.

import type texts from '../locales/en.json';

export type ChatTexts = typeof texts;

const SVG = 'http://www.w3.org/2000/svg';

/** Appends an element with this class and text to `parent`. */
export type Add = <K extends keyof HTMLElementTagNameMap>(
  parent: Node,
  tag: K,
  name: string,
  text?: string,
) => HTMLElementTagNameMap[K];

export const createAdd =
  (document: Document): Add =>
  (parent, tag, name, text = '') => {
    const element = document.createElement(tag);
    element.className = name;
    element.textContent = text;
    // Each text reads in its own direction, whatever the page's is.
    if (text) element.dir = 'auto';
    parent.appendChild(element);
    return element;
  };

/** A button that never submits a form. */
export function addButton(add: Add, parent: Node, name: string, text: string, run: () => void) {
  const button = add(parent, 'button', name, text);
  button.type = 'button';
  button.addEventListener('click', run);
  return button;
}

/** A line icon on a field of 24 by 24. */
export function addIcon(document: Document, parent: Node, path: string): void {
  const icon = document.createElementNS(SVG, 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  const line = document.createElementNS(SVG, 'path');
  line.setAttribute('d', path);
  icon.appendChild(line);
  parent.appendChild(icon);
}

/** What is wrong with a field, below it. It is shown by the function returned, until the field changes. */
export function addFault(add: Add, parent: Node, field: HTMLElement, text: string): () => void {
  const line = add(parent, 'p', 'error', text);
  line.id = `${field.id || 'message'}-error`;
  line.hidden = true;
  const mark = (shown: boolean): void => {
    line.hidden = !shown;
    if (shown) {
      field.setAttribute('aria-invalid', `${shown}`);
      field.setAttribute('aria-describedby', line.id);
    } else {
      field.removeAttribute('aria-invalid');
      field.removeAttribute('aria-describedby');
    }
  };
  field.addEventListener('input', () => mark(false));
  return () => {
    mark(true);
    // The wrong field takes the focus, unless the visitor is somewhere in the page.
    if ((field.getRootNode() as ShadowRoot).activeElement) field.focus();
  };
}
