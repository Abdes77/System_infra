// createAuth(deps): the client sign-in instance (docs/contracts/tenancy.md §6.1, §6.4 and §7,
// docs/ARCHITECTURE.md sections 11 and 12): Better Auth with the email-code, organization and
// Stripe plugins on schema `auth`. Six-digit codes stored hashed, host-only cookies, ids from
// newId(). A session lasts as its row says (./signin-session.ts): the library's own renewal is
// off and only `signin_session_touch` extends a session. Users cannot create organizations; the
// library's roles are never read by the product.
// The plugins of every sign-in method (docs/design/part-05.md 4.2: two-factor, passkey, generic
// OAuth for Google and Microsoft; email and password with sign-up off) are always mounted, so every
// route the instance will serve is registered and classified (./allow-list.ts); `authRouter`
// lets none of them through until its method is built and switched on (./router.ts). Google and
// Microsoft are configured only when `deployedMethods()` holds them. The second factor's own step
// cookie, enrolment and notices live in ./signin-hooks.ts and ./signin-step.ts.
import { AsyncLocalStorage } from 'node:async_hooks';
import { passkey } from '@better-auth/passkey';
import { authDb, getTenantDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { setUserRoles } from '@erp/permissions/server';
import { type BetterAuthPlugin, betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { validateToken } from 'better-auth/oauth2';
import { emailOTP, genericOAuth, organization, twoFactor } from 'better-auth/plugins';
import { adminAc, ownerAc } from 'better-auth/plugins/organization/access';
import { sendEmail } from '../adapters/email.ts';
import { scrubSecrets } from '../adapters/scrub.ts';
import { tenantLimits } from '../billing/index.ts';
import { billingPlugin } from '../billing/plugin.ts';
import { receiveWebhook, STRIPE_WEBHOOK_PATH, WebhookError } from '../billing/webhook.ts';
import { appDomain as domainOf, platformAppHost } from '../domain.ts';
import { passwordCodeMessage, securityNoticeMessage, signInCodeMessage } from '../emails/index.ts';
import { functionAdapter, sweepExpiredVerifications } from './adapter-functions.ts';
import { AUTH_BASE_PATH } from './allow-list.ts';
import { type RequestActor, recordChange } from './changes.ts';
import {
  clearPasswordTries,
  limitCodeRequests,
  limitPasswordTries,
  PASSWORD_CODE_PATH,
  rateLimitStorage,
  SEND_CODE_PATH,
} from './rate-limit.ts';
import {
  gateSession,
  guardBodies,
  guardPasskey,
  guardSecondFactor,
  hostOf,
  PASSWORD_LENGTH,
  PASSWORD_RESET_ROUTE,
  type PasskeyHookContext,
  passkeyAfter,
  passwordRules,
  type SecondFactorHookContext,
  type SessionAdapter,
  type SessionLookupContext,
  secondFactorAfter,
  sendSecurityNotice,
  sessionCreateHooks,
  tenantOfHost,
} from './signin-hooks.ts';
import { deployedMethods } from './signin-methods.ts';
// A cycle (./signin-providers.ts reads LOCAL_ENVS of this file): both sides read the other's
// constants only inside functions, never while the modules load.
import { GOOGLE_PROVIDER, MICROSOFT_PROVIDER } from './signin-providers.ts';
import { widenTwoFactorAfter } from './two-factor.ts';
import type { AuthDeps, AuthEndpoint, ClientAuth } from './types.ts';

const DAY = 24 * 60 * 60;
/**
 * How long an unused session lasts where every session "stays signed in" (the legacy policy and
 * a row from before the release, design 2.5 and 3.1). The row decides: the session hook sets
 * `expires_at` from the host's policy, and only `signin_session_touch` moves it.
 */
export const SESSION_SECONDS = 30 * DAY;
/** The lifetime of the session cookie and the library's default expiry (design 2.8). */
export const SESSION_COOKIE_SECONDS = 90 * DAY;
/** A step-up needs a sign-in no older than this (design 2.7, the library's `freshAge`). */
export const SIGNIN_FRESH_SECONDS = 15 * 60;
export const CODE_SECONDS = 10 * 60;
/** A support sign-in lasts at most one hour from its redemption and is never extended. */
export const SUPPORT_SESSION_SECONDS = 60 * 60;
const CODE_ATTEMPTS = 3;
const INVITATION_SECONDS = 7 * DAY;

/** The tenant `provisionOrganization` is creating an organization for, while it runs. */
export const provisioning = new AsyncLocalStorage<{ tenantId: string }>();

/**
 * The tenant roles an invitation carries, while `inviteMember` creates it. The library only
 * accepts its own role names, so the invitation is created as `member` and the hook below
 * stores the tenant role ids (comma separated) in the invitation's `role` column instead.
 */
export const invitationRoles = new AsyncLocalStorage<{ roleIds: readonly string[] }>();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The tenant role ids named in an invitation's `role` column; other values name none. */
export function roleIdsOf(role: string | null | undefined): string[] {
  return (role ?? '')
    .split(',')
    .map((r) => r.trim())
    .filter((r) => UUID.test(r));
}

/** The headers of the request (or server call) the library is answering, for the actor. */
const requestScope = new AsyncLocalStorage<{ headers: Headers }>();

/** The context the library passes to its hooks, as far as this file reads it. */
interface HookContext {
  request?: Request | undefined;
  headers?: Headers | undefined;
}

const appDomain = (): string => domainOf('localhost');

/** The environments that run only on a developer's machine or in CI, never hosted. */
export const LOCAL_ENVS: ReadonlySet<string> = new Set(['development', 'test']);

/**
 * AUTH_SECRET; a fixed, public secret only in a local environment. Hosted ones (production,
 * preview, staging, ...) must set it: a known secret would let anyone sign session cookies.
 */
export function authSecret(): string {
  const secret = process.env.AUTH_SECRET;
  if (secret) return secret;
  const env = (process.env.APP_ENV ?? '').trim().toLowerCase();
  if (LOCAL_ENVS.has(env)) return `local-only-auth-secret-for-${env}-0123456789abcdef`;
  throw new Error('AUTH_SECRET is not set');
}

/** Secure cookies everywhere but a plain-HTTP local domain (also the scheme of mailed links). */
export function secureCookies(): boolean {
  const domain = appDomain();
  return !(domain === 'localhost' || domain.endsWith('.localhost'));
}

/** The route a code is redeemed on (allow-listed). */
const SIGN_IN_CODE_PATH = '/sign-in/email-otp';

/** The routes that create or spend an emailed code: each sweeps the expired codes first. */
const CODE_ROUTES: readonly string[] = [
  SEND_CODE_PATH,
  SIGN_IN_CODE_PATH,
  PASSWORD_CODE_PATH,
  PASSWORD_RESET_ROUTE,
];

/** The route a signed-in user accepts an invitation through (allow-listed). */
const ACCEPT_INVITATION_PATH = '/organization/accept-invitation';

/** What the before hook reads of the library's endpoint context. */
interface InvitationLookup {
  body?: unknown;
  context: {
    adapter: {
      findOne<T>(query: {
        model: string;
        where: { field: string; value: string }[];
      }): Promise<T | null>;
    };
  };
}

/**
 * An invitation is accepted on the host of the workspace it invites to. A session is bound to the
 * tenant of its host (tenancy.md §6), so a session of another tenant's host (or of app.<domain>)
 * must not change this workspace's members: refused before the library accepts anything. Both
 * halves are tested here. The session was issued for the tenant of this host (§6.2, as the RPC
 * path tests it: 401, so the page asks for a sign-in on this address): the library's own session
 * check knows nothing of hosts, and without this a cookie carried over from another address (a
 * support session of the same person in another workspace, a session of app.<domain>) joined
 * its user here. And the invitation is of that tenant (403). A workspace in the read-only or shut
 * stage (`billing_stage`, docs/design/part-01.md 4.2) takes no new member either: a new member
 * changes the bill.
 *
 * `sessionTenant` gives the tenant the request's session was issued for (null on app.<domain>),
 * or undefined without a session: the library then answers 401 itself.
 */
async function refuseForeignInvitation(
  ctx: HookContext & InvitationLookup,
  sessionTenant: (ctx: HookContext) => Promise<string | null | undefined>,
): Promise<void> {
  const requestHost = hostOf(ctx);
  if (requestHost !== null) {
    const issuedFor = await sessionTenant(ctx);
    if (issuedFor !== undefined && issuedFor !== (await tenantOfHost(requestHost))) {
      throw new APIError('UNAUTHORIZED', {
        message: 'the session was issued for another address',
      });
    }
  }
  const invitationId = (ctx.body as { invitationId?: unknown } | undefined)?.invitationId;
  // The id is looked up exactly as the library will look it up (the same adapter, which reads a
  // uuid in any letter case and finds nothing for another text). A narrower test here would let
  // an id the library still finds (upper case) pass both refusals below.
  if (typeof invitationId !== 'string') return;
  const invitation = await ctx.context.adapter.findOne<{ organizationId: string }>({
    model: 'invitation',
    where: [{ field: 'id', value: invitationId }],
  });
  if (!invitation) return;
  const host = hostOf(ctx);
  if (host !== null && invitation.organizationId !== (await tenantOfHost(host))) {
    throw new APIError('FORBIDDEN', {
      message: 'an invitation is accepted on the host of its workspace',
    });
  }
  const { stage } = await platformApi().billing_stage(invitation.organizationId);
  if (stage === 'restricted' || stage === 'shut') {
    throw new APIError('PAYMENT_REQUIRED', {
      message: 'the workspace takes no new member until its payment is made',
    });
  }
}

function originOf(request: Request | undefined): string {
  if (request) return new URL(request.url).origin;
  return `${secureCookies() ? 'https' : 'http'}://${platformAppHost('localhost')}`;
}

/**
 * The origin of the platform address with the port `APP_DOMAIN` names (a local stack sets
 * `localhost:<port>`): the origin passkey ceremonies are bound to (design 2.11).
 */
export function platformOrigin(): string {
  const port = /:(\d+)\.?$/.exec((process.env.APP_DOMAIN ?? '').trim())?.[1];
  return `${originOf(undefined)}${port ? `:${port}` : ''}`;
}

/** The passkey relying party: the host of the platform address without its port (design 2.11). */
export function passkeyRpId(): string {
  return platformAppHost('localhost');
}

type Env = Record<string, string | undefined>;

const setting = (env: Env, name: string): string => (env[name] ?? '').trim();

/** Microsoft's own sign-in authority, unless a local environment points `MICROSOFT_AUTHORITY` elsewhere. */
export const MICROSOFT_DEFAULT_AUTHORITY = 'https://login.microsoftonline.com';

/** The claims of a Microsoft identity token that the provider reads. */
interface MicrosoftClaims {
  iss?: unknown;
  tid?: unknown;
  oid?: unknown;
  email?: unknown;
  email_verified?: unknown;
  verified_primary_email?: unknown;
  verified_secondary_email?: unknown;
  name?: unknown;
}

/**
 * The person a Microsoft identity token names, or null when the token is not sound: signed by a
 * key Microsoft published, for this client, issued by `<authority>/<tid>/v2.0` of its own `tid`,
 * with an `oid`. The address counts as verified only when the token says so (`email_verified`) or
 * lists it in `verified_primary_email` or `verified_secondary_email` (design 2.13, rule 1).
 */
export async function microsoftUserInfo(
  idToken: string | undefined,
  options: { authority: string; clientId: string },
): Promise<{ id: string; email?: string; emailVerified: boolean; name: string } | null> {
  if (!idToken) return null;
  const { authority, clientId } = options;
  try {
    const { payload } = await validateToken<MicrosoftClaims>(
      idToken,
      `${authority}/${MICROSOFT_PROVIDER.tenantId}/discovery/v2.0/keys`,
      { audience: clientId, algorithms: ['RS256'] },
    );
    const tid = payload.tid;
    if (typeof tid !== 'string' || payload.iss !== `${authority}/${tid}/v2.0`) return null;
    if (typeof payload.oid !== 'string' || payload.oid === '') return null;
    const email = typeof payload.email === 'string' ? payload.email : undefined;
    const listed = (list: unknown): boolean =>
      email !== undefined && Array.isArray(list) && list.includes(email);
    const emailVerified =
      payload.email_verified !== undefined
        ? payload.email_verified === true
        : listed(payload.verified_primary_email) || listed(payload.verified_secondary_email);
    return {
      id: payload.oid,
      ...(email !== undefined ? { email } : {}),
      emailVerified,
      name: typeof payload.name === 'string' ? payload.name : '',
    };
  } catch {
    return null;
  }
}

/**
 * The `genericOAuth` providers of design 2.13, each only when `deployed` holds it. Google from its
 * discovery address. Microsoft is the fallback of library fact L10 (docs/research/sign-in-methods.md):
 * the built-in provider checks neither the signature nor the issuer of the identity token in the
 * code flow, so it is a `genericOAuth` provider with fixed addresses and our own `getUserInfo`.
 */
export function oauthProviders(deployed: readonly string[], env: Env = process.env) {
  const providers: Parameters<typeof genericOAuth>[0]['config'] = [];
  if (deployed.includes('google')) {
    providers.push({
      providerId: GOOGLE_PROVIDER.providerId,
      discoveryUrl:
        setting(env, GOOGLE_PROVIDER.discoveryEnv) || GOOGLE_PROVIDER.defaultDiscoveryUrl,
      clientId: setting(env, GOOGLE_PROVIDER.clientIdEnv),
      clientSecret: setting(env, GOOGLE_PROVIDER.clientSecretEnv),
      scopes: [...GOOGLE_PROVIDER.scopes],
      requireIdTokenVerification: GOOGLE_PROVIDER.requireIdTokenVerification,
    });
  }
  if (deployed.includes('microsoft')) {
    const authority = (
      setting(env, MICROSOFT_PROVIDER.authorityEnv) || MICROSOFT_DEFAULT_AUTHORITY
    ).replace(/\/+$/, '');
    const clientId = setting(env, MICROSOFT_PROVIDER.clientIdEnv);
    const common = `${authority}/${MICROSOFT_PROVIDER.tenantId}`;
    providers.push({
      providerId: MICROSOFT_PROVIDER.providerId,
      clientId,
      clientSecret: setting(env, MICROSOFT_PROVIDER.clientSecretEnv),
      authorizationUrl: `${common}/oauth2/v2.0/authorize`,
      tokenUrl: `${common}/oauth2/v2.0/token`,
      scopes: [...MICROSOFT_PROVIDER.scope],
      getUserInfo: (tokens) => microsoftUserInfo(tokens.idToken, { authority, clientId }),
    });
  }
  return providers;
}

/**
 * The after hook of the second factor (./signin-hooks.ts, `secondFactorAfter`) as a plugin: the
 * instance's own after hook runs before every plugin's, so only a plugin listed after the
 * two-factor plugin sees the challenge that plugin answers with.
 */
function secondFactorPlugin(sendNotice: NonNullable<AuthDeps['sendNotice']>) {
  return {
    id: 'erp-second-factor',
    hooks: {
      after: [
        {
          matcher: () => true,
          handler: createAuthMiddleware(async (ctx) => {
            await secondFactorAfter(ctx as unknown as SecondFactorHookContext, sendNotice);
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}

function build(deps: AuthDeps) {
  const self: {
    instance?: {
      api: { getSession: (input: never) => Promise<unknown> };
      $context: Promise<{
        internalAdapter: SessionAdapter;
        adapter: {
          update(input: {
            model: string;
            where: { field: string; value: string }[];
            update: Record<string, unknown>;
          }): Promise<unknown>;
        };
      }>;
    };
  } = {};

  /**
   * The actor of a change: the signed-in user of the current request, else `fallbackUserId`
   * (the owner for provisioning, the new member for a server-side addition).
   */
  async function currentActor(fallbackUserId: string | null): Promise<RequestActor> {
    const headers = requestScope.getStore()?.headers;
    type Found = { user?: { id?: string }; session?: { supportStaffId?: string | null } } | null;
    const input = { headers, query: { disableRefresh: true } } as never;
    const found: Found =
      headers?.get('cookie') && self.instance
        ? ((await self.instance.api.getSession(input)) as Found)
        : null;
    return {
      userId: found?.user?.id ?? fallbackUserId,
      staffId: found?.session?.supportStaffId ?? null,
      requestId: headers?.get('x-request-id') || newId(),
    };
  }

  /**
   * The tenant the session of a request was issued for (null on app.<domain>); undefined when
   * the request carries no session. Read as `getSession` of ./index.ts reads it, never refreshed.
   */
  async function sessionTenantOf(ctx: HookContext): Promise<string | null | undefined> {
    const headers = new Headers(ctx.headers ?? ctx.request?.headers);
    if (!headers.get('cookie') || !self.instance) return undefined;
    if (ctx.request) headers.set('host', new URL(ctx.request.url).host);
    type Found = { session?: { tenantId?: string | null } } | null;
    const input = { headers, query: { disableRefresh: true } } as never;
    const found = (await self.instance.api.getSession(input)) as Found;
    return found?.session ? (found.session.tenantId ?? null) : undefined;
  }

  const sendCode =
    deps.sendCode ??
    (async ({
      email,
      code,
      tenantId,
      kind,
    }: {
      email: string;
      code: string;
      tenantId: string | null;
      kind?: 'sign-in' | 'password';
    }) => {
      const props = { code, minutes: CODE_SECONDS / 60 };
      await sendEmail({
        ...(kind === 'password'
          ? await passwordCodeMessage(email, props)
          : await signInCodeMessage(email, props)),
        platform: true,
        // Counted as `emails_sent` of the host's tenant; none on app.<domain>.
        ...(tenantId ? { tenantId } : {}),
      });
    });
  // Design 4.3: the notices about the person's own sign-in, platform mail like the codes.
  const sendNotice: NonNullable<AuthDeps['sendNotice']> =
    deps.sendNotice ??
    (async ({ email, notice, tenantId }) => {
      await sendEmail({
        ...(await securityNoticeMessage(email, { notice, at: new Date() })),
        platform: true,
        ...(tenantId ? { tenantId } : {}),
      });
    });
  // The member limit is the tenant's seat limit: the subscription's quantity, capped by
  // `limits.seats` of its plan and overrides.
  const seatLimit =
    deps.seatLimit ??
    (async (tenantId: string) => {
      const runtime = await platformApi().tenant_runtime(tenantId);
      if (!runtime) return Number.POSITIVE_INFINITY;
      return (await tenantLimits(tenantId, runtime)).seats ?? Number.POSITIVE_INFINITY;
    });

  // The counts of the rate limits live in auth.verification, shared by every instance (F-03),
  // reached through `auth_counter_hit`.
  const limitsDb = authDb();

  // The methods switched on when the instance is built: only they get their providers.
  const deployed = deployedMethods(process.env, deps.builtMethods);

  const sessionHooks = sessionCreateHooks(deps, async () => {
    if (!self.instance) throw new Error('auth: the instance is not built yet');
    return (await self.instance.$context).internalAdapter;
  });

  const instance = betterAuth({
    appName: 'ERP',
    secret: authSecret(),
    basePath: AUTH_BASE_PATH,
    // Every hostname of the product serves sign-in: tenant subdomains, custom domains and
    // app.<domain>. The base URL is the request's own; server calls use app.<domain>.
    baseURL: { allowedHosts: ['*'], protocol: 'auto', fallback: originOf(undefined) },
    trustedOrigins: (request) => (request ? [new URL(request.url).origin] : []),
    // No table SQL: every row of `auth` is reached through a keyed function (F-01,
    // ./adapter-functions.ts). The library never extends a session (`disableSessionRefresh`
    // below); `auth_session_update` caps a raise of `expires_at` all the same, and never moves a
    // support session's later.
    database: functionAdapter(),
    // The library's clean-up asks for expired rows by expiry alone, which no key serves; the code
    // routes delete them through `auth_verification_delete_expired` instead (hook below).
    verification: { disableCleanup: true },
    telemetry: { enabled: false },
    logger: {
      level: 'error',
      log: (level, message, ...args) =>
        console.error(
          `[auth] ${level}`,
          scrubSecrets(message),
          ...args.map((a) => scrubSecrets(String(a))),
        ),
    },
    // Design 2.12: a password exists only for a proven address and is set only with an emailed
    // code; nobody signs up with one. Its routes stay behind the router until `password` is built.
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      requireEmailVerification: true,
      minPasswordLength: PASSWORD_LENGTH.min,
      maxPasswordLength: PASSWORD_LENGTH.max,
      revokeSessionsOnPasswordReset: true,
    },
    // Design 2.13: a provider's account links to a person only by the library's own rule (the
    // local address verified too); no provider token is ever written back on a sign-in.
    account: { accountLinking: { enabled: true }, updateAccountOnSignIn: false },
    // A failed Google or Microsoft sign-in lands on the platform's sign-in page.
    onAPIError: { errorURL: `${platformOrigin()}/login` },
    // Limits per client address and path, on in every environment and counted in the database,
    // so every function instance on the host shares them (./rate-limit.ts). Answers above a
    // limit are 429.
    rateLimit: {
      enabled: true,
      window: 60,
      max: 100,
      customRules: {
        '/email-otp/send-verification-otp': { window: 600, max: 5 },
        '/sign-in/email-otp': { window: 600, max: 10 },
        // Design 4.2: the routes of the other methods.
        '/sign-in/email': { window: 60, max: 10 },
        '/email-otp/request-password-reset': { window: 600, max: 5 },
        '/email-otp/reset-password': { window: 60, max: 10 },
        '/two-factor/*': { window: 60, max: 10 },
        '/passkey/verify-authentication': { window: 60, max: 20 },
        '/sign-in/social': { window: 60, max: 20 },
      },
      customStorage: rateLimitStorage('auth', limitsDb),
    },
    // Design 2.8: the library's renewal is off; each row carries its own limits, set by the hook
    // below, and `signin_session_touch` (./signin-session.ts) is the only thing that extends it.
    session: {
      expiresIn: SESSION_COOKIE_SECONDS,
      disableSessionRefresh: true,
      freshAge: SIGNIN_FRESH_SECONDS,
      additionalFields: {
        tenantId: { type: 'string', required: false, input: false },
        supportStaffId: { type: 'string', required: false, input: false },
        handoffId: { type: 'string', required: false, input: false },
        // The normalised hostname the session was created on (design 2.7): deactivating a custom
        // domain ends the sessions of that name. Set by the hook below only.
        host: { type: 'string', required: false, input: false },
        // Design 3.1 and 4.2: how and when the person proved who they are, and the session's own
        // limits. Set by the hook below only; no request input reaches them.
        methods: { type: 'string[]', required: false, input: false },
        authenticatedAt: { type: 'date', required: false, input: false },
        remember: { type: 'boolean', required: false, input: false },
        idleSeconds: { type: 'number', required: false, input: false },
        absoluteExpiresAt: { type: 'date', required: false, input: false },
        pending: { type: 'string', required: false, input: false },
      },
    },
    advanced: {
      cookiePrefix: 'erp',
      useSecureCookies: secureCookies(),
      // Host-only cookies: never a Domain attribute, never shared across subdomains.
      crossSubDomainCookies: { enabled: false },
      database: { generateId: () => newId() },
      // The client address the host forwards; the key of the rate limits.
      ipAddress: { ipAddressHeaders: ['x-forwarded-for'] },
    },
    databaseHooks: {
      // §6.1 and design 4.2 (./signin-hooks.ts): the tenant and host of the session, then how
      // and when the person proved who they are and the session's limits; R-A and the host's
      // policy refuse; the after hook deletes a session that raced a policy change.
      session: { create: sessionHooks },
    },
    hooks: {
      // At most five codes an hour for one address (sign-in codes and the codes that set a
      // password together), from any client address. The bodies the product never sends are
      // refused; a new password is checked before its code is spent; at most ten wrong passwords
      // an hour for one address (./signin-hooks.ts, ./rate-limit.ts, design 2.12 and 4.3). A
      // session without its person's second factor, and an enrolment-only session outside
      // enrolment, reach no route that works inside a session (`gateSession`); passkeys are
      // registered and deleted only in a full, fresh session of the platform address, never in a
      // support session (`gateSession`, `guardPasskey`). An
      // invitation is accepted only on its workspace's host. The Stripe webhook is answered
      // here, before the plugin's handler: the signature is verified and the event applied once
      // (../billing/webhook.ts).
      before: createAuthMiddleware(async (ctx) => {
        guardBodies(ctx);
        passwordRules(ctx);
        await gateSession(ctx as unknown as SessionLookupContext);
        await guardSecondFactor(ctx as unknown as SessionLookupContext);
        await guardPasskey(ctx as unknown as SessionLookupContext);
        await limitCodeRequests(ctx, limitsDb, 'auth');
        await limitPasswordTries(ctx, limitsDb, 'auth');
        if (CODE_ROUTES.includes(ctx.path)) await sweepExpiredVerifications(limitsDb);
        if (ctx.path === ACCEPT_INVITATION_PATH) {
          await refuseForeignInvitation(
            ctx as unknown as HookContext & InvitationLookup,
            sessionTenantOf,
          );
          return;
        }
        if (ctx.path !== STRIPE_WEBHOOK_PATH) return;
        try {
          return ctx.json(await receiveWebhook(ctx.request, deps.billing));
        } catch (error) {
          if (!(error instanceof WebhookError)) throw error;
          const status = error.status === 400 ? 'BAD_REQUEST' : 'INTERNAL_SERVER_ERROR';
          throw new APIError(status, { message: error.message });
        }
      }),
      // A right password forgets the address's count of wrong ones; a password set is told to
      // the person; a registered passkey joins the registering session's methods and a passkey
      // added or removed is told to the person. Leaving has no hook of its own in the
      // organization plugin.
      after: createAuthMiddleware(async (ctx) => {
        await clearPasswordTries(ctx, limitsDb, 'auth');
        await sendSecurityNotice(ctx, sendNotice);
        await passkeyAfter(ctx as unknown as PasskeyHookContext, sendNotice);
        if (ctx.path !== '/organization/leave') return;
        const left = ctx.context.returned as
          | { id?: string; organizationId?: string; userId?: string }
          | undefined;
        if (!left || left instanceof Error || !left.id || !left.organizationId) return;
        await recordChange(
          left.organizationId,
          await currentActor(left.userId ?? null),
          'member.remove',
          left.id,
          { userId: left.userId ?? null, organizationId: left.organizationId },
        );
      }),
    },
    plugins: [
      emailOTP({
        otpLength: 6,
        expiresIn: CODE_SECONDS,
        allowedAttempts: CODE_ATTEMPTS,
        storeOTP: 'hashed',
        disableSignUp: false,
        async sendVerificationOTP({ email, otp, type }, ctx) {
          // Sign-in codes are delivered, and the codes that set a password (design 2.12) only
          // when asked for by the password route the router lets through once `password` is on
          // (asked for at the code route, such a code is not sent, as before). The product has no
          // email change and no other kind of code.
          const path = (ctx as { path?: string } | undefined)?.path;
          const passwordCode = type === 'forget-password' && path === PASSWORD_CODE_PATH;
          if (type !== 'sign-in' && !passwordCode) return;
          const host = hostOf(ctx as HookContext | undefined);
          const tenantId = host ? await tenantOfHost(host) : null;
          await sendCode({
            email,
            code: otp,
            tenantId,
            kind: passwordCode ? 'password' : 'sign-in',
          });
        },
      }),
      organization({
        allowUserToCreateOrganization: false,
        disableOrganizationDeletion: true,
        invitationExpiresIn: INVITATION_SECONDS,
        membershipLimit: async (_user, org) => seatLimit(org.id),
        // The library's own roles gate nothing: only allow-listed endpoints are reachable, and
        // the product's access comes from tenant.user_roles. Every member may therefore call the
        // server-side member and invitation functions; `members.*` checks `manageMembers`.
        roles: { owner: ownerAc, admin: adminAc, member: adminAc },
        // The invitation email is the job `auth.invitation.email` on the event
        // `invitation.create` (../jobs/invitation-email.ts): by default the request sends nothing.
        async sendInvitationEmail(data) {
          if (!deps.sendInvitation) return;
          await deps.sendInvitation({
            email: data.email,
            invitationId: data.id,
            tenantId: data.organization.id,
            inviterUserId: data.inviter.user.id,
          });
        },
        organizationHooks: {
          // §7.2: only provisionOrganization creates an organization, and its id is the tenant id.
          async beforeCreateOrganization() {
            const run = provisioning.getStore();
            if (!run) {
              throw new APIError('FORBIDDEN', {
                message: 'organizations are created by provisioning only',
              });
            }
            return { data: { id: run.tenantId, slug: run.tenantId } };
          },
          async afterCreateOrganization({ organization: org, user }) {
            await recordChange(org.id, await currentActor(user.id), 'organization.create', org.id, {
              name: org.name,
            });
          },
          async afterUpdateOrganization({ organization: org, user }) {
            if (!org) return;
            await recordChange(org.id, await currentActor(user.id), 'organization.update', org.id, {
              name: org.name,
            });
          },
          async afterAddMember({ member, user }) {
            await recordChange(
              member.organizationId,
              await currentActor(user.id),
              'member.add',
              member.id,
              { userId: member.userId },
            );
          },
          async afterUpdateMemberRole({ member, user }) {
            await recordChange(
              member.organizationId,
              await currentActor(user.id),
              'member.update',
              member.id,
              { userId: member.userId },
            );
          },
          async afterRemoveMember({ member }) {
            await recordChange(
              member.organizationId,
              await currentActor(null),
              'member.remove',
              member.id,
              { userId: member.userId },
            );
          },
          async beforeCreateInvitation() {
            const carried = invitationRoles.getStore();
            if (!carried || carried.roleIds.length === 0) return;
            return { data: { role: carried.roleIds.join(',') } };
          },
          async afterCreateInvitation({ invitation, inviter }) {
            await recordChange(
              invitation.organizationId,
              await currentActor(inviter.id),
              'invitation.create',
              invitation.id,
              { email: invitation.email },
            );
          },
          async afterCancelInvitation({ invitation, cancelledBy }) {
            await recordChange(
              invitation.organizationId,
              await currentActor(cancelledBy.id),
              'invitation.cancel',
              invitation.id,
              { email: invitation.email },
            );
          },
          async afterRejectInvitation({ invitation, user }) {
            await recordChange(
              invitation.organizationId,
              await currentActor(user.id),
              'invitation.reject',
              invitation.id,
              { email: invitation.email },
            );
          },
          async afterAcceptInvitation({ invitation, member, user }) {
            const actor = await currentActor(user.id);
            await recordChange(
              invitation.organizationId,
              actor,
              'invitation.accept',
              invitation.id,
              { email: invitation.email },
            );
            await recordChange(member.organizationId, actor, 'member.add', member.id, {
              userId: member.userId,
            });
            // The invitation named tenant roles: the new member gets them, and the library's
            // own role of the member goes back to a name it knows.
            const roleIds = roleIdsOf(invitation.role);
            if (roleIds.length > 0) {
              await setUserRoles(getTenantDb(member.organizationId), actor, user.id, roleIds);
              await (await self.instance?.$context)?.adapter.update({
                model: 'member',
                where: [{ field: 'id', value: member.id }],
                update: { role: 'member' },
              });
            }
          },
        },
      }),
      billingPlugin(deps.billing),
      // Design 2.10: the authenticator; its sign-in challenge also runs after the emailed code.
      widenTwoFactorAfter(twoFactor({ issuer: 'ERP', allowPasswordless: true }), SIGN_IN_CODE_PATH),
      // Design 2.11: passkeys of the platform address. `rpID` and `origin` are fixed because the
      // instance answers any host (library fact L2), and user verification is required at
      // registration and sign-in (L3), so a passkey counts as both factors. The column
      // `credential_id` is mapped by the adapter (./adapter-functions.ts), which names the
      // library's `credentialID` field. Our own gate (`gateSession`) asks for a full sign-in no
      // older than 15 minutes before the library's own checks.
      passkey({
        rpID: passkeyRpId(),
        rpName: 'ERP',
        origin: platformOrigin(),
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      }),
      // Design 2.13: Google and Microsoft (see `oauthProviders`); no provider when neither is on.
      genericOAuth({ config: oauthProviders(deployed) }),
      // Design 2.10 and 4.3: the step cookie, the end of weak sessions at enrolment and the
      // authenticator notices. Last, so its after hook sees the two-factor plugin's challenge.
      secondFactorPlugin(sendNotice),
    ],
  });
  self.instance = instance;
  return instance;
}

export type ClientAuthInstance = ReturnType<typeof build>;

const instances = new WeakMap<ClientAuth, ClientAuthInstance>();
const depsByAuth = new WeakMap<ClientAuth, AuthDeps>();

/**
 * Builds the client instance. The returned object is the library's handler and endpoints, each
 * run inside the request scope that tells the change hooks who acts.
 */
export function createClientAuth(deps: AuthDeps = {}): ClientAuth {
  const instance = build(deps);
  const api: Record<string, AuthEndpoint> = {};
  for (const [name, endpoint] of Object.entries(instance.api as Record<string, AuthEndpoint>)) {
    const wrapped = ((input?: { headers?: HeadersInit }) =>
      requestScope.run({ headers: new Headers(input?.headers) }, () =>
        endpoint(input),
      )) as AuthEndpoint;
    api[name] = Object.assign(wrapped, endpoint, {
      path: endpoint.path,
      options: endpoint.options,
    });
  }
  const auth: ClientAuth = {
    handler: (request: Request) =>
      requestScope.run({ headers: request.headers }, () => instance.handler(request)),
    api,
  };
  instances.set(auth, instance);
  depsByAuth.set(auth, deps);
  return auth;
}

/**
 * The deps a `ClientAuth` was made with (the router reads `builtMethods` and `tenantFeatures`);
 * none for an object `createAuth` did not make.
 */
export function depsOf(auth: ClientAuth): AuthDeps {
  return depsByAuth.get(auth) ?? {};
}

/** The typed library instance behind a `ClientAuth` made by `createAuth`. */
export function instanceOf(auth: ClientAuth): ClientAuthInstance {
  const instance = instances.get(auth);
  if (!instance) throw new TypeError('auth: the instance was not made by createAuth');
  return instance;
}
