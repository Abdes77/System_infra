// The handlers of the portal contract (docs/design/part-20.md 4.3), the portal router:
// `portal.me` (who is signed in on this portal host, or which public link the request came with, and
// what the portal offers them), `portal.linkOpen` (what the link of the request opens),
// `portal.profileSet` (the portal user's own name, one `commitChange`), and the
// configuration, the records and their files (`data.ts`). They live here, not under
// `packages/server/src/procedures/`, which the portal never loads (design 4.2).
import { createHash } from 'node:crypto';
import { portalFeaturesOf } from '@erp/config/server';
import { commitChange } from '@erp/db';
import { permissionsVersion } from '../context.ts';
import type { PortalLinkInfo, PortalUserInfo } from './context.ts';
import { portalData, recordLabel } from './data.ts';
import { portalImpl } from './rpc.ts';

/** The audit action of `portal.profileSet`. */
export const PORTAL_PROFILE_ACTION = 'portal.user.profile';
/** The event of `portal.profileSet`; its payload is `{ portalUserId }` only (no address). */
export const PORTAL_USER_UPDATED_EVENT = 'portal.user.updated';

/** The tenant's feature keys a portal reads; the one rule is `@erp/config`'s. */
export { portalFeaturesOf };

/**
 * The permissions version of a portal user: `permissionsVersion` of their role ids, the
 * published configuration version their access was built from (0 for a tenant without one) and the
 * lower-case hex SHA-256 of `[recordId, version]` (design 2.13), so it changes when the user's
 * roles, linked record or row change and with every publish.
 */
export function portalPermissionsVersion(user: PortalUserInfo, configVersion: number): number {
  const rowHash = createHash('sha256')
    .update(JSON.stringify([user.recordId, user.version]))
    .digest('hex');
  return permissionsVersion(user.roleIds, configVersion, rowHash);
}

/** The permissions version of a public link: its role, the published version, itself and its record. */
export function linkPermissionsVersion(link: PortalLinkInfo, configVersion: number): number {
  const linkHash = createHash('sha256')
    .update(JSON.stringify([link.id, link.recordId]))
    .digest('hex');
  return permissionsVersion([link.roleId], configVersion, linkHash);
}

/** The usage metric of opened links. */
const LINK_OPENS_METRIC = 'portal_link_opens';

/** The profile write found no active portal user with that session (gone since the session read). */
class ProfileGone extends Error {
  constructor() {
    super('portal user no longer active');
    this.name = 'ProfileGone';
  }
}

export const portalProcedures = {
  me: portalImpl.portal.me.handler(async ({ context }) => {
    const { portalUser: user, link, configVersion } = context;
    let record: { typeId: string; id: string } | null = null;
    if (link) record = { typeId: link.typeId, id: link.recordId };
    else if (user?.recordTypeId && user.recordId)
      record = { typeId: user.recordTypeId, id: user.recordId };
    let version = 0;
    if (link) version = linkPermissionsVersion(link, configVersion);
    else if (user) version = portalPermissionsVersion(user, configVersion);
    return {
      portalUser: user ? { id: user.id, name: user.name, email: user.email } : null,
      link: link ? { id: link.id, expiresAt: link.expiresAt.toISOString() } : null,
      tenant: { id: context.tenant.id, name: context.tenant.name },
      record: record && { ...record, label: await recordLabel(context.store, record) },
      features: portalFeaturesOf(context.features),
      permissionsVersion: version,
      configVersion,
      locked: context.runtime.billing.stage === 'shut',
    };
  }),
  linkOpen: portalImpl.portal.linkOpen.handler(async ({ context, errors }) => {
    // The request path has judged the link; a signed-in portal user has none.
    const { link, usage } = context;
    if (link === null) throw errors.NOT_FOUND();
    usage?.add(LINK_OPENS_METRIC);
    const { id, expiresAt, typeId, recordId, pageId, paramName } = link;
    return {
      link: { id, expiresAt: expiresAt.toISOString(), typeId, recordId, pageId, paramName },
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
  ...portalData,
};

/** The handlers of the portal contract: the router `createPortalApp` serves by default. */
export const portalRouter = portalImpl.router({ portal: portalProcedures });
