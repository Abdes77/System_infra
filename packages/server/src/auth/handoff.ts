// The session a hand-off redemption creates on a tenant host (docs/contracts/tenancy.md §6.3):
// a normal session of the sign-in library for the user, with the tenant set, and the host-only
// cookie that carries it. A `support` hand-off (docs/ARCHITECTURE.md section 11) makes a session
// that also names the staff member and ends one hour after redemption; nothing extends it (the
// library's renewal is off, `signin_session_touch` skips it, `auth_session_update` keeps its
// expiry, `getSession` caps it at creation plus one hour). The session hook (./signin-hooks.ts)
// gives a support session `methods = {support}`; a hand-off session made without sign-in values
// keeps the six columns of design 3.1 null.
//
// A `self` hand-off carries the sign-in of the platform session it was made from (docs/design/
// part-05.md 2.9): `carriedSignin` reads it (a hand-off without methods counts as an emailed code
// sign-in made when it was created), `handoffRefusal` is the acceptance rule both
// `tenants.handoff` and the redeem route apply, and `invitedHere` says whether a person who is not
// a member holds an open invitation to the tenant for their own verified address.
//
// `createSsoSession` makes the session of a single sign-on on a tenant host (tenancy.md §6.1, §6.9)
// with the same `sessionFor`; such a sign-in is never handed over (`handoffRefusal`).
import { ID_PATTERN } from '@erp/config';
import type { Handoff, HandoffProof, HandoffTicket, SigninProof } from '@erp/db';
import { getTenantDb, isRegionalDeployment, platformApi } from '@erp/db';
import { APIError } from 'better-auth/api';
import { makeSignature } from 'better-auth/crypto';
import { servedHere } from '../regions/guard.ts';
import { openConnection, SSO_METHOD, type SsoConnection } from '../sso/connections.ts';
import { SsoRefused } from '../sso/refusal.ts';
import { createAuth } from './index.ts';
import { depsOf, instanceOf, SUPPORT_SESSION_SECONDS } from './instance.ts';
import { hostOfMetadata, isMember } from './members.ts';
import { browserCookie, joinBrowser } from './signin-browser.ts';
import {
  limitsFor,
  mustUseSso,
  type PolicyOf,
  type PolicyUser,
  policyOf,
  type SigninPolicy,
  satisfies,
} from './signin-policy.ts';
import { firstFactorOf } from './signin-session.ts';
import type { ClientAuth } from './types.ts';

/** How long a hand-off is valid (`handoff_create`, `signin_handoff_create`). */
export const HANDOFF_SECONDS = 60;

export interface HandoffSession {
  sessionId: string;
  /** The value of a `Set-Cookie` header for the host the session was made for. */
  setCookie: string;
  /** The sign-in of the browser it belongs to (./signin-browser.ts); null for a support session. */
  browserId: string | null;
}

interface SessionFields {
  tenantId: string;
  /** The hand-off the session came from; none for a single sign-on. */
  handoffId?: string;
  /** The redeeming hostname; the session hook stores it normalised (`auth.session.host`). */
  host: string | null;
  supportStaffId?: string;
  expiresAt?: Date;
  /** The carried sign-in; the session hook takes them from a server call as they are. */
  methods?: string[];
  authenticatedAt?: Date;
  remember?: boolean;
}

/**
 * Creates the session and its cookie. `confirm` runs once the row exists: when it throws, the row is
 * deleted again and no cookie is made.
 */
