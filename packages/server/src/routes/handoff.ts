// `GET /api/handoff/redeem?token=…&next=…` (docs/contracts/tenancy.md §6.3): the tenant host
// redeems a one-time hand-off and starts its own session. The token works once, for 60 seconds,
// and only on the host of the tenant it was issued for. Every refusal of the token is the same
// `404`, so a caller learns nothing about which token exists; none of them sets a cookie or
// creates a session. A `self` hand-off carries the sign-in of the platform session it was made
// from (docs/design/part-05.md 2.9): the tenant takes it only when it satisfies the tenant's
// policy and limits, and for a member or a person invited under their own verified address; a
// refusal is a `403`, the token spent; so is one from outside the tenant's network allow-list
// (`NETWORK_NOT_ALLOWED`, tenancy.md §6.2), which a `support` hand-off is exempt from; so is a
// hand-off without a second factor to a tenant that requires one, or of a person who has an
// authenticator (rules R-A and R-B: through the hand-off there is no enrolment-only session).
// The browser then goes to `next` when it is a safe path on this host, else to `/`. A `support`
// hand-off (made by the staff API's `support.start`) opens a session as that user which names
// the staff member and ends one hour after redemption (docs/ARCHITECTURE.md section 11). Before
// that session exists, the tenant's own database gets its row of `tenant.staff_access`
// (docs/design/part-01.md 2.10): no row, no session. On the staff workspace's host (design part
// 19, 2.36) no hand-off is redeemed: they go to the tenant's own host, so the answer is 404 and
// the token is not spent. A `support` hand-off is redeemed only while its staff member is still allowed
// (`handoff_staff_allowed`: not disabled, still holding `support.signin`), asked before the tenant's
// row is written and again once the session exists (T12GS01). While the database refuses connections
// the answer is the API's 503 only as long as the token is unspent; a connection lost after
// `handoff_redeem` is a 500 (design part 31, 2.10).
import { createHash } from 'node:crypto';
import { commitChange, getTenantDb, type Handoff, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import type { Context } from 'hono';
import {
  type ClientAuth,
  carriedSignin,
  createAuth,
  createHandoffSession,
  createSupportSession,
  deleteHandoffSession,
  founderAtRedeem,
  handoffPolicy,
  handoffRefusal,
  invitedHere,
  isHookRefusal,
  isMember,
  LOCAL_PATH_MAX_LENGTH,
  localPath,
  sessionCookies,
  supportSessionEnd,
} from '../auth/index.ts';
import { instanceOf } from '../auth/instance.ts';
import { browserCookie, browserOfLink } from '../auth/signin-browser.ts';
import { hasAuthenticator } from '../auth/signin-hooks.ts';
import { sessionState } from '../auth/signin-session.ts';
import { afterSpent } from '../auth/unavailable.ts';
import type { AppEnv, TenantInfo } from '../middleware/context.ts';
import { fail } from '../middleware/errors.ts';
import { networkRefuses } from '../network-policy.ts';
import type { RouteModule } from './types.ts';

/** The longest `next` the route follows (design 2.9). */
export const NEXT_MAX_LENGTH = LOCAL_PATH_MAX_LENGTH;

/**
 * Where the browser goes after a redemption: `next` when it is a path on this host (it starts
 * with one `/`, holds no `//`, no backslash, no control character and nothing outside printable
 * ASCII, at most 512 characters), else `/`. Anything else could lead off the host
 * (`//evil.example`, `/\evil.example`) or break the header.
 */
export function safeNext(next: string | null | undefined): string {
  return localPath(next) ? next : '/';
}

/** 64 lower-case hex characters, as `handoff_create` issues them. */
const TOKEN = /^[0-9a-f]{64}$/;

const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

/** An email address anywhere in a text; a staff name that holds one is never written for a tenant. */
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;

/** Runs between the support redeem's first check of the staff member and its session; tests only. */
let beforeSupportSession: (() => Promise<void>) | null = null;

/**
 * Sets (or with `null` removes) a hook the support redeem awaits after its first check of the staff
 * member and before it creates the session: the seam of the race test of T12GS01.
 */
export function setSupportRedeemHookForTests(hook: (() => Promise<void>) | null): void {
  beforeSupportSession = hook;
}

/** The browser follows this and arrives with the cookies, which belong to this host only. */
function sendOn(setCookies: string[], requestId: string, location = '/'): Response {
  const headers = new Headers({
    location,
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',
    'x-request-id': requestId,
  });
  for (const cookie of setCookies) headers.append('set-cookie', cookie);
  return new Response(null, { status: 302, headers });
}

/** True for the refusal of `auth_session_insert` (`AUTH_HANDOFF_MISMATCH`), however it is wrapped. */
function originEnded(error: unknown): boolean {
  for (let e = error; e instanceof Error; e = e.cause) {
    if (e.message.includes('AUTH_HANDOFF_MISMATCH')) return true;
  }
  return false;
}

/**
 * A `self` hand-off: the user signs themselves in on this tenant's host, with the sign-in the
 * hand-off carries. Every refusal comes after `handoff_redeem`, so the token is spent.
 */
async function redeemSelf(
  c: Context<AppEnv>,
  tenant: TenantInfo,
  handoff: Handoff,
  auth: ClientAuth | undefined,
): Promise<Response> {
  // The hand-off was issued for another tenant: refused, the token is spent.
  if (handoff.tenantId !== tenant.id) return fail(c, 'NOT_FOUND');
  // From outside the tenant's allow-list nobody gets a session, member or not. Checked here: the
  // session hook sees no address in the server call below.
  if (await networkRefuses({ tenantId: tenant.id, request: c.req.raw })) {
    return fail(c, 'NETWORK_NOT_ALLOWED');
  }
  const proof = await platformApi().signin_handoff_proof(handoff.id);
  if (!proof) return fail(c, 'NOT_FOUND');
  // A member, or a person invited to this tenant under their own verified address. A person
  // removed, or whose invitation was accepted elsewhere, revoked or has expired, gets no session.
  const member = await isMember(tenant.id, handoff.userId, auth);
  if (!member && !(await invitedHere(tenant.id, handoff.userId, auth))) {
    return fail(c, 'FORBIDDEN');
  }
  // The rule of design 2.9: the carried methods satisfy the tenant's policy, the sign-in is
  // within the idle limit of its choice and within the total limit.
  let carried = carriedSignin(proof);
  if (!carried) return fail(c, 'FORBIDDEN');
  // Rule R-A (design 2.10): a person who has an authenticator now gets no session from a sign-in
  // without the second factor. The session hook refuses it too; this answers before any row.
  const { internalAdapter } = await instanceOf(auth ?? createAuth()).$context;
  const state = sessionState(
    { methods: carried.methods, pending: null, supportStaffId: null },
    { twoFactorEnabled: await hasAuthenticator(internalAdapter, handoff.userId) },
  );
  if (state !== 'full') return fail(c, 'FORBIDDEN');
  const effective = await handoffPolicy(tenant.id, auth);
  // The address is read only where the policy asks for it (company sign-on by verified domain).
  const person = effective.policy.ssoRequired
    ? ((await internalAdapter.findUserById(handoff.userId)) as { email?: string | null } | null)
    : null;
  const user = { id: handoff.userId, email: person?.email ?? null };
  if (handoffRefusal(effective.policy, carried, new Date(), user) !== null) {
    // In another region than the platform address, the founder of this workspace is judged once
    // more (`founderAtRedeem`); everybody else, and the control plane's region, is refused here.
    const signups = c.req.queries('signup') ?? [];
    carried = await founderAtRedeem(signups, handoff, effective, carried, user, auth);
    if (!carried) return fail(c, 'FORBIDDEN');
  }
  let session: Awaited<ReturnType<typeof createHandoffSession>>;
  try {
    session = await createHandoffSession(
      handoff.userId,
      tenant.id,
      handoff.id,
      tenant.host,
      auth,
      carried,
    );
  } catch (error) {
    // The session hook's refusals (an authenticator without a second factor, a method the
    // policy refuses, a policy changed meanwhile): no session exists, the answer is a 4xx.
    // So is the database's: the sign-in the hand-off came from was ended meanwhile (signed out).
    if (isHookRefusal(error) || originEnded(error)) return fail(c, 'FORBIDDEN');
    throw error;
  }
  const cookies = await sessionCookies(session, c.req.header('cookie'));
  return sendOn(cookies, c.get('requestId'), safeNext(c.req.query('next')));
}

/** The row of `tenant.staff_access` a support sign-in writes; the payload of its event. */
interface StaffAccessRow {
  id: string;
  handoffId: string;
  staffId: string;
  staffName: string;
  userId: string;
  startedAt: string;
  expiresAt: string;
}

/**
 * Writes the tenant's record of a support sign-in through `commitChange` (audit `staff_access.start`,
 * event `staff_access.started` with the row's id). It holds the staff member's id and display name,
 * never the email address or the reason. Rejects when the row cannot be written.
 */
async function recordStaffAccess(
  tenantId: string,
  row: Omit<StaffAccessRow, 'id'>,
  requestId: string,
): Promise<StaffAccessRow> {
  const written: StaffAccessRow = { id: newId(), ...row };
  return commitChange(getTenantDb(tenantId), {
    actor: { userId: row.userId, staffId: row.staffId, requestId },
    action: 'staff_access.start',
    object: { kind: 'staff_access', id: written.id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await tx.query(
        `insert into tenant.staff_access
           (tenant_id, id, handoff_id, staff_id, staff_name, user_id, started_at, expires_at)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6::uuid, $7::timestamptz,
                 $8::timestamptz)`,
        [
          tx.tenantId,
          written.id,
          written.handoffId,
          written.staffId,
          written.staffName,
          written.userId,
          written.startedAt,
          written.expiresAt,
        ],
      );
      return written;
    },
    audit: (result) => ({ ...result }),
    events: (result) => [{ topic: 'staff_access.started', payload: { id: result.id } }],
  });
}

/**
 * A `support` hand-off: a staff member opens the workspace as one of its users. The session names
 * the staff member, so every change made in it is audited with both identities. The tenant's own
 * database records the sign-in first (fail closed): a hand-off without a staff name, or with a name
 * that holds an email address, gets the same refusal as one without a staff member, and when the
 * row cannot be written the answer is an error and no session or cookie exists.
 */
async function redeemSupport(
  c: Context<AppEnv>,
  tenant: TenantInfo,
  handoff: Handoff,
): Promise<Response> {
  // Issued for another tenant, or without a staff member: refused, the token is spent.
  if (handoff.tenantId !== tenant.id || !handoff.staffId) return fail(c, 'NOT_FOUND');
  // The user left the workspace since the hand-off was made: no session.
  if (!(await isMember(tenant.id, handoff.userId))) return fail(c, 'FORBIDDEN');
  // Without the staff member's name the tenant could not be shown who it was: no session. A name
  // that holds an email address is no display name either: the row would show the tenant an
  // address of the staff.
  const staff = await platformApi().handoff_staff(handoff.id);
  const staffName = staff?.staffName?.trim() ?? '';
  if (!staff || staff.staffId !== handoff.staffId || staffName === '' || EMAIL.test(staffName)) {
    return fail(c, 'NOT_FOUND');
  }
  // The staff member was disabled, or their role lost `support.signin`, since the hand-off was
  // made: no row, no session.
  if (!(await platformApi().handoff_staff_allowed(handoff.id))) return fail(c, 'NOT_FOUND');
  const startedAt = new Date();
  const expiresAt = supportSessionEnd(startedAt.getTime());
  // A failure here rejects: the request ends with the error answer and no session is made.
  await recordStaffAccess(
    tenant.id,
    {
      handoffId: handoff.id,
      staffId: staff.staffId,
      staffName,
      userId: handoff.userId,
      startedAt: startedAt.toISOString(),
      expiresAt: expiresAt.toISOString(),
    },
    c.get('requestId'),
  );
  if (beforeSupportSession) await beforeSupportSession();
  const session = await createSupportSession(
    handoff.userId,
    tenant.id,
    handoff.id,
    staff.staffId,
    undefined,
    expiresAt,
    tenant.host,
  );
  // The token is spent, so a disable that committed after the first check would leave this
  // session: asked again, and on a refusal the session goes and no cookie is sent. The row of
  // `tenant.staff_access` stays: the sign-in was attempted. The question waits for a staff change
  // that is still running (the wrapper takes the lock of staff changes shared first), so a change
  // that deleted the staff member's sessions before this one existed is seen once it commits.
  if (!(await platformApi().handoff_staff_allowed(handoff.id))) {
    await deleteHandoffSession(session);
    return fail(c, 'NOT_FOUND');
  }
  return sendOn([session.setCookie], c.get('requestId'));
}

export const handoffRoute: RouteModule = {
  name: 'handoff',
  stage: 'host',
  mount(app, deps) {
    const auth = deps?.auth;
    // The picker sends whoever has to sign in on the workspace's own address here first: the
    // sign-in there then joins the one of the platform address (../auth/signin-browser.ts), and one
    // sign-out ends both. `from` opens nothing: it counts only for a person who has a session of it.
    // Without a sound one the way still leads to the sign-in page, whose sign-in is then its own.
    // `next` is the page wanted there, under the rule of the redeem.
    app.get('/api/handoff/signin', (c) => {
      if (!c.get('host').tenant) return fail(c, 'NOT_FOUND');
      const from = browserOfLink(c.req.query('from'));
      const cookies = from ? [browserCookie(from, c.req.header('cookie'))] : [];
      const next = safeNext(c.req.query('next'));
      const login = next === '/' ? '/login' : `/login?next=${encodeURIComponent(next)}`;
      return sendOn(cookies, c.get('requestId'), login);
    });
    app.get('/api/handoff/redeem', async (c) => {
      const host = c.get('host');
      const tenant = host.tenant;
      const token = c.req.query('token') ?? '';
      if (host.workspace || !tenant || !TOKEN.test(token)) return fail(c, 'NOT_FOUND');
      const handoff = await platformApi().handoff_redeem(sha256(token));
      if (!handoff) return fail(c, 'NOT_FOUND');
      // The token is spent from here on: a database connection lost now is a 500, not the 503 that
      // asks the browser to load the same address again (design part 31, 2.10); so is a refusal of the
      // tenant's database (a move or restore), whose `TENANT_MOVING` asks for the same.
      return afterSpent('handoff', () =>
        handoff.kind === 'support'
          ? redeemSupport(c, tenant, handoff)
          : redeemSelf(c, tenant, handoff, auth),
      );
    });
  },
};
