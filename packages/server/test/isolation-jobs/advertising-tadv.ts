// The isolation entry of `workflows.event-trigger` (packages/server/test/isolation-jobs/README.md;
// docs/design/part-41.md, Q41.2005, Q41.2031): the job takes the events of the list
// `WORKFLOW_EVENTS`, here of advertising. A, B and C each hold a published workflow that waits for
// the same two topics' events, with every key on, so an event read in the wrong tenant would start
// a run there. The job looks up no id of the payload: it reads its own tenant's published workflows
// and writes runs, an audit row and events of its own tenant. A's own event starts A's run (the
// control); the same events naming B's and C's ids start runs of A only, whose inputs hold what the
// event said, and nothing starts or changes in B or C. `produced` is what the job itself wrote
// beside the runs (its audit rows and its events): ids of A's workflow and runs, no id of a payload.
import { commitVersion, getPublished } from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { inTenant } from '../../../db/test/contract/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import type { JobInputs } from './types.ts';

const NEAR = 'advertising.limit.near';
const LEAD = 'advertising.lead.received';
const actor = { userId: null, staffId: null, requestId: 'isolation-event-trigger' };

/** Publishes one workflow per topic and the role they run as, beside what the tenant has. */
async function waitFor(tenantId: string, topics: string[]): Promise<void> {
  const db = getTenantDb(tenantId);
  const now = await getPublished(db);
  const roleId = newId();
  const workflows = topics.map((topic) => {
    const [id, step] = [newId(), newId()];
    return {
      id,
      kind: 'workflow',
      key: `x_k1_event_${id.replaceAll('-', '').slice(-12)}`,
      rev: 1,
      body: {
        name: { en: 'On an event' },
        enabled: true,
        trigger: { kind: 'event', topic },
        runAs: { kind: 'role', roleId },
        start: step,
        steps: [{ id: step, type: 'condition', when: { formula: '1 = 1' } }],
      },
    };
  });
  const role = {
    id: roleId,
    kind: 'role',
    key: 'x_k1_event_role',
    rev: 1,
    body: { name: { en: 'Events' }, grants: {}, rules: {} },
  };
  await commitVersion(db, actor, {
    source: now ? 'upgrade' : 'provision',
    expectedVersion: now?.version ?? null,
    pins: now?.pins ?? [],
    doc: {
      ...(now?.doc ?? { schemaVersion: 1 }),
      objects: [...(now?.doc.objects ?? []), role, ...workflows],
    } as never,
  });
  await overrideFeatures(tenantId, { 'workflows.core': true, 'advertising.workflows': true });
}

const rowsOf = (tenantId: string, sql: string) =>
  inTenant('migrator', 'tenant', tenantId, (c) => c.query(sql, [tenantId]));

export const jobs: JobInputs = {
  'workflows.event-trigger': {
    // B and C wait for the events too, before their rows are read.
    setup: async ({ a, b, c }) => {
      for (const { tenantId } of [a, b, c]) await waitFor(tenantId, [NEAR, LEAD]);
    },
    events: ({ a, b, c }) => [
      { topic: NEAR, payload: { accountId: a.recordId } },
      { topic: NEAR, payload: { accountId: b.recordId, tenantId: b.tenantId } },
      { topic: NEAR, payload: { accountId: c.tenantId, tenantId: c.tenantId } },
      {
        topic: LEAD,
        payload: {
          receiptId: b.workflowId,
          accountId: b.runId,
          platform: b.tenantId,
          typeId: b.sharedTypeId,
          recordId: b.recordId,
        },
      },
    ],
    produced: async ({ a }) => {
      const runs = await rowsOf(
        a.tenantId,
        `select 1 from tenant.workflow_runs where tenant_id = $1::uuid and trigger_kind = 'event'`,
      );
      // The control: without A's four runs the case would prove nothing.
      if (runs.length !== 4) throw new Error(`the events of A started ${runs.length} runs, not 4`);
      const audits: unknown[] = [];
      for (const table of ['audit_log', 'audit_log_v2']) {
        audits.push(
          ...(await rowsOf(
            a.tenantId,
            `select object_id, detail from tenant.${table} where tenant_id = $1::uuid
                and action = 'workflow.run.start' and object_kind = 'event'`,
          )),
        );
      }
      if (audits.length !== 4) throw new Error(`the job wrote ${audits.length} audit rows, not 4`);
      const events: unknown[] = [];
      for (const table of ['outbox', 'outbox_v2']) {
        events.push(
          ...(await rowsOf(
            a.tenantId,
            `select topic, payload from tenant.${table} where tenant_id = $1::uuid
                and topic in ('workflow.run.start', 'workflow.run.skip')`,
          )),
        );
      }
      return { audits, events };
    },
  },
};
