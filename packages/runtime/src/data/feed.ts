// The browser's side of the change feed (docs/design/part-06.md 2.7, 4.1 "Browser", 10.2). Two
// parts that know nothing of React: the poller (`createFeedPoller`: when to ask `changes.since`,
// back-off, the cursor) and the answer handler (`createFeedAnswers`: what an answer re-reads in
// the query client). `startFeed` joins them with one poller per browser profile, tenant and user:
// the tab that holds the Web Lock polls and sends each answer to the other tabs over the
// `BroadcastChannel` of the same name (`joinTabs`). `onFeed` and `useFeedSubject` let other code
// hear every answer. Visibility and network come from TanStack Query's `focusManager` and
// `onlineManager`.

import type { TenantContract } from '@erp/api-contract';
import type { ContractRouterClient } from '@orpc/contract';
import { focusManager, onlineManager, type Query, type QueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { DATA_SOURCES_KEY } from './keys.ts';
import { whenAwake } from './live/rest.ts';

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
/**
 * The longest a tab that became hidden keeps the feed's lock while its poll in flight is
 * answered; then it gives the lock back anyway (that answer is dropped, the next holder asks again
 * from the last cursor any tab saw), so a hanging request cannot stop the visible tabs' polling.
 */
export const FEED_HANDOVER_MS = 10_000;
/** Error codes that mean the feed is no longer the caller's (key taken away, session ended). */
export const FEED_REFUSED_CODES = ['NOT_FOUND', 'FORBIDDEN', 'UNAUTHENTICATED'] as const;
export type FeedRefusedCode = (typeof FEED_REFUSED_CODES)[number];

/** The tab's visibility: TanStack Query's `focusManager` unless a test gives its own. */
export interface FeedFocus {
  isFocused(): boolean;
  subscribe(listener: (focused: boolean) => void): () => void;
}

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
export const answerNamesSubject = (
  answer: Pick<FeedAnswer, 'all' | 'reset' | 'subjects'>,
  subject: string,
): boolean => answer.all || answer.reset || answer.subjects.includes(subject);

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
  /** The tab's visibility; `focusManager` by default. */
  focus?: FeedFocus;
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
  const focus = options.focus ?? focusManager;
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
    const visible = focus.isFocused();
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

  // Everything of the tenant, but not a data source's rows: they are not the tenant's records,
  // and reading them again may cost an outside call.
  const ofTenant = (q: Query): boolean =>
    q.queryKey.length > 1 && q.queryKey[1] === tenantId && q.queryKey[0] !== DATA_SOURCES_KEY;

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

  const onVisible = focus.subscribe(() => {
    if (!focus.isFocused() || onReturn.size === 0) return;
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
  /** The cursor of the first poll; none by default. */
  cursor?: string | null;
  /** The tab's visibility; `focusManager` by default. */
  focus?: FeedFocus;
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
 * seconds ±10 %. Between the two factors of a sign-in it waits (`whenAwake`). The first poll sends
 * `options.cursor` (none by default); each answer's cursor is used for the next.
 * Returns `stop()`.
 */
export function createFeedPoller(options: FeedPollerOptions): () => void {
  const random = options.random ?? Math.random;
  const focus = options.focus ?? focusManager;
  let cursor: string | null = options.cursor ?? null;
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
  let visible = focus.isFocused();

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
      answer = await whenAwake(() => options.api.changes.since({ cursor }));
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

  const unsubscribeFocus = focus.subscribe(() => {
    const now = focus.isFocused();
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
// One poller for all tabs.

/** The part of the Web Locks API (`navigator.locks`) the feed uses. */
export interface FeedLocks {
  request(
    name: string,
    options: { signal?: AbortSignal },
    callback: (lock: unknown) => Promise<void> | undefined,
  ): Promise<unknown>;
}

/** The part of a `BroadcastChannel` the feed uses. */
export interface FeedChannel {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
  close(): void;
}

/**
 * The name of the Web Lock and the `BroadcastChannel` of the feed of `tenantId` for `userId`. The
 * design names it by tenant only; the user id keeps one user's answer (filtered for their rights)
 * from the tabs of another user of the same tenant in the same profile (docs/DECISIONS.md).
 */
export const feedTabsName = (tenantId: string, userId: string): string =>
  `erp.feed.${tenantId}.${userId}`;

const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');
const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/**
 * `value` as a well-formed answer of `changes.since`, holding only the fields of the answer; null
 * when it is not one. What goes over the channel is read through it on both ends.
 */
export function readFeedAnswer(value: unknown): FeedAnswer | null {
  if (typeof value !== 'object' || value === null) return null;
  const a = value as Record<string, unknown>;
  const { cursor, reset, all, subjects, permissionsVersion, configVersion, pollSeconds } = a;
  if (typeof cursor !== 'string' || typeof reset !== 'boolean' || typeof all !== 'boolean') {
    return null;
  }
  if (!isStrings(subjects) || !isNumber(permissionsVersion) || !isNumber(configVersion)) {
    return null;
  }
  if (!isNumber(pollSeconds) || !Array.isArray(a.types)) return null;
  const types: FeedAnswer['types'] = [];
  for (const item of a.types as unknown[]) {
    if (typeof item !== 'object' || item === null) return null;
    const { typeId, ids, partial } = item as Record<string, unknown>;
    if (typeof typeId !== 'string' || !isStrings(ids) || typeof partial !== 'boolean') return null;
    types.push({ typeId, ids: [...ids], partial });
  }
  return {
    cursor,
    reset,
    all,
    types,
    subjects: [...subjects],
    permissionsVersion,
    configVersion,
    pollSeconds,
  };
}

/** The page's lock manager, when the browser has one. */
export function pageLocks(): FeedLocks | undefined {
  const locks = (globalThis.navigator as { locks?: Partial<FeedLocks> } | undefined)?.locks;
  return typeof locks?.request === 'function' ? (locks as FeedLocks) : undefined;
}

/** A channel of `name`, when the browser has `BroadcastChannel`. */
export function pageChannel(name: string): FeedChannel | undefined {
  const Channel = (globalThis as { BroadcastChannel?: new (name: string) => FeedChannel })
    .BroadcastChannel;
  if (typeof Channel !== 'function') return undefined;
  try {
    return new Channel(name);
  } catch {
    return undefined;
  }
}

interface TabsOptions {
  tenantId: string;
  userId: string;
  locks: FeedLocks;
  channel: FeedChannel;
  api: FeedApi;
  focus: FeedFocus;
  /** Applies one answer in this tab. */
  handle(answer: FeedAnswer): void;
  /** Starts this tab's poller from `cursor`; returns `stop()`. */
  poll(api: FeedApi, cursor: string | null, onAnswer: (answer: FeedAnswer) => void): () => void;
}

const noop = (): void => {};

/**
 * One poller per profile, tenant and user: a visible tab asks for the lock and, while it holds
 * it, polls and posts each answer on the channel; every tab applies the answers it hears. A tab
 * that becomes hidden lets its poll in flight finish (its answer is posted) and then gives the
 * lock back, at the latest after `FEED_HANDOVER_MS`; `stop()` gives it back at once. The tab that
 * takes the lock next starts from the last cursor any tab saw. Returns `stop()`.
 */
function joinTabs(options: TabsOptions): () => void {
  const { tenantId, userId, locks, channel, focus } = options;
  const name = feedTabsName(tenantId, userId);
  /** The last cursor this tab saw: of its own answers and of those it heard. */
  let cursor: string | null = null;
  let stopped = false;
  /** Waiting for the lock. */
  let asking: AbortController | null = null;
  /** Holding the lock: gives it back. */
  let release: (() => void) | null = null;
  /** The lock cannot be had: this tab polls alone. */
  let alone: (() => void) | null = null;
  /** Settles once the latest poll's answer (or error) has been handled. */
  let settled: Promise<void> = Promise.resolve();
  /** The cursor this tab's latest poll was asked from. */
  let askedFrom: string | null = null;

  const wanted = (): boolean => !stopped && focus.isFocused();

  const since = ((...args: Parameters<FeedApi['changes']['since']>) => {
    askedFrom = args[0]?.cursor ?? null;
    const asked = options.api.changes.since(...args);
    // The poller handles an answer in the microtasks after it; a macrotask later it is done.
    settled = asked.then(noop, noop).then(() => new Promise<void>((r) => setTimeout(r, 0)));
    return asked;
  }) as FeedApi['changes']['since'];
  const tracked: FeedApi = { changes: { since } };

  const onAnswer = (answer: FeedAnswer): void => {
    cursor = answer.cursor;
    // `since`: the cursor the poll was asked from, so a tab that saw another one knows it missed
    // what changed in between.
    const message = { tenantId, userId, since: askedFrom, answer: readFeedAnswer(answer) };
    if (message.answer) safely(() => channel.postMessage(message));
    options.handle(answer);
  };

  channel.addEventListener('message', (event) => {
    if (stopped) return;
    const data: unknown = event.data;
    if (typeof data !== 'object' || data === null) return;
    const message = data as Record<string, unknown>;
    if (message.tenantId !== tenantId || message.userId !== userId) return;
    const from = message.since;
    if (from !== null && typeof from !== 'string') return;
    const answer = readFeedAnswer(message.answer);
    if (!answer) return;
    // Asked from another cursor than the last this tab saw (a new tab polled from none, or a
    // message was lost): what changed in between is not named, so everything is read again.
    const gap = cursor !== null && from !== cursor;
    cursor = answer.cursor;
    options.handle(gap ? { ...answer, all: true, types: [] } : answer);
  });

  const ask = (): void => {
    const controller = new AbortController();
    asking = controller;
    locks
      .request(name, { signal: controller.signal }, () => {
        if (asking === controller) asking = null;
        // Granted after the tab was hidden or stopped: given back at once.
        if (controller.signal.aborted || !wanted()) return undefined;
        return new Promise<void>((resolve) => {
          const stopPoller = options.poll(tracked, cursor, onAnswer);
          const give = (): void => {
            if (release !== give) return;
            release = null;
            stopPoller();
            resolve();
          };
          release = give;
        });
      })
      .then(
        () => {
          // Given back while visible again (hidden, then back before the release ran): ask again.
          if (!stopped && release === null && asking === null) update();
        },
        (error: unknown) => {
          if (asking === controller) asking = null;
          if (controller.signal.aborted || stopped || alone) return;
          // A lock manager that refuses (not an abort): this tab polls alone.
          console.warn('the feed lock cannot be had; this tab polls alone', error);
          alone = options.poll(tracked, cursor, onAnswer);
        },
      );
  };

  function update(): void {
    if (alone) return;
    if (wanted()) {
      if (release === null && asking === null) ask();
      return;
    }
    if (asking) {
      asking.abort();
      asking = null;
    }
    const give = release;
    if (!give) return;
    if (stopped) {
      give();
      return;
    }
    // After the poll in flight was handled and posted, at the latest after `FEED_HANDOVER_MS`.
    let cap: ReturnType<typeof setTimeout> | undefined;
    const capped = new Promise<void>((resolve) => {
      cap = setTimeout(resolve, FEED_HANDOVER_MS);
    });
    void Promise.race([settled, capped]).then(() => {
      clearTimeout(cap);
      if (!wanted()) give();
    });
  }

  const unsubscribeFocus = focus.subscribe(update);
  update();

  return () => {
    stopped = true;
    unsubscribeFocus();
    update();
    alone?.();
    alone = null;
    channel.close();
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
  /**
   * The signed-in user (`me.user.id`). With it, and with `navigator.locks` and
   * `BroadcastChannel`, one tab per profile, tenant and user polls for all; without, this tab
   * polls alone.
   */
  userId?: string;
  /** The tab's visibility; `focusManager` by default. */
  focus?: FeedFocus;
}

/**
 * Starts this tab's feed for `tenantId`; returns `stop()`. With `userId`, `navigator.locks` and
 * `BroadcastChannel` the tab that holds the lock `erp.feed.<tenant id>.<user id>` polls and the
 * others apply what it sends; else the tab polls alone.
 */
export function startFeed(options: StartFeedOptions): () => void {
  const focus = options.focus ?? focusManager;
  const answers = createFeedAnswers({
    client: options.client,
    tenantId: options.tenantId,
    onVersions: options.onVersions,
    focus,
    ...(options.dependentsOf ? { dependentsOf: options.dependentsOf } : {}),
  });
  const handle = (answer: FeedAnswer): void => answers.handle(answer);
  const poll = (
    api: FeedApi,
    cursor: string | null,
    onAnswer: (answer: FeedAnswer) => void,
  ): (() => void) =>
    createFeedPoller({
      api,
      cursor,
      focus,
      onAnswer,
      ...(options.onRefused ? { onRefused: options.onRefused } : {}),
    });
  const locks = pageLocks();
  const channel =
    options.userId !== undefined && locks
      ? pageChannel(feedTabsName(options.tenantId, options.userId))
      : undefined;
  const stopPolling =
    options.userId !== undefined && locks && channel
      ? joinTabs({
          tenantId: options.tenantId,
          userId: options.userId,
          locks,
          channel,
          api: options.api,
          focus,
          handle,
          poll,
        })
      : poll(options.api, null, handle);
  return () => {
    stopPolling();
    answers.stop();
  };
}
