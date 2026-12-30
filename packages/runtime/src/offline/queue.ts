// The offline queue: the changes a user made that the server has not taken yet (design 2.11,
// 2.12, 4.1). This file holds the queue itself: `enqueue` with its merge rules and limits
// (T21AS02), and the order, the outcomes of a send, rebasing and old items (T21AS03).
//
// Storage first, one at a time: every operation that changes the queue runs in one promise
// chain, reads `storage.load()` at the start of its turn (another tab of the same profile may
// have written), decides on those items, makes exactly one `storage.write`, and updates the
// in-memory copy only after that write resolved, then tells the `subscribe` listeners. A rejected
// write leaves the queue as it was; a refused call (a `TypeError`) writes nothing. A turn that
// needs no write, or that refuses the call, still takes what it read as its memory, so another
// tab's write is seen by the next operation of any kind (T21AS08).
//
// One profile (design 2.16, 2.17; T21AS08): the queue reads only the items of its own `tenantId`
// and `userId`. Items of another profile in the same storage are never shown, counted, sent,
// written or removed; they stay where they are for their own profile's queue.
//
// Old items (design 2.11, Q21.5) are derived, never timed: whatever is read is first passed
// through `derive`, which shows a `pending` or `held` item made more than 13 days ago as `old`
// and holds the later items of its record; a write that touches such an item stores it that way.
import type { ValuesPatch } from '@erp/records/model';
import { retryDelay, WAIT_MS } from './backoff.ts';
import { QueueFullError, QueueRecordGoneError } from './errors.ts';
import { queueItemBytes } from './memory-storage.ts';
import { type PendingView, pendingView } from './overlay.ts';
import { OFFLINE_QUEUE_TEXT } from './texts.ts';
import {
  QUEUE_MAX_BYTES,
  QUEUE_MAX_ITEMS,
  QUEUE_SEND_AFTER_DAYS,
  type QueueChange,
  type QueueItem,
  type QueueProblem,
  type QueueState,
  type QueueStorage,
  type SendOutcome,
} from './types.ts';

/** The signed-in profile whose changes the queue holds. */
export interface QueueProfile {
  tenantId: string;
  userId: string;
}

export interface OfflineQueueOptions {
  storage: QueueStorage;
  profile: QueueProfile;
  /** A fresh command id (the app passes `newId` of `@erp/db/id`). */
  newId: () => string;
  /** Epoch milliseconds (the app passes `Date.now`). */
  now: () => number;
  /** For the ±10 % of the back-off (T21AS03); defaults to `Math.random`. */
  random?: () => number;
}

