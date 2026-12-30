// The job `files.scan { fileId }` (step T03S16; design part 3, D13 and 4.6): run twice it gives
// one verdict; EICAR is `infected` and its bytes are removed at once; a scanner that keeps
// answering `pending` is asked again with growing, capped delays and nothing is written, and a
// file still `scanning` 24 hours after it was created becomes `failed` without its bytes; the
// scanner is never asked inside a transaction; a payload naming no `scanning` file of the run's
// tenant (another tenant's file included) changes nothing. Then the job as the queue runs it.
import { commitChange, getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { configureJobs, jobByName, jobEvent, registeredJobs, registeredSchedules } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ObjectStore, objectStore } from '../../src/adapters/object-store.ts';
import { EICAR_TEST_STRING, type ScanResult } from '../../src/adapters/scan.ts';
import { registerServerJobs } from '../../src/index.ts';
import {
  FILES_SCAN_JOB,
  FILES_SWEEP_EVERY_SECONDS,
  FILES_SWEEP_JOB,
  registerFileJobs,
  SCAN_RETRY_SECONDS,
  scanDelaySeconds,
  scanUpload,
} from '../../src/jobs/file-jobs.ts';
import { FILES_SCAN_JOB as QUEUED_BY_UPLOAD } from '../../src/procedures/files.ts';
import {
  contextOf,
  corePlan,
  fileRow,
  fileState,
  hasBytes,
  inTenant,
  writesOf,
} from './jobs-support.ts';
import { useLocalStore } from './support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  resetJobs();
  configureJobs({});
  vi.restoreAllMocks();
});

let store: ObjectStore;
beforeEach(() => {
  useLocalStore();
  store = objectStore() as ObjectStore;
});
afterEach(() => vi.unstubAllEnvs());

describe('the file jobs', () => {
  afterAll(() => resetJobs());

  it('are defined once: files.scan on interactive, files.sweep on bulk every day, feature core', () => {
    resetJobs();
    registerServerJobs();
    registerServerJobs();
    registerFileJobs();
    expect(jobByName(FILES_SCAN_JOB)).toMatchObject({ queue: 'interactive', feature: 'core' });
    expect(jobByName(FILES_SWEEP_JOB)).toMatchObject({ queue: 'bulk', feature: 'core' });
    const names = registeredJobs().map((j) => j.name);
    expect(names.filter((n) => n === FILES_SCAN_JOB)).toHaveLength(1);
    expect(names.filter((n) => n === FILES_SWEEP_JOB)).toHaveLength(1);
    expect(registeredSchedules().filter((s) => s.name === FILES_SWEEP_JOB)).toEqual([
      { name: FILES_SWEEP_JOB, job: jobByName(FILES_SWEEP_JOB), everySeconds: 86_400 },
    ]);
    expect(FILES_SWEEP_EVERY_SECONDS).toBe(86_400);
    // The name the upload queues is the job's name.
    expect(QUEUED_BY_UPLOAD).toBe(FILES_SCAN_JOB);
  });

  it('wait 5, 15, 60, then 300 seconds between questions to a scanner that answers pending', () => {
    expect(SCAN_RETRY_SECONDS).toEqual([5, 15, 60, 300]);
    expect([0, 4.9, 5, 19.9, 20, 79.9, 80, 380, 86_000].map(scanDelaySeconds)).toEqual([
      5, 5, 15, 15, 60, 60, 300, 300, 300,
    ]);
  });
});

