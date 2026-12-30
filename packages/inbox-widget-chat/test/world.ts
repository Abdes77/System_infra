// A visitor in front of the chat: a page of happy-dom with the chat drawn by `mount`, its client on
// the fake server, and the time of the client's own tests, which moves only when a test says so.
import {
  type Document,
  type Element,
  type HTMLElement,
  type HTMLInputElement,
  type ShadowRoot,
  Window,
} from 'happy-dom';
import {
  createWorld,
  type Page,
  type PageOptions,
  type World,
} from '../../inbox-widget-client/test/client-world.ts';
import texts from '../locales/en.json' with { type: 'json' };
import { type MountOptions, mount } from '../src/mount.ts';
import { COLORS } from './colors.ts';
import { HTML, SITE } from './page.ts';

export { texts };
export const SECOND = 1000;
export const NAME = 'Nia Example';

export interface Row {
  who: string;
  text: string;
  /** What stands below it, without its buttons. */
  state: string;
  own: boolean;
}

/** One page view. Chats with the same `storage` are the same visitor. */
export function openChat(
  world: World,
  options: PageOptions & { title?: string; phone?: boolean; viewport?: boolean } = {},
) {
  const net: Page = world.page({ nameRequired: true, ...options });
  const window = new Window({ url: `${SITE}/` });
  const document: Document = window.document;
  document.write(HTML);
  let hidden = false;
  Object.defineProperty(document, 'hidden', { get: () => hidden });
  const before = document.documentElement.outerHTML;

  /** The screen: `phone` says whether it is narrower than 480 px. */
  const screen = Object.assign(new window.EventTarget(), { matches: options.phone === true });
  /** What the on-screen keyboard leaves free. */
  const viewport = Object.assign(new window.EventTarget(), {
    scale: 1,
    offsetTop: 0,
    height: 700,
  });
  const scroll = { x: 0, y: 0 };
  const asked: string[] = [];

  const own: Record<string | symbol, unknown> = {
    CSSStyleSheet: window.CSSStyleSheet,
    MutationObserver: window.MutationObserver,
    Date: { now: world.clock.now },
    setTimeout: world.clock.setTimeout,
    clearTimeout: world.clock.clearTimeout,
    addEventListener: window.addEventListener.bind(window),
    matchMedia: (query: string) => {
      asked.push(query);
      return screen;
    },
    getComputedStyle: window.getComputedStyle.bind(window),
    visualViewport: options.viewport === false ? null : viewport,
  };
  mount({
    document,
    // Anything else the chat asks of the window is an error.
    window: new Proxy(own, {
      get(target, name) {
        if (name in target) return target[name];
        throw new Error(`window.${String(name)} was used`);
      },
    }),
    client: net.client,
    css: '',
    colors: COLORS,
    texts,
    config: { title: options.title ?? 'Acme' },
  } as unknown as MountOptions);

  const root = document.querySelector('vanyre-chat')?.shadowRoot as ShadowRoot;
  const all = (selector: string) => [...root.querySelectorAll(selector)] as HTMLElement[];
  const get = (selector: string): HTMLElement => {
    const [found, second] = all(selector);
    if (!found || second) throw new Error(`${all(selector).length} elements are ${selector}`);
    return found;
  };
  /** Neither it nor anything around it is hidden. */
  const seen = (element: Element): boolean =>
    element.isConnected && element.closest('[hidden]') === null;
  const shown = (selector: string): boolean => all(selector).some(seen);
  const button = (name: string, within = ''): HTMLElement & { disabled: boolean } => {
    const found = all(`${within} button`).filter(
      (b) => seen(b) && (b.textContent === name || b.getAttribute('aria-label') === name),
    );
    if (found.length !== 1) throw new Error(`${found.length} buttons are named ${name}`);
    return found[0] as HTMLElement & { disabled: boolean };
  };
  const field = (selector: string) => get(selector) as unknown as HTMLInputElement;

  const chat = {
    ...net,
    window,
    document,
    root,
    /** The page without the chat, before it came. */
    before,
    viewport,
    /** The media queries the chat asked. */
    asked,
    /** The screen becomes narrow or wide, as when a phone is turned. */
    narrow(value: boolean) {
      screen.matches = value;
      screen.dispatchEvent(new window.Event('change'));
    },
    scroll,
    all,
    get,
    shown,
    button,
    bubble: () => get('.bubble'),
    /** A key where the focus is, as the browser sends it; true when its own action is stopped. */
    pressKey(key: string, init: Record<string, unknown> = {}) {
      const event = new window.KeyboardEvent('keydown', {
        key,
        bubbles: true,
        composed: true,
        cancelable: true,
        ...init,
      });
      for (const name of ['isComposing', 'keyCode'] as const) {
        if (name in init) Object.defineProperty(event, name, { value: init[name] });
      }
      (root.activeElement ?? document.body).dispatchEvent(event);
      return event.defaultPrevented;
    },
    /** What a screen reader was told: the lines of the log, and the state. */
    log: () => all('[role="log"] p').map((line) => line.textContent),
    said: () => get('[role="status"]').textContent ?? '',
    marked: () => shown('.mark'),
    notice: () => (shown('.notice') ? (get('.words').textContent ?? '') : ''),
    /** What stands at a field, by the field's own error; '' where none is shown. */
    errors: () =>
      all('.error')
        .filter(seen)
        .map((line) => line.textContent),
    value: (selector: string) => field(selector).value,
    rows: (): Row[] =>
      all('.message').map((row) => {
        const state = row.querySelector('.state')?.cloneNode(true) as HTMLElement | undefined;
        for (const b of state?.querySelectorAll('button') ?? []) b.remove();
        return {
          who: row.querySelector('.who, .badge')?.textContent ?? '',
          text: row.querySelector('.text')?.textContent ?? '',
          state: state?.textContent ?? '',
          own: row.classList.contains('own'),
        };
      }),
    /** Texts, each with its state in brackets. */
    lines: () => chat.rows().map(({ text, state }) => (state ? `${text} (${state})` : text)),
    async toggle() {
      get('.bubble').click();
      await world.settle();
    },
    async press(name: string, within?: string) {
      button(name, within).click();
      await world.settle();
    },
    type(selector: string, value: string) {
      const input = field(selector);
      input.value = value;
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
    },
    /** A key in the message field; true when the browser would do nothing more with it. */
    async key(init: Record<string, unknown> = {}) {
      const event = new window.KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        composed: true,
        cancelable: true,
        ...init,
      });
      for (const name of ['isComposing', 'keyCode'] as const) {
        if (name in init) Object.defineProperty(event, name, { value: init[name] });
      }
      get('textarea').dispatchEvent(event);
      await world.settle();
      return event.defaultPrevented;
    },
    async write(text: string) {
      chat.type('textarea', text);
      await chat.key();
    },
    /** The panel is opened, the form filled in and sent. */
    async begin(name = NAME) {
      await chat.toggle();
      chat.type('#name', name);
      await chat.press(texts.start);
    },
    /** The visitor looks at another tab, or comes back. */
    async behind(value: boolean) {
      hidden = value;
      document.dispatchEvent(new window.Event('visibilitychange'));
      await world.settle();
    },
    async online() {
      window.dispatchEvent(new window.Event('online'));
      await world.settle();
    },
    /** The kinds of the calls so far, in order. */
    kinds: () => net.calls.map(({ kind }) => kind),
  };
  return chat;
}

export type Chat = ReturnType<typeof openChat>;

/** The ids of the visitor's messages on the server, in order. */
export const sentTo = (world: World) =>
  world.server.messages().filter(({ author }) => author === 'customer');

/** The server files what the visitor sent, and the list says so at its next turn. */
export async function storeAll(world: World): Promise<string> {
  let last = '';
  for (const { id } of sentTo(world)) {
    last = id;
    // Those already filed are refused.
    await world.server.store(id).catch(() => {});
  }
  return last;
}

/** Somebody of the company, or the assistant, answers. */
export async function answer(world: World, text: string, author: 'member' | 'ai' = 'member') {
  await world.server.reply(await storeAll(world), text, author, 'sent');
}

export { createWorld, type World };
