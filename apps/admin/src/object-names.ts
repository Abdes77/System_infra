// The names of objects of a customer's configuration, for a page that holds their ids: a refused rollback,
// the notices of an upgrade, the report of a restore. Each asking leaves a row in the customer's own audit
// log, so a page asks for the ids it shows and only when the reader may edit the configuration.
import { api } from './api';

export type ObjectNames = Awaited<ReturnType<typeof api.tenants.objectNames>>['names'];

/** As many ids as one call takes. */
const PER_CALL = 500;

/** The names of `ids` by id; one that names nothing there is left out. Nothing is asked without ids. */
export async function readObjectNames(
  tenantId: string,
  ids: readonly string[],
): Promise<ObjectNames> {
  const wanted = [...new Set(ids)];
  const names: ObjectNames = {};
  for (let at = 0; at < wanted.length; at += PER_CALL) {
    const part = wanted.slice(at, at + PER_CALL);
    Object.assign(names, (await api.tenants.objectNames({ tenantId, ids: part })).names);
  }
  return names;
}
