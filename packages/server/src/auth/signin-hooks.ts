// The session hooks of the client sign-in instance (docs/design/part-05.md 4.2 and 4.3;
// docs/contracts/tenancy.md §6.1, §6.4, §6.6). `databaseHooks.session.create.before` is the one
// place every new session passes, whatever route or server call creates it, so the rules live
// here and not per route:
//
// 1. §6.1, as before: the tenant of the request's hostname (a server call without a request gives
//    its own) and the normalised host.
// 2. The methods: from the route that creates the session (`methodsOfRoute`), never from input; a
//    server call gives them (a support session: `{support}`). `sso` comes from such a call only
//    (`createSsoSession`): never without a tenant and host, never through a hand-off (§6.9).
// 3. Rule R-A: a person with an authenticator and no second factor in `methods` is refused.
// 4. A session a route creates or replaces on a tenant host: the tenant's network allow-list must
//    hold the request's address (else `NETWORK_NOT_ALLOWED`, §6.2). The second layer behind the
//    app's `networkGate`, so no later route can forget it. A server call carries no address: the
//    hand-off's route checks. Then the host's policy (`policyOf`) must accept the first factor
//    (else `method_not_allowed`). Where it requires company sign-on of this person (`mustUseSso`),
//    only `sso` will do (`sso_required`).
// 5. Rule R-B (design 2.10): on a host whose policy requires a second factor, a session without
//    one is enrolment-only (`pending = 'second-factor'`) when it comes from the emailed code or a
//    password; from anywhere else (a hand-off, a provider) it is refused. Otherwise `pending` null.
// 6. `authenticated_at` now; `remember` from the header `x-erp-remember: 1`, only where the policy
//    offers it; the limits from `limitsFor`.
//
// `databaseHooks.session.create.after` reads the policy's `version` again and deletes the session
// when it changed since the before hook read it (the race with a policy change), when company
// sign-on is required of the person by now (a domain verified, a connection switched on meanwhile),
// or when that read fails.
//
// The second factor (design 2.10, T05S08a): after a challenge the methods are the first factor of
// the step cookie (./signin-step.ts, checked to be this person's) plus `totp` or `backup-code`; a
// missing or foreign step means "sign in again". Where the library replaces the request's session
// (the first enrolment code, removing the authenticator) the new row keeps the old one's sign-in
// time, tenant, host and limits, never its hand-off or support mark.
//
// The request hooks of design 4.3 (`hooks.before` and `hooks.after` of ./instance.ts):
// `gateSession` keeps a session without the second factor its person has, and an enrolment-only
// session, away from every allowed route that works inside a session but enrolment;
// `guardBodies` refuses bodies the product never sends; `passwordRules` checks a new password
// before the library spends the emailed code on it; `guardSecondFactor` keeps support sessions and
// sessions of another address away from the authenticator and asks a fresh sign-in to change it;
// `sendSecurityNotice` tells the person after a password was set; `secondFactorAfter` writes and
// clears the step cookie, ends the person's weak sessions at enrolment and sends the authenticator
// notices; `guardPasskey` keeps support sessions and sessions of another address away from
// registering and deleting passkeys, and `passkeyAfter` adds `passkey` to the registering session
// and sends the passkey notices (design 2.11). The password limit is `limitPasswordTries` of
// ./rate-limit.ts. None of them logs anything of the body.
//
// Google and Microsoft (design 2.13, T05S13): `guardSocialStart` lets `POST /sign-in/social` carry
// only a provider that is deployed and configured and a `callbackURL` that is a path (rule 5);
// `socialStartAfter` writes the step cookie with the stay-signed-in choice, which the session hook
// reads back at the callback; `providerUserCreate` creates no person from an address the provider
// did not assert as verified (rule 1; the library's linking rule refuses the link to a known
// person itself: `requireLocalEmailVerified`, rules 1 and 3); `providerAccountCreate` links no
// account to a person who has an authenticator (rule 6, R-A, which the session hook enforces for a
// known account too). A refusal at the callback ends at the platform's `/login` with its code and
// message (the library's `onAPIError.errorURL`).
import { ERRORS } from '@erp/api-contract';
import { normaliseHost, platformApi } from '@erp/db';
import { ORPCError } from '@orpc/server';
import { APIError } from 'better-auth/api';
import { scrubError } from '../adapters/scrub.ts';
import { resolveWorkspace } from '../domain.ts';
import { networkRefuses } from '../network-policy.ts';
import { SSO_METHOD } from '../sso/connections.ts';
import {
  limitsFor,
  mustUseSso,
  type PolicyOf,
  type PolicyUser,
  policyOf,
  survivesMethodCut,
  tenantFeaturesOf,
} from './signin-policy.ts';
import {
  assertFreshSignIn,
  BACKUP_CODES_ROUTE,
  CALLBACK_PROVIDERS,
  CALLBACK_ROUTE,
  CHALLENGE_ROUTES,
  CHALLENGE_VERIFY_ROUTES,
  DISABLE_ROUTE,
  ENABLE_ROUTE,
  firstFactorOf,
  firstFactorOfRoute,
  hasSecondFactor,
  methodsOfRoute,
  NULL_IDLE_SECONDS,
  NULL_METHODS,
  REMEMBER_HEADER,
  REPLACE_ROUTES,
  readSessionSignin,
  type SessionRowLike,
  type SessionUserLike,
  SUPPORT_METHOD,
  sessionState,
  VERIFY_BACKUP_CODE_ROUTE,
  VERIFY_TOTP_ROUTE,
} from './signin-session.ts';
import {
  type CookieWriter,
  clearStep,
  hasStepCookie,
  readStep,
  type SigninStep,
  stepIsFor,
  stepIsForProvider,
  writeProviderStep,
  writeStep,
} from './signin-step.ts';
import type { AuthDeps, SecurityNotice } from './types.ts';
import { noting } from './unavailable.ts';

