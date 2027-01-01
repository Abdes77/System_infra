// The client sign-in instance, contained (docs/contracts/tenancy.md §6 and §7).
// createAuth builds it; authRouter is the only way an outside request reaches it; getSession reads
// the session of a request; provisionOrganization is the only creator of organizations.

import { newId } from '@erp/db/id';
import { type RequestActor, recordChange } from './changes.ts';
import {
  changeActor,
  createClientAuth,
  depsOf,
  instanceOf,
  provisioning,
  SUPPORT_SESSION_SECONDS,
  workspaceOf,
} from './instance.ts';
import { type BeforeLibrary, routerOver } from './router.ts';
import { type ClosedInvitation, type SeatsAsked, withSeats } from './seats.ts';
import { deployedMethods } from './signin-methods.ts';
import { acceptedByRow, savedPolicyRow, survivesMethodCut } from './signin-policy.ts';
import {
  readSessionSignin,
  type SessionRowLike,
  sessionState,
  touchIfDue,
} from './signin-session.ts';
import type { AuthDeps, AuthRouter, AuthSession, ClientAuth } from './types.ts';

export { afterAnswerDone } from './after-answer.ts';
export {
  AUTH_ALLOWED,
  AUTH_BASE_PATH,
  AUTH_BLOCKED,
  AUTH_CALLBACK_PROVIDERS,
  AUTH_PLATFORM_ONLY,
  AUTH_ROUTE_METHOD,
  type AuthRoute,
  expandRoute,
} from './allow-list.ts';
export {
  addressVerified,
  carriedSignin,
  createHandoffSession,
  createSsoSession,
  createSupportSession,
  deleteHandoffSession,
  founderAtRedeem,
  founderProof,
  HANDOFF_SECONDS,
  type HandoffRefusal,
  type HandoffSession,
  handoffFrom,
  handoffPolicy,
  handoffPolicyFor,
  handoffRefusal,
  invitedHere,
  isHookRefusal,
  organizationHost,
  sessionCookies,
  sessionProof,
  supportSessionEnd,
  verifiedEmail,
} from './handoff.ts';
export {
  CODE_SECONDS,
  SESSION_COOKIE_SECONDS,
  SESSION_SECONDS,
  SIGNIN_FRESH_SECONDS,
  SUPPORT_SESSION_SECONDS,
} from './instance.ts';

/**
 * The staff workspace's address an instance was made for (`AuthDeps.workspace`, normalised), or
 * null for an instance of every hostname (the shared one among them).
 */
export const authWorkspaceOf = workspaceOf;
export { cancelInvitation, writeInvitationCancelled } from './changes.ts';
export { clearLeftRoles, NoMember } from './left-roles.ts';
export {
  cancelInvitations,
  cancelledInvitation,
  countSeats,
  findMember,
  type InvitationRef,
  type InvitationRow,
  invitationsInLastDay,
  invitationsOf,
  inviteMember,
  isMember,
  listInvitations,
  listMembers,
  listTenantMembers,
  MemberError,
  type MemberRefusal,
  type MemberRow,
  moveInvitation,
  NoInvitationRoom,
  openInvitationsBy,
  removeMember,
  removeOrganizationMember,
  revokeInvitation,
  tenantMember,
  tenantMemberByEmail,
  type UserTenant,
  userNames,
  userTenants,
} from './members.ts';
export type { SeatsAsked } from './seats.ts';
export {
  applyEffective,
  applyInput,
  applyPolicy,
  applySsoRequired,
  type SigninDeps,
  SigninPolicyInvalidError,
  signinDeps,
} from './signin-apply.ts';
export { LOCAL_PATH_MAX_LENGTH, localPath } from './signin-hooks.ts';
export { deployedMethods, dormant } from './signin-methods.ts';
export {
  acceptableFirstFactors,
  acceptedByRow,
  DEFAULT_POLICY,
  effectivePolicy,
  FEATURE_SIGNIN_METHODS,
  FEATURE_SIGNIN_POLICY,
  forgetSigninPolicy,
  mustUseSso,
  type PolicyFacts,
  type PolicyOf,
  type PolicyUser,
  policyOf,
  reliesOnSso,
  type SigninPolicy,
  type SigninPolicyRow,
  satisfies,
  savedPolicyRow,
  ssoActive,
  survivesMethodCut,
  tenantFeaturesOf,
} from './signin-policy.ts';
export { assertSigninConfig } from './signin-providers.ts';
export {
  assertFreshSignIn,
  NULL_METHODS,
  type SessionState,
  sessionState,
  signinRequired,
  touchIfDue,
} from './signin-session.ts';
export {
  checkSignupCode,
  clientAddressHash,
  noteTrialRefused,
  proxiedClientIp,
  SIGNUP_CODE_ATTEMPTS,
  type SignupCodeCheck,
  type SignupCodeDeps,
  type SignupCodeSend,
  sendSignupCode,
  TRIAL_REFUSED_SECONDS,
  trialWasRefused,
} from './signup-code.ts';
export type {
  AuthDeps,
  AuthEndpoint,
  AuthRouter,
  AuthSession,
  AuthWorkspace,
  ClientAuth,
} from './types.ts';
export { hasUnmetRule } from './unmet-rules.ts';

