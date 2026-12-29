// T03S18 (design part 3, D15): logos go to the object store with a `file_objects` row of status
// `clean` where there is a store, and to `tenant.files` where there is none; `readFile` and
// `GET /api/files/:id` answer for both; an attachment id is unknown there and its object is never
// read; another tenant's logo id is 404.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { OBJECT_FILE_KINDS, readFile, storeFile } from '../../src/adapters/index.ts';
import { objectStore } from '../../src/adapters/object-store.ts';
import { testApp } from '../../src/testing.ts';
import { inTenant } from '../files/jobs-support.ts';
import { useLocalStore } from '../files/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** What the wrapped store saw: ids read, and whether the next write fails after it wrote. */
const seen = { reads: [] as string[], failAfterWrite: false };
vi.mock('../../src/adapters/object-store.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/adapters/object-store.ts')>();
  return {
    ...actual,
    objectStore: () => {
      const real = actual.objectStore();
      if (!real) return real;
      return {
        ...real,
        read: (ref: { tenantId: string; fileId: string }) => {
          seen.reads.push(ref.fileId);
          return real.read(ref);
        },
        write: async (input: Parameters<typeof real.write>[0]) => {
          await real.write(input);
          if (seen.failAfterWrite) throw new Error('the store failed after it wrote');
        },
      };
    },
  };
});

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7]);
const actor = { userId: null, staffId: null, requestId: 'logo-store-test' };

let t: TestTenant;
let other: TestTenant;
let dir: string;
beforeAll(async () => {
  t = await createTestTenant();
  other = await createTestTenant();
});
afterAll(async () => {
  await purgeTenant(t.tenantId);
  await purgeTenant(other.tenantId);
});
beforeEach(() => {
  dir = useLocalStore();
  seen.reads.length = 0;
  seen.failAfterWrite = false;
});
afterEach(() => vi.unstubAllEnvs());

const objectRows = (tenant: TestTenant, id: string) =>
  inTenant<{ kind: string; name: string; status: string; size: string; sha256: string; up: null }>(
    tenant,
    `select kind, name, status, size::text as size, sha256, uploaded_by as up
       from tenant.file_objects where id = $1::uuid`,
    [id],
  );
const plainRows = (tenant: TestTenant, id: string) =>
  inTenant<{ kind: string }>(tenant, `select kind from tenant.files where id = $1::uuid`, [id]);
const objectPath = (tenant: TestTenant, id: string) => join(dir, 't', tenant.tenantId, id);
const insertPlain = (tenant: TestTenant, id: string, kind = 'logo') =>
  inTenant(
    tenant,
    `insert into tenant.files (tenant_id, id, kind, content_type, size, bytes)
     values (current_setting('app.tenant_id')::uuid, $1::uuid, $2, 'image/png', $3::int, $4)`,
    [id, kind, PNG.length, Buffer.from(PNG)],
  );
const get = (tenant: TestTenant, id: string) =>
  testApp().fetch(new Request(`https://${tenant.host}/api/files/${id}`));

