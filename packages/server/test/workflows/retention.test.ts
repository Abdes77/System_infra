// Retention (docs/design/part-08.md 2.43, 4.5; step T08ES13): the daily job `workflows.cleanup`,
// run through `workflowsCleanupRun` with the engine's clock set by `setClock`. A run deletes at
// most 1,000 rows: step runs, approvals and assignees of runs that ended more than 90 days ago,
// connector call records older than 90 days, runs that ended more than 400 days ago, incoming-call
// receipts older than a day, usage rows of days more than 25 months ago and definitions no run
// names. Each age has a row just inside (kept) and just outside (deleted); runs that are not over
// keep every row whatever their age; a full slice asks for `again`; another tenant is untouched; a
// repeated run deletes nothing more. The race of the definition: a `startRun` whose definition a
// cleanup is about to delete ends with that definition present, whichever of the two transactions
// reaches the row first (two connections, held open with a barrier), and a run that commits after
// the cleanup locked a definition keeps it.
import type { ConfigObject } from '@erp/config';
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  cutoffsAt,
  WORKFLOWS_CLEANUP_JOB,
  workflowsCleanupRun,
} from '../../src/jobs/workflows-cleanup.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { setClock } from '../../src/workflows/clock.ts';
import { type StartRunInput, startRun } from '../../src/workflows/runs.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, DEAL, ROLE_IDS, type Workspace } from '../procedures/support.ts';

const DAY_MS = 86_400_000;
const MIN_MS = 60_000;
/** The engine's clock in this file. */
const NOW = new Date('2030-06-15T12:00:00.000Z');
/** `days` days before NOW, moved `ms` further into the past (a negative `ms`: nearer to NOW). */
const ago = (days: number, ms = 0) => new Date(NOW.getTime() - days * DAY_MS - ms).toISOString();
/** Just inside an age of `days` (kept) and just outside it (deleted). */
const inside = (days: number) => ago(days, -MIN_MS);
const outside = (days: number) => ago(days, MIN_MS);

const TABLES = [
  'workflow_step_runs',
  'connector_calls',
  'workflow_approval_assignees',
  'workflow_approvals',
  'workflow_runs',
  'workflow_hook_receipts',
  'workflow_usage',
  'workflow_definitions',
] as const;

/** The workflow the race starts (a button workflow run as the sales role). */
const RACE_WF = newId();
const RACE_STEP = newId();
const raceWorkflow = {
  id: RACE_WF,
  kind: 'workflow',
  key: 'x_wf_retention_race',
  rev: 1,
  body: {
    name: { en: 'Retention race' },
    enabled: true,
    start: RACE_STEP,
    trigger: { kind: 'button', typeId: DEAL },
    runAs: { kind: 'role', roleId: ROLE_IDS.sales },
    steps: [{ id: RACE_STEP, type: 'condition', when: { formula: '1 = 1' } }],
  },
} as ConfigObject;

let ws: Workspace;
/** Another tenant, holding old rows of every kind, never touched by A's runs. */
let otherId: string;

/** The context of one run of the job, as the runner gives it; its commits through commitChange. */
function runContext(tenantId: string): JobContext {
  const db = getTenantDb(tenantId);
  return {
    job: WORKFLOWS_CLEANUP_JOB,
    tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    remainingMs: () => 20_000,
    db,
    actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
    idempotencyKey: `${WORKFLOWS_CLEANUP_JOB}:${tenantId}:test`,
    commit: (change) => commitChange(db, change),
  };
}

const cleanup = (tenantId: string) => workflowsCleanupRun(runContext(tenantId));

/** Runs `sql` in `tenantId` as the table owner; its rows. */
async function asOwner(tenantId: string, sql: string, params: unknown[] = []) {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query(sql, params);
    await c.query('commit');
    return rows as Record<string, unknown>[];
  });
}

/** How many rows of `table` in `tenantId` match `where` (`$1` is the tenant). */
async function count(tenantId: string, table: string, where = 'true', params: unknown[] = []) {
  const [row] = await asOwner(
    tenantId,
    `select count(*)::int as n from tenant.${table} where tenant_id = $1::uuid and (${where})`,
    [tenantId, ...params],
  );
  return Number(row?.n ?? 0);
}

