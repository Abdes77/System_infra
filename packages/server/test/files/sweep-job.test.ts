// The daily job `files.sweep` (step T03S16; design part 3, 4.6): uploads `uploading` for more
// than 24 hours become `failed`; files still `scanning` 24 hours after they were created become
// `failed`; `infected` and `failed` files lose their bytes; attachment files no record claimed
// within 24 hours and files detached more than 30 days ago lose their bytes (`deleted_at` set, the
// row stays); a file `scanning` for more than an hour gets a new `files.scan`. Logos, attached
// files and young files are left alone, and a second run changes nothing. In pages with a time
// slice it continues with `again` and ends in the same state; another tenant is never touched.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ObjectStore, objectStore } from '../../src/adapters/object-store.ts';
import { FILES_SWEEP_JOB, sweepFiles } from '../../src/jobs/file-jobs.ts';
import {
  contextOf,
  type FileSpec,
  type FileState,
  fileRow,
  fileState,
  hasBytes,
  inTenant,
  writesOf,
} from './jobs-support.ts';
import { useLocalStore } from './support.ts';

let store: ObjectStore;
beforeEach(() => {
  useLocalStore();
  store = objectStore() as ObjectStore;
});
afterEach(() => vi.unstubAllEnvs());

/** Every case of the sweep: the file, what it must become, and whether its bytes stay. */
const CASES: Record<string, { spec: FileSpec; after: Partial<FileState>; bytes: boolean }> = {
  oldUpload: {
    spec: { status: 'uploading', age: '25 hours' },
    after: { status: 'failed', deleted: true },
    bytes: false,
  },
  youngUpload: {
    spec: { status: 'uploading', age: '23 hours' },
    after: { status: 'uploading', deleted: false },
    bytes: true,
  },
  scanTimedOut: {
    spec: { status: 'scanning', age: '25 hours' },
    after: { status: 'failed', deleted: true, scanned: true },
    bytes: false,
  },
  scanLost: {
    spec: { status: 'scanning', age: '2 hours' },
    after: { status: 'scanning', deleted: false, scanned: true },
    bytes: true,
  },
  scanAskedRecently: {
    spec: { status: 'scanning', age: '3 hours', scannedAgo: '10 minutes' },
    after: { status: 'scanning', deleted: false },
    bytes: true,
  },
  scanYoung: {
    spec: { status: 'scanning', age: '30 minutes' },
    after: { status: 'scanning', deleted: false, scanned: false },
    bytes: true,
  },
  infectedLeft: {
    spec: { status: 'infected', age: '2 hours' },
    after: { status: 'infected', deleted: true },
    bytes: false,
  },
  failedLeft: {
    spec: { status: 'failed', age: '2 hours' },
    after: { status: 'failed', deleted: true },
    bytes: false,
  },
  failedWhileLinkWorks: {
    spec: { status: 'failed', age: '5 minutes' },
    after: { status: 'failed', deleted: false },
    bytes: true,
  },
  unattached: {
    spec: { status: 'clean', age: '25 hours' },
    after: { status: 'clean', deleted: true },
    bytes: false,
  },
  unattachedYoung: {
    spec: { status: 'clean', age: '23 hours' },
    after: { status: 'clean', deleted: false },
    bytes: true,
  },
  attached: {
    spec: { status: 'clean', age: '40 days', attached: true },
    after: { status: 'clean', deleted: false },
    bytes: true,
  },
  attachedScanning: {
    spec: { status: 'scanning', age: '20 hours', attached: true, scannedAgo: '5 minutes' },
    after: { status: 'scanning', deleted: false },
    bytes: true,
  },
  detachedLongAgo: {
    spec: { status: 'clean', age: '40 days', detachedAgo: '31 days' },
    after: { status: 'clean', deleted: true },
    bytes: false,
  },
  detachedRecently: {
    spec: { status: 'clean', age: '40 days', detachedAgo: '29 days' },
    after: { status: 'clean', deleted: false },
    bytes: true,
  },
  logo: {
    spec: { status: 'clean', age: '40 days', kind: 'logo' },
    after: { status: 'clean', deleted: false },
    bytes: true,
  },
  logoDetached: {
    spec: { status: 'clean', age: '40 days', kind: 'logo', detachedAgo: '31 days' },
    after: { status: 'clean', deleted: false },
    bytes: true,
  },
};

