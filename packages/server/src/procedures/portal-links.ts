// `portalLinks`: public links (docs/design/part-20.md 2.19 to 2.21, 4.4; docs/contracts/permissions.md
// §5.7). A member shares one record they may export through a portal role they cover, and gets an
// address that is shown once. The request path has checked the feature `portal.links`; a tenant
// without `portal` gets the same NOT_FOUND here. No grant is asked: the rights are the member's own.
//
// The token is a secret (autobuild/steps/T20D-gate.md): it stands in the answer of `create` behind
// `#`, so no server gets it in a request line, and nowhere else. The row holds its hash; neither is
// in the audit detail, the event, a log or an error.
//
// `create` judges the link by `loadLinkAccess`, the rule every link request asks, and once more under
// the lock of role assignments by the published version and the roles the member holds then. The
// locks are taken in one order: the roles, then the tenant's links (their ceiling).
import {
  FAIR_USE,
  type LocalizedText,
  portalLinkMaxDays,
  rolesOf,
  toSchemaView,
} from '@erp/config';
import {
  creatorCoversLinkRole,
  type LinkFault,
  linkChoices,
  loadLinkAccess,
  type PortalAccess,
} from '@erp/config/server';
import { commitChange, ForbiddenError, type TenantReadTx, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { getUserRoleIds, lockRoleAssignments } from '@erp/permissions/server';
import { createRecordStore, NotFoundError } from '@erp/records';
import { memberRoleIdsIn, withDelegation } from '../delegation.ts';
import { previewAsked } from '../device/mode.ts';
import { ceilingRefusal, quotaExceededError } from '../limits/quota.ts';
import { type RequestContext, type TenantContext, tenantContext } from '../middleware/context.ts';
import { newPortalToken, portalTokenHash } from '../portal/session.ts';
import { readPortalSettings } from '../portal/state.ts';
import { publishedConfig } from '../role-access.ts';
import { unstorableText } from '../storable-text.ts';
import { impl } from './base.ts';
import { tenantPortalUrl } from './portal-settings.ts';
import { labelsOf, readable } from './portal-users.ts';

/** The page of the portal that opens a link; the token stands behind `#`. */
const LINK_PATH = '/l';
/** The shortest life of a link. */
const LINK_MIN_HOURS = 1;
/** The longest note, in characters (the table's check). */
const LINK_NOTE_MAX = 200;
const HOUR_MS = 3_600_000;
/** What an expiry may miss either end by: the form reckons from its own clock, before it sends. */
const EXPIRY_TOLERANCE_MS = 30_000;

type Issue = { path: string; code: string };
/** The errors of a handler this file raises. */
interface Errors {
  FORBIDDEN(): Error;
  NOT_FOUND(): Error;
  VALIDATION(options: { data: { issues: Issue[] } }): Error;
}
const refused = (errors: Errors, path: string, code: string): Error =>
  errors.VALIDATION({ data: { issues: [{ path, code }] } });

/** The field of the form each fault of a link is told at. */
const PATH_OF: Record<LinkFault, 'roleId' | 'pageId' | 'paramName'> = {
  not_portal_role: 'roleId',
  role_cannot_read: 'roleId',
  exceeds_own_rights: 'roleId',
  unknown_page: 'pageId',
  page_has_no_record_param: 'paramName',
};

type Row = {
  id: string;
  record_type_id: string;
  record_id: string;
  role_id: string;
  page_id: string;
  param_name: string;
  note: string | null;
  expires_at: Date;
  revoked_at: Date | null;
  created_by: string;
  created_at: Date;
};
const COLUMNS = `id::text as id, record_type_id::text as record_type_id,
  record_id::text as record_id, role_id::text as role_id, page_id::text as page_id, param_name, note,
  expires_at, revoked_at, created_by::text as created_by, created_at`;

/** The context of a procedure of links: the portal itself must be on for the tenant (its feature). */
function linkContext(context: RequestContext, errors: Errors): TenantContext {
  const t = tenantContext(context);
  if (!t.features.includes('portal')) throw errors.NOT_FOUND();
  return t;
}

/** The address links open at, or null: no portal domain is configured or the portal is off. */
async function linkAddress(t: TenantContext): Promise<string | null> {
  const url = await tenantPortalUrl(t.tenant.id, LINK_PATH);
  if (url === '') return null;
  return (await readPortalSettings(t.db))?.enabled === true ? url : null;
}

/** Refuses a record the caller cannot read, then one they may not export. */
async function assertShareable(
  t: TenantContext,
  { typeId, recordId }: { typeId: string; recordId: string },
  errors: Errors,
): Promise<void> {
  if (!(await readable(t, { typeId, id: recordId }))) {
    throw refused(errors, 'recordId', 'unknown_record');
  }
  if (!(await t.store.allows(typeId, 'export', recordId))) throw errors.FORBIDDEN();
}

/**
 * Whether a link with this access shows the record: a role can read its type and not this record
 * once the link stands for it (a rule `via` another record than the linked one).
 */
async function linkReads(
  t: TenantContext,
  { schema, policy }: PortalAccess,
  { typeId, recordId }: { typeId: string; recordId: string },
): Promise<boolean> {
  const store = createRecordStore({
    db: t.db,
    schema,
    policy,
    actor: t.actor,
    actorOrgUnitId: null,
  });
  try {
    return (await store.get(typeId, recordId)) !== null;
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof ForbiddenError) return false;
    throw error;
  }
}

