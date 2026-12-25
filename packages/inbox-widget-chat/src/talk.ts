// The conversation: the greeting, the messages and the field for the next one. What a person wrote
// is shown as it is, as text.

import type { WidgetMessage } from '@erp/inbox-widget-client';
import { type Add, addButton, addFault, type ChatTexts } from './dom.ts';

/** So near to its end, in px, the list follows what comes. */
const NEAR = 40;

export interface TalkActions {
  send(text: string): void;
  retry(id: string): void;
  discard(id: string): void;
}

export function createTalk(add: Add, parent: Node, texts: ChatTexts, act: TalkActions) {
  const element = add(parent, 'div', 'talk');
  const scroller = add(element, 'div', 'scroll');
  const greeting = add(scroller, 'p', 'text greeting');
  const list = add(scroller, 'ul', 'list');
  const composer = add(element, 'form', 'composer');
  const field = add(composer, 'textarea', 'input');
  field.rows = 2;
  field.placeholder = texts.write;
  field.setAttribute('aria-label', texts.write);
  const fault = addFault(add, composer, field, texts.errors.text);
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
  });
  const toEnd = (): void => {
    follow = true;
    scroller.scrollTop = scroller.scrollHeight;
  };

  const send = (): void => {
    const text = field.value;
    if (!ready || !text.trim()) return;
    field.value = '';
    act.send(text);
    toEnd();
  };
  composer.addEventListener('submit', (event) => {
    event.preventDefault();
    send();
  });
  field.addEventListener('keydown', (event) => {
    // Safari ends a composition before the key that ended it: that one has the code 229.
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) {
      return;
    }
    event.preventDefault();
    send();
  });

  /** A row never changes: with another state or time the message gets a new one. */
  const keyOf = ({ id, state, at }: WidgetMessage) => `${id} ${state} ${at}`;

  const addRow = ({ id, author, body, at, state }: WidgetMessage): HTMLElement => {
    const row = add(list, 'li', author === 'customer' ? 'message own' : 'message');
    const head = add(row, 'div', 'head');
    add(head, 'span', author === 'ai' ? 'badge' : 'who', texts[author]);
    // With the day: a page can stay open past midnight.
    const time = new Date(at).toLocaleString([], {
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
    });
    add(head, 'time', 'time', time).dateTime = at;
    add(row, 'p', 'text', body);
    if (state === 'sending') add(row, 'p', 'state', texts.sending);
    if (state === 'failed') {
      const foot = add(row, 'p', 'state failed', texts.failed);
      retries.push(addButton(add, foot, 'link', texts.again, () => act.retry(id)));
      addButton(add, foot, 'link', texts.discard, () => act.discard(id));
    }
    return row;
  };

  return {
    element,
    fault,
    toEnd,
    greet(text: string): void {
      greeting.textContent = text;
      greeting.hidden = text === '';
    },
    /** Words that were not taken go back into the field. */
    giveBack(text: string): void {
      field.value = text;
    },
    show(messages: readonly WidgetMessage[]): void {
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
