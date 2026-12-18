// The browser's side of the change feed (docs/design/part-06.md 2.7, 4.1 "Browser", 10.2). Two
// parts that know nothing of React: the poller (`createFeedPoller`: when to ask `changes.since`,
// back-off, the cursor) and the answer handler (`createFeedAnswers`: what an answer re-reads in
// the query client). `startFeed` joins them; T06AS08 puts a lock in front of the poller and a
// channel behind the handler. `onFeed` and `useFeedSubject` let other code hear every answer.
// Visibility and network come from TanStack Query's `focusManager` and `onlineManager`.

import type { TenantContract } from '@erp/api-contract';
import type { ContractRouterClient } from '@orpc/contract';
import { focusManager, onlineManager, type Query, type QueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

/** The part of the API client the feed uses. */
export type FeedApi = {
  changes: Pick<ContractRouterClient<TenantContract>['changes'], 'since'>;
};

/** One answer of `changes.since`. */
export type FeedAnswer = Awaited<ReturnType<FeedApi['changes']['since']>>;

/** Period while there was input in the last 2 minutes. */
export const FEED_ACTIVE_MS = 15_000;
/** Period without recent input. */
export const FEED_IDLE_MS = 60_000;
/** How long an input keeps the short period. */
export const FEED_INPUT_WINDOW_MS = 120_000;
/** Waits after the first, second and third (and every later) error in a row. */
export const FEED_BACKOFF_MS = [30_000, 60_000, 120_000] as const;
/** The spread of a back-off wait: ±10 %. */
export const FEED_JITTER = 0.1;
/** A total is re-read by the feed at most once per this many milliseconds per query. */
export const FEED_TOTALS_MS = 60_000;
/** Error codes that mean the feed is no longer the caller's (key taken away, session ended). */
export const FEED_REFUSED_CODES = ['NOT_FOUND', 'FORBIDDEN', 'UNAUTHENTICATED'] as const;
export type FeedRefusedCode = (typeof FEED_REFUSED_CODES)[number];

const INPUT_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'touchstart', 'scroll'] as const;

/** Calls `fn` and reports a throw without stopping the caller. */
function safely(fn: () => void): void {
  try {
    fn();
  } catch (error) {
    if (typeof globalThis.reportError === 'function') globalThis.reportError(error);
    else console.warn('a feed listener failed', error);
  }
}

// ---------------------------------------------------------------------------------------------
// Listeners of every answer (part 13) and of subjects.

/** Hears every answer of the feed of `tenantId`. */
export type FeedListener = (answer: FeedAnswer, tenantId: string) => void;

const listeners = new Set<FeedListener>();

/** Calls `listener` with every answer of every feed of this page; returns the way to remove it. */
export function onFeed(listener: FeedListener): () => void {
  // A wrapper, so the same function added twice is two listeners and each remover removes one.
  const entry: FeedListener = (answer, tenantId) => listener(answer, tenantId);
  listeners.add(entry);
  return () => {
    listeners.delete(entry);
  };
}

function emit(answer: FeedAnswer, tenantId: string): void {
  for (const listener of [...listeners]) safely(() => listener(answer, tenantId));
}

/** True when `answer` says `subject` changed: it is listed, or the answer re-reads everything. */
export const answerNamesSubject = (answer: FeedAnswer, subject: string): boolean =>
  answer.all || answer.reset || answer.subjects.includes(subject);

/**
 * Calls `onChange` when a feed answer lists `subject` (or tells to re-read everything). Null
 * listens to nothing. The latest `onChange` is called; changing it does not listen again.
 */
export function useFeedSubject(
  subject: string | null,
  onChange: (answer: FeedAnswer, tenantId: string) => void,
): void {
  const latest = useRef(onChange);
  latest.current = onChange;
  useEffect(() => {
    if (subject === null) return;
    return onFeed((answer, tenantId) => {
      if (answerNamesSubject(answer, subject)) latest.current(answer, tenantId);
    });
  }, [subject]);
}

/** What `dependentsFromTypes` needs of a record type of the configuration. */
export interface FeedTypeShape {
  id: string;
  fields: readonly { targetTypeId?: string | undefined }[];
}