describe('the handler of files.scan', () => {
  let tenant: TestTenant;
  let other: TestTenant;
  let db: TenantDb;

  beforeAll(async () => {
    tenant = await createTestTenant();
    other = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
  }, 60_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
    await purgeTenant(other.tenantId);
  });

  const auditOf = (fileId: string) =>
    inTenant<{ action: string }>(
      tenant,
      `select action from tenant.audit_log where object_id = $1 order by at, id`,
      [fileId],
    );
  const scannedOf = (fileId: string) =>
    inTenant<{ payload: unknown }>(
      tenant,
      `select payload from tenant.outbox where topic = 'files.scanned'
        and payload->>'fileId' = $1 order by created_at`,
      [fileId],
    );

  it('run twice for one delivery gives one verdict: clean, the bytes kept', async () => {
    const fileId = await fileRow(tenant, store, { status: 'scanning', bytes: 'a plain text file' });
    const ctx = contextOf(FILES_SCAN_JOB, db, { fileId });
    expect(await scanUpload(ctx)).toBeUndefined();
    expect(await fileState(tenant, fileId)).toEqual({
      status: 'clean',
      deleted: false,
      scanned: true,
      scan_detail: null,
    });
    const writes = await writesOf(tenant);
    expect(await scanUpload(ctx)).toBeUndefined();
    expect(await writesOf(tenant)).toEqual(writes);
    expect((await auditOf(fileId)).map((r) => r.action)).toEqual(['file.scan']);
    expect((await scannedOf(fileId)).map((r) => r.payload)).toEqual([{ fileId, status: 'clean' }]);
    expect(await hasBytes(store, tenant, fileId)).toBe(true);
  });

  it('EICAR is infected and its bytes are removed in the same run', async () => {
    const fileId = await fileRow(tenant, store, {
      status: 'scanning',
      bytes: `head ${EICAR_TEST_STRING} tail`,
    });
    const ctx = contextOf(FILES_SCAN_JOB, db, { fileId });
    expect(await scanUpload(ctx)).toBeUndefined();
    expect(await fileState(tenant, fileId)).toEqual({
      status: 'infected',
      deleted: true,
      scanned: true,
      scan_detail: 'EICAR test file',
    });
    expect(await hasBytes(store, tenant, fileId)).toBe(false);
    expect((await auditOf(fileId)).map((r) => r.action)).toEqual([
      'file.scan',
      'file.bytes.remove',
    ]);
    expect((await scannedOf(fileId)).map((r) => r.payload)).toEqual([
      { fileId, status: 'infected' },
    ]);
    // Again: one verdict, nothing more.
    const writes = await writesOf(tenant);
    expect(await scanUpload(ctx)).toBeUndefined();
    expect(await writesOf(tenant)).toEqual(writes);
  });

  it('asks a pending scanner again with growing, capped delays; 24 hours on, the file is failed without its bytes', async () => {
    const fileId = await fileRow(tenant, store, { status: 'scanning' });
    let asked = 0;
    const scan = async (): Promise<ScanResult> => {
      asked++;
      return { verdict: 'pending' };
    };
    const t0 = Date.now();
    let now = t0;
    const ctx = contextOf(FILES_SCAN_JOB, db, { fileId }, { createdAt: new Date(t0) });
    const writes = await writesOf(tenant);
    const delays: number[] = [];
    for (let n = 0; n < 7; n++) {
      const result = await scanUpload(ctx, { scan, now: () => new Date(now) });
      const after = (result as { again: { afterSeconds: number } }).again.afterSeconds;
      delays.push(after);
      now += after * 1000;
    }
    expect(asked).toBe(7);
    expect(delays).toEqual([5, 15, 60, 300, 300, 300, 300]);
    // A pending answer writes nothing: the row, the audit log and the outbox are as they were.
    expect(await writesOf(tenant)).toEqual(writes);
    expect(await fileState(tenant, fileId)).toMatchObject({ status: 'scanning', scanned: false });

    // The file is now 24 hours old and the scanner still has no answer.
    await inTenant(
      tenant,
      `update tenant.file_objects set created_at = now() - interval '24 hours 1 minute'
        where id = $1::uuid`,
      [fileId],
    );
    expect(await scanUpload(ctx, { scan })).toBeUndefined();
    expect(asked).toBe(8);
    expect(await fileState(tenant, fileId)).toEqual({
      status: 'failed',
      deleted: true,
      scanned: true,
      scan_detail: 'no verdict within 24 hours',
    });
    expect(await hasBytes(store, tenant, fileId)).toBe(false);
    expect((await scannedOf(fileId)).map((r) => r.payload)).toEqual([{ fileId, status: 'failed' }]);
  });

  it('a file a record holds is kept without a verdict, with no scanner and with a silent one', async () => {
    const attached = await fileRow(tenant, store, {
      status: 'scanning',
      age: '25 hours',
      attached: true,
    });
    const writes = await writesOf(tenant);
    vi.stubEnv('FILES_SCAN', 'guard-duty');
    expect(await scanUpload(contextOf(FILES_SCAN_JOB, db, { fileId: attached }))).toBeUndefined();
    const silent = async (): Promise<ScanResult> => ({ verdict: 'pending', detail: 'FAILED' });
    expect(
      await scanUpload(contextOf(FILES_SCAN_JOB, db, { fileId: attached }), { scan: silent }),
    ).toBeUndefined();
    expect(await writesOf(tenant)).toEqual(writes);
    expect(await fileState(tenant, attached)).toMatchObject({ status: 'scanning', deleted: false });
    expect(await hasBytes(store, tenant, attached)).toBe(true);

    // Claimed while the scanner is asked: kept as well.
    const claimed = await fileRow(tenant, store, { status: 'scanning', age: '25 hours' });
    await scanUpload(contextOf(FILES_SCAN_JOB, db, { fileId: claimed }), {
      scan: async () => {
        await inTenant(
          tenant,
          `update tenant.file_objects set type_id = $2::uuid, record_id = $2::uuid,
                  field_id = $2::uuid, attached_at = now()
            where id = $1::uuid`,
          [claimed, newId()],
        );
        return { verdict: 'pending' };
      },
    });
    expect(await fileState(tenant, claimed)).toMatchObject({ status: 'scanning', deleted: false });
    expect(await hasBytes(store, tenant, claimed)).toBe(true);

    // Once a scanner is there, its verdict counts, whatever the age.
    vi.stubEnv('FILES_SCAN', 'eicar');
    await scanUpload(contextOf(FILES_SCAN_JOB, db, { fileId: attached }));
    expect(await fileState(tenant, attached)).toMatchObject({ status: 'clean', deleted: false });
  });

  it('a file the scanner can never judge ends as failed in words, kept with its record', async () => {
    const scan = async (): Promise<ScanResult> => ({ verdict: 'pending', detail: 'UNSUPPORTED' });
    const held = await fileRow(tenant, store, { status: 'scanning', attached: true });
    const run = (fileId: string) => scanUpload(contextOf(FILES_SCAN_JOB, db, { fileId }), { scan });
    expect(await run(held)).toBeUndefined();
    expect(await fileState(tenant, held)).toEqual({
      status: 'failed',
      deleted: false,
      scanned: true,
      scan_detail: 'cannot be scanned',
    });
    expect(await hasBytes(store, tenant, held)).toBe(true);
    // One no record holds yet can still be claimed: it waits.
    const free = await fileRow(tenant, store, { status: 'scanning' });
    expect(await run(free)).toMatchObject({ again: {} });
    expect(await fileState(tenant, free)).toMatchObject({ status: 'scanning', deleted: false });
  });

  it('a file a module holds is kept without a verdict like one of a record, also when it was taken meanwhile', async () => {
    const silent = async (): Promise<ScanResult> => ({ verdict: 'pending' });
    const old = { status: 'scanning', age: '25 hours' } as const;
    const held = await fileRow(tenant, store, { ...old, module: true });
    const writes = await writesOf(tenant);
    expect(
      await scanUpload(contextOf(FILES_SCAN_JOB, db, { fileId: held }), { scan: silent }),
    ).toBeUndefined();
    const taken = await fileRow(tenant, store, old);
    await scanUpload(contextOf(FILES_SCAN_JOB, db, { fileId: taken }), {
      scan: async () => {
        await inTenant(
          tenant,
          `update tenant.file_objects set uploaded_by = null, attached_at = now()
            where id = $1::uuid`,
          [taken],
        );
        return silent();
      },
    });
    expect(await writesOf(tenant)).toEqual(writes);
    for (const id of [held, taken]) {
      expect(await fileState(tenant, id)).toMatchObject({ status: 'scanning', deleted: false });
      expect(await hasBytes(store, tenant, id)).toBe(true);
    }
    // Let go of, it is a file of nobody: without a verdict it fails, and its bytes go.
    const letGo = await fileRow(tenant, store, { ...old, module: true, detachedAgo: '1 minute' });
    await scanUpload(contextOf(FILES_SCAN_JOB, db, { fileId: letGo }), { scan: silent });
    expect(await fileState(tenant, letGo)).toMatchObject({ status: 'failed', deleted: true });
  });

  it('a file of a module the scanner can never judge ends as failed with its bytes; one let go meanwhile gets no verdict', async () => {
    const never = async (): Promise<ScanResult> => ({ verdict: 'pending', detail: 'UNSUPPORTED' });
    const held = await fileRow(tenant, store, { status: 'scanning', module: true });
    await scanUpload(contextOf(FILES_SCAN_JOB, db, { fileId: held }), { scan: never });
    expect(await fileState(tenant, held)).toMatchObject({
      status: 'failed',
      deleted: false,
      scan_detail: 'cannot be scanned',
    });
    expect(await hasBytes(store, tenant, held)).toBe(true);
    const letGo = await fileRow(tenant, store, { status: 'scanning', module: true });
    await scanUpload(contextOf(FILES_SCAN_JOB, db, { fileId: letGo }), {
      scan: async () => {
        await inTenant(
          tenant,
          'update tenant.file_objects set detached_at = now() where id = $1::uuid',
          [letGo],
        );
        return never();
      },
    });
    expect(await fileState(tenant, letGo)).toMatchObject({ status: 'scanning', deleted: false });
  });

  it('never asks the scanner inside a transaction', async () => {
    const fileId = await fileRow(tenant, store, { status: 'scanning' });
    let open = 0;
    const read = db.read.bind(db);
    const spy = vi.spyOn(db, 'read').mockImplementation(async (fn) => {
      open++;
      try {
        return await read(fn);
      } finally {
        open--;
      }
    });
    const ctx = contextOf(FILES_SCAN_JOB, db, { fileId });
    const commit = ctx.commit;
    ctx.commit = async (change) => {
      open++;
      try {
        return await commit(change);
      } finally {
        open--;
      }
    };
    const openWhenAsked: number[] = [];
    try {
      await scanUpload(ctx, {
        scan: async () => {
          openWhenAsked.push(open);
          return { verdict: 'infected', detail: 'test' };
        },
      });
    } finally {
      spy.mockRestore();
    }
    expect(openWhenAsked).toEqual([0]);
    expect(await fileState(tenant, fileId)).toMatchObject({ status: 'infected', deleted: true });
  });

  it('an infected file whose object the store cannot remove keeps deleted_at null and the run fails', async () => {
    const fileId = await fileRow(tenant, store, { status: 'scanning' });
    const refusing: ObjectStore = Object.create(store);
    refusing.remove = async () => {
      throw new Error('remove refused');
    };
    const failed = await scanUpload(contextOf(FILES_SCAN_JOB, db, { fileId }), {
      scan: async () => ({ verdict: 'infected', detail: 'test' }),
      store: () => refusing,
    }).then(
      () => 'no error',
      (e: unknown) => (e as Error).message,
    );
    expect(failed).toBe('remove refused');
    // The verdict stands (nothing can claim or serve the file); `deleted_at` says the bytes are
    // still there, so the sweep's rule `bytes_left` removes them later.
    expect(await fileState(tenant, fileId)).toMatchObject({ status: 'infected', deleted: false });
    expect(await hasBytes(store, tenant, fileId)).toBe(true);
  });

  it('a payload naming no scanning file of this tenant asks nothing and writes nothing', async () => {
    const elsewhere = await fileRow(other, store, { status: 'scanning' });
    const clean = await fileRow(tenant, store, { status: 'clean' });
    const uploading = await fileRow(tenant, store, { status: 'uploading' });
    const logo = await fileRow(tenant, store, { status: 'scanning', kind: 'logo' });
    let asked = 0;
    const scan = async (): Promise<ScanResult> => {
      asked++;
      return { verdict: 'infected' };
    };
    const writes = await writesOf(tenant);
    const otherWrites = await writesOf(other);
    for (const payload of [
      { fileId: elsewhere },
      { fileId: elsewhere, tenantId: other.tenantId },
      { fileId: clean },
      { fileId: uploading },
      { fileId: logo },
      { fileId: newId() },
      { fileId: 'not-an-id' },
      { id: elsewhere },
      [elsewhere],
      null,
    ]) {
      expect(await scanUpload(contextOf(FILES_SCAN_JOB, db, payload), { scan })).toBeUndefined();
    }
    expect(asked).toBe(0);
    expect(await writesOf(tenant)).toEqual(writes);
    expect(await writesOf(other)).toEqual(otherWrites);
    expect(await fileState(other, elsewhere)).toMatchObject({ status: 'scanning' });
    expect(await hasBytes(store, other, elsewhere)).toBe(true);
  });

  it('a verdict written meanwhile by another run is kept: the late run writes nothing', async () => {
    const fileId = await fileRow(tenant, store, { status: 'scanning' });
    const ctx = contextOf(FILES_SCAN_JOB, db, { fileId });
    // The first run's verdict lands while the second one is asking the scanner.
    await scanUpload(ctx, {
      scan: async () => {
        await scanUpload(contextOf(FILES_SCAN_JOB, db, { fileId }));
        return { verdict: 'infected', detail: 'late' };
      },
    });
    expect(await fileState(tenant, fileId)).toMatchObject({ status: 'clean', deleted: false });
    expect((await auditOf(fileId)).map((r) => r.action)).toEqual(['file.scan']);
    expect(await hasBytes(store, tenant, fileId)).toBe(true);
  });
});

