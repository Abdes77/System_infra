// The clock rules of custom-domain safety (docs/design/part-01.md 2.7, item 1.10, decision 015),
// as pure functions of a row and a clock. The job of T01AS21 only executes what they decide:
// - a pending domain expires 7 days after it was requested;
// - an active domain is checked again when its last check is 60 minutes old (or it was never
//   checked);
// - an active domain that has failed for 48 hours without a break is deactivated;
// - a check that verifies records a success, one that does not verify records a failure, and an
//   error of the hosting adapter records nothing: the 48-hour clock neither starts nor resets.
// Every boundary is inclusive: "7 days old or more", "60 minutes old or more", "48 hours old or
// more". Times are compared as UTC instants.
import type { DueDomain } from '@erp/db';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/** A pending domain expires this long after `requestedAt`. */
export const PENDING_EXPIRY_MS = 7 * 24 * HOUR_MS;
/** An active domain is checked again when its last check is this old. */
export const CHECK_INTERVAL_MS = 60 * MINUTE_MS;
/** An active domain failing this long without a break is deactivated. */
export const FAILURE_LIMIT_MS = 48 * HOUR_MS;

/** What the job does with one custom domain now. */
export type DomainAction = 'expire' | 'deactivate' | 'check' | 'none';

/** The fields of a custom domain the rules read (a row of `platform_api.domain_due`). */
export type DomainClocks = Pick<DueDomain, 'status' | 'requestedAt' | 'checkedAt' | 'failingSince'>;

/** Whether `since` lies `span` milliseconds or more before `now`. */
const atLeast = (since: Date, span: number, now: Date): boolean =>
  now.getTime() - since.getTime() >= span;

/**
 * The action for one custom domain at `now`: `expire` (pending, requested 7 days ago or more),
 * `deactivate` (active, failing since 48 hours or more), `check` (active, last checked 60 minutes
 * ago or more, or never), else `none`. Deactivation comes before a check: a domain failing for 48
 * hours is not given another chance.
 */
export function domainAction(row: DomainClocks, now: Date): DomainAction {
  if (row.status === 'pending') {
    return atLeast(row.requestedAt, PENDING_EXPIRY_MS, now) ? 'expire' : 'none';
  }
  if (row.status !== 'active') return 'none';
  if (row.failingSince && atLeast(row.failingSince, FAILURE_LIMIT_MS, now)) return 'deactivate';
  if (!row.checkedAt || atLeast(row.checkedAt, CHECK_INTERVAL_MS, now)) return 'check';
  return 'none';
}

/** When a pending domain requested at `requestedAt` expires. */
export const pendingExpiresAt = (requestedAt: Date): Date =>
  new Date(requestedAt.getTime() + PENDING_EXPIRY_MS);

/** When an active domain failing since `failingSince` is deactivated. */
export const deactivatesAt = (failingSince: Date): Date =>
  new Date(failingSince.getTime() + FAILURE_LIMIT_MS);

/**
 * The outcome of one check at the hosting adapter: its answer, or the error it threw (the hosting
 * could not be asked).
 */
export type CheckOutcome = { verified: boolean } | { error: unknown };

/** What a check outcome records with `domain_check_record`. */
export type CheckRecord = 'success' | 'failure' | 'nothing';

/**
 * The outcome rule: verified records a success, not verified a failure, and an error of the
 * hosting adapter records nothing (the 48-hour clock neither starts nor resets).
 */
export function checkRecord(outcome: CheckOutcome): CheckRecord {
  if ('error' in outcome) return 'nothing';
  return outcome.verified === true ? 'success' : 'failure';
}

/** The `p_ok` argument of `domain_check_record` for an outcome; null: do not call it. */
export function checkRecordArgument(outcome: CheckOutcome): boolean | null {
  const record = checkRecord(outcome);
  return record === 'nothing' ? null : record === 'success';
}

/** Runs one check and turns a thrown error into the `error` outcome. */
export async function checkOutcomeOf(
  check: () => Promise<{ verified: boolean }>,
): Promise<CheckOutcome> {
  try {
    const { verified } = await check();
    return { verified };
  } catch (error) {
    return { error };
  }
}
