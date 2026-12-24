// pnpm files:move-logos (T03S18): copies the logos of tenant.files to the object store with a
// file_objects row of the same id; skips what is there; keeps tenant.files; runs again without
// change; leaves other tenants and other kinds alone; does nothing without an object store.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { newId } from '../../../packages/db/src/id.ts';
import { getTenantDb } from '../../../packages/db/src/index.ts';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  restoreProcessEnv,
  type TestTenant,
  withConn,
} from '../../../packages/db/src/testing.ts';
import { createLocalObjectStore } from '../../../packages/server/src/adapters/object-store.ts';
import { moveTenantLogos, parseMoveArgs } from '../move-logos.ts';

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

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 3, 1, 4]);
let a: TestTenant;
let b: TestTenant;
beforeAll(async () => {
  a = await createTestTenant();
  b = await createTestTenant();
});
afterAll(async () => {
  await purgeTenant(a.tenantId);
  await purgeTenant(b.tenantId);
});

const inTenant = <T>(t: TestTenant, sql: string, params: unknown[] = []) =>
  withConn('admin', t.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const rows = await c.query<T & Record<string, unknown>>(sql, params);
    await c.query('commit');
    return rows as T[];
  });

const putFile = async (t: TestTenant, kind = 'logo'): Promise<string> => {
  const id = newId();
  await inTenant(
    t,
    `insert into tenant.files (tenant_id, id, kind, content_type, size, bytes)
     values (current_setting('app.tenant_id')::uuid, $1::uuid, $2, 'image/png', $3::int, $4)`,
    [id, kind, PNG.length, Buffer.from(PNG)],
  );
  return id;
};
const objectIds = (t: TestTenant) =>
  inTenant<{ id: string; kind: string; status: string; up: string | null }>(
    t,
    `select id::text as id, kind, status, uploaded_by::text as up
       from tenant.file_objects order by id`,
  );
const plainIds = (t: TestTenant) =>
  inTenant<{ id: string }>(t, 'select id::text as id from tenant.files order by id');
const events = (t: TestTenant) =>
  inTenant<{ n: number }>(
    t,
    `select count(*)::int as n from tenant.outbox where topic = 'files.logo.moved'`,
  );

describe('moveTenantLogos', () => {
  it('copies, skips what is there, and changes nothing the second time', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'erp-move-'));
    const store = createLocalObjectStore(dir);
    const one = await putFile(a);
    const two = await putFile(a);
    const kept = await putFile(a, 'attachment');
    const foreign = await putFile(b);
    // `two` was moved before: its row and object exist.
    await inTenant(
      a,
      `insert into tenant.file_objects (tenant_id, id, kind, name, content_type, size, status)
       values (current_setting('app.tenant_id')::uuid, $1::uuid, 'logo', 'logo', 'image/png', 11,
               'clean')`,
      [two],
    );
    const plainBefore = await plainIds(a);

    const first = await moveTenantLogos(getTenantDb(a.tenantId), store);
    expect(first).toEqual({ moved: 1, skipped: 1 });
    const rows = await objectIds(a);
    expect(rows.map((r) => r.id).sort()).toEqual([one, two].sort());
    expect(rows.find((r) => r.id === one)).toMatchObject({
      kind: 'logo',
      status: 'clean',
      up: null,
    });
    expect([...((await store.read({ tenantId: a.tenantId, fileId: one })) ?? [])]).toEqual([
      ...PNG,
    ]);
    // The one that had a row was not written; an attachment is never copied.
    expect(await store.read({ tenantId: a.tenantId, fileId: two })).toBeNull();
    expect(await store.read({ tenantId: a.tenantId, fileId: kept })).toBeNull();
    expect(rows.some((r) => r.id === kept)).toBe(false);
    expect(await plainIds(a)).toEqual(plainBefore);
    expect(await events(a)).toEqual([{ n: 1 }]);

    const second = await moveTenantLogos(getTenantDb(a.tenantId), store);
    expect(second).toEqual({ moved: 0, skipped: 2 });
    expect(await objectIds(a)).toEqual(rows);
    expect(await plainIds(a)).toEqual(plainBefore);
    expect(await events(a)).toEqual([{ n: 1 }]);

    // Another tenant: not read and not written by the run on `a`.
    expect(await objectIds(b)).toEqual([]);
    expect(await store.read({ tenantId: b.tenantId, fileId: foreign })).toBeNull();
    expect(readdirSync(join(dir, 't'))).toEqual([a.tenantId]);

    expect(await moveTenantLogos(getTenantDb(b.tenantId), store)).toEqual({
      moved: 1,
      skipped: 0,
    });
    expect((await objectIds(b)).map((r) => r.id)).toEqual([foreign]);
  });

  it('removes the object when its row does not commit, so a later run can finish', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'erp-move-'));
    const real = createLocalObjectStore(dir);
    const id = await putFile(a);
    const failing = {
      ...real,
      write: async (input: Parameters<typeof real.write>[0]) => {
        await real.write(input);
        throw new Error('store failed after it wrote');
      },
    };
    await expect(moveTenantLogos(getTenantDb(a.tenantId), failing)).rejects.toThrow('after it');
    expect(await real.read({ tenantId: a.tenantId, fileId: id })).toBeNull();
    expect((await objectIds(a)).some((r) => r.id === id)).toBe(false);
    await moveTenantLogos(getTenantDb(a.tenantId), real);
    expect((await objectIds(a)).some((r) => r.id === id)).toBe(true);
  });
});

describe('the command', () => {
  it('reads --tenant and --target and refuses anything else', () => {
    const id = newId();
    expect(parseMoveArgs(['--target', 'test', '--tenant', id])).toEqual({
      target: 'test',
      tenantId: id,
    });
    expect(() => parseMoveArgs(['--tenant', 'x'])).toThrow('not a tenant id');
    expect(() => parseMoveArgs(['--nope'])).toThrow('unknown option');
  });

  it('does nothing and says so without an object store', () => {
    const out = execFileSync('pnpm', ['exec', 'tsx', 'tools/files/move-logos.ts'], {
      env: { ...process.env, NODE_ENV: 'production', APP_ENV: 'production', FILES_S3_BUCKET: '' },
      encoding: 'utf8',
    });
    expect(out).toContain('no object store');
    expect(out).toContain('nothing to do');
  });
});