describe('storeFile and readFile with an object store', () => {
  it('keeps the kinds in one constant that has no attachment', () => {
    expect(OBJECT_FILE_KINDS).toContain('logo');
    expect(OBJECT_FILE_KINDS).not.toContain('attachment');
  });

  it('writes a logo to the object folder with a clean row and no tenant.files row', async () => {
    const db = getTenantDb(t.tenantId);
    const id = await storeFile(db, actor, { kind: 'logo', contentType: 'image/png', bytes: PNG });
    expect(existsSync(objectPath(t, id))).toBe(true);
    const [row] = await objectRows(t, id);
    expect(row).toMatchObject({
      kind: 'logo',
      name: 'logo',
      status: 'clean',
      size: String(PNG.length),
    });
    expect(row?.up).toBeNull();
    expect(row?.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(await plainRows(t, id)).toHaveLength(0);
    const file = await readFile(db, id);
    expect(file).toMatchObject({ id, kind: 'logo', contentType: 'image/png', size: PNG.length });
    expect([...(file?.bytes ?? [])]).toEqual([...PNG]);
  });

  it('never creates a file_objects row of kind attachment', async () => {
    const id = await storeFile(getTenantDb(t.tenantId), actor, {
      kind: 'attachment',
      contentType: 'image/png',
      bytes: PNG,
    });
    expect(await objectRows(t, id)).toHaveLength(0);
    expect(await plainRows(t, id)).toHaveLength(1);
    expect(existsSync(objectPath(t, id))).toBe(false);
  });

  it('removes the object and leaves no row when a failure comes after the write', async () => {
    seen.failAfterWrite = true;
    const before = await countObjects(t);
    await expect(
      storeFile(getTenantDb(t.tenantId), actor, {
        kind: 'logo',
        contentType: 'image/png',
        bytes: PNG,
      }),
    ).rejects.toThrow('after it wrote');
    expect(await countObjects(t)).toBe(before);
    expect(readdirSync(join(dir, 't', t.tenantId))).toEqual([]);
  });

  it('answers old logos (tenant.files) and new ones, through readFile and the route', async () => {
    const db = getTenantDb(t.tenantId);
    const old = newId();
    await insertPlain(t, old);
    const fresh = await storeFile(db, actor, {
      kind: 'logo',
      contentType: 'image/png',
      bytes: PNG,
    });
    for (const id of [old, fresh]) {
      expect((await readFile(db, id))?.kind).toBe('logo');
      const res = await get(t, id);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('image/png');
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(new Uint8Array(await res.arrayBuffer())).toEqual(PNG);
    }
  });

  it("answers another tenant's logo id with 404, from either table", async () => {
    const db = getTenantDb(t.tenantId);
    const foreignNew = await storeFile(getTenantDb(other.tenantId), actor, {
      kind: 'logo',
      contentType: 'image/png',
      bytes: PNG,
    });
    const foreignOld = newId();
    await insertPlain(other, foreignOld);
    for (const id of [foreignNew, foreignOld]) {
      expect((await get(t, id)).status).toBe(404);
      expect(await readFile(db, id)).toBeNull();
    }
    expect((await get(other, foreignNew)).status).toBe(200);
  });

  it('answers an attachment id of any status as unknown and reads no object', async () => {
    const db = getTenantDb(t.tenantId);
    for (const status of ['clean', 'scanning', 'infected']) {
      const id = newId();
      await inTenant(
        t,
        `insert into tenant.file_objects (tenant_id, id, kind, name, content_type, size, status)
         values (current_setting('app.tenant_id')::uuid, $1::uuid, 'attachment', 'a.png',
                 'image/png', 12, $2)`,
        [id, status],
      );
      // The bytes are there, as for a finished upload.
      await objectStore()?.write({
        tenantId: t.tenantId,
        fileId: id,
        contentType: 'image/png',
        bytes: PNG,
      });
      seen.reads.length = 0;
      expect(await readFile(db, id)).toBeNull();
      expect((await get(t, id)).status).toBe(404);
      expect(seen.reads).toEqual([]);
    }
  });

  it('does not serve a logo row that is not clean or whose bytes were deleted', async () => {
    const db = getTenantDb(t.tenantId);
    for (const set of [`status = 'scanning'`, `deleted_at = now()`]) {
      const id = await storeFile(db, actor, { kind: 'logo', contentType: 'image/png', bytes: PNG });
      await inTenant(t, `update tenant.file_objects set ${set} where id = $1::uuid`, [id]);
      seen.reads.length = 0;
      expect(await readFile(db, id)).toBeNull();
      expect(seen.reads).toEqual([]);
    }
  });
});

describe('storeFile in production without a bucket', () => {
  it('writes tenant.files and reads it back', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('FILES_S3_BUCKET', '');
    const db = getTenantDb(t.tenantId);
    const id = await storeFile(db, actor, { kind: 'logo', contentType: 'image/png', bytes: PNG });
    expect(await plainRows(t, id)).toHaveLength(1);
    expect(await objectRows(t, id)).toHaveLength(0);
    expect(existsSync(objectPath(t, id))).toBe(false);
    expect([...((await readFile(db, id))?.bytes ?? [])]).toEqual([...PNG]);
  });
});

async function countObjects(tenant: TestTenant): Promise<number> {
  const [row] = await inTenant<{ n: number }>(
    tenant,
    'select count(*)::int as n from tenant.file_objects',
  );
  return row?.n ?? 0;
}