const counts = async (tenantId: string) =>
  Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, await count(tenantId, t)])));

interface SeededRun {
  id: string;
  workflowId: string;
  hash: string;
}

/** A run (and its definition row, a hash of its own) with `status`, started and ended at times. */
async function seedRun(
  tenantId: string,
  o: { status: string; startedAt: string; finishedAt: string | null },
): Promise<SeededRun> {
  const run = { id: newId(), workflowId: newId(), hash: `h-${newId()}` };
  await asOwner(
    tenantId,
    `insert into tenant.workflow_definitions (tenant_id, workflow_id, hash, body)
     values ($1::uuid, $2::uuid, $3, '{}'::jsonb)`,
    [tenantId, run.workflowId, run.hash],
  );
  await asOwner(
    tenantId,
    `insert into tenant.workflow_runs (tenant_id, id, workflow_id, def_hash, config_version,
       trigger_kind, trigger_key, principal_kind, principal_role_id, status, started_at,
       updated_at, finished_at)
     values ($1::uuid, $2::uuid, $3::uuid, $4, 1, 'button', $5, 'role', $6::uuid, $7,
             $8::timestamptz, $8::timestamptz, $9::timestamptz)`,
    [
      tenantId,
      run.id,
      run.workflowId,
      run.hash,
      `btn:${run.id}`,
      ROLE_IDS.sales,
      o.status,
      o.startedAt,
      o.finishedAt,
    ],
  );
  return run;
}

/** `n` finished step runs of `runId`; their ids. */
async function seedStepRuns(
  tenantId: string,
  runId: string,
  n: number,
  at: string,
): Promise<string[]> {
  const ids = Array.from({ length: n }, () => newId());
  const commands = Array.from({ length: n }, () => newId());
  await asOwner(
    tenantId,
    `insert into tenant.workflow_step_runs (tenant_id, id, run_id, step_id, seq, status,
       command_id, started_at, finished_at)
     select $1::uuid, s.id, $2::uuid, $3::uuid, s.seq, 'done', s.cmd, $4::timestamptz,
            $4::timestamptz
       from unnest($5::uuid[], $6::uuid[]) with ordinality as s(id, cmd, seq)`,
    [tenantId, runId, newId(), at, ids, commands],
  );
  return ids;
}

/** One decided approval of `runId` with one assignee; its id. */
async function seedApproval(tenantId: string, run: SeededRun, stepRunId: string): Promise<string> {
  const id = newId();
  await asOwner(
    tenantId,
    `insert into tenant.workflow_approvals (tenant_id, id, run_id, step_run_id, workflow_id,
       title, mode, state)
     values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, '{"en":"Approve"}', 'any',
             'approved')`,
    [tenantId, id, run.id, stepRunId, run.workflowId],
  );
  await asOwner(
    tenantId,
    `insert into tenant.workflow_approval_assignees (tenant_id, approval_id, user_id, added_by,
       decision)
     values ($1::uuid, $2::uuid, $3::uuid, 'step', 'approve')`,
    [tenantId, id, newId()],
  );
  return id;
}

/** A connector call record made at `at`; its id. */
async function seedCall(tenantId: string, at: string): Promise<string> {
  const id = newId();
  await asOwner(
    tenantId,
    `insert into tenant.connector_calls (tenant_id, id, connection_id, source, method, host,
       path, status, duration_ms, at)
     values ($1::uuid, $2::uuid, $3::uuid, 'test', 'GET', 'api.example.test', '/ping', 200, 5,
             $4::timestamptz)`,
    [tenantId, id, newId(), at],
  );
  return id;
}

/** An incoming-call receipt received at `at`; its digest. */
async function seedReceipt(tenantId: string, at: string): Promise<string> {
  const digest = `d-${newId()}`;
  await asOwner(
    tenantId,
    `insert into tenant.workflow_hook_receipts (tenant_id, hook_id, digest, received_at)
     values ($1::uuid, $2::uuid, $3, $4::timestamptz)`,
    [tenantId, newId(), digest, at],
  );
  return digest;
}

