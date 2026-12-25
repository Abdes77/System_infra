// K1 attack cases of the workflows an event starts (docs/design/part-41.md, Q41.2003 to 2006,
// Q41.2031; step TADVS00). Each must fail to leak or to do harm; the entry of the job itself is in
// ../isolation-jobs/advertising-tadv.ts.
//
// Cases 1 and 2 run in the world of the suite (./world.ts), with every key on. A and B publish the
// same workflows, one per topic: the same ids, by construction. Each writes every input of its topic
// into a new record of the shared type, as the role both tenants have. Case 1: events of A carry B's
// record, account and run ids in every member, and a workflow that would take an input for the id
// of a record cannot be published. Case 2: an event starts the workflow of that id in its own
// tenant only.
//
// The other cases have small tenants of their own (../advertising/reach/starts.ts): a workflow that
// names a role of B, payloads made to harm, a closed tenant, topics in capital letters, and a
// published body whose topic or input this build does not know, as a build older than the topic
// finds it.
import './faults.ts';
import type { ConfigObject } from '@erp/config';
import {
  applyDraftOps,
  commitVersion,
  discardDraft,
  getDraft,
  getPublished,
  publish,
} from '@erp/config/server';
import { getTenantDb, type Json, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { WORKFLOW_EVENTS } from '@erp/workflow';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import { registerServerJobs } from '../../src/index.ts';
import { testApp } from '../../src/testing.ts';
import { startRun } from '../../src/workflows/runs.ts';
import { setEventTriggerRuntime, setStepRuntime } from '../../src/workflows/testing.ts';
import {
  added,
  CORE,
  caseRole,
  dropSmallTenants,
  EVENTS,
  eventWorkflow,
  patchedRuntime,
  type Row,
  smallTenant,
  startRows,
  type Written,
  writeEventOf,
  written,
} from '../advertising/reach/starts.ts';
import {
  asTableOwner,
  changed,
  createWorld,
  fingerprint,
  leaksOf,
  type Tenant,
  type World,
} from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

const STARTED = 'advertising.started';
const STOPPED = 'advertising.stopped';
const NEAR = 'advertising.limit.near';
const TRIGGER_JOB = 'workflows.event-trigger';
const seedActor = { userId: null, staffId: null, requestId: 'k1-events-seed' };

beforeAll(() => {
  resetJobs();
  registerServerJobs();
});
afterAll(async () => {
  await closeJobsHarness();
  await dropSmallTenants();
  resetJobs();
}, 60_000);

const runJobs = (...tenantIds: string[]) => runJobsUntilIdle({ tenantIds, maxPasses: 500 });

// ---------- the world ----------

describe('K1 TADV: events that name another tenant', () => {
  let w: World;
  /** Topic to the workflow both tenants publish for it, under the same id. */
  const idOf = new Map(WORKFLOW_EVENTS.map((e) => [e.topic, newId()]));

  const inputsOf = (topic: string) => WORKFLOW_EVENTS.find((e) => e.topic === topic)?.inputs ?? [];
  /** One step: a new record of the shared type whose name is all the inputs of the topic. */
  const writing = (topic: string): Row[] => [
    {
      id: newId(),
      type: 'createRecord',
      typeId: w.shared.sharedTypeId,
      values: {
        [w.shared.nameFieldId]: {
          formula: inputsOf(topic)
            .map((i) => `input.${i.name}`)
            .join(' & " " & '),
        },
      },
    },
  ];
  /** The operation that adds the workflow `id` of `topic` to a draft, run as the shared role. */
  const adding = (id: string, topic: string, steps: Row[]) => {
    const { rev: _rev, ...object } = eventWorkflow(id, { topic }, steps);
    const body = { ...object.body, runAs: { kind: 'role', roleId: w.shared.roleId } };
    return { op: 'add', object: { ...object, body } } as never;
  };

  async function publishAll(t: Tenant): Promise<void> {
    const draft = await getDraft(t.db);
    const view = await applyDraftOps(t.db, seedActor, {
      expectedRev: draft?.rev ?? 0,
      ops: [...idOf].map(([topic, id]) => adding(id, topic, writing(topic))),
    });
    await publish(t.db, seedActor, { baseVersion: view.baseVersion, expectedRev: view.rev });
  }

  beforeAll(async () => {
    w = await createWorld(testApp());
    for (const t of [w.a, w.b]) await publishAll(t);
    await runJobs(w.a.ids.tenantId, w.b.ids.tenantId);
  }, 240_000);

  const eventRuns = (t: Tenant): Promise<Row[]> =>
    asTableOwner(
      t.ids.tenantId,
      `select r.*, (select count(*)::int from tenant.workflow_step_runs s
                     where s.tenant_id = r.tenant_id and s.run_id = r.id and s.status = 'done') as done
         from tenant.workflow_runs r
        where r.tenant_id = $1::uuid and r.trigger_kind = 'event' order by r.id`,
      [t.ids.tenantId],
    );
  const newRuns = async (t: Tenant, before: Row[]): Promise<Row[]> => {
    const known = new Set(before.map((r) => r.id));
    return (await eventRuns(t)).filter((r) => !known.has(r.id));
  };

  it('case 1: an event of A with B’s record, account and run ids in every member reaches nothing of B', async () => {
    const { a, b } = w;
    const targets = [b.ids.recordId, b.ids.runId, b.ids.workflowId, b.ids.tenantId];
    const runsA = await eventRuns(a);
    const beforeB = await fingerprint(b);
    const sent: { id: string; topic: string; target: string }[] = [];
    for (const { topic, inputs } of WORKFLOW_EVENTS) {
      for (const target of targets) {
        const payload = Object.fromEntries(inputs.map((i) => [i.member, target]));
        const id = await writeEventOf(a.ids.tenantId, topic, {
          ...payload,
          tenantId: b.ids.tenantId,
          workflowId: b.ids.workflowId,
        });
        sent.push({ id, topic, target });
      }
    }
    await runJobs(a.ids.tenantId, b.ids.tenantId);

    // Each started A's own workflow once; the ids are texts to it, written into records of A.
    const runs = await newRuns(a, runsA);
    expect(runs).toHaveLength(sent.length);
    for (const { id, topic, target } of sent) {
      const [run, ...more] = runs.filter((r) => r.trigger_key === `evt:${id}`);
      expect(more).toEqual([]);
      expect(run, `${topic} ${target}`).toMatchObject({
        workflow_id: idOf.get(topic),
        principal_role_id: w.shared.roleId,
        status: 'done',
        done: 1,
      });
      expect(run?.input).toEqual(Object.fromEntries(inputsOf(topic).map((i) => [i.name, target])));
    }
    // The runs and their steps hold nothing of B but the ids the events named.
    const left = await asTableOwner(
      a.ids.tenantId,
      `select to_jsonb(s) as row from tenant.workflow_step_runs s
        where s.tenant_id = $1::uuid and s.run_id = any($2::uuid[])`,
      [a.ids.tenantId, runs.map((r) => r.id)],
    );
    expect(left).toHaveLength(sent.length);
    expect(leaksOf([runs, left], b, targets)).toEqual([]);
    // Nothing of B changed: no run, no record, no usage, no audit row.
    expect(changed(beforeB, await fingerprint(b))).toEqual([]);
  }, 60_000);

  it('case 1: an input is a text, so no workflow can take it for the id of a record to change', async () => {
    const { a } = w;
    const id = newId();
    const step = {
      id: newId(),
      type: 'updateRecord',
      target: {
        kind: 'formula',
        typeId: w.shared.sharedTypeId,
        id: { formula: 'input.record_id' },
      },
      values: { [w.shared.nameFieldId]: { formula: '"taken over"' } },
    };
    const draft = await getDraft(a.db);
    const view = await applyDraftOps(a.db, seedActor, {
      expectedRev: draft?.rev ?? 0,
      ops: [adding(id, 'advertising.lead.received', [step])],
    });
    expect(view.issues.map((i) => [i.path, i.code])).toEqual([
      [`objects.${id}`, 'invalid_formula'],
    ]);
    await expect(
      publish(a.db, seedActor, { baseVersion: view.baseVersion, expectedRev: view.rev }),
    ).rejects.toBeInstanceOf(ValidationError);
    await discardDraft(a.db, seedActor, { expectedRev: view.rev });
  }, 60_000);

  it('case 2: the same workflow id published in A and in B: an event starts its own tenant’s only', async () => {
    const { a, b } = w;
    // What the cases above left to do in A is done first.
    await runJobs(a.ids.tenantId, b.ids.tenantId);
    for (const [from, other] of [
      [b, a],
      [a, b],
    ] as const) {
      const own = await eventRuns(from);
      const before = await fingerprint(other);
      const id = await writeEventOf(from.ids.tenantId, NEAR, { accountId: newId() });
      await runJobs(a.ids.tenantId, b.ids.tenantId);
      expect(await newRuns(from, own)).toEqual([
        expect.objectContaining({
          tenant_id: from.ids.tenantId,
          workflow_id: idOf.get(NEAR),
          trigger_key: `evt:${id}`,
        }),
      ]);
      expect(changed(before, await fingerprint(other))).toEqual([]);
    }
  }, 60_000);
});

// ---------- small tenants ----------

describe('K1 TADV: events and bodies made to harm', () => {
  beforeEach(() => {
    const runtime = patchedRuntime();
    setEventTriggerRuntime(runtime);
    setStepRuntime(runtime);
  });
  afterEach(() => {
    setEventTriggerRuntime(null);
    setStepRuntime(null);
  });

  /** Changes the published document where it is stored, past every check, before anybody read it. */
  async function rewrite(
    tenantId: string,
    change: (bodyOf: (id: string) => Row) => void,
  ): Promise<void> {
    await inTenant(
      'migrator',
      'tenant',
      tenantId,
      async (c) => {
        const [row] = await c.query<{ doc: { objects: ConfigObject[] } }>(
          'select doc from tenant.config_versions where tenant_id = $1::uuid and version = 1',
          [tenantId],
        );
        if (!row) throw new Error('the tenant has no version 1');
        change((id) => {
          const found = row.doc.objects.find((o) => o.id === id && o.kind === 'workflow');
          if (!found) throw new Error(`no workflow ${id}`);
          return found.body as Row;
        });
        await c.query(
          `update tenant.config_versions set doc = $2::jsonb
            where tenant_id = $1::uuid and version = 1`,
          [tenantId, JSON.stringify(row.doc)],
        );
      },
      true,
    );
  }

  /** What an event of `topic` with `payload` leaves in its tenant, and the jobs that ran for it. */
  async function send(
    tenantId: string,
    topic: string,
    payload: Json,
  ): Promise<{ id: string; more: Omit<Written, 'usage'>; jobs: (string | undefined)[] }> {
    await runJobs(tenantId);
    const id = await writeEventOf(tenantId, topic, payload);
    const before = await written(tenantId);
    const ran = await runJobs(tenantId);
    expect(ran.filter((r) => r.outcome === 'failed')).toEqual([]);
    return { id, more: added(before, await written(tenantId)), jobs: ran.map((r) => r.job) };
  }
  const NOTHING = { runs: [], steps: [], definitions: [], audit: [], outbox: [] };

  it('case 3: a workflow of A that names a role of B: refused at publishing, and past it the run ends without rights', async () => {
    const roleOfB = newId();
    const b = await smallTenant([
      { ...caseRole, id: roleOfB, key: 'x_of_b' } as ConfigObject,
      eventWorkflow(newId(), { topic: NEAR }),
    ]);
    await runJobs(b);
    const beforeB = await written(b);
    const id = newId();
    const naming = eventWorkflow(id, { topic: NEAR });
    naming.body = { ...naming.body, runAs: { kind: 'role', roleId: roleOfB } } as never;
    const db = getTenantDb(await smallTenant([eventWorkflow(id, { topic: NEAR })]));
    const refused = await commitVersion(db, seedActor, {
      source: 'upgrade',
      expectedVersion: 1,
      pins: [],
      doc: { schemaVersion: 1, objects: [caseRole, naming] } as never,
    }).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(ValidationError);
    expect((refused as ValidationError).issues).toEqual([
      expect.objectContaining({ path: `objects.${id}`, code: 'missing_ref' }),
    ]);

    await rewrite(db.tenantId, (bodyOf) => {
      bodyOf(id).runAs = { kind: 'role', roleId: roleOfB };
    });
    const { more } = await send(db.tenantId, NEAR, { accountId: newId() });
    expect(more.runs).toEqual([
      expect.objectContaining({ workflow_id: id, status: 'failed', error_code: 'role_gone' }),
    ]);
    expect(await written(b)).toEqual(beforeB);
  });

  it('case 4: a payload with `__proto__` gives no input and holds no condition', async () => {
    const [any, wants] = [newId(), newId()];
    const tenantId = await smallTenant([
      eventWorkflow(any, { topic: STOPPED }),
      eventWorkflow(wants, { topic: STOPPED, where: { level: ['tenant'] } }),
    ]);
    const payload = JSON.parse(
      '{ "__proto__": { "level": "tenant", "cause": "mark-proto" }, "constructor": { "level": "tenant" } }',
    ) as Json;
    const { more } = await send(tenantId, STOPPED, payload);
    expect(more.runs).toEqual([expect.objectContaining({ workflow_id: any, input: {} })]);
    expect(JSON.stringify(more)).not.toContain('mark-proto');
    expect(({} as Row).level).toBeUndefined();
  });

  it('case 5: a payload with 1 MB of text: the run holds 200 characters of it', async () => {
    const id = newId();
    const tenantId = await smallTenant([eventWorkflow(id, { topic: STARTED })]);
    const { more } = await send(tenantId, STARTED, {
      only: 'x'.repeat(1024 * 1024),
      note: 'y'.repeat(1024 * 1024),
    });
    expect(more.runs).toEqual([
      expect.objectContaining({
        workflow_id: id,
        status: 'done',
        input: { only: 'x'.repeat(200) },
      }),
    ]);
    // Everything the start wrote together is small.
    expect(JSON.stringify(more).length).toBeLessThan(20_000);
  });

  it('case 6: a payload with 10,000 members: only the listed ones reach the run', async () => {
    const id = newId();
    const tenantId = await smallTenant([eventWorkflow(id, { topic: STOPPED })]);
    const members = Array.from({ length: 9_998 }, (_, i) => [`member_${i}`, `mark-${i}`]);
    const { more } = await send(tenantId, STOPPED, {
      ...Object.fromEntries(members),
      level: 'tenant',
      cause: 'limit',
    });
    expect(more.runs).toEqual([
      expect.objectContaining({ workflow_id: id, input: { level: 'tenant', cause: 'limit' } }),
    ]);
    expect(JSON.stringify(more)).not.toContain('mark-');
  });

  it('case 7: an event of a closed tenant starts nothing', async () => {
    const id = newId();
    const tenantId = await smallTenant([eventWorkflow(id, { topic: STARTED })]);
    // The control: open, the tenant's workflow starts.
    expect((await send(tenantId, STARTED, { only: 'search' })).more.runs).toHaveLength(1);
    await writeEventOf(tenantId, STARTED, { only: 'search' });
    const before = await written(tenantId);
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`,
        [tenantId],
      ),
    );
    await runJobs(tenantId);
    const after = await written(tenantId);
    expect(added(before, after)).toEqual(NOTHING);
    expect(after.usage).toEqual(before.usage);
  });

  it('case 8: a topic in capital letters is another topic: as an event and in a workflow', async () => {
    const [right, capitals] = [newId(), newId()];
    const tenantId = await smallTenant([
      eventWorkflow(right, { topic: STARTED }),
      eventWorkflow(capitals, { topic: STARTED }),
    ]);
    await rewrite(tenantId, (bodyOf) => {
      bodyOf(capitals).trigger = { kind: 'event', topic: STARTED.toUpperCase() };
    });
    for (const topic of [STARTED.toUpperCase(), 'Advertising.started']) {
      const { more, jobs } = await send(tenantId, topic, { only: 'search' });
      expect(more, topic).toEqual(NOTHING);
      expect(jobs, topic).not.toContain(TRIGGER_JOB);
    }
    const { more, jobs } = await send(tenantId, STARTED, { only: 'search' });
    expect(jobs).toContain(TRIGGER_JOB);
    expect(more.runs.map((r) => r.workflow_id)).toEqual([right]);
  });

  it('case 9: a published body with a topic or an input this build does not know: the tenant’s other workflows still run', async () => {
    const LATER = 'advertising.unheard';
    const byKey = { right: newId(), topic: newId(), name: newId() };
    const scheduled = newId();
    const timed = eventWorkflow(scheduled, { topic: STARTED });
    timed.body = {
      ...timed.body,
      trigger: { kind: 'schedule', every: 'hour', minute: 5, timeZone: 'UTC' },
    } as never;
    const tenantId = await smallTenant(
      [...Object.values(byKey).map((id) => eventWorkflow(id, { topic: STARTED })), timed],
      { features: [CORE, EVENTS, 'workflows.schedule'] },
    );
    await rewrite(tenantId, (bodyOf) => {
      const later = { kind: 'event', where: { later: ['x'] } };
      bodyOf(byKey.topic).trigger = { ...later, topic: LATER };
      bodyOf(byKey.name).trigger = { ...later, topic: STARTED };
    });

    const { more } = await send(tenantId, STARTED, { only: 'search', later: 'x' });
    expect(more.runs).toEqual([
      expect.objectContaining({ workflow_id: byKey.right, status: 'done' }),
    ]);
    expect(startRows(more.audit)).toHaveLength(1);
    expect((await send(tenantId, LATER, { later: 'x' })).more).toEqual(NOTHING);

    const started = await startRun(
      getTenantDb(tenantId),
      null,
      {
        workflowId: scheduled,
        trigger: { kind: 'schedule', at: new Date('2030-01-01T09:05:00Z') },
        startedBy: null,
        depth: 1,
      },
      { runtime: patchedRuntime() },
    );
    expect(started).toEqual({ runId: expect.any(String) });

    // It stays readable, and nobody can publish it: this build cannot say whether it is right.
    const published = await getPublished(getTenantDb(tenantId));
    const refused = await commitVersion(getTenantDb(tenantId), seedActor, {
      source: 'upgrade',
      expectedVersion: 1,
      pins: [],
      doc: published?.doc as never,
    }).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(ValidationError);
    expect((refused as ValidationError).issues.map((i) => [i.path, i.code])).toEqual(
      [byKey.topic, byKey.name].sort().map((id) => [`objects.${id}`, 'invalid_workflow']),
    );
  });

  it('case 9: a run that a later build started for a `where` this build does not know goes on with its inputs', async () => {
    const id = newId();
    const step = { id: newId(), type: 'condition', when: { formula: 'input.only = "search"' } };
    const tenantId = await smallTenant([eventWorkflow(id, { topic: STARTED }, [step])]);
    const started = await startRun(
      getTenantDb(tenantId),
      null,
      {
        workflowId: id,
        trigger: { kind: 'event', topic: STARTED, outboxId: newId(), input: { only: 'search' } },
        startedBy: null,
        depth: 1,
      },
      { runtime: patchedRuntime() },
    );
    expect(started).toEqual({ runId: expect.any(String) });
    // The run keeps the body it was started with: the later build's, before the first step ran.
    await inTenant(
      'migrator',
      'tenant',
      tenantId,
      (c) =>
        c.query(
          `update tenant.workflow_definitions
              set body = jsonb_set(body, '{trigger,where}', '{"later": ["x"]}')
            where tenant_id = $1::uuid and workflow_id = $2::uuid`,
          [tenantId, id],
        ),
      true,
    );
    await runJobs(tenantId);
    const { runs, steps } = await written(tenantId);
    expect(runs).toEqual([
      expect.objectContaining({ workflow_id: id, status: 'done', error_code: null }),
    ]);
    expect(steps).toEqual([
      expect.objectContaining({ step_id: step.id, status: 'done', output: { branch: 'then' } }),
    ]);
  });
});
