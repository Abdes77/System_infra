// The offline queue: the changes a user made that the server has not taken yet (design 2.11,
// 4.1). This file holds the queue itself, `enqueue` and its merge rules and limits; order,
// sending and outcomes come with T21AS03.
//
// Storage first, one at a time: every operation that changes the queue runs in one promise
// chain, reads `storage.load()` at the start of its turn (another tab of the same profile may
// have written), decides on those items, makes exactly one `storage.write`, and updates the
// in-memory copy only after that write resolved. A rejected write leaves the queue as it was.
import type { Values, ValuesPatch } from '@erp/records/model';
import { applyPatch } from '../data/optimistic.ts';
import { QueueFullError, QueueRecordGoneError } from './errors.ts';
import { queueItemBytes } from './memory-storage.ts';
import {
  QUEUE_MAX_BYTES,
  QUEUE_MAX_ITEMS,
  type QueueChange,
  type QueueItem,
  type QueueState,
  type QueueStorage,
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
}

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
  let cache: QueueItem[] = sortBySeq(await storage.load());
  let chain: Promise<unknown> = Promise.resolve();

  /** Runs `op` after every earlier operation settled; one failure does not stop the next. */
  function turn<T>(op: () => Promise<T>): Promise<T> {
    const run = chain.then(op);
    chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async function enqueueTurn(change: QueueChange): Promise<QueueItem | null> {
    const loaded = sortBySeq(await storage.load());
    const plan = decide(loaded, change);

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

    let put = plan.put;
    let answer = plan.answer;
    if (plan.fresh) {
      const item: QueueItem = { seq: await storage.nextSeq(), ...plan.fresh };
      put = [...put, item];
      answer = item;
    }
    await storage.write(put, plan.remove);

    const gone = new Set(plan.remove);
    const replaced = new Set(put.map((i) => i.seq));
    cache = sortBySeq([
      ...loaded.filter((i) => !gone.has(i.seq) && !replaced.has(i.seq)),
      ...put.map((i) => structuredClone(i)),
    ]);
    return answer ? structuredClone(answer) : null;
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
        const merged = { ...latest, values: applyPatch(latest.values as Values, change.values) };
        return { put: [merged], remove: [], fresh: null, replaced: latest, answer: merged };
      }
      if (change.kind === 'update' && latest.kind === 'update') {
        const values: ValuesPatch = { ...(latest.values as ValuesPatch), ...change.values };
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

  return {
    items: () => cache.map((i) => structuredClone(i)),
    enqueue: (change) => turn(() => enqueueTurn(change)),
    reload: () =>
      turn(async () => {
        cache = sortBySeq(await storage.load());
      }),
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
  const named = new Set<string>();
  for (const value of Object.values(change.values)) {
    if (typeof value === 'string') named.add(value);
    else if (Array.isArray(value)) for (const v of value) named.add(v);
  }
  if (named.size === 0) return false;
  return loaded.some((i) => i.kind === 'create' && i.seq > latest.seq && named.has(i.recordId));
}

function sortBySeq(items: readonly QueueItem[]): QueueItem[] {
  return [...items].sort((a, b) => a.seq - b.seq);
}
