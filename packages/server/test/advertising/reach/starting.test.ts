// Starting runs from events (docs/design/part-41.md, Q41.2003 to 2006, 2009; step TADVS05A): every
// case of `cases/starts.json` through the job queue; that a payload reaches a run by its listed
// members only; whose rights the run has; what a key switched off does to a run that waits; and
// that the index of triggers is built once per version for records and events together.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { jobByName, subscribersOf } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { WORKFLOW_EVENTS } from '@erp/workflow';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { inTenant } from '../../../../db/test/contract/support.ts';
import { readFakeInbox } from '../../../src/adapters/email.ts';
import { registerServerJobs } from '../../../src/jobs/index.ts';
import {
  registerWorkflowsEventTriggerJob,
  WORKFLOWS_EVENT_TRIGGER_JOB,
} from '../../../src/jobs/workflows-event-trigger.ts';
import { eventInput, whereHolds } from '../../../src/workflows/event-input.ts';
import { principalOf } from '../../../src/workflows/principal.ts';
import { type StartTrigger, startRun } from '../../../src/workflows/runs.ts';
import { setEventTriggerRuntime, setStepRuntime } from '../../../src/workflows/testing.ts';
import { eventTriggersOf, recordTriggersOf } from '../../../src/workflows/triggers.ts';
import { COMPANY, crmWorkspace, DEAL, objectOf, type Workspace } from '../../procedures/support.ts';
import { CASE_ROLE_ID, START_CASES, type StartCase } from './cases.ts';
import {
  added,
  CORE,
  dropSmallTenants,
  EVENTS,
  eventWorkflow,
  patchedRuntime,
  pointAgain,
  publishWorkflows,
  type Row,
  setState,
  smallTenant,
  startRows,
  useRuns,
  type Written,
  writeEventOf,
  written,
} from './starts.ts';

process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'inbox-event-starts-'));
delete process.env.RESEND_API_KEY;

const seam = vi.hoisted(() => ({
  /** Runs once, after the job's match and before its first start. */
  afterMatch: null as (() => Promise<void>) | null,
  /** How often the objects of a published configuration were gone through; null: not counted. */
  passes: null as number | null,
}));

vi.mock('../../../src/workflows/triggers.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/workflows/triggers.ts')>();
  const eventTriggersOf: typeof real.eventTriggersOf = async (tenantId, topic) => {
    const found = await real.eventTriggersOf(tenantId, topic);
    const then = seam.afterMatch;
    seam.afterMatch = null;
    await then?.();
    return found;
  };
  return { ...real, eventTriggersOf };
});

vi.mock('../../../src/workflows/principal.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/workflows/principal.ts')>();
  const publishedConfig: typeof real.publishedConfig = async (tenantId) => {
    const found = await real.publishedConfig(tenantId);
    if (!found || seam.passes === null) return found;
    const effective = new Proxy(found.effective, {
      get(target, prop, receiver) {
        if (prop === 'objects') seam.passes = (seam.passes ?? 0) + 1;
        return Reflect.get(target, prop, receiver);
      },
    });
    return { ...found, effective };
  };
  return { ...real, publishedConfig };
});

beforeAll(() => {
  resetJobs();
  registerServerJobs();
  const runtime = patchedRuntime();
  setEventTriggerRuntime(runtime);
  setStepRuntime(runtime);
});

afterEach(() => {
  seam.afterMatch = null;
  seam.passes = null;
});

afterAll(async () => {
  setEventTriggerRuntime(null);
  setStepRuntime(null);
  await closeJobsHarness();
  await dropSmallTenants();
  resetJobs();
}, 60_000);

const runJobs = (tenantId: string) => runJobsUntilIdle({ tenantIds: [tenantId], maxPasses: 500 });