export interface OfflineQueue {
  /** The items as last read or written, in `seq` order (copies). */
  items(): readonly QueueItem[];
  /**
   * Adds a change, merged into the record's unsent command where design 2.11 says so. Answers
   * the item that now carries the change, or `null` when a remove cancelled an unsent create.
   * Throws `QueueFullError`, `QueueRecordGoneError`, or `TypeError` for a create of an id the
   * queue already holds; nothing is written then.
   */
  enqueue(change: QueueChange): Promise<QueueItem | null>;
  /** Reads the storage again (after another tab wrote); writes nothing. */
  reload(): Promise<void>;
  /**
   * The item to send now: the lowest `seq` that is `pending`, not after another command, not in
   * back-off, not old and not waiting for a queued create it references. `ignoreBackoff` (the
   * connection just returned) also takes an item in the back-off of a `retry`, never one waiting
   * after a `wait`. Reads memory only; writes nothing.
   */
  next(now: number, opts?: { ignoreBackoff?: boolean }): QueueItem | null;
  /** Marks a `pending` item `sending`; answers it as stored (send exactly that), or `null`. */
  markSending(seq: number): Promise<QueueItem | null>;
  /** Applies what a send came to (design 2.12): removes, backs off, or keeps it for the user. */
  settle(seq: number, outcome: SendOutcome): Promise<void>;
  /**
   * Turns a `conflict` into a new command with the fields kept as `mine`; answers it, or `null`
   * when nothing is left to send and the item was discarded. `TypeError` for another item.
   */
  resolveConflict(
    seq: number,
    keep: Readonly<Record<string, 'mine' | 'theirs'>>,
  ): Promise<QueueItem | null>;
  /** Removes an item; `TypeError` while it is `sending`. */
  discard(seq: number): Promise<void>;
  /**
   * Sends a `refused` or `old` item again (attempts kept), or a `pending` one that waits for a
   * sign-in (problem `SIGNIN_REQUIRED`); answers it. `TypeError` for any other item.
   */
  retry(seq: number): Promise<QueueItem>;
  /** `attention`: items in `conflict`, `refused` or `old`; `waiting`: every other item. */
  counts(): { waiting: number; attention: number };
  /** The pending changes of `items()`, every state included (design 2.13, Q21.9). */
  pending(): PendingView;
  /** Called once after every change of `items()`; answers the function that stops it. */
  subscribe(listener: () => void): () => void;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const DEPENDS_ON_REFUSED = 'depends_on_refused';

/** States after which a later change of the record waits as `held` (design 2.11). */
const HOLDING: ReadonlySet<QueueState> = new Set(['conflict', 'refused', 'old']);

/** One decided write: what to put, what to remove, and what `enqueue` answers. */
interface Plan {
  put: QueueItem[];
  remove: number[];
  /** The item before it is numbered, when the plan adds one (its `seq` comes last). */
  fresh: Omit<QueueItem, 'seq'> | null;
  /** The item a merge replaces. */
  replaced: QueueItem | null;
  answer: QueueItem | null;
}

export async function createOfflineQueue(options: OfflineQueueOptions): Promise<OfflineQueue> {
  const { storage, profile, newId, now } = options;
  const random = options.random ?? Math.random;
  const listeners = new Set<() => void>();
  const { tenantId, userId } = profile;
  let cache: QueueItem[] = await restart();
  let chain: Promise<unknown> = Promise.resolve();

  /**
   * The first load after a start: a `sending` item was cut off mid-send. It may have been
   * applied, so it counts an attempt (no later change merges into it); its command id makes the
   * resend safe. One write for all of them; `reload()` never does this (another tab's send).
   */
  async function restart(): Promise<QueueItem[]> {
    const loaded = await read();
    const put = loaded
      .filter((i) => i.state === 'sending')
      .map((i): QueueItem => ({ ...i, state: 'pending', attempts: i.attempts + 1 }));
    if (put.length === 0) return loaded;
    await storage.write(put, []);
    return replaceIn(loaded, put, []);
  }

  /** Runs `op` after every earlier operation settled; one failure does not stop the next. */
  function turn<T>(op: () => Promise<T>): Promise<T> {
    const run = chain.then(op);
    chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  /** The storage as it is now: this profile's items only, in `seq` order. */
  async function read(): Promise<QueueItem[]> {
    const stored = await storage.load();
    return sortBySeq(stored.filter((i) => i.tenantId === tenantId && i.userId === userId));
  }

  /** The storage as it is now, with old items derived. */
  async function load(): Promise<QueueItem[]> {
    return derive(await read(), now());
  }

  /**
   * A turn that wrote nothing takes what it read as its memory (another tab may have written);
   * the listeners hear of it only when `items()` changes.
   */
  function adopt(loaded: QueueItem[]): void {
    const before = JSON.stringify(derive(cache, now()));
    cache = loaded;
    if (JSON.stringify(derive(cache, now())) !== before) notify();
  }

  /** The one write of a turn; memory and listeners only after it resolved. */
  async function commit(loaded: readonly QueueItem[], put: QueueItem[], remove: number[]) {
    await storage.write(put, remove);
    cache = replaceIn(loaded, put, remove);
    notify();
  }

  /**
   * Writes the items of `after` that differ from `loaded` and removes those it lacks; with
   * nothing to write, adopts `loaded`.
   */
  async function commitDiff(loaded: QueueItem[], after: readonly QueueItem[]) {
    const before = new Map(loaded.map((i) => [i.seq, i]));
    const kept = new Set(after.map((i) => i.seq));
    const put = after.filter((i) => {
      const was = before.get(i.seq);
      return !was || JSON.stringify(was) !== JSON.stringify(i);
    });
    const remove = loaded.filter((i) => !kept.has(i.seq)).map((i) => i.seq);
    if (put.length === 0 && remove.length === 0) {
      adopt(loaded);
      return;
    }
    await commit(loaded, put, remove);
  }

  function notify(): void {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
        // A listener's own failure is its own: the queue changed and the others still hear it.
      }
    }
  }

