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
// - the client counts as visible only while the panel is open and the page can be seen;
// - a chat whose element is taken out of the page, as with its `body`, ends: no call is made after it.

import {
  UNSAFE_CHARS,
  type WidgetClient,
  type WidgetClientError,
  type WidgetFile,
  type WidgetMessage,
  type WidgetProfile,
  type WidgetStatus,
} from '@erp/inbox-widget-client';
import { createAnnouncer } from './announce.ts';
import { themeRules } from './color.ts';
import type { Direction } from './direction.ts';
import { add, addButton, addIcon, type ChatTexts } from './dom.ts';
import { composing, gone, trap } from './focus.ts';
import { createForm } from './form.ts';
import { createTalk } from './talk.ts';

/** The name of the chat's element. It is registered nowhere, so nothing is added to the page. */
export const HOST = 'vanyre-chat';

/** Narrower than this is a phone: the panel fills the screen. */
const PHONE = '(max-width:479.9px)';

export interface ChatConfig {
  title: string;
  /** `#rrggbb`: takes the place of the design's main colour. */
  color?: string | undefined;
  /** Which way the page reads. */
  dir?: Direction;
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
  sheet.replaceSync(css + themeRules(colors, config.color));
  // Keeps the page behind a full screen panel still, without touching an attribute of the page.
  const still = new window.CSSStyleSheet();
  const small = window.matchMedia(PHONE);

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
  /** The last start failed because the chat is closed for now. */
  let shut = false;
  /** Seconds the server wants us to wait, and what there was too much of. */
  let left = 0;
  let busy = '';
  let timer: unknown;
  /** As the client told them last; none while the form hides them. */
  let listed: readonly WidgetMessage[] = [];

  // --- What is drawn ---------------------------------------------------------------------------

  const host = document.createElement(HOST);
  host.dir = config.dir ?? 'ltr';
  // A key pressed in the chat is none of the page's shortcuts.
  host.onkeydown = host.onkeypress = host.onkeyup = (event) => event.stopPropagation();
  const root = host.attachShadow({ mode: 'open' });
  root.adoptedStyleSheets = [sheet];
  const chat = add(root, 'div', 'chat');

  const bubble = addButton(chat, 'bubble', '', () => toggle(!open));
  addIcon(bubble, 'M4 5h16v11h-9l-4 4v-4H4z');
  const mark = add(bubble, 'span', 'mark');

  const panel = add(chat, 'section', 'panel');
  panel.id = 'p';
  panel.setAttribute('role', 'dialog');
  // Where the focus waits while there is no field yet.
  panel.tabIndex = -1;
  const header = add(panel, 'div', 'header');
  const title = add(header, 'h2', 'title', config.title);
  title.id = 't';
  panel.setAttribute('aria-labelledby', title.id);
  bubble.setAttribute('aria-controls', panel.id);
  const close = addButton(header, 'close', '', () => toggle(false));
  close.setAttribute('aria-label', texts.close);
  addIcon(close, 'M6 6l12 12M18 6L6 18');

  const notice = add(panel, 'div', 'notice');
  // Made with a space so that it has its own direction, whatever it says later.
  const words = add(notice, 'p', 'words', ' ');
  const again = addButton(notice, 'link', texts.again, () => void start());
  const form = createForm(panel, texts, (profile) => void start(profile));
  const say = (line: string): void => {
    // A name could turn the writing here too.
    if (open) announce.say(line.replace(UNSAFE_CHARS, ''));
  };
  const messageOf = (id?: string) => listed.find((message) => message.id === id);
  /** Of a file that did not arrive, or of which nobody can know. */
  const sayLost = ({ file, state }: WidgetMessage): void => {
    if (file && (state === 'failed' || state === 'unknown')) {
      say(`${file.name}: ${state === 'unknown' ? texts.unknown : texts.fileFailed}`);
    }
  };

