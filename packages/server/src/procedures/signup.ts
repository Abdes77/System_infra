// `signup` on `app.<domain>` (docs/ARCHITECTURE.md section 12): `regions` names the regions a new
// workspace may choose; `terms` says what a signup gives and costs and writes nothing
// (docs/design/part-42.md 4.1); `start` validates the company name, the subdomain and the region, judges the
// plan and the seats as `billing.checkout` does (`judgeSale` in ../billing/sale.ts), all before the
// first write, then creates the signup, stores its region and the price it was shown (before anything
// can be paid; Q42.206), gives it the trial offer it is entitled to (docs/design/part-06.md 4.3), records
// the funnel event `signup_started` and returns the Checkout URL, or for a card-less trial mails a six-digit code instead (no
// Checkout, no Stripe object); `verify` checks that code, then makes the signup a `trial` and
// provisions it, or (refused) lets it go on as a paid one; `status` follows the signup until its
// workspace exists and then offers the hand-off into it, or the Checkout of a refused trial (one,
// until it is paid: then `payment` says that it is being processed). All are for the signed-in user,
// who becomes the owner; another user's signup is "not found".
import {
  CONTROL_PLANE_REGION,
  isRegionalDeployment,
  isReservedSubdomain,
  type OfferedPlan,
  type PlatformApi,
  PlatformApiError,
  type PublicPlan,
  platformApi,
  type ShownOffer,
  type SignupStatus,
  type TrialOfferMatch,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { scrubError } from '../adapters/scrub.ts';
import {
  addressVerified,
  checkSignupCode,
  clientAddressHash,
  founderProof,
  handoffFrom,
  handoffPolicyFor,
  isMember,
  noteTrialRefused,
  proxiedClientIp,
  sendSignupCode,
  sessionProof,
  trialWasRefused,
} from '../auth/index.ts';
import { afterSpent } from '../auth/unavailable.ts';
import {
  applyTrial,
  assertSignupSale,
  BillingError,
  createCheckout,
  finishSignupPayment,
  isPriceAway,
  judgeSale,
  limitsWithSeats,
  PLAN_KEY,
  priceOfLine,
  type Sale,
  SaleError,
  type SalePrice,
  type SaleRefusal,
  type SaleTax,
  saleOf,
  salePrice,
  saleUnasked,
  signupPayment,
  takePlace,
} from '../billing/index.ts';
import { deployMode, resolveWorkspace, tenantDomain } from '../domain.ts';
import { rateStore } from '../limits/rate.ts';
import type { RequestContext } from '../middleware/context.ts';
import { provision, provisionDone, provisionState, resumeProvision } from '../provision.ts';
import { servedHere } from '../regions/guard.ts';
import { regionsOffered } from '../regions/offered.ts';
import { impl } from './base.ts';

const SUBDOMAIN = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const NAME_MAX = 100;
const SEATS_MAX = 100_000;

type Issue = { path: string; code: string; message?: string };

/** The issue of a number of seats that no plan is sold with; null: the plan's own bounds decide. */
function seatsIssue(seats: number): Issue | null {
  if (Number.isInteger(seats) && seats >= 1 && seats <= SEATS_MAX) return null;
  return { path: 'seats', code: 'out_of_range' };
}

/** The issues of a signup: path and code, no free text. */
export function signupIssues(input: {
  workspaceName: string;
  subdomain: string;
  seats: number;
}): Issue[] {
  const issues: Issue[] = [];
  const name = input.workspaceName.trim();
  if (name === '') issues.push({ path: 'workspaceName', code: 'required' });
  else if (name.length > NAME_MAX) issues.push({ path: 'workspaceName', code: 'too_long' });
  if (!SUBDOMAIN.test(input.subdomain)) issues.push({ path: 'subdomain', code: 'invalid' });
  else if (isReservedSubdomain(input.subdomain))
    issues.push({ path: 'subdomain', code: 'reserved' });
  const seats = seatsIssue(input.seats);
  if (seats) issues.push(seats);
  return issues;
}

/**
 * Self-signup is off while `DEPLOY_MODE` is set (QDEP.2): `<name>.vercel.app` is Vercel's global
 * namespace, so a name chosen here could belong to anyone, and the hand-off of `status` would
 * carry its token there. Workspaces of a test deployment are made by staff only, once the owner
 * added the name to the client project. A refused `DEPLOY_MODE` already stops the whole API.
 */
export const SELF_SIGNUP_OFF: Issue = { path: 'signup', code: 'self_signup_off' };

/** A region that takes no new workspace: closed, unknown, or without a hosting project here. */
const REGION_CLOSED: Issue = { path: 'region', code: 'region_closed' };

/** What `signup_create` and `signup_set_region` refuse, as an issue. */
const PLATFORM_ISSUES: Record<string, Issue> = {
  INVALID_SUBDOMAIN: { path: 'subdomain', code: 'invalid' },
  RESERVED_SUBDOMAIN: { path: 'subdomain', code: 'reserved' },
  SUBDOMAIN_TAKEN: { path: 'subdomain', code: 'taken' },
  UNKNOWN_PLAN: { path: 'planKey', code: 'unknown' },
  INVALID_SEATS: { path: 'seats', code: 'out_of_range' },
  REGION_CLOSED,
};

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

/** Of a payment page or a trial that is refused: its issue; null for any other error. */
function refusalIssue(error: unknown, named = true): Issue | null {
  if (error instanceof SaleError) return saleIssue(error.refusal, named);
  if (!(error instanceof BillingError)) return null;
  // Another start of the same person took its place over while the page was made.
  return error.reason === 'place_lost' ? TERMS_CHANGED : { path: 'planKey', code: error.reason };
}

/**
 * How many signups one user may start in a minute, how often they may ask for the terms of one, how many
 * of both together may name an offer code, and how many such tries may come from one client address,
 * whoever is signed in: an account costs a mail address only, so the limit per user alone holds nobody
 * who guesses codes. A try is a try wherever it is made. One signup with a code makes a few: the terms
 * when the page opens, again for each change of the plan or the seats, and the start. An office behind
 * one address shares the last limit: a dozen people a minute who make five tries each, or three who
 * reach their own limit. Every call is counted before anything is looked up, whatever plan or code it
 * names, and above any of the limits there is one answer: neither the count nor the refusal tells that a
 * plan or a code exists. Without a code only an offer for the caller's own proven address can count, so
 * there is nothing to try.
 */
export const STARTS_PER_MINUTE = 60;
export const TERMS_PER_MINUTE = 60;
export const OFFER_TRIES_PER_MINUTE = 20;
export const OFFER_TRIES_PER_ADDRESS = 60;
export const TOO_MANY_TRIES: Issue = { path: 'signup', code: 'too_many_tries' };

/** Counts a call of `signup.start` or `signup.terms`; false: it is above one of the limits. */
async function withinTries(
  context: RequestContext,
  bucket: 'start' | 'terms',
  userId: string,
  code: string | null,
): Promise<boolean> {
  const store = context.rateStore ?? rateStore();
  const within = async (key: string, limit: number) => (await store.hit(`signup.${key}`, limit)).ok;
  const own = bucket === 'start' ? STARTS_PER_MINUTE : TERMS_PER_MINUTE;
  if (!(await within(`${bucket}:${userId}`, own))) return false;
  if (!code) return true;
  if (!(await within(`offer:${userId}`, OFFER_TRIES_PER_MINUTE))) return false;
  // A request without an address our proxies wrote (`proxiedClientIp`) is not counted here: the host
  // always sends one, only local runs and tests come without (as ../middleware/route-limiter.ts), and
  // they are not one office. An address the caller names himself (`x-real-ip`) is none. The limits
  // per user hold all the same, and the trials of `verify` do count such requests, all together.
  const address = proxiedClientIp(context.headers) && clientAddressHash(context.headers);
  return !address || within(`address:${address}`, OFFER_TRIES_PER_ADDRESS);
}

/** What a visitor may take: the plan they asked for and the offer that applies to it, if any. */
interface Sold {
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
function offerSeatsIssue(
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
async function openedByOffer(
  platform: PlatformApi,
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

/**
 * The plan and the seats a visitor asks for, judged as every sale is, and the offer they get with it;
 * or the one issue. It writes nothing.
 */
async function soldTo(
  platform: PlatformApi,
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

/**
 * The price of a plan at this moment and where it came from, read once; `away`: it cannot be read, which
 * is not "no price".
 */
interface PriceNow extends Sale {
  away: boolean;
}

/**
 * The price a signup is told of, compared with and given. While the payment service does not answer, a
 * signup that needs neither a card nor a payment goes on: with the price of our line, which needs no
 * request, or without one when the plan is sold by its lookup key. For any other (`pays`) the error stays.
 * With an offer that names a price it is that one (Q42.303).
 */
async function priceNow(planKey: string, pays: boolean, offerId?: string): Promise<PriceNow> {
  try {
    return { ...(await saleOf(planKey, offerId)), away: false };
  } catch (error) {
    if (pays || !isPriceAway(error)) throw error;
    console.error('signup: the price of a plan could not be read', scrubError(error));
    const sale = await saleUnasked(planKey, offerId);
    return { ...sale, away: sale.choice?.by === 'lookup' };
  }
}

/** What `signup.start` is told that the visitor saw; each null where `signup.terms` had none. */
interface Seen {
  offerId: string | null;
  days: number | null;
  amount: number | null;
  currency: string | null;
  interval: string | null;
  /** Absent: the page did not say, and it is not compared. */
  tax?: SaleTax | null | undefined;
}

/** The terms are no longer those the visitor saw: the page asks for them again. */
export const TERMS_CHANGED: Issue = { path: 'seen', code: 'terms_changed' };

const samePrice = (a: SalePrice, b: SalePrice | null): boolean =>
  a.amount === b?.amount &&
  a.currency === b.currency &&
  a.interval === b.interval &&
  a.tax === b.tax;

/**
 * Stores on a new signup the line its price came from (`now`, which was compared with what was seen), so
 * that it is charged that one whatever happens to the plan's price (Q42.206). False: the price changed
 * since it was read, and nothing of the signup may go on. A plan sold by its lookup key is asked for
 * once more: staff may have taken that price over as a line since; the same terms are stored, others are
 * a change. Who sent nothing they saw (`shown` false) was shown nothing: they get the price of now, and
 * one more try. The own price of an offer is stored because the offer names it; false: it is gone.
 */
async function keepPrice(
  platform: PlatformApi,
  signup: { id: string; planKey: string },
  now: Sale,
  shown: boolean,
): Promise<boolean> {
  const lineNow = async () => {
    const choice = await salePrice(signup.planKey);
    return choice?.by === 'line' ? choice.line : null;
  };
  const keeps = (priceId: string) => platform.signup_set_price(signup.id, priceId);
  const { choice, price, ofOffer } = now;
  if (!choice) return true;
  if (ofOffer !== undefined) {
    return (
      choice.by === 'line' && platform.signup_set_offer_price(signup.id, ofOffer, choice.line.id)
    );
  }
  const line = choice.by === 'line' ? choice.line : await lineNow();
  if (!line) return true;
  if (shown && !samePrice(priceOfLine(line), price)) return false;
  if (await keeps(line.id)) return true;
  if (shown) return false;
  const again = await lineNow();
  return again !== null && keeps(again.id);
}

/** Whether what was seen holds now. `seen` is read here and nowhere else; a price that is away is skipped. */
function stillHolds(seen: Seen, offer: TrialOfferMatch | null, { price, away }: PriceNow): boolean {
  if (seen.offerId !== (offer?.id ?? null) || seen.days !== (offer?.days ?? null)) return false;
  if (away) return true;
  return (
    seen.amount === (price?.amount ?? null) &&
    seen.currency === (price?.currency ?? null) &&
    seen.interval === (price?.interval ?? null) &&
    (seen.tax === undefined || seen.tax === (price?.tax ?? null))
  );
}

/**
 * An offer as `signup.terms` shows it: what it takes away and the limits in force while it runs, by the
 * functions the workspace is run by (`limitsWithSeats`, `applyTrial`). With a card there is a
 * subscription from the first day, and with it the seats bought.
 */
function offerTerms(offer: TrialOfferMatch, shown: ShownOffer, seats: number) {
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
function whatFollows(offer: TrialOfferMatch, shown: ShownOffer) {
  if (offer.cardRequired) return { kind: 'charged' };
  if (offer.days === null) return null;
  return shown.next ? { kind: 'next_offer', title: shown.next } : { kind: 'read_only' };
}

const isLocal = (hostname: string): boolean =>
  hostname === 'localhost' || hostname.endsWith('.localhost');

/** `scheme://host[:port]` of the host a request came on, then the same port for `hostname`. */
function origin(context: RequestContext, hostname: string): string {
  const own = context.headers.get('host') ?? context.host;
  const port = /:(\d+)$/.exec(own)?.[1];
  const local = isLocal(context.host);
  return `${local ? 'http' : 'https'}://${hostname}${port ? `:${port}` : ''}`;
}

/** Where a signup's workspace is: its region, and what this deployment may do there. */
interface Place {
  region: string;
  /** Whether this deployment serves it. */
  here: boolean;
  /**
   * Whether this deployment may ask how far its provisioning is, and finish it: its own ones, and
   * the control plane those of every region (`provisionState`), until track TS7E.
   */
  makes: boolean;
}

/**
 * Whether a signup's workspace is ready for its owner: provisioned to the end and the owner a member
 * of the organization. How far provisioning is stands in the workspace's own database: where this
 * deployment may not ask (`makes` false) the membership alone decides. A signup whose address
 * names no workspace of it (`place` null) is not ready.
 */
async function ready(
  found: { status: string; tenantId: string | null; userId: string | null },
  place: Place | null,
  context: RequestContext,
): Promise<boolean> {
  if (found.status !== 'provisioned' || !found.tenantId || !found.userId || !place) return false;
  if (!(await isMember(found.tenantId, found.userId, context.auth))) return false;
  return !place.makes || (await provisionState(found.tenantId, place.region)) === 'done';
}

/** The place of a signup's workspace, null while `host` names no such workspace; platform only. */
async function placeOf(found: { tenantId: string | null }, host: string): Promise<Place | null> {
  const ref = found.tenantId ? await resolveWorkspace(host) : null;
  if (!ref || ref.tenantId !== found.tenantId) return null;
  const here = servedHere(ref.region);
  return { region: ref.region, here, makes: here || !isRegionalDeployment() };
}

/** As many unpaid places of offers as one person, or one client address, may hold (`takePlace`). */
export const TOO_MANY_PLACES: Issue = { path: 'signup', code: 'too_many_unfinished' };

/**
 * The offer `trial_offer_resolve` gave a new signup, stored on it with its place (`takePlace`), and what the
 * answer says of it: `cardRequired` false: the card-less trial, a code step and no Checkout; `days` absent: no
 * end. Null: it stopped being valid in between, or its last place went, so it is no offer.
 */
async function storeOffer(
  context: RequestContext,
  signupId: string,
  offer: TrialOfferMatch,
): Promise<{ trial: { days?: number; cardRequired: boolean } | null } | { refused: Issue }> {
  // As in `withinTries`.
  const address = proxiedClientIp(context.headers) && clientAddressHash(context.headers);
  const place = await takePlace(signupId, offer.id, address);
  if (place === 'gone') return { trial: null };
  if (place === 'too_many') return { refused: TOO_MANY_PLACES };
  if (place !== 'held') {
    const code = place === 'payment_processing' ? place : 'already_paid';
    return { refused: { path: 'planKey', code } };
  }
  const { days, cardRequired } = offer;
  return { trial: { ...(days === null ? {} : { days }), cardRequired } };
}

/** The issue of a sixth code to one address within the hour (`CODES_PER_ADDRESS`). */
export const TOO_MANY_CODES: Issue = { path: 'email', code: 'too_many_codes' };

/**
 * The answer while the workspace is not ready: `started` and `trial` as they are; a paid signup,
 * and a provisioned one whose workspace is not finished, are `paid`. So is one whose founder is no
 * member of it any more: they learn nothing about the workspace.
 */
const waiting = (status: SignupStatus) => ({
  status: status === 'started' || status === 'trial' ? status : ('paid' as const),
  host: null,
  handoffUrl: null,
});

/** A started signup that was paid at Stripe, whose payment is not in effect here yet. */
const PROCESSING = { ...waiting('started'), payment: 'processing' as const };

/** How long what Stripe said of a started signup's payment is not asked again: the page polls. */
export const PAYMENT_CHECK_MS = 3_000;
/**
 * How often `signup.status` asks Stripe for one user in a minute, whatever their signups: requests of
 * `app.<domain>` have no tenant and so no request limit. The page asks 120 times a minute. Above it the
 * answer is the one of a signup that waits, and Stripe is not asked.
 */
export const STRIPE_ASKS_PER_MINUTE = 150;
const LOOKED_MAX = 10_000;
/** When Stripe was asked for a signup last, and whether its payment was being processed. */
const looked = new Map<string, { at: number; processing: boolean }>();

function noteLooked(signupId: string, processing: boolean): void {
  if (looked.size >= LOOKED_MAX) looked.clear();
  looked.set(signupId, { at: Date.now(), processing });
}
const lookedLately = (signupId: string) => {
  const last = looked.get(signupId);
  return last && Date.now() - last.at < PAYMENT_CHECK_MS ? last : null;
};

/** `signupPayment` for the page that waits: a failure of Stripe is no answer, and it asks again. */
async function paymentOf(signupId: string): ReturnType<typeof signupPayment> {
  // Before Stripe answers: calls at the same moment ask it once.
  noteLooked(signupId, false);
  try {
    const payment = await signupPayment(signupId);
    if (payment === 'payment_processing') noteLooked(signupId, true);
    return payment;
  } catch (error) {
    console.error(`signup: the payment of ${signupId} could not be looked up`, scrubError(error));
    return null;
  }
}

/** The form of an id; the database refuses anything else with an error. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The signup of the signed-in user by its id; null for an unknown or another user's one. */
async function ownSignup(platform: PlatformApi, signupId: string, userId: string) {
  if (!UUID.test(signupId)) return null;
  const found = await platform.signup_get(signupId);
  return found && found.userId === userId ? found : null;
}

/** The Checkout of a signup, as `start` makes it; `trialDays` only for a trial with card. */
async function checkoutOf(
  context: RequestContext,
  signup: { id: string; seats: number },
  trialDays?: number,
): Promise<string> {
  const app = origin(context, context.host);
  const checkout = await createCheckout({
    signupId: signup.id,
    seats: signup.seats,
    successUrl: `${app}/signup/done?signupId=${signup.id}`,
    cancelUrl: `${app}/signup?cancelled=1`,
    ...(trialDays ? { trialDays } : {}),
  });
  return checkout.url;
}

export const signup = {
  regions: impl.signup.regions.handler(async ({ context, errors }) => {
    if (!context.user) throw errors.UNAUTHENTICATED();
    const offered = await regionsOffered(platformApi());
    return { regions: offered.map((id) => ({ id, default: id === CONTROL_PLANE_REGION })) };
  }),

  terms: impl.signup.terms.handler(async ({ input, context, errors }) => {
    const user = context.user;
    if (!user) throw errors.UNAUTHENTICATED();
    if (deployMode() !== '') throw errors.VALIDATION({ data: { issues: [SELF_SIGNUP_OFF] } });
    const withoutOffer = input.withoutOffer === true;
    // Not read then, and so no try with a code.
    const code = withoutOffer ? null : input.offer || null;
    if (!(await withinTries(context, 'terms', user.id, code))) {
      throw errors.VALIDATION({ data: { issues: [TOO_MANY_TRIES] } });
    }
    const seats = input.seats ?? 1;
    const wrongSeats = seatsIssue(seats);
    if (wrongSeats) throw errors.VALIDATION({ data: { issues: [wrongSeats] } });
    const platform = platformApi();
    const asked = { planKey: input.planKey, code, seats, withoutOffer };
    const sold = await soldTo(platform, user.email, asked);
    if ('refused' in sold) throw errors.VALIDATION({ data: { issues: [sold.refused] } });
    const { planKey, plan, shown, withoutCode } = sold;
    // Null: no offer, or one that ended since it was found; then a plan it had opened is none either.
    const offer = shown && sold.offer;
    const said = shown?.plan ?? ('name' in plan ? plan : null);
    if (!said) {
      const gone = { path: 'planKey', code: 'plan_not_available' } as const;
      const issue = saleIssue(gone, input.planKey !== undefined);
      throw errors.VALIDATION({ data: { issues: [issue] } });
    }
    const { choice, price, away, ofOffer } = await priceNow(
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
  }),

  start: impl.signup.start.handler(async ({ input, context, errors }) => {
    const user = context.user;
    if (!user) throw errors.UNAUTHENTICATED();
    if (deployMode() !== '') throw errors.VALIDATION({ data: { issues: [SELF_SIGNUP_OFF] } });
    const withoutOffer = input.withoutOffer === true;
    const code = withoutOffer ? null : input.offer || null;
    if (!(await withinTries(context, 'start', user.id, code))) {
      throw errors.VALIDATION({ data: { issues: [TOO_MANY_TRIES] } });
    }
    const seats = input.seats ?? 1;
    const subdomain = input.subdomain.trim().toLowerCase();
    const region = input.region ?? CONTROL_PLANE_REGION;
    const platform = platformApi();
    const issues = signupIssues({ workspaceName: input.workspaceName, subdomain, seats });
    if (input.region !== undefined && !(await regionsOffered(platform)).includes(region)) {
      issues.push(REGION_CLOSED);
    }
    if (issues.length > 0) throw errors.VALIDATION({ data: { issues } });

    const named = input.planKey !== undefined;
    // Everything the plan refuses is refused before the first write.
    const asked = { planKey: input.planKey, code, seats, withoutOffer };
    const sold = await soldTo(platform, user.email, asked);
    if ('refused' in sold) throw errors.VALIDATION({ data: { issues: [sold.refused] } });
    const { planKey, offer } = sold;
    const pays = !offer || offer.cardRequired;
    // Read once: what is compared with `seen` is what is stored below. A trial without a card that sends
    // nothing it saw needs nothing of the payment service, unless its offer has a price of its own: one that
    // cannot be sold starts nothing, so it is asked for.
    const unasked = input.seen || pays ? null : await saleUnasked(planKey, offer?.id);
    const now =
      unasked && unasked.ofOffer === undefined ? unasked : await priceNow(planKey, pays, offer?.id);
    if (input.seen && !stillHolds(input.seen, offer, { away: false, ...now })) {
      throw errors.VALIDATION({ data: { issues: [TERMS_CHANGED] } });
    }
    const priced = input.seen ? now.price !== null : now.choice !== null;
    // An offer whose own price cannot be sold starts no trial either: nothing could be paid after it.
    if ((pays || now.ofOffer !== undefined) && !priced) {
      throw errors.VALIDATION({ data: { issues: [{ path: 'planKey', code: 'no_price' }] } });
    }
    let created: Awaited<ReturnType<typeof platform.signup_create>>;
    try {
      created = await platform.signup_create({
        id: newId(),
        email: user.email,
        userId: user.id,
        companyName: input.workspaceName.trim(),
        subdomain,
        planKey,
        seats,
      });
      // Before the code or the Checkout: a signup that can be paid carries its region.
      if (region !== CONTROL_PLANE_REGION) await platform.signup_set_region(created.id, region);
    } catch (error) {
      const issue = error instanceof PlatformApiError ? PLATFORM_ISSUES[error.code] : undefined;
      if (issue) throw errors.VALIDATION({ data: { issues: [issue] } });
      throw error;
    }
    // Before anything that lasts or reaches anybody: a signup refused here was mailed no code and has no
    // payment page, so it can never go on.
    if (!(await keepPrice(platform, { id: created.id, planKey }, now, input.seen !== undefined))) {
      throw errors.VALIDATION({ data: { issues: [TERMS_CHANGED] } });
    }
    const stored = offer ? await storeOffer(context, created.id, offer) : { trial: null };
    if ('refused' in stored) throw errors.VALIDATION({ data: { issues: [stored.refused] } });
    const { trial } = stored;
    // The offer went since it was compared: nobody is charged at once who was shown a trial, nor gets the
    // price of an offer without the offer. A page that sends nothing it saw goes on at the plan's price.
    if (offer && !trial && (input.seen || now.ofOffer !== undefined)) {
      throw errors.VALIDATION({ data: { issues: [TERMS_CHANGED] } });
    }

    if (trial && !trial.cardRequired) {
      await platform.funnel_track(created.id, null, 'signup_started');
      // The card-less trial: the address is proven first, by a code; no Stripe object exists.
      const sent = await sendSignupCode(created.id, user.email);
      if (sent !== 'sent') throw errors.VALIDATION({ data: { issues: [TOO_MANY_CODES] } });
      return {
        signupId: created.id,
        trial,
        verify: true,
      };
    }
    try {
      await platform.funnel_track(created.id, null, 'signup_started');
      const checkoutUrl = await checkoutOf(context, { id: created.id, seats }, trial?.days);
      if (!trial) return { signupId: created.id, checkoutUrl };
      return {
        signupId: created.id,
        checkoutUrl,
        trial,
        verify: false,
      };
    } catch (error) {
      // No page was handed out: its place is free again and was not one of the places of a day. Were this to
      // fail too, it runs out by itself.
      if (trial) {
        await platform.signup_offer_undo(created.id).catch((failed: unknown) => {
          console.error(
            `signup: the place of ${created.id} was not given back`,
            scrubError(failed),
          );
        });
      }
      // The plan, its price or the offer that opened it went since the check above: no session was made.
      const issue = refusalIssue(error, named);
      if (issue) throw errors.VALIDATION({ data: { issues: [issue] } });
      throw error;
    }
  }),

  verify: impl.signup.verify.handler(async ({ input, context, errors }) => {
    const user = context.user;
    if (!user) throw errors.UNAUTHENTICATED();
    if (deployMode() !== '') throw errors.VALIDATION({ data: { issues: [SELF_SIGNUP_OFF] } });
    const platform = platformApi();
    const found = await ownSignup(platform, input.signupId, user.id);
    if (!found) throw errors.NOT_FOUND();
    if (found.status === 'started') {
      // Before the code, which counts once: a plan that is not sold any more starts no trial.
      try {
        await assertSignupSale(platform, found);
      } catch (error) {
        const issue = refusalIssue(error);
        if (issue) throw errors.VALIDATION({ data: { issues: [issue] } });
        throw error;
      }
    }
    if ((await checkSignupCode(found.id, input.code.trim())) !== 'ok') return { ok: false };

    // The code is used up from here on: a database connection lost now is a 500, not the 503 that
    // asks for the same call again (design part 31, 2.10); no code is accepted a second time.
    return afterSpent('signup.verify', async () => {
      // The address is proven: the trial starts unless the abuse rules of 0643 refuse it.
      if (await platform.signup_mark_trial(found.id, clientAddressHash(context.headers))) {
        await platform.funnel_track(found.id, null, 'trial_started');
        try {
          await provision(found.id, { auth: context.auth });
        } catch (error) {
          // `signup.status` finishes it (`resumeProvision`); the trial itself stands.
          console.error(`signup: provisioning trial ${found.id} failed`, scrubError(error));
        }
      } else {
        await platform.funnel_track(found.id, null, 'trial_refused');
        await noteTrialRefused(found.id);
      }
      return { ok: true };
    });
  }),

  status: impl.signup.status.handler(async ({ input, context, errors }) => {
    const user = context.user;
    if (!user) throw errors.UNAUTHENTICATED();
    if (deployMode() !== '') throw errors.VALIDATION({ data: { issues: [SELF_SIGNUP_OFF] } });
    const platform = platformApi();
    const read = () => ownSignup(platform, input.signupId, user.id);
    let found = await read();
    if (!found) throw errors.NOT_FOUND();
    if (found.status === 'started') {
      const last = lookedLately(found.id);
      if (last?.processing) return PROCESSING;
      const refused = await trialWasRefused(found.id);
      if (last && !refused) return waiting('started');
      const store = context.rateStore ?? rateStore();
      const asked = await store.hit(`signup.status:${user.id}`, STRIPE_ASKS_PER_MINUTE);
      if (!asked.ok) return waiting('started');
      let paid = false;
      if (refused) {
        // The price of an offer is for whoever gets the offer: no page is made at it. The page asks for
        // the terms that hold `withoutOffer`, and a new signup stores the plan's price.
        if (await platform.signup_offer_price(found.id)) {
          throw errors.VALIDATION({ data: { issues: [TERMS_CHANGED] } });
        }
        // A refused card-less trial goes on as a paid signup: its Checkout, without trial days.
        try {
          return { ...waiting('started'), checkoutUrl: await checkoutOf(context, found) };
        } catch (error) {
          const issue = refusalIssue(error);
          if (!issue) throw error;
          if (issue.code === 'payment_processing') {
            noteLooked(found.id, true);
            return PROCESSING;
          }
          paid = issue.code === 'already_paid';
          if (!paid) throw errors.VALIDATION({ data: { issues: [issue] } });
        }
      } else {
        const payment = await paymentOf(found.id);
        if (payment === 'payment_processing') return PROCESSING;
        paid = payment !== null;
      }
      if (paid) found = await read();
      if (!found) throw errors.NOT_FOUND();
    }
    // The workspace lives under TENANT_DOMAIN; without any domain setting, under the request's.
    const host = `${found.subdomain}.${tenantDomain(context.host.replace(/^app\./, ''))}`;
    let place = await placeOf(found, host);
    // Paid but not ready: once it has waited long enough, finish an interrupted provisioning.
    if (!(await ready(found, place, context))) {
      // Where this deployment may not ask whether the workspace is unfinished or its founder was
      // let go, or no workspace is found, nothing is resumed: nobody gets anything back.
      if (found.tenantId && !place?.makes) return waiting(found.status);
      const unfinished = place ? { ...found, region: place.region } : found;
      if (!(await resumeProvision(unfinished, { auth: context.auth }))) {
        return waiting(found.status);
      }
      // The workspace is made: its subscription too, when the paid session's event did not get so far.
      const { id } = found;
      await finishSignupPayment(id).catch((error: unknown) => {
        console.error(`signup: attaching the payment of ${id} failed`, scrubError(error));
      });
      found = await read();
      if (!found) return waiting('paid');
      place = await placeOf(found, host);
      if (!(await ready(found, place, context))) return waiting(found.status);
    }
    if (!found.tenantId || !place) return waiting(found.status);
    provisionDone(found.id);
    // The hand-off carries the sign-in of this session (docs/design/part-05.md 2.9).
    const proof = sessionProof(context.session);
    if (!proof) throw errors.UNAUTHENTICATED();
    // A founder signed in with a passkey, Google or Microsoft reaches the new workspace, whose
    // policy accepts the emailed code only (`founderProof`), but only while the workspace keeps
    // the policy the signup gave it: once an admin stored a policy (version 1 or more), the
    // hand-off carries the founder's proof as it is, and that policy decides (T05S14a F2).
    // A workspace another region serves decides itself: the proof goes as it is, because its policy
    // cannot be read here, and the URL names the signup, by which its redeem knows the founder
    // (`founderAtRedeem`).
    const { region, here } = place;
    const effective = await handoffPolicyFor(found.tenantId, region, context.auth);
    let carried = proof;
    if (effective) {
      const verified = await addressVerified(user.id, context.auth);
      carried = founderProof(effective.policy, proof, verified, effective.version);
    }
    const ticket = await handoffFrom(context.session?.token, user.id, found.tenantId, carried);
    if (!ticket) throw errors.UNAUTHENTICATED();
    const by = here ? '' : `&signup=${found.id}`;
    return {
      status: 'provisioned' as const,
      host,
      handoffUrl: `${origin(context, host)}/api/handoff/redeem?token=${ticket.token}${by}`,
    };
  }),
};
