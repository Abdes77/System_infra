// The offer a company can go on with now, as a page and a mail show it (TOF1S09b, docs/design/part-42.md
// 4.3): what `tenant_next_offer` (migration 4203) answers by the rules of `tenant_take_offer`, with what
// would hold afterwards put together by the functions the company is run by.
import { customerFeatures } from '@erp/config';
import { type BillingState, type NextOffer, type PlatformApi, platformApi } from '@erp/db';
import { applyTrial } from './state.ts';

/** The feature without which nobody is told of a next offer, and nobody can take it. */
export const FEATURE_OFFERS = 'billing.offers';

/**
 * Whether the company has the feature: in its plan or given by staff (`held`, before its billing state), and not
 * left out by the offer in force. What a policy leaves a read-only workspace does not count, for that is when
 * going on is needed. An offer leaves out only while it is in force: to keep the feature from a company, it is
 * taken from the plan or switched off for the company.
 */
export const mayGoOn = (
  held: readonly string[],
  billing: Pick<BillingState, 'trialFeaturesOff' | 'trialLimits'>,
): boolean =>
  applyTrial({ features: [...held], limits: {} }, billing).features.includes(FEATURE_OFFERS);

const numberOf = (limits: Readonly<Record<string, number>>, key: string): number | null => {
  const value: unknown = limits[key];
  return typeof value === 'number' ? value : null;
};

/** What would hold with the offer; `people`: the members and open invitations of the company. */
function shownOffer(offer: NextOffer, people: number) {
  const inForce = applyTrial(
    { features: offer.features, limits: offer.planLimits },
    { trialFeaturesOff: offer.featuresOff, trialLimits: offer.limits },
  );
  const seats = numberOf(inForce.limits, 'seats');
  return {
    id: offer.id,
    ...(offer.title ? { title: offer.title } : {}),
    ...(offer.description ? { description: offer.description } : {}),
    ...(offer.days === null ? {} : { days: offer.days }),
    features: customerFeatures(inForce.features),
    featuresOff: customerFeatures(offer.features.filter((key) => !inForce.features.includes(key))),
    limits: { seats, records: numberOf(inForce.limits, 'records.count') },
    ...(offer.recordTypes ? { kinds: offer.recordTypes } : {}),
    fits: seats === null || people <= seats,
    // Cancelled and still open: it can be taken once access has ended, and not before.
    ...(offer.from ? { from: offer.from } : {}),
  };
}
export type ShownNextOffer = ReturnType<typeof shownOffer>;

/** The next offer of the company, or null when there is none it could take. */
export async function nextOfferOf(
  tenantId: string,
  people: number,
  api: Pick<PlatformApi, 'tenant_next_offer'> = platformApi(),
): Promise<ShownNextOffer | null> {
  const offer = await api.tenant_next_offer(tenantId);
  return offer && shownOffer(offer, people);
}

/** What the company could go on with if it cancelled now, in the same shape, or null (migration 6191). */
export async function offerAfterEndOf(
  tenantId: string,
  people: number,
  api: Pick<PlatformApi, 'tenant_offer_after_end'> = platformApi(),
): Promise<ShownNextOffer | null> {
  const offer = await api.tenant_offer_after_end(tenantId);
  return offer && shownOffer(offer, people);
}

/** The offer in force as the company is told of it, or null; `limits`: the numbers in force. */
export async function presentOfferOf(
  tenantId: string,
  state: {
    held: readonly string[];
    limits: Readonly<Record<string, number>>;
    billing: BillingState;
  },
  api: Pick<PlatformApi, 'tenant_present_offer'> = platformApi(),
) {
  const { trialFeaturesOff, trialLimits } = state.billing;
  // No offer is in force, and nothing is asked.
  if (trialFeaturesOff === null && trialLimits === null) return null;
  const offer = await api.tenant_present_offer(tenantId);
  if (!offer) return null;
  const left = applyTrial({ features: [...state.held], limits: {} }, state.billing).features;
  return {
    ...(offer.title ? { title: offer.title } : {}),
    ...(offer.description ? { description: offer.description } : {}),
    ...(offer.days === null ? {} : { days: offer.days }),
    featuresOff: customerFeatures(state.held.filter((key) => !left.includes(key))),
    limits: {
      seats: numberOf(state.limits, 'seats'),
      records: numberOf(state.limits, 'records.count'),
    },
    ...(offer.recordTypes ? { kinds: offer.recordTypes } : {}),
  };
}