async function sessionFor(
  userId: string,
  fields: SessionFields,
  auth: ClientAuth | undefined,
  confirm?: () => Promise<void>,
): Promise<HandoffSession> {
  const context = await instanceOf(auth ?? createAuth()).$context;
  // With an expiry of its own, every given field is taken as it is (`overrideAll`).
  const session = await context.internalAdapter.createSession(
    userId,
    false,
    fields as unknown as Record<string, unknown>,
    fields.expiresAt !== undefined,
  );
  if (confirm) {
    try {
      await confirm();
    } catch (error) {
      await context.internalAdapter.deleteSession(session.token);
      throw error;
    }
  }
  const cookie = context.authCookies.sessionToken;
  const signed = `${session.token}.${await makeSignature(session.token, context.secret)}`;
  const maxAge = fields.expiresAt
    ? Math.max(0, Math.floor((fields.expiresAt.getTime() - Date.now()) / 1000))
    : context.sessionConfig.expiresIn;
  const parts = [
    `${cookie.name}=${encodeURIComponent(signed)}`,
    `Path=${cookie.attributes.path ?? '/'}`,
    `Max-Age=${maxAge}`,
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (cookie.attributes.secure) parts.push('Secure');
  const made: HandoffSession = {
    sessionId: session.id,
    setCookie: parts.join('; '),
    browserId: (session as { browserId?: string | null }).browserId ?? null,
  };
  tokens.set(made, session.token);
  return made;
}

/** The token of each session this module made, for `deleteHandoffSession`; never handed out. */
const tokens = new WeakMap<HandoffSession, string>();

/**
 * The `Set-Cookie` lines of a session this module made for a person: its own, and the one that names
 * the browser's sign-in. A hand-off's session carries its sign-in already; one of a single sign-on
 * (`join`) first joins the one the request's cookies name.
 */
export async function sessionCookies(
  made: HandoffSession,
  cookieHeader: string | null | undefined,
  { join, auth }: { join?: boolean; auth?: ClientAuth | undefined } = {},
): Promise<string[]> {
  const token = tokens.get(made);
  const browserId =
    join && token !== undefined
      ? await joinBrowser(token, made.browserId, cookieHeader, () =>
          deleteHandoffSession(made, auth),
        )
      : made.browserId;
  return browserId ? [made.setCookie, browserCookie(browserId, cookieHeader)] : [made.setCookie];
}

/**
 * Deletes a session `createHandoffSession` or `createSupportSession` made, through the sign-in
 * library (the redeem's late refusal, T12GS01: the cookie of it is then never sent).
 */
export async function deleteHandoffSession(made: HandoffSession, auth?: ClientAuth): Promise<void> {
  const token = tokens.get(made);
  if (token === undefined) throw new Error('deleteHandoffSession: not a session of this module');
  const context = await instanceOf(auth ?? createAuth()).$context;
  await context.internalAdapter.deleteSession(token);
  tokens.delete(made);
}

/**
 * A session for `userId` on the tenant, linked to the hand-off it came from and recording `host`,
 * the hostname that redeemed it. The cookie has no Domain attribute, so only that host receives
 * it. `proof` is the sign-in the hand-off carried: the session keeps its `methods` and
 * `authenticatedAt` (its total limit counts from the original sign-in) and `remember` selects its
 * idle limit. The session hook refuses (an `APIError`, see `HANDOFF_HOOK_REFUSALS`) a person with
 * an authenticator whose methods hold no second factor and a first factor the policy refuses.
 */
export async function createHandoffSession(
  userId: string,
  tenantId: string,
  handoffId: string,
  host: string | null,
  auth?: ClientAuth,
  proof?: SigninProof,
): Promise<HandoffSession> {
  const carried = proof
    ? {
        methods: [...proof.methods],
        authenticatedAt: new Date(proof.authenticatedAt),
        remember: proof.remember,
      }
    : {};
  return sessionFor(userId, { tenantId, handoffId, host, ...carried }, auth);
}

/**
 * The session of a person who came in through the tenant's single sign-on (design part 12, 2.17 rule
 * 4 and 2.20; tenancy.md §6.1, §6.9): for `tenantId` and `host`, the tenant host of the request, with
 * `methods = ['sso']`, signed in now, without "Stay signed in". The session hook refuses it without a
 * tenant or a host, and where the policy does not accept `sso` (an `APIError`).
 *
 * `connection` is the one the sign-in began with. It is read again once the row exists: when it is no
 * longer active, or was changed meanwhile, the row is deleted and `SsoRefused`
 * (`sso_connection_changed`) is thrown. A connection switched off after that read ends the session
 * through the handler of `sso.connection.disabled`, which runs after the change and so sees the row.
 */
export async function createSsoSession(
  userId: string,
  tenantId: string,
  host: string,
  connection: Pick<SsoConnection, 'id' | 'version'>,
  auth?: ClientAuth,
): Promise<HandoffSession> {
  return sessionFor(
    userId,
    { tenantId, host, methods: [SSO_METHOD], authenticatedAt: new Date(), remember: false },
    auth,
    async () => {
      const open = await getTenantDb(tenantId).read((tx) => openConnection(tx, connection));
      if (!open) throw new SsoRefused('sso_connection_changed');
    },
  );
}

/**
 * A `self` hand-off made from the caller's session (`token`), which records where it came from, so that
 * a sign-out ends both. Null when that session ended meanwhile.
 */
export async function handoffFrom(
  token: string | undefined,
  userId: string,
  tenantId: string,
  proof: SigninProof,
): Promise<HandoffTicket | null> {
  if (!token) return null;
  const ticket = await platformApi().signin_handoff_create(userId, tenantId, proof);
  return (await platformApi().signin_handoff_from(ticket.id, token)) ? ticket : null;
}

/** The codes the session hook refuses a session with (./signin-hooks.ts). */
export const HANDOFF_HOOK_REFUSALS: readonly string[] = [
  'second_factor_required',
  'method_not_allowed',
  'sso_required',
  'policy_changed',
];

/** True for a refusal of the session hook: the redeem route answers it with a 4xx. */
export function isHookRefusal(error: unknown): boolean {
  if (!(error instanceof APIError)) return false;
  const code = (error.body as { code?: unknown } | undefined)?.code;
  return typeof code === 'string' && HANDOFF_HOOK_REFUSALS.includes(code);
}

/**
 * The sign-in a hand-off carries. A hand-off without methods (made by `handoff_create`, as code
 * from before part 5 does during the release) counts as an emailed-code sign-in made when the
 * hand-off was created (`expires_at` minus 60 seconds), without "Stay signed in". A hand-off that
 * carries methods but no usable sign-in (no method, or no sign-in time) carries nothing the rule
 * can accept: null, and the redeem route refuses it rather than count it as a fresh sign-in.
 */
export function carriedSignin(proof: HandoffProof): SigninProof | null {
  if (proof.methods !== null) {
    if (proof.methods.length === 0 || !proof.authenticatedAt) return null;
    return {
      methods: [...proof.methods],
      authenticatedAt: new Date(proof.authenticatedAt),
      remember: proof.remember === true,
    };
  }
  return {
    methods: ['email-code'],
    authenticatedAt: new Date(new Date(proof.expiresAt).getTime() - HANDOFF_SECONDS * 1000),
    remember: false,
  };
}

/** Why a carried sign-in is refused: `SIGNIN_REQUIRED`'s `reason` (design 4.6). */
export type HandoffRefusal = 'policy' | 'second-factor';

/**
 * The rule of design 2.9: a carried sign-in is accepted when its methods satisfy the policy and
 * `now − authenticatedAt` is within the idle limit of its choice (`remember` only selects one the
 * policy offers) and within the total limit. Null when accepted; `second-factor` when only the
 * required second factor is missing; `policy` otherwise (a refused first factor, or a sign-in too
 * old for the limits). A sign-in time in the future is refused too. A single sign-on is never handed
 * over (tenancy.md §6.9): it proves the person to one tenant only. So a person (`user`, passed by
 * every caller) of whom the policy requires company sign-on is always refused (`policy`).
 */
export function handoffRefusal(
  policy: SigninPolicy,
  proof: SigninProof,
  now: Date = new Date(),
  user?: PolicyUser,
): HandoffRefusal | null {
  if (proof.methods.includes(SSO_METHOD)) return 'policy';
  if (user && mustUseSso(policy, user)) return 'policy';
  // One of the carried first factors must be accepted (as `satisfies` and the session hook
  // read it): a sign-in that holds the emailed code and a registered passkey meets a
  // passkeys-only policy (design 2.11).
  const accepted = proof.methods.some(
    (m) => firstFactorOf([m]) !== null && policy.methods.includes(m),
  );
  if (!accepted) return 'policy';
  if (!satisfies(policy, proof.methods)) return 'second-factor';
  const at = new Date(proof.authenticatedAt).getTime();
  const age = now.getTime() - at;
  if (!Number.isFinite(at) || age < -HANDOFF_SECONDS * 1000) return 'policy';
  const limits = limitsFor(policy, proof.remember, new Date(at), now);
  if (!(age <= limits.idleSeconds * 1000)) return 'policy';
  if (!(age <= policy.absoluteSeconds * 1000)) return 'policy';
  return null;
}

/**
 * The tenant's effective policy as the instance `auth` sees it (its `builtMethods` and
 * `tenantFeatures`; the shared instance without one), so the hand-off checks what the session
 * hook will check.
 */
export function handoffPolicy(tenantId: string, auth?: ClientAuth): Promise<PolicyOf> {
  return policyOf(tenantId, depsOf(auth ?? createAuth()));
}

/** The person's address when it is verified, else null; read now, through the library. */
export async function verifiedEmail(userId: string, auth?: ClientAuth): Promise<string | null> {
  const context = await instanceOf(auth ?? createAuth()).$context;
  const user = (await context.internalAdapter.findUserById(userId)) as {
    email?: string | null;
    emailVerified?: boolean | null;
  } | null;
  const email = user?.email?.trim() ?? '';
  return user?.emailVerified === true && email !== '' ? email : null;
}

/**
 * `handoffPolicy` for a place that may name a workspace of another region (the platform address;
 * docs/design/part-31.md 2.18). `region` is the tenant's, as `resolveWorkspace` answered it. Of a
 * tenant served elsewhere the answer is null, whatever its feature keys: a saved row holds without
 * them (docs/contracts/tenancy.md §6.5) and lies, as its connections do, in a database this
 * deployment does not open. The workspace's own side decides.
 */
export async function handoffPolicyFor(
  tenantId: string,
  region: string,
  auth?: ClientAuth,
): Promise<PolicyOf | null> {
  return servedHere(region) ? handoffPolicy(tenantId, auth) : null;
}

/**
 * True when the user is not asked for more than an invited person may do: their address is
 * verified and the tenant holds an open (pending, unexpired) invitation for exactly that address
 * (`signin_invitation_open`, case ignored). Reads the user row now, through the library.
 */
export async function invitedHere(
  tenantId: string,
  userId: string,
  auth?: ClientAuth,
): Promise<boolean> {
  const email = await verifiedEmail(userId, auth);
  return email !== null && platformApi().signin_invitation_open(tenantId, email);
}

/** Whether the person's address is verified, read now through the library. */
export async function addressVerified(userId: string, auth?: ClientAuth): Promise<boolean> {
  const context = await instanceOf(auth ?? createAuth()).$context;
  const user = (await context.internalAdapter.findUserById(userId)) as {
    emailVerified?: boolean | null;
  } | null;
  return user?.emailVerified === true;
}

/**
 * The first factors that prove at least what the emailed code proves of a founder whose address
 * is verified: a passkey (T05S09) and a Google or Microsoft sign-in (T05S13).
 */
export const FOUNDER_PROOF_METHODS: readonly string[] = ['passkey', 'google', 'microsoft'];

/**
 * The sign-in the hand-off of `signup.status` carries into the workspace its founder has just
 * made. A new workspace has the legacy policy, which accepts the emailed code only. A founder
 * signed in on the platform address with a passkey proved more than an emailed code does: the
 * passkey was added in a full session of their own (design 2.11), user verification is required,
 * and it counts as both factors (T05S09). A founder signed in with Google or Microsoft proved what
 * the emailed code proves: the provider asserted the address as verified (design 2.13 rule 1),
 * which is what creates or links the person in the first place, exactly as the emailed code does
 * (T05S13). So when the policy accepts none of the proof's first factors but does accept
 * `email-code`, the proof holds one of `FOUNDER_PROOF_METHODS` and the person's address is
 * verified, the hand-off carries `email-code` in front of the proof's own methods (sign-in time
 * and choice unchanged). Otherwise the proof as it is: the acceptance rule itself
 * (`handoffRefusal`, the session hook, R-A) is not changed and still applies at the redemption.
 * Only while the workspace keeps the policy its signup gave it (`version` 0, no stored row): once
 * an admin stored a policy, the proof goes as it is and that policy decides, so a founder never
 * carries an `email-code` they did not prove past a policy written later (T05S14a F2).
 */
export function founderProof(
  policy: SigninPolicy,
  proof: SigninProof,
  verified: boolean,
  version = 0,
): SigninProof {
  if (version !== 0) return proof;
  const accepted = proof.methods.some(
    (m) => firstFactorOf([m]) !== null && policy.methods.includes(m),
  );
  const proven = proof.methods.some((m) => FOUNDER_PROOF_METHODS.includes(m));
  if (accepted || !verified || !proven) return proof;
  if (!policy.methods.includes('email-code')) return proof;
  return { ...proof, methods: ['email-code', ...proof.methods] };
}

/**
 * The founder's rule at the redeem of a `self` hand-off (docs/contracts/tenancy.md §6.3), asked
 * after `handoffRefusal` refused `carried`: the platform address could not read this workspace's
 * policy, so what `signup.status` does for a founder in its own region (`founderProof`) is done
 * here. Only in a regional deployment, and only when `signups` (the values of the URL's `signup`)
 * is one id of a provisioned signup of this hand-off's tenant and user, no stored policy is in
 * force (`version` 0), the person is a member (a founder who was removed and only invited again
 * comes in as any invited person does) and their address is verified now. The sign-in to go on
 * with, which `policy` accepts of `user` (the hand-off's), or null: the refusal stands. So a single
 * sign-on, and a person who must use one, stay refused (`handoffRefusal`). `handoff` is one of the
 * redeeming host's tenant.
 */
export async function founderAtRedeem(
  signups: readonly string[],
  handoff: Pick<Handoff, 'tenantId' | 'userId'>,
  { policy, version }: PolicyOf,
  carried: SigninProof,
  user: PolicyUser,
  auth?: ClientAuth,
): Promise<SigninProof | null> {
  if (!isRegionalDeployment() || version !== 0) return null;
  const [signupId] = signups;
  if (signups.length !== 1 || signupId === undefined || !ID_PATTERN.test(signupId)) return null;
  const signup = await platformApi().signup_get(signupId);
  if (signup?.status !== 'provisioned') return null;
  if (signup.tenantId !== handoff.tenantId || signup.userId !== handoff.userId) return null;
  if (!(await isMember(handoff.tenantId, handoff.userId, auth))) return null;
  if (!(await addressVerified(handoff.userId, auth))) return null;
  const proof = founderProof(policy, carried, true, version);
  return handoffRefusal(policy, proof, new Date(), user) === null ? proof : null;
}

/** The end of a support session that starts now: one hour later. */
export const supportSessionEnd = (now = Date.now()): Date =>
  new Date(now + SUPPORT_SESSION_SECONDS * 1000);

/**
 * The support sign-in of `staffId` as `userId` on the tenant: `support_staff_id` set and an expiry
 * one hour from now (or `expiresAt`, the end the caller recorded) that is never extended. `host`
 * is the hostname that redeemed the hand-off (the redeem route always gives it).
 */
export async function createSupportSession(
  userId: string,
  tenantId: string,
  handoffId: string,
  staffId: string,
  auth?: ClientAuth,
  expiresAt: Date = supportSessionEnd(),
  host: string | null = null,
): Promise<HandoffSession> {
  return sessionFor(
    userId,
    { tenantId, handoffId, host, supportStaffId: staffId, expiresAt },
    auth,
  );
}

/**
 * The sign-in of a calling session as a hand-off carries it, or null when the session does not
 * hold the three values (a context built without a sign-in behind it).
 */
export function sessionProof(
  session: {
    methods?: readonly string[] | undefined;
    authenticatedAt?: Date | undefined;
    remember?: boolean | undefined;
  } | null,
): SigninProof | null {
  if (!session?.methods || !session.authenticatedAt || session.remember === undefined) return null;
  return {
    methods: [...session.methods],
    authenticatedAt: new Date(session.authenticatedAt),
    remember: session.remember,
  };
}

/** The hostname provisioning stored with the tenant's organization, or null. */
export async function organizationHost(
  tenantId: string,
  auth?: ClientAuth,
): Promise<string | null> {
  const { adapter } = await instanceOf(auth ?? createAuth()).$context;
  const organization = await adapter.findOne<{ id: string; metadata?: unknown }>({
    model: 'organization',
    where: [{ field: 'id', value: tenantId }],
  });
  if (!organization || organization.id !== tenantId) return null;
  return hostOfMetadata(organization.metadata);
}
