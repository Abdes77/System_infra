// The session hooks of the client sign-in instance (docs/design/part-05.md 4.2 and 4.3;
// docs/contracts/tenancy.md §6.1, §6.4, §6.6). `databaseHooks.session.create.before` is the one
// place every new session passes, whatever route or server call creates it, so the rules live
// here and not per route:
//
// 1. §6.1, as before: the tenant of the request's hostname (a server call without a request gives
//    its own) and the normalised host.
// 2. The methods: from the route that creates the session (`methodsOfRoute`), never from input; a
//    server call gives them (a support session: `{support}`).
// 3. Rule R-A: a person with an authenticator and no second factor in `methods` is refused.
// 4. The host's policy (`policyOf`) must accept the first factor (else `method_not_allowed`).
// 5. `pending` null (rule R-B is step T05S08b); `authenticated_at` now; `remember` from the header
//    `x-erp-remember: 1`, only where the policy offers it; the limits from `limitsFor`.
//
// `databaseHooks.session.create.after` reads the policy's `version` again and deletes the session
// when it changed since the before hook read it (the race with a policy change).
import { normaliseHost } from '@erp/db';
import { APIError } from 'better-auth/api';
import { resolveWorkspace } from '../domain.ts';
import { limitsFor, policyOf } from './signin-policy.ts';
import {
  CHALLENGE_ROUTES,
  firstFactorOf,
  hasSecondFactor,
  methodsOfRoute,
  NULL_IDLE_SECONDS,
  NULL_METHODS,
  REMEMBER_HEADER,
  readSessionSignin,
  type SessionRowLike,
  SUPPORT_METHOD,
  VERIFY_TOTP_ROUTE,
} from './signin-session.ts';
import type { AuthDeps } from './types.ts';

/** The context the library passes to its hooks, as far as these hooks read it. */
export interface SessionHookContext {
  path?: string;
  params?: Record<string, string | undefined>;
  request?: Request | undefined;
  headers?: Headers | undefined;
  context?: {
    session?: { session?: SessionRowLike | null } | null;
    internalAdapter?: SessionAdapter;
  };
}

/** The library's internal adapter, as far as these hooks use it. */
export interface SessionAdapter {
  /** The user row; `twoFactorEnabled` is the two-factor plugin's field. */
  findUserById(userId: string): Promise<object | null>;
  deleteSession(token: string): Promise<unknown>;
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
function headerOf(ctx: SessionHookContext | null | undefined, name: string): string | null {
  return ctx?.request?.headers.get(name) ?? ctx?.headers?.get(name) ?? null;
}

/** A refusal of the session hook: the library answers 403 and creates no session. */
const refuse = (code: string, message: string): APIError =>
  new APIError('FORBIDDEN', { code, message });

/** The values a server call gives (`createHandoffSession`, `createSupportSession`). */
interface Given extends SessionRowLike {
  userId: string;
  tenantId?: string | null;
  host?: string | null;
  handoffId?: string | null;
}

/** What the before hook read of a session it let through, for the after hook (by token). */
interface Seen {
  tenantId: string;
  version: number;
  at: number;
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
    const requestHost = hostOf(ctx);
    const tenantId = requestHost ? await tenantOfHost(requestHost) : (given.tenantId ?? null);
    const named = requestHost ?? given.host ?? null;
    const host = named ? normaliseHost(named) || null : null;
    const base = { ...session, tenantId, host };

    // A server call is one without a route: the library's endpoints all have a path.
    const route = ctx?.path;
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

    // 2. The methods.
    const old = ctx?.context?.session?.session ?? null;
    let methods: string[] | null;
    if (route === undefined) {
      methods = given.methods ? [...given.methods] : null;
    } else {
      methods = methodsOfRoute(route, ctx?.params, old);
      if (methods === null) {
        throw refuse('method_not_allowed', 'this route does not create a session');
      }
    }
    // The null rules (design 3.1): a server call without methods counts as an emailed code.
    const effective = methods ?? [...NULL_METHODS];

    // 3. Rule R-A. On the routes the two-factor challenge follows, the library creates the
    // first factor's row and the challenge deletes it in the same request (library fact L4): it
    // is let through, and `getSession` treats it as absent should it remain (the second layer).
    const user = (await (await adapter(ctx)).findUserById(given.userId)) as {
      twoFactorEnabled?: boolean | null;
    } | null;
    if (user?.twoFactorEnabled === true && !hasSecondFactor(effective)) {
      if (route === undefined || !CHALLENGE_ROUTES.includes(route)) {
        throw refuse(
          'second_factor_required',
          'this person has an authenticator: sign in with a passkey, or with the emailed code or password and the authenticator',
        );
      }
    }

    // 4. The host's policy must accept the first factor.
    const { policy, version } = await policyOf(tenantId, deps);
    const first = firstFactorOf(effective);
    if (first === null || !policy.methods.includes(first)) {
      throw refuse('method_not_allowed', 'this sign-in method is not accepted here');
    }
    if (tenantId !== null) remember(given.token, { tenantId, version });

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

    // Enrolment inside a session keeps the old session's sign-in time, choice and limits; it
    // extends nothing.
    if (route === VERIFY_TOTP_ROUTE && old) {
      const kept = readSessionSignin(old);
      return {
        data: {
          ...base,
          methods,
          authenticatedAt: kept.authenticatedAt,
          remember: kept.remember,
          idleSeconds: kept.idleSeconds,
          absoluteExpiresAt: kept.absoluteExpiresAt,
          pending: null,
          expiresAt: new Date(old.expiresAt),
        },
      };
    }

    // 5. `pending` (R-B: T05S08b), the sign-in time, the choice and the limits.
    const authenticatedAt =
      route === undefined && given.authenticatedAt ? new Date(given.authenticatedAt) : now;
    const wantsRemember =
      route === undefined ? given.remember === true : headerOf(ctx, REMEMBER_HEADER) === '1';
    const limits = limitsFor(policy, wantsRemember, authenticatedAt, now);
    return {
      data: {
        ...base,
        methods,
        authenticatedAt,
        remember: limits.remember,
        idleSeconds: limits.idleSeconds,
        absoluteExpiresAt: limits.absoluteExpiresAt,
        pending: null,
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
    const { version } = await policyOf(entry.tenantId, deps);
    if (version === entry.version) return;
    await (await adapter(ctx)).deleteSession(token);
    throw refuse('policy_changed', "the workspace's sign-in policy changed: sign in again");
  }

  return { before, after };
}
