// The names of companies for paper and workflow texts (docs/design/part-14.md, the field type
// `legalEntity`): one read through the tenant's own handle, so an id of another tenant is as
// unknown as a random one. An entity without a name of its own is shown with the workspace's
// name (D5): `entityName` is that rule, used here and by `./entities.ts`.
import { platformApi, type TenantDb } from '@erp/db';
import { entitiesIn, type LegalEntity } from '@erp/records/entities';

/** The name `entity` is shown with in a workspace called `workspaceName`. */
export function entityName(entity: Pick<LegalEntity, 'name'>, workspaceName: string): string {
  return entity.name === '' ? workspaceName : entity.name;
}

/**
 * The names of the tenant's entities among `ids`, by lower-case id, archived ones too. An id that
 * names none (another tenant's, a random or a malformed one) is absent. Without ids nothing is
 * read; the workspace's name is read only when a found entity has none of its own. `db` is the
 * handle of `tenantId`.
 */
export async function entityNames(
  db: TenantDb,
  tenantId: string,
  ids: Iterable<string>,
): Promise<Map<string, string>> {
  const wanted = [...ids];
  const names = new Map<string, string>();
  if (wanted.length === 0) return names;
  if (db.tenantId !== tenantId) throw new Error('entityNames: the handle is of another tenant');
  const found = await db.read((tx) => entitiesIn(tx, wanted));
  const unnamed = [...found.values()].some((e) => e.name === '');
  const workspace = unnamed ? (await platformApi().email_tenant_info(tenantId)).name : '';
  for (const [id, entity] of found) names.set(id, entityName(entity, workspace));
  return names;
}
