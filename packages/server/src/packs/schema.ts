// The tenant's published record types inside an applier's transaction. `publishedSchema` of
// `../binding/by-keys.ts` opens a transaction of its own, so an applier that called it would hold
// the tenant's entity lock while it asks the pool for a second connection: with enough calls
// waiting for that lock, they hold the whole pool, the applier never gets its connection, and
// every one of them ends on the transaction limit, other tenants of the process waiting with them.
import { effectiveConfig } from '@erp/config';
import { getPublished, toSchemaView } from '@erp/config/server';
import { platformApi, type TenantReadTx } from '@erp/db';
import type { SchemaView } from '@erp/records';

/** The record types of the published configuration, read through `tx`; none when there is none. */
export async function publishedSchemaIn(tx: TenantReadTx): Promise<SchemaView> {
  const published = await getPublished({ tenantId: tx.tenantId, read: (fn) => fn(tx) });
  if (!published) return { types: [] };
  const layers = await Promise.all(
    published.pins.map(async ({ templateId, version }) => {
      const found = await platformApi().template_version(templateId, version);
      if (!found) throw new Error(`template version ${templateId}@${version} is missing`);
      return { templateId: found.templateId, version: found.version, doc: found.doc };
    }),
  );
  return toSchemaView(effectiveConfig({ layers, doc: published.doc }));
}
