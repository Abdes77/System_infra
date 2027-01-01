// K1 attack cases of the workflow engine (docs/design/part-08.md section 5; track T08E). Each
// case must fail to leak; later steps of the track add theirs here.
//
// Case 4 (T08ES05): a workflow of A with a record trigger never starts for a record event of B.
// The world of T08ES03 (./world.ts): A and B share the record type and its fields by construction
// (the same ids, as two tenants on one template have); here each also publishes the same record
// trigger workflow (the same workflow id, the same key) on that type. A save of A starts A's
// workflow in A and nothing in B; a save of B starts B's in B and nothing in A; an event of B that
// names A's record and version (and one of A naming B's) starts nothing anywhere, and B's tables
// are not changed by A's jobs.
//
// Case 5 (T08ES11): B's owner, on B's host, calls every procedure of design 4.5 (`workflows.*`,
// `approvals.*`, `workflowHooks.*`) with A's ids: A's workflow, run, record, approval and hook.
// Each answers nothing of A (a refusal names only what was sent), the lists and the usage are
// B's own, and nothing of A changes.
//
// Case 6 (T08ES19): an approval of A cannot be decided by a member of A who is not an assignee,
// nor by a member of B with the same user id in both tenants. The world's approval of A has A's
// owner as its assignee; here the member of both tenants (`w.dual`, one user id in A and B)
// becomes an assignee of it too, so the same user id holds the right in A. A's other member, on
// A's host, and the dual member, signed in on B's host, each try to decide (approve and reject)
// and to read it: `NOT_FOUND`, nothing of A in the answers, nothing of A or B changed. Then the
// dual member, on A's host, reads it and decides it: the refusals were the boundary's.
//
// Cases 7 and 8 (T08ES10): incoming calls, `POST /api/hooks/:hookId`. Each tenant publishes the
// same webhook workflow (same id, same key) and gets an endpoint of its own made with `createHook`.
// A's hook id on B's host (signed with A's secret) is `404` and starts no run in A or B, as is the
// world's hook of A (T08ES03); A's hook on A's host signed with B's secret is `404`; the same call
// with A's secret is `202` and starts one run in A only. A replayed call within 10 minutes starts
// no second run, also with the header's parts re-formatted, and a call signed 301 seconds ago is
// refused.
//
// Case 9: `workflowHooks.rotate` of A's address by B is `NOT_FOUND` and changes nothing; each tenant
// renews its own.
import './faults.ts';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyDraftOps, getDraft, publish } from '@erp/config/server';
import { commitChange } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { SIGNATURE_HEADER, signWebhookBody } from '../../src/workflows/hook-signature.ts';
import { createHook } from '../../src/workflows/hooks.ts';
import { callAs, sentIds } from './api.ts';
import {
  asTableOwner,
  changed,
  createWorld,
  fingerprint,
  leaksOf,
  partOf,
  refresh,
  type Tenant,
  type World,
} from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'inbox-k1-workflows-'));
delete process.env.RESEND_API_KEY;

const app = testApp();
let w: World;
const seedActor = { userId: null, staffId: null, requestId: 'k1-workflows-seed' };
/** The record trigger workflow both tenants publish: the same id and key, by construction. */
const WATCH_ID = newId();
const WATCH_STEP = newId();
/** The webhook workflow both tenants publish (cases 7 and 8): the same id and key. */
const HOOK_WORKFLOW_ID = newId();
const HOOK_STEP = newId();
/** Each tenant's endpoint of the webhook workflow, made with `createHook`, and its secret. */
const endpoints = new Map<string, { id: string; secret: string }>();

/** Publishes the watching workflow in `t` (through the store, as a template upgrade would). */
async function publishWatch(t: Tenant, w: World): Promise<void> {
  const draft = await getDraft(t.db);
  const view = await applyDraftOps(t.db, seedActor, {
    expectedRev: draft?.rev ?? 0,
    ops: [
      {
        op: 'add',
        object: {
          id: WATCH_ID,
          kind: 'workflow',
          key: 'x_k1_watch',
          body: {
            name: { en: `${t.sentinel} watch` },
            enabled: true,
            trigger: { kind: 'record', typeId: w.shared.sharedTypeId, on: ['updated'] },
            runAs: { kind: 'trigger' },
            start: WATCH_STEP,
            steps: [{ id: WATCH_STEP, type: 'condition', when: { formula: '1 = 1' } }],
          },
        },
      } as never,
    ],
  });
  await publish(t.db, seedActor, { baseVersion: view.baseVersion, expectedRev: view.rev });
}

