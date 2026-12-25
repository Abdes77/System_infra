// Draws the chat: one element at the end of `body` with everything else in its shadow root, out of
// reach of the page's styles. Its own styles are a constructed sheet, which a page with a strict
// style policy allows; there is no `style` element and no `style` attribute. Text enters only as
// `textContent`, `placeholder` or an ARIA attribute, never as markup.
//
// It also decides when the client is asked for something:
// - no session begins before the visitor presses start; one of an earlier page view goes on when
//   the panel is opened, after a look whether it still lives;
// - a chat that was not started makes at most that look: once when the page loads, for the unread
//   mark, and once at each opening;
// - the client counts as visible only while the panel is open and the page can be seen.

import type {
  WidgetClient,
  WidgetClientError,
  WidgetProfile,
  WidgetStatus,
} from '@erp/inbox-widget-client';
import { addButton, addIcon, type ChatTexts, createAdd } from './dom.ts';
import { createForm } from './form.ts';
import { createTalk } from './talk.ts';

/** The name of the chat's element. It is registered nowhere, so nothing is added to the page. */
export const HOST = 'vanyre-chat';

export interface ChatConfig {
  title: string;
  /** `#rrggbb`: takes the place of the design's main colour. */
  color?: string | undefined;
}

export interface MountOptions {
  document: Document;
  window: Window & typeof globalThis;
  /** The conversation, made with `nameRequired`. */
  client: WidgetClient;
  css: string;
  /** The design's values as declarations: `--card:…;--primary:…`. */
  colors: string;
  texts: ChatTexts;
  config: ChatConfig;
}

