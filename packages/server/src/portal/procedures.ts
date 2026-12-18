// The handlers of the portal contract (docs/design/part-20.md 4.3), the portal router. Track T20A:
// `portal.me` (who is signed in on this portal host, and what the portal offers them) and
// `portal.profileSet` (the portal user's own name, one `commitChange`). They live here, not under
// `packages/server/src/procedures/`, which the portal never loads (design 4.2).
import { createHash } from 'node:crypto';
import { commitChange } from '@erp/db';
import { permissionsVersion } from '../context.ts';
import type { PortalUserInfo } from './context.ts';
import { portalImpl } from './rpc.ts';

/** The audit action of `portal.profileSet`. */
export const PORTAL_PROFILE_ACTION = 'portal.user.profile';
/** The event of `portal.profileSet`; its payload is `{ portalUserId }` only (no address). */
export const PORTAL_USER_UPDATED_EVENT = 'portal.user.updated';

/** The tenant's feature keys a portal reads: `core` and every key starting with `portal`. */
export function portalFeaturesOf(features: readonly string[]): string[] {
  return features.filter((key) => key === 'core' || key.startsWith('portal'));
}

/**
 * The permissions version of a portal user: `permissionsVersion` of their role ids, the
 * configuration version (0 until T20B) and the lower-case hex SHA-256 of `[recordId, version]`, so
 * it changes when the user's roles, linked record or row change. Design 2.13's hash comes with T20B.
 */
export function portalPermissionsVersion(user: PortalUserInfo, configVersion: number): number {
  const rowHash = createHash('sha256')
    .update(JSON.stringify([user.recordId, user.version]))
    .digest('hex');
  return permissionsVersion(user.roleIds, configVersion, rowHash);
}

/** The profile write found no active portal user with that session (gone since the session read). */
class ProfileGone extends Error {
  constructor() {
    super('portal user no longer active');
    this.name = 'ProfileGone';
  }
}

export const portalProcedures = {
  me: portalImpl.portal.me.handler(async ({ context }) => {
    const user = context.portalUser;
    const link = context.link;
    return {
      portalUser: user ? { id: user.id, name: user.name, email: user.email } : null,
      link: link ? { id: link.id, expiresAt: link.expiresAt.toISOString() } : null,
      tenant: { id: context.tenant.id, name: context.tenant.name },
      record:
        user?.recordTypeId && user.recordId
          ? { typeId: user.recordTypeId, id: user.recordId, label: null }
          : null,
      features: portalFeaturesOf(context.features),
      permissionsVersion: user ? portalPermissionsVersion(user, context.configVersion) : 0,
      configVersion: context.configVersion,
      locked: context.runtime.billing.stage === 'shut',
    };
  }),
  profileSet: portalImpl.portal.profileSet.handler(async ({ context, input, errors }) => {
    // The access stage lets a `session` procedure through only with a portal user.
    const user = context.portalUser;
    if (user === null) throw errors.UNAUTHENTICATED();
    const name = input.name;
    try {
      await commitChange(context.db, {
        actor: context.actor,
        action: PORTAL_PROFILE_ACTION,
        object: { kind: 'portal_user', id: user.id },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          // Only while the user is active and the session the stage read still lasts: a user
          // disabled or removed, or a session ended (sign-out, `portalUsers.sessionsEnd`, a new
          // address, the portal switched off) since that read changes nothing (T20AS15).
          const rows = await tx.query(
            `update tenant.portal_users u
                set name = $3, version = u.version + 1, updated_at = now()
              where u.tenant_id = $1::uuid and u.id = $2::uuid and u.status = 'active'
                and exists (select 1 from tenant.portal_sessions s
                             where s.tenant_id = u.tenant_id and s.id = $4::uuid
                               and s.portal_user_id = u.id and s.expires_at > now())
              returning u.id`,
            [tx.tenantId, user.id, name, user.sessionId],
          );
          if (rows.length === 0) throw new ProfileGone();
        },
        audit: () => ({ portalUserId: user.id }),
        events: () => [{ topic: PORTAL_USER_UPDATED_EVENT, payload: { portalUserId: user.id } }],
      });
    } catch (error) {
      if (error instanceof ProfileGone) throw errors.UNAUTHENTICATED();
      throw error;
    }
    return { name };
  }),
};

/** The handlers of the portal contract: the router `createPortalApp` serves by default. */
export const portalRouter = portalImpl.router({ portal: portalProcedures });