/** The context the library passes to its hooks, as far as these hooks read it. */
export interface SessionHookContext {
  path?: string;
  params?: Record<string, string | undefined>;
  request?: Request | undefined;
  headers?: Headers | undefined;
  context?: {
    session?: { session?: SessionRowLike | null } | null;
    internalAdapter?: SessionAdapter;
    /** The library's adapter, to read the person's authenticator (model `twoFactor`). */
    adapter?: {
      findOne<T>(input: {
        model: string;
        where: { field: string; value: string }[];
      }): Promise<T | null>;
    };
  };
}

/** The library's internal adapter, as far as these hooks use it. */
export interface SessionAdapter {
  /** The user row; `twoFactorEnabled` is the two-factor plugin's field. */
  findUserById(userId: string): Promise<object | null>;
  deleteSession(token: string): Promise<unknown>;
  /** Used to take back an enrolment whose session is refused. */
  updateUser?(userId: string, data: { twoFactorEnabled: boolean }): Promise<unknown>;
}

/** The hostname of the request a hook runs for, or null for a call from server code. */
export function hostOf(
  ctx: { request?: Request | undefined; headers?: Headers | undefined } | null | undefined,
): string | null {
  if (ctx?.request) return new URL(ctx.request.url).host;
  return ctx?.headers?.get('host') ?? null;
}

/**
 * §6.1: the tenant `resolveTenant` gives for the request's hostname (none on app.<domain>), through
 * `resolveWorkspace`, so a platform host of test hosting never carries one.
 */
export async function tenantOfHost(host: string): Promise<string | null> {
  return (await resolveWorkspace(host))?.tenantId ?? null;
}

/** The value of a request header in the hook's context. */
function headerOf(
  ctx: { request?: Request | undefined; headers?: Headers | undefined } | null | undefined,
  name: string,
): string | null {
  return ctx?.request?.headers.get(name) ?? ctx?.headers?.get(name) ?? null;
}

/** Whether `method` is a first factor the policy accepts. */
const acceptsFirst = (policy: { methods: readonly string[] }, method: string): boolean =>
  firstFactorOf([method]) !== null && policy.methods.includes(method);

/** A refusal of the session hook: the library answers 403 and creates no session. */
const refuse = (code: string, message: string): APIError =>
  new APIError('FORBIDDEN', { code, message });

const refuseWithoutSso = (): APIError =>
  refuse('sso_required', 'this workspace requires single sign-on for your address');

/** The values a server call gives (`createHandoffSession`, `createSupportSession`, `createSsoSession`). */
interface Given extends SessionRowLike {
  userId: string;
  tenantId?: string | null;
  host?: string | null;
  handoffId?: string | null;
}

/** The session a request already has, as the library hands it to the hook. */
interface OldSession extends SessionRowLike {
  tenantId?: string | null;
  host?: string | null;
}

/** The step-up of design 2.7 for the routes that change the authenticator (15 minutes). */
export const SECOND_FACTOR_FRESH_SECONDS = 15 * 60;

/** What the before hook read of a session it let through, for the after hook (by token). */
interface Seen {
  tenantId: string;
  version: number;
  /** The person, when the session holds no `sso`: the after hook asks `mustUseSso` again. */
  withoutSso: PolicyUser | null;
  at: number;
}

/** Whether the person's authenticator is confirmed by now (its first code was right). */
async function authenticatorConfirmed(
  ctx: SessionHookContext | null | undefined,
  userId: string,
): Promise<boolean> {
  const found = await ctx?.context?.adapter?.findOne<{ verified?: boolean | null }>({
    model: 'twoFactor',
    where: [{ field: 'userId', value: userId }],
  });
  return found?.verified === true;
}

/** A before hook whose insert failed never reaches the after hook: its entry goes after a minute. */
const SEEN_MS = 60_000;

/**
 * The before and after hooks of `databaseHooks.session.create`. `adapterOf` gives the library's
 * internal adapter for a server call, which has no hook context.
 */
