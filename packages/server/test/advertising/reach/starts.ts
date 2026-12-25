// Helpers of the tests that start runs from events: small tenants of their own (a published role
// and workflows, no template and no people), the tenant's state through the seams of the engine's
// jobs, an event written as a sender would, and what the engine wrote for a tenant.
import type { ConfigObject, Pin } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { type BillingStageName, commitChange, getTenantDb, type Json, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { inTenant } from '../../../../db/test/contract/support.ts';
import { type RuntimeReader, runtimeReader } from '../../../src/middleware/tenant-state.ts';
import { addUsage } from '../../../src/workflows/usage.ts';
import { CASE_ROLE_ID } from './cases.ts';

export const CORE = 'workflows.core';
export const EVENTS = 'advertising.workflows';

export type Row = Record<string, unknown>;
export const seedActor = { userId: null, staffId: null, requestId: 'event-starts-seed' };
const nothing = async () => {};

// ---------- the tenant's state ----------

export interface StatePatch {
  features?: string[];
  stage?: BillingStageName;
  limits?: Record<string, number>;
}
const patches = new Map<string, StatePatch>();

/** From now on the readers of `patchedRuntime` see the tenant's state with `patch` applied. */
export const setState = (tenantId: string, patch: StatePatch): void => {
  patches.set(tenantId, patch);
};

/** The reader for the seams: the product's own, with the patch of the tenant put over it. */
export function patchedRuntime(): RuntimeReader {
  const real = runtimeReader();
  return {
    async get(id) {
      const state = await real.get(id);
      const patch = patches.get(id);
      if (!state || !patch) return state;
      return {
        ...state,
        features: patch.features ?? state.features,
        limits: { ...state.limits, ...patch.limits },
        billing: { ...state.billing, stage: patch.stage ?? state.billing.stage },
      };
    },
  };
}

// ---------- small tenants ----------

/** What a workflow waits for. */
export interface Waits {
  topic: string;
  where?: Record<string, string[]> | undefined;
  enabled?: boolean;
}

/** A workflow on an event that runs as the role of the cases; one harmless step unless given. */
export function eventWorkflow(id: string, waits: Waits, steps?: Row[]): ConfigObject {
  const all = steps ?? [{ id: newId(), type: 'condition', when: { formula: '1 = 1' } }];
  return {
    id,
    kind: 'workflow',
    key: `x_w_${id.replaceAll('-', '').slice(-12)}`,
    rev: 1,
    body: {
      name: { en: 'On an event' },
      enabled: waits.enabled ?? true,
      trigger: {
        kind: 'event',
        topic: waits.topic,
        ...(waits.where ? { where: waits.where } : {}),
      },
      runAs: { kind: 'role', roleId: CASE_ROLE_ID },
      start: all[0]?.id,
      steps: all,
    },
  } as ConfigObject;
}

/** The role the workflows of `eventWorkflow` run as; it may do nothing. */
export const caseRole = {
  id: CASE_ROLE_ID,
  kind: 'role',
  key: 'x_case',
  rev: 1,
  body: { name: { en: 'Case' }, grants: {}, rules: {} },
} as ConfigObject;

/**
 * Publishes the role and `workflows` as the tenant's whole configuration, after `version`; `pins`
 * lays it over published templates.
 */
export async function publishWorkflows(
  tenantId: string,
  workflows: ConfigObject[],
  version: number | null,
  pins: Pin[] = [],
): Promise<void> {
  await commitVersion(getTenantDb(tenantId), seedActor, {
    source: version === null ? 'provision' : 'upgrade',
    expectedVersion: version,
    pins,
    doc: { schemaVersion: 1, objects: [caseRole, ...workflows] },
  });
}

let plan: Promise<string> | undefined;
/** A plan of this file with `core` only: every job runs, and no workflow key is on. */
const planOf = (): Promise<string> => {
  plan ??= (async () => {
    const key = `eventstarts${newId().replaceAll('-', '').slice(-12)}`;
    await withConn('migrator', 'platform', async (c) => {
      await c.query('insert into platform.plans (key, name) values ($1, $1)', [key]);
      await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
      await c.query(
        `insert into platform.plan_features (plan_key, feature_key) values ($1, 'core')`,
        [key],
      );
    });
    return key;
  })();
  return plan;
};
const made: string[] = [];

/** A new tenant with `workflows` published; both keys are on unless `patch` says otherwise. */
export async function smallTenant(
  workflows: ConfigObject[],
  patch: StatePatch = {},
): Promise<string> {
  const { tenantId } = await createTestTenant({ planKey: await planOf() });
  made.push(tenantId);
  await publishWorkflows(tenantId, workflows, null);
  setState(tenantId, { features: [CORE, EVENTS], ...patch });
  return tenantId;
}

/**
 * Deletes the tenants `smallTenant` made with every row of theirs, and their plan: a tenant left
 * behind is work for the suite's own clean-up, which every test file of a run shares.
 */
export async function dropSmallTenants(): Promise<void> {
  const ids = made.splice(0);
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
  });
  for (const tenantId of ids) await purgeTenant(tenantId);
  const planKey = await plan;
  plan = undefined;
  await withConn('migrator', 'platform', async (c) => {
    for (const table of ['usage_daily', 'tenant_domains']) {
      await c.query(`delete from platform.${table} where tenant_id = any($1::uuid[])`, [ids]);
    }
    await c.query('delete from platform.tenants where id = any($1::uuid[])', [ids]);
    await c.query('delete from platform.plan_features where plan_key = $1', [planKey ?? null]);
    await c.query('delete from platform.plans where key = $1', [planKey ?? null]);
  });
}