  /** Runs `change` on the items as just read; writes what it changed, in one write. */
  function mutate<T>(
    change: (loaded: QueueItem[], at: number) => { items: QueueItem[]; answer: T },
  ) {
    return turn(async () => {
      const loaded = await load();
      let decided: { items: QueueItem[]; answer: T };
      try {
        decided = change(
          loaded.map((i) => structuredClone(i)),
          now(),
        );
      } catch (error) {
        // A refused call writes nothing, but memory still follows what it read (T21AS08 review).
        adopt(loaded);
        throw error;
      }
      await commitDiff(loaded, normalize(decided.items));
      return decided.answer;
    });
  }

  async function enqueueTurn(change: QueueChange): Promise<QueueItem | null> {
    const loaded = await load();
    let plan: Plan;
    try {
      plan = decide(loaded, change);
      await checkLimits(loaded, plan);
    } catch (error) {
      // Refused (`TypeError`, `QueueRecordGoneError`, `QueueFullError`): nothing is written, but
      // memory follows what it read, as after a turn that needs no write (T21AS08 review).
      adopt(loaded);
      throw error;
    }

    let put = plan.put;
    let answer = plan.answer;
    if (plan.fresh) {
      const item: QueueItem = { seq: await storage.nextSeq(), ...plan.fresh };
      put = [...put, item];
      answer = item;
    }
    await commit(loaded, put, plan.remove);
    return answer ? structuredClone(answer) : null;
  }

  /** Throws `QueueFullError` when the plan would pass the item or the byte limit (design 2.11). */
  async function checkLimits(loaded: readonly QueueItem[], plan: Plan): Promise<void> {
    if (plan.fresh) {
      if (loaded.length >= QUEUE_MAX_ITEMS) throw new QueueFullError(loaded.length);
    }
    if (plan.fresh || plan.put.length > 0) {
      // The new item's `seq` is not known yet: it is measured with the longest one possible, so
      // the check never lets a write through that the real number would push over the limit.
      const added =
        plan.put.reduce((sum, i) => sum + queueItemBytes(i), 0) +
        (plan.fresh ? queueItemBytes({ ...plan.fresh, seq: Number.MAX_SAFE_INTEGER }) : 0);
      const removed = plan.replaced ? queueItemBytes(plan.replaced) : 0;
      if ((await storage.bytes()) - removed + added > QUEUE_MAX_BYTES) {
        throw new QueueFullError(loaded.length);
      }
    }
  }

