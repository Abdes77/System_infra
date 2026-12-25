// What a screen reader is told: a new message of the team or the assistant once, with who wrote it,
// and each state once. The list that is seen is drawn again and again, so it is no live region; these
// two, which only a screen reader meets, are.

import type { WidgetMessage } from '@erp/inbox-widget-client';
import type { Add, ChatTexts } from './dom.ts';

/** A page of the server's list, `LIST_LIMIT` of the client: after a full one more history comes. */
export const PAGE = 100;

export function createAnnouncer(add: Add, parent: Node, texts: ChatTexts) {
  const log = add(parent, 'div', 'sr');
  log.setAttribute('role', 'log');
  const status = add(parent, 'div', 'sr');
  status.setAttribute('role', 'status');

  /** Listed already, so never told (again). */
  const seen = new Set<string>();
  /** The messages that were not sent. */
  let failed: string[] = [];
  /** The next messages listed are those of an earlier page view. */
  let history = false;
  let said = '';

  return {
    /** Whether a conversation of before may be listed. */
    earlier(value: boolean): void {
      history = value;
    },
    /** True when the team or the assistant said something new. `open`: the panel is. */
    take(messages: readonly WidgetMessage[], open: boolean): boolean {
      const listed = messages.filter(({ id, state }) => state === 'sent' && !seen.has(id));
      for (const { id } of listed) seen.add(id);
      // Of a file it is said once, in the log, when the attempt ends.
      failed = messages
        .filter(({ state, file }) => state === 'failed' && !file)
        .map(({ id }) => id);
      if (history) {
        // Nothing yet, or a full page: more of it may come.
        history = listed.length % PAGE === 0;
        return false;
      }
      const theirs = listed.filter(({ author }) => author !== 'customer');
      if (open) {
        for (const { author, body } of theirs) {
          add(log, 'p', '', body ? `${texts[author]}: ${body}` : texts.teamFile);
        }
      }
      return theirs.length > 0;
    },
    /** What became of a file, while the panel is open. */
    say(line: string): void {
      add(log, 'p', '', line);
    },
    /**
     * Says the state when it becomes another one: a countdown (`wait`) only at its start, and before
     * it that a message was not sent, for as long as one stands there.
     */
    state(text: string, wait: boolean): void {
      const now = `${wait ? 0 : text} ${failed}`;
      if (now === said) return;
      const rest = wait && said[0] === '0' ? '' : text;
      said = now;
      status.textContent = failed[0] ? `${texts.failed} ${rest}`.trim() : rest;
    },
    /** The panel was closed: nothing is left to be said again. */
    clear(): void {
      said = log.textContent = status.textContent = '';
    },
  };
}
