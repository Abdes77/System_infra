// The place of an offer that may be used so often only, for a signup whose payment page is to be made (step
// TOF3S03b, requirement Q42.305; the count is migration 4242, the limits are 4243). A place is held from
// before the page is made until 30 minutes after it can be paid no longer, so whoever has a page open has
// theirs, and the last one goes to one person.
//
// One person holds one place of an offer. Starting again takes over the place of their signup before. That one
// is closed first, so that no page is made for it any more (`signup_place_lost` in `createCheckout`), then its
// page is ended, and only then its place is given back: wherever this stops, a page that can be paid has its
// place, and the next start goes on from there. Nothing of this begins for who is over a limit: they keep the page
// they have. When the page was paid in such a moment it stays paid and keeps
// its place, and the answer is the one of a payment on its way.
import { PlatformApiError, platformApi } from '@erp/db';
import { type CheckoutRefused, endSignupCheckout } from './open-checkout.ts';
import type { BillingDeps } from './types.ts';

/**
 * `held`: the offer is stored on the signup, with a place where it needs one. `gone`: the offer is not valid
 * any more, or its last place went. `too_many`: this person, or this client address, holds as many unpaid
 * places as one may. Else the signup before was paid.
 */
export type PlaceTaken = 'held' | 'gone' | 'too_many' | CheckoutRefused;

const REFUSED: Record<string, PlaceTaken> = {
  OFFER_NOT_VALID: 'gone',
  OFFER_HOLDS_LIMIT: 'too_many',
};

/** Stores the offer on a signup that was just made. `ipHash`: `clientAddressHash`, null without an address. */
export async function takePlace(
  signupId: string,
  offerId: string,
  ipHash: string | null,
  deps: BillingDeps = {},
): Promise<PlaceTaken> {
  const api = deps.platform ?? platformApi();
  const take = async (): Promise<PlaceTaken> => {
    try {
      await api.signup_take_place(signupId, offerId, ipHash);
      return 'held';
    } catch (error) {
      const refused = error instanceof PlatformApiError ? REFUSED[error.code] : undefined;
      if (refused) return refused;
      throw error;
    }
  };
  const first = await take();
  if (first !== 'gone') return first;
  const mine = await api.signup_offer_mine(signupId, offerId);
  for (const other of mine) {
    await api.signup_offer_close(other);
    const paid = await endSignupCheckout(other, deps);
    if (paid) return paid;
    await api.signup_offer_release(other);
  }
  return mine.length > 0 ? take() : first;
}