/**
 * The dependents of each type from the configuration the runtime holds: the types with a
 * `reference` or `multiReference` field whose target is the type (their data on screen shows its
 * labels). The configuration has no formula or rollup fields, so nothing else depends on a type.
 */
export function dependentsFromTypes(
  types: readonly FeedTypeShape[],
): (typeId: string) => readonly string[] {
  const dependents = new Map<string, string[]>();
  for (const type of types) {
    for (const field of type.fields) {
      const target = field.targetTypeId;
      if (target === undefined || target === type.id) continue;
      const list = dependents.get(target) ?? [];
      if (!list.includes(type.id)) list.push(type.id);
      dependents.set(target, list);
    }
  }
  return (typeId) => dependents.get(typeId) ?? [];
}

// ---------------------------------------------------------------------------------------------
// The answer handler.

export interface FeedAnswersOptions {
  client: QueryClient;
  tenantId: string;
  /** Called with both versions of every answer. */
  onVersions(permissionsVersion: number, configVersion: number): void;
  /**
   * The types whose fields show data of `typeId` (a reference's label, a rollup or a formula over
   * it); their data on screen is re-read with it. Without it only the named type is.
   */
  dependentsOf?(typeId: string): readonly string[];
}

export interface FeedAnswers {
  /** Applies one answer: versions, re-reads, then the listeners of `onFeed`. */
  handle(answer: FeedAnswer): void;
  /** Stops listening and drops the postponed re-reads. */
  stop(): void;
}

const isTotals = (q: Query): boolean => q.queryKey[0] === 'records' && q.queryKey[3] === 'totals';

/**
 * What an answer does on `client` (keys of `keys.ts`): per named type its lists and totals are
 * re-read, a record when its id is named or the list is `partial`; the dependent types' lists,
 * totals and records too; `all` or `reset`: everything of the tenant. Only queries on screen
 * are re-read, the others are marked old; a hidden tab marks old and re-reads on its return. A
 * total is re-read at most once per `FEED_TOTALS_MS` per query, a later one at that mark.
 */