export function sessionCreateHooks(
  deps: Pick<AuthDeps, 'tenantFeatures' | 'builtMethods'>,
  adapterOf: () => Promise<SessionAdapter>,
  tenantOf: (host: string) => Promise<string | null> = tenantOfHost,
) {
  const seen = new Map<string, Seen>();
  const remember = (token: string | undefined, entry: Omit<Seen, 'at'>): void => {
    if (!token) return;
    const now = Date.now();
    for (const [key, value] of seen) if (now - value.at > SEEN_MS) seen.delete(key);
    seen.set(token, { ...entry, at: now });
  };
  const adapter = async (ctx: SessionHookContext | null | undefined): Promise<SessionAdapter> =>
    ctx?.context?.internalAdapter ?? adapterOf();

  async function before(session: Record<string, unknown>, rawCtx: unknown) {
    const ctx = rawCtx as SessionHookContext | null | undefined;
    const given = session as unknown as Given;
    const now = new Date();
    // 1. §6.1: a request's own host always wins; only server code without a request (the
    // hand-off, ./handoff.ts) gives the tenant and host itself; a server call gives none: null.
    // Where the library replaces the request's own session, the new row stays bound to the
    // tenant and host of the old one, whatever host the request came to.
    const route = ctx?.path;
    const old = (ctx?.context?.session?.session ?? null) as OldSession | null;
    const replacing =
      old !== null && route !== undefined && REPLACE_ROUTES.includes(route) ? old : null;
    const requestHost = hostOf(ctx);
    let tenantId: string | null;
    let host: string | null;
    if (replacing) {
      tenantId = replacing.tenantId ?? null;
      host = replacing.host ?? null;
    } else {
      tenantId = requestHost ? await tenantOf(requestHost) : (given.tenantId ?? null);
      const named = requestHost ?? given.host ?? null;
      host = named ? normaliseHost(named) || null : null;
    }
    const base = { ...session, tenantId, host };

    // A server call is one without a route: the library's endpoints all have a path.
    if (route === undefined) {
      if (given.supportStaffId) {
        // A support session: outside the policy, its one-hour end kept as the caller gave it.
        return {
          data: {
            ...base,
            methods: [SUPPORT_METHOD],
            authenticatedAt: now,
            remember: false,
            idleSeconds: null,
            absoluteExpiresAt: null,
            pending: null,
          },
        };
      }
    }
    // A support session never changes the person's authenticator (`guardSecondFactor` refuses it
    // before the library; this is the second layer).
    if (replacing?.supportStaffId) {
      throw refuse('support_not_allowed', 'a support session cannot change the authenticator');
    }

    // The person, with whether they have an authenticator and their address.
    const user = (await (await adapter(ctx)).findUserById(given.userId)) as {
      email?: string | null;
      twoFactorEnabled?: boolean | null;
    } | null;

    // 2. The methods. After a challenge, the first factor comes from the step cookie, and only
    // when it was written for this person's address.
    let step: SigninStep | null = null;
    if (route !== undefined && old === null && CHALLENGE_VERIFY_ROUTES.includes(route)) {
      const read = readStep(headerOf(ctx, 'cookie'), now);
      step = read && stepIsFor(read, user?.email) ? read : null;
    }
    // At a Google or Microsoft callback, the step `socialStartAfter` wrote at the start of this
    // provider's sign-in: it carries the stay-signed-in choice across the redirect, nothing else.
    if (route === CALLBACK_ROUTE && old === null) {
      const read = readStep(headerOf(ctx, 'cookie'), now);
      step = read && stepIsForProvider(read, ctx?.params?.id) ? read : null;
    }
    let methods: string[] | null;
    if (route === undefined) {
      methods = given.methods ? [...given.methods] : null;
    } else {
      methods = methodsOfRoute(route, ctx?.params, old, step);
      if (methods === null && old === null && CHALLENGE_VERIFY_ROUTES.includes(route)) {
        throw refuse('sign_in_again', 'the first step of this sign-in is missing: sign in again');
      }
      if (methods === null) {
        throw refuse('method_not_allowed', 'this route does not create a session');
      }
    }
    // The null rules (design 3.1): a server call without methods counts as an emailed code.
    const effective = methods ?? [...NULL_METHODS];
    // §6.9: a single sign-on is for one tenant's host, never the platform address nor a hand-off.
    if (
      effective.includes(SSO_METHOD) &&
      (tenantId === null || host === null || given.handoffId != null)
    ) {
      throw refuse('method_not_allowed', 'single sign-on is for the address of its workspace only');
    }

    // 3. Rule R-A. On the routes the two-factor challenge follows, the library creates the
    // first factor's row and the challenge deletes it in the same request (library fact L4): it
    // is let through, and `getSession` treats it as absent should it remain (the second layer).
    if (user?.twoFactorEnabled === true && !hasSecondFactor(effective)) {
      if (route === undefined || !CHALLENGE_ROUTES.includes(route)) {
        throw refuse(
          'second_factor_required',
          'this person has an authenticator: sign in with a passkey, or with the emailed code or password and the authenticator',
        );
      }
    }

    // 4. The host's policy, and first the network allow-list (§6.2): one reading of the features
    // serves both.
    const features = tenantId === null ? [] : await noting(() => tenantFeaturesOf(tenantId, deps));
    const { policy, version } = await noting(() =>
      policyOf(tenantId, { ...deps, tenantFeatures: async () => features }),
    );
    if (route !== undefined && tenantId !== null) {
      const request = { headers: ctx?.request?.headers ?? ctx?.headers ?? new Headers() };
      if (await noting(() => networkRefuses({ tenantId, features, request }))) {
        // At the first enrolment code the library marks the person as having an authenticator
        // before it asks for the new session, and confirms the authenticator after it. Refused in
        // between, the mark alone would stay: the old session would count as absent (R-A) and no
        // code could complete a sign-in. So it is taken back, unless the same enrolment was
        // confirmed from inside meanwhile: then the mark is that one's and stays.
        if (
          replacing &&
          route === VERIFY_TOTP_ROUTE &&
          !(await authenticatorConfirmed(ctx, given.userId))
        ) {
          await (await adapter(ctx)).updateUser?.(given.userId, { twoFactorEnabled: false });
        }
        throw refuse('NETWORK_NOT_ALLOWED', ERRORS.NETWORK_NOT_ALLOWED.message);
      }
    }
    // The host's policy must accept a first factor of the session, as `satisfies` of
    // ./signin-policy.ts and `signin_sessions_apply_policy` read it: a session that proved the
    // emailed code and then registered a passkey (design 2.11) holds both, and a passkeys-only
    // host accepts it.
    const withoutSso = effective.includes(SSO_METHOD)
      ? null
      : { id: given.userId, email: user?.email ?? null };
    if (withoutSso && mustUseSso(policy, withoutSso)) throw refuseWithoutSso();
    if (!effective.some((m) => acceptsFirst(policy, m))) {
      throw refuse('method_not_allowed', 'this sign-in method is not accepted here');
    }
    if (tenantId !== null) remember(given.token, { tenantId, version, withoutSso });

    // 5. Rule R-B. A session that replaces the request's own keeps its `pending` (below): the
    // first enrolment code is what clears it. Otherwise, where the policy requires a second
    // factor, the emailed code or a password alone gives an enrolment-only session, and every
    // other way in without one (a hand-off or another server call, a provider) gives none: the
    // hand-off has no enrolment-only session (`tenants.handoff` answers `SIGNIN_REQUIRED` first).
    let pending: 'second-factor' | null = null;
    if (!replacing && policy.secondFactor === 'required' && !hasSecondFactor(effective)) {
      if (route === undefined || !CHALLENGE_ROUTES.includes(route)) {
        throw refuse(
          'second_factor_required',
          'this workspace requires a second factor: sign in with a passkey, or with the emailed code or password and the authenticator',
        );
      }
      pending = 'second-factor';
    }

    // A server call that gives no values leaves the six columns null (design 3.1), and its
    // expiry follows the null rule's idle limit.
    if (methods === null) {
      return {
        data: {
          ...base,
          methods: null,
          authenticatedAt: null,
          remember: null,
          idleSeconds: null,
          absoluteExpiresAt: null,
          pending: null,
          expiresAt: new Date(now.getTime() + NULL_IDLE_SECONDS * 1000),
        },
      };
    }

    // Where the library replaces the request's session (enrolment, removing the authenticator)
    // the new row keeps the old one's sign-in time, choice and limits; it extends nothing. The
    // hand-off and support marks the library copies from the old row are not carried over: the
    // hand-off opened its one session already. The first enrolment code clears `pending`.
    if (replacing) {
      const kept = readSessionSignin(replacing);
      return {
        data: {
          ...base,
          handoffId: null,
          supportStaffId: null,
          methods,
          authenticatedAt: kept.authenticatedAt,
          remember: kept.remember,
          idleSeconds: kept.idleSeconds,
          absoluteExpiresAt: kept.absoluteExpiresAt,
          pending: route === VERIFY_TOTP_ROUTE ? null : kept.pending,
          expiresAt: new Date(replacing.expiresAt),
        },
      };
    }

    // 6. The sign-in time, the choice and the limits.
    const authenticatedAt =
      route === undefined && given.authenticatedAt ? new Date(given.authenticatedAt) : now;
    // After a challenge the choice of the first step (the step cookie) counts too.
    const wantsRemember =
      route === undefined
        ? given.remember === true
        : headerOf(ctx, REMEMBER_HEADER) === '1' || step?.remember === true;
    const limits = limitsFor(policy, wantsRemember, authenticatedAt, now);
    return {
      data: {
        ...base,
        methods,
        authenticatedAt,
        remember: limits.remember,
        idleSeconds: limits.idleSeconds,
        absoluteExpiresAt: limits.absoluteExpiresAt,
        pending,
        expiresAt: limits.expiresAt,
      },
    };
  }

  async function after(session: Record<string, unknown>, rawCtx: unknown): Promise<void> {
    const ctx = rawCtx as SessionHookContext | null | undefined;
    const token = typeof session.token === 'string' ? session.token : undefined;
    if (!token) return;
    const entry = seen.get(token);
    if (!entry) return;
    seen.delete(token);
    let current: PolicyOf;
    try {
      current = await noting(() => policyOf(entry.tenantId, deps));
    } catch (error) {
      // The row exists, and this look at the policy failed (`TenantBusyError` of the cap on database
      // work, say): whoever signs in is told so and gets no cookie, so no session stays behind.
      await (await adapter(ctx)).deleteSession(token);
      throw error;
    }
    const { policy, version } = current;
    const bound = entry.withoutSso !== null && mustUseSso(policy, entry.withoutSso);
    if (version === entry.version && !bound) return;
    await (await adapter(ctx)).deleteSession(token);
    if (bound) throw refuseWithoutSso();
    throw refuse('policy_changed', "the workspace's sign-in policy changed: sign in again");
  }

  return { before, after };
}