/** A usage row of `day`. */
async function seedUsage(tenantId: string, day: string): Promise<void> {
  await asOwner(
    tenantId,
    `insert into tenant.workflow_usage (tenant_id, day, runs) values ($1::uuid, $2::date, 3)`,
    [tenantId, day],
  );
}

const hasRun = async (tenantId: string, id: string) =>
  (await count(tenantId, 'workflow_runs', 'id = $2::uuid', [id])) === 1;
const stepRunsOf = (tenantId: string, runId: string) =>
  count(tenantId, 'workflow_step_runs', 'run_id = $2::uuid', [runId]);
const approvalsOf = (tenantId: string, runId: string) =>
  count(tenantId, 'workflow_approvals', 'run_id = $2::uuid', [runId]);
const assigneesOf = (tenantId: string, approvalId: string) =>
  count(tenantId, 'workflow_approval_assignees', 'approval_id = $2::uuid', [approvalId]);
const hasDefinition = async (tenantId: string, workflowId: string, hash: string) =>
  (await count(tenantId, 'workflow_definitions', 'workflow_id = $2::uuid and hash = $3', [
    workflowId,
    hash,
  ])) === 1;

/** Every row kind of one tenant, a pair per age: `keep` rows just inside, `gone` just outside. */
async function seedPairs(tenantId: string) {
  // Rules 1 and 3: runs ended just inside and just outside 90 days, each with step runs and an
  // approval.
  const run90keep = await seedRun(tenantId, {
    status: 'done',
    startedAt: ago(95),
    finishedAt: inside(90),
  });
  const run90gone = await seedRun(tenantId, {
    status: 'failed',
    startedAt: ago(95),
    finishedAt: outside(90),
  });
  const [s90keep] = await seedStepRuns(tenantId, run90keep.id, 2, inside(90));
  const [s90gone] = await seedStepRuns(tenantId, run90gone.id, 2, outside(90));
  const approval90keep = await seedApproval(tenantId, run90keep, s90keep as string);
  const approval90gone = await seedApproval(tenantId, run90gone, s90gone as string);
  // Rule 2.
  const call90keep = await seedCall(tenantId, inside(90));
  const call90gone = await seedCall(tenantId, outside(90));
  // Rule 4: runs ended just inside and just outside 400 days, with old step runs.
  const run400keep = await seedRun(tenantId, {
    status: 'cancelled',
    startedAt: ago(401),
    finishedAt: inside(400),
  });
  const run400gone = await seedRun(tenantId, {
    status: 'done',
    startedAt: ago(401),
    finishedAt: outside(400),
  });
  await seedStepRuns(tenantId, run400keep.id, 1, inside(400));
  await seedStepRuns(tenantId, run400gone.id, 1, outside(400));
  // Rule 5.
  const receiptKeep = await seedReceipt(tenantId, inside(1));
  const receiptGone = await seedReceipt(tenantId, outside(1));
  // Rule 6: 25 months before 15 June 2030 is 15 May 2028, the first day kept.
  await seedUsage(tenantId, '2028-05-15');
  await seedUsage(tenantId, '2028-05-14');
  // Rule 7: a definition no run names.
  const orphan = { workflowId: newId(), hash: `h-${newId()}` };
  await asOwner(
    tenantId,
    `insert into tenant.workflow_definitions (tenant_id, workflow_id, hash, body)
     values ($1::uuid, $2::uuid, $3, '{}'::jsonb)`,
    [tenantId, orphan.workflowId, orphan.hash],
  );
  // Runs that are not over, started 500 days ago, each with an old step run and an approval.
  const open: { run: SeededRun; approval: string }[] = [];
  for (const status of ['running', 'waiting', 'paused']) {
    const run = await seedRun(tenantId, { status, startedAt: ago(500), finishedAt: null });
    const [step] = await seedStepRuns(tenantId, run.id, 3, ago(499));
    open.push({ run, approval: await seedApproval(tenantId, run, step as string) });
  }
  return {
    run90keep,
    run90gone,
    approval90keep,
    approval90gone,
    call90keep,
    call90gone,
    run400keep,
    run400gone,
    receiptKeep,
    receiptGone,
    orphan,
    open,
  };
}

