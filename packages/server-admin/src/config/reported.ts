// What the staff pages know of the tenants' published configurations: `platform.tenant_config_state`
// (T12HS06), which every publish, upgrade and health refresh reports to. No tenant database is
// opened. A tenant without a row was never reported; one with version 0 has published nothing: both
// have no configuration here.
//
// The client role may report for any tenant (docs/THREAT_MODEL.md, CF-8), so the pins of a row are
// read as unchecked text: what is no pin is left out, and nothing in a row makes a query fail.
import { ID_PATTERN, type Pin } from '@erp/config';
import type { SqlRunner } from '@erp/db';

/** Whether `value` is the pin of a template version. */
function isPin(value: unknown): value is Pin {
  const { templateId, version } = (value ?? {}) as Partial<Pin>;
  return (
    typeof templateId === 'string' &&
    ID_PATTERN.test(templateId) &&
    Number.isSafeInteger(version) &&
    Number(version) > 0
  );
}

const pinsOf = (pins: unknown): Pin[] => (Array.isArray(pins) ? pins.filter(isPin) : []);

/** The configuration a tenant published, as it was last reported; null without one. */
export async function reportedConfig(
  db: SqlRunner,
  tenantId: string,
): Promise<{ version: number; pins: Pin[] } | null> {
  const [row] = await db.query<{ version: number; pins: unknown }>(
    `select published_version as version, pins from platform.tenant_config_state
      where tenant_id = $1::uuid and published_version > 0`,
    [tenantId],
  );
  return row ? { version: Number(row.version), pins: pinsOf(row.pins) } : null;
}

export interface PinnedTenant {
  id: string;
  name: string;
  subdomain: string;
  /** The version of the template the tenant has pinned. */
  version: number;
}

/** The active tenants whose published configuration pins the template, by name. */
export async function tenantsPinning(db: SqlRunner, templateId: string): Promise<PinnedTenant[]> {
  const rows = await db.query<Omit<PinnedTenant, 'version'> & { pins: unknown }>(
    `select t.id::text as id, t.name, t.subdomain, s.pins
       from platform.tenants t
       join platform.tenant_config_state s on s.tenant_id = t.id
      where t.status = 'active' and s.published_version > 0 and s.pins @> $1::text::jsonb
      order by t.name, t.id`,
    [JSON.stringify([{ templateId }])],
  );
  return rows.flatMap(({ pins, ...tenant }) => {
    const pin = pinsOf(pins).find((p) => p.templateId === templateId);
    return pin ? [{ ...tenant, version: pin.version }] : [];
  });
}
