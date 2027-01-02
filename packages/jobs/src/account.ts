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
// - `records`: it goes on in every stage. Only for a job that, for an account that is not open,
//   does nothing but lower, pause, pay back, delete or record: it stops spending (pauses
//   campaigns), gives money back, deletes personal data when its time has come, records what
//   already happened outside (a payment, a provider's answer, a customer's message), sends
//   billing and security mail, or keeps derived values true. Never one that starts, raises,
//   sends to customers or spends. A job that does both sides asks `accountOpen` per action. A
//   job whose own handler asks the stage and waits there is `records` too.
// - `settles`: as `records`, and also in a closed workspace, until its deletion began to remove
//   rows (`platform_api.tenant_settles`). Only for a job that ends what is owed or what already
//   happened outside: it sends a refund that was asked for, stores what the provider says of a
//   payment, tells the admins. The list is closed: `packages/server/test/jobs/accounts.test.ts` names each
//   with its reason.
//
// A closed workspace: a job of every other value is passed by there (nothing is recorded, a
// schedule does not queue it), whoever queued it, also one that a job that settles queued.
//
// Features: a job that `waits` or `drops` reads the features as the request path does while an
// offer is in force (a trial's, or one without an end; `offerInForce` of `@erp/db`): without those it
// switches off (`trialFeaturesOff`, `applyTrial` of the server's `middleware/allowance.ts`). A job
// that `records` or `settles` reads the features the plan gives, so nothing the billing state takes
// away can stop it. A policy's `readonlyFeatures` is applied to no job: in `restricted` only those
// two run. A job that must also run while its own feature key is switched off (stopping, paying back, deleting) names the feature `core`.
//
// Outside the rule: staff jobs (queue `staff`: staff work for a tenant in every stage) and the
// platform's own entries of the cron list, which belong to no tenant (rates, feeds, the managers'
// accounts, meters, door cleaning) and ask no stage. Nothing here stops a customer from paying:
// the payment page is a request, and billing notices, sign-in and security mail are `records`
// or are sent by the request itself.
import { type BillingState, offerInForce, type TenantRuntime } from '@erp/db';

export type JobAccount = 'waits' | 'drops' | 'records' | 'settles';

export const JOB_ACCOUNTS: readonly JobAccount[] = ['waits', 'drops', 'records', 'settles'];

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

/** The features a job may count on: the tenant's, without those the offer in force switches off. */
export function jobFeatures(
  features: readonly string[],
  billing: Pick<BillingState, 'state' | 'trialFeaturesOff'>,
): readonly string[] {
  if (!offerInForce(billing) || !billing.trialFeaturesOff?.length) return features;
  const off = new Set(billing.trialFeaturesOff);
  return features.filter((key) => key === ALWAYS_KEPT || !off.has(key));
}

/** True for a job that goes on in every billing stage, with the features the plan gives. */
export const goesOn = (account: JobAccount): boolean =>
  account === 'records' || account === 'settles';

/**
 * What the runner does with a tenant job now: `run` it, pass it by (`skip`: recorded done for its
 * event), or let it `wait`. `scheduled` is a job without an event (a schedule's, or a
 * continuation of one): passing it by loses nothing, the schedule comes again. A closed tenant is
 * decided before this: only a job that `settles` comes here for one.
 */
export function accountDecision(
  account: JobAccount,
  open: boolean,
  scheduled: boolean,
): 'run' | 'skip' | 'wait' {
  if (open || goesOn(account)) return 'run';
  if (account === 'drops' || scheduled) return 'skip';
  return 'wait';
}