  /** One attempt with a file ends: `first` is what came from the composer. */
  const follow = (
    name: string,
    sent: Promise<unknown>,
    first?: { file: WidgetFile; text: string },
  ): void =>
    void sent.then(
      () => say(`${name}: ${texts.sent}`),
      (error: WidgetClientError) => {
        const { code, localId, problem, field } = error;
        // Gone already where the visitor cancelled it.
        const lost = messageOf(localId);
        const full = code === 'too_many_files';
        // Nothing of it stays in the list: the words go back, and what can still be sent.
        if (first && (!localId || full)) {
          client.discard(localId as string);
          // Before what was typed meanwhile.
          talk.field.value = `${first.text}\n${talk.field.value}`.trim();
          if (!full) talk.attach.put(first.file);
        }
        const refused = !localId && field === 'file';
        if (full || refused) talk.attach.fault(full ? 'many' : (problem ?? 'page'));
        else if (lost) sayLost(lost);
        tell(error);
      },
    );

  const talk = createTalk(
    panel,
    texts,
    {
      send: (text) =>
        void client.send(text).catch((error: WidgetClientError) => {
          // Without an id nothing stands in the list, so the words belong back into the field.
          if (error.localId === undefined) talk.field.value = text;
          tell(error);
        }),
      sendFile: (file, text) => follow(file.name, client.sendFile(file, text), { file, text }),
      cancel: (id) => {
        client.cancelFile(id);
        // Once its message is under way both do nothing: it cannot be taken back.
        client.discard(id);
      },
      retry: (id) => {
        const file = messageOf(id)?.file;
        const sent = client.retry(id);
        if (file) follow(file.name, sent);
        else void sent.catch(tell);
      },
      discard: (id) => client.discard(id),
    },
    say,
  );
  const announce = createAnnouncer(panel, texts);

  // --- The keyboard ------------------------------------------------------------------------------

  /** The first field there is to write in. */
  const home = (): HTMLElement => (begun ? talk.field : form.element.hidden ? panel : form.first);

  /**
   * What held the focus may be gone after a change: then it goes to the field. In the panel itself it
   * waits for one while an earlier visit is looked at; at another time a click put it there.
   */
  const keep = (held: Element | null): void => {
    if (open && held && ((looking && held === panel) || gone(held))) home().focus();
  };

  chat.addEventListener('keydown', (event) => {
    if (!open) return;
    if (event.key === 'Tab' && small.matches) trap(event, panel, root.activeElement);
    // During a composition the key ends the word.
    if (event.key !== 'Escape' || composing(event)) return;
    toggle(false);
  });

  // --- A phone -----------------------------------------------------------------------------------

  let full = false;
  const view = window.visualViewport;

  /**
   * Full screen while open on a phone. The panel then stays in what the on-screen keyboard leaves
   * free; a zoomed page is left to itself.
   */
  const fill = (): void => {
    const value = open && small.matches;
    // A wide page is left alone, and so is its style.
    if (!value && !full) return;
    // Only the element whose overflow is the window's own. With both, a body that is as high as the
    // window cuts the page off, which then stands at its top, and margins move.
    if (!full) {
      const { overflow } = window.getComputedStyle(document.documentElement);
      still.replaceSync(`${overflow === 'visible' ? 'body' : 'html'}{overflow:hidden!important}`);
    }
    full = value;
    panel.style.cssText =
      full && view && view.scale < 1.01
        ? `inset-block-start:${view.offsetTop}px;height:${view.height}px`
        : '';
    chat.classList.toggle('full', full);
    if (full) panel.setAttribute('aria-modal', `${full}`);
    else panel.removeAttribute('aria-modal');
    document.adoptedStyleSheets = [...document.adoptedStyleSheets]
      .filter((each) => each !== still)
      .concat(full ? still : []);
  };
  /** Takes the chat's listeners off what is not its own. */
  const off = new AbortController();
  const { signal } = off;
  small.addEventListener('change', fill, { signal });
  view?.addEventListener('resize', fill, { signal });
  view?.addEventListener('scroll', fill, { signal });