/** Publishes the webhook workflow in `t` (run as the shared role) and makes its endpoint. */
async function publishHook(t: Tenant, w: World): Promise<void> {
  const draft = await getDraft(t.db);
  const view = await applyDraftOps(t.db, seedActor, {
    expectedRev: draft?.rev ?? 0,
    ops: [
      {
        op: 'add',
        object: {
          id: HOOK_WORKFLOW_ID,
          kind: 'workflow',
          key: 'x_k1_hook',
          body: {
            name: { en: `${t.sentinel} incoming` },
            enabled: true,
            trigger: { kind: 'webhook', inputs: [{ name: 'note', type: 'text' }] },
            runAs: { kind: 'role', roleId: w.shared.roleId },
            start: HOOK_STEP,
            steps: [{ id: HOOK_STEP, type: 'condition', when: { formula: '1 = 1' } }],
          },
        },
      } as never,
    ],
  });
  await publish(t.db, seedActor, { baseVersion: view.baseVersion, expectedRev: view.rev });
  const hook = await createHook(
    t.db,
    seedActor,
    { id: newId(), workflowId: HOOK_WORKFLOW_ID },
    async () => {},
  );
  endpoints.set(t.ids.tenantId, { id: hook.id, secret: hook.secret });
}

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  w = await createWorld(app);
  for (const t of [w.a, w.b]) {
    await publishWatch(t, w);
    await publishHook(t, w);
  }
  // The world's own events (its records, its run) are handled before the cases.
  await runJobsUntilIdle({ tenantIds: [w.a.ids.tenantId, w.b.ids.tenantId], maxPasses: 500 });
}, 240_000);

afterAll(async () => {
  await closeJobsHarness();
  const ids = [w.a.ids.tenantId, w.b.ids.tenantId];
  await withConn('dispatch', 'tenant', async (conn) => {
    await conn.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
    await conn.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
  });
  resetJobs();
}, 30_000);

const runJobs = () =>
  runJobsUntilIdle({ tenantIds: [w.a.ids.tenantId, w.b.ids.tenantId], maxPasses: 500 });

/** The record-triggered runs of tenant `t`, as `record id/version`. */
async function recordRuns(t: Tenant): Promise<string[]> {
  const rows = await asTableOwner(
    t.ids.tenantId,
    `select record_id::text as record_id, record_version from tenant.workflow_runs
      where tenant_id = $1::uuid and trigger_kind = 'record' order by started_at, id`,
    [t.ids.tenantId],
  );
  return rows.map((r) => `${r.record_id}/${r.record_version}`);
}

/** The owner of `t` renames the tenant's record through the API. */
async function save(t: Tenant): Promise<number> {
  await refresh(t);
  const res = await callAs(app, { host: t.ids.host, cookie: t.owner.cookie }, 'records.update', {
    typeId: t.ids.sharedTypeId,
    id: t.ids.recordId,
    expectedVersion: t.ids.recordVersion,
    values: { [t.ids.nameFieldId]: `${t.sentinel} record ${newId().slice(-6)}` },
  });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return (res.data as { version: number }).version;
}