  /** What the change does to the queue as it was just read (design 2.11). */
  function decide(loaded: readonly QueueItem[], change: QueueChange): Plan {
    const own = loaded.filter((i) => i.typeId === change.typeId && i.recordId === change.recordId);
    const latest = own.length > 0 ? own[own.length - 1] : undefined;

    if (change.kind === 'create' && latest) {
      throw new TypeError(
        `create of ${change.typeId}/${change.recordId}: the queue already holds this record`,
      );
    }
    if (latest?.kind === 'remove') throw new QueueRecordGoneError();

    if (latest && mergeable(latest) && !pointsForward(loaded, latest, change)) {
      if (change.kind === 'update' && latest.kind === 'create') {
        // A cleared field stays in the create as `null`: a create that does not name a field gets
        // the store's default for it, so leaving it out would bring back what the user emptied.
        const merged = { ...latest, values: { ...latest.values, ...change.values } };
        return { put: [merged], remove: [], fresh: null, replaced: latest, answer: merged };
      }
      if (change.kind === 'update' && latest.kind === 'update') {
        const values: ValuesPatch = { ...latest.values, ...change.values };
        const merged = { ...latest, values };
        return { put: [merged], remove: [], fresh: null, replaced: latest, answer: merged };
      }
      if (change.kind === 'remove' && latest.kind === 'update') {
        const merged: QueueItem = { ...latest, kind: 'remove', values: null };
        return { put: [merged], remove: [], fresh: null, replaced: latest, answer: merged };
      }
      if (change.kind === 'remove' && latest.kind === 'create') {
        return { put: [], remove: [latest.seq], fresh: null, replaced: latest, answer: null };
      }
    }

    const fresh: Omit<QueueItem, 'seq'> = {
      commandId: newId(),
      kind: change.kind,
      typeId: change.typeId,
      recordId: change.recordId,
      base: change.kind === 'create' ? null : change.base,
      after: latest ? latest.seq : null,
      values: change.kind === 'remove' ? null : { ...change.values },
      madeAt: new Date(now()).toISOString(),
      tenantId: profile.tenantId,
      userId: profile.userId,
      state: latest && HOLDING.has(latest.state) ? 'held' : 'pending',
      attempts: 0,
      nextAttemptAt: null,
      problem: null,
    };
    return { put: [], remove: [], fresh, replaced: null, answer: null };
  }

  function markSendingTurn(seq: number) {
    return turn(async () => {
      const loaded = await load();
      const item = loaded.find((i) => i.seq === seq);
      if (item?.state !== 'pending') {
        // Another tab sent, settled or removed it: memory follows, so `next` moves on.
        adopt(loaded);
        return null;
      }
      const sending: QueueItem = { ...item, state: 'sending' };
      await commit(loaded, [sending], []);
      return structuredClone(sending);
    });
  }

  /** What a send came to (design 2.12). Only a `sending` or `pending` item takes an outcome. */
  function settleIn(items: QueueItem[], seq: number, outcome: SendOutcome, at: number) {
    const item = items.find((i) => i.seq === seq);
    if (!item || (item.state !== 'sending' && item.state !== 'pending')) return items;
    const at$ = (ms: number) => new Date(at + ms).toISOString();
    switch (outcome.kind) {
      case 'applied':
        return applied(items, item, outcome.row?.version ?? null);
      case 'retry': {
        const attempts = item.attempts + 1;
        return replaceOne(items, {
          ...item,
          state: 'pending',
          attempts,
          nextAttemptAt: at$(retryDelay(attempts, random)),
          problem: null,
        });
      }
      case 'wait':
        return replaceOne(items, {
          ...item,
          state: 'pending',
          nextAttemptAt: at$(WAIT_MS),
          problem: structuredClone(outcome.problem),
        });
      case 'conflict':
      case 'refused':
        return needsAttention(items, item, outcome.kind, outcome.problem);
      case 'verify':
        return replaceOne(items, {
          ...item,
          state: 'pending',
          attempts: item.attempts + 1,
          nextAttemptAt: null,
        });
      case 'auth':
        return replaceOne(items, {
          ...item,
          state: 'pending',
          nextAttemptAt: null,
          // A send refused for the sign-in says so on the item, for whoever shows the queue.
          ...(outcome.problem ? { problem: structuredClone(outcome.problem) } : {}),
        });
      case 'refresh':
        return replaceOne(items, { ...item, state: 'pending', nextAttemptAt: null });
    }
  }