describe('the handler of files.sweep', () => {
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

  /** Writes every case into `t`; answers name -> file id. */
  const seed = async (t: TestTenant) => {
    const ids: Record<string, string> = {};
    for (const [name, c] of Object.entries(CASES)) ids[name] = await fileRow(t, store, c.spec);
    return ids;
  };
  const statesOf = async (t: TestTenant, ids: Record<string, string>) => {
    const out: Record<string, unknown> = {};
    for (const [name, id] of Object.entries(ids)) {
      out[name] = { ...(await fileState(t, id)), bytes: await hasBytes(store, t, id) };
    }
    return out;
  };
  const expectSwept = async (t: TestTenant, ids: Record<string, string>) => {
    for (const [name, c] of Object.entries(CASES)) {
      const id = ids[name] as string;
      expect({ name, ...(await fileState(t, id)) }).toMatchObject({ name, ...c.after });
      expect({ name, bytes: await hasBytes(store, t, id) }).toEqual({ name, bytes: c.bytes });
    }
  };
  /** The scans the sweep queued, by file id. */
  const rescans = async (t: TestTenant) =>
    (
      await inTenant<{ fileId: string }>(
        t,
        `select payload->>'fileId' as "fileId" from tenant.outbox
          where topic = 'job.files.scan' order by created_at`,
      )
    ).map((r) => r.fileId);

  it('applies every rule once; logos, attached and young files are left alone; a second run changes nothing', async () => {
    const ids = await seed(tenant);
    const elsewhere = await seed(other);
    const otherBefore = { states: await statesOf(other, elsewhere), writes: await writesOf(other) };

    expect(await sweepFiles(contextOf(FILES_SWEEP_JOB, db, undefined))).toBeUndefined();
    await expectSwept(tenant, ids);
    // The lost scan is queued again; the young one, the one asked recently and the attached one
    // asked a moment ago are not.
    expect(await rescans(tenant)).toEqual([ids.scanLost]);
    const scanned = await inTenant<{ payload: unknown }>(
      tenant,
      `select payload from tenant.outbox where topic = 'files.scanned'`,
    );
    expect(scanned.map((r) => r.payload)).toEqual([{ fileId: ids.scanTimedOut, status: 'failed' }]);
    expect(await fileState(tenant, ids.scanTimedOut as string)).toMatchObject({
      scan_detail: 'no verdict within 24 hours',
    });
    const swept = await inTenant<{ rule: string; fileIds: string[] }>(
      tenant,
      `select payload->>'rule' as rule, payload->'fileIds' as "fileIds" from tenant.outbox
        where topic = 'files.swept' order by created_at`,
    );
    expect(swept.map((r) => [r.rule, [...r.fileIds].sort()])).toEqual([
      ['expired', [ids.oldUpload]],
      ['scan_timed_out', [ids.scanTimedOut]],
      ['bytes_left', [ids.oldUpload, ids.scanTimedOut, ids.infectedLeft, ids.failedLeft].sort()],
      ['unattached', [ids.unattached]],
      ['detached', [ids.detachedLongAgo]],
      ['scan_lost', [ids.scanLost]],
    ]);

    // A second run finds nothing to do: no row, no byte, no audit or outbox row changes.
    const states = await statesOf(tenant, ids);
    const writes = await writesOf(tenant);
    expect(await sweepFiles(contextOf(FILES_SWEEP_JOB, db, undefined))).toBeUndefined();
    expect(await statesOf(tenant, ids)).toEqual(states);
    expect(await writesOf(tenant)).toEqual(writes);

    // The other tenant holds the same files and is untouched.
    expect({ states: await statesOf(other, elsewhere), writes: await writesOf(other) }).toEqual(
      otherBefore,
    );
  });

  it('in pages with a spent slice it continues with again and ends in the same state', async () => {
    const t = await createTestTenant();
    try {
      const ids = await seed(t);
      const ctx = contextOf(FILES_SWEEP_JOB, getTenantDb(t.tenantId), undefined);
      const results: unknown[] = [];
      for (let n = 0; n < 20; n++) {
        const result = await sweepFiles(ctx, { page: 1, sliceMs: 0 });
        results.push(result);
        if (result === undefined) break;
      }
      // One page with a change per run: eight changing pages, then the run that finds no more.
      expect(results.at(-1)).toBeUndefined();
      expect(
        results.slice(0, -1).every((r) => JSON.stringify(r) === '{"again":{"afterSeconds":0}}'),
      ).toBe(true);
      expect(results.length).toBeGreaterThan(5);
      await expectSwept(t, ids);
      expect(await rescans(t)).toEqual([ids.scanLost]);
      const writes = await writesOf(t);
      expect(await sweepFiles(ctx, { page: 1, sliceMs: 0 })).toBeUndefined();
      expect(await writesOf(t)).toEqual(writes);
    } finally {
      await purgeTenant(t.tenantId);
    }
  });

  it('files of records without a verdict for a day are kept, asked for again once a day, and staff are told', async () => {
    const t = await createTestTenant();
    try {
      const old: FileSpec = { status: 'scanning', age: '25 hours' };
      const held = await fileRow(t, store, { ...old, attached: true });
      const letGo = await fileRow(t, store, { ...old, detachedAgo: '1 day' });
      const never = await fileRow(t, store, old);
      const ctx = contextOf(FILES_SWEEP_JOB, getTenantDb(t.tenantId), undefined);
      const told = /^files\.sweep: 1 attached file\(s\) without a verdict .* FILES_SCAN$/;
      await expect(sweepFiles(ctx)).rejects.toThrow(told);
      for (const id of [held, letGo]) {
        expect(await fileState(t, id)).toMatchObject({ status: 'scanning', deleted: false });
        expect(await hasBytes(store, t, id)).toBe(true);
      }
      expect(await fileState(t, never)).toMatchObject({ status: 'failed', deleted: true });
      expect((await rescans(t)).sort()).toEqual([held, letGo].sort());
      // The next attempt says it again and writes nothing.
      const writes = await writesOf(t);
      await expect(sweepFiles(ctx)).rejects.toThrow(told);
      expect(await writesOf(t)).toEqual(writes);
      // Judged: nothing is left to tell.
      await inTenant(t, `update tenant.file_objects set status = 'clean' where id = $1::uuid`, [
        held,
      ]);
      expect(await sweepFiles(ctx)).toBeUndefined();
    } finally {
      await purgeTenant(t.tenantId);
    }
  });

  it('a file nobody can judge is left with its record, without a failure and without a new scan', async () => {
    const t = await createTestTenant();
    try {
      const spec: FileSpec = { status: 'failed', age: '40 days', attached: true };
      const held = await fileRow(t, store, spec);
      const letGo = await fileRow(t, store, { ...spec, detachedAgo: '1 day' });
      const longAgo = await fileRow(t, store, { ...spec, detachedAgo: '31 days' });
      await inTenant(t, `update tenant.file_objects set scan_detail = 'cannot be scanned'`);
      const ctx = contextOf(FILES_SWEEP_JOB, getTenantDb(t.tenantId), undefined);
      expect(await sweepFiles(ctx)).toBeUndefined();
      for (const id of [held, letGo]) {
        expect(await fileState(t, id)).toMatchObject({ status: 'failed', deleted: false });
        expect(await hasBytes(store, t, id)).toBe(true);
      }
      expect(await fileState(t, longAgo)).toMatchObject({ deleted: true });
      expect(await rescans(t)).toEqual([]);
    } finally {
      await purgeTenant(t.tenantId);
    }
  });

  it('a run that is cut off writes nothing more', async () => {
    const t = await createTestTenant();
    try {
      const ids = await seed(t);
      const cut = new AbortController();
      cut.abort();
      const ctx = contextOf(FILES_SWEEP_JOB, getTenantDb(t.tenantId), undefined, {
        signal: cut.signal,
      });
      const before = await writesOf(t);
      const refused = await sweepFiles(ctx).then(
        () => 'no error',
        (e: unknown) => (e as Error).message,
      );
      expect(refused).toBe('files.sweep: run cut off');
      expect(await writesOf(t)).toEqual(before);
      expect(await fileState(t, ids.oldUpload as string)).toMatchObject({ status: 'uploading' });
    } finally {
      await purgeTenant(t.tenantId);
    }
  });

  it('an object the store cannot remove does not stop the sweep; a later run removes it', async () => {
    const t = await createTestTenant();
    try {
      const ids = await seed(t);
      // Two more `failed` files whose objects the store refuses to remove, on a page of their own
      // (the oldest files, so a page of 2 holds only them).
      const stuck = [
        await fileRow(t, store, { status: 'failed', age: '50 days' }),
        await fileRow(t, store, { status: 'failed', age: '50 days' }),
      ];
      const refusing: ObjectStore = Object.create(store);
      refusing.remove = async (ref) => {
        if (stuck.includes(ref.fileId)) throw new Error('remove refused');
        return store.remove(ref);
      };
      const ctx = contextOf(FILES_SWEEP_JOB, getTenantDb(t.tenantId), undefined);
      const failed = await sweepFiles(ctx, { store: () => refusing, page: 2 }).then(
        () => 'no error',
        (e: unknown) => (e as Error).message,
      );
      // The run fails with the store's error, but only after every rule had its turn.
      expect(failed).toBe('remove refused');
      await expectSwept(t, ids);
      expect(await rescans(t)).toEqual([ids.scanLost]);
      for (const id of stuck) {
        expect(await fileState(t, id)).toMatchObject({ status: 'failed', deleted: false });
        expect(await hasBytes(store, t, id)).toBe(true);
      }
      // With a store that removes them, the next run finishes the job.
      expect(await sweepFiles(ctx, { page: 2 })).toBeUndefined();
      for (const id of stuck) {
        expect(await fileState(t, id)).toMatchObject({ status: 'failed', deleted: true });
        expect(await hasBytes(store, t, id)).toBe(false);
      }
    } finally {
      await purgeTenant(t.tenantId);
    }
  });

  it('without an object store it ends at once', async () => {
    const t = await createTestTenant();
    try {
      const ids = await seed(t);
      const before = await writesOf(t);
      expect(
        await sweepFiles(contextOf(FILES_SWEEP_JOB, getTenantDb(t.tenantId), undefined), {
          store: () => null,
        }),
      ).toBeUndefined();
      expect(await writesOf(t)).toEqual(before);
      expect(await fileState(t, ids.oldUpload as string)).toMatchObject({ status: 'uploading' });
    } finally {
      await purgeTenant(t.tenantId);
    }
  });
});