/** Counts `runs` runs of this month, as if they had been started before. */
export async function useRuns(tenantId: string, runs: number): Promise<void> {
  await commitChange(getTenantDb(tenantId), {
    actor: seedActor,
    action: 'test.usage',
    object: { kind: 'test', id: newId() },
    authorize: nothing,
    validate: nothing,
    apply: (tx) => addUsage(tx, { runs }),
    audit: () => ({}),
    events: () => [{ topic: 'test.usage', payload: {} }],
  });
}

// ---------- events ----------

/** Writes the event in the tenant, as a sender does with its change; resolves to its id. */
export function writeEventOf(tenantId: string, topic: string, payload: Json): Promise<string> {
  return commitChange(getTenantDb(tenantId), {
    actor: seedActor,
    action: 'test.event',
    object: { kind: 'test', id: newId() },
    authorize: nothing,
    validate: nothing,
    apply: (tx) => writeEvent(tx, { topic, payload }),
    audit: () => ({}),
    events: () => [{ topic: 'test.noise', payload: {} }],
  });
}

/** A second pointer to the event, as an event delivered twice has. */
export const pointAgain = (tenantId: string, id: string, topic: string): Promise<unknown> =>
  withConn('dispatch', 'tenant', (c) =>
    c.query('insert into jobs.due (tenant_id, outbox_id, topic) values ($1::uuid, $2::uuid, $3)', [
      tenantId,
      id,
      topic,
    ]),
  );

// ---------- what the engine wrote ----------

const TABLES = {
  runs: ['workflow_runs'],
  steps: ['workflow_step_runs'],
  definitions: ['workflow_definitions'],
  usage: ['workflow_usage'],
  audit: ['audit_log', 'audit_log_v2'],
  outbox: ['outbox', 'outbox_v2'],
} as const;
export type Written = Record<keyof typeof TABLES, Row[]>;

/** Every row the tenant has in the tables a start can write. */
export function written(tenantId: string): Promise<Written> {
  return inTenant('migrator', 'tenant', tenantId, async (conn) => {
    const out = {} as Written;
    for (const [name, tables] of Object.entries(TABLES)) {
      const rows: Row[] = [];
      for (const table of tables) {
        const found = await conn.query<{ row: Row }>(
          `select to_jsonb(t) as row from tenant.${table} t
            where t.tenant_id = $1::uuid order by to_jsonb(t)->>'id'`,
          [tenantId],
        );
        rows.push(...found.map((r) => r.row));
      }
      out[name as keyof Written] = rows;
    }
    return out;
  });
}

/** The rows of `after` that `before` does not have (by id), without the usage. */
export function added(before: Written, after: Written): Omit<Written, 'usage'> {
  const more = (name: keyof Written, key: string) => {
    const known = new Set(before[name].map((r) => r[key]));
    return after[name].filter((r) => !known.has(r[key]));
  };
  return {
    runs: more('runs', 'id'),
    steps: more('steps', 'id'),
    definitions: more('definitions', 'hash'),
    audit: more('audit', 'id'),
    outbox: more('outbox', 'id'),
  };
}

/** The audit rows of the event job among `rows`. */
export const startRows = (rows: Row[]): Row[] =>
  rows.filter((r) => r.action === 'workflow.run.start' && r.object_kind === 'event');