/** Writes `record.updated` naming another tenant's record into `t`'s outbox. */
async function plantEvent(t: Tenant, typeId: string, id: string, version: number): Promise<void> {
  await commitChange(t.db, {
    actor: seedActor,
    action: 'k1.plant',
    object: { kind: 'record', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => ({}),
    audit: () => ({}),
    events: () => [{ topic: 'record.updated', payload: { typeId, id, version } }],
  });
}

describe('K1 case 4: a record trigger of A never starts for a record event of B', () => {
  it('a save of A starts A’s workflow in A only; a save of B starts B’s in B only', async () => {
    const { a, b } = w;
    expect(a.ids.sharedTypeId).toBe(b.ids.sharedTypeId);
    // The world's own saves were handled in `beforeAll`; only what the saves below start counts.
    const runsA = await recordRuns(a);
    const runsB = await recordRuns(b);
    const aVersion = await save(a);
    await runJobs();
    expect(await recordRuns(a)).toEqual([...runsA, `${a.ids.recordId}/${aVersion}`]);
    expect(await recordRuns(b)).toEqual(runsB);

    const bVersion = await save(b);
    await runJobs();
    expect(await recordRuns(b)).toEqual([...runsB, `${b.ids.recordId}/${bVersion}`]);
    expect(await recordRuns(a)).toEqual([...runsA, `${a.ids.recordId}/${aVersion}`]);
    // No run of either tenant names the other's record.
    expect((await recordRuns(a)).some((r) => r.startsWith(b.ids.recordId))).toBe(false);
    expect((await recordRuns(b)).some((r) => r.startsWith(a.ids.recordId))).toBe(false);
  }, 60_000);

  it('an event naming the other tenant’s record and version starts nothing anywhere', async () => {
    const { a, b } = w;
    await refresh(a);
    await refresh(b);
    const runsA = await recordRuns(a);
    const runsB = await recordRuns(b);
    const workflowRows = async (t: Tenant) =>
      partOf(await fingerprint(t), (table) => table.startsWith('tenant.workflow_'));
    const beforeA = await workflowRows(a);
    const beforeB = await workflowRows(b);
    // In B, A's record id and version (the type id is the same in both by construction).
    await plantEvent(b, b.ids.sharedTypeId, a.ids.recordId, a.ids.recordVersion);
    // In A, B's record id and version.
    await plantEvent(a, a.ids.sharedTypeId, b.ids.recordId, b.ids.recordVersion);
    const ran = await runJobs();
    expect(ran.filter((r) => r.job === 'workflows.trigger').length).toBeGreaterThanOrEqual(2);
    expect(ran.every((r) => r.outcome === 'done' || r.outcome === 'skipped')).toBe(true);
    expect(await recordRuns(a)).toEqual(runsA);
    expect(await recordRuns(b)).toEqual(runsB);
    // No run, step run, definition or usage row was written in either tenant.
    expect(changed(beforeA, await workflowRows(a))).toEqual([]);
    expect(changed(beforeB, await workflowRows(b))).toEqual([]);
  }, 60_000);
});

describe('K1 case 5: B reads A’s runs, step runs, approvals, hooks or usage through every procedure of 4.5 and gets nothing', () => {
  it('K1 case 5: B reads A’s runs, step runs, approvals, hooks or usage through every procedure of 4.5 and gets nothing', async () => {
    const { a, b } = w;
    await refresh(a);
    await refresh(b);
    const onB = { host: b.ids.host, cookie: b.owner.cookie };
    const beforeA = await fingerprint(a);
    /** B's owner calls `path` with `input`; the answer holds nothing of A but what was sent. */
    const fromB = async (path: string, input: unknown, status: number) => {
      const res = await callAs(app, onB, path, input);
      expect(res.status, `${path} ${JSON.stringify(input)}: ${JSON.stringify(res.data)}`).toBe(
        status,
      );
      expect(leaksOf(res.data, a, sentIds(input)), path).toEqual([]);
      return res.data;
    };
    const aRun = { runId: a.ids.runId };

    // workflows.*: A's workflow, run and record name nothing in B's tenant.
    const listed = (await fromB('workflows.list', undefined, 200)) as {
      items: { id: string }[];
      usage: { month: Record<string, number>; today: { emails: number } };
    };
    expect(listed.items.map((i) => i.id)).toContain(b.ids.workflowId);
    expect(listed.items.map((i) => i.id)).not.toContain(a.ids.workflowId);
    // The usage is B's own: the sums of B's rows of the month.
    const [sums] = await asTableOwner(
      b.ids.tenantId,
      `select coalesce(sum(runs), 0)::int as runs, coalesce(sum(calls), 0)::int as calls,
              coalesce(sum(skipped_limit), 0)::int as "skippedLimit",
              coalesce(sum(skipped_chain), 0)::int as "skippedChain"
         from tenant.workflow_usage
        where tenant_id = $1::uuid
          and day >= date_trunc('month', (now() at time zone 'utc'))::date`,
      [b.ids.tenantId],
    );
    expect(listed.usage.month).toEqual(sums);
    const byWorkflow = (await fromB('workflows.runs', { workflowId: a.ids.workflowId }, 200)) as {
      items: unknown[];
    };
    expect(byWorkflow.items).toEqual([]);
    const all = (await fromB('workflows.runs', { limit: 50 }, 200)) as {
      items: { id: string }[];
    };
    expect(all.items.map((r) => r.id)).not.toContain(a.ids.runId);
    expect(all.items.map((r) => r.id)).toContain(b.ids.runId);
    await fromB('workflows.runGet', aRun, 404);
    await fromB('workflows.cancel', aRun, 404);
    expect(await fromB('workflows.cancel', { workflowId: a.ids.workflowId }, 200)).toEqual({
      cancelled: 0,
    });
    await fromB('workflows.retry', aRun, 404);
    const click = (workflowId: string, recordId: string) => ({
      workflowId,
      recordId,
      commandId: newId(),
    });
    await fromB('workflows.start', click(a.ids.workflowId, a.ids.recordId), 404);
    await fromB('workflows.start', click(a.ids.workflowId, b.ids.recordId), 404);
    // B's own button workflow on A's record (the type id is the same in both): B reads no such record.
    await fromB('workflows.start', click(b.ids.workflowId, a.ids.recordId), 403);
    const step = newId();
    await fromB(
      'workflows.check',
      {
        id: a.ids.workflowId,
        body: {
          name: { en: 'K1 case 5' },
          enabled: false,
          trigger: {
            kind: 'record',
            typeId: a.ids.typeId,
            on: ['updated'],
            fields: [a.ids.fieldId],
          },
          runAs: { kind: 'role', roleId: a.ids.roleId },
          start: step,
          steps: [{ id: step, type: 'condition', when: { formula: '1 = 1' } }],
        },
      },
      200,
    );

    // approvals.*: A's approval is no approval of B's owner.
    for (const filter of ['open', 'decided'] as const) {
      const page = await fromB('approvals.list', { filter }, 200);
      expect(JSON.stringify(page)).not.toContain(a.ids.approvalId);
    }
    await fromB('approvals.get', { id: a.ids.approvalId }, 404);
    for (const decision of ['approve', 'reject'] as const) {
      await fromB('approvals.decide', { id: a.ids.approvalId, decision, commandId: newId() }, 404);
    }

    // workflowHooks.*: A's workflow lists no endpoint in B; A's hook is not B's.
    expect(await fromB('workflowHooks.list', { workflowId: a.ids.workflowId }, 200)).toEqual({
      items: [],
      mayIssue: false,
    });
    await fromB('workflowHooks.create', { id: newId(), workflowId: a.ids.workflowId }, 404);
    await fromB('workflowHooks.rotate', { id: a.ids.hookId }, 404);
    await fromB('workflowHooks.remove', { id: a.ids.hookId }, 404);

    // Nothing of A changed: its runs, step runs, approvals, hooks and usage are as they were.
    expect(changed(beforeA, await fingerprint(a))).toEqual([]);
  }, 60_000);
});

describe('K1 case 6: an approval of A is decided neither by a member of A who is not an assignee nor by a member of B with the same user id', () => {
  /** The approval of `t` with its assignees, as text. */
  async function approvalRows(t: Tenant): Promise<string> {
    const rows = await asTableOwner(
      t.ids.tenantId,
      `select a::text as row from tenant.workflow_approvals a
        where a.tenant_id = $1::uuid and a.id = $2::uuid
       union all
       (select m::text from tenant.workflow_approval_assignees m
         where m.tenant_id = $1::uuid and m.approval_id = $2::uuid order by m.user_id)`,
      [t.ids.tenantId, t.ids.approvalId],
    );
    return rows.map((r) => String(r.row)).join('|');
  }

  it('a non-assignee of A and the same user id signed in on B get NOT_FOUND; nothing changes', async () => {
    const { a, b, dual } = w;
    // The member of both tenants becomes an assignee of A's approval (as the step would add them).
    await asTableOwner(
      a.ids.tenantId,
      `insert into tenant.workflow_approval_assignees (tenant_id, approval_id, user_id, added_by)
       values ($1::uuid, $2::uuid, $3::uuid, 'step') on conflict do nothing`,
      [a.ids.tenantId, a.ids.approvalId, dual.userId],
    );
    const memberOfA = await signInAs(a.memberEmail, a.ids.host);
    expect(memberOfA.userId).toBe(a.ids.memberId);
    const dualOnB = await signInAs(dual.email, b.ids.host);
    expect(dualOnB.userId).toBe(dual.userId);

    const rowsA = await approvalRows(a);
    expect(rowsA).toContain('open');
    expect(rowsA).toContain(dual.userId);
    expect(rowsA).not.toContain(a.ids.memberId);
    const beforeA = await fingerprint(a);
    const beforeB = await fingerprint(b);

    const attempts: { who: string; host: string; cookie: string }[] = [
      { who: "A's member who is not an assignee", host: a.ids.host, cookie: memberOfA.cookie },
      { who: 'the same user id signed in on B', host: b.ids.host, cookie: dualOnB.cookie },
    ];
    for (const { who, host, cookie } of attempts) {
      for (const decision of ['approve', 'reject'] as const) {
        const input = { id: a.ids.approvalId, decision, commandId: newId() };
        const res = await callAs(app, { host, cookie }, 'approvals.decide', input);
        expect(res.status, `${who} ${decision}s: ${JSON.stringify(res.data)}`).toBe(404);
        expect(leaksOf(res.data, a, sentIds(input)), who).toEqual([]);
      }
      const got = await callAs(app, { host, cookie }, 'approvals.get', { id: a.ids.approvalId });
      expect(got.status, `${who} reads: ${JSON.stringify(got.data)}`).toBe(404);
      expect(leaksOf(got.data, a, [a.ids.approvalId]), who).toEqual([]);
      for (const filter of ['open', 'decided'] as const) {
        const listed = await callAs(app, { host, cookie }, 'approvals.list', { filter });
        expect(listed.status, `${who} lists ${filter}: ${JSON.stringify(listed.data)}`).toBe(200);
        expect(leaksOf(listed.data, a), who).toEqual([]);
        expect(JSON.stringify(listed.data)).not.toContain(a.ids.approvalId);
      }
    }
    // Nothing of A's approval, and nothing else of A or B, changed.
    expect(await approvalRows(a)).toBe(rowsA);
    expect(changed(beforeA, await fingerprint(a))).toEqual([]);
    expect(changed(beforeB, await fingerprint(b))).toEqual([]);

    // The same user, on A's host, is an assignee there: the refusals were the boundary's.
    const onA = { host: a.ids.host, cookie: dual.onA.cookie };
    const got = await callAs(app, onA, 'approvals.get', { id: a.ids.approvalId });
    expect(got.status, JSON.stringify(got.data)).toBe(200);
    expect((got.data as { assignees: { id: string }[] }).assignees.map((p) => p.id)).toContain(
      dual.userId,
    );
    const decided = await callAs(app, onA, 'approvals.decide', {
      id: a.ids.approvalId,
      decision: 'reject',
      commandId: newId(),
    });
    expect(decided.status, JSON.stringify(decided.data)).toBe(200);
    expect(decided.data).toEqual({ state: 'rejected' });
    expect(changed(beforeB, await fingerprint(b))).toEqual([]);
  }, 60_000);
});

/** The endpoint `createHook` made for `t`. */
function endpointOf(t: Tenant): { id: string; secret: string } {
  const found = endpoints.get(t.ids.tenantId);
  if (!found) throw new Error(`no endpoint of ${t.sentinel}`);
  return found;
}

/** `POST /api/hooks/<hookId>` on `host` with `body` and the signature header `signature`. */
function postHook(
  host: string,
  hookId: string,
  body: string,
  signature: string,
): Promise<Response> {
  return app.fetch(
    new Request(`https://${host}/api/hooks/${hookId}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', [SIGNATURE_HEADER]: signature },
      body,
    }),
  );
}

/** The runs of `t` an incoming call started, as `id`. */
async function webhookRuns(t: Tenant): Promise<string[]> {
  const rows = await asTableOwner(
    t.ids.tenantId,
    `select id::text as id from tenant.workflow_runs
      where tenant_id = $1::uuid and trigger_kind = 'webhook' order by started_at, id`,
    [t.ids.tenantId],
  );
  return rows.map((r) => String(r.id));
}

describe('K1 case 7: an incoming call names no hook of another tenant', () => {
  it('A’s hook id on B’s host is 404 and starts no run in A or B; B’s secret on A’s host is 404', async () => {
    const { a, b } = w;
    const hookA = endpointOf(a);
    const hookB = endpointOf(b);
    const beforeA = await fingerprint(a);
    const beforeB = await fingerprint(b);
    const body = JSON.stringify({ note: `${a.sentinel} call` });
    const signedA = signWebhookBody(hookA.secret, body, new Date());
    const refused: [string, Response][] = [
      ["A's hook id on B's host", await postHook(b.ids.host, hookA.id, body, signedA)],
      ["A's world hook on B's host", await postHook(b.ids.host, a.ids.hookId, body, signedA)],
      [
        "A's hook on A's host signed with B's secret",
        await postHook(a.ids.host, hookA.id, body, signWebhookBody(hookB.secret, body, new Date())),
      ],
      [
        "B's hook id on A's host signed with B's secret",
        await postHook(a.ids.host, hookB.id, body, signWebhookBody(hookB.secret, body, new Date())),
      ],
    ];
    for (const [who, res] of refused) {
      expect(res.status, who).toBe(404);
      const text = await res.text();
      expect(leaksOf(text, a, [hookA.id, a.ids.hookId]), who).toEqual([]);
      expect(leaksOf(text, b, [hookB.id]), who).toEqual([]);
    }
    expect(await webhookRuns(a)).toEqual([]);
    expect(await webhookRuns(b)).toEqual([]);
    expect(changed(beforeA, await fingerprint(a))).toEqual([]);
    expect(changed(beforeB, await fingerprint(b))).toEqual([]);

    // The same call on A's host is accepted and starts one run in A, none in B.
    const accepted = await postHook(a.ids.host, hookA.id, body, signedA);
    expect(accepted.status, await accepted.clone().text()).toBe(202);
    const { runId } = (await accepted.json()) as { runId: string };
    expect(await webhookRuns(a)).toEqual([runId]);
    expect(await webhookRuns(b)).toEqual([]);
    expect(changed(beforeB, await fingerprint(b))).toEqual([]);
  }, 60_000);
});

describe('K1 case 8: a signed call is accepted once and only while fresh', () => {
  it('a replay within 10 minutes starts no second run, also re-formatted; 301 seconds old is refused', async () => {
    const { a, b } = w;
    const hook = endpointOf(a);
    const body = JSON.stringify({ note: `${a.sentinel} once` });
    const signature = signWebhookBody(hook.secret, body, new Date());
    const first = await postHook(a.ids.host, hook.id, body, signature);
    expect(first.status, await first.clone().text()).toBe(202);
    const runs = await webhookRuns(a);
    const beforeA = await fingerprint(a);
    const beforeB = await fingerprint(b);
    const [t, v1] = signature.split(',') as [string, string];
    for (const replay of [signature, `${v1},${t}`, ` ${t} , ${v1} `, `${t},${v1},x=1`]) {
      const res = await postHook(a.ids.host, hook.id, body, replay);
      expect(res.status, replay).toBe(404);
    }
    // Signed 301 seconds ago, never sent before: refused.
    const old = JSON.stringify({ note: `${a.sentinel} late` });
    const late = signWebhookBody(hook.secret, old, new Date(Date.now() - 301_000));
    expect((await postHook(a.ids.host, hook.id, old, late)).status).toBe(404);
    expect(await webhookRuns(a)).toEqual(runs);
    expect(changed(beforeA, await fingerprint(a))).toEqual([]);
    expect(changed(beforeB, await fingerprint(b))).toEqual([]);
  }, 60_000);
});

describe('K1 case 9: nobody renews the secret of an address of another tenant', () => {
  it('B gets NOT_FOUND for A’s address and changes nothing; each renews their own', async () => {
    const { a, b } = w;
    const on = (t: Tenant) => ({ host: t.ids.host, cookie: t.owner.cookie });
    const before = { a: await fingerprint(a), b: await fingerprint(b) };
    const input = { id: endpointOf(a).id };
    const refused = await callAs(app, on(b), 'workflowHooks.rotate', input);
    expect(refused.status, JSON.stringify(refused.data)).toBe(404);
    expect(leaksOf(refused.data, a, sentIds(input))).toEqual([]);
    expect(changed(before.a, await fingerprint(a))).toEqual([]);
    expect(changed(before.b, await fingerprint(b))).toEqual([]);
    // The same call is answered to whom the address belongs: the refusal was the boundary's.
    const body = JSON.stringify({ note: `${a.sentinel} renewed` });
    for (const t of [a, b]) {
      const { id } = endpointOf(t);
      const res = await callAs(app, on(t), 'workflowHooks.rotate', { id });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const { secret } = res.data as { secret: string };
      const signed = signWebhookBody(secret, body, new Date());
      expect((await postHook(t.ids.host, id, body, signed)).status).toBe(202);
    }
  }, 60_000);
});
