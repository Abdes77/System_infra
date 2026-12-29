// The one writer of system files (step TINB2S08a; records.md §1.8 and §6.8, attachments): a file
// no member uploaded is judged by its bytes, bounded in size, stored under the tenant and a new
// file id, and written as an unattached attachment with `uploaded_by` null and status `scanning`,
// its scan queued in the same change. A refused file stores nothing. Like any attachment, a
// system file no record claimed is removed by `files.sweep` 24 hours after it was written.
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_ATTACHMENT_BYTES,
  type ObjectStore,
  objectStore,
} from '../../src/adapters/object-store.ts';
import {
  SYSTEM_FILE_ACTION,
  SYSTEM_FILE_STORED,
  storeSystemAttachment,
} from '../../src/files/system-file.ts';
import {
  FILES_SCAN_JOB,
  FILES_SWEEP_JOB,
  scanUpload,
  sweepFiles,
} from '../../src/jobs/file-jobs.ts';
import { contextOf, fileState, hasBytes, inTenant } from '../files/jobs-support.ts';
import { bytesOf, useLocalStore } from '../files/support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const actor = { userId: null, staffId: null, requestId: 'test.system-file' };
const cat = (...parts: (number[] | Uint8Array)[]) => new Uint8Array(parts.flatMap((p) => [...p]));
/** A PNG of one pixel's header: signature and IHDR. */
const PNG = cat(
  [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  [0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52],
  [0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89],
);
/** The start of a Windows program (`MZ`, the DOS header). */
const PROGRAM = cat(bytesOf('MZ'), [0x90, 0, 3, 0, 0, 0, 4, 0, 0, 0, 0xff, 0xff, 0, 0]);
const sha256Of = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

interface FileRow {
  kind: string;
  name: string;
  content_type: string;
  size: string;
  sha256: string;
  status: string;
  uploaded_by: string | null;
  record_id: string | null;
  deleted: boolean;
}

describe('storeSystemAttachment', () => {
  let tenant: TestTenant;
  let db: TenantDb;
  let dir: string;
  let store: ObjectStore;

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
  }, 60_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });
  beforeEach(() => {
    dir = useLocalStore();
    store = objectStore() as ObjectStore;
  });
  afterEach(() => vi.unstubAllEnvs());

  const rowOf = async (fileId: string) =>
    (
      await inTenant<FileRow>(
        tenant,
        `select kind, name, content_type, size::text as size, sha256, status,
                uploaded_by::text as uploaded_by, record_id::text as record_id,
                deleted_at is not null as deleted
           from tenant.file_objects where tenant_id = $1::uuid and id = $2::uuid`,
        [tenant.tenantId, fileId],
      )
    )[0];
  /** Rows, audit rows and outbox rows of the tenant's files, and the objects of the store. */
  const everything = async () => ({
    rows: await inTenant(tenant, 'select id from tenant.file_objects order by id'),
    audit: await inTenant(
      tenant,
      `select id from tenant.audit_log where action like 'file.%' order by id`,
    ),
    outbox: await inTenant(
      tenant,
      `select id from tenant.outbox where topic like 'files.%' or topic like 'job.files.%'
        order by id`,
    ),
    objects: readdirSync(dir, { recursive: true }).length,
  });
  const fileIdOf = (result: Awaited<ReturnType<typeof storeSystemAttachment>>): string => {
    if (!('fileId' in result)) throw new Error(`refused: ${result.refused}`);
    return result.fileId;
  };

  it('stores the bytes and writes the row (uploaded_by null, scanning), its audit and its scan in one change', async () => {
    const bytes = bytesOf('Leak under the sink.\n');
    const fileId = fileIdOf(
      await storeSystemAttachment(db, actor, {
        bytes,
        name: 'note.txt',
        declaredType: 'text/plain',
      }),
    );
    expect(await rowOf(fileId)).toEqual({
      kind: 'attachment',
      name: 'note.txt',
      content_type: 'text/plain',
      size: String(bytes.length),
      sha256: sha256Of(bytes),
      status: 'scanning',
      uploaded_by: null,
      record_id: null,
      deleted: false,
    });
    expect(await store.read({ tenantId: tenant.tenantId, fileId })).toEqual(bytes);
    const audit = await inTenant<{ action: string; detail: unknown }>(
      tenant,
      `select action, detail from tenant.audit_log where object_id::text = $1`,
      [fileId],
    );
    expect(audit).toEqual([
      {
        action: SYSTEM_FILE_ACTION,
        detail: { fileId, name: 'note.txt', size: bytes.length, contentType: 'text/plain' },
      },
    ]);
    const outbox = await inTenant<{ topic: string; payload: unknown }>(
      tenant,
      `select topic, payload from tenant.outbox where payload->>'fileId' = $1 order by topic`,
      [fileId],
    );
    expect(outbox).toEqual([
      { topic: SYSTEM_FILE_STORED, payload: { fileId } },
      { topic: `job.${FILES_SCAN_JOB}`, payload: { fileId } },
    ]);
  });

  it('the bytes decide the type, never the declared type alone; the name gets a fitting extension', async () => {
    const cases = [
      {
        name: 'photo',
        declaredType: 'application/octet-stream',
        type: 'image/png',
        as: 'photo.png',
      },
      { name: 'IMG_1.jpg', declaredType: 'image/jpeg', type: 'image/png', as: 'IMG_1.jpg.png' },
      { name: '', declaredType: undefined, type: 'image/png', as: 'file.png' },
      { name: '../../x/roof.png', declaredType: null, type: 'image/png', as: 'roof.png' },
    ];
    for (const c of cases) {
      const fileId = fileIdOf(
        await storeSystemAttachment(db, actor, {
          bytes: PNG,
          name: c.name,
          declaredType: c.declaredType,
        }),
      );
      expect(await rowOf(fileId), c.name).toMatchObject({ content_type: c.type, name: c.as });
    }
  });

  it('refuses bytes of no attachment type and stores nothing', async () => {
    const before = await everything();
    const refused = [
      { bytes: PROGRAM, name: 'invoice.pdf', declaredType: 'application/pdf' },
      { bytes: PROGRAM, name: 'photo.png', declaredType: 'image/png' },
      { bytes: bytesOf('plain words'), name: 'photo.png', declaredType: 'image/png' },
      { bytes: new Uint8Array(0), name: 'empty.txt', declaredType: 'text/plain' },
      { bytes: bytesOf('ID3 voice'), name: 'voice.ogg', declaredType: 'audio/ogg' },
    ];
    for (const input of refused) {
      expect(await storeSystemAttachment(db, actor, input), input.name).toEqual({
        refused: 'type',
      });
    }
    expect(await everything()).toEqual(before);
  });

  it('refuses a file over MAX_ATTACHMENT_BYTES and stores nothing', async () => {
    const before = await everything();
    const bytes = new Uint8Array(MAX_ATTACHMENT_BYTES + 1);
    bytes.set(PNG);
    expect(
      await storeSystemAttachment(db, actor, { bytes, name: 'big.png', declaredType: 'image/png' }),
    ).toEqual({ refused: 'too_large' });
    expect(await everything()).toEqual(before);
  });

  it('answers store_missing when no object store is configured, and writes nothing', async () => {
    const before = await everything();
    vi.stubEnv('NODE_ENV', 'production');
    expect(objectStore()).toBeNull();
    expect(
      await storeSystemAttachment(db, actor, { bytes: PNG, name: 'a.png', declaredType: null }),
    ).toEqual({ refused: 'store_missing' });
    vi.stubEnv('NODE_ENV', 'test');
    expect(await everything()).toEqual(before);
  });

  it('is scanned by files.scan and, unclaimed, removed by files.sweep after 24 hours like any attachment', async () => {
    const young = fileIdOf(
      await storeSystemAttachment(db, actor, { bytes: PNG, name: 'young.png' }),
    );
    const old = fileIdOf(await storeSystemAttachment(db, actor, { bytes: PNG, name: 'old.png' }));
    for (const fileId of [young, old]) {
      expect(await scanUpload(contextOf(FILES_SCAN_JOB, db, { fileId }))).toBeUndefined();
      expect(await fileState(tenant, fileId)).toMatchObject({ status: 'clean', deleted: false });
    }
    await inTenant(
      tenant,
      `update tenant.file_objects set created_at = now() - interval '25 hours'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tenant.tenantId, old],
    );
    expect(await sweepFiles(contextOf(FILES_SWEEP_JOB, db, undefined))).toBeUndefined();
    expect(await fileState(tenant, old)).toMatchObject({ status: 'clean', deleted: true });
    expect(await hasBytes(store, tenant, old)).toBe(false);
    expect(await fileState(tenant, young)).toMatchObject({ status: 'clean', deleted: false });
    expect(await hasBytes(store, tenant, young)).toBe(true);
  });
});