describe('files.scan run by the queue', () => {
  let tenant: TestTenant;

  beforeAll(async () => {
    tenant = await createTestTenant({ planKey: await corePlan('filesscantest') });
  }, 60_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
    await closeJobsHarness();
    resetJobs();
  }, 30_000);

  /** Queues `files.scan` for each file, as `files.uploadComplete` does. */
  const queueScans = (fileIds: string[]) =>
    commitChange(getTenantDb(tenant.tenantId), {
      actor: { userId: null, staffId: null, requestId: newId() },
      action: 'test.files.complete',
      object: { kind: 'file', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: async () => null,
      audit: () => ({}),
      events: () => fileIds.map((fileId) => jobEvent(FILES_SCAN_JOB, { fileId })),
    });

  it('settles clean and infected files and continues pending ones with again', async () => {
    resetJobs();
    registerServerJobs();
    const clean = await fileRow(tenant, store, { status: 'scanning' });
    const infected = await fileRow(tenant, store, {
      status: 'scanning',
      bytes: EICAR_TEST_STRING,
    });
    await queueScans([clean, infected]);
    const ran = await runJobsUntilIdle({ tenantIds: [tenant.tenantId] });
    expect(ran.filter((r) => r.job === FILES_SCAN_JOB).map((r) => r.outcome)).toEqual([
      'done',
      'done',
    ]);
    expect(await fileState(tenant, clean)).toMatchObject({ status: 'clean', deleted: false });
    expect(await fileState(tenant, infected)).toMatchObject({ status: 'infected', deleted: true });
    expect(await hasBytes(store, tenant, infected)).toBe(false);
    expect(await runJobsUntilIdle({ tenantIds: [tenant.tenantId] })).toEqual([]);

    // A scanner without an answer: the run ends with `again` and the file stays `scanning`.
    resetJobs();
    registerFileJobs({ scan: { scan: async () => ({ verdict: 'pending' }) } });
    const waiting = await fileRow(tenant, store, { status: 'scanning' });
    await queueScans([waiting]);
    const pending = await runJobsUntilIdle({ tenantIds: [tenant.tenantId] });
    expect(pending.filter((r) => r.job === FILES_SCAN_JOB).map((r) => r.outcome)).toEqual([
      'again',
    ]);
    expect(await fileState(tenant, waiting)).toMatchObject({ status: 'scanning', deleted: false });
  }, 60_000);
});