let a: Awaited<ReturnType<typeof seedPairs>>;
let otherBefore: Record<string, unknown>;

beforeAll(async () => {
  setClock(() => NOW);
  ws = await crmWorkspace('standard', [raceWorkflow]);
  await overrideFeatures(ws.tenantId, { 'workflows.core': true });
  otherId = (await createTestTenant()).tenantId;
  a = await seedPairs(ws.tenantId);
  await seedPairs(otherId);
  otherBefore = await counts(otherId);
}, 120_000);

afterAll(() => {
  setClock(null);
});

describe('workflows.cleanup: the ages of design 2.43', () => {
  it('the cut-offs are taken in UTC from the engine clock; a month end is clamped', () => {
    const cut = cutoffsAt(NOW);
    expect(cut.stepRuns).toBe(ago(90));
    expect(cut.calls).toBe(ago(90));
    expect(cut.runs).toBe(ago(400));
    expect(cut.receipts).toBe(ago(1));
    expect(cut.usageDay).toBe('2028-05-15');
    expect(cutoffsAt(new Date('2030-03-31T23:30:00Z')).usageDay).toBe('2028-02-29');
    expect(cutoffsAt(new Date('2030-01-01T00:00:00Z')).usageDay).toBe('2027-12-01');
  });

  it('one run deletes every row just past its age and keeps every row just inside it', async () => {
    expect(await cleanup(ws.tenantId)).toBeUndefined();
    const t = ws.tenantId;
    // 1: step runs of runs ended more than 90 days ago.
    expect(await stepRunsOf(t, a.run90keep.id)).toBe(2);
    expect(await stepRunsOf(t, a.run90gone.id)).toBe(0);
    // 2: connector calls older than 90 days.
    expect(await count(t, 'connector_calls', 'id = $2::uuid', [a.call90keep])).toBe(1);
    expect(await count(t, 'connector_calls', 'id = $2::uuid', [a.call90gone])).toBe(0);
    // 3: approvals and assignees of the runs of rule 1.
    expect(await approvalsOf(t, a.run90keep.id)).toBe(1);
    expect(await assigneesOf(t, a.approval90keep)).toBe(1);
    expect(await approvalsOf(t, a.run90gone.id)).toBe(0);
    expect(await assigneesOf(t, a.approval90gone)).toBe(0);
    // 4: runs ended more than 400 days ago (their step runs went first); younger runs stay.
    expect(await hasRun(t, a.run90keep.id)).toBe(true);
    expect(await hasRun(t, a.run90gone.id)).toBe(true);
    expect(await hasRun(t, a.run400keep.id)).toBe(true);
    expect(await stepRunsOf(t, a.run400keep.id)).toBe(0);
    expect(await hasRun(t, a.run400gone.id)).toBe(false);
    expect(await stepRunsOf(t, a.run400gone.id)).toBe(0);
    // 5: receipts older than a day.
    expect(await count(t, 'workflow_hook_receipts', 'digest = $2', [a.receiptKeep])).toBe(1);
    expect(await count(t, 'workflow_hook_receipts', 'digest = $2', [a.receiptGone])).toBe(0);
    // 6: usage rows of days more than 25 months ago.
    expect(await count(t, 'workflow_usage', `day = '2028-05-15'`)).toBe(1);
    expect(await count(t, 'workflow_usage', `day = '2028-05-14'`)).toBe(0);
    // 7: a definition no run names goes, with the one of the deleted run; one named by any run
    // (here a run ended 399 days ago, whose step runs are gone) is kept.
    expect(await hasDefinition(t, a.orphan.workflowId, a.orphan.hash)).toBe(false);
    expect(await hasDefinition(t, a.run400gone.workflowId, a.run400gone.hash)).toBe(false);
    expect(await hasDefinition(t, a.run400keep.workflowId, a.run400keep.hash)).toBe(true);
    expect(await hasDefinition(t, a.run90gone.workflowId, a.run90gone.hash)).toBe(true);
    // The change is audited, identifiers and counts only.
    const [audit] = await asOwner(
      t,
      `select detail from tenant.audit_log where tenant_id = $1::uuid and action = 'workflow.cleanup'
        order by at desc limit 1`,
      [t],
    );
    expect(audit?.detail).toMatchObject({
      stepRuns: 4,
      connectorCalls: 1,
      assignees: 1,
      approvals: 1,
      runs: 1,
      hookReceipts: 1,
      usage: 1,
      definitions: 2,
    });
  });

  it('a running, a waiting and a paused run started 500 days ago keep every row', async () => {
    const t = ws.tenantId;
    for (const { run, approval } of a.open) {
      expect(await hasRun(t, run.id)).toBe(true);
      expect(await stepRunsOf(t, run.id)).toBe(3);
      expect(await approvalsOf(t, run.id)).toBe(1);
      expect(await assigneesOf(t, approval)).toBe(1);
      expect(await hasDefinition(t, run.workflowId, run.hash)).toBe(true);
    }
  });

  it("another tenant's rows are untouched", async () => {
    expect(await counts(otherId)).toEqual(otherBefore);
  });

  it('a repeated run deletes nothing more', async () => {
    const before = await counts(ws.tenantId);
    expect(await cleanup(ws.tenantId)).toBeUndefined();
    expect(await counts(ws.tenantId)).toEqual(before);
  });
});

