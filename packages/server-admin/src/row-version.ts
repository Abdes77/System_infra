// The `version` of a plan, of its prices and of a trial offer (`plans.*`, `trials.offers.*`; TUI08S02): a short
// hash of the columns the staff form edits. A save that names the version its form was loaded with
// is refused when somebody changed one of those columns in between (`CONFLICT`, reason `stale`).
// What the form does not edit stays out of the hash, so it never makes an open form stale: the
// features, the limits and the tenant count of a plan, the `uses` of an offer. The same content
// always has the same version: a change that was put back is no change. The fields are named one
// by one, so a field the save input gains does not compile here until it is part of the version.
import type { PlanSaveInput, TrialOffer, TrialOfferSaveInput } from '@erp/api-contract-admin';
import { hashValue } from '@erp/settings-registry';

/** The columns of `platform.plans` that `plans.save` writes, without the key. */
export type PlanForm = Omit<PlanSaveInput, 'key' | 'expectedVersion'>;
/** The columns of `platform.trial_offers` an edit writes; the scope of an offer never changes. */
export type OfferForm = Pick<
  TrialOffer,
  Exclude<keyof TrialOfferSaveInput, 'id' | 'scope' | 'expectedVersion'>
>;

/** The version of a plan; fields of `plan` that are not in `PlanForm` are ignored. */
export function planVersion(plan: PlanForm): string {
  const form: Required<PlanForm> = {
    name: plan.name,
    description: plan.description,
    public: plan.public,
    sort: plan.sort,
    seatMin: plan.seatMin,
    seatMax: plan.seatMax,
    billingPolicy: plan.billingPolicy,
    status: plan.status,
  };
  return hashValue(form);
}

/** What the version of a plan's prices knows of one line; the rest of a line never changes. */
export interface PriceLineState {
  id: string;
  stripePriceId: string | null;
  inUse: boolean;
}

/**
 * The version of the prices of a plan (`plans.price*`; TOF2S04): over the plan's own version and, of each
 * line, its id, its Stripe id and whether it is in use. The plan's version alone stays the same when a
 * price is made or put in use, so it could not tell a second person. The order of the lines is no part.
 */
export function pricesVersion(plan: string, lines: readonly PriceLineState[]): string {
  const states = lines.map(({ id, stripePriceId, inUse }) => ({ id, stripePriceId, inUse }));
  return hashValue({ plan, lines: states.sort((a, b) => (a.id < b.id ? -1 : 1)) });
}

/** The version of a trial offer; fields of `offer` that are not in `OfferForm` are ignored. */
export function offerVersion(offer: OfferForm): string {
  const form: Required<OfferForm> = {
    code: offer.code,
    planKey: offer.planKey,
    email: offer.email,
    days: offer.days,
    cardRequired: offer.cardRequired,
    // A set: `trials.offers.save` stores it sorted, a row written elsewhere may not be.
    featuresOff: [...offer.featuresOff].sort(),
    limits: offer.limits,
    maxUses: offer.maxUses,
    validUntil: offer.validUntil,
    status: offer.status,
  };
  return hashValue(form);
}
