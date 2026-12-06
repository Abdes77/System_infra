// The non-payment clock (docs/ARCHITECTURE.md section 12): when a workspace with an overdue
// payment locks, and how the request path learns at once that a payment changed.
import type { TenantRuntime } from '@erp/db';

/** Days a payment may be overdue before the workspace locks, when the tenant has no override. */
export const DEFAULT_GRACE_DAYS = 14;
export const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * When the workspace locks: the tenant's `grace_until` when staff set one, else the default
 * grace period after `past_due_since`. `null` while nothing is overdue. (`tenant_runtime` does
 * the real comparison and answers `locked`; a staff `grace_days` override moves that lock but is
 * not part of the runtime row, so this date is the default one then.)
 */
export function lockAtOf(runtime: Pick<TenantRuntime, 'pastDueSince' | 'graceUntil'>): Date | null {
  if (!runtime.pastDueSince) return null;
  return (
    runtime.graceUntil ?? new Date(runtime.pastDueSince.getTime() + DEFAULT_GRACE_DAYS * DAY_MS)
  );
}

/** Whole days left until `lockAt`, rounded up and never below 0. */
export function daysLeft(lockAt: Date, now: Date = new Date()): number {
  return Math.max(0, Math.ceil((lockAt.getTime() - now.getTime()) / DAY_MS));
}

let changes = 0;

/** Counts the payment changes this process has applied; see `billingChanges`. */
export function noteBillingChange(): void {
  changes += 1;
}

/**
 * A number that grows whenever a payment event changed a tenant's non-payment clock or its
 * subscription (the seat limit) in this process. The request path drops its cached tenant state
 * when it grows, so paying restores access, and bought seats count, at once instead of after the
 * cache's 30 s.
 */
export function billingChanges(): number {
  return changes;
}
