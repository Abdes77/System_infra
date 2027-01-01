// `signup` on `app.<domain>` (docs/ARCHITECTURE.md section 12): `regions` names the regions a new
// workspace may choose; `start` validates the company name, the subdomain and the region, judges the
// plan and the seats as `billing.checkout` does (`judgeSale` in ../billing/sale.ts), all before the
// first write, then creates the signup, stores its region (before anything can be paid), records the
// funnel event `signup_started`, gives it the trial offer it is entitled to (docs/design/part-06.md
// 4.3) and returns the Checkout URL, or for a card-less trial mails a six-digit code instead (no
// Checkout, no Stripe object); `verify` checks that code, then makes the signup a `trial` and
// provisions it, or (refused) lets it go on as a paid one; `status` follows the signup until its
// workspace exists and then offers the hand-off into it, or the Checkout of a refused trial (one,
// until it is paid: then `payment` says that it is being processed). All are for the signed-in user,
// who becomes the owner; another user's signup is "not found".
import {
  CONTROL_PLANE_REGION,
  isRegionalDeployment,
  isReservedSubdomain,
  type PlatformApi,
  PlatformApiError,
  platformApi,
  type SeatBounds,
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
  assertSignupSale,
  BillingError,
  createCheckout,
  finishSignupPayment,
  judgeSale,
  PLAN_KEY,
  priceObjectOf,
  SaleError,
  type SaleRefusal,
  signupPayment,
  stripeClient,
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
  if (!Number.isInteger(input.seats) || input.seats < 1 || input.seats > SEATS_MAX) {
    issues.push({ path: 'seats', code: 'out_of_range' });
  }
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
  return error instanceof BillingError ? { path: 'planKey', code: error.reason } : null;
}

/**
 * How many signups one user may start in a minute, how many of them with an offer code, and how many
 * tries with a code may come from one client address, whoever is signed in: an account costs a mail
 * address only, so the limit per user alone holds nobody who guesses codes. An office behind one address
 * shares the last one: sixty people a minute who each send their code once, or three who reach their own
 * limit. Every call is counted before anything is looked up, whatever plan or code it names, and above
 * any of the limits there is one answer: neither the count nor the refusal tells that a plan or a code exists. Without a code
 * only an offer for the caller's own proven address can count, so there is nothing to try.
 */
export const STARTS_PER_MINUTE = 60;
export const OFFER_TRIES_PER_MINUTE = 20;
export const OFFER_TRIES_PER_ADDRESS = 60;
export const TOO_MANY_TRIES: Issue = { path: 'signup', code: 'too_many_tries' };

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

/**
 * The offer `trial_offer_resolve` gave a new signup, stored on it: `signup_set_offer` checks it again,
 * and one that stopped being valid in between is no offer (null), so the signup goes on without a
 * trial. `cardRequired` false: the card-less trial, a code step and no Checkout.
 */
async function storeOffer(
  platform: PlatformApi,
  signupId: string,
  offer: TrialOfferMatch,
): Promise<{ days: number; cardRequired: boolean } | null> {
  try {
    await platform.signup_set_offer(signupId, offer.id);
  } catch (error) {
    if (error instanceof PlatformApiError && error.code === 'OFFER_NOT_VALID') return null;
    throw error;
  }
  return { days: offer.days, cardRequired: offer.cardRequired };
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

  start: impl.signup.start.handler(async ({ input, context, errors }) => {
    const user = context.user;
    if (!user) throw errors.UNAUTHENTICATED();
    if (deployMode() !== '') throw errors.VALIDATION({ data: { issues: [SELF_SIGNUP_OFF] } });
    const code = input.offer || null;
    const store = context.rateStore ?? rateStore();
    const within = async (bucket: string, limit: number) =>
      (await store.hit(`signup.${bucket}`, limit)).ok;
    // A request without an address our proxies wrote (`proxiedClientIp`) is not counted here: the host
    // always sends one, only local runs and tests come without (as ../middleware/route-limiter.ts), and
    // they are not one office. An address the caller names himself (`x-real-ip`) is none. The two limits
    // per user hold all the same, and the trials of `verify` do count such requests, all together.
    const address = proxiedClientIp(context.headers) && clientAddressHash(context.headers);
    if (
      !(await within(`start:${user.id}`, STARTS_PER_MINUTE)) ||
      (code && !(await within(`offer:${user.id}`, OFFER_TRIES_PER_MINUTE))) ||
      (code && address && !(await within(`address:${address}`, OFFER_TRIES_PER_ADDRESS)))
    ) {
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

    const planKey = input.planKey ?? PLAN_KEY;
    const named = input.planKey !== undefined;
    // Everything the plan refuses is refused before the first write.
    const judged = await judgeSale<SeatBounds>(platform, {
      planKey,
      seats,
      opened: () => platform.plan_by_offer(planKey, code, user.email),
    });
    if ('refused' in judged) {
      throw errors.VALIDATION({ data: { issues: [saleIssue(judged.refused, named)] } });
    }
    // Always asked: a plan offer and a prospect offer apply without a code. Null: no trial.
    const offer = await platform.trial_offer_resolve(planKey, code, user.email);
    const pays = !offer || offer.cardRequired;
    if (pays && !(await priceObjectOf(stripeClient(), planKey, { fresh: true }))) {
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
    await platform.funnel_track(created.id, null, 'signup_started');
    const trial = offer && (await storeOffer(platform, created.id, offer));

    if (trial && !trial.cardRequired) {
      // The card-less trial: the address is proven first, by a code; no Stripe object exists.
      const sent = await sendSignupCode(created.id, user.email);
      if (sent !== 'sent') throw errors.VALIDATION({ data: { issues: [TOO_MANY_CODES] } });
      return {
        signupId: created.id,
        trial: { days: trial.days, cardRequired: false },
        verify: true,
      };
    }
    try {
      const checkoutUrl = await checkoutOf(context, { id: created.id, seats }, trial?.days);
      if (!trial) return { signupId: created.id, checkoutUrl };
      return {
        signupId: created.id,
        checkoutUrl,
        trial: { days: trial.days, cardRequired: true },
        verify: false,
      };
    } catch (error) {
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
