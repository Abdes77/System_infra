// The isolation entry of `integrations.plan` (packages/server/test/isolation-jobs/README.md;
// TINTS08, docs/design/part-37.md section 3). The job takes `record.*` events and reads the
// record they name in the run's own tenant only, as the rule's role, through A's record store.
// `prepare` gives A one active sync rule on its shared type (A's own connection, A's role that
// reads the type), so A's `record.updated` of its own record plans one row in A. The same event
// naming B's record (with B's version), A's type with B's record id, or C's tenant id finds no
// record in A, plans nothing and changes nothing of B or C. The job writes only rows of A's
// `tenant.integration_events` and A's outbox; `produced` is A's journal (it must name nothing of
// B or C), and it fails when A's own event planned no row, so the case proves the job ran with
// an effect.
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { publishedConfig } from '../../src/workflows/principal.ts';
import type { JobInputs } from './types.ts';

const TOPIC = 'record.updated';

/** The role of A's published configuration that reads the shared type (the world's `x_admin`). */
async function readerRole(tenantId: string, typeId: string): Promise<string> {
  const published = await publishedConfig(tenantId);
  const role = published?.effective.objects.find((o) => {
    if (o.kind !== 'role') return false;
    const rules = (o.body as { rules?: Record<string, unknown> }).rules ?? {};
    return Object.hasOwn(rules, typeId);
  });
  if (!role) throw new Error('integrations isolation: no role of A reads the shared type');
  return role.id;
}

export const jobs: JobInputs = {
  'integrations.plan': {
    prepare: async ({ a }) => {
      const db = getTenantDb(a.tenantId);
      const roleId = await readerRole(a.tenantId, a.sharedTypeId);
      const id = newId();
      await commitChange(db, {
        actor: { userId: null, staffId: null, requestId: 'k1-integrations-plan' },
        action: 'integrationstest.rule',
        object: { kind: 'test', id },
        authorize: async () => {},
        validate: async () => {},
        apply: (tx) =>
          tx.query(
            `insert into tenant.integration_sync_rules
               (tenant_id, id, name, connection_id, object, type_id, events, role_id, mapping)
             values ($1::uuid, $2::uuid, 'K1 rule', $3::uuid, 'contact', $4::uuid,
                     array['created', 'updated'], $5::uuid, $6::jsonb)`,
            [
              tx.tenantId,
              id,
              a.connectionId,
              a.sharedTypeId,
              roleId,
              JSON.stringify([{ source: a.nameFieldId, target: 'name' }]),
            ],
          ),
        audit: () => ({}),
        events: () => [{ topic: 'integrationstest.noise', payload: {} }],
      });
    },
    produced: async ({ a }) => {
      const rows = await withConn('migrator', 'tenant', async (c) => {
        await c.query('begin');
        try {
          await c.query(`select set_config('app.tenant_id', $1, true)`, [a.tenantId]);
          const found = await c.query(
            `select rule_id::text, record_id::text, type_id::text, event, idempotency_key, state
               from tenant.integration_events where tenant_id = $1::uuid`,
            [a.tenantId],
          );
          await c.query('commit');
          return found;
        } catch (error) {
          await c.query('rollback');
          throw error;
        }
      });
      if (!rows.some((r) => r.record_id === a.recordId)) {
        throw new Error("integrations isolation: A's own event planned no row");
      }
      return rows;
    },
    events: ({ a, b, c }) => [
      {
        topic: TOPIC,
        payload: { typeId: a.sharedTypeId, id: a.recordId, version: a.recordVersion },
      },
      {
        topic: TOPIC,
        payload: { typeId: b.sharedTypeId, id: b.recordId, version: b.recordVersion },
      },
      {
        topic: TOPIC,
        payload: { typeId: a.sharedTypeId, id: b.spareRecordId, version: 1 },
      },
      { topic: TOPIC, payload: { typeId: c.tenantId, id: c.ownerId, version: 1 } },
    ],
  },
};
