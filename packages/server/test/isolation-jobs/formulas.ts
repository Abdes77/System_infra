// Isolation entries of the formula jobs (packages/server/src/jobs/formula-reconcile.ts and
// formula-recalc.ts, step T07DS08; see README.md and docs/design/part-07.md section 5, T07D
// case 6).
//
// Both `prepare`s give tenant A a stored formula through its own configuration: a published
// `save` field on A's shared type (`LEN(x_name)`, so A's records get a value) and its row of
// `tenant.computed_fields` in state `filling` with the hash of the formula A now publishes. The
// publish writes A's own `config.published`, so a real reconcile and a real recalculation run for
// A in each case.
//
// `formula.reconcile` takes `config.published { version, source }` of tenant A: here A's version,
// and the same event naming B's version (B has versions A does not have) and C's tenant id. The
// job reads no id of the event: it compares A's published schema with A's own rows only.
//
// `formula.recalc` is queued by the reconcile as `job.formula.recalc { typeId }`: here A's shared
// type (a real slice), A's own type (no formula), and the same naming B's own type and C's tenant
// id. The shared type has the same id in B, but the slice reads the rows and records of the tenant
// it runs for only, so B's records of that type and B's rows stay as they are; a type id A does
// not have ends the run with nothing written.
import { applyDraftOps, getDraft, publish } from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { formulaHash, plansOf } from '@erp/records/formula/server';
import { defaultSchemaOf } from '../../src/usage-sweep.ts';
import type { TenantIds } from '../isolation-inputs/types.ts';
import type { JobInputs } from './types.ts';

/** Plain SQL as the migrator with tenant `tenantId` set; committed. */
function asMigrator(tenantId: string, text: string, params: unknown[] = []) {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const rows = await c.query(text, params);
      await c.query('commit');
      return rows;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

/**
 * Publishes in A a `save` field `key` on A's shared type computing `formula` (added, or its
 * formula changed when the field exists), then writes the field's row `filling` with the hash of
 * the published formula.
 */
async function giveFormula(a: TenantIds, key: string, formula: string): Promise<void> {
  const db = getTenantDb(a.tenantId);
  const actor = { userId: null, staffId: null, requestId: `k1-${key}` };
  const draft = await getDraft(db);
  if (!draft) throw new Error(`${key}: A has no draft`);
  const existing = draft.doc.objects.find((o) => o.kind === 'field' && o.key === key);
  const body = {
    typeId: a.sharedTypeId,
    type: 'number',
    name: { en: key },
    order: 90,
    computed: { formula },
  };
  const op = existing
    ? { op: 'update' as const, id: existing.id, body: { ...existing.body, computed: { formula } } }
    : { op: 'add' as const, object: { id: newId(), kind: 'field' as const, key, body } };
  const after = await applyDraftOps(db, actor, { expectedRev: draft.rev, ops: [op as never] });
  await publish(db, actor, { baseVersion: after.baseVersion, expectedRev: after.rev });
  const schema = await defaultSchemaOf(a.tenantId);
  const type = schema.types.find((t) => t.id === a.sharedTypeId);
  const field = type?.fields.find((f) => f.key === key);
  const hash = field ? formulaHash(plansOf(schema), field.id) : undefined;
  if (!field || !hash) throw new Error(`${key}: the published formula of A does not plan`);
  await asMigrator(
    a.tenantId,
    `insert into tenant.computed_fields (tenant_id, field_id, type_id, formula_hash, state)
     values ($1::uuid, $2::uuid, $3::uuid, $4, 'filling')
     on conflict (tenant_id, field_id) do update
       set formula_hash = excluded.formula_hash, state = 'filling', cursor = null, done = 0,
           total = null, error = null, finished_at = null`,
    [a.tenantId, field.id, a.sharedTypeId, hash],
  );
}

export const jobs: JobInputs = {
  'formula.reconcile': {
    prepare: ({ a }) => giveFormula(a, 'x_k1_len', 'LEN(x_name)'),
    events: ({ a, b, c }) => [
      { topic: 'config.published', payload: { version: a.version, source: 'publish' } },
      { topic: 'config.published', payload: { version: b.latestVersion, source: 'publish' } },
      { topic: 'config.published', payload: { version: 1, source: c.tenantId } },
    ],
  },
  'formula.recalc': {
    prepare: ({ a }) => giveFormula(a, 'x_k1_len2', 'LEN(x_name) * 2'),
    events: ({ a, b, c }) => [
      { topic: 'job.formula.recalc', payload: { typeId: a.sharedTypeId } },
      { topic: 'job.formula.recalc', payload: { typeId: a.typeId } },
      { topic: 'job.formula.recalc', payload: { typeId: b.typeId } },
      { topic: 'job.formula.recalc', payload: { typeId: c.tenantId } },
    ],
  },
};
