// `tenants` on `app.<domain>`: the workspaces of the signed-in user and the hand-off into one.
// Membership comes from the sign-in library; the hostname of a workspace is the one provisioning
// stored with its organization, confirmed by `resolve_host` (the same tenant, still active).
import { PlatformApiError, platformApi } from '@erp/db';
import { type UserTenant, userTenants } from '../auth/index.ts';
import { resolveWorkspace } from '../domain.ts';
import type { RequestContext } from '../middleware/context.ts';
import { impl } from './base.ts';

interface Workspace {
  id: string;
  name: string;
  subdomain: string;
  host: string;
}

/** The active workspaces of the signed-in user whose hostname is known and confirmed. */
async function workspaces(context: RequestContext): Promise<Workspace[]> {
  const found: UserTenant[] = await userTenants(context.headers, context.auth);
  const checked = await Promise.all(
    found.map(async (t): Promise<Workspace | null> => {
      if (!t.host) return null;
      const ref = await resolveWorkspace(t.host);
      if (!ref || ref.tenantId !== t.tenantId || ref.status !== 'active') return null;
      return {
        id: t.tenantId,
        name: ref.name,
        subdomain: t.host.split('.')[0] ?? t.host,
        host: t.host,
      };
    }),
  );
  return checked
    .filter((w): w is Workspace => w !== null)
    .sort((a, b) => a.host.localeCompare(b.host));
}

export const tenants = {
  mine: impl.tenants.mine.handler(async ({ context }) => ({
    tenants: await workspaces(context),
  })),
  handoff: impl.tenants.handoff.handler(async ({ input, context, errors }) => {
    const user = context.user;
    if (!user) throw errors.UNAUTHENTICATED();
    // A workspace the user is not a member of is "not found", like an unknown one.
    const target = (await workspaces(context)).find((w) => w.id === input.tenantId);
    if (!target) throw errors.NOT_FOUND();
    try {
      const ticket = await platformApi().handoff_create(user.id, target.id);
      return { url: `https://${target.host}/api/handoff/redeem?token=${ticket.token}` };
    } catch (error) {
      if (error instanceof PlatformApiError && error.code === 'TENANT_NOT_FOUND') {
        throw errors.NOT_FOUND();
      }
      throw error;
    }
  }),
};