export function mount({ document, window, client, css, colors, texts, config }: MountOptions) {
  // First, and before the page is touched: a browser too old for it throws here.
  const sheet = new window.CSSStyleSheet();
  const own = config.color ? `;--primary:${config.color}` : '';
  sheet.replaceSync(`${css}.chat{${colors}${own}}`);

  let open = false;
  /** Something came that the visitor has not seen. */
  let unread = false;
  let status: WidgetStatus = 'idle';
  /** There is a conversation with a name: it is shown instead of the form. */
  let begun = false;
  /** The panel was opened with a stored session, and nobody knows yet whether it lives. */
  let looking = false;
  /** `client.start` is under way. */
  let starting = false;
  /** The last start from the form did not connect. */
  let failed = false;
  /** Seconds the server wants us to wait. */
  let left = 0;
  let timer: unknown;

  // --- What is drawn ---------------------------------------------------------------------------

  const add = createAdd(document);
  const host = document.createElement(HOST);
  const root = host.attachShadow({ mode: 'open' });
  root.adoptedStyleSheets = [sheet];
  const chat = add(root, 'div', 'chat');

  const bubble = addButton(add, chat, 'bubble', '', () => toggle(!open));
  addIcon(document, bubble, 'M4 5h16v11h-9l-4 4v-4H4z');
  const mark = add(bubble, 'span', 'mark');

  const panel = add(chat, 'section', 'panel');
  panel.id = 'panel';
  const header = add(panel, 'div', 'header');
  const title = add(header, 'h2', 'title', config.title);
  title.id = 'title';
  panel.setAttribute('aria-labelledby', title.id);
  bubble.setAttribute('aria-controls', panel.id);
  const close = addButton(add, header, 'close', '', () => toggle(false));
  close.setAttribute('aria-label', texts.close);
  addIcon(document, close, 'M6 6l12 12M18 6L6 18');

  const notice = add(panel, 'div', 'notice');
  const words = add(notice, 'p', 'words');
  const again = addButton(add, notice, 'link', texts.again, () => void start());
  const form = createForm(add, panel, texts, (profile) => void start(profile));
  const talk = createTalk(add, panel, texts, {
    send: (text) =>
      void client.send(text).catch((error: WidgetClientError) => {
        // Without an id nothing stands in the list, so the words belong back into the field.
        if (error.localId === undefined) talk.giveBack(text);
        tell(error);
      }),
    retry: (id) => void client.retry(id).catch(tell),
    discard: (id) => client.discard(id),
  });

  const draw = (): void => {
    const connected = status === 'live' || status === 'reconnecting';
    const down = begun ? !connected && !starting : failed;
    let text = '';
    if (left > 0) {
      const time = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
      text = texts.wait.replace('{time}', time);
    } else if (looking || starting) text = texts.connecting;
    else if (down) text = texts.down;
    else if (status === 'profile') text = texts.nameAgain;
    else if (status === 'reconnecting') text = texts.reconnecting;

    panel.hidden = !open;
    mark.hidden = !unread;
    bubble.setAttribute('aria-expanded', String(open));
    bubble.setAttribute('aria-label', unread ? texts.unread : texts.bubble);
    notice.hidden = !text;
    words.textContent = text;
    again.hidden = !(begun && down) || left > 0;
    form.element.hidden = begun || looking;
    form.draw(!starting && left === 0);
    talk.element.hidden = !begun;
    talk.draw(connected && left === 0);
  };

  // --- What went wrong ---------------------------------------------------------------------------

  /** Counts down without a call. A timer that was held back, as in a tab behind, counts for more. */
  const wait = (seconds: number): void => {
    left = seconds;
    window.clearTimeout(timer as number);
    draw();
    if (left === 0) return;
    const since = window.Date.now();
    timer = window.setTimeout(() => {
      const passed = Math.round((window.Date.now() - since) / 1000);
      wait(Math.max(0, left - Math.max(1, passed)));
    }, 1000);
  };

  const tell = ({ code, field, retryAfterMs = 0 }: WidgetClientError): void => {
    if (code === 'limited') wait(Math.ceil(retryAfterMs / 1000));
    else if (field === 'text') talk.fault();
    else if (field && field !== 'file') form.faults[field]();
    draw();
  };

  // --- When the client is asked --------------------------------------------------------------------

  const start = async (profile?: WidgetProfile): Promise<void> => {
    starting = true;
    failed = false;
    draw();
    try {
      talk.greet((await client.start(profile)).greeting);
    } catch (error) {
      const { code } = error as WidgetClientError;
      failed = code !== 'limited' && code !== 'invalid_input';
      tell(error as WidgetClientError);
    }
    starting = false;
    draw();
  };

  /** An earlier page view's session goes on if it still lives; an ended one looks like no network. */
  const resume = async (): Promise<void> => {
    looking = true;
    draw();
    const seen = await client.peek();
    // Closed again meanwhile: then it stays a look.
    if (!open) unread = seen.unread;
    else if (seen.alive) await start();
    looking = false;
    draw();
  };

  /** Is there something new for the closed chat? */
  const glance = async (): Promise<void> => {
    const seen = await client.peek();
    if (open) return;
    unread = seen.unread;
    draw();
  };

  const see = (): void => client.setVisible(open && !document.hidden);

  const toggle = (value: boolean): void => {
    open = value;
    if (open) unread = false;
    see();
    draw();
    if (!open) return;
    talk.toEnd();
    // In the status `profile` the client waits for a name, whatever is stored. During the wait of a
    // 429 nothing starts; after it the form goes on with the stored session.
    if (begun || starting || left > 0 || status === 'profile') return;
    if (client.hasStoredSession()) void resume();
  };

  see();
  client.onMessages((messages, now) => {
    status = now;
    if (now === 'live') begun = true;
    if (now === 'profile') begun = false;
    talk.show(messages);
    draw();
    // During a conversation the client answers this from what it holds, without a call.
    if (!open && (now === 'live' || now === 'reconnecting')) void glance();
  });
  document.addEventListener('visibilitychange', see);
  window.addEventListener('online', see);
  if (client.hasStoredSession()) void glance();

  document.body.appendChild(host);
}
