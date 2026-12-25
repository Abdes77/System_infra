// The isolation entry of the job `invoicing.recalc` (packages/server/src/invoicing/recalc.ts, step
// T15IS08; docs/design/part-15.md section 5, K1 case 10). The invoice types have the same ids in
// every tenant with the CRM template, so an event of tenant A that names B's invoice reaches the
// job's own look-up: it reads and writes nothing of B. `prepare` gives A's company its country pack,
// so the run on A's own draft writes amounts.
import { getTenantDb } from '@erp/db';
import { entityIn, updateEntity } from '../../src/money/entities.ts';
import { applyPack } from '../../src/packs/index.ts';
import { sql, TYPES } from '../invoicing/support.ts';
import type { TenantIds } from '../isolation-inputs/types.ts';
import type { JobInputs } from './types.ts';

async function giveSweden({ tenantId, entityId }: TenantIds): Promise<void> {
  const ctx = {
    db: getTenantDb(tenantId),
    actor: { userId: null, staffId: null, requestId: 'k1-invoicing' },
    tenant: { id: tenantId, name: 'A' },
    limits: {},
  };
  const entity = await ctx.db.read((tx) => entityIn(tx, entityId));
  if (entity === null) throw new Error('invoicing: A has no company');
  if (entity.country !== 'SE') {
    const patch = { country: 'SE' };
    await updateEntity(ctx, { id: entityId, expectedVersion: entity.version, patch });
  }
  await applyPack(ctx, { legalEntityId: entityId });
}

export const jobs: JobInputs = {
  'invoicing.recalc': {
    prepare: ({ a }) => giveSweden(a),
    events: ({ a, b, c }) =>
      [a.invoiceId, b.invoiceId, c.tenantId].flatMap((id) => [
        { topic: 'record.updated', payload: { typeId: TYPES.invoice, id, version: 1 } },
        { topic: 'record.updated', payload: { typeId: TYPES.line, id, version: 1 } },
        { topic: 'job.invoicing.recalc', payload: { typeId: TYPES.invoice, id } },
      ]),
    produced: async ({ a }) => {
      const rows = await sql(
        a.tenantId,
        'select net_total, total from tenant.rt_invoice where id = $1::uuid',
        [a.invoiceId],
      );
      if (rows[0]?.total === null) throw new Error('invoicing.recalc computed nothing for A');
      return rows;
    },
  },
};