/** What the request hooks read of the library's endpoint context. */
export interface RequestHookContext {
  path?: string;
  body?: unknown;
  request?: Request | undefined;
  headers?: Headers | undefined;
  context?: { returned?: unknown };
}

/** The route a password is signed in with. */
export const PASSWORD_SIGN_IN_ROUTE = '/sign-in/email';
/** The route that sets a password with an emailed code (design 2.12). */
export const PASSWORD_RESET_ROUTE = '/email-otp/reset-password';
/** The length of a password, in characters (design 2.12; the instance's own limits agree). */
export const PASSWORD_LENGTH = { min: 12, max: 128 } as const;

const bodyOf = (ctx: RequestHookContext): Record<string, unknown> =>
  ctx.body !== null && typeof ctx.body === 'object' ? (ctx.body as Record<string, unknown>) : {};

/**
 * Design 4.3: `/sign-in/email` with a `callbackURL` is refused (400 `callback_not_allowed`).
 * The page never sends one; the library would mail a link to it. `trustDevice` on the two-factor
 * routes is refused (400 `TRUST_DEVICE_NOT_ALLOWED`, as on the staff instance): a trusted device
 * would skip the authenticator at the next sign-in (design 2.10).
 */
export function guardBodies(ctx: RequestHookContext): void {
  if (ctx.path === PASSWORD_SIGN_IN_ROUTE && Object.hasOwn(bodyOf(ctx), 'callbackURL')) {
    throw new APIError('BAD_REQUEST', {
      code: 'callback_not_allowed',
      message: 'a password sign-in takes no callbackURL',
    });
  }
  // A passkey is registered inside the person's own session only (design 2.11): the library's
  // `createSession` would make a second session the session rule knows no methods for.
  if (ctx.path === PASSKEY_REGISTER_ROUTE && Object.hasOwn(bodyOf(ctx), 'createSession')) {
    throw new APIError('BAD_REQUEST', {
      code: 'create_session_not_allowed',
      message: 'registering a passkey creates no session',
    });
  }
  if (ctx.path?.startsWith('/two-factor/') && bodyOf(ctx).trustDevice) {
    throw new APIError('BAD_REQUEST', {
      code: 'TRUST_DEVICE_NOT_ALLOWED',
      message: 'devices are never trusted',
    });
  }
}

/** The longest path a redirect after sign-in may name (as the hand-off's `next`, design 2.9). */
export const LOCAL_PATH_MAX_LENGTH = 512;

/**
 * True when `value` is a path on the host it is used on: it starts with one `/`, holds no `//`, no
 * backslash, no control character and nothing outside printable ASCII, and is at most 512
 * characters. Anything else could lead off the host (`//evil.example`, `/\evil.example`, an
 * absolute address) or break a header.
 */
export function localPath(value: unknown): value is string {
  if (typeof value !== 'string' || value === '' || value.length > LOCAL_PATH_MAX_LENGTH) {
    return false;
  }
  if (!value.startsWith('/') || value.includes('//') || value.includes('\\')) return false;
  return /^[\x20-\x7e]*$/.test(value);
}

/** The route that starts a Google or Microsoft sign-in. */
export const SOCIAL_START_ROUTE = '/sign-in/social';
/** The only fields `POST /sign-in/social` may carry (design 2.13, rule 5). */
export const SOCIAL_START_FIELDS: readonly string[] = ['provider', 'callbackURL'];

