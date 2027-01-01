// What the billing state of a tenant (`platform_api.billing_state`, docs/design/part-06.md 2.13
// and 4.3) does to the features and limits the request path holds: a trial, and a company on an offer
// without an end, loses its offer's features and takes its offer's limits; a read-only tenant under a
// policy with `readonly_features` keeps only those, and every feature a lock-exempt procedure needs.
// Neither ever takes `signin.network` away (`ALWAYS_KEPT`).
// It lives in `middleware/`, not `billing/`, because tenant mail (`email/`), which the portal
// bundle loads, reads it too and the portal loads nothing of `billing/` (design part 20, 5.4);
// `billing/state.ts` re-exports it.
import { contract, eachProcedure, type ProcedureMeta } from '@erp/api-contract';
import { withTrialGuards } from '@erp/config';
import {
  type BillingState,
  offerInForce,
  type PlatformApi,
  platformApi,
  storedMap,
  type TenantRuntime,
} from '@erp/db';

/**
 * The feature keys named by a `lockExempt` procedure of a contract, sorted: a read-only or shut
 * workspace must still reach them (the billing page, `me.get`, paying).
 */
export function lockExemptFeaturesOf(router: Parameters<typeof eachProcedure>[0]): string[] {
  const keys = new Set<string>();
  eachProcedure(router, (_path, p) => {
    const meta = (p as { '~orpc'?: { meta?: ProcedureMeta } })['~orpc']?.meta;
    if (meta?.lockExempt) keys.add(meta.feature);
  });
  return [...keys].sort();
}

/** The features of every lock-exempt procedure of the tenant contract (`core` among them). */
export const LOCK_EXEMPT_FEATURES: readonly string[] = lockExemptFeaturesOf(contract);

/**
 * The key of the network allow-list (`FEATURE_SIGNIN_NETWORK` of ../network-policy.ts, written out
 * here because this file loads no request-path or sign-in code). A tenant that has it keeps it in
 * every billing state: a trial offer or an unpaid bill must not open a workspace to every network.
 */
const ALWAYS_KEPT = 'signin.network';

export interface FeaturesAndLimits {
  features: string[];
  limits: Record<string, number>;
}

/**
 * The limits the offer in force lays over the workspace's own. An offer whose stored
 * limits are no map (one JSON string, as the staff API wrote them before migration 5984, or a JSON
 * `null`) is a fault: it is logged and the trial gets the guards against abuse, with what the string
 * says over them. Spread as it is, such a value would lay nothing over the plan. Both columns of an
 * offer are never null, so features that are named mean that there is an offer.
 */
function trialLimitsOf(billing: Pick<BillingState, 'trialLimits'>): Record<string, number> {
  const { map, sound } = storedMap<number>(billing.trialLimits, 'trial_offers.limits');
  return sound && map ? { ...map } : withTrialGuards(map ?? {});
}

/**
 * While an offer is in force (`offerInForce`: a running trial's, or one without an end): its
 * `trialFeaturesOff` are removed from the features and its `trialLimits` laid over the limits (a
 * limit key of the offer wins, seats included). Without one both stay as they are; `signin.network`
 * stays whatever the offer says.
 *
 * `bought`: the seats of the company's current subscription; null: it has none, or they are not known to
 * the caller, who then asks for no number of users. An offer that runs beside a subscription is one with
 * a card, and it is sold with the seats it allows: never more users than were bought, also when the
 * company takes fewer seats while it runs.
 */
export function applyTrial(
  current: FeaturesAndLimits,
  billing: Pick<BillingState, 'trialFeaturesOff' | 'trialLimits'>,
  bought: number | null = null,
): FeaturesAndLimits {
  if (!offerInForce(billing)) return current;
  const off = new Set(billing.trialFeaturesOff ?? []);
  const own = trialLimitsOf(billing);
  if (bought !== null && typeof own.seats === 'number') own.seats = Math.min(own.seats, bought);
  return {
    features: current.features.filter((key) => key === ALWAYS_KEPT || !off.has(key)),
    limits: { ...current.limits, ...own },
  };
}

/**
 * In stage `restricted` with a policy's `readonlyFeatures` (not null): the features outside that
 * list are removed, except those of `exempt` (the lock-exempt procedures' features) and
 * `signin.network`. Otherwise the features stay as they are.
 */
export function applyReadOnly(
  features: readonly string[],
  billing: Pick<BillingState, 'stage' | 'readonlyFeatures'>,
  exempt: readonly string[] = LOCK_EXEMPT_FEATURES,
): string[] {
  if (billing.stage !== 'restricted' || billing.readonlyFeatures === null) return [...features];
  const kept = new Set([...billing.readonlyFeatures, ...exempt, ALWAYS_KEPT]);
  return features.filter((key) => kept.has(key));
}

/**
 * What the billing state does to the features and limits, in the request path's order: the
 * trial first (`applyTrial`, with the seats `bought`), then the read-only policy (`applyReadOnly`).
 */
export function allowanceIn(
  current: FeaturesAndLimits,
  billing: BillingState,
  bought: number | null = null,
): FeaturesAndLimits {
  const trial = applyTrial(current, billing, bought);
  return { features: applyReadOnly(trial.features, billing), limits: trial.limits };
}

/**
 * The features and limits of a tenant for work outside the request path (mail, jobs): those of
 * its `tenant_runtime` row with its billing state applied as the request path applies it, so a
 * trial has its offer's limits (`email.external` 0 by default) there too (T06BS11, F-37). The
 * seats of the subscription are not read, so its number of users is not the one in force: the request
 * path and `seatsInForce` add them.
 */
export async function tenantAllowance(
  tenantId: string,
  runtime: Pick<TenantRuntime, 'features' | 'limits'>,
  platform: Pick<PlatformApi, 'billing_state'> = platformApi(),
): Promise<FeaturesAndLimits> {
  const billing = await platform.billing_state(tenantId);
  return allowanceIn({ features: [...runtime.features], limits: { ...runtime.limits } }, billing);
}