/** Runs `fn` and gives every text it wrote to a log. */
async function logged(fn: () => Promise<unknown>): Promise<string> {
  const lines: string[] = [];
  const keep = (...args: unknown[]) => {
    lines.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
  };
  const spies = [
    ...(['log', 'info', 'warn', 'error', 'debug'] as const).map((k) =>
      vi.spyOn(console, k).mockImplementation(keep),
    ),
    ...[process.stdout, process.stderr].map((s) =>
      vi.spyOn(s, 'write').mockImplementation((chunk) => {
        keep(String(chunk));
        return true;
      }),
    ),
  ];
  try {
    await fn();
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
  return lines.join('\n');
}

// ---------- the job ----------

describe('the job workflows.event-trigger', () => {
  it('is on queue automation with feature core and takes each topic of the list exactly', () => {
    registerWorkflowsEventTriggerJob();
    const job = jobByName(WORKFLOWS_EVENT_TRIGGER_JOB);
    expect(job).toMatchObject({ queue: 'automation', feature: 'core' });
    const takes = (topic: string) =>
      subscribersOf(topic).filter((j) => j.name === WORKFLOWS_EVENT_TRIGGER_JOB).length;
    for (const { topic } of WORKFLOW_EVENTS) expect(takes(topic), topic).toBe(1);
    for (const topic of ['advertising.funds.lowered', 'advertising.started.x', 'advertising']) {
      expect(takes(topic), topic).toBe(0);
    }
  });

  it('eventInput and whereHolds read own members only', () => {
    const def = WORKFLOW_EVENTS.find((e) => e.topic === 'advertising.stopped');
    if (!def) throw new Error('no such event');
    expect(eventInput(def, Object.create({ level: 'ad' }))).toEqual({});
    expect(eventInput(def, { level: 'ad', cause: undefined })).toEqual({ level: 'ad' });
    expect(whereHolds(undefined, {})).toBe(true);
    expect(whereHolds({}, {})).toBe(true);
    expect(whereHolds({ constructor: ['x'] }, {})).toBe(false);
    expect(whereHolds({ level: [] }, { level: 'ad' })).toBe(false);
  });
});

// ---------- the cases ----------

/** The case's tenant, with one run of the month used and `runsLeft` more allowed. */
async function tenantOfCase(c: StartCase, ids: Map<string, string>): Promise<string> {
  const objects = (changed: boolean) =>
    c.workflows.map((w) => eventWorkflow(ids.get(w.key) as string, (changed && w.changedTo) || w));
  const tenantId = await smallTenant(objects(false), {
    features: c.tenant.features,
    stage: c.tenant.stage,
    limits: { 'workflows.runsPerMonth': 1 + c.tenant.runsLeft },
  });
  await useRuns(tenantId, 1);
  // What the publishing itself wrote is handled before the event.
  await runJobs(tenantId);
  if (c.workflows.some((w) => w.changedTo)) {
    seam.afterMatch = () => publishWorkflows(tenantId, objects(true), 1);
  }
  return tenantId;
}

describe('the cases of starts.json', () => {
  it.each(START_CASES.map((c) => [c.id, c] as const))('case %s', async (_id, c) => {
    const ids = new Map(c.workflows.map((w) => [w.key, newId()]));
    const keyOf = (id: unknown) => [...ids].find(([, v]) => v === id)?.[0];
    const tenantId = await tenantOfCase(c, ids);
    const eventId = await writeEventOf(tenantId, c.event.topic, c.event.payload);
    const before = await written(tenantId);
    const logs = await logged(async () => {
      for (let n = 0; n < c.deliveries; n++) {
        if (n > 0) await pointAgain(tenantId, eventId, c.event.topic);
        await runJobs(tenantId);
      }
    });
    expect(seam.afterMatch).toBeNull();
    const after = await written(tenantId);
    const more = added(before, after);
    const changed = c.workflows.some((w) => w.changedTo);

    // The runs: their inputs, what started them, whose rights they have, and that they ended.
    const runs = more.runs.map((r) => ({ key: keyOf(r.workflow_id), input: r.input }));
    const byKey = (a: { key?: unknown }, b: { key?: unknown }) =>
      String(a.key) < String(b.key) ? -1 : 1;
    expect(runs.sort(byKey)).toEqual([...c.expect.started].sort(byKey));
    for (const run of more.runs) {
      expect(run).toMatchObject({
        trigger_kind: 'event',
        trigger_key: `evt:${eventId}`,
        type_id: null,
        record_id: null,
        record_version: null,
        event: null,
        started_by: null,
        principal_kind: 'role',
        principal_role_id: CASE_ROLE_ID,
        principal_user_id: null,
        depth: 1,
        status: 'done',
      });
    }

    // One audit row and one event per match: ids and codes only.
    const audits = startRows(more.audit);
    if (c.expect.started.length + c.expect.skipped.length === 0) expect(audits).toEqual([]);
    else {
      expect(audits).toHaveLength(1);
      const [audit] = audits as [Row];
      const detail = audit.detail as { started: Row[]; skipped: Row[] };
      expect(audit).toMatchObject({ object_id: eventId, actor_user_id: null });
      expect(Object.keys(detail).sort()).toEqual(['skipped', 'started', 'topic']);
      expect(detail).toMatchObject({ topic: c.event.topic });
      const started = more.runs.map((r) => ({ workflowId: r.workflow_id, runId: r.id }));
      expect(detail.started).toHaveLength(started.length);
      expect(detail.started).toEqual(expect.arrayContaining(started));
      const skipped = detail.skipped.map((s) => ({ key: keyOf(s.workflowId), reason: s.reason }));
      expect(skipped.sort(byKey)).toEqual([...c.expect.skipped].sort(byKey));
      const payloads = (topic: string) =>
        more.outbox.filter((e) => e.topic === topic).map((e) => e.payload);
      expect(payloads('workflow.run.start')).toHaveLength(started.length);
      expect(payloads('workflow.run.start')).toEqual(expect.arrayContaining(detail.started));
      expect(payloads('workflow.run.skip')).toHaveLength(detail.skipped.length);
      expect(payloads('workflow.run.skip')).toEqual(expect.arrayContaining(detail.skipped));
    }

    // The month: a run per start, a skip per workflow over the limit.
    expect(after.usage).toHaveLength(1);
    expect(after.usage[0]).toMatchObject({
      runs: 1 + c.expect.started.length,
      skipped_limit: c.expect.skipped.filter((s) => s.reason === 'limit').length,
      skipped_chain: 0,
    });
    if (c.expect.writesNothing) {
      expect(changed).toBe(false);
      expect(more).toEqual({ runs: [], steps: [], definitions: [], audit: [], outbox: [] });
      expect(after.usage).toEqual(before.usage);
    }

    // The marks are in the event itself (so they would be found) and nowhere else.
    if (c.marks) {
      const own = JSON.stringify(after.outbox.filter((e) => e.id === eventId));
      const rest: Written = { ...after, outbox: after.outbox.filter((e) => e.id !== eventId) };
      const everything = `${JSON.stringify(rest)}\n${logs}`;
      for (const mark of c.marks) {
        expect(own, mark).toContain(mark);
        expect(everything, mark).not.toContain(mark);
      }
    }
  });

  it('a key of a step that is off: startRun refuses with feature_off', async () => {
    const approval = {
      id: newId(),
      type: 'approval',
      approvers: { roles: [CASE_ROLE_ID] },
      mode: 'any',
      title: { en: 'May it go on?' },
    };
    const id = newId();
    const topic = 'advertising.limit.near';
    const tenantId = await smallTenant([eventWorkflow(id, { topic }, [approval])]);
    await writeEventOf(tenantId, topic, { accountId: newId() });
    await runJobs(tenantId);
    const now = await written(tenantId);
    expect(now.runs).toEqual([]);
    expect(startRows(now.audit).map((r) => r.detail)).toEqual([
      { topic, started: [], skipped: [{ workflowId: id, reason: 'feature_off' }] },
    ]);
  });
});

// ---------- the index ----------

describe('the index of triggers', () => {
  it('is built once per version, for the record types and the topics together', async () => {
    const TYPE = newId();
    const type = {
      id: TYPE,
      kind: 'record_type',
      key: 'x_ticket',
      rev: 1,
      body: { name: { en: 'Ticket' }, pluralName: { en: 'Tickets' }, storage: 'json' },
    } as ConfigObject;
    const [near, stopped, record, off, later] = [newId(), newId(), newId(), newId(), newId()];
    const onRecord = eventWorkflow(record, { topic: 'advertising.started' });
    onRecord.body = {
      ...(onRecord.body as object),
      trigger: { kind: 'record', typeId: TYPE, on: ['created'] },
    } as never;
    const where = { cause: ['limit'] };
    const objects = [
      type,
      eventWorkflow(near, { topic: 'advertising.limit.near' }),
      eventWorkflow(stopped, { topic: 'advertising.stopped', where }),
      eventWorkflow(off, { topic: 'advertising.stopped', enabled: false }),
      onRecord,
    ];
    const tenantId = await smallTenant(objects);
    const other = await smallTenant([]);
    const all = async (id: string) => ({
      near: (await eventTriggersOf(id, 'advertising.limit.near')).map((w) => w.workflowId),
      stopped: await eventTriggersOf(id, 'advertising.stopped'),
      started: await eventTriggersOf(id, 'advertising.started'),
      record: (await recordTriggersOf(id, TYPE)).map((w) => w.workflowId),
    });
    const expected = {
      near: [near],
      stopped: [
        { workflowId: stopped, trigger: { kind: 'event', topic: 'advertising.stopped', where } },
      ],
      started: [],
      record: [record],
    };
    seam.passes = 0;
    expect(await all(tenantId)).toEqual(expected);
    expect(await all(tenantId)).toEqual(expected);
    expect(seam.passes).toBe(1);

    // A new version is one more pass, whichever of the two maps is asked first.
    seam.passes = null;
    await publishWorkflows(
      tenantId,
      [...objects, eventWorkflow(later, { topic: 'advertising.limit.near' })],
      1,
    );
    seam.passes = 0;
    expect((await recordTriggersOf(tenantId, TYPE)).map((w) => w.workflowId)).toEqual([record]);
    expect(await all(tenantId)).toEqual({ ...expected, near: [near, later].sort() });
    expect(seam.passes).toBe(1);

    // Another tenant has an entry of its own.
    expect(await all(other)).toEqual({ near: [], stopped: [], started: [], record: [] });
  });
});

// ---------- the run ----------

const BOT = '0190f300-0000-7000-8000-00000000f501';
const READER = '0190f300-0000-7000-8000-00000000f502';
const roleOf = (id: string, key: string, rules: object) =>
  ({
    id,
    kind: 'role',
    key,
    rev: 1,
    body: { name: { en: key }, grants: {}, rules: { [COMPANY]: rules } },
  }) as ConfigObject;
const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
const f = (formula: string) => ({ formula });
const allow = { allow: true };
const KINDS = ['event', 'record', 'schedule', 'webhook'] as const;
const W = {
  bot: newId(),
  reader: newId(),
  waits: Object.fromEntries(KINDS.map((k) => [k, newId()])) as Record<
    (typeof KINDS)[number],
    string
  >,
};
/** An event workflow whose condition, field value and email read the event's inputs. */
function reading(id: string, roleId: string): ConfigObject {
  const [when, create, mail, other] = [newId(), newId(), newId(), newId()];
  const steps = [
    // biome-ignore lint/suspicious/noThenProperty: `then` is the branch member of the format
    { id: when, type: 'condition', when: f('input.cause = "limit"'), then: create, else: other },
    {
      id: create,
      type: 'createRecord',
      typeId: COMPANY,
      values: { [COMPANY_NAME]: f('input.level & "/" & input.cause') },
      next: mail,
    },
    {
      id: mail,
      type: 'email',
      to: [f('"reads@example.test"')],
      subject: { en: 'Stopped: {{ input.cause }}' },
      body: { en: 'At the level {{ input.level }}.' },
    },
    { id: other, type: 'condition', when: f('1 = 1') },
  ];
  const made = eventWorkflow(id, { topic: 'advertising.stopped' }, steps);
  made.body = { ...(made.body as object), runAs: { kind: 'role', roleId } } as never;
  return made;
}
/** A workflow of each kind of trigger that waits an hour and then has one more step. */
function waiting(kind: (typeof KINDS)[number]): ConfigObject {
  const [wait, last] = [newId(), newId()];
  const made = eventWorkflow(W.waits[kind], { topic: 'advertising.limit.near' }, [
    { id: wait, type: 'wait', hours: 1, next: last },
    { id: last, type: 'condition', when: f('1 = 1') },
  ]);
  const triggers = {
    event: (made.body as { trigger: object }).trigger,
    record: { kind: 'record', typeId: DEAL, on: ['deleted'] },
    schedule: { kind: 'schedule', every: 'hour', minute: 5, timeZone: 'UTC' },
    webhook: { kind: 'webhook', inputs: [] },
  };
  made.body = {
    ...(made.body as object),
    trigger: triggers[kind],
    runAs: { kind: 'role', roleId: BOT },
  } as never;
  return made;
}

describe('a run an event started', () => {
  let ws: Workspace;
  const on = [CORE, EVENTS, 'workflows.schedule', 'workflows.incoming'];

  beforeAll(async () => {
    ws = await crmWorkspace('standard', [
      roleOf(BOT, 'x_events_bot', { read: allow, create: allow }),
      roleOf(READER, 'x_events_reader', { read: allow }),
      reading(W.bot, BOT),
      reading(W.reader, READER),
      ...KINDS.map(waiting),
    ]);
    setState(ws.tenantId, { features: on });
    await runJobs(ws.tenantId);
  }, 120_000);

  const query = (sql: string, params: unknown[]): Promise<Row[]> =>
    inTenant('migrator', 'tenant', ws.tenantId, (c) => c.query(sql, params), true);
  const runOf = async (workflowId: string, key: string): Promise<Row> => {
    const found = await query(
      `select *, principal_role_id::text as role from tenant.workflow_runs
        where tenant_id = $1::uuid and workflow_id = $2::uuid and trigger_key = $3`,
      [ws.tenantId, workflowId, key],
    );
    expect(found).toHaveLength(1);
    return found[0] as Row;
  };
  const stepsOf = (runId: unknown): Promise<Row[]> =>
    query(
      `select * from tenant.workflow_step_runs
        where tenant_id = $1::uuid and run_id = $2::uuid order by seq`,
      [ws.tenantId, runId],
    );

  it('a condition, a value and a template read input.<name>, with the rights of the role', async () => {
    const id = await writeEventOf(ws.tenantId, 'advertising.stopped', {
      level: 'tenant',
      cause: 'limit',
    });
    await runJobs(ws.tenantId);

    // As a role that may create companies: the record and the mail hold the event's inputs.
    const run = await runOf(W.bot, `evt:${id}`);
    expect(run).toMatchObject({
      status: 'done',
      started_by: null,
      principal_kind: 'role',
      role: BOT,
    });
    const steps = await stepsOf(run.id);
    expect(steps.map((s) => s.status)).toEqual(['done', 'done', 'done']);
    const recordId = String((steps[1] as { output: Row }).output.recordId);
    const { store } = await principalOf(
      ws.db,
      { kind: 'role', userId: null, roleId: BOT },
      'event-starts-read',
    );
    expect((await store.get(COMPANY, recordId))?.values[COMPANY_NAME]).toBe('tenant/limit');
    const mail = await readFakeInbox('reads@example.test');
    expect(mail.map((m) => m.subject)).toEqual(['Stopped: limit']);
    expect(mail[0]?.text).toContain('At the level tenant.');
    // Nobody is named as the one who wrote it.
    const audits = (await written(ws.tenantId)).audit.filter((r) => r.object_id === recordId);
    expect(audits.length).toBeGreaterThan(0);
    for (const audit of audits) expect(audit.actor_user_id).toBeNull();

    // As a role that may only read them, the same event and the same steps: refused.
    const refused = await runOf(W.reader, `evt:${id}`);
    expect(refused).toMatchObject({ status: 'failed', error_code: 'forbidden', role: READER });
    expect(refused.started_by).toBeNull();
  });

  it('a missing input is empty: the condition does not hold and the run goes on', async () => {
    const id = await writeEventOf(ws.tenantId, 'advertising.stopped', { level: 'tenant' });
    await runJobs(ws.tenantId);
    const run = await runOf(W.bot, `evt:${id}`);
    expect(run).toMatchObject({ status: 'done', input: { level: 'tenant' } });
    const steps = await stepsOf(run.id);
    expect(steps[0]?.output).toEqual({ branch: 'else' });
    expect(steps).toHaveLength(2);
  });

  it('only advertising.workflows goes off while runs wait: the event run ends, the others go on', async () => {
    setState(ws.tenantId, { features: on });
    const eventId = await writeEventOf(ws.tenantId, 'advertising.limit.near', {
      accountId: newId(),
    });
    await runJobs(ws.tenantId);
    const runs: Record<string, string> = {
      event: (await runOf(W.waits.event, `evt:${eventId}`)).id as string,
    };
    const triggers: Record<'record' | 'schedule' | 'webhook', StartTrigger> = {
      record: {
        kind: 'record',
        typeId: DEAL,
        recordId: newId(),
        version: 1,
        event: 'deleted',
        outboxId: newId(),
      },
      schedule: { kind: 'schedule', at: new Date('2030-01-01T09:05:00Z') },
      webhook: { kind: 'webhook', receiptDigest: newId(), input: {} },
    };
    for (const kind of ['record', 'schedule', 'webhook'] as const) {
      const started = await startRun(
        ws.db,
        null,
        { workflowId: W.waits[kind], trigger: triggers[kind], startedBy: null, depth: 1 },
        { runtime: patchedRuntime() },
      );
      if (!('runId' in started)) throw new Error(`${kind}: ${started.skipped}`);
      runs[kind] = started.runId;
    }
    await runJobs(ws.tenantId);

    setState(ws.tenantId, { features: on.filter((key) => key !== EVENTS) });
    for (const [kind, runId] of Object.entries(runs)) {
      const [wait] = await stepsOf(runId);
      expect(wait?.status, kind).toBe('waiting');
      // The wait falls due: its delayed job is made due now, as the clock would.
      await query(
        `update tenant.outbox set available_at = now() where tenant_id = $1::uuid and id = $2::uuid`,
        [ws.tenantId, wait?.outbox_id],
      );
      await withConn('dispatch', 'tenant', (c) =>
        c.query(
          'update jobs.due set run_at = now() where tenant_id = $1::uuid and outbox_id = $2::uuid',
          [ws.tenantId, wait?.outbox_id],
        ),
      );
    }
    await runJobs(ws.tenantId);
    const ends: Record<string, unknown> = {};
    for (const [kind, runId] of Object.entries(runs)) {
      const [run] = await query(
        `select status, error_code from tenant.workflow_runs
          where tenant_id = $1::uuid and id = $2::uuid`,
        [ws.tenantId, runId],
      );
      const steps = (await stepsOf(runId)).map((s) => s.status);
      ends[kind] = [run?.status, run?.error_code, ...steps];
    }
    const wentOn = ['done', null, 'done', 'done'];
    expect(ends).toEqual({
      event: ['failed', 'feature_off', 'done', 'failed'],
      record: wentOn,
      schedule: wentOn,
      webhook: wentOn,
    });
  });
});
