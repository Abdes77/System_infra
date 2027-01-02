// Which offer applies to the plan somebody asks for, and why a plan or a number of seats is not sold, as an
// issue: path and code, no free text. Nothing is written here.
import type { OfferedPlan, PlatformApi, PublicPlan, ShownOffer, TrialOfferMatch } from '@erp/db';
import { judgeSale, PLAN_KEY, type SaleRefusal } from './sale.ts';

export type Issue = { path: string; code: string; message?: string };

/**
 * What is said of a plan or a number of seats that is not sold (`judgeSale`). One answer for a plan
 * that does not exist, is retired or is not public, so nobody learns that a plan exists. `named` false:
 * the visitor named no plan and the standard one is not sold. The seats carry the bound they break as
 * `message`, a number: they are judged only for a plan that is public or that an offer opened.
 */
export function saleIssue(refusal: SaleRefusal, named = true): Issue {
  if (refusal.path === 'planKey') {
    return { path: 'planKey', code: named ? 'unknown' : 'standard_unavailable' };
  }
  const code = refusal.bound === 'min' ? 'too_few' : 'too_many';
  return { path: 'seats', code, message: String(refusal.limit) };
}

/** What a visitor may take: the plan they asked for and the offer that applies to it, if any. */
export interface Sold {
  planKey: string;
  plan: PublicPlan | OfferedPlan;
  /** Null: no offer. `days` null: it has no end. */
  offer: TrialOfferMatch | null;
  /** What a visitor may see of `offer`; null without one, and when it ended since it was found. */
  shown: ShownOffer | null;
  /** The offer that applies without the code that was sent; absent: no code was sent. */
  withoutCode?: TrialOfferMatch | null;
}

/**
 * The issue of an offer with a card that allows more users than the seats of this signup, with the
 * smallest number that goes as `message`: such an offer is sold with the seats it allows.
 */
export function offerSeatsIssue(
  offer: TrialOfferMatch,
  shown: ShownOffer | null,
  seats: number,
): Issue | null {
  const allowed: unknown = shown?.limits.seats;
  if (!offer.cardRequired || typeof allowed !== 'number' || allowed <= seats) return null;
  return { path: 'seats', code: 'offer_seats', message: String(allowed) };
}

/**
 * A plan that is not public, for whoever gets the offer that opens it, and for nobody else: `plan_by_offer`
 * knows nothing of the places that payment pages hold, and an offer for the whole plan names nobody, so it
 * opens none and is not what such a plan is sold with (`signup_plan_by_offer` refuses it too). One answer
 * whatever the reason is, before the seats are judged.
 */
export async function openedByOffer(
  platform: Pick<PlatformApi, 'plan_by_offer' | 'trial_offer_resolve'>,
  planKey: string,
  code: string | null,
  email: string,
): Promise<OfferedPlan | null> {
  const plan = await platform.plan_by_offer(planKey, code, email);
  const offer = plan && (await platform.trial_offer_resolve(planKey, code, email));
  if (!offer) return null;
  // No code and no address: the offer for the whole plan, of which there is one at most.
  const forAll = await platform.trial_offer_resolve(planKey, null, '');
  return forAll?.id === offer.id ? null : plan;
}

/** What `soldTo` asks the platform. */
type OfferApi = Pick<
  PlatformApi,
  'plans_public' | 'plan_by_offer' | 'trial_offer_resolve' | 'offer_get'
>;

/**
 * The plan and the seats a visitor asks for, judged as every sale is, and the offer they get with it;
 * or the one issue. It writes nothing.
 */
export async function soldTo(
  platform: OfferApi,
  email: string,
  asked: { planKey: string | undefined; code: string | null; seats: number; withoutOffer: boolean },
): Promise<Sold | { refused: Issue }> {
  const { code, seats, withoutOffer } = asked;
  const planKey = asked.planKey ?? PLAN_KEY;
  const named = asked.planKey !== undefined;
  const judged = await judgeSale<OfferedPlan>(platform, {
    planKey,
    seats,
    // Without an offer none opens a plan either: only a public one is sold.
    opened: async () => (withoutOffer ? null : openedByOffer(platform, planKey, code, email)),
  });
  if ('refused' in judged) return { refused: saleIssue(judged.refused, named) };
  if (withoutOffer) return { planKey, plan: judged.plan, offer: null, shown: null };
  // Always asked: a plan offer and a prospect offer apply without a code.
  const offer = await platform.trial_offer_resolve(planKey, code, email);
  // It went since `openedByOffer` looked.
  if (!offer && !('name' in judged.plan)) {
    return { refused: saleIssue({ path: 'planKey', code: 'plan_not_available' }, named) };
  }
  // With any code, whatever became of it: the work is the same for one that gives an offer.
  const withoutCode = code ? await platform.trial_offer_resolve(planKey, null, email) : undefined;
  const shown = offer && (await platform.offer_get(offer.id));
  const tooFew = offer && offerSeatsIssue(offer, shown, seats);
  if (tooFew) return { refused: tooFew };
  return {
    planKey,
    plan: judged.plan,
    offer,
    shown,
    ...(withoutCode === undefined ? {} : { withoutCode }),
  };
}