  function resolveIn(
    items: QueueItem[],
    seq: number,
    keep: Readonly<Record<string, 'mine' | 'theirs'>>,
    at: number,
  ): { items: QueueItem[]; answer: QueueItem | null } {
    const item = items.find((i) => i.seq === seq);
    const current = item?.problem?.current;
    if (item?.state !== 'conflict' || !current) {
      throw new TypeError(
        `queue item ${seq}: only a conflict with the current row can be resolved`,
      );
    }
    let values: ValuesPatch | null;
    if (item.kind === 'remove') {
      values = null;
      if (!Object.values(keep).includes('mine'))
        return { items: discarded(items, item), answer: null };
    } else if (item.kind === 'update') {
      const named = item.problem?.fields;
      const kept: ValuesPatch = {};
      for (const [field, value] of Object.entries(item.values as ValuesPatch)) {
        const choice = keep[field] ?? (named && !named.includes(field) ? 'mine' : 'theirs');
        if (choice === 'mine') kept[field] = value;
      }
      if (Object.keys(kept).length === 0) return { items: discarded(items, item), answer: null };
      values = kept;
    } else {
      throw new TypeError(`queue item ${seq}: a create has no conflict to resolve`);
    }
    const resolved: QueueItem = {
      ...item,
      commandId: newId(),
      base: current.version,
      values,
      madeAt: new Date(at).toISOString(),
      state: 'pending',
      attempts: 0,
      nextAttemptAt: null,
      problem: null,
    };
    return { items: replaceOne(items, resolved), answer: resolved };
  }

  function retryIn(items: QueueItem[], seq: number, at: number) {
    const item = items.find((i) => i.seq === seq);
    // "Send again" also for a change that waits for a sign-in: nothing of it changes but that.
    if (item?.state === 'pending' && item.problem?.code === 'SIGNIN_REQUIRED') {
      const again: QueueItem = { ...item, nextAttemptAt: null, problem: null };
      return { items: replaceOne(items, again), answer: again };
    }
    if (!item || (item.state !== 'refused' && item.state !== 'old')) {
      throw new TypeError(`queue item ${seq}: only a refused or old item can be sent again`);
    }
    // A refused write left no claim, so its command id is free again (design 2.12); an old one
    // may have landed and been forgotten by the server, so it is a new command, made now. Both
    // keep `attempts`: an earlier send of the item without an answer (under this command id or
    // an earlier one) may have landed, so no later change may merge into it (T21AS07). An old
    // item that still names a refused or discarded create stays held for it (T21AS07).
    const dependent = item.state === 'old' && item.problem?.waitReason === DEPENDS_ON_REFUSED;
    const again: QueueItem =
      item.state === 'refused'
        ? { ...item, state: 'pending', nextAttemptAt: null, problem: null }
        : {
            ...item,
            commandId: newId(),
            madeAt: new Date(at).toISOString(),
            state: dependent ? 'held' : 'pending',
            nextAttemptAt: null,
            problem: dependent ? dependsProblem() : null,
          };
    let next = replaceOne(items, again);
    if (item.kind === 'create') next = releaseDependants(next, again);
    return { items: next, answer: again };
  }

  function discardIn(items: QueueItem[], seq: number) {
    const item = items.find((i) => i.seq === seq);
    if (!item) return items;
    if (item.state === 'sending') {
      throw new TypeError(`queue item ${seq} is being sent and cannot be discarded`);
    }
    return discarded(items, item);
  }