let shared: ClientAuth | undefined;
const sharedAuth = (): ClientAuth => {
  shared ??= createClientAuth();
  return shared;
};

/**
 * Builds the client instance. Without arguments the other functions share one instance; with
 * `workspace` the instance serves only that address (design part 19, 2.36).
 */
export function createAuth(deps?: AuthDeps): ClientAuth {
  if (deps === undefined) return sharedAuth();
  return createClientAuth(deps);
}

/**
 * The router mounted at /api/auth: an allow-listed route reaches the library on the hosts it is
 * allowed on, while its sign-in method is on and accepted by the host's policy; the rest get 404.
 * `beforeLibrary` may answer such a request before the library sees it (the app's network check).
 */
export function authRouter(auth?: ClientAuth, beforeLibrary?: BeforeLibrary): AuthRouter {
  return routerOver(() => auth ?? sharedAuth(), beforeLibrary);
}

/**
 * The session of a request's cookie, or null. The library is asked without its renewal
 * (`disableRefresh`; design 2.8). A support session ends one hour after it was created whatever
 * its row says, so nothing that touched the row can make it last longer. A session whose user has
 * an authenticator while its methods hold no second factor is treated as absent (rule R-A, its
 * second layer: tenancy.md §6.6). A session past its total limit is absent too. When the row just
 * read shows less than 90 % of its idle limit left (or no total limit yet, a row from before the
 * release), `touchIfDue` extends it; otherwise the read costs no statement beyond the library's.
 * The workspace's instance shows no session issued on another host than its own.
 */
export async function getSession(request: Request, auth?: ClientAuth): Promise<AuthSession | null> {
  const instance = instanceOf(auth ?? sharedAuth());
  const headers = new Headers(request.headers);
  headers.set('host', new URL(request.url).host);
  const found = await instance.api.getSession({ headers, query: { disableRefresh: true } });
  if (!found) return null;
  const session = found.session as typeof found.session &
    SessionRowLike & {
      tenantId?: string | null;
      supportStaffId?: string | null;
      host?: string | null;
      browserId?: string | null;
    };
  const supportStaffId = session.supportStaffId ?? null;
  const now = new Date();
  let expiresAt = new Date(session.expiresAt);
  if (supportStaffId) {
    const limit = new Date(session.createdAt).getTime() + SUPPORT_SESSION_SECONDS * 1000;
    if (!(limit > now.getTime())) return null;
    if (expiresAt.getTime() > limit) expiresAt = new Date(limit);
  }
  const signin = readSessionSignin(session);
  const user = found.user as typeof found.user & { twoFactorEnabled?: boolean | null };
  if (sessionState({ ...signin, supportStaffId }, user) === 'insufficient') return null;
  if (signin.absoluteExpiresAt && !(signin.absoluteExpiresAt.getTime() > now.getTime())) {
    return null;
  }
  const moved = await touchIfDue({ ...session, supportStaffId }, now);
  if (moved) expiresAt = new Date(moved);
  return {
    sessionId: session.id,
    token: session.token,
    userId: found.user.id,
    email: found.user.email,
    tenantId: session.tenantId ?? null,
    expiresAt,
    supportStaffId,
    methods: signin.methods,
    authenticatedAt: signin.authenticatedAt,
    remember: signin.remember,
    pending: signin.pending,
    host: session.host ?? null,
    browserId: session.browserId ?? null,
  };
}

