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
// once the requests have answered nothing is left unwritten.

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

/** The summed items of one coming write, and how the requests that joined it learn its end. */
interface Pending {
  items: Map<string, UsageItem>;
  done: Promise<boolean>;
  settle(stored: boolean): void;
}

/** One tenant and day of one writer: whether a write is in flight, and the next one. */
interface Lane {
  next: Pending | null;
}

/** The lanes of each writer (a test's writer never shares one with another's). */
const lanesOf = new WeakMap<UsageWriter, Map<string, Lane>>();

function pending(): Pending {
  let settle: (stored: boolean) => void = () => {};
  const done = new Promise<boolean>((resolve) => {
    settle = resolve;
  });
  return { items: new Map(), done, settle };
}

/** Adds items to a coming write: the values of one day and metric are summed. */
function join(target: Pending, items: readonly UsageItem[]): void {
  for (const item of items) {
    const key = `${item.day}|${item.metric}`;
    const found = target.items.get(key);
    if (found) found.value += item.value;
    else target.items.set(key, { ...item });
  }
}

/**
 * Writes `items` (one tenant and day, `key`) with `write`: at once when no write of the lane is in
 * flight, else with the next write of the lane. Answers whether the write that held them stored.
 */
function coalesced(write: UsageWriter, key: string, items: readonly UsageItem[]): Promise<boolean> {
  let lanes = lanesOf.get(write);
  if (!lanes) {
    lanes = new Map();
    lanesOf.set(write, lanes);
  }
  const lane = lanes.get(key);
  if (lane) {
    lane.next ??= pending();
    join(lane.next, items);
    return lane.next.done;
  }
  const first = pending();
  join(first, items);
  const own: Lane = { next: null };
  lanes.set(key, own);
  void drive(write, lanes, key, own, first);
  return first.done;
}

/** Writes a lane's batches one after another until none is waiting, then ends the lane. */
async function drive(
  write: UsageWriter,
  lanes: Map<string, Lane>,
  key: string,
  lane: Lane,
  first: Pending,
): Promise<void> {
  let current: Pending | null = first;
  while (current) {
    let stored = false;
    try {
      await write([...current.items.values()]);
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