export function createFeedAnswers(options: FeedAnswersOptions): FeedAnswers {
  const { client, tenantId } = options;
  const cache = client.getQueryCache();
  /** When the feed last re-read each total. */
  const totalsReadAt = new Map<string, number>();
  /** Totals re-reads waiting for their mark. */
  const postponed = new Map<string, ReturnType<typeof setTimeout>>();
  /** Queries marked old while the tab was hidden, re-read when it returns. */
  const onReturn = new Set<string>();
  let stopped = false;

  const refetch = (hashes: ReadonlySet<string>): void => {
    if (hashes.size === 0) return;
    void client.refetchQueries({ type: 'active', predicate: (q) => hashes.has(q.queryHash) });
  };

  const pruneTotals = (now: number): void => {
    if (totalsReadAt.size < 500) return;
    for (const [hash, at] of totalsReadAt) {
      if (now - at >= FEED_TOTALS_MS && !postponed.has(hash)) totalsReadAt.delete(hash);
    }
  };

  /** Re-reads the queries of `hashes` that are on screen now: totals through their mark. */
  const reread = (hashes: Iterable<string>): void => {
    const now = Date.now();
    const visible = focusManager.isFocused();
    const toRead = new Set<string>();
    for (const hash of hashes) {
      const query = cache.get(hash);
      if (!query?.isActive()) continue;
      if (!visible) {
        onReturn.add(hash);
        continue;
      }
      if (!isTotals(query)) {
        toRead.add(hash);
        continue;
      }
      if (postponed.has(hash)) continue;
      const last = totalsReadAt.get(hash);
      if (last === undefined || now - last >= FEED_TOTALS_MS) {
        totalsReadAt.set(hash, now);
        toRead.add(hash);
        continue;
      }
      const timer = setTimeout(
        () => {
          postponed.delete(hash);
          if (!stopped) reread([hash]);
        },
        last + FEED_TOTALS_MS - now,
      );
      postponed.set(hash, timer);
    }
    pruneTotals(now);
    refetch(toRead);
  };

  /** Marks every query `match` takes old, and re-reads those on screen. */
  const apply = (match: (q: Query) => boolean): void => {
    const matched = cache.findAll({ predicate: match });
    if (matched.length === 0) return;
    const hashes = new Set(matched.map((q) => q.queryHash));
    // Marked old only: what is on screen is re-read by `reread`, totals through their mark.
    void client.invalidateQueries({
      predicate: (q) => hashes.has(q.queryHash),
      refetchType: 'none',
    });
    reread(hashes);
  };

  const ofTenant = (q: Query): boolean => q.queryKey.length > 1 && q.queryKey[1] === tenantId;

  const matcher = (answer: FeedAnswer): ((q: Query) => boolean) => {
    if (answer.all || answer.reset) return ofTenant;
    const named = new Map<string, { ids: Set<string>; partial: boolean }>();
    for (const t of answer.types) {
      const seen = named.get(t.typeId);
      if (seen) {
        for (const id of t.ids) seen.ids.add(id);
        seen.partial ||= t.partial;
      } else named.set(t.typeId, { ids: new Set(t.ids), partial: t.partial });
    }
    const dependents = new Set<string>();
    if (options.dependentsOf) {
      for (const typeId of named.keys()) {
        for (const dep of options.dependentsOf(typeId)) dependents.add(dep);
      }
    }
    return (q) => {
      const key = q.queryKey;
      if (key[0] !== 'records' || key[1] !== tenantId || typeof key[2] !== 'string') return false;
      if (dependents.has(key[2])) return true;
      const change = named.get(key[2]);
      if (!change) return false;
      if (change.partial) return true;
      switch (key[3]) {
        case 'record':
          return typeof key[4] === 'string' && change.ids.has(key[4]);
        case 'labels':
          return Array.isArray(key[4]) && key[4].some((id) => change.ids.has(id as string));
        default:
          return true;
      }
    };
  };

  const onVisible = focusManager.subscribe((visible) => {
    if (!visible || onReturn.size === 0) return;
    const hashes = [...onReturn];
    onReturn.clear();
    reread(hashes);
  });

  return {
    handle(answer) {
      if (stopped) return;
      safely(() => options.onVersions(answer.permissionsVersion, answer.configVersion));
      apply(matcher(answer));
      emit(answer, tenantId);
    },
    stop() {
      stopped = true;
      onVisible();
      for (const timer of postponed.values()) clearTimeout(timer);
      postponed.clear();
      onReturn.clear();
    },
  };
}

// ---------------------------------------------------------------------------------------------
// The poller.

export interface FeedPollerOptions {
  api: FeedApi;
  /** Gets every answer. */
  onAnswer(answer: FeedAnswer): void;
  /** Called at once when a poll is refused with `NOT_FOUND`, `FORBIDDEN` or `UNAUTHENTICATED`. */
  onRefused?(code: FeedRefusedCode): void;
  /** A number in [0, 1) for the back-off spread; `Math.random` by default. */
  random?(): number;
}

/** The wait after `errors` errors in a row (1 = the first), with its ±10 % spread. */
export function backoffMs(errors: number, random: () => number = Math.random): number {
  const base = FEED_BACKOFF_MS[Math.min(errors, FEED_BACKOFF_MS.length) - 1] ?? 0;
  return Math.round(base * (1 + (random() * 2 - 1) * FEED_JITTER));
}

const refusedCode = (error: unknown): FeedRefusedCode | null => {
  const code = (error as { code?: unknown } | null)?.code;
  return (FEED_REFUSED_CODES as readonly unknown[]).includes(code)
    ? (code as FeedRefusedCode)
    : null;
};

/**
 * Asks `changes.since` on its own clock: every 15 seconds while there was input in the last 2
 * minutes, else every 60, never faster than the answer's `pollSeconds`; never while the tab is
 * hidden; at once when it becomes visible or the network returns; after errors 30, 60, then 120
 * seconds ±10 %. The first poll has no cursor; each answer's cursor is used for the next.
 * Returns `stop()`.
 */
