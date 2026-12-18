// The planning job `integrations.plan` (TINTS08; docs/design/part-37.md section 3; autobuild/
// SPEC.md Q37.74). A record saved through the API writes `record.created` or `record.updated`;
// the job gives each active rule of the record's type and event whose connector feature is on and
// whose role reads the record with its conditions held exactly one `pending` journal row (key
// `<event id>:<rule id>`) and one `integrations.event.planned { id }`, in one commit that always
// names `integrations.plan.done`. The same event delivered twice plans nothing new; `deleted`,
// other topics and other payloads plan nothing; a rule that is inactive, of another event, whose
// vendor feature is off, whose role is gone or whose condition names a hidden field plans nothing
// while the others go on. No record value is in a row, an event or the audit row.
import type { ConfigObject } from '@erp/config';
import { type Actor, commitChange, type Json, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { closeJobsHarness, type RanJob, runJobsUntilIdle } from '@erp/jobs/testing';
import type { Expr } from '@erp/records/expr';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import { INTEGRATIONS_PLAN_JOB, integrationJobHooks } from '../../src/integrations/jobs.ts';
import {
  PLAN_ACTION,
  PLAN_DONE_TOPIC,
  PLANNED_TOPIC,
  planKeyOf,
  planRecordEvent,
} from '../../src/integrations/plan.ts';
import { activeRulesFor, readRule } from '../../src/integrations/rules.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { testApp } from '../../src/testing.ts';
import {
  AMOUNT,
  answer,
  crmWorkspace,
  DEAL,
  NAME,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { addConnection, HUBSPOT_FAKE_PORTAL } from './fake-vendors.ts';

const SYNC_ROLE = '0190f300-0000-7000-8000-00000000f811';
const MARK = 'Plan-secret-value-7c1e';

const expr = (root: Expr['root']): Expr => ({ v: 1, root });

const syncRole = {
  id: SYNC_ROLE,
  kind: 'role',
  key: 'x_sync_planner',
  rev: 1,
  body: {
    name: { en: 'Sync planner' },
    grants: {},
    rules: {
      [DEAL]: {
        read: {
          allow: true,
          when: expr({ op: 'startsWith', left: { field: NAME }, right: { value: 'Sync' } }),
        },
        fields: { [AMOUNT]: 'hidden' },
      },
    },
  },
} as ConfigObject;

const actor: Actor = { userId: null, staffId: null, requestId: 'integrations-plan-test' };
const app = testApp();
let ws: Workspace;
let hubspot: string;
let housecall: string;

interface Row {
  id: string;
  version: number;
}

/** Runs `text` in the tenant as the migrator, which reads every tenant table. */
const asMigrator = <T>(text: string, params: unknown[] = []): Promise<T[]> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      const rows = (await c.query(text, params)) as T[];
      await c.query('commit');
      return rows;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });

