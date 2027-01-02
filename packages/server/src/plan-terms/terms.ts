// What is said of a plan before anybody confirms: the terms of `signup.terms`, and of the websites.
import type { ShownOffer, TrialOfferMatch } from '@erp/db';
import { applyTrial } from '../middleware/allowance.ts';
import { type Issue, type Sold, saleIssue } from './offer.ts';
import type { PricedSale, SalePrice } from './price.ts';
import { limitsWithSeats } from './sale.ts';

/**
 * The price of a plan at this moment and where it came from, read once; `away`: it cannot be read, which
 * is not "no price".
 */
export interface PriceRead extends PricedSale {
  away: boolean;
}

/**
 * An offer as `signup.terms` shows it: what it takes away and the limits in force while it runs, by the
 * functions the workspace is run by (`limitsWithSeats`, `applyTrial`). With a card there is a
 * subscription from the first day, and with it the seats bought.
 */
export function offerTerms(offer: TrialOfferMatch, shown: ShownOffer, seats: number) {
  const inForce = applyTrial(
    {
      features: shown.featuresOff,
      limits: limitsWithSeats(shown.plan.limits, offer.cardRequired ? seats : null),
    },
    { trialFeaturesOff: shown.featuresOff, trialLimits: shown.limits },
  );
  const limit = (key: string): number | null => {
    const value: unknown = inForce.limits[key];
    return typeof value === 'number' ? value : null;
  };
  return {
    id: offer.id,
    days: offer.days,
    cardRequired: offer.cardRequired,
    featuresOff: shown.featuresOff.filter((key) => !inForce.features.includes(key)),
    limits: { seats: limit('seats'), records: limit('records.count') },
    ...(shown.title ? { title: shown.title } : {}),
    ...(shown.description ? { description: shown.description } : {}),
    ...(shown.recordTypes ? { kinds: shown.recordTypes } : {}),
  };
}

/**
 * What follows an offer. With a card there is a subscription, so the price is charged whatever offer is
 * named as the next; without an end nothing follows.
 */
export function whatFollows(offer: TrialOfferMatch, shown: ShownOffer) {
  if (offer.cardRequired) return { kind: 'charged' };
  if (offer.days === null) return null;
  return shown.next ? { kind: 'next_offer', title: shown.next } : { kind: 'read_only' };
}

/** The terms of a plan, as `signup.terms` answers them. */
export interface Terms {
  plan: { key: string; name: string; description: Record<string, string> };
  offer: ReturnType<typeof offerTerms> | null;
  /** Who sells, when the price is a line of ours. */
  seller?: string;
  /** Per user. */
  price: Omit<SalePrice, 'rounded'> | null;
  seats: number;
  /** Null without a price, and for one that is rounded. */
  total: number | null;
  /** The price could not be read, which is not "no price". */
  priceUnknown?: true;
  /** The offer's own price cannot be sold: nothing is. */
  unsold?: true;
  /** A code was sent, and what applies is what applies without it. */
  codeUnused?: true;
  after: ReturnType<typeof whatFollows>;
}

/**
 * The terms of what `soldTo` answered, at the price that `read` gives; or the one issue. `read` is asked
 * once, for the offer that holds: signup reads at the payment service what it will charge, another caller
 * the line alone. `pays`: there is a payment at once or a card, so a price is needed.
 */
export async function termsOf(
  sold: Sold,
  { seats, named }: { seats: number; named: boolean },
  read: (planKey: string, pays: boolean, offerId?: string) => Promise<PriceRead>,
): Promise<Terms | { refused: Issue }> {
  const { planKey, plan, shown, withoutCode } = sold;
  // Null: no offer, or one that ended since it was found; then a plan it had opened is none either.
  const offer = shown && sold.offer;
  const said = shown?.plan ?? ('name' in plan ? plan : null);
  if (!said) {
    return { refused: saleIssue({ path: 'planKey', code: 'plan_not_available' }, named) };
  }
  const { choice, price, away, ofOffer } = await read(
    planKey,
    !offer || offer.cardRequired,
    offer?.id,
  );
  return {
    plan: { key: planKey, name: said.name, description: said.description },
    offer: offer && shown && offerTerms(offer, shown, seats),
    ...(choice?.by === 'line' ? { seller: choice.line.sellerName } : {}),
    price: price && {
      amount: price.amount,
      currency: price.currency,
      interval: price.interval,
      tax: price.tax,
    },
    seats,
    total: price && !price.rounded ? price.amount * seats : null,
    ...(away ? { priceUnknown: true as const } : {}),
    // As `start` refuses it: nothing starts on an offer whose own price cannot be sold.
    ...(ofOffer !== undefined && !price ? { unsold: true as const } : {}),
    ...(withoutCode !== undefined && (!offer || offer.id === withoutCode?.id)
      ? { codeUnused: true as const }
      : {}),
    after: offer && shown && whatFollows(offer, shown),
  };
}
