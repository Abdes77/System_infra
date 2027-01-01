// Public links on a request (docs/design/part-20.md 2.19 to 2.21, 4.2; permissions.md §5.9): a link
// request is judged by the token in its header alone, afresh each time. `readPortalLink` finds the
// row and everything else about it that may change between two requests, in one statement; nothing
// of it is ever kept. `withLinkAccess` builds what the link shows and asks whether it still shows its
// record. Both answer null for every reason alike, so the caller has one refusal to give. The store it
// builds is the only one a link's answers come from: it names no member and says nothing of how much
// the company has (`linkStore`).
//
// The token is a secret: only its hash leaves this file, into the statement, and nothing here puts
// either into an error, a log line or the context.
import { loadLinkAccess, type RuleAllows } from '@erp/config/server';
import { ForbiddenError, type TenantDb } from '@erp/db';
import { createRecordStore, type RecordRow, type RecordStore } from '@erp/records';
import { effectivePolicy } from '@erp/records/model';
import { offerKinds } from '../limits/offer-kinds.ts';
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

/** The system fields that hold a member. The fields of the type that name one are hidden by the policy. */
const MEMBER_FIELDS: ReadonlySet<string> = new Set(['ownerId', 'createdBy', 'updatedBy']);
/** No type has a field of this name, so the store refuses it as it refuses any unknown field. */
const NO_FIELD = '';

/** A row as a link gets it: without the three members of its system fields. */
const namingNobody = (row: RecordRow): RecordRow => ({
  ...row,
  ownerId: null,
  createdBy: null,
  updatedBy: null,
});

/** A part of a query in which each use of a member field, at any depth, is one of an unknown field. */
function askingNobody<T>(part: T): T {
  if (Array.isArray(part)) return part.map(askingNobody) as T;
  if (typeof part !== 'object' || part === null) return part;
  const entries = Object.entries(part).map(([key, value]) => {
    const named = key === 'field' && typeof value === 'string' && MEMBER_FIELDS.has(value);
    return [key, named ? NO_FIELD : askingNobody(value)];
  });
  return Object.fromEntries(entries) as T;
}

/** `askingNobody` for a query but for its scope, which holds values under names the caller chose. */
function linkQuery<Q extends { scope?: unknown }>(query: Q): Q {
  const { scope, ...rest } = query;
  return { ...askingNobody(rest), ...(scope === undefined ? {} : { scope }) } as Q;
}

/**
 * `store`, which holds the link's policy, as a link may use it (permissions.md §5.9, "No member"): no
 * row names a member, a query that names one of the three system fields is refused as one that names
 * an unknown field, and a list carries no `notice`, which tells that the type is a large one. The
 * versions of a record are not for a link: they name who made them.
 */
function linkStore(store: RecordStore): RecordStore {
  return {
    ...store,
    list: async (query) => {
      const { rows, nextCursor } = await store.list(linkQuery(query));
      return { rows: rows.map(namingNobody), nextCursor };
    },
    get: async (typeId, id) => {
      const row = await store.get(typeId, id);
      return row && namingNobody(row);
    },
    getMany: async (typeId, ids) => (await store.getMany(typeId, ids)).map(namingNobody),
    totals: (query, options) => store.totals(linkQuery(query), options),
    history: async () => {
      throw new ForbiddenError();
    },
  };
}

/** What `loadLinkAccess` asks of the store: it compiles the rule and reads nothing. */
export const ruleAllowsIn =
  (db: TenantDb): RuleAllows =>
  ({ schema, policy }, linkId) => {
    const actor = readOnlyActor({ userId: linkId, staffId: null, requestId: 'portal-link' });
    const store = createRecordStore({ db, schema, policy, actor, actorOrgUnitId: null });
    return (typeId, action) => store.allows(typeId, action);
  };

/**
 * The context of a link request with its access parts, or null when the link shows nothing now: its
 * role, its creator, its page or its record no longer carries it. The store is the link's own
 * (`linkStore`; its policy, no org unit, no shared totals), and the actor of the context and of the
 * store is one whose changes are never committed.
 */
export async function withLinkAccess(
  ctx: PortalContext,
  { creatorRoleIds, ...link }: PortalLinkRow,
): Promise<PortalContext | null> {
  const { tenant, features, db, requestId } = ctx;
  const found = await loadLinkAccess({
    tenantId: tenant.id,
    features,
    recordTypes: await offerKinds(tenant.id),
    link,
    creatorRoleIds,
    ruleAllows: ruleAllowsIn(db),
  });
  if (!found.ok) return null;
  const { config, schema, version } = found.access;
  const policy = effectivePolicy(found.access.policy, schema);
  const actor = readOnlyActor({ userId: link.id, staffId: null, requestId });
  const store = linkStore(createRecordStore({ db, schema, policy, actor, actorOrgUnitId: null }));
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
