// `signup` on `app.<domain>` (docs/ARCHITECTURE.md section 12): `start` validates the company
// name and the subdomain, creates the signup, records the funnel event `signup_started`, gives it
// the trial offer it is entitled to (docs/design/part-06.md 4.3) and returns the Checkout URL;
// `status` follows the signup until its workspace exists and then offers the hand-off into it.
// Both are for the signed-in user, who becomes the owner; another user's signup is "not found".
import {
  isReservedSubdomain,
  type PlatformApi,
  PlatformApiError,
  platformApi,
  type SignupStatus,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { isMember } from '../auth/index.ts';
import { BillingError, createCheckout, PLAN_KEY } from '../billing/index.ts';
import { deployMode, tenantDomain } from '../domain.ts';
import type { RequestContext } from '../middleware/context.ts';
import { provisionDone, resumeProvision } from '../provision.ts';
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
 * Whether a signup's workspace is ready for its owner: provisioned (the tenant exists) and the
 * owner a member of the organization.
 */
async function ready(
  found: { status: string; tenantId: string | null; userId: string | null },
  context: RequestContext,
): Promise<boolean> {
  if (found.status !== 'provisioned' || !found.tenantId || !found.userId) return false;
  return isMember(found.tenantId, found.userId, context.auth);
}

/**
 * The trial with card a new signup gets, stored on it: `trial_offer_resolve` always runs (a plan
 * offer and a prospect offer apply without a code), then `signup_set_offer` checks it again. Null:
 * no trial, and the signup goes on exactly as one without offer. An offer without card is the
 * card-less trial of step T06BS07b (a code step, no Checkout); until it exists such an offer is
 * treated as no offer. An offer that stopped being valid in between is no offer either.
 */
async function cardTrial(
  platform: PlatformApi,
  signup: { id: string; planKey: string },
  code: string | null,
  email: string,
): Promise<{ days: number } | null> {
  const offer = await platform.trial_offer_resolve(signup.planKey, code, email);
  if (!offer?.cardRequired) return null;
  try {
    await platform.signup_set_offer(signup.id, offer.id);
  } catch (error) {
    if (error instanceof PlatformApiError && error.code === 'OFFER_NOT_VALID') return null;
    throw error;
  }
  return { days: offer.days };
}

/**
 * The answer while the workspace is not ready; a provisioned tenant without its owner is `paid`,
 * and so is a `trial` (migration 0643) until T06BS07b gives it its own answer.
 */
const waiting = (status: SignupStatus) => ({
  status: status === 'started' ? ('started' as const) : ('paid' as const),
  host: null,
  handoffUrl: null,
});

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
    const trial = await cardTrial(platform, created, input.offer || null, user.email);

    const app = origin(context, context.host);
    try {
      const checkout = await createCheckout({
        signupId: created.id,
        seats,
        successUrl: `${app}/signup/done?signupId=${created.id}`,
        cancelUrl: `${app}/signup?cancelled=1`,
        ...(trial ? { trialDays: trial.days } : {}),
      });
      if (!trial) return { signupId: created.id, checkoutUrl: checkout.url };
      return {
        signupId: created.id,
        checkoutUrl: checkout.url,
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

  status: impl.signup.status.handler(async ({ input, context, errors }) => {
    const user = context.user;
    if (!user) throw errors.UNAUTHENTICATED();
    if (deployMode() !== '') throw errors.VALIDATION({ data: { issues: [SELF_SIGNUP_OFF] } });
    const platform = platformApi();
    const read = () =>
      /^[0-9a-f-]{36}$/.test(input.signupId) ? platform.signup_get(input.signupId) : null;
    let found = await read();
    if (!found || found.userId !== user.id) throw errors.NOT_FOUND();
    // Paid but not ready: once it has waited long enough, finish an interrupted provisioning.
    if (!(await ready(found, context))) {
      if (!(await resumeProvision(found, { auth: context.auth }))) {
        return waiting(found.status);
      }
      found = await read();
      if (!found || !(await ready(found, context))) return waiting(found?.status ?? 'paid');
    }
    if (!found.tenantId) return waiting(found.status);
    provisionDone(found.id);
    // The workspace lives under TENANT_DOMAIN; without any domain setting, under the request's.
    const host = `${found.subdomain}.${tenantDomain(context.host.replace(/^app\./, ''))}`;
    const ticket = await platform.handoff_create(user.id, found.tenantId);
    return {
      status: 'provisioned' as const,
      host,
      handoffUrl: `${origin(context, host)}/api/handoff/redeem?token=${ticket.token}`,
    };
  }),
};