/**
 * `guardSocialStart` (design 2.13 rule 5, design 4.3), before the library, on
 * `POST /sign-in/social`: the body carries only `provider` and `callbackURL`; any other field (an
 * `idToken`, which would sign in without the code flow, scopes, other addresses such as
 * `errorCallbackURL` or `newUserCallbackURL`, a login hint, extra data) is refused with 400
 * `field_not_allowed`. `provider` must be one of `offered` (deployed now and configured in the
 * instance; 400 `provider_not_offered`), and `callbackURL` a path on the platform address
 * (`localPath`; 400 `callback_not_allowed`).
 */
export function guardSocialStart(ctx: RequestHookContext, offered: readonly string[]): void {
  if (ctx.path !== SOCIAL_START_ROUTE) return;
  const body = ctx.body;
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new APIError('BAD_REQUEST', {
      code: 'field_not_allowed',
      message: 'a provider sign-in takes only provider and callbackURL',
    });
  }
  const fields = Object.keys(body);
  if (fields.some((f) => !SOCIAL_START_FIELDS.includes(f))) {
    throw new APIError('BAD_REQUEST', {
      code: 'field_not_allowed',
      message: 'a provider sign-in takes only provider and callbackURL',
    });
  }
  const { provider, callbackURL } = body as Record<string, unknown>;
  if (
    typeof provider !== 'string' ||
    !CALLBACK_PROVIDERS.includes(provider) ||
    !offered.includes(provider)
  ) {
    throw new APIError('BAD_REQUEST', {
      code: 'provider_not_offered',
      message: 'this provider is not offered here',
    });
  }
  if (!localPath(callbackURL)) {
    throw new APIError('BAD_REQUEST', {
      code: 'callback_not_allowed',
      message: 'callbackURL must be a path on this address',
    });
  }
}

/**
 * After `POST /sign-in/social` answered with the provider's address: the step cookie of design
 * 2.10 with the provider as its method and the stay-signed-in choice of `x-erp-remember`
 * (./signin-step.ts, `writeProviderStep`). The session hook reads it back at that provider's
 * callback; the second factor's after hook expires it once the callback created the session.
 */
export function socialStartAfter(ctx: RequestHookContext & CookieWriter): void {
  if (ctx.path !== SOCIAL_START_ROUTE) return;
  const returned = ctx.context?.returned as { url?: unknown } | Error | null | undefined;
  if (!returned || returned instanceof Error || typeof returned.url !== 'string') return;
  const { provider } = bodyOf(ctx);
  if (typeof provider !== 'string' || !CALLBACK_PROVIDERS.includes(provider)) return;
  writeProviderStep(ctx, { provider, remember: headerOf(ctx, REMEMBER_HEADER) === '1' });
}

/** True when a hook runs for the library's Google or Microsoft callback (`/callback/:id`). */
const atCallback = (ctx: SessionHookContext | null | undefined): boolean =>
  ctx?.path === CALLBACK_ROUTE || (ctx?.path?.startsWith('/callback/') ?? false);

/**
 * `databaseHooks.user.create.before` (design 2.13 rule 1): at a provider's callback no person is
 * created from an address the provider did not assert as verified (Google `email_verified`;
 * Microsoft as `microsoftUserInfo` reads it). The library ends the sign-in at the error address
 * with `provider_email_not_verified`; nothing is written (library fact L11).
 */
export function providerUserCreate(user: Record<string, unknown>, rawCtx: unknown): void {
  const ctx = rawCtx as SessionHookContext | null | undefined;
  if (!atCallback(ctx)) return;
  if (user.emailVerified !== true) {
    throw refuse(
      'provider_email_not_verified',
      'the provider did not confirm this email address: sign in with the emailed code',
    );
  }
}

/**
 * `databaseHooks.account.create.before` (design 2.13 rules 3 and 6): at a provider's callback the
 * account is of that provider, and it is never linked to a person who has an authenticator (R-A):
 * such a person signs in with a passkey, or with the emailed code or password and the
 * authenticator. Refused before the row is written, so a refused sign-in leaves no link.
 */
export async function providerAccountCreate(
  account: Record<string, unknown>,
  rawCtx: unknown,
  adapterOf: () => Promise<SessionAdapter>,
): Promise<void> {
  const ctx = rawCtx as SessionHookContext | null | undefined;
  if (!atCallback(ctx)) return;
  const provider = ctx?.params?.id;
  if (typeof provider !== 'string' || account.providerId !== provider) {
    throw refuse('provider_mismatch', 'this account is not of the provider that answered');
  }
  const userId = typeof account.userId === 'string' ? account.userId : null;
  if (userId === null) return;
  const adapter = ctx?.context?.internalAdapter ?? (await adapterOf());
  if (await hasAuthenticator(adapter, userId)) {
    throw refuse(
      'second_factor_required',
      'this person has an authenticator: sign in with a passkey, or with the emailed code or password and the authenticator',
    );
  }
}

/** The routes of the authenticator that work inside the request's own session. */
const SESSION_TWO_FACTOR_ROUTES: readonly string[] = [
  ENABLE_ROUTE,
  DISABLE_ROUTE,
  BACKUP_CODES_ROUTE,
  VERIFY_TOTP_ROUTE,
  VERIFY_BACKUP_CODE_ROUTE,
];
/** The routes that change the authenticator: a sign-in no older than 15 minutes (design 4.3). */
const FRESH_TWO_FACTOR_ROUTES: readonly string[] = [
  ENABLE_ROUTE,
  DISABLE_ROUTE,
  BACKUP_CODES_ROUTE,
];

/** What `guardSecondFactor` reads of the library's endpoint context. */
export interface SessionLookupContext extends RequestHookContext {
  getSignedCookie(name: string, secret: string): Promise<string | null | false | undefined>;
  context?: RequestHookContext['context'] & {
    secret?: string;
    authCookies?: { sessionToken: { name: string } };
    internalAdapter?: {
      findSession(token: string): Promise<{
        session: OldSession & { id: string; userId?: string };
        user?: (SessionUserLike & { id?: string }) | null;
      } | null>;
      findUserById?(userId: string): Promise<object | null>;
    };
  };
}

