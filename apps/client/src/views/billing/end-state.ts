// What `billing.status` says of the end of a subscription (TUI26), read in one place for `/billing`
// and the shell's banner. Every day comes from the server: nothing is counted here.
import type { api } from '../../api';

export type BillingStatus = Awaited<ReturnType<typeof api.billing.status>>;

/**
 * `shut`: the subscription ended and access with it. `open`: it is over and the workspace is open
 * until `endsAt`. `over`: it is over and no last day is known. `null`: none of these, so what is
 * said of a locked or overdue workspace holds.
 */
export type Ended = 'shut' | 'open' | 'over' | null;

export function endedOf(status: BillingStatus): Ended {
  if (status.endedAt && status.locked) return 'shut';
  // A debt that shuts or restricts the workspace is said as a debt.
  if (status.locked || status.stage === 'restricted') return null;
  if (status.endsAt && status.subscribed === false) return 'open';
  return status.endedDayUnknown ? 'over' : null;
}

/** Cancelled and still running: it can be taken back. */
export const cancelledOf = (status: BillingStatus): boolean =>
  status.endsAt !== undefined && status.subscribed !== false;

/** A subscription that runs on and whose last day, if cancelled now, the server named. */
export const endableOf = (status: BillingStatus): boolean =>
  status.cancelEndsAt !== undefined &&
  status.endsAt === undefined &&
  status.subscribed !== false &&
  endedOf(status) === null;
