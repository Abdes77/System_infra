// Marks a lead read while its messages are on screen (TUI17, QU17.11). The count is shared by all
// members: only one who may answer takes it away.
import { useEffect, useReducer, useRef, useSyncExternalStore } from 'react';
import type { InboxAccess, InboxTimelineState } from '../../inbox.ts';
import { isNewSince } from './reply-model.ts';

const onVisible = (listener: () => void): (() => void) => {
  document.addEventListener('visibilitychange', listener);
  return () => document.removeEventListener('visibilitychange', listener);
};
const isVisible = (): boolean => document.visibilityState !== 'hidden';

/**
 * One call on opening, unless nothing is unread, and one for each message that comes in afterwards;
 * none while the tab is hidden, none while one is under way, and none after one was refused.
 */
export function useMarkRead(
  inbox: InboxAccess,
  leadId: string,
  { status, messages, newestInbound, unread }: InboxTimelineState,
  mayAnswer: boolean,
): void {
  const visible = useSyncExternalStore(onVisible, isVisible);
  /** The messages when the lead was last marked read; null: it was not opened yet. */
  const read = useRef<readonly string[] | null>(null);
  const isBusy = useRef(false);
  const isRefused = useRef(false);
  const [ended, end] = useReducer((n: number) => n + 1, 0);

  // With `ended`: after the end of a call it looks again.
  useEffect(() => {
    if (!mayAnswer || status !== 'success' || !visible) return;
    if (isBusy.current || isRefused.current) return;
    const ids = messages.map((m) => m.row.id);
    const isOpening = read.current === null;
    const isDue =
      read.current === null
        ? unread !== false
        : newestInbound !== null && isNewSince(read.current, ids, newestInbound.messageId);
    if (isOpening || isDue) read.current = ids;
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
  }, [inbox, leadId, status, messages, newestInbound, unread, mayAnswer, visible, ended]);
}