/** The unexpired session of the request's own session cookie with its user, or null. */
async function cookieSessionFound(ctx: SessionLookupContext) {
  const library = ctx.context;
  if (!library?.authCookies || !library.secret || !library.internalAdapter) return null;
  const token = await ctx.getSignedCookie(library.authCookies.sessionToken.name, library.secret);
  if (!token) return null;
  const found = await library.internalAdapter.findSession(token);
  if (!found || !(new Date(found.session.expiresAt).getTime() > Date.now())) return null;
  return found;
}

/** The unexpired session row of the request's own session cookie, or null. */
async function cookieSession(ctx: SessionLookupContext): Promise<OldSession | null> {
  return (await cookieSessionFound(ctx))?.session ?? null;
}

/** The person of the request's own unexpired session cookie, or null. */
export async function sessionUserId(ctx: SessionLookupContext): Promise<string | null> {
  return (await cookieSessionFound(ctx))?.session.userId ?? null;
}

/** The route that stores a new passkey (design 2.11). */
export const PASSKEY_REGISTER_ROUTE = '/passkey/verify-registration';
/** The route that removes one of the person's passkeys. */
export const PASSKEY_DELETE_ROUTE = '/passkey/delete-passkey';

/** The passkey routes that work inside a session (design 4.3; built by step T05S09). */
export const PASSKEY_SESSION_ROUTES: readonly string[] = [
  '/passkey/generate-register-options',
  PASSKEY_REGISTER_ROUTE,
  PASSKEY_DELETE_ROUTE,
];

/**
 * Every allowed route that works inside the request's session (design 4.3): accepting an
 * invitation, the authenticator's routes when no challenge is pending (a request with a session),
 * and registering and deleting a passkey.
 */
export const SESSION_GATED_ROUTES: readonly string[] = [
  '/organization/accept-invitation',
  ENABLE_ROUTE,
  DISABLE_ROUTE,
  BACKUP_CODES_ROUTE,
  VERIFY_TOTP_ROUTE,
  VERIFY_BACKUP_CODE_ROUTE,
  ...PASSKEY_SESSION_ROUTES,
];

/**
 * What an enrolment-only session may reach (design 2.10, rule R-B): enrolment and its own session.
 * `/get-session` and `/sign-out` are not gated at all; they are listed for completeness.
 */
export const PENDING_ROUTES: readonly string[] = [
  ENABLE_ROUTE,
  VERIFY_TOTP_ROUTE,
  '/get-session',
  '/sign-out',
];

/**
 * `gateSession` (design 4.3), before the library, on every route of `SESSION_GATED_ROUTES` that a
 * request reaches with a session (a request without one is left to the library: 401, or the
 * challenge's own check). The session's state (`sessionState`, with the person read now):
 *
 * - `insufficient` (the person has an authenticator, the session holds no second factor): 401, as
 *   `getSession` treats such a session as absent (rule R-A, its second layer);
 * - `pending` (an enrolment-only session, rule R-B): only `/two-factor/enable` and
 *   `/two-factor/verify-totp` pass; any other route is refused with 403 `SIGNIN_REQUIRED`
 *   (`reason: 'second-factor'`), so accepting an invitation is refused too;
 * - `full`: the passkey routes need a sign-in no older than 15 minutes (`assertFreshSignIn`, 403
 *   `SIGNIN_REQUIRED`, `reason: 'fresh'`); the authenticator's own freshness is `guardSecondFactor`'s.
 */
export async function gateSession(ctx: SessionLookupContext): Promise<void> {
  if (ctx.path === undefined || !SESSION_GATED_ROUTES.includes(ctx.path)) return;
  const found = await cookieSessionFound(ctx);
  if (!found) return;
  const { session } = found;
  let user: SessionUserLike | null = found.user ?? null;
  const userId = session.userId ?? found.user?.id;
  if (!user && userId && ctx.context?.internalAdapter?.findUserById) {
    user = (await ctx.context.internalAdapter.findUserById(userId)) as SessionUserLike | null;
  }
  const signin = readSessionSignin(session);
  const state = sessionState(
    { ...signin, supportStaffId: session.supportStaffId ?? null },
    user ?? {},
  );
  if (state === 'insufficient') {
    throw new APIError('UNAUTHORIZED', {
      code: 'second_factor_required',
      message: 'this session lacks the second factor of its person: sign in again',
    });
  }
  if (state === 'pending') {
    if (PENDING_ROUTES.includes(ctx.path)) return;
    throw new APIError('FORBIDDEN', {
      code: 'SIGNIN_REQUIRED',
      message: 'this workspace requires a second factor: add an authenticator first',
      reason: 'second-factor',
    });
  }
  if (!PASSKEY_SESSION_ROUTES.includes(ctx.path)) return;
  try {
    assertFreshSignIn(signin, SECOND_FACTOR_FRESH_SECONDS);
  } catch (error) {
    if (!(error instanceof ORPCError)) throw error;
    throw new APIError('FORBIDDEN', {
      code: 'SIGNIN_REQUIRED',
      message: error.message,
      reason: 'fresh',
    });
  }
}

/**
 * Before the library, on the passkey routes that work inside a session (design 2.11), after
 * `gateSession` (a full session, signed in no more than 15 minutes ago): a support session is
 * refused (403 `support_not_allowed`), staff acting as the person never add or remove the person's
 * passkeys; a session issued for another address than the request's (a tenant's session on the
 * platform address) is refused (401), as on the authenticator's routes. The router lets these
 * routes through on the platform address only, so only a session of the platform address passes.
 * On the workspace's instance (`aliasHost`) a session not issued on the workspace host is refused.
 * A session none of whose first factors is still switched on for the platform address (`deployed`,
 * the result of `deployedMethods()`) is refused (401 `method_switched_off`), as the request path
 * treats it as absent (finding T05S14a F1): registering a passkey would give it a first factor that
 * survives the switch. A request without a session is left to the library (401).
 */
