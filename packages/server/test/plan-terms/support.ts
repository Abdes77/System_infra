// Made-up lines, plans and offers, and a platform that answers them. Nothing here asks a database.
import type { PlanPrice, PlatformApi, PublicPlan, ShownOffer, TrialOfferMatch } from '@erp/db';

export const PLAN = 'team';

let made = 0;
/** A line of `team` in test mode, in use; ids rise in the order the lines are made. */
export function line(more: Partial<PlanPrice> = {}): PlanPrice {
  made += 1;
  return {
    id: `line-${String(made).padStart(4, '0')}`,
    planKey: PLAN,
    seller: 'us',
    sellerName: 'Seller Inc.',
    livemode: false,
    currency: 'EUR',
    amountMinor: 900,
    interval: 'month',
    tax: 'exclusive',
    stripePriceId: `price_${made}`,
    inUse: true,
    usedFrom: new Date('2026-03-01T00:00:00Z'),
    ...more,
  };
}

export const publicPlan = (more: Partial<PublicPlan> = {}): PublicPlan => ({
  key: PLAN,
  name: 'Team',
  description: { en: 'For a team' },
  seatMin: 1,
  seatMax: null,
  sort: 1,
  features: ['core'],
  limits: {},
  ...more,
});

export const match = (more: Partial<TrialOfferMatch> = {}): TrialOfferMatch => ({
  id: 'offer-1',
  days: 14,
  cardRequired: false,
  ...more,
});

export const shownOffer = (more: Partial<ShownOffer> = {}): ShownOffer => ({
  plan: { name: 'Team of the offer', description: { en: 'As offered' }, limits: {} },
  featuresOff: [],
  limits: {},
  title: null,
  description: null,
  recordTypes: null,
  next: null,
  ...more,
});

type Asked = Pick<
  PlatformApi,
  | 'plans_public'
  | 'plan_by_offer'
  | 'trial_offer_resolve'
  | 'offer_get'
  | 'offer_price'
  | 'plan_prices_in_use'
>;

/** A platform with the public plan `team`, no offer and no line; `more` answers in place of it. */
export const platform = (more: Partial<Asked> = {}): Asked => ({
  plans_public: async () => [publicPlan()],
  plan_by_offer: async () => null,
  trial_offer_resolve: async () => null,
  offer_get: async () => null,
  offer_price: async () => null,
  plan_prices_in_use: async () => ({ everInUse: false, saleCurrency: null, prices: [] }),
  ...more,
});
