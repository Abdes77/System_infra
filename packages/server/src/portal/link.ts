// Public links on a request (docs/design/part-20.md 2.19 to 2.21, 4.2; permissions.md §5.7): a link
// request is judged by the token in its header alone, afresh each time. `readPortalLink` finds the
// row and everything else about it that may change between two requests, in one statement; nothing
// of it is ever kept. `withLinkAccess` builds what the link shows and asks whether it still shows its
// record. Both answer null for every reason alike, so the caller has one refusal to give.
//
// The token is a secret: only its hash leaves this file, into the statement, and nothing here puts
// either into an error, a log line or the context.
import { loadLinkAccess } from '@erp/config/server';
import type { TenantDb } from '@erp/db';
import { createRecordStore } from '@erp/records';
import { effectivePolicy } from '@erp/records/model';
import { readOnlyActor } from './access.ts';
import type { PortalContext, PortalLinkInfo } from './context.ts';
import { isPortalToken, portalTokenHash } from './session.ts';

/** The feature every link request needs, whatever procedure it calls. */
export const PORTAL_LINKS_FEATURE = 'portal.links';

/** A link that is neither ended nor behind a portal that is off, as its row says now. */
export interface PortalLinkRow extends PortalLinkInfo {
  /** The member roles its creator holds now. */
  creatorRoleIds: string[];
}

type Row = {
  id: string;
  expires_at: Date;
  record_type_id: string;
  record_id: string;
  role_id: string;
  page_id: string;
  param_name: string;
  creator_role_ids: string[];
};

/**
 * The portal's switch is read here and not taken from the gate (`state.ts`), which keeps it 30 s: the
 * switch ends every session but no link, so only this stops a link at the next request everywhere.
 */
const READ_LINK = `select l.id::text as id, l.expires_at, l.record_type_id::text as record_type_id,
    l.record_id::text as record_id, l.role_id::text as role_id, l.page_id::text as page_id, l.param_name,
    array(select r.role_id::text from tenant.user_roles r
           where r.tenant_id = l.tenant_id and r.user_id = l.created_by
           order by r.role_id) as creator_role_ids
  from tenant.portal_links l
  join tenant.portal_settings s on s.tenant_id = l.tenant_id and s.enabled
  where l.tenant_id = $1::uuid and l.token_hash = $2 and l.expires_at > now()
    and l.revoked_at is null`;

/**
 * The link of a token in the tenant of `db`, or null: a value that is no token (no query), no such
 * link, one that is expired or revoked, or a portal that is switched off. Never writes.
 */
export async function readPortalLink(
  db: TenantDb,
  token: string | undefined | null,
): Promise<PortalLinkRow | null> {
  if (!isPortalToken(token)) return null;
  const hash = portalTokenHash(token);
  const [row] = await db.read((tx) => tx.query<Row>(READ_LINK, [tx.tenantId, hash]));
  if (!row) return null;
  return {
    id: row.id,
    expiresAt: new Date(row.expires_at),
    typeId: row.record_type_id,
    recordId: row.record_id,
    roleId: row.role_id,
    pageId: row.page_id,
    paramName: row.param_name,
    creatorRoleIds: row.creator_role_ids,
  };
}

/**
 * The context of a link request with its access parts, or null when the link shows nothing now: its
 * role, its creator, its page or its record no longer carries it. The store is the link's own (its
 * policy, no org unit, no shared totals), and the actor of the context and of the store is one whose
 * changes are never committed.
 */
export async function withLinkAccess(
  ctx: PortalContext,
  { creatorRoleIds, ...link }: PortalLinkRow,
): Promise<PortalContext | null> {
  const { tenant, features, db, requestId } = ctx;
  const found = await loadLinkAccess({ tenantId: tenant.id, features, link, creatorRoleIds });
  if (!found.ok) return null;
  const { config, schema, version } = found.access;
  const policy = effectivePolicy(found.access.policy, schema);
  const actor = readOnlyActor({ userId: link.id, staffId: null, requestId });
  const store = createRecordStore({ db, schema, policy, actor, actorOrgUnitId: null });
  if (!(await store.allows(link.typeId, 'read', link.recordId))) return null;
  return {
    ...ctx,
    portalUser: null,
    link,
    subject: { kind: 'link', id: link.id },
    actor,
    config,
    schema,
    policy,
    store,
    configVersion: version,
  };
}
