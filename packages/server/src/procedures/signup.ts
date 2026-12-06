// `signup` on `app.<domain>` (docs/ARCHITECTURE.md section 12): `start` validates the company
// name and the subdomain, creates the signup, records the funnel event `signup_started` and
// returns the Checkout URL; `status` follows the signup until its workspace exists and then
// offers the hand-off into it. Both are for the signed-in user, who becomes the owner; another
// user's signup is "not found".
import { PlatformApiError, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { isMember } from '../auth/index.ts';
import { BillingError, createCheckout, PLAN_KEY } from '../billing/index.ts';
import { appDomain } from '../domain.ts';
import type { RequestContext } from '../middleware/context.ts';
import { impl } from './base.ts';

const SUBDOMAIN = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const RESERVED = new Set(['admin', 'app', 'api', 'www', 'staging']);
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
  else if (RESERVED.has(input.subdomain)) issues.push({ path: 'subdomain', code: 'reserved' });
  if (!Number.isInteger(input.seats) || input.seats < 1 || input.seats > SEATS_MAX) {
    issues.push({ path: 'seats', code: 'out_of_range' });
  }
  return issues;
}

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

export const signup = {
  start: impl.signup.start.handler(async ({ input, context, errors }) => {
    const user = context.user;
    if (!user) throw errors.UNAUTHENTICATED();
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

    const app = origin(context, context.host);
    try {
      const checkout = await createCheckout({
        signupId: created.id,
        seats,
        successUrl: `${app}/signup/done?signupId=${created.id}`,
        cancelUrl: `${app}/signup?cancelled=1`,
      });
      return { signupId: created.id, checkoutUrl: checkout.url };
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
    const platform = platformApi();
    const found = /^[0-9a-f-]{36}$/.test(input.signupId)
      ? await platform.signup_get(input.signupId)
      : null;
    if (!found || found.userId !== user.id) throw errors.NOT_FOUND();
    if (found.status !== 'provisioned' || !found.tenantId) {
      return { status: found.status, host: null, handoffUrl: null };
    }
    // Provisioned means the tenant exists; the hand-off waits until the owner is a member too.
    if (!(await isMember(found.tenantId, user.id, context.auth))) {
      return { status: 'paid' as const, host: null, handoffUrl: null };
    }
    const host = `${found.subdomain}.${appDomain(context.host.replace(/^app\./, ''))}`;
    const ticket = await platform.handoff_create(user.id, found.tenantId);
    return {
      status: 'provisioned' as const,
      host,
      handoffUrl: `${origin(context, host)}/api/handoff/redeem?token=${ticket.token}`,
    };
  }),
};
