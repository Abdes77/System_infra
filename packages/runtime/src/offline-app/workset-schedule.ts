// When the working sets of an enrolled device are re-checked and downloaded (docs/design/part-21.md
// 2.8; Q21.43). What a re-check and a download do is `createWorksetFreshness` in `workset.ts`; the
// binding hands it the answers of the change feed.
//
// After the start, when the browser is idle, and every 24 hours: a re-check, then the download.
// Without the feature `changes.feed`: a re-check every 30 minutes. What failed, or fell due without
// a connection, is owed: it runs when the connection returns or at the next half hour. On a data
// saver or a 2G connection the start and the daily download wait for `syncNow`.
//
// When the connection returns, what the device kept is re-checked in any case, so that it is not
// shown again after another loss of the connection without the server's word (permissions §5.6); on
// a data saver only the grant is asked, which costs nothing and tells of a revocation.
import type { Connection } from '../offline/connection.ts';
import { WORKSET_DOWNLOAD_MS, WORKSET_RECHECK_MS, type WorksetFreshness } from './workset.ts';

export interface WorksetScheduleOptions {
  fresh: WorksetFreshness;
  connection: Connection;
  /** The tenant's changes come through the feed. */
  hasFeed: () => boolean;
}

export interface WorksetSchedule {
  /** Runs everything by itself from here on. */
  start(): void;
  /** Clears every timer and listener. */
  stop(): void;
}

const noop = (): void => {};

/** Runs `run` when the browser is idle, or at once where it cannot say; answers the way to cancel. */
function whenIdle(run: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    const handle = requestIdleCallback(run, { timeout: 2000 });
    return () => cancelIdleCallback(handle);
  }
  run();
  return noop;
}

/** The user saves data, or the connection is 2G: nothing large without being asked. */
function savesData(): boolean {
  const { connection } = (globalThis.navigator ?? {}) as {
    connection?: { saveData?: boolean; effectiveType?: string };
  };
  const type = connection?.effectiveType;
  return connection?.saveData === true || type === '2g' || type === 'slow-2g';
}

export function createWorksetSchedule(options: WorksetScheduleOptions): WorksetSchedule {
  const { fresh, connection, hasFeed } = options;
  const intervals: ReturnType<typeof setInterval>[] = [];
  const ends: (() => void)[] = [];

  /** The start and the daily download: at once, or once the connection allows it. */
  function due(): void {
    if (fresh.resting()) return;
    fresh.owe();
    if (connection.state() !== 'offline' && !savesData()) void fresh.update().catch(noop);
  }

  function halfHour(): void {
    if (fresh.resting()) return;
    if (fresh.owed() && !savesData()) due();
    else if (hasFeed()) return;
    else if (connection.state() === 'offline') fresh.owe();
    else fresh.recheckAll().catch(fresh.owe);
  }

  /** The connection is back after it was gone. */
  function returned(): void {
    if (fresh.owed() && !savesData()) due();
    else if (!fresh.resting()) {
      (savesData() ? fresh.askGrant() : fresh.recheckAll()).catch(fresh.owe);
    }
  }

  return {
    start() {
      let away = connection.state() === 'offline';
      ends.push(
        connection.subscribe((state) => {
          const back = away && state !== 'offline';
          away = state === 'offline';
          if (back) returned();
          else if (!away && fresh.owed()) due();
        }),
      );
      intervals.push(
        setInterval(halfHour, WORKSET_RECHECK_MS),
        setInterval(() => {
          fresh.wantAll();
          due();
        }, WORKSET_DOWNLOAD_MS),
      );
      ends.push(whenIdle(due));
    },

    stop() {
      for (const end of ends) end();
      for (const timer of intervals) clearInterval(timer);
    },
  };
}
