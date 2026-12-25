// What a role may do after a tenant restore (finding C-4; docs/DECISIONS.md KR3-26). The restore
// publishes the configuration of the point again, so a role that was cut down since may do again
// what it could then: for every member who holds it, and for the API keys, portal users and
// webhook endpoints that name it, which the restore keeps as they are. The counting phase lists these roles
// (`access.roleDefinitionsChanged`), and they are reviewed as the users of
// `access.tenantRolesChanged` are: `confirmAccessChanges` at the start, counted again by the run.
// Ids and counts only, never a rule. The live side and the snapshot are read, nothing is written.
import {
  ConfigFormatError,
  type ConfigLayer,
  type EffectiveConfig,
  effectiveConfig,
  isPortalRole,
  parseConfigDoc,
  roleDefChanged,
  toSchemaView,
} from '@erp/config';
import { getPublished } from '@erp/config/server';
import { type JsonObject, platformApi, type TenantDb } from '@erp/db';
import type { SchemaView } from '@erp/records/model';

/** A table, schema or column the snapshot does not have yet: what its roles may do is not known. */
const NOT_THERE = new Set(['42P01', '3F000', '42703']);

/**
 * The live objects of the published configuration, on its own pins (none without a
 * configuration); null when it cannot be read. The template versions come from the live platform,
 * as they will after the restore (a published one never changes), on the admin role like every
 * other read of a run.
 */
export async function publishedObjects(db: TenantDb): Promise<EffectiveConfig | null> {
  try {
    const published = await getPublished(db);
    if (published === null) return { objects: [] };
    const layers: ConfigLayer[] = [];
    for (const { templateId, version } of published.pins) {
      const found = await platformApi('admin').template_version(templateId, version);
      if (!found) throw new Error(`template version ${templateId}@${version} is missing`);
      layers.push({ templateId: found.templateId, version: found.version, doc: found.doc });
    }
    return effectiveConfig({ layers, doc: parseConfigDoc(published.doc) });
  } catch (error) {
    if (error instanceof ConfigFormatError) return null;
    if (NOT_THERE.has(String((error as { code?: unknown } | null)?.code))) return null;
    throw error;
  }
}

/** Per role, whether it is a portal role (else a members' one). */
const audiences = (side: EffectiveConfig): Map<string, boolean> =>
  new Map(side.objects.flatMap((o) => (o.kind === 'role' ? [[o.id, isPortalRole(o.body)]] : [])));

const once = (make: () => SchemaView): (() => SchemaView) => {
  let made: SchemaView | undefined;
  return () => {
    made ??= make();
    return made;
  };
};

/** What is bound to each of `roles` now and stays: keys that can be used, the others not disabled. */
async function boundTo(db: TenantDb, roles: readonly string[]): Promise<Map<string, JsonObject>> {
  const rows = await db.read((tx) =>
    tx.query(
      `select r.id::text as id,
              (select count(*)::int from tenant.api_keys k
                where k.tenant_id = $1::uuid and k.role_id = r.id and k.status = 'active'
                  and (k.expires_at is null or k.expires_at > now())) as keys,
              (select count(*)::int from tenant.portal_users u
                where u.tenant_id = $1::uuid and r.id = any(u.role_ids)
                  and u.status <> 'disabled') as users,
              (select count(*)::int from tenant.webhook_endpoints w
                where w.tenant_id = $1::uuid and w.role_id = r.id
                  and w.status <> 'disabled') as endpoints
         from unnest($2::uuid[]) as r(id)`,
      [tx.tenantId, [...roles]],
    ),
  );
  return new Map(
    rows.map((r) => [
      String(r.id),
      {
        apiKeys: Number(r.keys),
        portalUsers: Number(r.users),
        webhookEndpoints: Number(r.endpoints),
      },
    ]),
  );
}

/**
 * Per role of `roles`, the ids of what `boundTo` counts, in one text: one key revoked and another
 * made is another list, though the count is the same (docs/DECISIONS.md F12-21).
 */
export async function boundIds(
  db: TenantDb,
  roles: readonly string[],
): Promise<Map<string, string>> {
  if (roles.length === 0) return new Map();
  const rows = await db.read((tx) =>
    tx.query(
      `select r.id::text as id, string_agg(b.id::text, ' ' order by b.id) as bound
         from unnest($2::uuid[]) as r(id)
         join lateral (
           select k.id from tenant.api_keys k
            where k.tenant_id = $1::uuid and k.role_id = r.id and k.status = 'active'
              and (k.expires_at is null or k.expires_at > now())
           union all
           select u.id from tenant.portal_users u
            where u.tenant_id = $1::uuid and r.id = any(u.role_ids) and u.status <> 'disabled'
           union all
           select w.id from tenant.webhook_endpoints w
            where w.tenant_id = $1::uuid and w.role_id = r.id and w.status <> 'disabled') b on true
        group by r.id`,
      [tx.tenantId, [...roles]],
    ),
  );
  return new Map(rows.map((r) => [String(r.id), String(r.bound)]));
}

/**
 * The roles of the snapshot's published configuration, member and portal roles alike, that the
 * restore gives back otherwise than they are live (`roleDefChanged`: grants, rules, field rules,
 * and the tag rules worked out over each side's own fields; or the audience), or that are gone
 * live, each with what is bound to it now. A role only the live configuration has is not listed:
 * the restore takes it away. When one side cannot be read, every role the other side has is
 * listed (none is given back unseen); with neither readable no role gives anybody a right.
 */
export async function roleDefinitionsChanged(
  live: TenantDb,
  snapshot: TenantDb,
): Promise<JsonObject[]> {
  return changedRoles(live, await publishedObjects(live), await publishedObjects(snapshot));
}

/** `roleDefinitionsChanged` for the two configurations as they were read. */
export async function changedRoles(
  live: TenantDb,
  now: EffectiveConfig | null,
  then: EffectiveConfig | null,
): Promise<JsonObject[]> {
  const listed = then ?? now;
  if (listed === null) return [];
  const nowAudiences = now === null ? null : audiences(now);
  const schemas = {
    ...(then === null ? {} : { before: once(() => toSchemaView(then)) }),
    ...(now === null ? {} : { after: once(() => toSchemaView(now)) }),
  };
  const changed = [...audiences(listed)]
    .filter(
      ([id, portal]) =>
        then === null || nowAudiences?.get(id) !== portal || roleDefChanged(then, now, id, schemas),
    )
    .map(([id]) => id.toLowerCase())
    .sort();
  if (changed.length === 0) return [];
  const bound = await boundTo(live, changed);
  return changed.map((roleId) => ({ roleId, ...bound.get(roleId) }));
}
