// The isolation entry of `automations.results` (TSI1S07; README.md of this folder). It runs from its
// schedule or the fleet tick without an event, or on its own topic with the place where the run
// before it stopped; here the events of A also name B and C, which the job does not read. A, B and C
// hold a due unit with the same key, unit and number. The run finishes A's (`produced`) and sends
// A's totals; B's and C's rows are part of their fingerprints, and no totals of theirs appear.
import { withConn } from '@erp/db/testing';
import { automationHooks } from '../../src/automations/index.ts';
import { KNOWLEDGE_EXTRACT } from '../../src/knowledge/automation.ts';
import { asTableOwner } from '../isolation/world.ts';
import type { JobInputs } from './types.ts';

const TOPIC = 'job.automations.results';
const { key } = KNOWLEDGE_EXTRACT;
const UNIT = 'k1results';

/** The totals the run sent; a stand-in takes them, because the key is shared by every test. */
const sent: unknown[][] = [];

const plant = (tenantId: string) =>
  asTableOwner(
    tenantId,
    `insert into tenant.automation_units (tenant_id, key, unit, number, runs, began_at)
     values ($1::uuid, $2, $3, 1, 1, now() - interval '400 hours') on conflict do nothing`,
    [tenantId, key, UNIT],
  );

/** Grants the job's feature to all three, so that only the job itself keeps to A. */
const grant = (tenantIds: string[]) =>
  withConn('migrator', 'platform', async (c) => {
    await c.query(
      `insert into platform.features (key) values ('automations.trials') on conflict do nothing`,
    );
    for (const tenantId of tenantIds) {
      await c.query(
        `insert into platform.tenant_overrides (tenant_id, features)
         values ($1::uuid, '{"automations.trials": true}')
         on conflict (tenant_id) do update
           set features = platform.tenant_overrides.features || excluded.features`,
        [tenantId],
      );
    }
  });

export const jobs: JobInputs = {
  'automations.results': {
    setup: async ({ a, b, c }) => {
      sent.splice(0);
      await grant([a.tenantId, b.tenantId, c.tenantId]);
      await plant(b.tenantId);
      await plant(c.tenantId);
      automationHooks.platform = {
        automation_state: async () => null,
        automation_content: async () => null,
        automation_totals_put: async (...args) => {
          sent.push(args);
          return true;
        },
      };
    },
    prepare: async ({ a }) => {
      await plant(a.tenantId);
    },
    events: ({ b, c }) => [
      { topic: TOPIC, payload: {} },
      { topic: TOPIC, payload: { tenantId: b.tenantId, key, day: null } },
      { topic: TOPIC, payload: { tenantId: c.tenantId, unit: UNIT } },
    ],
    produced: async ({ a }) => {
      automationHooks.platform = null;
      const [unit] = await asTableOwner(
        a.tenantId,
        `select figures -> 'kept_facts' is not null as done from tenant.automation_units
          where tenant_id = $1::uuid and key = $2 and unit = $3`,
        [a.tenantId, key, UNIT],
      );
      // The control: A's unit is finished, and totals were sent.
      if (unit?.done !== true) throw new Error('automations.results did not finish the unit of A');
      if (sent.length === 0) throw new Error('automations.results sent no totals of A');
      if (sent.some(([tenantId]) => tenantId !== a.tenantId)) {
        throw new Error('automations.results sent totals of another tenant');
      }
      return sent;
    },
  },
};
