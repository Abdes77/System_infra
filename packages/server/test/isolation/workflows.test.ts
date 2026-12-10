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
import { testApp } from '../../src/testing.ts';
import { callAs } from './api.ts';
import {
  asTableOwner,
  changed,
  createWorld,
  fingerprint,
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

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  w = await createWorld(app);
  for (const t of [w.a, w.b]) await publishWatch(t, w);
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
      Object.fromEntries(
        Object.entries(await fingerprint(t)).filter(([table]) =>
          table.startsWith('tenant.workflow_'),
        ),
      );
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
