// The non-payment clock (docs/ARCHITECTURE.md section 12, docs/design/part-01.md 2.5): when a
// workspace with an overdue payment becomes read-only and when it shuts, and how the request path
// learns at once that a payment changed.
import type { BillingStage, TenantRuntime } from '@erp/db';

/**
 * Days a payment may be overdue before the workspace becomes read-only (the old lock), when the
 * tenant has no override.
 */
export const DEFAULT_GRACE_DAYS = 14;
/** Days a payment may be overdue before the workspace shuts, when the tenant has no override. */
export const DEFAULT_SHUT_DAYS = 30;
export const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * When the workspace locks: the tenant's `grace_until` when staff set one, else `graceDays` (the
 * default grace period unless the caller passes the tenant's `grace_days` override) after
 * `past_due_since`. `null` while nothing is overdue. (`tenant_runtime` does the real comparison
 * and answers `locked`; it carries no `grace_days`, so the callers of the client server leave
 * `graceDays` out and get the default date; the staff `overrides.get` passes the override.)
 */
export function lockAtOf(
  runtime: Pick<TenantRuntime, 'pastDueSince' | 'graceUntil'>,
  graceDays: number = DEFAULT_GRACE_DAYS,
): Date | null {
  if (!runtime.pastDueSince) return null;
  return runtime.graceUntil ?? new Date(runtime.pastDueSince.getTime() + graceDays * DAY_MS);
}

/** What decides the stage: the start of the overdue payment and the tenant's overrides. */
export interface StageInput {
  pastDueSince: Date | null;
  graceUntil?: Date | null;
  /** Default `DEFAULT_GRACE_DAYS`. */
  graceDays?: number | null;
  shutUntil?: Date | null;
  /** Default `DEFAULT_SHUT_DAYS`. */
  shutDays?: number | null;
}

/**
 * The stage and its two dates, the formula of `platform_api.billing_stage` (migration 0103):
 * `restrictedAt = graceUntil ?? pastDueSince + graceDays`, `shutAt = shutUntil ?? restrictedAt +
 * max(shutDays - graceDays, 0)` days; `ok` without `pastDueSince`, `past_due` before
 * `restrictedAt`, `restricted` before `shutAt`, then `shut`. The request path takes the stage from
 * the function; this is for callers that hold the overrides themselves (the staff API, tests).
 */
export function stageOf(input: StageInput, now: Date = new Date()): BillingStage {
  if (!input.pastDueSince) return { stage: 'ok', restrictedAt: null, shutAt: null };
  const graceDays = input.graceDays ?? DEFAULT_GRACE_DAYS;
  const shutDays = input.shutDays ?? DEFAULT_SHUT_DAYS;
  const restrictedAt =
    input.graceUntil ?? new Date(input.pastDueSince.getTime() + graceDays * DAY_MS);
  const shutAt =
    input.shutUntil ??
    new Date(restrictedAt.getTime() + Math.max(shutDays - graceDays, 0) * DAY_MS);
  const t = now.getTime();
  const stage =
    t < restrictedAt.getTime() ? 'past_due' : t < shutAt.getTime() ? 'restricted' : 'shut';
  return { stage, restrictedAt, shutAt };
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