export function createFeedPoller(options: FeedPollerOptions): () => void {
  const random = options.random ?? Math.random;
  let cursor: string | null = null;
  let pollMs = 0;
  let errors = 0;
  let lastInput = Number.NEGATIVE_INFINITY;
  let lastPoll = 0;
  let inFlight = false;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** When the pending timer fires, and whether it is a back-off wait. */
  let due = Number.POSITIVE_INFINITY;
  let backingOff = false;
  let visible = focusManager.isFocused();

  const clear = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    due = Number.POSITIVE_INFINITY;
  };

  const period = (now: number): number => {
    const base = now - lastInput < FEED_INPUT_WINDOW_MS ? FEED_ACTIVE_MS : FEED_IDLE_MS;
    return Math.max(base, pollMs);
  };

  const schedule = (ms: number, backoff: boolean): void => {
    clear();
    if (stopped || !visible) return;
    backingOff = backoff;
    due = Date.now() + ms;
    timer = setTimeout(() => {
      timer = undefined;
      due = Number.POSITIVE_INFINITY;
      void poll();
    }, ms);
  };

  async function poll(): Promise<void> {
    if (stopped || inFlight || !visible) return;
    clear();
    inFlight = true;
    let answer: FeedAnswer | undefined;
    let failed = false;
    try {
      answer = await options.api.changes.since({ cursor });
    } catch (error) {
      failed = true;
      const code = refusedCode(error);
      if (code && !stopped) safely(() => options.onRefused?.(code));
    } finally {
      inFlight = false;
    }
    if (stopped) return;
    lastPoll = Date.now();
    if (failed || !answer) {
      errors += 1;
      schedule(Math.max(backoffMs(errors, random), pollMs), true);
      return;
    }
    errors = 0;
    cursor = answer.cursor;
    pollMs = Math.max(0, answer.pollSeconds * 1000);
    // Scheduled before the answer is handled, so a throwing handler cannot stop the clock.
    schedule(period(lastPoll), false);
    const got = answer;
    safely(() => options.onAnswer(got));
  }

  const onInput = (): void => {
    const now = Date.now();
    const wasIdle = now - lastInput >= FEED_INPUT_WINDOW_MS;
    lastInput = now;
    // From idle to active: a waiting idle poll comes forward to the short period.
    if (!wasIdle || backingOff || timer === undefined) return;
    const next = lastPoll + period(now);
    if (next < due) schedule(Math.max(0, next - now), false);
  };

  const unsubscribeFocus = focusManager.subscribe(() => {
    const now = focusManager.isFocused();
    if (now === visible) return;
    visible = now;
    if (visible) void poll();
    else clear();
  });
  const unsubscribeOnline = onlineManager.subscribe((online) => {
    if (online) void poll();
  });
  const target = typeof window !== 'undefined' ? window : undefined;
  for (const type of INPUT_EVENTS) {
    target?.addEventListener(type, onInput, { capture: true, passive: true });
  }

  void poll();

  return () => {
    stopped = true;
    clear();
    unsubscribeFocus();
    unsubscribeOnline();
    for (const type of INPUT_EVENTS) target?.removeEventListener(type, onInput, { capture: true });
  };
}

// ---------------------------------------------------------------------------------------------
// The feed.

export interface StartFeedOptions {
  api: FeedApi;
  client: QueryClient;
  tenantId: string;
  /** Called with both versions of every answer; `me.get` is re-read when one differs. */
  onVersions(permissionsVersion: number, configVersion: number): void;
  /** Called when a poll is refused with `NOT_FOUND`, `FORBIDDEN` or `UNAUTHENTICATED`. */
  onRefused?(code: FeedRefusedCode): void;
  /** The types whose fields show data of `typeId`; see `FeedAnswersOptions.dependentsOf`. */
  dependentsOf?(typeId: string): readonly string[];
}

/** Starts this tab's feed for `tenantId`; returns `stop()`. */
export function startFeed(options: StartFeedOptions): () => void {
  const answers = createFeedAnswers({
    client: options.client,
    tenantId: options.tenantId,
    onVersions: options.onVersions,
    ...(options.dependentsOf ? { dependentsOf: options.dependentsOf } : {}),
  });
  const stopPoller = createFeedPoller({
    api: options.api,
    onAnswer: (answer) => answers.handle(answer),
    ...(options.onRefused ? { onRefused: options.onRefused } : {}),
  });
  return () => {
    stopPoller();
    answers.stop();
  };
}