/** Sets the tenant's own feature overrides: true grants a key, false takes it away. */
const setFeatures = (features: Record<string, boolean>) =>
  withConn('migrator', 'platform', async (c) => {
    for (const key of Object.keys(features)) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
    }
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1::uuid, $2::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || excluded.features`,
      [ws.tenantId, JSON.stringify(features)],
    );
  });

interface NewRule {
  connectionId?: string;
  events?: string[];
  roleId?: string;
  conditions?: Expr | null;
  active?: boolean;
}

/** A sync rule of the tenant, written as TINTS10's procedures will write it. */
async function addRule(over: NewRule = {}): Promise<string> {
  const id = newId();
  await commitChange(ws.db, {
    actor,
    action: 'integrationstest.rule',
    object: { kind: 'test', id },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) =>
      tx.query(
        `insert into tenant.integration_sync_rules
           (tenant_id, id, name, connection_id, object, type_id, events, role_id, mapping,
            min_conditions, active)
         values ($1::uuid, $2::uuid, $3, $4::uuid, 'contact', $5::uuid, $6::text[], $7::uuid,
                 $8::jsonb, $9::jsonb, $10)`,
        [
          tx.tenantId,
          id,
          `Rule ${id.slice(-6)}`,
          over.connectionId ?? hubspot,
          DEAL,
          over.events ?? ['created', 'updated'],
          over.roleId ?? SYNC_ROLE,
          JSON.stringify([{ source: NAME, target: 'firstname' }]),
          over.conditions ? JSON.stringify(over.conditions) : null,
          over.active ?? true,
        ],
      ),
    audit: () => ({}),
    events: () => [{ topic: 'integrationstest.noise', payload: {} }],
  });
  return id;
}

const call = (procedure: string, input: Json) =>
  answer<Row>(app.as(ws.members.admin.session, ws.host).call(procedure, input));

const run = () => runJobsUntilIdle({ tenantIds: [ws.tenantId] });
const planRuns = (ran: RanJob[]) => ran.filter((r) => r.job === INTEGRATIONS_PLAN_JOB);

interface JournalRow {
  id: string;
  rule_id: string;
  record_id: string;
  type_id: string;
  event: string;
  idempotency_key: string;
  state: string;
}

const journalOf = (recordId: string) =>
  asMigrator<JournalRow>(
    `select id::text, rule_id::text, record_id::text, type_id::text, event, idempotency_key, state
       from tenant.integration_events where record_id = $1::uuid order by created_at, id`,
    [recordId],
  );

const eventsOf = (topic: string) =>
  asMigrator<{ id: string; payload: { [key: string]: Json } }>(
    'select id::text, payload from tenant.outbox where topic = $1 order by created_at, id',
    [topic],
  );

let rules: {
  plain: string;
  lead: string;
  goneRole: string;
  inactive: string;
  updatedOnly: string;
  vendorOff: string;
  hiddenField: string;
};

beforeAll(async () => {
  registerServerJobs();
  ws = await crmWorkspace('standard', [syncRole]);
  // `integrations.core` and HubSpot's key are on; Housecall Pro's is not.
  await setFeatures({
    'integrations.core': true,
    'integrations.hubspot': true,
    'integrations.housecall_pro': true,
  });
  hubspot = await addConnection(ws.db, actor, {
    connector: 'hubspot',
    settings: { portalId: String(HUBSPOT_FAKE_PORTAL) },
    secrets: { token: 'tok-plan-test' },
  });
  housecall = await addConnection(ws.db, actor, {
    connector: 'housecall_pro',
    secrets: { apiKey: 'key-plan-test' },
  });
  await setFeatures({ 'integrations.housecall_pro': false });
  // A reader of the tenant's state of this file's own, read after the features were set.
  integrationJobHooks.runtime = runtimeReader();
  // Since TINTS09 `integrations.deliver` takes every planned row in the same harness run. Its
  // clock is held an hour back here, so every planned row is not yet due and stays `pending` (the
  // delivery answers `again` and its continuation waits in the queue): this file sees the rows as
  // the planner wrote them. Delivery has its own tests (`deliver.test.ts`).
  integrationJobHooks.now = () => new Date(Date.now() - 3_600_000);
  rules = {
    plain: await addRule(),
    lead: await addRule({
      conditions: expr({ op: 'eq', left: { field: STAGE }, right: { value: 'lead' } }),
    }),
    goneRole: await addRule({ roleId: newId() }),
    inactive: await addRule({ active: false }),
    updatedOnly: await addRule({ events: ['updated'] }),
    vendorOff: await addRule({ connectionId: housecall }),
    hiddenField: await addRule({
      conditions: expr({
        op: 'gt',
        left: { field: AMOUNT },
        right: { value: { amount: 1, currency: 'EUR' } },
      }),
    }),
  };
  await run();
}, 180_000);

afterAll(async () => {
  integrationJobHooks.runtime = null;
  integrationJobHooks.now = null;
  await closeJobsHarness();
});

let deal: Row;
let createdEventId: string;

describe('the rules', () => {
  it('readRule and activeRulesFor read the rows, parsed', async () => {
    const plain = await readRule(ws.db, rules.plain);
    expect(plain).toMatchObject({
      id: rules.plain,
      connectionId: hubspot,
      object: 'contact',
      typeId: DEAL,
      events: ['created', 'updated'],
      roleId: SYNC_ROLE,
      mapping: [{ source: NAME, target: 'firstname' }],
      conditions: null,
      active: true,
    });
    expect((await readRule(ws.db, rules.inactive))?.active).toBe(false);
    expect(await readRule(ws.db, newId())).toBeNull();
    expect(await readRule(ws.db, 'nope')).toBeNull();
    const created = (await activeRulesFor(ws.db, DEAL, 'created')).map((r) => r.id);
    expect(created.sort()).toEqual(
      [rules.plain, rules.lead, rules.goneRole, rules.vendorOff, rules.hiddenField].sort(),
    );
    const updated = (await activeRulesFor(ws.db, DEAL, 'updated')).map((r) => r.id);
    expect(updated).toContain(rules.updatedOnly);
    expect(updated).not.toContain(rules.inactive);
    expect(await activeRulesFor(ws.db, newId(), 'created')).toEqual([]);
  });
});

describe('integrations.plan', () => {
  it('a created record: one pending row per planned rule, and one planned event each', async () => {
    const plannedBefore = await eventsOf(PLANNED_TOPIC);
    const created = await call('records.create', {
      typeId: DEAL,
      values: {
        [NAME]: `Sync ${MARK}`,
        [STAGE]: 'lead',
        [AMOUNT]: { amount: 900, currency: 'EUR' },
      },
    });
    expect(created.status, JSON.stringify(created.data)).toBe(200);
    deal = created.data;
    const ran = planRuns(await run());
    expect(ran.length).toBeGreaterThanOrEqual(1);
    expect(ran.every((r) => r.outcome === 'done')).toBe(true);
    const journal = await journalOf(deal.id);
    // Two matching rules give two rows; the gone role, the inactive rule, the rule of another
    // event, the rule whose vendor feature is off and the condition on a hidden field: none.
    expect(journal.map((j) => j.rule_id).sort()).toEqual([rules.plain, rules.lead].sort());
    const [first] = journal;
    if (!first) throw new Error('no journal row');
    createdEventId = first.idempotency_key.split(':')[0] as string;
    const outbox = await asMigrator<{ topic: string }>(
      'select topic from tenant.outbox where id = $1::uuid',
      [createdEventId],
    );
    expect(outbox).toEqual([{ topic: 'record.created' }]);
    for (const row of journal) {
      expect(row).toMatchObject({
        record_id: deal.id,
        type_id: DEAL,
        event: 'created',
        state: 'pending',
        idempotency_key: planKeyOf(createdEventId, row.rule_id),
      });
    }
    const planned = (await eventsOf(PLANNED_TOPIC)).slice(plannedBefore.length);
    expect(
      planned.map((e) => e.payload).sort((a, b) => String(a.id).localeCompare(String(b.id))),
    ).toEqual(journal.map((j) => ({ id: j.id })).sort((a, b) => a.id.localeCompare(b.id)));
  });

  it('the same event delivered twice gives no new row and no second planned event', async () => {
    const journalBefore = await journalOf(deal.id);
    const plannedBefore = await eventsOf(PLANNED_TOPIC);
    const doneBefore = await eventsOf(PLAN_DONE_TOPIC);
    const ctx = {
      job: INTEGRATIONS_PLAN_JOB,
      tenantId: ws.tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: new AbortController().signal,
      db: ws.db,
      actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
      idempotencyKey: `${INTEGRATIONS_PLAN_JOB}:${createdEventId}`,
      commit: (change) => commitChange(ws.db, change),
    } as JobContext;
    const again = await planRecordEvent(
      ctx,
      { eventId: createdEventId, event: 'created', typeId: DEAL, recordId: deal.id },
      ['core', 'integrations.core', 'integrations.hubspot'],
    );
    expect(again).toEqual([]);
    expect(await journalOf(deal.id)).toEqual(journalBefore);
    expect(await eventsOf(PLANNED_TOPIC)).toEqual(plannedBefore);
    // It still commits, and its commit names the event `integrations.plan.done`, planned 0.
    const done = (await eventsOf(PLAN_DONE_TOPIC)).slice(doneBefore.length);
    expect(done.map((e) => e.payload)).toEqual([{ typeId: DEAL, id: deal.id, planned: 0 }]);
  });

  it('an updated record plans the rules of `updated`, with the update event’s key', async () => {
    const before = await journalOf(deal.id);
    const updated = await call('records.update', {
      typeId: DEAL,
      id: deal.id,
      expectedVersion: deal.version,
      values: { [STAGE]: 'won' },
    });
    expect(updated.status, JSON.stringify(updated.data)).toBe(200);
    deal = updated.data;
    await run();
    const added = (await journalOf(deal.id)).slice(before.length);
    // `lead` no longer holds (the stage is `won`); the rule of `updated` only now plans.
    expect(added.map((j) => j.rule_id).sort()).toEqual([rules.plain, rules.updatedOnly].sort());
    for (const row of added) {
      expect(row.event).toBe('updated');
      expect(row.idempotency_key).not.toContain(createdEventId);
    }
  });

  it('deleted, other topics and other payloads plan nothing', async () => {
    const before = await journalOf(deal.id);
    const plannedBefore = await eventsOf(PLANNED_TOPIC);
    const payload = { typeId: DEAL, id: deal.id, version: deal.version };
    await commitChange(ws.db, {
      actor,
      action: 'integrationstest.events',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      async apply(tx) {
        await writeEvent(tx, { topic: 'record.deleted', payload });
        await writeEvent(tx, { topic: 'record.restored', payload });
        await writeEvent(tx, { topic: 'records.created', payload });
        await writeEvent(tx, { topic: 'record.created', payload: { typeId: DEAL, id: deal.id } });
        await writeEvent(tx, { topic: 'record.updated', payload: { ...payload, id: 'x' } });
      },
      audit: () => ({}),
      events: () => [{ topic: 'integrationstest.noise', payload: {} }],
    });
    const ran = planRuns(await run());
    expect(ran.length).toBeGreaterThanOrEqual(4);
    expect(ran.every((r) => r.outcome === 'done')).toBe(true);
    const removed = await call('records.remove', {
      typeId: DEAL,
      id: deal.id,
      expectedVersion: deal.version,
    });
    expect(removed.status, JSON.stringify(removed.data)).toBe(200);
    await run();
    expect(await journalOf(deal.id)).toEqual(before);
    expect(await eventsOf(PLANNED_TOPIC)).toEqual(plannedBefore);
  });

  it('a record the role cannot read plans nothing, and an id of nothing plans nothing', async () => {
    const other = await call('records.create', {
      typeId: DEAL,
      values: { [NAME]: 'Other deal', [STAGE]: 'lead' },
    });
    expect(other.status).toBe(200);
    await run();
    expect(await journalOf(other.data.id)).toEqual([]);
    const stranger = newId();
    await commitChange(ws.db, {
      actor,
      action: 'integrationstest.events',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) =>
        writeEvent(tx, {
          topic: 'record.created',
          payload: { typeId: DEAL, id: stranger, version: 1 },
        }),
      audit: () => ({}),
      events: () => [{ topic: 'integrationstest.noise', payload: {} }],
    });
    await run();
    expect(await journalOf(stranger)).toEqual([]);
  });

  it('a tenant without integrations.core: the job runs, ends done and plans nothing', async () => {
    await setFeatures({ 'integrations.core': false });
    integrationJobHooks.runtime = runtimeReader();
    try {
      const created = await call('records.create', {
        typeId: DEAL,
        values: { [NAME]: 'Sync without the key', [STAGE]: 'lead' },
      });
      expect(created.status).toBe(200);
      const ran = planRuns(await run());
      expect(ran.length).toBeGreaterThanOrEqual(1);
      expect(ran.every((r) => r.outcome === 'done')).toBe(true);
      expect(await journalOf(created.data.id)).toEqual([]);
    } finally {
      await setFeatures({ 'integrations.core': true });
      integrationJobHooks.runtime = runtimeReader();
    }
  });

  it('every plan commit names an event, and no record value is in the journal, the events or the audit', async () => {
    const audits = await asMigrator<{ detail: unknown }>(
      'select detail from tenant.audit_log where action = $1',
      [PLAN_ACTION],
    );
    const done = await eventsOf(PLAN_DONE_TOPIC);
    expect(audits.length).toBeGreaterThan(0);
    expect(done.length).toBe(audits.length);
    const journal = await asMigrator<unknown>('select * from tenant.integration_events');
    const planned = await eventsOf(PLANNED_TOPIC);
    const text = JSON.stringify([audits, done, journal, planned]);
    expect(text).not.toContain(MARK);
    expect(text).not.toContain('"amount"');
  });
});
