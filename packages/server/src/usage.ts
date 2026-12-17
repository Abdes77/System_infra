// Usage counting (docs/ARCHITECTURE.md section 4, item 9): the counters of one request are
// written with a single `usage_add` call when the request ends. Nothing is kept between
// requests: no timer, no buffer, no flush at shutdown, because the server may be a short-lived
// function. A failed write is logged and never fails the request.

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
  try {
    await write(batch);
    return batch;
  } catch (error) {
    console.error('usage: the write failed and was dropped', scrubError(error));
    return [];
  }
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
