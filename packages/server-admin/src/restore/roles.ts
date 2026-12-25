// What a role may do after a tenant restore (finding C-4; docs/DECISIONS.md KR3-26). The restore
// publishes the configuration of the point again, so a role that was cut down since may do again
// what it could then: for every member who holds it, and for the API keys and portal users that
// name it, which the restore keeps as they are. The counting phase lists these roles
// (`access.roleDefinitionsChanged`), and they are reviewed as the users of
// `access.tenantRolesChanged` are: `confirmAccessChanges` at the start, counted again by the run.
// Ids and counts only, never a rule. The live side and the snapshot are read, nothing is written.
import { ConfigFormatError, effectiveConfig, parseConfigDoc, rolesOf } from '@erp/config';
import { getPublished, layersOf } from '@erp/config/server';
import type { Json, JsonObject, TenantDb } from '@erp/db';

/**
 * A table, schema or column the snapshot does not have yet, or a document this code cannot read:
 * what its roles may do is not known.
 */
const NOT_THERE = new Set(['42P01', '3F000', '42703']);

/** The canonical text of plain JSON: the keys of every object sorted. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) =>
    typeof v === 'object' && v !== null && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );

/**
 * Per live role of the published configuration, member and portal roles alike, what it allows:
 * grants, rules and field rules, its tag rules worked out over the fields of the same
 * configuration (so a tag taken from a field counts). Empty without a configuration; null when it
 * cannot be read.
 */
async function roleRights(db: TenantDb): Promise<Map<string, string> | null> {
  try {
    const published = await getPublished(db);
    if (published === null) return new Map();
    const effective = effectiveConfig({
      layers: await layersOf(published.pins),
      doc: parseConfigDoc(published.doc),
    });
    const ids = effective.objects.filter((o) => o.kind === 'role').map((o) => o.id);
    return new Map(
      rolesOf(effective, ids, undefined, 'any').map((role) => [
        role.id.toLowerCase(),
        canonical(role),
      ]),
    );
  } catch (error) {
    if (error instanceof ConfigFormatError) return null;
    if (NOT_THERE.has(String((error as { code?: unknown } | null)?.code))) return null;
    throw error;
  }
}

/** The active API keys and the portal users, not disabled ones, that name each of `roles` now. */
async function boundTo(
  db: TenantDb,
  roles: readonly string[],
): Promise<Map<string, { apiKeys: number; portalUsers: number }>> {
  const rows = await db.read((tx) =>
    tx.query(
      `select r.id::text as id,
              (select count(*)::int from tenant.api_keys k
                where k.tenant_id = $1::uuid and k.role_id = r.id and k.status = 'active'
                  and (k.expires_at is null or k.expires_at > now())) as keys,
              (select count(*)::int from tenant.portal_users u
                where u.tenant_id = $1::uuid and r.id = any(u.role_ids)
                  and u.status <> 'disabled') as users
         from unnest($2::uuid[]) as r(id)`,
      [tx.tenantId, [...roles]],
    ),
  );
  return new Map(
    rows.map((r) => [String(r.id), { apiKeys: Number(r.keys), portalUsers: Number(r.users) }]),
  );
}

/**
 * The roles of the snapshot's published configuration that the restore gives back otherwise than
 * they are live, or that are gone live, each with the keys and portal users bound to it now. A role
 * only the live configuration has is not listed: the restore takes it away. When one side cannot
 * be read, every role the other side has is listed (none is given back unseen); with neither
 * readable no role gives anybody a right on either side.
 */
export async function roleDefinitionsChanged(
  live: TenantDb,
  snapshot: TenantDb,
): Promise<JsonObject[]> {
  const [now, then] = [await roleRights(live), await roleRights(snapshot)];
  const changed = [...(then ?? now ?? new Map<string, string>())]
    .filter(([id, rights]) => then === null || now === null || now.get(id) !== rights)
    .map(([id]) => id)
    .sort();
  if (changed.length === 0) return [];
  const bound = await boundTo(live, changed);
  return changed.map((roleId) => ({
    roleId,
    ...(bound.get(roleId) ?? { apiKeys: 0, portalUsers: 0 }),
  }));
}

const entries = (value: Json | undefined): Json[] => (Array.isArray(value) ? value : []);

/**
 * What of a report's `access` somebody must confirm before a real run: the users whose role rows
 * change and the roles that come back otherwise, as `user:<id>` and `role:<id>`. A report made
 * before the roles were listed names none, so the real run's own count refuses what it finds.
 */
export function accessToReview(access: JsonObject): string[] {
  const users = entries(access.tenantRolesChanged)
    .filter((id): id is string => typeof id === 'string')
    .map((id) => `user:${id.toLowerCase()}`);
  const roles = entries(access.roleDefinitionsChanged).flatMap((entry) => {
    const id = (entry as { roleId?: unknown } | null)?.roleId;
    return typeof id === 'string' ? [`role:${id.toLowerCase()}`] : [];
  });
  return [...users, ...roles];
}
