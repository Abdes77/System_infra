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
// Microsoft are configured only when `deployedMethods()` holds them (`oauthProviders` of
// ./signin-providers.ts, the one file that names their addresses); the rules against account
// takeover of design 2.13 are hooks of ./signin-hooks.ts (`guardSocialStart`, `socialStartAfter`,
// `providerUserCreate`, `providerAccountCreate`, R-A in the session hook). The second factor's own
// step cookie, enrolment and notices live in ./signin-hooks.ts and ./signin-step.ts.
import { AsyncLocalStorage } from 'node:async_hooks';
import { passkey } from '@better-auth/passkey';
import { authDb, countLeavingAnew, getTenantDb, normaliseHost, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { getUserRoleIds, removeOrgMember, setUserRoles } from '@erp/permissions/server';
import { type BetterAuthPlugin, betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { emailOTP, genericOAuth, organization, twoFactor } from 'better-auth/plugins';
import { adminAc, ownerAc } from 'better-auth/plugins/organization/access';
import { sendEmail } from '../adapters/email.ts';
import { scrubError, scrubSecrets } from '../adapters/scrub.ts';
import { seatsInForce } from '../billing/index.ts';
import { billingPlugin } from '../billing/plugin.ts';
import {
  receiveWebhook,
  STRIPE_WEBHOOK_PATH,
  sayRefused,
  WebhookError,
} from '../billing/webhook.ts';
import { type Delegation, delegationOf, placesIn, withDelegation } from '../delegation.ts';
import { appDomain as domainOf, platformAppHost, resolveWorkspace } from '../domain.ts';
import {
  passwordCodeLook,
  passwordCodeMessage,
  securityNoticeMessage,
  signInCodeMessage,
} from '../emails/index.ts';
import { hostCookie } from '../middleware/host-cookie.ts';
// A cycle (../scim/mapping.ts asks `isMember` of ./index.ts): used inside functions only.
import { recomputeMembers, rolesOfJoining } from '../scim/mapping.ts';
import {
  deleteVerification,
  functionAdapter,
  sweepExpiredVerifications,
} from './adapter-functions.ts';
import { afterAnswer, answering } from './after-answer.ts';
import { AUTH_BASE_PATH } from './allow-list.ts';
import { cancelInvitation, type RequestActor, recordChange } from './changes.ts';
import { sameCodeRefusal } from './code-refusal.ts';
import { clearLeftRoles, NoMember } from './left-roles.ts';
import {
  CLIENT_ADDRESS_HEADER,
  clearPasswordTries,
  clearSessionTries,
  limitCodeRequests,
  limitPasswordTries,
  limitSessionTries,
  PASSWORD_CODE_PATH,
  rateLimitStorage,
  SEND_CODE_PATH,
  unmailedCodeRequest,
  withClientAddress,
} from './rate-limit.ts';
import { inSeatScope, limitMembers } from './seats.ts';
import { endOwnSession, SIGN_OUT_UNCOUNTED } from './sign-out.ts';
import { browserAfter } from './signin-browser.ts';
import {
  authenticatorNotice,
  gateSession,
  guardBodies,
  guardPasskey,
  guardSecondFactor,
  guardSocialStart,
  hostOf,
  PASSWORD_LENGTH,
  PASSWORD_RESET_ROUTE,
  type PasskeyHookContext,
  passkeyAfter,
  passwordRules,
  providerAccountCreate,
  providerUserCreate,
  type SecondFactorHookContext,
  type SessionAdapter,
  type SessionLookupContext,
  secondFactorAfter,
  sendSecurityNotice,
  sessionCreateHooks,
  sessionUserId,
  socialStartAfter,
  tenantOfHost,
} from './signin-hooks.ts';
import { deployedMethods } from './signin-methods.ts';
// A cycle (./signin-providers.ts reads LOCAL_ENVS of this file): both sides read the other's
// exports only inside functions, never while the modules load.
import { oauthProviders } from './signin-providers.ts';
import { settlingTwoFactor, widenTwoFactorAfter } from './two-factor.ts';
import type { AuthDeps, AuthEndpoint, AuthWorkspace, ClientAuth } from './types.ts';
import { noting, notingAuthDb, notingWrite, surfacingUnavailable } from './unavailable.ts';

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

/** What undoing a joining uses of the library's store, in one transaction of it. */
interface JoiningStore {
  /** Answers how many rows went. */
  deleteMany(input: { model: string; where: { field: string; value: string }[] }): Promise<number>;
  incrementOne(input: {
    model: string;
    where: { field: string; value: string }[];
    increment: Record<string, number>;
    set: Record<string, unknown>;
  }): Promise<unknown>;
}

/** The actor of a server-side change made for no signed-in person (the tenant's directory). */
export const changeActor = new AsyncLocalStorage<RequestActor>();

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

/** What the password code's hook reads of the library's context. */
interface VerificationReader {
  context: { internalAdapter: { findVerificationValue(identifier: string): Promise<unknown> } };
}

const appDomain = (): string => domainOf('localhost');

/**
 * Records a membership the library has written. In the same transaction the person's own things are
 * no longer counted as those of somebody who left, so their 30 days begin anew when they leave again,
 * also when no run of the sweep meets them before (../personal/sweep.ts). Every way in that goes
 * through the library comes here; a restore writes memberships itself and does the same.
 */
function recordJoining(
  member: { id: string; organizationId: string; userId: string },
  actor: RequestActor,
): Promise<void> {
  const { id, organizationId, userId } = member;
  return recordChange(organizationId, actor, 'member.add', id, { userId }, (tx) =>
    countLeavingAnew(tx, userId),
  );
}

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

/**
 * `AuthDeps.workspace` as it is compared: both names by `normaliseHost`. Throws when either is
 * blank or both are one host (`createApp` checks the rest of its option before it builds one).
 */
function aliasOf(workspace: AuthWorkspace | undefined): AuthWorkspace | null {
  if (!workspace) return null;
  const host = normaliseHost(workspace.host ?? '');
  const tenantHost = normaliseHost(workspace.tenantHost ?? '');
  if (host === '' || tenantHost === '') throw new Error('createAuth: workspace host is blank');
  if (host === tenantHost) throw new Error('createAuth: workspace host is its tenant host');
  return { host, tenantHost };
}

/**
 * The tenant of a request's hostname for one instance. Without an alias, §6.1 (`tenantOfHost`).
 * On the workspace's instance (design part 19, 2.36) only the workspace host has one: the tenant
 * of `tenantHost`, unless the workspace host is itself some tenant's address (the host stage then
 * serves nothing there either); every other hostname has none, so a session or a code of the
 * instance can name no other tenant.
 */
function tenantResolver(alias: AuthWorkspace | null): (host: string) => Promise<string | null> {
  if (!alias) return tenantOfHost;
  return async (host) => {
    if (normaliseHost(host) !== alias.host) return null;
    if ((await resolveWorkspace(alias.host)) !== null) return null;
    return tenantOfHost(alias.tenantHost);
  };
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

/** The route the client reads its session through (allow-listed). */
const GET_SESSION_PATH = '/get-session';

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
 * `sessionOf` gives the tenant the request's session was issued for (null on app.<domain>) and
 * its host, or undefined without a session: the library then answers 401 itself. `tenantOf` is
 * the instance's tenant of a hostname. On the workspace's instance (`alias`, design part 19, 2.36)
 * only a session issued on the workspace host may accept: any other, and one the instance does not
 * show (undefined), is refused with 401 before the library reads the cookie itself.
 */
async function refuseForeignInvitation(
  ctx: HookContext & InvitationLookup,
  sessionOf: (ctx: HookContext) => Promise<SessionOrigin | undefined>,
  tenantOf: (host: string) => Promise<string | null>,
  alias: AuthWorkspace | null,
): Promise<void> {
  const requestHost = hostOf(ctx);
  const issued = requestHost !== null || alias ? await sessionOf(ctx) : undefined;
  const foreign =
    (alias !== null && issued?.host !== alias.host) ||
    (requestHost !== null &&
      issued !== undefined &&
      issued.tenantId !== (await tenantOf(requestHost)));
  if (foreign) {
    throw new APIError('UNAUTHORIZED', {
      message: 'the session was issued for another address',
    });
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
  if (host !== null && invitation.organizationId !== (await tenantOf(host))) {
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

/** The tenant (null on app.<domain>) and normalised host a session was issued for. */
interface SessionOrigin {
  tenantId: string | null;
  host: string | null;
}

/**
 * Whether a value `/get-session` returned is a session issued on another host than `aliasHost`
 * (no session and an error are left as they are).
 */
function foreignSession(returned: unknown, aliasHost: string): boolean {
  if (!returned || typeof returned !== 'object' || returned instanceof Error) return false;
  const session = (returned as { session?: { host?: string | null } | null }).session;
  if (!session) return false;
  return (session.host ?? null) !== aliasHost;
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

/**
 * The after hook of the second factor (./signin-hooks.ts, `secondFactorAfter`) as a plugin: the
 * instance's own after hook runs before every plugin's, so only a plugin listed after the
 * two-factor plugin sees the challenge that plugin answers with.
 */
function secondFactorPlugin(
  sendNotice: NonNullable<AuthDeps['sendNotice']>,
  tenantOf: (host: string) => Promise<string | null>,
) {
  return {
    id: 'erp-second-factor',
    hooks: {
      after: [
        {
          matcher: () => true,
          handler: createAuthMiddleware(async (ctx) => {
            await secondFactorAfter(
              ctx as unknown as SecondFactorHookContext,
              sendNotice,
              tenantOf,
            );
            await noting(() => browserAfter(ctx));
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}

function build(deps: AuthDeps, alias: AuthWorkspace | null) {
  // The hooks read the tenant of the host on a connection of their own (./unavailable.ts).
  const resolveTenant = tenantResolver(alias);
  const tenantOf = (host: string) => noting(() => resolveTenant(host));
  const self: {
    instance?: {
      api: { getSession: (input: never) => Promise<unknown> };
      $context: Promise<{
        internalAdapter: SessionAdapter;
        adapter: {
          count(input: {
            model: string;
            where: { field: string; value: string }[];
          }): Promise<number>;
          update(input: {
            model: string;
            where: { field: string; value: string }[];
            update: Record<string, unknown>;
          }): Promise<unknown>;
          incrementOne(input: {
            model: string;
            where: { field: string; value: string }[];
            increment: Record<string, number>;
            set: Record<string, unknown>;
          }): Promise<unknown>;
          transaction<R>(work: (tx: JoiningStore) => Promise<R>): Promise<R>;
        };
      }>;
    };
  } = {};

  /**
   * The actor of a change: the one the server gave (`changeActor`), else the signed-in user of the
   * current request, else `fallbackUserId` (the owner for provisioning, the new member for a
   * server-side addition).
   */
  async function currentActor(fallbackUserId: string | null): Promise<RequestActor> {
    const given = changeActor.getStore();
    if (given) return given;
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

  /** Whether the sign-in store holds a member row with these values now. */
  async function hasMember(where: Record<string, string>): Promise<boolean> {
    if (!self.instance) throw new Error('the sign-in instance is not built yet');
    const { adapter } = await self.instance.$context;
    const n = await adapter.count({
      model: 'member',
      where: Object.entries(where).map(([field, value]) => ({ field, value })),
    });
    return n > 0;
  }

  /**
   * Whether whoever made the invitation is a member still and, holding the roles `held`, covers
   * every role it names as `delegation` has them.
   */
  async function inviterCovers(
    delegation: Delegation,
    invitation: { organizationId: string; inviterId: string; role?: string | null },
    held: readonly string[],
    tx: Parameters<typeof placesIn>[0],
    joined: string | null,
  ): Promise<boolean> {
    const { organizationId, inviterId } = invitation;
    const change = { before: [], after: roleIdsOf(invitation.role) };
    // Who is not a member yet is in no unit or group: what an earlier membership left goes first.
    // Once they are one (`joined`) somebody may have placed them, before their roles are written.
    const who = { actorId: inviterId, userId: joined };
    const places = await placesIn(tx, delegation, who, change, { lock: joined !== null });
    if (delegation.uncovered(held, change, 'members', places).length > 0) return false;
    return hasMember({ organizationId, userId: inviterId });
  }

  /**
   * Takes what an earlier membership of somebody who is no member left in the tenant: roles and
   * links (./left-roles.ts), units and groups, which role rules read.
   */
  async function clearLeft(organizationId: string, actor: RequestActor, userId: string) {
    const db = getTenantDb(organizationId);
    const isMemberNow = () => hasMember({ organizationId, userId });
    await clearLeftRoles(db, actor, userId, isMemberNow);
    if (!(await isMemberNow())) await removeOrgMember(db, actor, userId);
  }

  /**
   * What a new member gets by the invitation they accepted. It named tenant roles: the new member
   * gets them, and the library's own role of the member goes back to a name it knows. Only while
   * this membership lasts, looked at under the lock (./left-roles.ts): removed meanwhile, they get
   * nothing, also when another invitation made them a member again. Roles somebody gave them since
   * they became a member stay. Whether the inviter covers the roles is asked again there: when they
   * lost that since the look before, the member gets none of them. Where the tenant's directory
   * decides their roles (docs/design/part-12.md 2.22), the invitation gives none: `recomputeMembers`
   * does.
   */
  async function giveInvited(
    invitation: { organizationId: string; inviterId: string; role?: string | null },
    member: { id: string; userId: string },
    actor: RequestActor,
  ): Promise<void> {
    const { organizationId } = invitation;
    const db = getTenantDb(organizationId);
    const roleIds = roleIdsOf(invitation.role);
    if (roleIds.length > 0) {
      const given = await rolesOfJoining(db, member.userId, roleIds);
      await withDelegation(organizationId, (delegation, stillPublished) =>
        setUserRoles(db, actor, member.userId, given, {
          decide: async (change) => {
            await stillPublished(change);
            if (change.before.length > 0 || !(await hasMember({ id: member.id }))) {
              throw new NoMember();
            }
            const held = await change.roleIdsOf(invitation.inviterId);
            if (!(await inviterCovers(delegation, invitation, held, change.tx, member.userId))) {
              throw new NoMember();
            }
            return { keepHeld: [], issues: [] };
          },
        }),
      ).catch((error: unknown) => {
        if (!(error instanceof NoMember)) throw error;
      });
      await (await self.instance?.$context)?.adapter.update({
        model: 'member',
        where: [{ field: 'id', value: member.id }],
        update: { role: 'member' },
      });
    }
    // What the directory gives someone it manages: nothing while they were no member.
    await recomputeMembers(db, actor, { by: 'user_id', ids: [member.userId] });
  }

  /**
   * Undoes a joining whose part in the tenant failed: the membership goes and the invitation is open
   * again, in one transaction of the sign-in store, so the person can accept it once more. A
   * membership that somebody else ended meanwhile stays ended, and its invitation stays used. What
   * the tenant holds of the joining is taken back after that: `recorded`, its audit log names the new
   * member, so it names the end too. Should the tenant still not answer, that is logged: roles of
   * somebody who is no member give nothing and go before the next acceptance (`clearLeft`).
   */
  async function undoJoining(
    invitation: { id: string; organizationId: string },
    member: { id: string; userId: string },
    actor: RequestActor | null,
    recorded: boolean,
  ): Promise<void> {
    const adapter = (await self.instance?.$context)?.adapter;
    if (!adapter) throw new Error('the sign-in instance is not built yet');
    const { organizationId } = invitation;
    const ended = await adapter.transaction(async (tx) => {
      const where = [{ field: 'id', value: member.id }];
      if ((await tx.deleteMany({ model: 'member', where })) === 0) return false;
      const reopened = await tx.incrementOne({
        model: 'invitation',
        where: [
          { field: 'id', value: invitation.id },
          { field: 'status', value: 'accepted' },
        ],
        increment: {},
        set: { status: 'pending' },
      });
      if (!reopened) throw new Error('the accepted invitation is not there to open again');
      return true;
    });
    if (!ended || !actor) return;
    const steps = [
      () => clearLeft(organizationId, actor, member.userId),
      async () => {
        if (!recorded) return;
        const detail = { userId: member.userId };
        await recordChange(organizationId, actor, 'member.remove', member.id, detail);
      },
    ];
    for (const step of steps) {
      await step().catch((error: unknown) => {
        console.error(`[auth] joining undone, the tenant not told: ${scrubError(error)}`);
      });
    }
  }

  /**
   * The tenant (null on app.<domain>) and host the session of a request was issued for; undefined
   * when the request carries no session, or one this instance does not show (on the workspace's
   * instance, a session of another host). Read as `getSession` of ./index.ts reads it, never
   * refreshed.
   */
  async function sessionOriginOf(ctx: HookContext): Promise<SessionOrigin | undefined> {
    const headers = new Headers(ctx.headers ?? ctx.request?.headers);
    if (!headers.get('cookie') || !self.instance) return undefined;
    if (ctx.request) headers.set('host', new URL(ctx.request.url).host);
    type Found = { session?: { tenantId?: string | null; host?: string | null } } | null;
    const input = { headers, query: { disableRefresh: true } } as never;
    const found = (await self.instance.api.getSession(input)) as Found;
    if (!found?.session) return undefined;
    return { tenantId: found.session.tenantId ?? null, host: found.session.host ?? null };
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
  // The password code's email is rendered here once, for every request alike, not at the first
  // known address. A failure shows again, and is logged, when a mail is due.
  if (!deps.sendCode && deployedMethods(process.env, deps.builtMethods).includes('password')) {
    void passwordCodeLook({ minutes: CODE_SECONDS / 60 }).catch(() => {});
  }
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
  // The member limit is the number of users in force, which `members.invite` asks too: a running
  // trial's, else what the plan, the overrides and the bought seats say.
  const seatLimit =
    deps.seatLimit ??
    (async (tenantId: string) => (await seatsInForce(tenantId)) ?? Number.POSITIVE_INFINITY);

  // The counts of the rate limits live in auth.verification, shared by every instance (F-03),
  // reached through `auth_counter_hit`.
  const limitsDb = notingAuthDb(authDb(), 'counters');

  // The methods switched on when the instance is built: only they get their providers.
  const deployed = deployedMethods(process.env, deps.builtMethods);

  const internalAdapterOf = async (): Promise<SessionAdapter> => {
    if (!self.instance) throw new Error('auth: the instance is not built yet');
    return (await self.instance.$context).internalAdapter;
  };
  const sessionHooks = sessionCreateHooks(deps, internalAdapterOf, tenantOf);

  // Google and Microsoft (design 2.13): configured when the instance is built, offered while they
  // are also switched on (`guardSocialStart`, rule 5).
  const providers = oauthProviders(deployed);
  const configured = providers.map((p) => p.providerId);
  const offeredProviders = (): string[] => {
    const now = deployedMethods(process.env, deps.builtMethods);
    return configured.filter((p) => now.includes(p));
  };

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
    database: functionAdapter(notingAuthDb(authDb())),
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
    // Design 2.13: a known Google or Microsoft account is found by its subject id (the library's
    // own lookup by provider and account id comes first). A provider's account links to a person
    // only by the library's own rule: the provider asserted the address as verified and the local
    // address is verified too (rules 1 and 3); no provider is trusted without that, and no address
    // other than the person's own is linked. No provider token is ever written back on a sign-in
    // (rule 4; `auth_account_insert` stores none in the first place).
    account: {
      accountLinking: {
        enabled: true,
        requireLocalEmailVerified: true,
        allowDifferentEmails: false,
      },
      updateAccountOnSignIn: false,
    },
    // A failed Google or Microsoft sign-in lands on the platform's sign-in page.
    onAPIError: { errorURL: `${platformOrigin()}/login` },
    // Limits per client address and path, on in every environment and counted in the database,
    // so every function instance on the host shares them (./rate-limit.ts). Answers above a
    // limit are 429. Stripe's webhook has none: Stripe sends the events of every tenant from few
    // addresses, and what is not signed is refused before any statement (../billing/webhook.ts).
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
        [STRIPE_WEBHOOK_PATH]: false,
        ...SIGN_OUT_UNCOUNTED,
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
        /** The session this sign-in began with in the browser (platform migration 1291). */
        browserId: { type: 'string', required: false, input: false },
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
      // `__Host-` and not the library's `__Secure-`, which any name of the domain may set
      // (../middleware/host-cookie.ts). The library would put its own in front, so it is told of none.
      cookiePrefix: hostCookie('erp', secureCookies()),
      useSecureCookies: false,
      defaultCookieAttributes: { secure: secureCookies() },
      // Host-only cookies: never a Domain attribute, never shared across subdomains.
      crossSubDomainCookies: { enabled: false },
      database: { generateId: () => newId() },
      // The client address, the key of the rate limits: ours (`withClientAddress`), never the
      // library's own reading of `x-forwarded-for`.
      ipAddress: { ipAddressHeaders: [CLIENT_ADDRESS_HEADER] },
    },
    databaseHooks: {
      // §6.1 and design 4.2 (./signin-hooks.ts): the tenant and host of the session, then how
      // and when the person proved who they are and the session's limits; R-A and the host's
      // policy refuse; the after hook deletes a session that raced a policy change.
      session: { create: sessionHooks },
      // Design 2.13 rule 1: no person from an address the provider did not verify; rule 6 (R-A):
      // no Google or Microsoft account linked to a person who has an authenticator.
      user: { create: { before: async (user, ctx) => providerUserCreate(user, ctx) } },
      account: {
        create: {
          before: async (account, ctx) => providerAccountCreate(account, ctx, internalAdapterOf),
        },
      },
      // Asked for a password code for an unknown address, the library reads the code it has just
      // stored and deletes it. The deletion waits until the answer has been sent: before it, a
      // known address (which reads its code too, `sendVerificationOTP` below) and an unknown one
      // run the same statements. Nobody was sent that code, and it expires by itself.
      verification: {
        delete: {
          before: async ({ id }, ctx) => {
            if (ctx?.path !== PASSWORD_CODE_PATH) return;
            afterAnswer('unused password code not deleted', () => deleteVerification(limitsDb, id));
            return false;
          },
        },
      },
    },
    hooks: {
      // At most five codes an hour for one address (sign-in codes and the codes that set a
      // password together), from any client address. A Google or Microsoft sign-in starts only
      // with a provider that is offered and a path to return to (`guardSocialStart`, design 2.13
      // rule 5); its start writes the step cookie (`socialStartAfter`). The bodies the product
      // never sends are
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
        await endOwnSession(ctx, (token) =>
          notingWrite(() => platformApi().signin_sign_out(token)),
        );
        guardBodies(ctx);
        guardSocialStart(ctx, offeredProviders());
        passwordRules(ctx);
        await gateSession(ctx as unknown as SessionLookupContext);
        await guardSecondFactor(
          ctx as unknown as SessionLookupContext,
          tenantOf,
          alias?.host ?? null,
        );
        await guardPasskey(
          ctx as unknown as SessionLookupContext,
          deployedMethods(process.env, deps.builtMethods),
          tenantOf,
          alias?.host ?? null,
        );
        if (unmailedCodeRequest(ctx)) return ctx.json({ success: true });
        // Before the count: a failed clean-up refuses the request, which then mails nothing.
        if (CODE_ROUTES.includes(ctx.path)) await sweepExpiredVerifications(limitsDb);
        await limitCodeRequests(ctx, limitsDb, 'auth');
        await limitPasswordTries(ctx, limitsDb, 'auth');
        await limitSessionTries(ctx, limitsDb, 'auth', () =>
          sessionUserId(ctx as unknown as SessionLookupContext),
        );
        if (ctx.path === ACCEPT_INVITATION_PATH) {
          await noting(() =>
            refuseForeignInvitation(
              ctx as unknown as HookContext & InvitationLookup,
              sessionOriginOf,
              tenantOf,
              alias,
            ),
          );
          return;
        }
        if (ctx.path !== STRIPE_WEBHOOK_PATH) return;
        try {
          return ctx.json(await receiveWebhook(ctx.request, deps.billing));
        } catch (error) {
          if (!(error instanceof WebhookError)) throw error;
          if (error.status === 409) throw new APIError('CONFLICT', { message: error.message });
          // A refused signature (400) or no secret (500): answered as the library answers a thrown
          // error, without its log line for each one (`sayRefused` says it once a minute).
          sayRefused(error.message);
          return Response.json({ message: error.message }, { status: error.status });
        }
      }),
      // A right password forgets the address's count of wrong ones; a password set is told to
      // the person; a registered passkey joins the registering session's methods and a passkey
      // added or removed is told to the person. Leaving has no hook of its own in the
      // organization plugin. On the workspace's instance a session issued on another host is no
      // session (design part 19, 2.36): `/get-session`, for the client and for server calls
      // (`getSession` of ./index.ts), answers null for it.
      after: createAuthMiddleware(async (ctx) => {
        if (alias && ctx.path === GET_SESSION_PATH) {
          if (foreignSession(ctx.context.returned, alias.host)) return ctx.json(null);
          return;
        }
        await clearPasswordTries(ctx, limitsDb, 'auth');
        await clearSessionTries(ctx, limitsDb, 'auth');
        socialStartAfter(ctx);
        await sendSecurityNotice(ctx, sendNotice, tenantOf);
        await passkeyAfter(ctx as unknown as PasskeyHookContext, sendNotice, tenantOf);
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
          const kind = passwordCode ? 'password' : 'sign-in';
          // The tenant only names whom the mail is counted for: a failed look-up holds no code back.
          const tenant = async () => {
            try {
              return host ? await tenantOf(host) : null;
            } catch (error) {
              console.error(`[auth] ${kind} code: tenant not looked up: ${scrubError(error)}`);
              return null;
            }
          };
          // The password code goes to a known address only: all of its work, the look-up of the
          // tenant included, begins after the answer has been sent, so the answer's time does not
          // tell a known address from an unknown one (T05S14a F3). The sign-in code goes to every
          // address and is awaited as before.
          if (passwordCode) {
            afterAnswer('password code not sent', async () => {
              await sendCode({ email, code: otp, tenantId: await tenant(), kind });
            });
            // The read an unknown address costs (`databaseHooks.verification` above).
            const { internalAdapter } = (ctx as unknown as VerificationReader).context;
            await internalAdapter.findVerificationValue(`forget-password-otp-${email}`);
            return;
          }
          await sendCode({ email, code: otp, tenantId: await tenant(), kind });
        },
      }),
      organization({
        allowUserToCreateOrganization: false,
        disableOrganizationDeletion: true,
        invitationExpiresIn: INVITATION_SECONDS,
        // The library only compares a count with it; the row is written under the same limit
        // (./seats.ts), so members who join at one moment do not pass it.
        membershipLimit: async (_user, org) => {
          const limit = await noting(() => seatLimit(org.id));
          limitMembers(org.id, limit);
          return limit;
        },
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
            await recordJoining(member, await currentActor(user.id));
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
          // A new member starts with the roles of the invitation and no others: what an earlier
          // membership left (a removal cut short, a role given while it ran) goes first.
          // Nothing is accepted yet: a tenant database lost here is noted (./unavailable.ts).
          beforeAcceptInvitation: ({ invitation, user }) =>
            noting(async () => {
              const { organizationId } = invitation;
              const db = getTenantDb(organizationId);
              const actor = await currentActor(user.id);
              // Whoever made the invitation must still cover its roles as they are now (design part
              // 12, 2.13). If not, it is cancelled and answered like any invitation that is not
              // open any more: nobody becomes a member without the roles they were promised.
              const roleIds = roleIdsOf(invitation.role);
              if (roleIds.length > 0) {
                const held = await getUserRoleIds(db, invitation.inviterId);
                const delegation = await delegationOf(organizationId);
                if (
                  !(await db.read((tx) => inviterCovers(delegation, invitation, held, tx, null)))
                ) {
                  await cancelInvitation(organizationId, actor, invitation, async (from, to) => {
                    const { adapter } = (await self.instance?.$context) ?? {};
                    const where = [
                      { field: 'id', value: invitation.id },
                      { field: 'status', value: from },
                    ];
                    const set = { status: to };
                    return Boolean(
                      await adapter?.incrementOne({
                        model: 'invitation',
                        where,
                        increment: {},
                        set,
                      }),
                    );
                  });
                  throw new APIError('BAD_REQUEST', {
                    code: 'INVITATION_NOT_FOUND',
                    message: 'Invitation not found',
                  });
                }
              }
              await clearLeft(organizationId, actor, user.id);
            }),
          // The person is a member by now, in the sign-in store; what follows is the tenant's. An
          // error there undoes the joining (`undoJoining`) and stays the answer: either somebody is a
          // member with the roles of the invitation, or the invitation is still open.
          async afterAcceptInvitation({ invitation, member, user }) {
            let actor: RequestActor | null = null;
            let recorded = false;
            try {
              actor = await currentActor(user.id);
              await recordChange(
                invitation.organizationId,
                actor,
                'invitation.accept',
                invitation.id,
                { email: invitation.email },
              );
              await recordJoining(member, actor);
              recorded = true;
              await giveInvited(invitation, member, actor);
            } catch (error) {
              await undoJoining(invitation, member, actor, recorded).catch((failed: unknown) => {
                console.error(`[auth] joining not undone: ${scrubError(failed)}`);
              });
              throw error;
            }
          },
        },
      }),
      billingPlugin(deps.billing),
      // Design 2.10: the authenticator; its sign-in challenge also runs after the emailed code.
      // Its mark on the person follows the authenticator whatever fails (`settlingTwoFactor`).
      settlingTwoFactor(
        widenTwoFactorAfter(
          twoFactor({ issuer: 'ERP', allowPasswordless: true }),
          SIGN_IN_CODE_PATH,
        ),
        (ctx: SecondFactorHookContext) =>
          authenticatorNotice(
            ctx,
            ctx.context?.session?.user?.email,
            'authenticator-removed',
            sendNotice,
            tenantOf,
          ),
      ),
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
      genericOAuth({ config: providers }),
      // Design 2.10 and 4.3: the step cookie, the end of weak sessions at enrolment and the
      // authenticator notices. Last, so its after hook sees the two-factor plugin's challenge.
      secondFactorPlugin(sendNotice, tenantOf),
    ],
  });
  self.instance = instance;
  return instance;
}

export type ClientAuthInstance = ReturnType<typeof build>;

const instances = new WeakMap<ClientAuth, ClientAuthInstance>();
const depsByAuth = new WeakMap<ClientAuth, AuthDeps>();

/** The workspace address each instance was made for (`AuthDeps.workspace`), normalised; null: none. */
const aliases = new WeakMap<ClientAuth, AuthWorkspace | null>();

/**
 * Builds the client instance. The returned object is the library's handler and endpoints, each
 * run inside the request scope that tells the change hooks who acts.
 */
export function createClientAuth(deps: AuthDeps = {}): ClientAuth {
  const alias = aliasOf(deps.workspace);
  const instance = inSeatScope(surfacingUnavailable(build(deps, alias)));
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
      requestScope.run({ headers: request.headers }, () =>
        answering(request, async () =>
          // A password code goes to a known address only: one refusal, known or not.
          sameCodeRefusal(
            request,
            PASSWORD_RESET_ROUTE,
            await instance.handler(withClientAddress(request)),
          ),
        ),
      ),
    api,
  };
  instances.set(auth, instance);
  depsByAuth.set(auth, deps);
  aliases.set(auth, alias);
  return auth;
}

/**
 * The deps a `ClientAuth` was made with (the router reads `builtMethods` and `tenantFeatures`);
 * none for an object `createAuth` did not make.
 */
export function depsOf(auth: ClientAuth): AuthDeps {
  return depsByAuth.get(auth) ?? {};
}

/**
 * The workspace address an instance made by `createAuth` serves (both names normalised), or null
 * for an instance of every hostname (and for an object `createAuth` did not make).
 */
export function workspaceOf(auth: ClientAuth): AuthWorkspace | null {
  return aliases.get(auth) ?? null;
}

/**
 * The tenant of a request's hostname as the instance reads it (`tenantResolver`): on the
 * workspace's instance only its workspace host has one. The router reads a tenant's sign-in policy
 * by it, as the session hook does.
 */
export function tenantOfHostFor(auth: ClientAuth): (host: string) => Promise<string | null> {
  return tenantResolver(workspaceOf(auth));
}

/** The typed library instance behind a `ClientAuth` made by `createAuth`. */
export function instanceOf(auth: ClientAuth): ClientAuthInstance {
  const instance = instances.get(auth);
  if (!instance) throw new TypeError('auth: the instance was not made by createAuth');
  return instance;
}
