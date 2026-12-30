// Helpers of the component tests of staff pages: draws a page with the real English catalog and a
// query client of its own, and works it the way a person does. happy-dom sends key events but does
// not carry out what a browser does with them, so `press` adds that: Tab moves the focus, Enter
// and Space press a button, Enter in a field sends its form. A key that the page itself handles
// (`preventDefault`, as the focus trap of a dialog does at its edges) is left to the page.
import { readFileSync } from 'node:fs';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
export const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });

/** A text of the admin catalog; a missing key fails the test. */
export function tx(key: string, values: Record<string, unknown> = {}): string {
  if (!i18n.exists(`admin:${key}`, values)) throw new Error(`no catalog text admin.${key}`);
  return i18n.t(`admin:${key}`, values);
}

/** Some turns of the event loop inside `act`, so React, the queries and the focus settle. */
export async function settle(turns = 6): Promise<void> {
  for (let i = 0; i < turns; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

/** Draws `page`; `unmount` takes it away again. */
export async function mount(page: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <I18nextProvider i18n={i18n}>{page}</I18nextProvider>
      </QueryClientProvider>,
    );
  });
  await settle();
  return {
    host,
    client,
    unmount: async () => {
      await act(async () => root.unmount());
      await settle(1);
      host.remove();
      client.clear();
    },
  };
}

/** The open drawer or dialog that was opened last. */
export function dialog(): HTMLElement {
  const open = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')];
  const last = open.at(-1);
  if (!last) throw new Error('no dialog is open');
  return last;
}
export const dialogs = (): number => document.querySelectorAll('[role="dialog"]').length;

const nameOf = (el: Element): string =>
  (el.getAttribute('aria-label') ?? el.textContent ?? '').replace(/\s+/g, ' ').trim();

export const buttonsIn = (root: ParentNode, name: string): HTMLButtonElement[] =>
  [...root.querySelectorAll('button')].filter((b) => nameOf(b) === name);

/** The one button with this name. */
export function button(root: ParentNode, name: string): HTMLButtonElement {
  const found = buttonsIn(root, name);
  if (found.length !== 1) throw new Error(`${found.length} buttons named "${name}"`);
  return found[0] as HTMLButtonElement;
}

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

/** The control of the label with this text (the mark of a required field left out). */
export function field(root: ParentNode, label: string): Control {
  const found = [...root.querySelectorAll('label')].find(
    (l) => (l.textContent ?? '').replace(/\*$/, '').trim() === label,
  );
  const control = found?.htmlFor
    ? document.getElementById(found.htmlFor)
    : found?.querySelector('input, button');
  if (!control) throw new Error(`no field "${label}"`);
  return control as Control;
}

/** The refusal shown at a control, read the way a screen reader finds it. */
export function refusalAt(control: Element): string | undefined {
  const ids = (control.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);
  const alert = ids
    .map((id) => document.getElementById(id))
    .find((el) => el?.getAttribute('role') === 'alert');
  return alert?.textContent ?? undefined;
}

/** Replaces the text of a control, as typing does. */
export async function type(control: Control, value: string): Promise<void> {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(control), 'value')?.set;
  await act(async () => {
    setter?.call(control, value);
    control.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

export async function click(el: HTMLElement): Promise<void> {
  await act(async () => {
    el.focus();
    el.click();
  });
  await settle();
}

/** What Tab reaches, in order; of a group of radio buttons only the chosen one. */
function tabbable(): HTMLElement[] {
  const all = document.querySelectorAll<HTMLElement>(
    'a[href], button, input, select, textarea, [tabindex]',
  );
  return [...all].filter((el) => {
    if (el.tabIndex < 0 || el.matches(':disabled, fieldset:disabled *')) return false;
    return !(el instanceof HTMLInputElement && el.type === 'radio' && !el.checked);
  });
}

export async function press(key: string, init: KeyboardEventInit = {}): Promise<void> {
  const at = (document.activeElement ?? document.body) as HTMLElement;
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  await act(async () => {
    at.dispatchEvent(event);
  });
  if (!event.defaultPrevented) {
    await act(async () => {
      if (key === 'Tab') {
        const order = tabbable();
        const next = order[order.indexOf(at) + (init.shiftKey ? -1 : 1)];
        next?.focus();
      } else if ((key === 'Enter' || key === ' ') && at instanceof HTMLButtonElement) at.click();
      else if (key === ' ' && at instanceof HTMLInputElement) at.click();
      else if (key === 'Enter' && at instanceof HTMLInputElement) at.form?.requestSubmit();
    });
  }
  await settle();
}

/** Presses Tab until `el` has the focus; fails when it is not reachable. */
export async function tabTo(el: HTMLElement): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (document.activeElement === el) return;
    await press('Tab');
  }
  throw new Error(`Tab does not reach "${nameOf(el) || el.id}"`);
}

/** An answer of the staff API that refuses, as the oRPC client throws it. */
export const refusal = (code: string, data?: unknown): Error =>
  Object.assign(new Error(code), { code, data });
