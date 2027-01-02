// Helpers of the component tests of staff pages: draws a page with the real English catalog and a
// query client of its own, and works it the way a person does. happy-dom sends key events but does
// not carry out what a browser does with them, so `press` adds that: Tab moves the focus, Enter
// and Space press a button, Enter in a field sends its form. A key that the page itself handles
// (`preventDefault`, as the focus trap of a dialog does at its edges) is left to the page.
import { readFileSync } from 'node:fs';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClient, QueryClientProvider, type QueryKey } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { type Mock, vi } from 'vitest';
import { followStaff } from '../src/staff-session';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
export const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });

/** A text of the admin catalog; a missing key fails the test. */
export function tx(key: string, values: Record<string, unknown> = {}): string {
  if (!i18n.exists(`admin:${key}`, values)) throw new Error(`no catalog text admin.${key}`);
  return i18n.t(`admin:${key}`, values);
}

const turn = () => new Promise((resolve) => setTimeout(resolve, 0));

/** The steps (`mount`, `settle`, `type`, `click`, `press` and those of a helper) that are under way. */
let working = 0;
let stopping = false;

/**
 * A step of a case. The body of a case that ran into its time limit goes on after it; two bodies at
 * once would break `act` for every case that follows. `endCase` and `unmount` stop such a body at its
 * next step. So whatever takes long in a case (loading, time that passes) is a step too. A step that
 * never ends would be waited for until the limit of `afterEach`, which fails the file loudly.
 */
export const step =
  <A extends unknown[], R>(run: (...args: A) => Promise<R>) =>
  async (...args: A): Promise<R> => {
    if (stopping) throw new Error('this case is over: it ran into its time limit');
    working += 1;
    try {
      return await run(...args);
    } finally {
      working -= 1;
    }
  };

/** Waits until the body of a case that is over has stopped. */
async function stopLateBody(): Promise<void> {
  stopping = true;
  do await turn();
  while (working > 0);
  // The body itself ends right after its last step.
  await turn();
  stopping = false;
}

/**
 * Some turns of the event loop inside `act`, so React, the queries and the focus settle. Each also
 * lasts until every chunk under way is there, of a page or of what a press needs: how long one takes to
 * load depends on the machine.
 */
export const settle = step(async (turns: number = 6) => {
  for (let i = 0; i < turns; i++) await act(() => vi.dynamicImportSettled());
});

/** What takes away each page that stands, in the order they were drawn. */
const standing = new Set<() => Promise<void>>();

/**
 * For `afterEach`: stops the body of a case that ran into its time limit and takes away every page
 * that stands, also one that the case was still drawing and so never got hold of. A page left behind
 * would stand beside those of all later cases.
 */
export async function endCase(): Promise<void> {
  await stopLateBody();
  const failed: unknown[] = [];
  for (const unmount of [...standing].reverse()) {
    await unmount().catch((error: unknown) => failed.push(error));
  }
  // Said once every page is gone: a page that fails as it goes is a fault of its own case alone.
  if (failed.length > 0) throw failed[0];
}

/** Draws `page`; `unmount` takes it away again, and then calls `gone`. */
export const mount = step(async (page: ReactNode, gone: () => void = () => {}) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const takeAway = async () => {
    try {
      await act(async () => root.unmount());
      // No step: a case that ends while its own `unmount` is under way must not leave the rest behind.
      await act(async () => {
        await turn();
      });
    } finally {
      standing.delete(unmount);
      host.remove();
      client.clear();
      gone();
    }
  };
  let going: Promise<void> | undefined;
  const unmount = async () => {
    // Also of a page that is gone: the case that is over may have been drawing its next one.
    if (working > 0) await stopLateBody();
    going ??= takeAway();
    await going;
  };
  standing.add(unmount);
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <I18nextProvider i18n={i18n}>{page}</I18nextProvider>
      </QueryClientProvider>,
    );
  });
  await settle();
  return { host, client, unmount };
});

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
export const type = step(async (control: Control, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(control), 'value')?.set;
  await act(async () => {
    setter?.call(control, value);
    control.dispatchEvent(new Event('input', { bubbles: true }));
  });
});

export const click = step(async (el: HTMLElement) => {
  await act(async () => {
    el.focus();
    el.click();
  });
  await settle();
});

/** What Tab reaches, in order; of a group of radio buttons only the chosen one. */
function tabbable(): HTMLElement[] {
  const all = document.querySelectorAll<HTMLElement>(
    'a[href], button, input, select, textarea, [tabindex]',
  );
  // Asked of the few fieldsets once, not of every control: this runs at each Tab.
  const locked = [...document.querySelectorAll('fieldset')].filter((el) => el.matches(':disabled'));
  return [...all].filter((el) => {
    if (el.tabIndex < 0 || ('disabled' in el && el.disabled === true)) return false;
    if (locked.some((group) => group !== el && group.contains(el))) return false;
    return !(el instanceof HTMLInputElement && el.type === 'radio' && !el.checked);
  });
}

/** A key as the browser takes it, with what React draws at once; `press` also waits for the rest. */
async function strike(key: string, init: KeyboardEventInit = {}): Promise<void> {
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
}

export const press = step(async (key: string, init: KeyboardEventInit = {}) => {
  await strike(key, init);
  await settle();
});