describe('workflows.cleanup: slices', () => {
  it('2,500 old step runs take three runs, the first two answering again', async () => {
    const t = ws.tenantId;
    const run = await seedRun(t, { status: 'done', startedAt: ago(500), finishedAt: ago(450) });
    await seedStepRuns(t, run.id, 2500, ago(450));
    expect(await cleanup(t)).toEqual({ again: { afterSeconds: 60 } });
    expect(await stepRunsOf(t, run.id)).toBe(1500);
    expect(await cleanup(t)).toEqual({ again: { afterSeconds: 60 } });
    expect(await stepRunsOf(t, run.id)).toBe(500);
    expect(await cleanup(t)).toBeUndefined();
    expect(await stepRunsOf(t, run.id)).toBe(0);
    expect(await hasRun(t, run.id)).toBe(false);
    expect(await hasDefinition(t, run.workflowId, run.hash)).toBe(false);
    expect(await counts(otherId)).toEqual(otherBefore);
  }, 60_000);
});

describe('workflows.cleanup: the definition of a run being started', () => {
  const startOf = (): StartRunInput => ({
    workflowId: RACE_WF,
    trigger: { kind: 'button', recordId: newId(), commandId: newId() },
    startedBy: ws.members.sales.userId,
    depth: 1,
  });
  const fresh = () => ({ runtime: runtimeReader() });
  const actor = { userId: null, staffId: null, requestId: 'wf-retention-test' };
  // A start writes today's usage row at the real time; the cleanup runs at the real time too, so
  // that row is not past its age (a usage row past it is never written by a start).
  beforeAll(() => {
    setClock(null);
  });

  /** Ends `runId` 500 days ago, so the cleanup deletes it, its step runs and its definition. */
  const age = (runId: string) =>
    asOwner(
      ws.tenantId,
      `update tenant.workflow_runs set status = 'done', finished_at = $3::timestamptz
        where tenant_id = $1::uuid and id = $2::uuid`,
      [ws.tenantId, runId, new Date(Date.now() - 500 * DAY_MS).toISOString()],
    );
  const definitionOf = async (runId: string) => {
    const [row] = await asOwner(
      ws.tenantId,
      `select workflow_id::text as w, def_hash as h from tenant.workflow_runs
        where tenant_id = $1::uuid and id = $2::uuid`,
      [ws.tenantId, runId],
    );
    return { workflowId: String(row?.w), hash: String(row?.h) };
  };
  let previous: string;
  /**
   * How many backends wait for a lock the backend `$1` (the held cleanup) holds: a wait of this
   * test's start, never another file's (the files share the database).
   */
  const blockedBy = `select count(*)::int as n from pg_stat_activity
    where $1::int = any(pg_blocking_pids(pid))`;

  it('a start that holds the definition while a cleanup runs keeps it', async () => {
    // A run of the body, ended long ago: alone, the cleanup deletes it and its definition.
    const first = await startRun(ws.db, null, startOf(), fresh());
    if (!('runId' in first)) throw new Error(`skipped: ${first.skipped}`);
    await age(first.runId);
    const def = await definitionOf(first.runId);

    // Connection 1 starts a run of the same body; before it commits (the barrier), connection 2
    // runs the cleanup to its end. The new run is not visible to the cleanup's `not exists`.
    const started = (await commitChange(ws.db, {
      actor,
      action: 'test.wf_retention',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const r = await startRun(ws.db, tx, startOf(), fresh());
        expect(await cleanup(ws.tenantId)).toBeUndefined();
        return r;
      },
      audit: () => ({}),
      events: () => [{ topic: 'test.wf_retention', payload: {} }],
    })) as { runId: string };

    expect(await hasRun(ws.tenantId, first.runId)).toBe(false);
    expect(await definitionOf(started.runId)).toEqual(def);
    expect(await hasDefinition(ws.tenantId, def.workflowId, def.hash)).toBe(true);
    previous = started.runId;
  }, 60_000);

  it('a start that reaches the definition a cleanup deleted, not committed yet, writes it again', async () => {
    await age(previous);
    const def = await definitionOf(previous);
    const db = getTenantDb(ws.tenantId);

    // Connection 2: the cleanup deletes the run and its definition, and waits at the barrier
    // before it commits.
    let reached!: () => void;
    const deleted = new Promise<void>((resolve) => {
      reached = resolve;
    });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let cleanerPid = 0;
    const ctx: JobContext = {
      ...runContext(ws.tenantId),
      commit: (change) =>
        commitChange(db, {
          ...change,
          apply: async (tx) => {
            const [me] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
            cleanerPid = Number(me?.pid);
            const out = await change.apply(tx);
            reached();
            await gate;
            return out;
          },
        }),
    };
    const cleaning = workflowsCleanupRun(ctx);
    await deleted;

    // Connection 1 starts a run of the same body: its definition insert waits for the cleanup.
    const starting = startRun(ws.db, null, startOf(), fresh());
    for (let i = 0; i < 50; i++) {
      const [w] = await withConn('admin', 'tenant', (c) => c.query(blockedBy, [cleanerPid]));
      if (Number((w as { n?: number } | undefined)?.n ?? 0) > 0) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    release();
    expect(await cleaning).toBeUndefined();
    const started = await starting;
    if (!('runId' in started)) throw new Error(`skipped: ${started.skipped}`);

    expect(await hasRun(ws.tenantId, previous)).toBe(false);
    expect(await definitionOf(started.runId)).toEqual(def);
    expect(await hasDefinition(ws.tenantId, def.workflowId, def.hash)).toBe(true);
    previous = started.runId;
  }, 60_000);

  it('a start whose definition a cleanup deletes between its insert and its lock writes it again', async () => {
    await age(previous);
    const def = await definitionOf(previous);
    const db = getTenantDb(ws.tenantId);

    // Connection 2: a cleanup held at the barrier after its deletes, before it commits.
    let reached!: () => void;
    const deleted = new Promise<void>((resolve) => {
      reached = resolve;
    });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let cleanerPid = 0;
    const ctx: JobContext = {
      ...runContext(ws.tenantId),
      commit: (change) =>
        commitChange(db, {
          ...change,
          apply: async (tx) => {
            const [me] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
            cleanerPid = Number(me?.pid);
            const out = await change.apply(tx);
            reached();
            await gate;
            return out;
          },
        }),
    };
    let cleaning: Promise<unknown> | undefined;
    let inserts = 0;

    // Connection 1: right after its definition insert (which does nothing: the row exists), the
    // cleanup locks and deletes that row; the start's lock then waits for the cleanup, finds the
    // row gone once it commits, and writes it again.
    const started = (await commitChange(ws.db, {
      actor,
      action: 'test.wf_retention',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const spy = {
          tenantId: tx.tenantId,
          query: (async (sql: string, params?: readonly unknown[]) => {
            const rows = await tx.query(sql, params);
            if (/insert into tenant\.workflow_definitions/.test(sql) && ++inserts === 1) {
              cleaning = workflowsCleanupRun(ctx);
              await deleted;
              void (async () => {
                for (let i = 0; i < 50; i++) {
                  const [w] = await withConn('admin', 'tenant', (c) =>
                    c.query(blockedBy, [cleanerPid]),
                  );
                  if (Number((w as { n?: number } | undefined)?.n ?? 0) > 0) break;
                  await new Promise((resolve) => setTimeout(resolve, 100));
                }
                release();
              })();
            }
            return rows;
          }) as typeof tx.query,
        };
        return startRun(ws.db, spy, startOf(), fresh());
      },
      audit: () => ({}),
      events: () => [{ topic: 'test.wf_retention', payload: {} }],
    })) as { runId: string };
    expect(await cleaning).toBeUndefined();

    expect(inserts).toBe(2);
    const [audit] = await asOwner(
      ws.tenantId,
      `select detail from tenant.audit_log where tenant_id = $1::uuid and action = 'workflow.cleanup'
        order by at desc limit 1`,
      [ws.tenantId],
    );
    expect(audit?.detail).toMatchObject({ runs: 1, definitions: 1 });
    expect(await hasRun(ws.tenantId, previous)).toBe(false);
    expect(await definitionOf(started.runId)).toEqual(def);
    expect(await hasDefinition(ws.tenantId, def.workflowId, def.hash)).toBe(true);
  }, 60_000);

  it('a run that commits after the cleanup locked its definition keeps it', async () => {
    // A definition no run names; the cleanup locks it, then (before its delete) a run naming it
    // commits on another connection, as a start that committed between the snapshot of the
    // cleanup's first statement and its lock does. The delete's own snapshot sees that run.
    const kept = { workflowId: newId(), hash: `h-${newId()}` };
    await asOwner(
      ws.tenantId,
      `insert into tenant.workflow_definitions (tenant_id, workflow_id, hash, body)
       values ($1::uuid, $2::uuid, $3, '{}'::jsonb)`,
      [ws.tenantId, kept.workflowId, kept.hash],
    );
    const runId = newId();
    let locked = false;
    const db = getTenantDb(ws.tenantId);
    const ctx: JobContext = {
      ...runContext(ws.tenantId),
      commit: (change) =>
        commitChange(db, {
          ...change,
          apply: (tx) =>
            change.apply({
              tenantId: tx.tenantId,
              query: (async (sql: string, params?: readonly unknown[]) => {
                const rows = await tx.query(sql, params);
                if (/for update skip locked/.test(sql)) {
                  locked = true;
                  await asOwner(
                    ws.tenantId,
                    `insert into tenant.workflow_runs (tenant_id, id, workflow_id, def_hash,
                       config_version, trigger_kind, trigger_key, principal_kind,
                       principal_role_id, status)
                     values ($1::uuid, $2::uuid, $3::uuid, $4, 1, 'button', $5, 'role',
                             $6::uuid, 'running')`,
                    [
                      ws.tenantId,
                      runId,
                      kept.workflowId,
                      kept.hash,
                      `btn:${runId}`,
                      ROLE_IDS.sales,
                    ],
                  );
                }
                return rows;
              }) as typeof tx.query,
            }),
        }),
    };
    expect(await workflowsCleanupRun(ctx)).toBeUndefined();
    expect(locked).toBe(true);
    expect(await hasRun(ws.tenantId, runId)).toBe(true);
    expect(await hasDefinition(ws.tenantId, kept.workflowId, kept.hash)).toBe(true);
  }, 60_000);
});