export async function guardPasskey(
  ctx: SessionLookupContext,
  deployed: readonly string[],
  tenantOf: (host: string) => Promise<string | null> = tenantOfHost,
  aliasHost: string | null = null,
): Promise<void> {
  if (ctx.path === undefined || !PASSKEY_SESSION_ROUTES.includes(ctx.path)) return;
  const session = await cookieSession(ctx);
  if (!session) return;
  if (session.supportStaffId) {
    throw refuse('support_not_allowed', 'a support session cannot change the passkeys');
  }
  const host = hostOf(ctx);
  if (
    host === null ||
    (aliasHost !== null && (session.host ?? null) !== aliasHost) ||
    (session.tenantId ?? null) !== (await tenantOf(host))
  ) {
    throw new APIError('UNAUTHORIZED', { message: 'the session was issued for another address' });
  }
  if (!survivesMethodCut(readSessionSignin(session).methods, null, deployed)) {
    throw new APIError('UNAUTHORIZED', {
      code: 'method_switched_off',
      message: 'the method of this sign-in is switched off: sign in again',
    });
  }
}

/** What `passkeyAfter` reads of the library's endpoint context. */
export interface PasskeyHookContext extends RequestHookContext {
  context?: RequestHookContext['context'] & {
    /** The session the request came with (the library's session check of these routes). */
    session?: {
      session?: { token?: string } | null;
      user?: { email?: string } | null;
    } | null;
  };
}

/**
 * The after hook of the passkeys (design 2.11 and 4.3), once the library answered with success:
 *
 * - after `/passkey/verify-registration`: `signin_session_add_passkey` of the request's own session
 *   (registering proves the passkey as using it does, so this session gains `passkey`), then the
 *   notice "passkey added";
 * - after `/passkey/delete-passkey`: the notice "passkey removed".
 *
 * A failed notice is logged without the address and undoes nothing.
 */
export async function passkeyAfter(
  ctx: PasskeyHookContext,
  send: (message: {
    email: string;
    notice: SecurityNotice;
    tenantId: string | null;
  }) => Promise<void>,
  tenantOf: (host: string) => Promise<string | null> = tenantOfHost,
): Promise<void> {
  if (ctx.path !== PASSKEY_REGISTER_ROUTE && ctx.path !== PASSKEY_DELETE_ROUTE) return;
  if (!succeeded(ctx.context?.returned)) return;
  const own = ctx.context?.session ?? null;
  if (ctx.path === PASSKEY_REGISTER_ROUTE && own?.session?.token) {
    await platformApi().signin_session_add_passkey(own.session.token);
  }
  const email = own?.user?.email;
  if (typeof email !== 'string' || email === '') return;
  const notice: SecurityNotice =
    ctx.path === PASSKEY_REGISTER_ROUTE ? 'passkey-added' : 'passkey-removed';
  try {
    const host = hostOf(ctx);
    const tenantId = host ? await tenantOf(host) : null;
    await send({ email: email.trim().toLowerCase(), notice, tenantId });
  } catch (error) {
    console.error(`[auth] security notice ${notice} not sent: ${scrubError(error)}`);
  }
}

/** Whether the person has an authenticator, read now through the library's adapter. */
export async function hasAuthenticator(
  adapter: Pick<SessionAdapter, 'findUserById'>,
  userId: string,
): Promise<boolean> {
  const user = (await adapter.findUserById(userId)) as SessionUserLike | null;
  return user?.twoFactorEnabled === true;
}

/**
 * Before the library, on the routes of the authenticator that work inside the request's session
 * (a request without a session is left to the library: 401, or the challenge's own check):
 *
 * - a support session is refused (403 `support_not_allowed`): staff acting as the person never
 *   add, remove or confirm the person's authenticator;
 * - a session made through single sign-on is refused (403 `sso_not_allowed`): it proves the person to
 *   one tenant, and the authenticator is asked for at every tenant (design part 12, 2.17 rule 5: single
 *   sign-on never changes the person's credentials);
 * - a session issued for another address is refused (401), as an invitation is: the replaced
 *   session would otherwise be bound to this host's tenant. On the workspace's instance
 *   (`aliasHost`, design part 19, 2.36) a session not issued on the workspace host is refused too,
 *   even one of the alias tenant's own host: that instance shows no such session (`get-session`)
 *   and takes no invitation in it, so it changes no authenticator in it either;
 * - `/two-factor/enable`, `/two-factor/disable` and `/two-factor/generate-backup-codes` need a
 *   sign-in no older than 15 minutes (`assertFreshSignIn`, 403 `SIGNIN_REQUIRED`).
 *
 * These are checked before the library changes anything, so a refusal never leaves an
 * authenticator half enabled.
 */
export async function guardSecondFactor(
  ctx: SessionLookupContext,
  tenantOf: (host: string) => Promise<string | null> = tenantOfHost,
  aliasHost: string | null = null,
): Promise<void> {
  if (ctx.path === undefined || !SESSION_TWO_FACTOR_ROUTES.includes(ctx.path)) return;
  const session = await cookieSession(ctx);
  if (!session) return;
  if (session.supportStaffId) {
    throw refuse('support_not_allowed', 'a support session cannot change the authenticator');
  }
  if (readSessionSignin(session).methods.includes(SSO_METHOD)) {
    throw refuse('sso_not_allowed', 'a single sign-on session cannot change the authenticator');
  }
  const host = hostOf(ctx);
  if (
    (aliasHost !== null && (session.host ?? null) !== aliasHost) ||
    (host !== null && (session.tenantId ?? null) !== (await tenantOf(host)))
  ) {
    throw new APIError('UNAUTHORIZED', { message: 'the session was issued for another address' });
  }
  if (!FRESH_TWO_FACTOR_ROUTES.includes(ctx.path)) return;
  try {
    assertFreshSignIn(readSessionSignin(session), SECOND_FACTOR_FRESH_SECONDS);
  } catch (error) {
    if (!(error instanceof ORPCError)) throw error;
    throw new APIError('FORBIDDEN', {
      code: 'SIGNIN_REQUIRED',
      message: error.message,
      reason: 'fresh',
    });
  }
}

/**
 * Design 2.12, the rules of a new password at `/email-otp/reset-password`, checked before the
 * library verifies (and spends) the emailed code: 12 to 128 characters (the library's own codes
 * `PASSWORD_TOO_SHORT` and `PASSWORD_TOO_LONG`), and not the address nor its local part, letter
 * case and surrounding spaces ignored (`password_equals_address`). A body without a password or
 * an address is left to the library's own validation.
 */