/** Whether a link may end then, by the database's clock. */
async function expiryInRange(t: TenantContext, expiresAt: Date): Promise<boolean> {
  const [clock] = await t.db.read((tx) => tx.query<{ now: Date }>('select now() as now'));
  if (!clock) throw new Error('the database told no time');
  const ahead = expiresAt.getTime() - new Date(clock.now).getTime();
  return (
    ahead >= LINK_MIN_HOURS * HOUR_MS - EXPIRY_TOLERANCE_MS &&
    ahead <= portalLinkMaxDays(t.limits) * 24 * HOUR_MS + EXPIRY_TOLERANCE_MS
  );
}

/** The note as it is stored (trimmed; an empty one is null), or the code of its issue. */
function noteOf(given: string | undefined): { note: string | null } | { code: string } {
  const note = given?.trim() ?? '';
  if (unstorableText(note)) return { code: 'invalid' };
  // Characters as the table counts them (code points).
  if ([...note].length > LINK_NOTE_MAX) return { code: 'too_long' };
  return { note: note === '' ? null : note };
}

/** The names and the roles of the published version that a link is judged and shown by. */
interface Published {
  /** Whether the holder of these member roles may share the type through the portal role. */
  covers(heldRoleIds: readonly string[], roleId: string, typeId: string): boolean;
  /** The name of a live role, the title of a live page. */
  nameOf(kind: 'role' | 'page', id: string): LocalizedText | null;
}

/**
 * The published version, read before a write takes its locks: the bodies of the roles with their tag
 * rules expanded, as `delegationOf` does. Nothing it answers asks the database again.
 */
async function publishedNow(t: TenantContext): Promise<Published> {
  const published = await publishedConfig(t.tenant.id);
  if (published === null) throw new Error('portal links: the workspace has no configuration');
  const { effective } = published;
  let schema: ReturnType<typeof toSchemaView> | undefined;
  const schemaOf = () => {
    schema ??= toSchemaView(effective);
    return schema;
  };
  const roleIds = effective.objects.filter((o) => o.kind === 'role').map((o) => o.id);
  const members = rolesOf(effective, roleIds, schemaOf, 'members');
  const portal = rolesOf(effective, roleIds, schemaOf, 'portal');
  return {
    covers(heldRoleIds, roleId, typeId) {
      const role = portal.find((r) => r.id === roleId);
      const held = members.filter((r) => heldRoleIds.includes(r.id));
      return role !== undefined && creatorCoversLinkRole(held, role, typeId);
    },
    nameOf(kind, id) {
      const found = effective.objects.find((o) => o.id === id && o.kind === kind);
      if (found?.kind === 'role') return found.body.name;
      return found?.kind === 'page' ? found.body.title : null;
    },
  };
}

/** The tenant's links that are neither expired nor revoked: what the ceiling `portal.links` counts. */
async function countLiveLinks(tx: Pick<TenantReadTx, 'query' | 'tenantId'>): Promise<number> {
  const [row] = await tx.query<{ n: number }>(
    `select count(*)::int as n from tenant.portal_links
      where tenant_id = $1::uuid and revoked_at is null and expires_at > now()`,
    [tx.tenantId],
  );
  return row?.n ?? 0;
}

/**
 * Refuses the link at the tenant's ceiling. The tenant's lock is taken before the count and held to
 * the commit, so links made at once each count what the one before them committed.
 */
async function underCeiling(t: TenantContext, tx: TenantWriteTx): Promise<void> {
  await tx.query(
    `select pg_advisory_xact_lock(hashtextextended('tenant.portal_links:' || $1, 0))`,
    [tx.tenantId],
  );
  const refusal = await ceilingRefusal(
    { tenantId: t.tenant.id, limits: t.limits, usage: t.usage },
    FAIR_USE.portalLinks.key,
    await countLiveLinks(tx),
  );
  if (refusal) throw quotaExceededError(refusal);
}

/**
 * The error of a failed insert without the row: what PostgreSQL says of a refused value or a broken
 * constraint (SQLSTATE classes 22 and 23) quotes the row, the token's hash and the note with it.
 */
function withoutRow(error: unknown): unknown {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^2[23]/.test(code)
    ? new Error(`portal links: the database refused the row (${code})`)
    : error;
}

