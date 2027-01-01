// The offer a company can go on with now, as a page and a mail show it (TOF1S09b, docs/design/part-42.md
// 4.3): what `tenant_next_offer` (migration 4203) answers by the rules of `tenant_take_offer`, with what
// would hold afterwards put together by the functions the company is run by.
import { customerFeatures } from '@erp/config';
import { type NextOffer, type PlatformApi, platformApi } from '@erp/db';
import { applyTrial } from './state.ts';

/** The feature without which nobody is told of a next offer, and nobody can take it. */
export const FEATURE_OFFERS = 'billing.offers';

/** What would hold with the offer; `people`: the members and open invitations of the company. */
function shownOffer(offer: NextOffer, people: number) {
  const inForce = applyTrial(
    { features: offer.features, limits: offer.planLimits },
    { trialFeaturesOff: offer.featuresOff, trialLimits: offer.limits },
  );
  const limit = (key: string): number | null => {
    const value: unknown = inForce.limits[key];
    return typeof value === 'number' ? value : null;
  };
  const seats = limit('seats');
  return {
    id: offer.id,
    ...(offer.title ? { title: offer.title } : {}),
    ...(offer.description ? { description: offer.description } : {}),
    ...(offer.days === null ? {} : { days: offer.days }),
    features: customerFeatures(inForce.features),
    featuresOff: customerFeatures(offer.features.filter((key) => !inForce.features.includes(key))),
    limits: { seats, records: limit('records.count') },
    ...(offer.recordTypes ? { kinds: offer.recordTypes } : {}),
    fits: seats === null || people <= seats,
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
