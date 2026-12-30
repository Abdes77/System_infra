// The file kind `report_export` wherever a made file is handled (step T10BS04; design part 10,
// 2.20, 2.21, 4.3 "Server"). `print.outputs.cleanup` removes the bytes of an expired and of a
// failed report output, sets `deleted_at` on their `file_objects` rows (both kinds of made file,
// not `print_output` alone), so `storageBytes` of the usage sweep drops; and `print.outputAttach`
// refuses a report output with `report_not_attachable` before anything changes.
import { commitChange, getTenantDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { configureJobs } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRoleCache } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { objectStore } from '../../src/adapters/object-store.ts';
import { registerServerJobs } from '../../src/index.ts';
import {
  PRINT_OUTPUTS_CLEANUP_JOB,
  printOutputsCleanupRun,
} from '../../src/jobs/print-outputs-cleanup.ts';
import { type OutputRow, readOutput } from '../../src/print/outputs.ts';
import { testApp } from '../../src/testing.ts';
import { sweepTenantUsage } from '../../src/usage-sweep.ts';
import { accessOf, IMAGE_FIELD, inTenant, type PrintWorkspace } from '../print/support.ts';
import {
  DEAL,
  exportWorkspace,
  fileRowOf,
  NAME,
  type ReportRequest,
  reportEnv,
  requestReport,
  STAGE,
} from './support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  configureJobs({});
});

const stubEnv = reportEnv();
let ws: PrintWorkspace;
let app: ReturnType<typeof testApp>;

/** A day of the usage sweep no other run writes. */
const AT = new Date('2033-05-06T10:00:00Z');
const DAY = '2033-05-06';

/** The context of one run of the cleanup, as the runner gives it; commits through commitChange. */
function runContext(tenantId: string): JobContext {
  const db = getTenantDb(tenantId);
  return {
    job: PRINT_OUTPUTS_CLEANUP_JOB,
    tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    remainingMs: () => 20_000,
    db,
    actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
    idempotencyKey: `${PRINT_OUTPUTS_CLEANUP_JOB}:${tenantId}:test`,
    commit: (change) => commitChange(db, change),
  };
}

/** A report output of `userId`, made by its job. */
async function made(userId: string, more: ReportRequest = {}): Promise<OutputRow> {
  const row = await requestReport(ws, userId, { queue: true, ...more });
  await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
  const done = await readOutput(ws.db, row.id);
  if (done?.state !== 'done' || !done.fileId) throw new Error('the report was not made');
  return done;
}

/** The tenant's `storage_bytes` of `DAY` as the usage sweep counts it now. */
async function storageBytes(): Promise<number> {
  await platformApi().job_cursor_set(`usage.sweep:${ws.tenantId}`, '');
  await sweepTenantUsage(ws.tenantId, { now: () => AT });
  const [row] = await withConn('migrator', 'platform', (c) =>
    c.query<{ value: string }>(
      `select value::text as value from platform.usage_daily
        where tenant_id = $1 and day = $2 and metric = 'storage_bytes'`,
      [ws.tenantId, DAY],
    ),
  );
  return Number(row?.value ?? Number.NaN);
}

const bytesOf = async (fileId: string) => {
  try {
    return await objectStore()?.read({ tenantId: ws.tenantId, fileId });
  } catch {
    return null;
  }
};

beforeAll(async () => {
  stubEnv();
  resetJobs();
  registerServerJobs();
  ws = await exportWorkspace();
  app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
  await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
}, 240_000);

beforeEach(() => stubEnv());
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  await closeJobsHarness();
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.usage_daily where tenant_id = $1', [ws.tenantId]),
  );
  resetJobs();
}, 30_000);

describe('print.outputs.cleanup: report files', () => {
  it('removes the bytes of an expired and a failed report output, marks their files deleted, and storage drops', async () => {
    const admin = ws.members.admin.userId;
    const expired = await made(admin);
    const failed = await made(admin, { format: 'xlsx' });
    const expiredFile = expired.fileId as string;
    const failedFile = failed.fileId as string;
    expect(await fileRowOf(ws, expiredFile)).toMatchObject({ kind: 'report_export' });
    expect(await fileRowOf(ws, failedFile)).toMatchObject({ kind: 'report_export' });
    // One past its expiry; the other failed after its object and file row were written.
    await inTenant(
      ws.tenantId,
      `update tenant.print_outputs set expires_at = now() - interval '1 hour'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [ws.tenantId, expired.id],
    );
    await inTenant(
      ws.tenantId,
      `update tenant.print_outputs set state = 'failed', error = 'print_failed'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [ws.tenantId, failed.id],
    );
    const before = await storageBytes();
    expect(before).toBeGreaterThanOrEqual((expired.size ?? 0) + (failed.size ?? 0));

    await printOutputsCleanupRun(runContext(ws.tenantId));

    expect(await readOutput(ws.db, expired.id)).toMatchObject({ state: 'expired' });
    expect(await readOutput(ws.db, failed.id)).toMatchObject({ state: 'failed', fileId: null });
    for (const fileId of [expiredFile, failedFile]) {
      expect(await bytesOf(fileId)).toBeFalsy();
      const row = await fileRowOf(ws, fileId);
      expect(row?.kind).toBe('report_export');
      expect(row?.deleted_at).not.toBeNull();
    }
    expect(await storageBytes()).toBe(before - (expired.size ?? 0) - (failed.size ?? 0));
  });
});

describe('print.outputAttach: a report output', () => {
  it('is report_not_attachable, and nothing changes', async () => {
    const admin = ws.members.admin;
    const output = await made(admin.userId);
    const as = await accessOf(ws, admin.userId);
    const deal = await as.store.create(DEAL, {
      values: { [NAME]: 'Attach target', [STAGE]: 'lead' },
    });
    const answer = await app.as(admin.session, ws.host).call('print.outputAttach', {
      outputId: output.id,
      typeId: DEAL,
      recordId: deal.id,
      fieldId: IMAGE_FIELD,
      expectedVersion: deal.version,
    });
    expect(answer.status, JSON.stringify(answer.data)).toBe(422);
    const data = answer.data as { code: string; data?: { issues?: unknown[] } };
    expect(data.code).toBe('VALIDATION');
    expect(data.data?.issues).toEqual([{ path: 'outputId', code: 'report_not_attachable' }]);
    expect(await readOutput(ws.db, output.id)).toEqual(output);
    expect(await fileRowOf(ws, output.fileId as string)).toMatchObject({
      kind: 'report_export',
      deleted_at: null,
    });
    expect((await as.store.get(DEAL, deal.id))?.version).toBe(deal.version);
  });
});
