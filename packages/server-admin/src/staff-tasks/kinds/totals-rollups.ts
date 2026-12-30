// The staff tasks `totalsRollups.*` (track T12H; docs/design/part-32.md 4.3, "Staff"): they open the
// tenant's database and read the record types of its published configuration; what is read and changed
// with them is in `../../procedures/totals-rollups.ts`, the one staff file that may use the maintenance
// code of stored totals. The answers hold ids, keys, counts, states and times, never a value of a record.
import { toSchemaView } from '@erp/config';
import { getTenantDb } from '@erp/db';
import { publishedConfigOf } from '@erp/server';
import {
  createTotals,
  type Requested,
  readTotals,
  renewTotals,
  switchTotals,
} from '../../procedures/totals-rollups.ts';
import { contractErrors as errors } from '../errors.ts';
import { registerStaffTaskKind, type StaffTaskContext, type StaffTaskKind } from '../kinds.ts';
import { knownTenant, loggedTenant } from './tenant.ts';

interface OfTenant {
  tenantId: string;
}
interface OfRollup extends OfTenant {
  rollupId: string;
}

/** The database of the task's tenant, and its published record types; none before one exists. */
async function opened(context: StaffTaskContext) {
  const tenantId = loggedTenant(context);
  const schema = toSchemaView(await publishedConfigOf(tenantId));
  return { db: getTenantDb(tenantId), schema };
}

/** What the three changes share. Each may wait 5 seconds for the tenant's lock on its stored totals. */
const CHANGE = {
  permission: 'totals.manage',
  access: 'totals_write',
  mode: 'write',
  takesMs: 10_000,
  tenantOf: knownTenant,
} as const satisfies Partial<StaffTaskKind<OfTenant>>;

registerStaffTaskKind<OfTenant, Awaited<ReturnType<typeof readTotals>>>({
  name: 'totalsRollups.tenant',
  permission: 'tenants.read',
  access: 'totals_read',
  mode: 'read',
  tenantOf: knownTenant,
  async run(_input, context) {
    const { db, schema } = await opened(context);
    return { output: await readTotals(db, schema, errors) };
  },
});

registerStaffTaskKind<OfTenant & Requested, { id: string }>({
  name: 'totalsRollups.create',
  ...CHANGE,
  async run(input, context) {
    const { db, schema } = await opened(context);
    const made = await createTotals(context, db, schema, input, errors);
    return { output: { id: made.rollupId }, audit: { detail: made } };
  },
});

registerStaffTaskKind<OfRollup, { id: string }>({
  name: 'totalsRollups.rebuild',
  ...CHANGE,
  async run({ rollupId }, context) {
    const { db, schema } = await opened(context);
    const made = await renewTotals(context, db, schema, rollupId, errors);
    return { output: { id: made.newRollupId }, audit: { detail: made } };
  },
});

registerStaffTaskKind<OfRollup & { enabled: boolean }, { ok: true }>({
  name: 'totalsRollups.setEnabled',
  ...CHANGE,
  async run(input, context) {
    const { db, schema } = await opened(context);
    const detail = await switchTotals(context, db, schema, input, errors);
    return { output: { ok: true }, audit: { detail } };
  },
});