  return {
    items: () => derive(cache, now()).map((i) => structuredClone(i)),
    enqueue: (change) => turn(() => enqueueTurn(change)),
    reload: () =>
      turn(async () => {
        adopt(await read());
      }),
    next: (at, opts) => {
      const items = derive(cache, at);
      const found = items.find((i) => sendable(items, i, at, opts?.ignoreBackoff === true));
      return found ? structuredClone(found) : null;
    },
    markSending: markSendingTurn,
    settle: (seq, outcome) =>
      mutate((items, at) => ({ items: settleIn(items, seq, outcome, at), answer: undefined })),
    resolveConflict: (seq, keep) => mutate((items, at) => resolveIn(items, seq, keep, at)),
    discard: (seq) => mutate((items) => ({ items: discardIn(items, seq), answer: undefined })),
    retry: (seq) => mutate((items, at) => retryIn(items, seq, at)),
    counts: () => {
      let attention = 0;
      const items = derive(cache, now());
      for (const i of items) if (HOLDING.has(i.state)) attention += 1;
      return { waiting: items.length - attention, attention };
    },
    pending: () => pendingView(derive(cache, now())),
    subscribe: (listener) => {
      const own = () => listener();
      listeners.add(own);
      return () => {
        listeners.delete(own);
      };
    },
  };
}

/**
 * A command takes a later change only while it has never been tried: one whose earlier send
 * ended without an answer may already be applied, and a resend of its command id is answered
 * from the server's memory, so a change merged into it would be lost (DECISIONS, T21AS02).
 */
function mergeable(item: QueueItem): boolean {
  return (item.state === 'pending' || item.state === 'held') && item.attempts === 0;
}

/**
 * True when the change's values name the record id of a queued create that comes after the
 * record's latest command: merged, it would be sent before the create it references.
 */
function pointsForward(
  loaded: readonly QueueItem[],
  latest: QueueItem,
  change: QueueChange,
): boolean {
  if (change.kind === 'remove') return false;
  const named = namedIds(change.values);
  if (named.size === 0) return false;
  return loaded.some((i) => i.kind === 'create' && i.seq > latest.seq && named.has(i.recordId));
}

function sortBySeq(items: readonly QueueItem[]): QueueItem[] {
  return [...items].sort((a, b) => a.seq - b.seq);
}

// ---------------------------------------------------------------------------------------------
// Order and transitions. Each takes the items of one turn (copies, in `seq` order) and answers
// the items after the change; `mutate` writes the difference.

/**
 * True when `item` may be sent at `at` (design 2.11, Q21.4): pending, first of its record, out
 * of back-off, and no queued create it names comes before it.
 */
function sendable(
  items: readonly QueueItem[],
  item: QueueItem,
  at: number,
  ignoreBackoff: boolean,
): boolean {
  if (item.state !== 'pending' || item.after !== null) return false;
  if (item.nextAttemptAt !== null && Date.parse(item.nextAttemptAt) > at) {
    // The back-off of a `retry` ends when the connection returns; the pause of a `wait` does not.
    if (!(ignoreBackoff && item.problem === null)) return false;
  }
  return !waitsForReference(items, item);
}

/** A create or update whose values name the record of an earlier queued (so unsent) create. */
function waitsForReference(items: readonly QueueItem[], item: QueueItem): boolean {
  if (item.kind === 'remove' || !item.values) return false;
  const named = namedIds(item.values);
  if (named.size === 0) return false;
  return items.some((i) => i.seq < item.seq && i.kind === 'create' && named.has(i.recordId));
}

/**
 * An applied item leaves; the items queued after it are sent next, with a base that is safe
 * (Q21.4, records.md §6.9, §6.14). After a create the later change was made on the created row,
 * version 1. After an update or remove the answered version is taken only when it is the
 * applied base plus one (nobody else wrote in between) and the later item was made on that same
 * base: a base the applied command took from a resolved conflict (`current.version`) jumps over
 * a colleague's writes the later item never saw, so it must not move. Otherwise (a colleague
 * wrote, a repeated command answered the row as it is now, or the later item was made on another
 * version) the later item keeps the base the user saw, so the server compares it with what
 * changed since and shows any clash. Every later item of the record made on that same base moves
 * with it (after a create: every one made on the unsent row), so a chain of the user's own
 * commands does not clash with its own earlier writes.
 */
