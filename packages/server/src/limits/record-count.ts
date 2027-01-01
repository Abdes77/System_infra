// The live records of a company at this moment, for a small limit on them (docs/design/part-42.md 4.4;
// TOF1S07b). Every place that asks the quota `records.count` passes `liveRecordsOf` as
// `QuotaContext.count`; `quotaRefusal` calls it only where the limit refuses and is small, and never
// counts further than the limit plus one. It is the number the nightly measure counts
// (`usage-sweep.ts`): the live records of the types the published configuration has. This file
// imports nothing of `billing/`: the portal may load it.
import { ConfigConflictError, effectiveConfig, toSchemaView } from '@erp/config';
import { type LoadedConfig, loadConfigInput, publishedVersionIn } from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { countLiveUpTo, type SchemaView } from '@erp/records';

/** The record types of a company's published configuration, and the version they are of. */
interface Published {
  version: number;
  schema: SchemaView;
}

/** The last ones read, by company; answered only for the version that is published now. */
const kept = new Map<string, Published>();
const KEPT_MAX = 1_000;

/** Reads the published record types and keeps them; null for a company without a configuration. */
async function readPublished(tenantId: string): Promise<Published | null> {
  let loaded: LoadedConfig;
  try {
    loaded = await loadConfigInput(tenantId);
  } catch (error) {
    if (error instanceof ConfigConflictError && error.reason === 'not_provisioned') return null;
    throw error;
  }
  const found = { version: loaded.version, schema: toSchemaView(effectiveConfig(loaded)) };
  kept.delete(tenantId);
  kept.set(tenantId, found);
  for (const oldest of kept.keys()) {
    if (kept.size <= KEPT_MAX) break;
    kept.delete(oldest);
  }
  return found;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Whether a command of this id was carried out in the company (`tenant.command_log`). A create that
 * is sent again with it writes nothing: the store answers what it made, or refuses the id
 * (records.md §6.14). Anything that is no id of a command was not.
 */
export async function commandRan(tenantId: string, commandId: unknown): Promise<boolean> {
  if (typeof commandId !== 'string' || !UUID.test(commandId)) return false;
  const rows = await getTenantDb(tenantId).read((tx) =>
    tx.query(
      `select 1 from tenant.command_log
        where tenant_id = $1::uuid and command_id = $2::uuid limit 1`,
      [tx.tenantId, commandId],
    ),
  );
  return rows.length > 0;
}

/**
 * The company's live records now, counted no further than `atMost`; a count that fails throws. The
 * published version and the number are read in one transaction; a configuration this process has not
 * read yet is read first.
 */
export const liveRecordsOf =
  (tenantId: string) =>
  async (atMost: number): Promise<number> => {
    const db = getTenantDb(tenantId);
    const known = kept.get(tenantId);
    if (known) {
      const live = await db.read(async (tx) =>
        (await publishedVersionIn(tx)) === known.version
          ? countLiveUpTo(tx, known.schema, atMost)
          : null,
      );
      if (live !== null) return live;
    }
    const found = await readPublished(tenantId);
    return found ? db.read((tx) => countLiveUpTo(tx, found.schema, atMost)) : 0;
  };
