// The files of a message are read again while one of them is being checked (TUI17, the one
// exception of spec QU17.3): every file a customer sends starts as `scanning`, and neither the
// newest page nor the change feed tells when the scanner has answered.
import type { InboxFile } from '@erp/blocks';
import {
  focusManager,
  hashKey,
  onlineManager,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { useEffect } from 'react';
import { inboxPrefix } from '../keys.ts';

/**
 * The gap before each further read, counted from the answer before it: eight reads in about ten
 * minutes. The server asks the scanner at once, then after 5, 20, 80 and 380 seconds, and every
 * five minutes from there (`SCAN_RETRY_SECONDS` of the job `files.scan`): the short gaps see an
 * early verdict soon, the long ones wait for a late one. A file without any verdict stays
 * `scanning` for up to 24 hours before it is `failed`; reading on for that long would only cost.
 */
export const CHECKING_GAPS_MS = [
  5_000, 10_000, 20_000, 40_000, 80_000, 120_000, 150_000, 180_000,
] as const;

export const inboxFilesKey = (tenantId: string, messageId: string | null) =>
  [...inboxPrefix(tenantId), 'files', messageId] as const;

/**
 * Only `scanning`: a record never takes a file that is still `uploading`, and the server ends one
 * whose upload was left, so reading it again would tell nothing.
 */
const isChecking = (files: InboxFile[] | undefined): boolean =>
  files?.some((f) => f.status === 'scanning') ?? false;

/** The one watch of a message's files, however often the message stands on the page. */
interface Watch {
  users: number;
  stop(): void;
}
const watches = new WeakMap<QueryClient, Map<string, Watch>>();

/**
 * Reads the entry `queryKey` again after each gap. Any other read of it (the feed may ask for
 * everything every few seconds) puts the next one off, and starts the count anew only when all
 * eight were made: so reads that come more often than the gap by now add none here.
 */
function startWatch(client: QueryClient, queryKey: QueryKey): () => void {
  const cache = client.getQueryCache();
  const hash = hashKey(queryKey);
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** The further reads made. */
  let made = 0;
  let isOwnRead = false;
  /** A gap ended while nothing may be read: the read is made on the return. */
  let isDue = false;

  const read = (): void => {
    isDue = !focusManager.isFocused() || !onlineManager.isOnline();
    if (isDue) return;
    made += 1;
    // The cache tells of the fetch before this call returns. An entry that nobody shows, or whose
    // field is hidden by now, is not active and not read.
    isOwnRead = true;
    void client.refetchQueries({ queryKey, exact: true, type: 'active' }, { cancelRefetch: false });
    isOwnRead = false;
  };
  const plan = (): void => {
    clearTimeout(timer);
    isDue = false;
    const state = cache.get(hash)?.state;
    const gap = CHECKING_GAPS_MS[made];
    if (gap === undefined || state?.fetchStatus !== 'idle') return;
    if (isChecking(state.data as InboxFile[] | undefined)) timer = setTimeout(read, gap);
  };
  const onReturn = (): void => {
    if (isDue) read();
  };

  const stops = [
    cache.subscribe((event) => {
      if (event.type !== 'updated' || event.query.queryHash !== hash) return;
      if (event.action.type === 'invalidate') return;
      if (event.action.type === 'fetch' && !isOwnRead && made === CHECKING_GAPS_MS.length) {
        made = 0;
      }
      plan();
    }),
    focusManager.subscribe(onReturn),
    onlineManager.subscribe(onReturn),
  ];
  plan();
  return () => {
    clearTimeout(timer);
    for (const stop of stops) stop();
  };
}

/** Reads the files of the message again while one is being checked; null: there are none to read. */
export function useFileChecks(
  client: QueryClient,
  tenantId: string,
  messageId: string | null,
): void {
  useEffect(() => {
    if (messageId === null) return;
    const mine = watches.get(client) ?? new Map<string, Watch>();
    watches.set(client, mine);
    const watch = mine.get(messageId) ?? {
      users: 0,
      stop: startWatch(client, inboxFilesKey(tenantId, messageId)),
    };
    watch.users += 1;
    mine.set(messageId, watch);
    return () => {
      watch.users -= 1;
      if (watch.users > 0) return;
      watch.stop();
      mine.delete(messageId);
    };
  }, [client, tenantId, messageId]);
}