function applied(items: QueueItem[], item: QueueItem, version: number | null): QueueItem[] {
  const ours =
    item.kind !== 'create' && version !== null && item.base !== null && version === item.base + 1;
  return items
    .filter((i) => i.seq !== item.seq)
    .map((i) => {
      if (!sameRecord(i, item) || i.seq < item.seq) return i;
      let base = i.base;
      if (item.kind === 'create') {
        // Made on the row before it existed: version 1 once it does.
        if (i.after === item.seq || i.base === null || i.base < 1) base = 1;
      } else if (ours && i.base === item.base) {
        base = version;
      }
      if (i.after !== item.seq) return base === i.base ? i : { ...i, base };
      return { ...i, after: null, base, state: unheld(i) };
    });
}

/** `conflict` or `refused`: the item waits for the user, and so does what depends on it. */
function needsAttention(
  items: QueueItem[],
  item: QueueItem,
  state: 'conflict' | 'refused',
  problem: QueueProblem,
): QueueItem[] {
  const stopped: QueueItem = {
    ...item,
    state,
    nextAttemptAt: null,
    problem: structuredClone(problem),
  };
  let next = replaceOne(items, stopped).map((i) =>
    i.after === item.seq && i.state === 'pending' ? { ...i, state: 'held' as const } : i,
  );
  if (state === 'refused' && item.kind === 'create') next = holdDependants(next, item);
  return next;
}

/**
 * Removes `item`. A create takes the later items of its record with it (the record never
 * existed) and holds what names it; any other item hands its base (`takenBase`) and `after` to
 * the items queued after it.
 */
function discarded(items: QueueItem[], item: QueueItem): QueueItem[] {
  if (item.kind === 'create') {
    const rest = items.filter((i) => !(sameRecord(i, item) && i.seq >= item.seq));
    return holdDependants(rest, item);
  }
  return items
    .filter((i) => i.seq !== item.seq)
    .map((i) =>
      i.after === item.seq
        ? { ...i, base: takenBase(item.base, i.base), after: item.after, state: unheld(i) }
        : i,
    );
}

/**
 * The base a later item takes from the discarded one (design 2.11): the discarded base, unless
 * the later item was made on an older version. A discarded base can come from a resolved conflict
 * (`current.version`), past a colleague's writes the later item never saw; taking it would hide
 * that clash (records.md §6.9), so the older base is kept.
 */
function takenBase(discardedBase: number | null, own: number | null): number | null {
  if (discardedBase === null || own === null) return discardedBase;
  return Math.min(discardedBase, own);
}

/**
 * Every unsent item that names the refused or discarded `create` is held with that reason; an old
 * one too, so the reason survives its age (`derive` keeps it) and "send again" keeps it held
 * (T21AS07: an old item that named a discarded create was otherwise sent naming a record that
 * will never exist).
 */
function holdDependants(items: QueueItem[], create: QueueItem): QueueItem[] {
  return items.map((i) => {
    if (i.seq <= create.seq || !UNSENT.has(i.state)) return i;
    if (i.kind === 'remove' || !i.values || !namedIds(i.values).has(create.recordId)) return i;
    return { ...i, state: 'held', problem: dependsProblem() };
  });
}

/** States of an item that waits to be sent (or sent again) as it is. */
const UNSENT: ReadonlySet<QueueState> = new Set(['pending', 'held', 'old']);

function dependsProblem(): QueueProblem {
  return {
    code: 'DEPENDS_ON_REFUSED',
    message: OFFLINE_QUEUE_TEXT.dependsOnRefused,
    waitReason: DEPENDS_ON_REFUSED,
  };
}

/**
 * A create sent again: the items held because they name it wait as usual again, unless they
 * also name another create that is still refused. An old one loses the reason (it is `old` again
 * when read, and "send again" then lets it wait for the create as usual).
 */
