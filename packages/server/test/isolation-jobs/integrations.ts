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
//
// `integrations.deliver` (TINTS09) takes `integrations.event.planned { id }` and works the journal
// row of that id in the run's own tenant only. `prepare` gives A a rule on its own `http`
// connection (no adapter calls through it) and a pending row of A's record: A's event ends that
// row `failed`, `no_adapter`, without a vendor call. The same event naming B's record id or C's
// tenant id finds no row in A and does nothing. `produced` is A's journal and fails while A's row
// is still pending.
//
// The schedule `integrations.sweep` (TINTS09) runs on its queued topic with an empty payload (it
// reads none): it reads the pending rows of A's own journal and plans them again with A's events
// only. `prepare` gives A a pending row whose claim ran out long ago; the sweep plans it again and
// `integrations.deliver` ends it in A. `produced` is A's journal and fails while that row is still
// pending.
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { publishedConfig } from '../../src/workflows/principal.ts';
import type { JobCaseIds, JobInputs } from './types.ts';

const TOPIC = 'record.updated';
const PLANNED = 'integrations.event.planned';
const SWEEP_TOPIC = 'job.integrations.sweep';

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

const actor = (requestId: string) => ({ userId: null, staffId: null, requestId });

/** A sync rule of A on its shared type and its own connection; returns its id. */
async function addRule(a: JobCaseIds['a'], requestId: string): Promise<string> {
  const db = getTenantDb(a.tenantId);
  const roleId = await readerRole(a.tenantId, a.sharedTypeId);
  const id = newId();
  await commitChange(db, {
    actor: actor(requestId),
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
  return id;
}

/**
 * A pending journal row of A for its own record under `ruleId`; `stale`: claimed (and last
 * written) long ago by a run that is no more. Returns its id.
 */
async function addPendingRow(
  a: JobCaseIds['a'],
  ruleId: string,
  requestId: string,
  stale: boolean,
): Promise<string> {
  const id = newId();
  await commitChange(getTenantDb(a.tenantId), {
    actor: actor(requestId),
    action: 'integrationstest.row',
    object: { kind: 'test', id },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) =>
      tx.query(
        `insert into tenant.integration_events
           (tenant_id, id, rule_id, record_id, type_id, event, idempotency_key, state,
            locked_until, first_attempt_at, updated_at)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'updated', $6, 'pending',
                 case when $7 then now() - interval '10 minutes' end,
                 case when $7 then now() - interval '12 minutes' end,
                 case when $7 then now() - interval '12 minutes' else now() end)`,
        [tx.tenantId, id, ruleId, a.recordId, a.sharedTypeId, `k1:${id}`, stale],
      ),
    audit: () => ({}),
    events: () => [{ topic: 'integrationstest.noise', payload: {} }],
  });
  return id;
}

/** A's journal rows, read as the migrator. */
const journalOf = (tenantId: string) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const found = await c.query(
        `select id::text, rule_id::text, record_id::text, type_id::text, event, idempotency_key,
                state, error_code
           from tenant.integration_events where tenant_id = $1::uuid`,
        [tenantId],
      );
      await c.query('commit');
      return found;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });

/** The row each case of this file gave A, by job. */
const rowOf: Record<string, string> = {};

/** A's journal; throws while the row `rowOf[job]` is missing or still pending. */
async function endedJournal(a: JobCaseIds['a'], job: string) {
  const rows = await journalOf(a.tenantId);
  const own = rows.find((r) => r.id === rowOf[job]);
  if (!own || own.state === 'pending') {
    throw new Error(`integrations isolation: ${job} left A's own row pending`);
  }
  return rows;
}

export const jobs: JobInputs = {
  'integrations.plan': {
    prepare: async ({ a }) => {
      await addRule(a, 'k1-integrations-plan');
    },
    produced: async ({ a }) => {
      const rows = await journalOf(a.tenantId);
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
  'integrations.deliver': {
    prepare: async ({ a }) => {
      const ruleId = await addRule(a, 'k1-integrations-deliver');
      rowOf['integrations.deliver'] = await addPendingRow(
        a,
        ruleId,
        'k1-integrations-deliver',
        false,
      );
    },
    produced: ({ a }) => endedJournal(a, 'integrations.deliver'),
    events: ({ b, c }) => [
      { topic: PLANNED, payload: { id: rowOf['integrations.deliver'] ?? '' } },
      { topic: PLANNED, payload: { id: b.recordId } },
      { topic: PLANNED, payload: { id: b.spareRecordId } },
      { topic: PLANNED, payload: { id: c.tenantId } },
    ],
  },
  'integrations.sweep': {
    prepare: async ({ a }) => {
      const ruleId = await addRule(a, 'k1-integrations-sweep');
      rowOf['integrations.sweep'] = await addPendingRow(a, ruleId, 'k1-integrations-sweep', true);
    },
    produced: ({ a }) => endedJournal(a, 'integrations.sweep'),
    events: ({ b, c }) => [
      { topic: SWEEP_TOPIC, payload: {} },
      { topic: SWEEP_TOPIC, payload: { tenantId: b.tenantId } },
      { topic: SWEEP_TOPIC, payload: { tenantId: c.tenantId } },
    ],
  },
};
