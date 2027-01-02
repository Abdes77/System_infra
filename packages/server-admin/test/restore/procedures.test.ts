// The staff API of a tenant restore and its staff job (docs/design/part-38.md §2.13, §2.14, §4.1,
// §4.6; TRST1S08). Through `adminTestApp` (fake staff sessions of `owner` and `support`; the
// audit rows the app writes are collected): a preview, the job `staff.tenant_restore.run` run to
// `done`, then the start of it and the job to `done`; every error code of design 4.1 once; what
// `support` may do; the staff audit rows of preview, start and cancel and none of get and list; a
// swap over the worker's transaction limit leaving `needs_command`; the job refusing a run of
// another tenant (`wrong_tenant`) and ending a run `failed` `feature_off`; `tenants.delete`
// refusing `restore_open` and deleting the run rows of a closed tenant. One capture for the file
// (tag `admin-restore-procedures`), dropped in `afterAll` with every run copy of the tag.
import { AUDIT_LOG_SOURCE, type Change, commitChange, getTenantDb, setDbRole } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { jobEvent } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { StaffAuditEntry } from '../../src/audit.ts';
import { registerStaffJobs } from '../../src/jobs/index.ts';
import {
  RESTORE_JOB_BUDGET_MS,
  runTenantRestoreJob,
  setRestoreRuntime,
  TENANT_RESTORE_JOB,
} from '../../src/jobs/tenant-restore.ts';
import {
  advanceRun,
  cancelRun,
  failRun,
  loadRestoreRun,
  type RestoreRun,
  requestRun,
} from '../../src/restore/engine.ts';
import { registerRestoreReplay } from '../../src/restore/replay.ts';
import { restoreSource } from '../../src/restore/source.ts';
import { type AdminCallResult, adminTestApp, createStaffUser } from '../../src/testing.ts';
import { useOwnWork } from '../staff-tasks/beside.ts';
import {
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from './support.ts';
import { onTenant } from './swap-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const kit = restoreKit('admin-restore-procedures');
const HOOK_MS = 120_000;
const CASE_MS = 60_000;
const REASON = 'procedures test restore';
const STOP = new Set(['done', 'failed', 'cancelled', 'needs_command']);

let owner: RestoreStaff;
let supportId = '';
/** T: the whole path; E: the errors; N: needs_command; O: feature off; X: another tenant; D: delete. */
let t: RestoreTestTenant;
let e: RestoreTestTenant;
let n: RestoreTestTenant;
let o: RestoreTestTenant;
let x: RestoreTestTenant;
let d: RestoreTestTenant;
let at: Date;
let txLimitBefore: string | undefined;

/** The audit rows the app wrote, by row id (the app writes a recorded row once more). */
const written = new Map<string, StaffAuditEntry>();
const supportWritten = new Map<string, StaffAuditEntry>();
const collect = (into: Map<string, StaffAuditEntry>) => async (entry: StaffAuditEntry) =>
  void into.set(entry.id, entry);

let api: ReturnType<typeof adminTestApp>;
let supportApi: ReturnType<typeof adminTestApp>;

const sql = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The answer's error body: `{ code, status, data }`. */
const body = (res: AdminCallResult) =>
  res.data as { code?: string; status?: number; data?: Record<string, unknown> };

/** Expects `VALIDATION` with exactly one issue `{ path, code }`. */
function expectIssue(res: AdminCallResult, path: string, code: string): void {
  expect(res.status, JSON.stringify(res.data)).toBe(422);
  expect(body(res).code).toBe('VALIDATION');
  expect(body(res).data?.issues).toEqual([{ path, code }]);
}

/** Switches the tenant's feature `tenant_restore` on or off with `overrides.setFeature`. */
async function setFeature(tenantId: string, enabled: boolean | null): Promise<void> {
  const res = await api.call('overrides.setFeature', { tenantId, key: 'tenant_restore', enabled });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
}

/** How often `drive` looks again while the run goes on (`again` comes back after one second). */
const POLL_MS = 200;
/** How long `drive` waits in all between its looks: 40 waits of 1.1 s, as before. */
const DRIVE_WAIT_MS = 40 * 1_100;

/** Runs the tenant's jobs until the run stops, looking again every `POLL_MS`. */
async function drive(tenantId: string, runId: string): Promise<RestoreRun> {
  for (let waited = 0; ; waited += POLL_MS) {
    await runJobsUntilIdle({ tenantIds: [tenantId] });
    const run = (await loadRestoreRun(runId)) as RestoreRun;
    if (STOP.has(run.state)) return run;
    if (waited >= DRIVE_WAIT_MS) break;
    await sleep(POLL_MS);
  }
  throw new Error(`the run ${runId} did not stop`);
}

/** A run row written as the migrator (the errors' fixtures): a dry run unless `previewId`. */
async function insertRun(
  tenantId: string,
  fields: { state?: string; finishedAt?: Date | null; report?: object; previewId?: string } = {},
): Promise<string> {
  const id = newId();
  await sql(
    `insert into platform.tenant_restore_runs
       (id, tenant_id, at, dry_run, preview_id, reason, requested_by, via, state, report, finished_at)
     values ($1::uuid, $2::uuid, $3::timestamptz, $4, $5::uuid, $6, $7::uuid, 'api', $8,
             $9::text::jsonb, $10::timestamptz)`,
    [
      id,
      tenantId,
      at.toISOString(),
      fields.previewId === undefined,
      fields.previewId ?? null,
      REASON,
      owner.staffId,
      fields.state ?? 'requested',
      JSON.stringify(fields.report ?? {}),
      fields.finishedAt === undefined ? null : (fields.finishedAt?.toISOString() ?? null),
    ],
  );
  return id;
}

/** Writes the staff job's event naming `runId` into tenant `tenantId`, as the admin role. */
async function writeJobEvent(tenantId: string, runId: string): Promise<void> {
  const change: Change<null> = {
    actor: { userId: null, staffId: owner.staffId, requestId: newId() },
    action: 'test.restore.job',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => null,
    audit: () => ({}),
    events: () => [jobEvent(TENANT_RESTORE_JOB, { runId })],
  };
  await commitChange(getTenantDb(tenantId, 'admin'), change);
}

/** Every column of a run as text. */
const runRow = async (runId: string): Promise<string> =>
  (
    await sql<{ row: string }>(
      'select to_jsonb(r)::text as row from platform.tenant_restore_runs r where id = $1::uuid',
      [runId],
    )
  )[0]?.row ?? '';

const audited = (procedure: string) =>
  [...written.values()].filter((entry) => entry.procedure === procedure);

useOwnWork(() => [t, e, n, o, x, d].map(({ tenantId }) => tenantId));
beforeAll(async () => {
  await kit.cleanUp();
  txLimitBefore = process.env.TENANT_TX_LIMIT_MS;
  // As `pnpm seed:platform` does: the key exists, so `overrides.setFeature` may name it.
  await sql('insert into platform.features (key) values ($1) on conflict do nothing', [
    'tenant_restore',
  ]);
  owner = await restoreStaffOwner();
  supportId = (await createStaffUser('support', { enrolled: false })).staffId;
  [t, e, n, o, x, d] = await Promise.all([
    seedRestoreTenant('t'),
    seedRestoreTenant('e'),
    seedRestoreTenant('n'),
    seedRestoreTenant('o'),
    seedRestoreTenant('x'),
    seedRestoreTenant('d'),
  ]);
  api = adminTestApp({
    session: { staffId: owner.staffId, roleKey: 'owner', secondFactor: true },
    audit: collect(written),
  });
  supportApi = adminTestApp({
    session: { staffId: supportId, roleKey: 'support', secondFactor: true },
    audit: collect(supportWritten),
  });
  for (const tenant of [t, e, n, x, d]) await setFeature(tenant.tenantId, true);
  await setFeature(o.tenantId, false);
  const takenAt = new Date(Date.now() - 180_000);
  at = new Date(takenAt.getTime() + 30_000);
  await kit.capture(takenAt);
  setRestoreRuntime({ source: kit.source });
  // The admin process's role: the staff job's event is queued from staff code only.
  setDbRole('admin');
  resetJobs();
  registerStaffJobs();
}, HOOK_MS);

afterAll(async () => {
  setRestoreRuntime({});
  setDbRole('client');
  if (txLimitBefore === undefined) delete process.env.TENANT_TX_LIMIT_MS;
  else process.env.TENANT_TX_LIMIT_MS = txLimitBefore;
  await closeJobsHarness();
  resetJobs();
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

describe('tenantRestore through the staff API and the staff job', () => {
  let previewId = '';
  let realId = '';

  it(
    'previews, the job runs the dry run to done; starts it, the job runs the real run to done',
    async () => {
      const preview = await api.call('tenantRestore.preview', {
        tenantId: t.tenantId,
        at: at.toISOString(),
        reason: REASON,
      });
      expect(preview.status, JSON.stringify(preview.data)).toBe(200);
      previewId = (preview.data as { runId: string }).runId;
      const requested = await api.call('tenantRestore.get', { runId: previewId });
      expect(requested.status).toBe(200);
      expect(requested.data).toMatchObject({
        id: previewId,
        tenantId: t.tenantId,
        at: at.toISOString(),
        dryRun: true,
        previewId: null,
        state: 'requested',
        reason: REASON,
        requestedBy: owner.staffId,
        via: 'api',
        finishedAt: null,
      });

      const dry = await drive(t.tenantId, previewId);
      expect([dry.state, dry.errorCode]).toEqual(['done', null]);
      const got = await api.call('tenantRestore.get', { runId: previewId });
      expect(got.data).toMatchObject({ state: 'done', dryRun: true, errorCode: null });
      const report = (got.data as { report: Record<string, unknown> }).report;
      expect(typeof report.tables).toBe('object');
      // No URL and no credential in the answer.
      expect(JSON.stringify(got.data)).not.toMatch(/postgres(ql)?:\/\//);

      const start = await api.call('tenantRestore.start', {
        previewRunId: previewId,
        confirmSubdomain: t.subdomain.toUpperCase(),
        confirmAccessChanges: true,
      });
      expect(start.status, JSON.stringify(start.data)).toBe(200);
      realId = (start.data as { runId: string }).runId;
      const real = await drive(t.tenantId, realId);
      expect([real.state, real.errorCode, real.dryRun, real.previewId]).toEqual([
        'done',
        null,
        false,
        previewId,
      ]);
      const after = await api.call('tenantRestore.get', { runId: realId });
      expect(after.data).toMatchObject({
        state: 'done',
        dryRun: false,
        previewId,
        at: at.toISOString(),
        reason: REASON,
        options: { restoreRemovedAccess: false, confirmAccessChanges: true },
      });
      expect((after.data as { swappedAt: string | null }).swappedAt).not.toBeNull();
    },
    CASE_MS,
  );

  it('lists the tenant newest first in pages, and every tenant with the feature on', async () => {
    const all = await api.call('tenantRestore.list', { tenantId: t.tenantId });
    expect(all.status).toBe(200);
    const rows = (all.data as { rows: { id: string }[] }).rows;
    expect(rows.map((r) => r.id)).toEqual([realId, previewId]);
    expect(rows[0]).toEqual({
      id: realId,
      tenantId: t.tenantId,
      at: at.toISOString(),
      dryRun: false,
      state: 'done',
      createdAt: expect.any(String),
      finishedAt: expect.any(String),
    });
    const first = await api.call('tenantRestore.list', { tenantId: t.tenantId, limit: 1 });
    const page = first.data as { rows: { id: string }[]; nextCursor: string | null };
    expect(page.rows.map((r) => r.id)).toEqual([realId]);
    expect(page.nextCursor).not.toBeNull();
    const second = await api.call('tenantRestore.list', {
      tenantId: t.tenantId,
      limit: 1,
      cursor: page.nextCursor,
    });
    expect(second.data).toEqual({
      rows: [expect.objectContaining({ id: previewId })],
      nextCursor: null,
    });
    expectIssue(
      await api.call('tenantRestore.list', { tenantId: t.tenantId, cursor: 'nope!' }),
      'cursor',
      'invalid_cursor',
    );
    expect((await api.call('tenantRestore.list', { limit: 101 })).status).not.toBe(200);

    // Without a tenant: the runs of tenants whose feature is on, never one of O (off).
    const ofO = await insertRun(o.tenantId, { state: 'failed', finishedAt: new Date() });
    const everyOn = await api.call('tenantRestore.list', { limit: 100 });
    expect(everyOn.status).toBe(200);
    const ids = (everyOn.data as { rows: { id: string; tenantId: string }[] }).rows;
    expect(ids.map((r) => r.id)).toEqual(expect.arrayContaining([realId, previewId]));
    expect(ids.map((r) => r.tenantId)).not.toContain(o.tenantId);
    expect(ids.map((r) => r.id)).not.toContain(ofO);
  });

  it(
    'answers every error code of design 4.1',
    async () => {
      const preview = (input: Record<string, unknown>) =>
        api.call('tenantRestore.preview', {
          tenantId: e.tenantId,
          at: at.toISOString(),
          reason: REASON,
          ...input,
        });
      const start = (input: Record<string, unknown>) =>
        api.call('tenantRestore.start', { confirmSubdomain: e.subdomain, ...input });

      expectIssue(await preview({ tenantId: 'not-a-uuid' }), 'tenantId', 'invalid_id');
      expectIssue(await preview({ at: '2026-02-31T10:00:00Z' }), 'at', 'invalid_time');
      expectIssue(await preview({ at: new Date().toISOString() }), 'at', 'at_in_future');
      expectIssue(
        await preview({ at: new Date(Date.now() - 20 * 60_000).toISOString() }),
        'at',
        'at_too_old',
      );
      expectIssue(await preview({ reason: ' ab ' }), 'reason', 'reason_length');
      const before = setRestoreRuntime({ source: restoreSource({ RESTORE_SOURCE: 'none' }) });
      try {
        expectIssue(await preview({}), 'at', 'source_unavailable');
      } finally {
        setRestoreRuntime(before);
      }

      expectIssue(await start({ previewRunId: newId() }), 'previewRunId', 'preview_required');
      const open = await insertRun(e.tenantId);
      expectIssue(await start({ previewRunId: open }), 'previewRunId', 'preview_required');
      const expired = await insertRun(e.tenantId, {
        state: 'done',
        finishedAt: new Date(Date.now() - 25 * 3_600_000),
      });
      expectIssue(await start({ previewRunId: expired }), 'previewRunId', 'preview_expired');
      const finished = await insertRun(e.tenantId, { state: 'done', finishedAt: new Date() });
      expectIssue(
        await start({ previewRunId: finished, confirmSubdomain: `${e.subdomain}x` }),
        'confirmSubdomain',
        'subdomain_mismatch',
      );
      const access = await insertRun(e.tenantId, {
        state: 'done',
        finishedAt: new Date(),
        report: { access: { tenantRolesChanged: [newId()] } },
      });
      expectIssue(
        await start({ previewRunId: access }),
        'confirmAccessChanges',
        'access_review_required',
      );

      // One open run per tenant: the run `open` above is still `requested`.
      const conflict = await preview({});
      expect(conflict.status).toBe(409);
      expect(body(conflict)).toMatchObject({ code: 'CONFLICT', data: { reason: 'run_open' } });

      expectIssue(
        await api.call('tenantRestore.cancel', { runId: finished }),
        'runId',
        'not_cancellable',
      );
      const cancelled = await api.call('tenantRestore.cancel', { runId: open });
      expect(cancelled.status, JSON.stringify(cancelled.data)).toBe(200);
      expect(cancelled.data).toEqual({ state: 'cancelled' });

      const off = await api.call('tenantRestore.preview', {
        tenantId: o.tenantId,
        at: at.toISOString(),
        reason: REASON,
      });
      expect(off.status).toBe(403);
      expect(body(off)).toMatchObject({ code: 'FORBIDDEN', data: { reason: 'feature_off' } });

      const missing = await api.call('tenantRestore.get', { runId: newId() });
      expect(missing.status).toBe(404);
      expect(body(missing).code).toBe('NOT_FOUND');
      expect((await preview({ tenantId: newId() })).status).toBe(404);
      expectIssue(await api.call('tenantRestore.get', { runId: 'x' }), 'runId', 'invalid_id');
    },
    CASE_MS,
  );

  it('refuses preview and start for a tenant another region serves, and writes no run (TS7B-F4)', async () => {
    const finished = await insertRun(e.tenantId, { state: 'done', finishedAt: new Date() });
    /** The ids of the tenant's runs, and of its own log rows about a requested restore. */
    const traces = async () => [
      (
        await sql<{ id: string }>(
          `select id::text as id from platform.tenant_restore_runs where tenant_id = $1::uuid
            order by id`,
          [e.tenantId],
        )
      ).map((r) => r.id),
      (
        await onTenant(e.tenantId, (q) =>
          q(
            `select a.object_id as id from ${AUDIT_LOG_SOURCE} a
              where a.tenant_id = $1::uuid and a.action = 'tenant.restore.requested'
              order by a.object_id`,
            [e.tenantId],
          ),
        )
      ).map((r) => String(r.id)),
    ];
    const inRegion = (region: string) =>
      sql('update platform.tenants set region = $2 where id = $1::uuid', [e.tenantId, region]);
    const before = await traces();
    try {
      await inRegion('na');
      for (const [path, input] of [
        ['tenantRestore.preview', { tenantId: e.tenantId, at: at.toISOString(), reason: REASON }],
        ['tenantRestore.start', { previewRunId: finished, confirmSubdomain: e.subdomain }],
      ] as const) {
        const res = await api.call(path, input);
        expect(res.status, path).toBe(409);
        expect(body(res), path).toMatchObject({
          code: 'CONFLICT',
          data: { reason: 'other_region' },
        });
      }
      expect(await traces()).toEqual(before);
    } finally {
      await inRegion('eu');
    }
    // Back in the EU the same request is taken, and both lists show it (not through the API: a case
    // below counts its audit rows).
    const request = { tenantId: e.tenantId, at, reason: REASON };
    const { runId } = await requestRun(request, owner.actor(), { source: kit.source });
    await cancelRun(runId, owner.actor(), { source: kit.source });
    expect(await traces()).toEqual(before.map((ids) => [...ids, runId].sort()));
  });

  it('refuses every procedure on a tenant whose feature is off', async () => {
    const ofO = await insertRun(o.tenantId);
    try {
      const finishedOfO = await insertRun(o.tenantId, { state: 'done', finishedAt: new Date() });
      for (const [path, input] of [
        ['tenantRestore.preview', { tenantId: o.tenantId, at: at.toISOString(), reason: REASON }],
        ['tenantRestore.start', { previewRunId: finishedOfO, confirmSubdomain: o.subdomain }],
        ['tenantRestore.cancel', { runId: ofO }],
        ['tenantRestore.get', { runId: ofO }],
        ['tenantRestore.list', { tenantId: o.tenantId }],
      ] as const) {
        const res = await api.call(path, input);
        expect(res.status, path).toBe(403);
        expect(body(res), path).toMatchObject({
          code: 'FORBIDDEN',
          data: { reason: 'feature_off' },
        });
      }
      expect((await loadRestoreRun(ofO))?.state).toBe('requested');
    } finally {
      await cancelRun(ofO, owner.actor(), { source: kit.source });
    }
  });

  it('lets support get and list, and refuses it preview, start and cancel without an audit row', async () => {
    expect((await supportApi.call('tenantRestore.get', { runId: previewId })).status).toBe(200);
    const listed = await supportApi.call('tenantRestore.list', { tenantId: t.tenantId });
    expect(listed.status).toBe(200);
    for (const [path, input] of [
      ['tenantRestore.preview', { tenantId: t.tenantId, at: at.toISOString(), reason: REASON }],
      ['tenantRestore.start', { previewRunId: previewId, confirmSubdomain: t.subdomain }],
      ['tenantRestore.cancel', { runId: previewId }],
    ] as const) {
      const res = await supportApi.call(path, input);
      expect(res.status, path).toBe(403);
    }
    expect([...supportWritten.values()]).toEqual([]);
    expect(
      (await sql('select 1 from platform.staff_audit where staff_id = $1::uuid', [supportId]))
        .length,
    ).toBe(0);
  });

  it('leaves a staff audit row for preview, start and cancel, none for get and list', () => {
    const preview = audited('tenantRestore.preview');
    expect(preview.map((r) => [r.target, r.detail])).toEqual([
      [`tenant:${t.tenantId}`, { runId: previewId }],
    ]);
    expect(preview[0]?.input).toMatchObject({ tenantId: t.tenantId, reason: REASON });
    expect(audited('tenantRestore.start').map((r) => [r.target, r.detail])).toEqual([
      [`tenant:${t.tenantId}`, { runId: realId }],
    ]);
    const cancel = audited('tenantRestore.cancel');
    expect(cancel).toHaveLength(1);
    expect(cancel[0]?.target).toBe(`tenant:${e.tenantId}`);
    expect(audited('tenantRestore.get')).toEqual([]);
    expect(audited('tenantRestore.list')).toEqual([]);
    for (const entry of written.values()) expect(entry.staffId).toBe(owner.staffId);
  });

  it(
    'a swap over the worker transaction limit leaves needs_command',
    async () => {
      const preview = await api.call('tenantRestore.preview', {
        tenantId: n.tenantId,
        at: at.toISOString(),
        reason: REASON,
      });
      const dryId = (preview.data as { runId: string }).runId;
      expect((await drive(n.tenantId, dryId)).state).toBe('done');
      const start = await api.call('tenantRestore.start', {
        previewRunId: dryId,
        confirmSubdomain: n.subdomain,
        confirmAccessChanges: true,
      });
      expect(start.status, JSON.stringify(start.data)).toBe(200);
      const runId = (start.data as { runId: string }).runId;
      // Up to the swap under the job's own lease (its event's id), with the usual limit.
      const [event] = await onTenant(n.tenantId, (q) =>
        q(
          `select id::text as id from tenant.outbox
            where tenant_id = $1::uuid and topic = $2 and payload ->> 'runId' = $3`,
          [n.tenantId, `job.${TENANT_RESTORE_JOB}`, runId],
        ),
      );
      const leaseOwner = String(event?.id);
      for (let i = 0; i < 400; i++) {
        const run = (await loadRestoreRun(runId)) as RestoreRun;
        if (run.state === 'swapping') break;
        expect(STOP.has(run.state), `${run.state} ${run.errorCode}`).toBe(false);
        await advanceRun(runId, { leaseOwner, source: kit.source, budgetMs: 0 });
      }
      let slow = true;
      const off = registerRestoreReplay({
        name: 'test.procedures.slow',
        run: async (tx, ctx) => {
          if (slow && ctx.tenantId === n.tenantId) await tx.query('select pg_sleep(2)');
        },
      });
      try {
        process.env.TENANT_TX_LIMIT_MS = '300';
        const waiting = await drive(n.tenantId, runId);
        expect([waiting.state, waiting.swappedAt, waiting.leaseOwner]).toEqual([
          'needs_command',
          null,
          null,
        ]);
      } finally {
        slow = false;
        off();
        if (txLimitBefore === undefined) delete process.env.TENANT_TX_LIMIT_MS;
        else process.env.TENANT_TX_LIMIT_MS = txLimitBefore;
      }
      expectIssue(await api.call('tenantRestore.cancel', { runId }), 'runId', 'not_cancellable');
      // The job does not take a run that waits for the command.
      await writeJobEvent(n.tenantId, runId);
      expect((await drive(n.tenantId, runId)).state).toBe('needs_command');
      // Ended here (nothing live changed): its stage is cleared.
      const ended = await failRun(runId, 'internal', { leaseOwner: newId(), source: kit.source });
      expect(ended).toEqual({ state: 'failed', done: true });
    },
    CASE_MS,
  );

  it('the job ends a run failed feature_off when the tenant feature is off', async () => {
    const runId = await insertRun(o.tenantId);
    await writeJobEvent(o.tenantId, runId);
    const ended = await drive(o.tenantId, runId);
    expect([ended.state, ended.errorCode, ended.finishedAt === null]).toEqual([
      'failed',
      'feature_off',
      false,
    ]);
    const entries = await onTenant(o.tenantId, (q) =>
      q(
        `select action from tenant.audit_log
          where tenant_id = $1::uuid and object_id = $2 order by at`,
        [o.tenantId, runId],
      ),
    );
    expect(entries.map((r) => r.action)).toEqual(['tenant.restore.failed']);
  });

  it('the job given a run of another tenant fails wrong_tenant and leaves that run unchanged', async () => {
    const other = await insertRun(e.tenantId);
    try {
      const was = await runRow(other);
      await writeJobEvent(x.tenantId, other);
      const ran = await runJobsUntilIdle({ tenantIds: [x.tenantId] });
      const outcomes = ran.filter((r) => r.job === TENANT_RESTORE_JOB).map((r) => r.outcome);
      expect(outcomes.length).toBeGreaterThan(0);
      expect(new Set(outcomes)).toEqual(new Set(['failed']));
      expect(ran.every((r) => r.tenantId === x.tenantId)).toBe(true);
      // The code of the failure, from the handler itself.
      await expect(
        runTenantRestoreJob({
          job: TENANT_RESTORE_JOB,
          tenantId: x.tenantId,
          attempt: 1,
          lastAttempt: true,
          signal: new AbortController().signal,
          db: getTenantDb(x.tenantId, 'admin'),
          actor: { userId: null, staffId: null, requestId: 'job:test' },
          event: {
            id: newId(),
            topic: `job.${TENANT_RESTORE_JOB}`,
            payload: { runId: other },
            createdAt: new Date(),
          },
          idempotencyKey: `${TENANT_RESTORE_JOB}:test`,
          commit: async () => {
            throw new Error('the job commits nothing here');
          },
        }),
      ).rejects.toMatchObject({ code: 'wrong_tenant' });
      expect(await runRow(other)).toBe(was);
    } finally {
      await cancelRun(other, owner.actor(), { source: kit.source });
    }
    expect(RESTORE_JOB_BUDGET_MS).toBe(20_000);
  });

  it(
    'tenants.delete refuses a tenant with an open run, then deletes its run rows',
    async () => {
      const dry = await insertRun(d.tenantId, { state: 'done', finishedAt: new Date() });
      const real = await insertRun(d.tenantId, {
        state: 'done',
        finishedAt: new Date(),
        previewId: dry,
      });
      const open = await insertRun(d.tenantId);
      expect((await api.call('tenants.close', { tenantId: d.tenantId })).status).toBe(200);
      const refused = await api.call('tenants.delete', {
        tenantId: d.tenantId,
        confirmSubdomain: d.subdomain,
      });
      expect(refused.status).toBe(409);
      expect(body(refused)).toMatchObject({ code: 'CONFLICT', data: { reason: 'restore_open' } });
      const runsOfD = () =>
        sql('select id from platform.tenant_restore_runs where tenant_id = $1::uuid', [d.tenantId]);
      expect(await runsOfD()).toHaveLength(3);

      await cancelRun(open, owner.actor(), { source: kit.source });
      // An export read during a real run could mix rows from before and after its swap (F12-15).
      const restoring = await insertRun(d.tenantId, { previewId: dry });
      const exported = await api.call('tenants.export', { tenantId: d.tenantId });
      expect(exported.status).toBe(409);
      expect(body(exported)).toMatchObject({ code: 'CONFLICT', data: { reason: 'restore_open' } });
      await cancelRun(restoring, owner.actor(), { source: kit.source });
      const deleted = await api.call('tenants.delete', {
        tenantId: d.tenantId,
        confirmSubdomain: d.subdomain,
      });
      expect(deleted.status, JSON.stringify(deleted.data)).toBe(200);
      expect(await runsOfD()).toEqual([]);
      expect(await loadRestoreRun(real)).toBeNull();
      // The runs of another tenant stay.
      expect(await loadRestoreRun(previewId)).not.toBeNull();
    },
    CASE_MS,
  );
});