function releaseDependants(items: QueueItem[], create: QueueItem): QueueItem[] {
  const refused = new Set(
    items.filter((i) => i.kind === 'create' && i.state === 'refused').map((i) => i.recordId),
  );
  return items.map((i) => {
    if (i.state !== 'held' && i.state !== 'old') return i;
    if (i.problem?.waitReason !== DEPENDS_ON_REFUSED || !i.values) return i;
    const named = namedIds(i.values);
    if (!named.has(create.recordId) || [...named].some((id) => refused.has(id))) return i;
    return { ...i, state: 'pending', problem: null };
  });
}

/** The state of a later item once the command it waited behind is gone or back in line. */
function unheld(item: QueueItem): QueueState {
  if (item.state !== 'held') return item.state;
  return item.problem?.waitReason === DEPENDS_ON_REFUSED ? 'held' : 'pending';
}

/**
 * T21AS02's rule over the whole queue after a change: a later item of a record whose earlier
 * command is in `conflict`, `refused` or `old` is `held`; once none is, it is `pending` again
 * (an item held for a refused reference stays held until that create is sent again).
 */
function normalize(items: QueueItem[]): QueueItem[] {
  const holding = new Set<string>();
  return items.map((i) => {
    let next = i;
    if (i.state === 'held' && !holding.has(recordKey(i)) && unheld(i) === 'pending') {
      next = { ...i, state: 'pending' };
    } else if (i.state === 'pending' && holding.has(recordKey(i))) {
      next = { ...i, state: 'held' };
    }
    if (HOLDING.has(next.state)) holding.add(recordKey(next));
    return next;
  });
}

/**
 * The items as they stand at `at` (Q21.5, design 2.11): a `pending` or `held` item made more
 * than `QUEUE_SEND_AFTER_DAYS` days before is `old` (the server forgets command ids after 14
 * days; one held for a refused or discarded create keeps that `waitReason`), and a `pending`
 * item behind a command of its record in `conflict`, `refused` or `old` is `held`. Pure: answers
 * new objects for the items it changes.
 */
function derive(items: readonly QueueItem[], at: number): QueueItem[] {
  const limit = at - QUEUE_SEND_AFTER_DAYS * DAY_MS;
  const holding = new Set<string>();
  return items.map((i) => {
    let next = i;
    if ((i.state === 'pending' || i.state === 'held') && Date.parse(i.madeAt) < limit) {
      // An item held for a refused or discarded create keeps that reason when it turns old.
      const waitReason = i.problem?.waitReason === DEPENDS_ON_REFUSED ? DEPENDS_ON_REFUSED : null;
      const problem: QueueProblem = { code: 'OLD', message: OFFLINE_QUEUE_TEXT.old };
      if (waitReason) problem.waitReason = waitReason;
      next = { ...i, state: 'old', problem };
    } else if (i.state === 'pending' && holding.has(recordKey(i))) {
      next = { ...i, state: 'held' };
    }
    if (HOLDING.has(next.state)) holding.add(recordKey(next));
    return next;
  });
}

function replaceOne(items: readonly QueueItem[], item: QueueItem): QueueItem[] {
  return items.map((i) => (i.seq === item.seq ? item : i));
}

function replaceIn(loaded: readonly QueueItem[], put: readonly QueueItem[], remove: number[]) {
  const gone = new Set(remove);
  const replaced = new Set(put.map((i) => i.seq));
  return sortBySeq([
    ...loaded.filter((i) => !gone.has(i.seq) && !replaced.has(i.seq)),
    ...put.map((i) => structuredClone(i)),
  ]);
}

function sameRecord(a: QueueItem, b: QueueItem): boolean {
  return a.typeId === b.typeId && a.recordId === b.recordId;
}

function recordKey(item: QueueItem): string {
  return `${item.typeId}\u0000${item.recordId}`;
}

/** The ids a value set names: string values and the strings of list values. */
function namedIds(values: ValuesPatch): Set<string> {
  const named = new Set<string>();
  for (const value of Object.values(values)) {
    if (typeof value === 'string') named.add(value);
    else if (Array.isArray(value)) for (const v of value) named.add(v);
  }
  return named;
}
