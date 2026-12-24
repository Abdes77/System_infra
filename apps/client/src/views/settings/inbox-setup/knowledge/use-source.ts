// The website source and its reading (TUI18S12): the list query, and the watch that reads it again
// every 5 seconds while a reading is under way and the page is visible. A wait ends when the
// reading does, after 30 minutes of waiting, or when the source says it was last touched that long
// ago. The visitor's clock may be wrong, so once the server has just taken a reading, or said one
// runs, only the page's own 30 minutes count. Data comes only from `api.knowledge.sources.*`.
import { useEffect, useRef, useState } from 'react';
import { api, errorCode, queryClient } from '../../../../api';
import { FACTS_KEY } from './FactForm';

export type Source = Awaited<ReturnType<typeof api.knowledge.sources.list>>['sources'][number];

export const SOURCES_KEY = ['knowledge', 'sources'] as const;
export const sourcesQuery = () => ({
  queryKey: SOURCES_KEY,
  queryFn: () => api.knowledge.sources.list(),
});

export const CRAWL_EVERY_MS = 5_000;
/** The server's `CRAWL_STALE_MINUTES`: an older reading is taken for dead. */
export const CRAWL_WAIT_MS = 30 * 60_000;

export const isRunning = (source: Source | null): boolean =>
  source?.status === 'queued' || source?.status === 'crawling';

const isOld = (source: Source): boolean =>
  Date.now() - Date.parse(source.updatedAt) >= CRAWL_WAIT_MS;

/** The source the server last answered; null when there is none. */
const storedSource = (): Source | null =>
  queryClient.getQueryData<{ sources: Source[] }>(SOURCES_KEY)?.sources[0] ?? null;

/**
 * Puts what the server just answered in the list's place. A reading of the list still on its way
 * would put the older list back, so it is given up first.
 */
export async function putSources(sources: Source[]): Promise<void> {
  await queryClient.cancelQueries({ queryKey: SOURCES_KEY });
  queryClient.setQueryData(SOURCES_KEY, { sources });
}

/**
 * True when the error does not say whether the press went through: no answer at all, a time limit,
 * or a failure of the server or of what stands before it (the client names those by their status).
 */
export function answerLost(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  return (
    errorCode(error) === undefined ||
    (typeof status === 'number' && (status === 408 || status >= 500))
  );
}

export function useSourceWatch(source: Source | null) {
  const running = isRunning(source);
  const [wait, setWait] = useState({ round: 0, trusted: false });
  /** The round that was given up. */
  const [gaveUp, setGaveUp] = useState<number | null>(null);
  const waiting =
    source !== null && running && gaveUp !== wait.round && (wait.trusted || !isOld(source));

  // A reading that ended leaves nothing behind for the next one.
  const wasRunning = useRef(running);
  useEffect(() => {
    if (wasRunning.current && !running) {
      setWait((now) => ({ round: now.round + 1, trusted: false }));
    }
    wasRunning.current = running;
  }, [running]);

  const { round, trusted } = wait;
  useEffect(() => {
    if (!waiting) return;
    const since = Date.now();
    let live = true;
    let asleep = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async () => {
      if (!live) return;
      if (document.visibilityState === 'hidden') {
        asleep = true;
        return;
      }
      // A failed reading stands on the query, which the page shows; the wait goes on.
      await queryClient.refetchQueries({ queryKey: SOURCES_KEY });
      if (!live) return;
      const now = storedSource();
      if (!isRunning(now)) return;
      if (Date.now() - since >= CRAWL_WAIT_MS || (!trusted && now !== null && isOld(now))) {
        setGaveUp(round);
        return;
      }
      timer = setTimeout(ask, CRAWL_EVERY_MS);
    };
    const shown = () => {
      if (!asleep || document.visibilityState === 'hidden') return;
      asleep = false;
      void ask();
    };
    document.addEventListener('visibilitychange', shown);
    timer = setTimeout(ask, CRAWL_EVERY_MS);
    return () => {
      live = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', shown);
    };
  }, [waiting, round, trusted]);

  // A reading ended, or the website was removed, since the page last looked: that wrote or
  // archived facts, so they are read again.
  const seen = useRef<string | null>(null);
  const status = source?.status;
  const key = source === null ? 'none' : `${source.status} ${source.lastCrawlAt}`;
  useEffect(() => {
    const before = seen.current;
    seen.current = key;
    const wrote = status === undefined || status === 'ready' || status === 'failed';
    if (before !== null && before !== key && wrote) {
      void queryClient.invalidateQueries({ queryKey: FACTS_KEY });
    }
  }, [key, status]);

  return {
    /** A reading is under way and the page asks about it. */
    waiting,
    /** A reading is under way by the source, and the page gave up on it. */
    stalled: running && !waiting,
    /** The server has just taken a reading, or said one runs: wait for it anew. */
    started() {
      setWait((now) => ({ round: now.round + 1, trusted: true }));
    },
  };
}