/**
 * Whether the request path treats `session` as absent because none of its first factors survives
 * the method cut of its host any more (finding T05S14a F1; tenancy §6.5, design 2.4): the method was
 * switched off for the deployment (`SIGNIN_METHODS`), or the tenant lost `signin.methods`. The
 * session is not deleted: switched on again, it works again within its own limits. `features` are
 * the tenant's features as the request path already read them (`tenant_runtime`), null on the
 * platform address, so an ordinary request sends no statement more. `held` are those of its plan and
 * overrides alone: what a billing state takes away ends no session, as the session hook, which reads
 * these, would let the person in again. A session the keys refuse still counts where the tenant's
 * saved policy accepts it, for that holds without the keys (J-3; `savedPolicyRow`, at most 30 seconds
 * old). An instance made with its own `tenantFeatures` (tests) is asked through it, so the cut is the
 * one its session hook applies. A support session is outside the policy and never switched off.
 */
export async function signinSwitchedOff(
  session: Pick<AuthSession, 'methods' | 'supportStaffId' | 'tenantId'>,
  features: readonly string[] | null,
  auth?: ClientAuth,
  held: readonly string[] = [],
): Promise<boolean> {
  if (session.supportStaffId) return false;
  const deps = depsOf(auth ?? sharedAuth());
  const deployed = deployedMethods(process.env, deps.builtMethods);
  if (session.tenantId === null) return !survivesMethodCut(session.methods, null, deployed);
  const tenantFeatures = deps.tenantFeatures
    ? await deps.tenantFeatures(session.tenantId)
    : [...(features ?? []), ...held];
  if (survivesMethodCut(session.methods, tenantFeatures, deployed)) return false;
  const row = await savedPolicyRow(session.tenantId);
  return row === null || !acceptedByRow(session.methods, row, deployed);
}

/**
 * The only way an organization is created: id = tenant id, with its first member. `host` is the
 * tenant's hostname; it is kept with the organization so the tenant picker can name it.
 */
export async function provisionOrganization(
  tenantId: string,
  name: string,
  ownerUserId: string,
  auth?: ClientAuth,
  host?: string,
): Promise<void> {
  const instance = instanceOf(auth ?? sharedAuth());
  const context = await instance.$context;
  const existing = await context.adapter.findOne({
    model: 'organization',
    where: [{ field: 'id', value: tenantId }],
  });
  if (existing) return;
  await provisioning.run({ tenantId }, () =>
    instance.api.createOrganization({
      body: {
        name,
        slug: tenantId,
        userId: ownerUserId,
        ...(host ? { metadata: { host: host.toLowerCase() } } : {}),
      },
    }),
  );
}

/**
 * The user id of an email address, creating the user when the address is new (as a first
 * sign-in would). Server code only: provisioning and seeds.
 */
export async function findOrCreateUser(email: string, auth?: ClientAuth): Promise<string> {
  const context = await instanceOf(auth ?? sharedAuth()).$context;
  const address = email.trim().toLowerCase();
  const found = await context.internalAdapter.findUserByEmail(address);
  if (found) return found.user.id;
  const created = await context.internalAdapter.createUser(
    { email: address, name: '', emailVerified: false },
    { method: 'provisioning' },
  );
  return created.id;
}

/**
 * Adds a user to a tenant's organization as a member (audited as `member.add`): by `actor` when it
 * is given, else by the person themselves. Refused by the library's error
 * `ORGANIZATION_MEMBERSHIP_LIMIT_REACHED` over the member limit, and without a free seat when
 * `seats` asks for one. An open invitation to the address `seats` names is closed in the transaction
 * of the membership, for the person would hold two seats.
 */
export async function addOrganizationMember(
  tenantId: string,
  userId: string,
  auth?: ClientAuth,
  actor?: RequestActor,
  seats?: SeatsAsked,
): Promise<void> {
  const instance = instanceOf(auth ?? sharedAuth());
  const add = () =>
    instance.api.addMember({ body: { userId, organizationId: tenantId, role: 'member' } });
  const closed: ClosedInvitation[] = [];
  await withSeats(seats, closed, () => (actor ? changeActor.run(actor, add) : add()));
  // Closed with the membership (./seats.ts); recorded as the library's changes are, afterwards.
  const by = actor ?? { userId, staffId: null, requestId: newId() };
  for (const { id, email } of closed) {
    await recordChange(tenantId, by, 'invitation.cancel', id, { email, reason: 'joined' });
  }
}

export { browserLink } from './signin-browser.ts';
