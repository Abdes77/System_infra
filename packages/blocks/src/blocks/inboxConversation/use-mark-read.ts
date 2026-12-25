// Marks a lead read while its messages are on screen (TUI17, QU17.11). The count is shared by all
// members: only one who may answer takes it away.
import { useEffect, useReducer, useRef, useSyncExternalStore } from 'react';
import type { KeyedType } from '../../inbox/keyed-type.ts';
import type { InboxAccess, InboxTimelineState } from '../../inbox.ts';
import { isNewSince } from './reply-model.ts';
import { isIncoming } from './timeline-model.ts';

const onVisible = (listener: () => void): (() => void) => {
  document.addEventListener('visibilitychange', listener);
  return () => document.removeEventListener('visibilitychange', listener);
};
const isVisible = (): boolean => document.visibilityState !== 'hidden';

/**
 * One call on opening, unless nothing is unread, and one for each message that comes in afterwards;
 * none while the tab is hidden, none while one is under way, and none after one was refused.
 * A message counts by its id, not by its place: an e-mail is often read from the mailbox after a
 * later message of another channel is there.
 */
export function useMarkRead(
  inbox: InboxAccess,
  leadId: string,
  { status, messages, hasOlder, unread }: InboxTimelineState,
  message: KeyedType,
  mayAnswer: boolean,
): void {
  const visible = useSyncExternalStore(onVisible, isVisible);
  /** The messages when the lead was last marked read; null: it was not opened yet. */
  const read = useRef<{ ids: readonly string[]; hasOlder: boolean } | null>(null);
  const isBusy = useRef(false);
  const isRefused = useRef(false);
  const [ended, end] = useReducer((n: number) => n + 1, 0);

  // With `ended`: after the end of a call it looks again.
  useEffect(() => {
    if (!mayAnswer || status !== 'success' || !visible) return;
    if (isBusy.current || isRefused.current) return;
    const ids = messages.map((m) => m.row.id);
    const before = read.current;
    const known = new Set(before?.ids);
    const others = messages.flatMap((m) =>
      isIncoming(m, message) && !known.has(m.row.id) ? [m.row.id] : [],
    );
    const isDue =
      before === null
        ? unread !== false
        : // Where all were loaded, none of the others is one of an older page.
          before.hasOlder
          ? isNewSince(before.ids, ids, ...others)
          : others.length > 0;
    if (before === null || isDue) read.current = { ids, hasOlder };
    if (!isDue) return;
    isBusy.current = true;
    inbox
      .markRead(leadId)
      .catch(() => {
        isRefused.current = true;
      })
      .finally(() => {
        isBusy.current = false;
        end();
      });
  }, [inbox, leadId, status, messages, hasOlder, message, unread, mayAnswer, visible, ended]);
}
