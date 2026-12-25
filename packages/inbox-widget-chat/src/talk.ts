// The conversation: the greeting, the messages and the field for the next one. What a person wrote
// is shown as it is, as text.

import type { WidgetFile, WidgetMessage } from '@erp/inbox-widget-client';
import { addName, createAttach } from './attach.ts';
import { type Add, addButton, addFault, type ChatTexts } from './dom.ts';
import { composing } from './focus.ts';

/** So near to its end, in px, the list follows what comes. */
const NEAR = 40;

export interface TalkActions {
  send(text: string): void;
  sendFile(file: WidgetFile, text: string): void;
  cancel(id: string): void;
  retry(id: string): void;
  discard(id: string): void;
}

export function createTalk(
  document: Document,
  add: Add,
  parent: HTMLElement,
  texts: ChatTexts,
  act: TalkActions,
  say: (line: string) => void,
) {
  const element = add(parent, 'div', 'talk');
  const scroller = add(element, 'div', 'scroll');
  // Older messages are read with the arrow keys too.
  scroller.tabIndex = 0;
  scroller.setAttribute('role', 'group');
  scroller.setAttribute('aria-label', texts.messages);
  const greeting = add(scroller, 'p', 'text greeting');
  const list = add(scroller, 'ul', 'list');
  const newer = addButton(add, element, 'link', texts.newer, () => {
    toEnd();
    field.focus();
  });
  newer.hidden = true;
  const composer = add(element, 'form', 'composer');
  const line = add(composer, 'div', 'write');
  const field = add(line, 'textarea', 'input');
  field.rows = 2;
  field.dir = 'auto';
  field.placeholder = texts.write;
  field.setAttribute('aria-label', texts.write);
  const fault = addFault(add, composer, field, texts.errors.text);
  const attach = createAttach(document, add, parent, composer, line, field, texts, say);
  const button = add(composer, 'button', 'main', texts.send);

  let ready = false;
  const rows = new Map<string, HTMLElement>();
  let retries: HTMLButtonElement[] = [];

  /**
   * The visitor reads the newest. Asked only when they scroll: a notice that takes some of the
   * list's height is no wish to read older ones.
   */
  let follow = true;
  scroller.addEventListener('scroll', () => {
    follow = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < NEAR;
    if (follow) newer.hidden = true;
  });
  const toEnd = (): void => {
    follow = true;
    newer.hidden = true;
    scroller.scrollTop = scroller.scrollHeight;
  };

  const send = (): void => {
    const text = field.value;
    const file = attach.file();
    if (!ready || (!file && !text.trim())) return;
    field.value = '';
    // What was said of an earlier file goes too.
    attach.put(null);
    if (file) act.sendFile(file, text);
    else act.send(text);
    toEnd();
  };
  composer.addEventListener('submit', (event) => {
    event.preventDefault();
    send();
  });
  field.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !composing(event)) {
      event.preventDefault();
      send();
    }
  });

  /** A row never changes: with another state or time the message gets a new one. */
  // The list can tell of a file before the answer to its message does.
  const keyOf = ({ id, state, at, file }: WidgetMessage) => `${id} ${state} ${at} ${!file}`;

  const addRow = ({ id, author, body, at, state, file }: WidgetMessage): HTMLElement => {
    const row = add(list, 'li', author === 'customer' ? 'message own' : 'message');
    const head = add(row, 'div', 'head');
    add(head, 'span', author === 'ai' ? 'badge' : 'who', texts[author]);
    // With the day: a page can stay open past midnight.
    const time = new Date(at).toLocaleString([], { timeStyle: 'short', dateStyle: 'medium' });
    add(head, 'time', 'time', time).dateTime = at;
    if (file) addName(add, add(row, 'p', ''), file.name);
    // The list has no sign of a file: a message without words is one.
    if (body || !file) {
      add(row, 'p', 'text', body || (author === 'customer' ? texts.fileSent : texts.teamFile));
    }
    if (state === 'sending') {
      const foot = add(row, 'p', 'state', texts.sending);
      if (file) {
        addButton(add, foot, 'link', texts.cancel, () => act.cancel(id));
        say(`${file.name}: ${texts.sending}`);
      }
    }
    if (state === 'failed' || state === 'unknown') {
      const what = state === 'unknown' ? texts.unknown : file ? texts.fileFailed : texts.failed;
      const foot = add(row, 'p', 'state failed', what);
      // Sent again it might arrive twice.
      if (state === 'failed') {
        retries.push(
          addButton(add, foot, 'link', texts.again, () => {
            // It may make room for a file: what was said of one before goes.
            attach.put(attach.file());
            act.retry(id);
          }),
        );
      }
      addButton(add, foot, 'link', texts.discard, () => act.discard(id));
    }
    return row;
  };

  return {
    element,
    field,
    fault,
    attach,
    toEnd,
    greet(text: string): void {
      greeting.dir = 'auto';
      greeting.textContent = text;
      greeting.hidden = !text;
    },
    /** `came`: something new of the team or the assistant; the place stays while older ones are read. */
    show(messages: readonly WidgetMessage[], came: boolean): void {
      if (came && !follow) newer.hidden = false;
      const keys = new Set(messages.map(keyOf));
      for (const [key, row] of rows) {
        if (keys.has(key)) continue;
        row.remove();
        rows.delete(key);
      }
      retries = retries.filter((retry) => list.contains(retry));
      messages.forEach((message, i) => {
        const key = keyOf(message);
        const row = rows.get(key) ?? addRow(message);
        rows.set(key, row);
        const there = list.children[i] as Element;
        if (there !== row) list.insertBefore(row, there);
      });
    },
    /** After every change of the panel. */
    draw(can: boolean): void {
      ready = can;
      for (const each of [button, ...retries]) each.disabled = !can;
      if (follow) toEnd();
    },
  };
}
