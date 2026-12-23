// `signup` on `app.<domain>` (docs/ARCHITECTURE.md section 12): `regions` names the regions a new
// workspace may choose; `start` validates the company name, the subdomain and the region, creates
// the signup, stores its region (before anything can be paid), records the funnel event
// `signup_started`, gives it the trial offer it is entitled to (docs/design/part-06.md 4.3) and
// returns the Checkout URL, or for a card-less trial mails a six-digit code instead (no Checkout,
// no Stripe object); `verify` checks that code, then makes the signup a `trial` and provisions it,
// or (refused) lets it go on as a paid one; `status` follows the signup until its workspace exists
// and then offers the hand-off into it, or the Checkout of a refused trial. All are for the
// signed-in user, who becomes the owner; another user's signup is "not found".
import {
  CONTROL_PLANE_REGION,
  isRegionalDeployment,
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
  handoffPolicyFor,
  isMember,
  noteTrialRefused,
  sendSignupCode,
  sessionProof,
  trialWasRefused,
} from '../auth/index.ts';
import { afterSpent } from '../auth/unavailable.ts';
import { BillingError, createCheckout, PLAN_KEY } from '../billing/index.ts';
import { deployMode, resolveWorkspace, tenantDomain } from '../domain.ts';
import type { RequestContext } from '../middleware/context.ts';
import { provision, provisionDone, provisionState, resumeProvision } from '../provision.ts';
import { servedHere } from '../regions/guard.ts';
import { regionsOffered } from '../regions/offered.ts';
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
  regions: impl.signup.regions.handler(async ({ context, errors }) => {
    if (!context.user) throw errors.UNAUTHENTICATED();
    const offered = await regionsOffered(platformApi());
    return { regions: offered.map((id) => ({ id, default: id === CONTROL_PLANE_REGION })) };
  }),

  start: impl.signup.start.handler(async ({ input, context, errors }) => {
    const user = context.user;
    if (!user) throw errors.UNAUTHENTICATED();
    if (deployMode() !== '') throw errors.VALIDATION({ data: { issues: [SELF_SIGNUP_OFF] } });
    const seats = input.seats ?? 1;
    const subdomain = input.subdomain.trim().toLowerCase();
    const region = input.region ?? CONTROL_PLANE_REGION;
    const platform = platformApi();
    const issues = signupIssues({ workspaceName: input.workspaceName, subdomain, seats });
    if (input.region !== undefined && !(await regionsOffered(platform)).includes(region)) {
      issues.push(REGION_CLOSED);
    }
    if (issues.length > 0) throw errors.VALIDATION({ data: { issues } });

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
      // Before the code or the Checkout: a signup that can be paid carries its region.
      if (region !== CONTROL_PLANE_REGION) await platform.signup_set_region(created.id, region);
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
    // A refused card-less trial goes on as a paid signup: its Checkout, without trial days.
    if (found.status === 'started' && (await trialWasRefused(found.id))) {
      try {
        return { ...waiting('started'), checkoutUrl: await checkoutOf(context, found) };
      } catch (error) {
        if (error instanceof BillingError) {
          throw errors.VALIDATION({ data: { issues: [{ path: 'planKey', code: error.reason }] } });
        }
        throw error;
      }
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
    // A workspace another region serves decides itself: the proof goes as it is where its policy
    // cannot be read here, and the URL names the signup, by which its redeem knows the founder
    // (`founderAtRedeem`), also where a policy was computed from this deployment's own methods.
    const { region, here } = place;
    const effective = await handoffPolicyFor(found.tenantId, region, context.auth);
    let carried = proof;
    if (effective) {
      const verified = await addressVerified(user.id, context.auth);
      carried = founderProof(effective.policy, proof, verified, effective.version);
    }
    const ticket = await platform.signin_handoff_create(user.id, found.tenantId, carried);
    const by = here ? '' : `&signup=${found.id}`;
    return {
      status: 'provisioned' as const,
      host,
      handoffUrl: `${origin(context, host)}/api/handoff/redeem?token=${ticket.token}${by}`,
    };
  }),
};
