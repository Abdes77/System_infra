// Usage counting (docs/ARCHITECTURE.md section 4, item 9): the counters of one request are
// written with a `usage_add` call when the request ends, and the request answers once that write
// has ended. Nothing is kept beyond the requests: no timer, no buffer, no flush at shutdown,
// because the server may be a short-lived function. A failed write is logged and never fails the
// request.
//
// Writes of one tenant and day are coalesced (KL1, docs/DECISIONS.md T06CS11a): at most one
// `usage_add` of a writer for a tenant and day is in flight; the counters of requests that end
// meanwhile are summed into the next write, which starts as soon as the one in flight has ended,
// and each of those requests waits for that next write. So a flood of one tenant costs one round
// trip at a time on the platform pool instead of one per request, nothing waits on a timer, and
// once the requests have answered nothing is left unwritten. The lanes are general
// (`coalescedWrites`): the hourly use of an API key (`api-keys/usage.ts`) is written through them too.

import { platformApi, type UsageItem } from '@erp/db';
import { scrubError } from './adapters/scrub.ts';

/** Writes a batch of usage items; the default is `platform_api.usage_add`. */
export type UsageWriter = (batch: UsageItem[]) => Promise<void>;

export const defaultUsageWriter: UsageWriter = (batch) => platformApi().usage_add(batch);

/** The counters of one request, by metric. */
export class UsageCounters {
  private readonly values = new Map<string, number>();

  add(metric: string, value = 1): void {
    this.values.set(metric, (this.values.get(metric) ?? 0) + value);
  }

  /** The items of the request for one tenant and UTC day. */
  items(tenantId: string, at: Date): UsageItem[] {
    const day = at.toISOString().slice(0, 10);
    return [...this.values].map(([metric, value]) => ({ tenantId, day, metric, value }));
  }
}

/**
 * One `usage_add` call for the request; a failure is logged and swallowed. Answers the items it
 * wrote, or none when there was nothing to write or the write failed (so a caller adds only what
 * was stored to the quota usage of this process, `noteLocalUsage` of `limits/quota.ts`).
 */
export async function writeUsage(
  write: UsageWriter,
  tenantId: string,
  counters: UsageCounters,
  at: Date = new Date(),
): Promise<UsageItem[]> {
  const batch = counters.items(tenantId, at);
  if (batch.length === 0) return [];
  const stored = await coalesced(write, `${tenantId}|${(batch[0] as UsageItem).day}`, batch);
  return stored ? batch : [];
}

/** What one coming write of a lane holds: the sum of the items that joined it. */
export interface LaneBatch<T> {
  /** Adds an item to the write; called only before `write`. */
  add(item: T): void;
  /** Writes what was added; a throw or a rejection is a failed write. */
  write(): Promise<void>;
}

/** One coming write, and how the requests that joined it learn its end. */
interface Pending<T> {
  batch: LaneBatch<T>;
  done: Promise<boolean>;
  settle(stored: boolean): void;
}

/** One key: whether a write is in flight, and the next one. */
interface Lane<T> {
  next: Pending<T> | null;
}

/**
 * Coalesced writes, one lane per key: the function it answers writes an item at once when no write
 * of its key is in flight, else with the next write of the key, summed (`LaneBatch.add`) with what
 * else arrived meanwhile. It answers whether the write that held the item stored; a failed write
 * is logged and dropped. `open` starts an empty batch.
 */
export function coalescedWrites<T>(
  open: () => LaneBatch<T>,
): (key: string, item: T) => Promise<boolean> {
  const lanes = new Map<string, Lane<T>>();
  const pending = (item: T): Pending<T> => {
    let settle: (stored: boolean) => void = () => {};
    const done = new Promise<boolean>((resolve) => {
      settle = resolve;
    });
    const batch = open();
    batch.add(item);
    return { batch, done, settle };
  };
  return (key, item) => {
    const lane = lanes.get(key);
    if (lane) {
      if (lane.next) lane.next.batch.add(item);
      else lane.next = pending(item);
      return lane.next.done;
    }
    const first = pending(item);
    const own: Lane<T> = { next: null };
    lanes.set(key, own);
    void drive(lanes, key, own, first);
    return first.done;
  };
}

/** Writes a lane's batches one after another until none is waiting, then ends the lane. */
async function drive<T>(
  lanes: Map<string, Lane<T>>,
  key: string,
  lane: Lane<T>,
  first: Pending<T>,
): Promise<void> {
  let current: Pending<T> | null = first;
  while (current) {
    let stored = false;
    try {
      await current.batch.write();
      stored = true;
    } catch (error) {
      console.error('usage: the write failed and was dropped', scrubError(error));
    }
    current.settle(stored);
    current = lane.next;
    lane.next = null;
  }
  lanes.delete(key);
}

/** The items of one coming `usage_add`: the values of one day and metric are summed. */
function usageBatch(write: UsageWriter): LaneBatch<readonly UsageItem[]> {
  const sums = new Map<string, UsageItem>();
  return {
    add(items) {
      for (const item of items) {
        const key = `${item.day}|${item.metric}`;
        const found = sums.get(key);
        if (found) found.value += item.value;
        else sums.set(key, { ...item });
      }
    },
    write: () => write([...sums.values()]),
  };
}

type UsageLanes = (key: string, items: readonly UsageItem[]) => Promise<boolean>;

/** The lanes of each writer (a test's writer never shares one with another's). */
const lanesOf = new WeakMap<UsageWriter, UsageLanes>();

/** Writes `items` (one tenant and day, `key`) with `write`, coalesced with the others of `key`. */
function coalesced(write: UsageWriter, key: string, items: readonly UsageItem[]): Promise<boolean> {
  let lanes = lanesOf.get(write);
  if (!lanes) {
    lanes = coalescedWrites(() => usageBatch(write));
    lanesOf.set(write, lanes);
  }
  return lanes(key, items);
}

const countersOf = new WeakMap<Request, UsageCounters>();

/** The counters of the request being served; undefined outside a counted request. */
export function usageOf(request: Request): UsageCounters | undefined {
  return countersOf.get(request);
}

/** Registers the counters of a request for `usageOf`; released when the request ends. */
export function openUsage(request: Request): UsageCounters {
  const counters = new UsageCounters();
  countersOf.set(request, counters);
  return counters;
}

export function closeUsage(request: Request): void {
  countersOf.delete(request);
}
