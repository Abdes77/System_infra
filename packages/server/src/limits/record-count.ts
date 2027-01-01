// The live records of a company at this moment, for a small limit on them (docs/design/part-42.md 4.4;
// TOF1S07b). Every place that asks the quota `records.count` passes `liveRecordsOf` as
// `QuotaContext.count`; `quotaRefusal` calls it only where the limit refuses and is small, and never
// counts further than the limit plus one. It is the number the nightly measure counts
// (`usage-sweep.ts`): the live records of the types the published configuration has. This file
// imports nothing of `billing/`: the portal may load it.
import { ConfigConflictError, effectiveConfig, toSchemaView } from '@erp/config';
import { type LoadedConfig, loadConfigInput } from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { countLiveUpTo, type SchemaView } from '@erp/records';

/** The record types of a loaded configuration, worked out once per loaded object. */
const schemas = new WeakMap<LoadedConfig, SchemaView>();

/** The record types of the company's published configuration; none when it has none. */
async function publishedTypes(tenantId: string): Promise<SchemaView> {
  let loaded: LoadedConfig;
  try {
    loaded = await loadConfigInput(tenantId);
  } catch (error) {
    if (error instanceof ConfigConflictError && error.reason === 'not_provisioned') {
      return { types: [] };
    }
    throw error;
  }
  const known = schemas.get(loaded);
  if (known) return known;
  const schema = toSchemaView(effectiveConfig(loaded));
  schemas.set(loaded, schema);
  return schema;
}

/** The company's live records now, counted no further than `atMost`; a count that fails throws. */
export const liveRecordsOf =
  (tenantId: string) =>
  async (atMost: number): Promise<number> =>
    countLiveUpTo({ db: getTenantDb(tenantId), schema: await publishedTypes(tenantId) }, atMost);
