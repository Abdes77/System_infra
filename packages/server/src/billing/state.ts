// What the billing state of a tenant (`platform_api.billing_state`, docs/design/part-06.md 2.13
// and 4.3) does to the features and limits the request path holds: a trial loses its offer's
// features and takes its offer's limits; a read-only tenant under a policy with
// `readonly_features` keeps only those, and every feature a lock-exempt procedure needs.
import { contract, eachProcedure, type ProcedureMeta } from '@erp/api-contract';
import type { BillingState } from '@erp/db';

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

export interface FeaturesAndLimits {
  features: string[];
  limits: Record<string, number>;
}

/**
 * In state `trialing`: the offer's `trialFeaturesOff` are removed from the features and its
 * `trialLimits` laid over the limits (a trial limit key wins, seats included). Other states, and
 * a trial without an offer, keep both as they are.
 */
export function applyTrial(
  current: FeaturesAndLimits,
  billing: Pick<BillingState, 'state' | 'trialFeaturesOff' | 'trialLimits'>,
): FeaturesAndLimits {
  if (billing.state !== 'trialing') return current;
  const off = new Set(billing.trialFeaturesOff ?? []);
  return {
    features: current.features.filter((key) => !off.has(key)),
    limits: { ...current.limits, ...(billing.trialLimits ?? {}) },
  };
}

/**
 * In stage `restricted` with a policy's `readonlyFeatures` (not null): the features outside that
 * list are removed, except those of `exempt` (the lock-exempt procedures' features). Otherwise
 * the features stay as they are.
 */
export function applyReadOnly(
  features: readonly string[],
  billing: Pick<BillingState, 'stage' | 'readonlyFeatures'>,
  exempt: readonly string[] = LOCK_EXEMPT_FEATURES,
): string[] {
  if (billing.stage !== 'restricted' || billing.readonlyFeatures === null) return [...features];
  const kept = new Set([...billing.readonlyFeatures, ...exempt]);
  return features.filter((key) => kept.has(key));
}
