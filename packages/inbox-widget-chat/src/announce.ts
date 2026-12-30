// What a screen reader is told: a new message of the team or the assistant once, with who wrote it,
// and each state once. The list that is seen is drawn again and again, so it is no live region; these
// two, which only a screen reader meets, are.

import type { WidgetMessage } from '@erp/inbox-widget-client';
import { add, type ChatTexts } from './dom.ts';

/** Lines the log keeps: a page can stay open for days. */
export const KEPT = 50;

export function createAnnouncer(parent: Node, texts: ChatTexts) {
  const log = add(parent, 'div', 'sr');
  log.setAttribute('role', 'log');
  const status = add(parent, 'div', 'sr');
  status.setAttribute('role', 'status');

  /** Listed already, so never told (again). */
  const seen = new Set<string>();
  /** The messages that were not sent. */
  let failed: string[] = [];
  /** The list was not read to its end before: what it shows next is of an earlier page view. */
  let history = true;
  let said = '';

  /** One line of the log. The oldest goes without a word. */
  const say = (line: string): void => {
    add(log, 'p', '', line);
    if (log.childNodes.length > KEPT) log.firstChild?.remove();
  };

  return {
    /**
     * True when the team or the assistant said something new. `open`: the panel is; `whole`: the list
     * has been read to its end.
     */
    take(messages: readonly WidgetMessage[], open: boolean, whole: boolean): boolean {
      const sent = messages.filter(({ state }) => state === 'sent');
      const listed = sent.filter(({ id }) => !seen.has(id));
      if (seen.size > 0 && listed.length === sent.length) {
        // Nothing of before is listed: that conversation is over, and what was told of it goes too.
        log.textContent = '';
        seen.clear();
        history = true;
      }
      for (const { id } of listed) seen.add(id);
      // Of a file it is said once, in the log, when the attempt ends.
      failed = messages
        .filter(({ state, file }) => state === 'failed' && !file)
        .map(({ id }) => id);
      if (history) {
        history = !whole;
        return false;
      }
      const theirs = listed.filter(({ author }) => author !== 'customer');
      if (open) {
        for (const { author, body } of theirs) {
          say(body ? `${texts[author]}: ${body}` : texts.teamFile);
        }
      }
      return theirs.length > 0;
    },
    /** What became of a file, while the panel is open. */
    say,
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