/** Presses Tab until `el` has the focus; fails when it is not reachable. */
export const tabTo = step(async (el: HTMLElement) => {
  for (let i = 0; i < 200; i++) {
    // Nothing is waited for between two Tabs, as nobody does: a long form has a hundred of them.
    if (document.activeElement === el) {
      await settle();
      // Still there: a page may move the focus on late.
      if (document.activeElement === el) return;
    }
    if (stopping) throw new Error('this case is over: it ran into its time limit');
    await strike('Tab');
  }
  throw new Error(`Tab does not reach "${nameOf(el) || el.id}"`);
});

/** An answer of the staff API that refuses, as the oRPC client throws it. */
export const refusal = (code: string, data?: unknown): Error =>
  Object.assign(new Error(code), { code, data });

/**
 * `send` starts a save whose answer `call` holds back; another staff member signs in and the page reads
 * what is theirs; then the answer comes. Everything that was in the cache under `key` from then on, as
 * JSON.
 */
export async function answeredTooLate(o: {
  client: QueryClient;
  call: Mock;
  answer: unknown;
  send: () => Promise<void>;
  key: QueryKey;
}): Promise<string[]> {
  const { client, call, answer, send, key } = o;
  let late: (value: unknown) => void = () => {};
  const before = call.mock.calls.length;
  call.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        late = resolve;
      }),
  );
  followStaff(client);
  await send();
  if (call.mock.calls.length !== before + 1) throw new Error('it was not sent');
  await act(async () => {
    const me = client.getQueryData<object>(['me']);
    client.setQueryData(['me'], { ...me, staffId: 's1' });
    client.setQueryData(['me'], { ...me, staffId: 's2' });
  });
  await settle();
  await client.fetchQuery({ queryKey: key, staleTime: Number.POSITIVE_INFINITY });
  const held: string[] = [];
  const note = () => void held.push(JSON.stringify(client.getQueryData(key)));
  note();
  const stop = client.getQueryCache().subscribe(note);
  await act(async () => late(answer));
  await settle();
  stop();
  return held;
}

/** The text a screen reader takes from an element's content. */
function spoken(node: Node): string {
  if (!(node instanceof Element))
    return node.nodeType === Node.TEXT_NODE ? node.textContent || '' : '';
  if (node.getAttribute('aria-hidden') === 'true') return '';
  const own = node.getAttribute('aria-label') ?? node.getAttribute('alt');
  return own ?? [...node.childNodes].map(spoken).join(' ');
}

const pointsAt = (el: Element, attribute: string): string[] =>
  (el.getAttribute(attribute) ?? '').split(/\s+/).filter(Boolean);

/** The name of a control, dialog or picture; '' when it has none. A placeholder is no name. */
function accessibleName(el: Element): string {
  const by = pointsAt(el, 'aria-labelledby').map((id) => document.getElementById(id));
  const labels = [
    el.closest('label'),
    ...[...document.querySelectorAll('label')].filter((l) => el.id !== '' && l.htmlFor === el.id),
  ];
  // The content names a button or a link, never a field or a dialog.
  const byContent = el.matches('button, a, [role]:not([role*="dialog"], [role="img"])');
  return [
    by.map((target) => (target ? spoken(target) : '')).join(' '),
    el.getAttribute('aria-label') ?? '',
    el.matches('button, input, select, textarea')
      ? labels.map((l) => (l ? spoken(l) : '')).join(' ')
      : '',
    byContent ? spoken(el) : '',
    el.getAttribute('title') ?? '',
  ].reduce((name, next) => name || next.replace(/\s+/g, ' ').trim(), '');
}

const CONTROLS =
  'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="link"], [role="switch"], [role="checkbox"], [role="radio"], [role="tab"], [role="combobox"], [role="menuitem"]';

/**
 * What is wrong for a screen reader or the keyboard in `root` and can be seen without a browser, as
 * texts; empty when all is well. It is no axe scan: contrast and sizes it cannot see. For a state
 * that no browser test scans.
 */
export function accessProblems(root: Element): string[] {
  const found: string[] = [];
  const ids = new Map<string, number>();
  for (const { id } of document.querySelectorAll('[id]')) ids.set(id, (ids.get(id) ?? 0) + 1);
  for (const el of [root, ...root.querySelectorAll('*')]) {
    const hidden = el.closest('[aria-hidden="true"]');
    // Hidden inside `root`; a `root` that an open dialog hides as a whole is still looked at.
    if (hidden && root.contains(hidden) && hidden !== root) continue;
    const say = (problem: string) =>
      found.push(`${problem}: ${(el.cloneNode(false) as Element).outerHTML.slice(0, 160)}`);
    if (el.matches(CONTROLS) && accessibleName(el) === '') say('a control without a name');
    if (el.matches('dialog, [role="dialog"], [role="alertdialog"]') && accessibleName(el) === '') {
      say('a dialog without a name');
    }
    if (el.id !== '' && (ids.get(el.id) ?? 0) > 1) say('an id that stands twice');
    for (const attribute of ['aria-labelledby', 'aria-describedby']) {
      for (const id of pointsAt(el, attribute)) {
        if (!ids.has(id)) say(`${attribute} points at nothing (${id})`);
      }
    }
    if (el.getAttribute('aria-invalid') === 'true' && !refusalAt(el)?.trim()) {
      say('a refused control without its refusal');
    }
    if (el.matches('table') && !el.querySelector('thead th, th[scope="col"]')) {
      say('a table without column headers');
    }
    if (el.matches('img:not([alt])') || (el.matches('[role="img"]') && accessibleName(el) === '')) {
      say('a picture without alt');
    }
    if (Number(el.getAttribute('tabindex')) > 0) say('a positive tabindex');
  }
  return found;
}