  const draw = (held: Element | null = root.activeElement): void => {
    const connected = status === 'live' || status === 'reconnecting';
    const down = begun ? !connected && !starting : failed;
    let text = '';
    if (left > 0) {
      const time = `${Math.floor(left / 60)}:${`${left % 60}`.padStart(2, '0')}`;
      text = busy.replace('{time}', time);
    } else if (looking || starting) text = texts.connecting;
    else if (down) text = (begun ? status === 'closed' : shut) ? texts.closed : texts.down;
    else if (status === 'profile') text = texts.nameAgain;
    else if (status === 'reconnecting') text = texts.reconnecting;

    panel.hidden = !open;
    mark.hidden = !unread;
    bubble.setAttribute('aria-expanded', `${open}`);
    bubble.setAttribute('aria-label', unread ? texts.unread : texts.bubble);
    notice.hidden = !text;
    words.textContent = text;
    again.hidden = !begun || !down || left > 0;
    form.element.hidden = begun || looking;
    form.draw(!starting && left === 0);
    talk.element.hidden = !begun;
    talk.draw(connected && left === 0);
    if (open) announce.state(text, left > 0);
    fill();
    keep(held);
  };

  // --- What went wrong ---------------------------------------------------------------------------

  /** Counts down without a call. A timer that was held back, as in a tab behind, counts for more. */
  const wait = (seconds: number): void => {
    left = seconds;
    window.clearTimeout(timer as number);
    draw();
    if (!left) return;
    const since = window.Date.now();
    timer = window.setTimeout(() => {
      const passed = Math.round((window.Date.now() - since) / 1000);
      wait(Math.max(0, left - Math.max(1, passed)));
    }, 1000);
  };

  const tell = ({ code, field, retryAfterMs = 0 }: WidgetClientError): void => {
    if (code === 'limited') {
      busy = starting ? texts.waitStart : texts.wait;
      wait(Math.ceil(retryAfterMs / 1000));
    } else if (field === 'text') talk.fault();
    // A fault of a file is said where the file is, and has no field of the form.
    else form.faults[field as keyof WidgetProfile]?.();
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
      shut = code === 'closed';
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
    if (root.activeElement === panel) home().focus();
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
    else announce.clear();
    see();
    draw();
    if (!open) {
      bubble.focus();
      return;
    }
    // What went wrong with a file while nobody listened; of a text the state says it.
    listed.forEach(sayLost);
    talk.attach.again();
    home().focus();
    talk.toEnd();
    // In the status `profile` the client waits for a name, whatever is stored. During the wait of a
    // 429 nothing starts; after it the form goes on with the stored session.
    if (begun || starting || left > 0 || status === 'profile') return;
    if (client.hasStoredSession()) void resume();
  };

  see();
  client.onMessages((messages, now, whole) => {
    // Read before a row that holds the focus is taken away.
    const held = root.activeElement;
    status = now;
    const back = now === 'live' && !begun;
    if (back) begun = true;
    if (now === 'profile') begun = false;
    listed = begun ? messages : [];
    talk.show(listed, announce.take(listed, open, whole));
    // What became of a file while the form hid the list.
    if (back) listed.forEach(sayLost);
    draw(held);
    // During a conversation the client answers this from what it holds, without a call.
    if (!open && now === 'live') void glance();
  });
  document.addEventListener('visibilitychange', see, { signal });
  window.addEventListener('online', see, { signal });
  if (client.hasStoredSession()) void glance();

  document.body.appendChild(host);
  // Nobody can reach a chat that is no longer in the page: a page that draws itself anew without
  // being loaded again would else keep one more of them, with its calls, each time.
  const stay = (): void => {
    if (host.isConnected) {
      // What it stands in now: the page may have moved it into a new body, or be written anew.
      for (const node of [document, document.documentElement, host.parentNode as Node]) {
        watch.observe(node, { childList: true });
      }
      return;
    }
    watch.disconnect();
    off.abort();
    open = false;
    client.stop();
    // Ends the countdown, and lets the page behind a full screen panel move again.
    wait(0);
  };
  const watch = new window.MutationObserver(stay);
  stay();
}