export function passwordRules(ctx: RequestHookContext): void {
  if (ctx.path !== PASSWORD_RESET_ROUTE) return;
  const { password, email } = bodyOf(ctx);
  if (typeof password !== 'string') return;
  if (password.length < PASSWORD_LENGTH.min) {
    throw new APIError('BAD_REQUEST', {
      message: 'Password too short',
      code: 'PASSWORD_TOO_SHORT',
    });
  }
  if (password.length > PASSWORD_LENGTH.max) {
    throw new APIError('BAD_REQUEST', { message: 'Password too long', code: 'PASSWORD_TOO_LONG' });
  }
  if (typeof email !== 'string') return;
  const address = email.trim().toLowerCase();
  const at = address.lastIndexOf('@');
  const local = at > 0 ? address.slice(0, at) : address;
  const given = password.trim().toLowerCase();
  if (given === address || given === local) {
    throw new APIError('BAD_REQUEST', {
      code: 'password_equals_address',
      message: 'the password must not be the email address or its part before the @',
    });
  }
}

/**
 * The after hook of design 4.3 for a password: once `/email-otp/reset-password` succeeded (the
 * library set the password and ended every session of the person), the person gets the notice
 * "password set" at the address the code was sent to. A failed send is logged without the address
 * and does not undo the change.
 */
export async function sendSecurityNotice(
  ctx: RequestHookContext,
  send: (message: {
    email: string;
    notice: SecurityNotice;
    tenantId: string | null;
  }) => Promise<void>,
  tenantOf: (host: string) => Promise<string | null> = tenantOfHost,
): Promise<void> {
  if (ctx.path !== PASSWORD_RESET_ROUTE) return;
  const returned = ctx.context?.returned as { success?: unknown } | Error | undefined;
  if (!returned || returned instanceof Error || returned.success !== true) return;
  const { email } = bodyOf(ctx);
  if (typeof email !== 'string') return;
  const host = hostOf(ctx);
  try {
    const tenantId = host ? await tenantOf(host) : null;
    await send({ email: email.trim().toLowerCase(), notice: 'password-set', tenantId });
  } catch (error) {
    console.error(`[auth] security notice password-set not sent: ${scrubError(error)}`);
  }
}

/** What `secondFactorAfter` reads of the library's endpoint context. */
export interface SecondFactorHookContext extends RequestHookContext, CookieWriter {
  context?: RequestHookContext['context'] & {
    /** The session the request came with (set by the library's session checks). */
    session?: { session?: { token?: string } | null; user?: { email?: string } } | null;
    /** The session the route created, null when none (or when the challenge took it back). */
    newSession?: {
      session: { token: string; userId: string };
      user: { email?: string; twoFactorEnabled?: boolean | null };
    } | null;
  };
}

/** True when the library answered with its two-factor challenge (library fact L4). */
const isChallenge = (returned: unknown): boolean =>
  returned !== null &&
  typeof returned === 'object' &&
  !(returned instanceof Error) &&
  (returned as { twoFactorRedirect?: unknown }).twoFactorRedirect === true;

const succeeded = (returned: unknown): boolean =>
  returned !== undefined && returned !== null && !(returned instanceof Error);

/**
 * The after hook of the second factor (design 4.3). It must run after the two-factor plugin's own
 * after hook, which turns a first factor's session into the challenge (./instance.ts registers it
 * as the last plugin):
 *
 * - the challenge answer of `/sign-in/email-otp` or `/sign-in/email` gets the step cookie (the
 *   route's first factor, the `x-erp-remember` choice, the address of the body); any answer that
 *   created a session expires a step cookie the request carried;
 * - after the first correct enrolment code (`/two-factor/verify-totp` inside a session, the
 *   person's authenticator now on): `signin_sessions_end_weak` ends the person's other sessions
 *   without a second factor, and the person is told "authenticator added";
 * - after `/two-factor/disable`: "authenticator removed".
 *
 * A failed notice is logged without the address and undoes nothing.
 */
export async function secondFactorAfter(
  ctx: SecondFactorHookContext,
  send: (message: {
    email: string;
    notice: SecurityNotice;
    tenantId: string | null;
  }) => Promise<void>,
  tenantOf: (host: string) => Promise<string | null> = tenantOfHost,
): Promise<void> {
  const returned = ctx.context?.returned;
  const created = ctx.context?.newSession ?? null;
  const first = firstFactorOfRoute(ctx.path);
  if (ctx.path !== undefined && CHALLENGE_ROUTES.includes(ctx.path) && isChallenge(returned)) {
    const { email } = bodyOf(ctx);
    if (first && typeof email === 'string') {
      writeStep(ctx, {
        method: first,
        remember: headerOf(ctx, REMEMBER_HEADER) === '1',
        email,
      });
    }
    return;
  }
  if (created && hasStepCookie(headerOf(ctx, 'cookie'))) clearStep(ctx);
  if (!succeeded(returned)) return;

  const notify = async (email: string | undefined, notice: SecurityNotice): Promise<void> => {
    if (typeof email !== 'string' || email === '') return;
    const host = hostOf(ctx);
    try {
      const tenantId = host ? await tenantOf(host) : null;
      await send({ email: email.trim().toLowerCase(), notice, tenantId });
    } catch (error) {
      console.error(`[auth] security notice ${notice} not sent: ${scrubError(error)}`);
    }
  };

  const before = ctx.context?.session ?? null;
  if (
    ctx.path === VERIFY_TOTP_ROUTE &&
    before?.session &&
    created &&
    created.user.twoFactorEnabled === true
  ) {
    // Design 2.10, second layer: the person's sessions without a second factor end now.
    await platformApi().signin_sessions_end_weak(created.session.userId, created.session.token);
    await notify(created.user.email ?? before.user?.email, 'authenticator-added');
    return;
  }
  if (ctx.path === DISABLE_ROUTE) {
    await notify(created?.user.email ?? before?.user?.email, 'authenticator-removed');
  }
}
