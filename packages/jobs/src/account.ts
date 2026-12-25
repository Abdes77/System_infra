// An account that does not pay: the one rule for every tenant job (docs/REQUIREMENTS.md, "Non-payment
// in stages"; design part 49, 4.6; review I, autobuild/reviews/chain-f/I-unpaid-accounts.md).
//
// The request path refuses by stage (`middleware/stage.ts`); a job has no request, so the runner
// and the schedules ask here. An account is open when its status is `active` and its billing stage
// is neither `restricted` (read-only: unpaid after the grace, or a trial that ended) nor `shut`.
// For an account that is not open a job does what its `account` says:
//
// - `waits` (the default of a job that names nothing): it writes nothing, sends nothing and ends
//   nothing. A schedule passes the tenant by; a job from an event or the queue comes again after
//   `ACCOUNT_WAIT_SECONDS`, neither done nor failed, and takes up its work once the account is
//   open again.
// - `drops`: as `waits` for a schedule; a job from an event is recorded done without running, as
//   for a missing feature. For work that is worth nothing later (an answer to an old message, an
//   instant e-mail), so that nothing waits in the queue for years.
// - `records`: it goes on in every stage. For what already happened outside or must stay true
//   while nobody can sign in: billing and security mail, messages of the company's customers
//   received and stored, derived values, retention by date; and for a job whose own handler asks
//   the stage.
//
// A trial also loses the features its offer switches off (`trialFeaturesOff`), as on the request
// path (`applyTrial` of the server's `middleware/allowance.ts`). A policy's `readonlyFeatures`
// is not applied: in `restricted` only `records` jobs run, and those must run.
import type { BillingState, TenantRuntime } from '@erp/db';

export type JobAccount = 'waits' | 'drops' | 'records';

export const JOB_ACCOUNTS: readonly JobAccount[] = ['waits', 'drops', 'records'];

/** What a job that names no `account` does for an account that is not open. */
export const DEFAULT_JOB_ACCOUNT: JobAccount = 'waits';

/** A waiting job from an event comes again after this many seconds. */
export const ACCOUNT_WAIT_SECONDS = 3600;

/** Never taken away by a trial offer (the request path's `ALWAYS_KEPT`). */
const ALWAYS_KEPT = 'signin.network';

/** The part of a tenant's state the rule reads. */
export interface AccountState {
  status: TenantRuntime['status'];
  stage: BillingState['stage'];
}

/** True when the tenant may write: status `active`, stage neither `restricted` nor `shut`. */
export function accountOpen(state: AccountState): boolean {
  return state.status === 'active' && state.stage !== 'restricted' && state.stage !== 'shut';
}

/** The features a job may count on: the tenant's, without those its running trial switches off. */
export function jobFeatures(
  features: readonly string[],
  billing: Pick<BillingState, 'state' | 'trialFeaturesOff'>,
): readonly string[] {
  if (billing.state !== 'trialing' || !billing.trialFeaturesOff?.length) return features;
  const off = new Set(billing.trialFeaturesOff);
  return features.filter((key) => key === ALWAYS_KEPT || !off.has(key));
}

/**
 * What the runner does with a tenant job now: `run` it, pass it by (`skip`: recorded done for its
 * event), or let it `wait`. `scheduled` is a job without an event (a schedule's, or a
 * continuation of one): passing it by loses nothing, the schedule comes again.
 */
export function accountDecision(
  account: JobAccount,
  open: boolean,
  scheduled: boolean,
): 'run' | 'skip' | 'wait' {
  if (open || account === 'records') return 'run';
  if (account === 'drops' || scheduled) return 'skip';
  return 'wait';
}