/** Stores the link, its end and its token's hash. */
async function insertLink(
  tx: TenantWriteTx,
  link: {
    id: string;
    tokenHash: string;
    typeId: string;
    recordId: string;
    roleId: string;
    pageId: string;
    paramName: string;
    note: string | null;
    expiresAt: Date;
    createdBy: string;
  },
): Promise<Row> {
  try {
    const [row] = await tx.query<Row>(
      `insert into tenant.portal_links
         (tenant_id, id, token_hash, record_type_id, record_id, role_id, page_id, param_name, note,
          expires_at, created_by)
       values ($1::uuid, $2::uuid, $3, $4::uuid, $5::uuid, $6::uuid, $7::uuid, $8, $9,
               $10::timestamptz, $11::uuid)
       returning ${COLUMNS}`,
      [
        tx.tenantId,
        link.id,
        link.tokenHash,
        link.typeId,
        link.recordId,
        link.roleId,
        link.pageId,
        link.paramName,
        link.note,
        link.expiresAt.toISOString(),
        link.createdBy,
      ],
    );
    return row as Row;
  } catch (error) {
    throw withoutRow(error);
  }
}

const iso = (d: Date): string => new Date(d).toISOString();

/** The row of a link that was made just now. */
function toRow(r: Row, labels: Map<string, string>, published: Published) {
  return {
    id: r.id,
    typeId: r.record_type_id,
    recordId: r.record_id,
    label: labels.get(`${r.record_type_id}:${r.record_id}`) ?? null,
    roleId: r.role_id,
    roleName: published.nameOf('role', r.role_id),
    pageId: r.page_id,
    pageTitle: published.nameOf('page', r.page_id),
    paramName: r.param_name,
    note: r.note,
    expiresAt: iso(r.expires_at),
    revokedAt: r.revoked_at === null ? null : iso(r.revoked_at),
    createdBy: r.created_by,
    createdAt: iso(r.created_at),
    state: 'active' as const,
    suspendedBy: null,
  };
}

export const portalLinks = {
  options: impl.portalLinks.options.handler(async ({ input, context, errors }) => {
    const t = linkContext(context, errors);
    const { typeId, recordId } = input;
    await assertShareable(t, input, errors);
    const choices = await linkChoices({
      tenantId: t.tenant.id,
      features: t.features,
      typeId,
      recordId,
      creatorRoleIds: await getUserRoleIds(t.db, t.user.id),
      reads: (access) => linkReads(t, access, { typeId, recordId }),
    });
    return {
      ...choices,
      minHours: LINK_MIN_HOURS,
      maxDays: portalLinkMaxDays(t.limits),
      portalOn: (await linkAddress(t)) !== null,
    };
  }),

  create: impl.portalLinks.create.handler(async ({ input, context, errors }) => {
    const t = linkContext(context, errors);
    // A link outlives a support session and a preview.
    if (t.session.supportStaffId || previewAsked(t.headers)) throw errors.FORBIDDEN();
    const address = await linkAddress(t);
    if (address === null) throw refused(errors, 'portal', 'portal_off');
    const { typeId, recordId, roleId } = input;
    await assertShareable(t, input, errors);
    const expiresAt = new Date(input.expiresAt);

    const token = newPortalToken();
    // Runs again when another version is published before the lock is held.
    const made = await withDelegation(t.tenant.id, async (_delegation, stillPublished) => {
      const id = newId();
      const access = await loadLinkAccess({
        tenantId: t.tenant.id,
        features: t.features,
        link: { id, typeId, recordId, roleId, pageId: input.pageId, paramName: input.paramName },
        creatorRoleIds: await getUserRoleIds(t.db, t.user.id),
      });
      if (!access.ok) throw refused(errors, PATH_OF[access.fault], access.fault);
      if (!(await linkReads(t, access.access, { typeId, recordId }))) {
        throw refused(errors, 'roleId', 'role_cannot_read');
      }
      if (!(await expiryInRange(t, expiresAt))) {
        throw refused(errors, 'expiresAt', 'expiry_out_of_range');
      }
      const checked = noteOf(input.note);
      if ('code' in checked) throw refused(errors, 'note', checked.code);
      const published = await publishedNow(t);
      const { pageId, paramName, shownTypeIds, leftOutTypeIds } = access;
      const row = await commitChange(t.db, {
        actor: t.actor,
        action: 'portal.link.create',
        object: { kind: 'portal_link', id },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          await lockRoleAssignments(tx);
          await stillPublished({ tx });
          if (!published.covers(await memberRoleIdsIn(tx, t.user.id), roleId, typeId)) {
            throw refused(errors, 'roleId', 'exceeds_own_rights');
          }
          await underCeiling(t, tx);
          return insertLink(tx, {
            id,
            tokenHash: portalTokenHash(token),
            typeId,
            recordId,
            roleId,
            pageId,
            paramName,
            note: checked.note,
            expiresAt,
            createdBy: t.user.id,
          });
        },
        audit: (r) => ({
          linkId: id,
          typeId,
          recordId,
          roleId,
          pageId,
          expiresAt: iso(r.expires_at),
        }),
        events: () => [{ topic: 'portal.link.created', payload: { linkId: id } }],
      });
      return { row, published, shownTypeIds, leftOutTypeIds };
    });
    return {
      link: toRow(made.row, await labelsOf(t, [made.row]), made.published),
      url: `${address}#${token}`,
      shownTypeIds: made.shownTypeIds,
      leftOutTypeIds: made.leftOutTypeIds,
    };
  }),
};
