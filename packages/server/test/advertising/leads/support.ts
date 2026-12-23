// Test support of the leads (step TADIS07a): a tenant on the CRM template, published, with the lead
// type and role the rule finds there. The tenant itself is made by `schedule/support.ts`.
import {
  type ConfigObject,
  type EffectiveConfig,
  type LiveObject,
  toSchemaView,
} from '@erp/config';
import { commitVersion, getPublished } from '@erp/config/server';
import type { TenantDb } from '@erp/db';
import type { RoleGrants, RoleRules, TypeRule } from '@erp/permissions';
import type { SchemaView } from '@erp/records';
import {
  chooseLeadRole,
  type LeadBinding,
  resolveLeadBinding,
} from '../../../src/advertising/leads/binding.ts';
import { publishedConfig } from '../../../src/workflows/principal.ts';
import { asMigrator, crm, LEAD, scheduleTenant, unique } from '../../schedule/support.ts';

export { asMigrator, crm, LEAD, unique };

export const actor = { userId: null, staffId: null, requestId: 'leads-test' };

const P = '0190f200-0000-7000-8000-';
/** The fixed ids of the CRM template's lead fields and roles. */
export const LEAD_NAME = `${P}000000036301`;
export const LEAD_EMAIL = `${P}000000036302`;
export const LEAD_PHONE = `${P}000000036303`;
export const ADMIN = `${P}000000002001`;
export const SALES = `${P}000000002002`;
export const VIEWER = `${P}000000002003`;

export interface LeadTenant {
  tenantId: string;
  db: TenantDb;
  /** The published configuration and its schema when the tenant was made or last published. */
  config: EffectiveConfig;
  schema: SchemaView;
  binding: LeadBinding;
  /** The role the rule chooses; null when none fits. */
  roleId: string | null;
}

async function loaded(tenantId: string, db: TenantDb): Promise<LeadTenant> {
  const published = await publishedConfig(tenantId);
  if (!published) throw new Error('the tenant has no published configuration');
  const config = published.effective;
  const schema = toSchemaView(config);
  const { binding, issues } = resolveLeadBinding(schema);
  if (!binding) throw new Error(`no lead binding: ${issues.map((i) => i.key).join(', ')}`);
  return { tenantId, db, config, schema, binding, roleId: chooseLeadRole(config, binding) };
}

/** A new tenant on the CRM template, published; `objects` are its own (`ownRole`, `changedRole`). */
export async function leadTenant(
  prefix = 'lead',
  { objects = [] }: { objects?: ConfigObject[] } = {},
): Promise<LeadTenant> {
  const { tenantId, db } = await scheduleTenant(prefix, { bind: false });
  const tenant = await loaded(tenantId, db);
  return objects.length > 0 ? publishObjects(tenant, objects) : tenant;
}

/** Publishes a new version whose own objects are exactly `objects`; answers the tenant as it is then. */
export async function publishObjects(t: LeadTenant, objects: ConfigObject[]): Promise<LeadTenant> {
  const published = await getPublished(t.db);
  if (!published) throw new Error('the tenant has no published configuration');
  await commitVersion(t.db, actor, {
    source: 'upgrade',
    expectedVersion: published.version,
    pins: published.pins,
    doc: { schemaVersion: crm.doc.schemaVersion, objects },
  });
  return loaded(t.tenantId, t.db);
}

const templateObject = (id: string): LiveObject => {
  const object = crm.doc.objects.find((o) => o.id === id);
  if (!object || object.removed) throw new Error(`the CRM template has no object ${id}`);
  return object;
};

/** The template's role with other grants or another rule for the lead type, as the tenant's override. */
export function changedRole(
  id: string,
  change: { grants?: RoleGrants; lead?: TypeRule },
): LiveObject<'role'> {
  const role = structuredClone(templateObject(id));
  if (role.kind !== 'role') throw new Error(`${id} is no role`);
  const { body } = role;
  if (change.grants) body.grants = change.grants;
  if (change.lead) body.rules[LEAD] = change.lead;
  return { ...role, rev: role.rev + 1, base: { layer: crm.id, rev: role.rev } };
}

/**
 * Takes this object of the template away. The template's pages and navigation name its roles, so a
 * published version refuses this for a role alone; it is for configurations that are not published.
 */
export function removed(id: string): ConfigObject {
  const { kind, key, rev } = templateObject(id);
  return { id, kind, key, rev: rev + 1, base: { layer: crm.id, rev }, removed: true };
}

/** A role of the tenant's own; `key` without the prefix `x_`. */
export function ownRole(
  id: string,
  key: string,
  rules: RoleRules,
  { grants = {}, name = key }: { grants?: RoleGrants; name?: string } = {},
): LiveObject<'role'> {
  return { id, kind: 'role', key: `x_${key}`, rev: 1, body: { name: { en: name }, grants, rules } };
}
