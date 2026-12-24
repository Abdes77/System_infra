// A page for the form tests: i18n with the real catalog, a record type with fields, and the ways
// a person acts on a control.
import { readFileSync } from 'node:fs';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { FormLookups } from '../../src';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export const catalog = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as Record<
  string,
  unknown
>;
export const i18n = await initI18n({
  fetcher: async () => ({ ok: true, json: async () => catalog }),
});

export const TYPE = '0190a2c4-0000-7000-8000-000000000001';
export const OTHER_TYPE = '0190a2c4-0000-7000-8000-000000000002';
export const TITLE = '0190a2c4-0000-7000-8000-000000000011';
export const QTY = '0190a2c4-0000-7000-8000-000000000012';
export const PRICE = '0190a2c4-0000-7000-8000-000000000013';
export const STATUS = '0190a2c4-0000-7000-8000-000000000014';
export const SOURCE = '0190a2c4-0000-7000-8000-0000000000d1';
export const PAGE = '0190a2c4-0000-7000-8000-0000000000a1';
export const PAGE_2 = '0190a2c4-0000-7000-8000-0000000000a2';

export const lookups: FormLookups = {
  recordTypes: [
    {
      id: TYPE,
      name: { en: 'Item' },
      fields: [
        { id: TITLE, type: 'text', name: { en: 'Title' } },
        { id: QTY, type: 'number', name: { en: 'Quantity' } },
        { id: PRICE, type: 'money', name: { en: 'Price' } },
        {
          id: STATUS,
          type: 'choice',
          name: { en: 'Status' },
          options: [
            { id: 'open', label: { en: 'Open' } },
            { id: 'closed', label: { en: 'Closed' } },
          ],
        },
      ],
    },
    { id: OTHER_TYPE, name: { en: 'Contact' }, fields: [] },
  ],
  pages: [
    { id: PAGE, title: { en: 'Items' } },
    { id: PAGE_2, title: { en: 'Contacts' } },
  ],
  dataSources: [
    {
      id: SOURCE,
      name: { en: 'Orders' },
      params: [{ name: 'city', type: 'text', required: true }],
      columns: [
        { key: 'name', name: { en: 'Name' }, type: 'text' },
        { key: 'total', name: { en: 'Total' }, type: 'number' },
      ],
    },
  ],
  languages: ['en', 'de'],
};

export interface Mounted {
  host: HTMLElement;
  render(node: ReactNode): Promise<void>;
  unmount(): void;
}

export function mount(): Mounted {
  const host = document.createElement('div');
  document.body.append(host);
  const root: Root = createRoot(host);
  return {
    host,
    async render(node) {
      await act(async () => {
        root.render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>);
      });
      for (let i = 0; i < 3; i++) {
        await act(async () => {
          await new Promise((r) => setTimeout(r, 0));
        });
      }
    },
    unmount() {
      act(() => root.unmount());
      host.remove();
    },
  };
}

/** Sets the value of a form control the way a person does, so React sees the change. */
export async function setValue(el: Element | null | undefined, value: string): Promise<void> {
  if (!el) throw new Error('setValue: no element');
  const proto =
    el instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value);
    el.dispatchEvent(
      new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
    );
  });
}

export async function click(el: Element | null | undefined): Promise<void> {
  if (!el) throw new Error('click: no element');
  await act(async () => {
    (el as HTMLElement).click();
  });
}

export function byLabel(root: ParentNode, label: string): HTMLElement | null {
  for (const el of root.querySelectorAll<HTMLElement>('[aria-label]')) {
    if (el.getAttribute('aria-label') === label) return el;
  }
  for (const l of root.querySelectorAll('label')) {
    if (l.textContent === label && l.htmlFor) return root.querySelector(`[id="${l.htmlFor}"]`);
  }
  return null;
}

export function allByLabel(root: ParentNode, label: string): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('[aria-label]')].filter(
    (el) => el.getAttribute('aria-label') === label,
  );
}

export function button(root: ParentNode, label: string): HTMLElement | null {
  return allByLabel(root, label).find((el) => el.tagName === 'BUTTON') ?? null;
}

export const labels = (root: ParentNode): string[] =>
  [...root.querySelectorAll('label, legend')].map((l) => l.textContent ?? '');

/** The role picker whose label is `label` (its legend). */
export function pickerOf(root: ParentNode, label: string): HTMLElement {
  const found = [...root.querySelectorAll<HTMLElement>('[data-slot="role-picker"]')].find(
    (p) => p.querySelector('legend')?.textContent === label,
  );
  if (!found) throw new Error(`no role picker "${label}"`);
  return found;
}

/** Types `query` in the picker's search box (which opens the list) and clicks the role `key`. */
export async function chooseRole(picker: HTMLElement, query: string, key: string): Promise<void> {
  const box = picker.querySelector<HTMLInputElement>('[role="combobox"]');
  if (!box) throw new Error('no search box');
  await act(async () => box.focus());
  await setValue(box, query);
  await click(picker.querySelector(`[role="option"][data-role-key="${key}"]`));
}
