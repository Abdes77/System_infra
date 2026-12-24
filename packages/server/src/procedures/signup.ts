// `signup` on `app.<domain>` (docs/ARCHITECTURE.md section 12): `start` validates the company
// name and the subdomain, creates the signup, records the funnel event `signup_started`, gives it
// the trial offer it is entitled to (docs/design/part-06.md 4.3) and returns the Checkout URL, or
// for a card-less trial mails a six-digit code instead (no Checkout, no Stripe object); `verify`
// checks that code, then makes the signup a `trial` and provisions it, or (refused) lets it go on
// as a paid one; `status` follows the signup until its workspace exists and then offers the
// hand-off into it, or the Checkout of a refused trial (one, until it is paid: then `payment` says
// that it is being processed). All are for the signed-in user, who becomes the owner; another
// user's signup is "not found".
import {
  isReservedSubdomain,
  type PlatformApi,
  PlatformApiError,
  platformApi,
  type SignupStatus,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { scrubError } from '../adapters/scrub.ts';
import {
  addressVerified,
  checkSignupCode,
  clientAddressHash,
  founderProof,
  handoffPolicy,
  isMember,
  noteTrialRefused,
  sendSignupCode,
  sessionProof,
  trialWasRefused,
} from '../auth/index.ts';
import { afterSpent } from '../auth/unavailable.ts';
import {
  BillingError,
  createCheckout,
  finishSignupPayment,
  PLAN_KEY,
  signupPayment,
} from '../billing/index.ts';
import { deployMode, tenantDomain } from '../domain.ts';
import { rateStore } from '../limits/rate.ts';
import type { RequestContext } from '../middleware/context.ts';
import { provision, provisionDone, provisionState, resumeProvision } from '../provision.ts';
import { impl } from './base.ts';

const SUBDOMAIN = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const NAME_MAX = 100;
const SEATS_MAX = 100_000;

type Issue = { path: string; code: string };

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

/** What `signup_create` refuses, as an issue. */
const PLATFORM_ISSUES: Record<string, Issue> = {
  INVALID_SUBDOMAIN: { path: 'subdomain', code: 'invalid' },
  RESERVED_SUBDOMAIN: { path: 'subdomain', code: 'reserved' },
  SUBDOMAIN_TAKEN: { path: 'subdomain', code: 'taken' },
  UNKNOWN_PLAN: { path: 'planKey', code: 'unknown' },
  INVALID_SEATS: { path: 'seats', code: 'out_of_range' },
};

const isLocal = (hostname: string): boolean =>
  hostname === 'localhost' || hostname.endsWith('.localhost');

/** `scheme://host[:port]` of the host a request came on, then the same port for `hostname`. */
function origin(context: RequestContext, hostname: string): string {
  const own = context.headers.get('host') ?? context.host;
  const port = /:(\d+)$/.exec(own)?.[1];
  const local = isLocal(context.host);
  return `${local ? 'http' : 'https'}://${hostname}${port ? `:${port}` : ''}`;
}

/**
 * Whether a signup's workspace is ready for its owner: provisioned to the end and the owner a member
 * of the organization.
 */
async function ready(
  found: { status: string; tenantId: string | null; userId: string | null },
  context: RequestContext,
): Promise<boolean> {
  if (found.status !== 'provisioned' || !found.tenantId || !found.userId) return false;
  if (!(await isMember(found.tenantId, found.userId, context.auth))) return false;
  return (await provisionState(found.tenantId)) === 'done';
}

/**
 * The trial a new signup gets, stored on it: `trial_offer_resolve` always runs (a plan offer and a
 * prospect offer apply without a code), then `signup_set_offer` checks it again. Null: no trial,
 * and the signup goes on exactly as one without offer. An offer that stopped being valid in
 * between is no offer either. `cardRequired` false: the card-less trial, a code step and no
 * Checkout.
 */
async function trialOf(
  platform: PlatformApi,
  signup: { id: string; planKey: string },
  code: string | null,
  email: string,
): Promise<{ days: number; cardRequired: boolean } | null> {
  const offer = await platform.trial_offer_resolve(signup.planKey, code, email);
  if (!offer) return null;
  try {
    await platform.signup_set_offer(signup.id, offer.id);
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

/** The signup of the signed-in user by its id; null for an unknown or another user's one. */
async function ownSignup(platform: PlatformApi, signupId: string, userId: string) {
  if (!/^[0-9a-f-]{36}$/.test(signupId)) return null;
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
  start: impl.signup.start.handler(async ({ input, context, errors }) => {
    const user = context.user;
    if (!user) throw errors.UNAUTHENTICATED();
    if (deployMode() !== '') throw errors.VALIDATION({ data: { issues: [SELF_SIGNUP_OFF] } });
    const seats = input.seats ?? 1;
    const subdomain = input.subdomain.trim().toLowerCase();
    const issues = signupIssues({ workspaceName: input.workspaceName, subdomain, seats });
    if (issues.length > 0) throw errors.VALIDATION({ data: { issues } });

    const platform = platformApi();
    let created: Awaited<ReturnType<typeof platform.signup_create>>;
    try {
      created = await platform.signup_create({
        id: newId(),
        email: user.email,
        userId: user.id,
        companyName: input.workspaceName.trim(),
        subdomain,
        planKey: input.planKey ?? PLAN_KEY,
        seats,
      });
    } catch (error) {
      const issue = error instanceof PlatformApiError ? PLATFORM_ISSUES[error.code] : undefined;
      if (issue) throw errors.VALIDATION({ data: { issues: [issue] } });
      throw error;
    }
    await platform.funnel_track(created.id, null, 'signup_started');
    const trial = await trialOf(platform, created, input.offer || null, user.email);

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
      if (error instanceof BillingError) {
        throw errors.VALIDATION({ data: { issues: [{ path: 'planKey', code: error.reason }] } });
      }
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
          if (!(error instanceof BillingError)) throw error;
          if (error.reason === 'payment_processing') {
            noteLooked(found.id, true);
            return PROCESSING;
          }
          paid = error.reason === 'already_paid';
          const issues = [{ path: 'planKey', code: error.reason }];
          if (!paid) throw errors.VALIDATION({ data: { issues } });
        }
      } else {
        const payment = await paymentOf(found.id);
        if (payment === 'payment_processing') return PROCESSING;
        paid = payment !== null;
      }
      if (paid) found = await read();
      if (!found) throw errors.NOT_FOUND();
    }
    // Paid but not ready: once it has waited long enough, finish an interrupted provisioning.
    if (!(await ready(found, context))) {
      if (!(await resumeProvision(found, { auth: context.auth }))) {
        return waiting(found.status);
      }
      // The workspace is made: its subscription too, when the paid session's event did not get so far.
      const { id } = found;
      await finishSignupPayment(id).catch((error: unknown) => {
        console.error(`signup: attaching the payment of ${id} failed`, scrubError(error));
      });
      found = await read();
      if (!found || !(await ready(found, context))) return waiting(found?.status ?? 'paid');
    }
    if (!found.tenantId) return waiting(found.status);
    provisionDone(found.id);
    // The workspace lives under TENANT_DOMAIN; without any domain setting, under the request's.
    const host = `${found.subdomain}.${tenantDomain(context.host.replace(/^app\./, ''))}`;
    // The hand-off carries the sign-in of this session (docs/design/part-05.md 2.9).
    const proof = sessionProof(context.session);
    if (!proof) throw errors.UNAUTHENTICATED();
    // A founder signed in with a passkey, Google or Microsoft reaches the new workspace, whose
    // policy accepts the emailed code only (`founderProof`), but only while the workspace keeps
    // the policy the signup gave it: once an admin stored a policy (version 1 or more), the
    // hand-off carries the founder's proof as it is, and that policy decides (T05S14a F2).
    const { policy, version } = await handoffPolicy(found.tenantId, context.auth);
    const verified = await addressVerified(user.id, context.auth);
    const carried = founderProof(policy, proof, verified, version);
    const ticket = await platform.signin_handoff_create(user.id, found.tenantId, carried);
    return {
      status: 'provisioned' as const,
      host,
      handoffUrl: `${origin(context, host)}/api/handoff/redeem?token=${ticket.token}`,
    };
  }),
};
