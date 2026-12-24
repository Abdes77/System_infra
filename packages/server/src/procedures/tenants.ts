// `tenants` on `app.<domain>`: the workspaces of the signed-in user and the hand-off into one.
// Membership comes from the sign-in library; the hostname of a workspace is the one provisioning
// stored with its organization, confirmed by `resolve_host` (the same tenant, still active).
// The hand-off (docs/design/part-05.md 2.9, docs/contracts/tenancy.md §6.3) carries the sign-in
// of the calling session; it is made for a member, or for a person who holds an open invitation
// to the tenant for their own verified address, and only when the tenant's policy and limits
// accept that sign-in (else `SIGNIN_REQUIRED` says what is missing). A session that is not full
// (enrolment-only, or without the second factor its person has) gets no hand-off at all. The
// policy of a workspace another region serves is not read here (`handoffPolicyFor`): its own host
// decides at the redeem.
import { normaliseHost, PlatformApiError, platformApi } from '@erp/db';
import {
  createAuth,
  handoffPolicyFor,
  handoffRefusal,
  invitedHere,
  mustUseSso,
  organizationHost,
  sessionProof,
  type UserTenant,
  userTenants,
} from '../auth/index.ts';
import { instanceOf } from '../auth/instance.ts';
import { hasAuthenticator } from '../auth/signin-hooks.ts';
import { sessionState } from '../auth/signin-session.ts';
import { resolveWorkspace } from '../domain.ts';
import type { RequestContext } from '../middleware/context.ts';
import { impl } from './base.ts';

interface Workspace {
  id: string;
  name: string;
  subdomain: string;
  host: string;
}

/** Where a hand-off leads: the confirmed hostname and the region of its tenant. */
interface Confirmed {
  host: string;
  region: string;
}

/** The active workspaces of the signed-in user whose hostname is known and confirmed. */
async function workspaces(context: RequestContext): Promise<(Workspace & Confirmed)[]> {
  const found: UserTenant[] = await userTenants(context.headers, context.auth);
  const checked = await Promise.all(
    found.map(async (t): Promise<(Workspace & Confirmed) | null> => {
      if (!t.host) return null;
      const ref = await resolveWorkspace(t.host);
      if (!ref || ref.tenantId !== t.tenantId || ref.status !== 'active') return null;
      return {
        id: t.tenantId,
        name: ref.name,
        subdomain: t.host.split('.')[0] ?? t.host,
        host: t.host,
        region: ref.region,
      };
    }),
  );
  return checked.filter((w) => w !== null).sort((a, b) => a.host.localeCompare(b.host));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A hostname as a workspace's is written: lower-case labels, an optional port. */
const HOSTNAME = /^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?(?::\d{1,5})?$/;

/**
 * The workspace's hostname, with the tenant's region, when it is `tenantId`'s, active and
 * confirmed by `resolve_host`. The name is returned as it resolves (no port): the hand-off URL
 * carries no port (docs/ARCHITECTURE.md).
 */
async function confirmedHost(tenantId: string, host: string | null): Promise<Confirmed | null> {
  if (!host) return null;
  const name = host.trim().toLowerCase();
  if (!HOSTNAME.test(name)) return null;
  const ref = await resolveWorkspace(name);
  if (!ref || ref.tenantId !== tenantId || ref.status !== 'active') return null;
  return { host: normaliseHost(name), region: ref.region };
}

/**
 * The workspace a hand-off may lead to: one of `tenants.mine`, or a tenant that holds an open
 * invitation for the caller's verified address. Null otherwise.
 */
async function handoffTarget(
  context: RequestContext,
  tenantId: string,
  userId: string,
): Promise<(Confirmed & { id: string }) | null> {
  const mine = (await workspaces(context)).find((w) => w.id === tenantId);
  if (mine) return { id: mine.id, host: mine.host, region: mine.region };
  if (!UUID.test(tenantId)) return null;
  if (!(await invitedHere(tenantId, userId, context.auth))) return null;
  const found = await confirmedHost(tenantId, await organizationHost(tenantId, context.auth));
  return found ? { id: tenantId, ...found } : null;
}

export const tenants = {
  mine: impl.tenants.mine.handler(async ({ context }) => ({
    tenants: (await workspaces(context)).map(({ region: _region, ...workspace }) => workspace),
  })),
  handoff: impl.tenants.handoff.handler(async ({ input, context, errors }) => {
    const user = context.user;
    if (!user) throw errors.UNAUTHENTICATED();
    const proof = sessionProof(context.session);
    if (!proof) throw errors.UNAUTHENTICATED();
    // Design 2.10: no hand-off carries a session that is not full. An enrolment-only session
    // (rule R-B), or one without the second factor its person has now (rule R-A, read again here
    // for a person who enrolled since the session was read), is told to sign in again.
    const { internalAdapter } = await instanceOf(context.auth ?? createAuth()).$context;
    const state = sessionState(
      {
        methods: proof.methods,
        pending: context.session?.pending ?? null,
        supportStaffId: context.session?.supportStaffId ?? null,
      },
      { twoFactorEnabled: await hasAuthenticator(internalAdapter, user.id) },
    );
    if (state !== 'full') {
      throw errors.SIGNIN_REQUIRED({ data: { reason: 'second-factor', secondFactor: true } });
    }
    // A workspace the user is neither a member of nor invited to is "not found", like an
    // unknown one; so is a `host` that is not this workspace's.
    const target = await handoffTarget(context, input.tenantId, user.id);
    if (!target) throw errors.NOT_FOUND();
    const confirmed =
      input.host === undefined ? target : await confirmedHost(target.id, input.host);
    if (!confirmed) throw errors.NOT_FOUND();
    const { host, region } = confirmed;
    // The rule the redeem route applies, checked first so the page can say what is missing. Null:
    // the policy lies in another region, and the redeem there is the only check.
    const effective = await handoffPolicyFor(target.id, region, context.auth);
    const refusal = effective && handoffRefusal(effective.policy, proof, new Date(), user);
    if (effective && refusal) {
      const { policy } = effective;
      throw errors.SIGNIN_REQUIRED({
        data: {
          reason: refusal,
          // Where the workspace requires company sign-on of this person, nothing else will do.
          methods: mustUseSso(policy, user) ? ['sso'] : [...policy.methods],
          secondFactor: policy.secondFactor === 'required',
        },
      });
    }
    try {
      const ticket = await platformApi().signin_handoff_create(user.id, target.id, proof);
      const next = input.next === undefined ? '' : `&next=${encodeURIComponent(input.next)}`;
      return { url: `https://${host}/api/handoff/redeem?token=${ticket.token}${next}` };
    } catch (error) {
      if (error instanceof PlatformApiError && error.code === 'TENANT_NOT_FOUND') {
        throw errors.NOT_FOUND();
      }
      throw error;
    }
  }),
};
