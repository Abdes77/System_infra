// Whether sending makes sense now (docs/design/part-21.md 2.14, Q21.7): `online`, `weak` or
// `offline`, told by the requests the app makes (a request that ended without an answer means
// `offline` until a probe succeeds; three slow answers in a row mean `weak`), by a probe while
// offline, and by the browser's `online` and `offline` events (`navigator.onLine` alone is never
// trusted). It calls no API itself: T21C passes `probe` (its `GET /api/health`).
import { endedWithoutAnswer } from '../data/errors.ts';

/** What the connection is good for (design 2.14). */
export type ConnectionState = 'online' | 'weak' | 'offline';

export interface ConnectionOptions {
  /** True when the server answered; false or a throw when it did not. */
  probe: () => Promise<boolean>;
  /** Epoch milliseconds (the app passes `Date.now`). */
  now: () => number;
  /** The browser window whose `online`, `offline` and `visibilitychange` events are followed. */
  events?: Window;
}

export interface Connection {
  state(): ConnectionState;
  /** Called with the new state each time it changes; answers the function that stops it. */
  subscribe(listener: (state: ConnectionState) => void): () => void;
  /** A request failed: one that ended without an answer means `offline`; an answer changes nothing. */
  reportFailure(error: unknown): void;
  /** A request answered after `ms` milliseconds. */
  reportAnswer(ms: number): void;
  /** Removes every timer and listener; the state stays as it was. */
  stop(): void;
}

/** An answer slower than this counts as slow (design 2.14). */
export const CONNECTION_SLOW_MS = 5_000;
/** Slow answers in a row that make the connection `weak`. */
export const CONNECTION_SLOW_COUNT = 3;
/** Probe interval while offline, and while offline with the document hidden (design 2.14). */
export const CONNECTION_PROBE_MS = 15_000;
export const CONNECTION_PROBE_HIDDEN_MS = 60_000;

export function createConnection(options: ConnectionOptions): Connection {
  const { probe, now, events } = options;
  const doc = events?.document;
  const listeners = new Set<(state: ConnectionState) => void>();
  let current: ConnectionState = events?.navigator?.onLine === false ? 'offline' : 'online';
  let slow = 0;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** When the probe interval counts from: going offline, or the end of the last probe. */
  let anchor = now();
  /** Raised each time the state turns `offline`: a probe begun before is not proof of a return. */
  let epoch = 0;
  let probing = false;
  /** An event asked for a probe while one ran: probe again once it is done. */
  let again = false;

  function set(next: ConnectionState): void {
    if (next === current) return;
    current = next;
    if (next === 'offline') {
      epoch += 1;
      anchor = now();
      schedule();
    } else {
      clearTimer();
    }
    for (const listener of [...listeners]) {
      try {
        listener(next);
      } catch {
        // A listener's own failure is its own: the others still hear of the change.
      }
    }
  }

  function clearTimer(): void {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  }

  function hidden(): boolean {
    return doc?.visibilityState === 'hidden';
  }

  /** While offline, the next probe one interval after the anchor (at once when that is past). */
  function schedule(): void {
    clearTimer();
    if (stopped || probing || current !== 'offline') return;
    const interval = hidden() ? CONNECTION_PROBE_HIDDEN_MS : CONNECTION_PROBE_MS;
    const delay = Math.max(0, anchor + interval - now());
    timer = setTimeout(() => {
      timer = undefined;
      void runProbe();
    }, delay);
  }

  async function runProbe(): Promise<void> {
    if (stopped) return;
    if (probing) {
      again = true;
      return;
    }
    clearTimer();
    probing = true;
    again = false;
    const began = epoch;
    let answered = false;
    try {
      answered = (await probe()) === true;
    } catch {
      answered = false;
    }
    probing = false;
    if (stopped) return;
    anchor = now();
    if (answered && began === epoch) {
      again = false;
      slow = 0;
      set('online');
      return;
    }
    if (!answered) set('offline');
    if (again || answered) {
      // An event came while it ran, or the state turned offline after it began: ask again now.
      again = false;
      void runProbe();
      return;
    }
    schedule();
  }

  function onOnline(): void {
    void runProbe();
  }

  function onOffline(): void {
    set('offline');
    void runProbe();
  }

  function onVisibility(): void {
    if (current === 'offline') schedule();
  }

  if (events) {
    events.addEventListener('online', onOnline);
    events.addEventListener('offline', onOffline);
  }
  doc?.addEventListener('visibilitychange', onVisibility);
  if (current === 'offline') schedule();

  return {
    state: () => current,
    subscribe(listener) {
      const own = (state: ConnectionState) => listener(state);
      listeners.add(own);
      return () => {
        listeners.delete(own);
      };
    },
    reportFailure(error) {
      if (stopped || !endedWithoutAnswer(error)) return;
      set('offline');
    },
    reportAnswer(ms) {
      if (stopped) return;
      if (ms > CONNECTION_SLOW_MS) {
        slow += 1;
        if (slow >= CONNECTION_SLOW_COUNT) set('weak');
        else if (current === 'offline') set('online');
        return;
      }
      slow = 0;
      set('online');
    },
    stop() {
      stopped = true;
      clearTimer();
      if (events) {
        events.removeEventListener('online', onOnline);
        events.removeEventListener('offline', onOffline);
      }
      doc?.removeEventListener('visibilitychange', onVisibility);
      listeners.clear();
    },
  };
}
