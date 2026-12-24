// Fresh without cost (TUI17, spec QU17.3), for the inbox and the meetings. `useNewestPage` is the
// one query of a layer that is polled; every other one carries `QUIET` and is read when the change
// feed names its rows (`useFeedChange`) or the layer says so. A hidden tab reads nothing.
import {
  focusManager,
  type QueryClient,
  type QueryKey,
  type UseQueryResult,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { feedPolling, POLL_MS } from '../cache.ts';
import { type FeedAnswer, onFeed } from '../feed.ts';
import type { Refusal } from './attempts.ts';

/** Period while the change feed runs: delivery and unread counts are not in the feed. */
export const NEWEST_FEED_MS = 60_000;
/** When the page is read once more after a change of the feed. */
export const FOLLOW_UP_MS = 5_000;
/** Period while something on the page is under way, and how long it is kept for one of them. */
export const UNDER_WAY_MS = 3_000;
export const UNDER_WAY_MAX_MS = 60_000;

/** For every query that is not the newest page: the client's defaults would poll it. */
export const QUIET = { refetchInterval: false, refetchOnWindowFocus: false } as const;

/** The refusals that take away what is shown. */
export const takesAway = (error: Refusal | null): boolean =>
  error?.code === 'NOT_FOUND' || error?.code === 'FORBIDDEN';

/**
 * Makes a read; a refusal that takes away what is shown empties the entries `keys` as well, so that
 * a next read that only fails does not bring it back. Their age stays: they were read.
 */
export async function orForget<T>(
  client: QueryClient,
  keys: readonly QueryKey[],
  signal: AbortSignal,
  read: () => Promise<T>,
): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (!signal.aborted && takesAway(error as Refusal)) {
      for (const queryKey of keys) {
        client.getQueryCache().find({ queryKey })?.setState({ data: undefined });
      }
    }
    throw error;
  }
}

/**
 * True when `answer` names a change of the type: of any row, or with `ids` of one of these (a
 * `partial` answer may mean any). An answer that re-reads everything names nothing here: the feed
 * itself reads each query on screen again (`createFeedAnswers`).
 */
export function feedNames(
  answer: FeedAnswer,
  typeId: string | undefined,
  ids?: readonly string[],
): boolean {
  return answer.types.some(
    (t) => t.typeId === typeId && (!ids || t.partial || t.ids.some((id) => ids.includes(id))),
  );
}

/**
 * Calls `onChange` when an answer of the tenant's feed meets `names`; in a hidden tab once, on its
 * return.
 */
export function useFeedChange(
  tenantId: string,
  names: (answer: FeedAnswer) => boolean,
  onChange: () => void,
): void {
  const latest = useRef({ names, onChange });
  latest.current = { names, onChange };
  useEffect(() => {
    let missed = false;
    const stopFeed = onFeed((answer, of) => {
      if (of !== tenantId || !latest.current.names(answer)) return;
      if (focusManager.isFocused()) latest.current.onChange();
      else missed = true;
    });
    const stopFocus = focusManager.subscribe((focused) => {
      if (!focused || !missed) return;
      missed = false;
      latest.current.onChange();
    });
    return () => {
      stopFeed();
      stopFocus();
    };
  }, [tenantId]);
}

export interface NewestPageInput<T> {
  tenantId: string;
  /** Its second part is the tenant, so that the feed's `all` and `reset` reach it. */
  queryKey: QueryKey;
  read(signal: AbortSignal): Promise<T>;
  /** The record types whose changes in the feed read the page again. */
  typeIds: readonly (string | undefined)[];
  /** The ids of what is still on its way in `data`. */
  underWay?(data: T): readonly string[];
}

/**
 * The newest page of a list, polled: every 30 s, or with the change feed every 60 s and on a change
 * of `typeIds`, then once more after 5 s; while something is under way every 3 s, for at most a
 * minute each. Hidden it reads nothing, and once on its return.
 */
export function useNewestPage<T>(input: NewestPageInput<T>): UseQueryResult<T> {
  const { tenantId, queryKey, read, typeIds, underWay } = input;
  const client = useQueryClient();
  /** When each of what is under way was first seen. */
  const since = useRef(new Map<string, number>());
  const query = useQuery<T>({
    queryKey,
    queryFn: ({ signal }) => read(signal),
    // The gate of `cache.ts` holds only the defaults: with the feed they read neither.
    refetchOnWindowFocus: true,
    refetchInterval: ({ state }) => {
      const now = Date.now();
      const ids = state.data === undefined ? [] : (underWay?.(state.data) ?? []);
      since.current = new Map(ids.map((id) => [id, since.current.get(id) ?? now]));
      if (ids.some((id) => now - (since.current.get(id) ?? 0) < UNDER_WAY_MAX_MS)) {
        return UNDER_WAY_MS;
      }
      return feedPolling(client) ? NEWEST_FEED_MS : POLL_MS;
    },
  });

  const reread = (): void => {
    if (focusManager.isFocused()) void query.refetch({ cancelRefetch: false });
  };
  const latest = useRef(reread);
  latest.current = reread;
  const followUp = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(followUp.current), []);
  useFeedChange(
    tenantId,
    (answer) =>
      // Hidden, the read on return is enough.
      focusManager.isFocused() &&
      (answer.all ||
        answer.reset ||
        typeIds.some((id) => id !== undefined && feedNames(answer, id))),
    () => {
      // A change while the second read is due falls into it.
      if (followUp.current !== undefined) return;
      reread();
      followUp.current = setTimeout(() => {
        followUp.current = undefined;
        latest.current();
      }, FOLLOW_UP_MS);
    },
  );
  return query;
}
