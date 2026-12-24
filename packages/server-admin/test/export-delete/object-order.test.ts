// The object store in the tenant export and deletion (T03S20, design part 03 section 4.9), with
// the database and the store replaced by fakes that log what happens and when: the export reads
// the bytes only after the read transaction ended, only of rows whose bytes still exist, and only
// under the exported tenant's id; the deletion removes the tenant's objects before any row goes,
// and a store that fails leaves every row in place. The same paths against PostgreSQL and the
// local store are proved in `export-delete.test.ts`.
import { PassThrough } from 'node:stream';
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(() => {
  vi.resetModules();
});

const fakes = vi.hoisted(() => ({
  events: [] as string[],
  rows: [] as Record<string, unknown>[],
  store: null as null | {
    read: (ref: { tenantId: string; fileId: string }) => Promise<Uint8Array | null>;
    removeTenant: (tenantId: string) => Promise<void>;
  },
}));

vi.mock('@erp/db', async (original) => {
  const real = await original<typeof import('@erp/db')>();
  const tx = {
    // The tenant's record layout (tenancy.md §4.1), which the export reads to leave out the
    // record table the tenant does not use.
    storage: { records: 'split' as const },
    async query(sql: string) {
      if (sql.includes('from pg_class')) return [{ name: 'file_objects', oid: '1' }];
      if (sql.includes('indisprimary')) return [{ column: 'tenant_id' }, { column: 'id' }];
      if (sql.includes('from pg_attribute')) {
        return [{ column: 'tenant_id' }, { column: 'id' }, { column: 'deleted_at' }];
      }
      if (sql.includes('from tenant."file_objects"')) return fakes.rows;
      throw new Error(`unexpected query: ${sql}`);
    },
  };
  return {
    ...real,
    getTenantDb: (tenantId: string, role: string) => ({
      tenantId,
      async read<T>(fn: (t: typeof tx) => Promise<T>): Promise<T> {
        fakes.events.push(`read:start:${tenantId}:${role}`);
        const out = await fn(tx);
        fakes.events.push('read:end');
        return out;
      },
    }),
    authDb: () => ({
      async query() {
        return [];
      },
      async transaction<T>(fn: (t: { query: () => Promise<unknown[]> }) => Promise<T>) {
        fakes.events.push('platform');
        return fn({ query: async () => [] });
      },
    }),
    purgeTenantData: async (tenantId: string) => {
      fakes.events.push(`purge:${tenantId}`);
    },
  };
});

vi.mock('@erp/server/adapters', async (original) => {
  const real = await original<typeof import('@erp/server/adapters')>();
  return { ...real, objectStore: () => fakes.store };
});

vi.mock('../../src/auth/tenant-data.ts', async (original) => {
  const real = await original<typeof import('../../src/auth/tenant-data.ts')>();
  return {
    ...real,
    exportAuthRows: async () => ({}),
    deleteAuthRows: async () => ({ stripeCustomerId: null, stripeSubscriptionIds: [] }),
  };
});

const { getTenantDb } = await import('@erp/db');
const { exportTenant } = await import('../../src/procedures/export.ts');
const { deleteTenant } = await import('../../src/procedures/delete.ts');

const TENANT = '0f6b2c1e-8a4d-4c7b-9e2f-3a5d6c7b8e9f';
const LIVE = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const MISSING = '2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e';
const DELETED = '3c4d5e6f-7a8b-4c9d-8e1f-2a3b4c5d6e7f';

/** The entries of a gzip-compressed tar archive: name to bytes. */
function untar(archive: Buffer): Map<string, Buffer> {
  const tar = gunzipSync(archive);
  const out = new Map<string, Buffer>();
  for (let at = 0; at + 512 <= tar.length; ) {
    const name = tar
      .subarray(at, at + 100)
      .toString('utf8')
      .replace(/\0.*$/s, '');
    if (!name) break;
    const size = Number.parseInt(tar.subarray(at + 124, at + 136).toString('ascii'), 8);
    out.set(name, tar.subarray(at + 512, at + 512 + size));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}

async function exportBytes(tenantId: string): Promise<Buffer> {
  const sink = new PassThrough();
  const chunks: Buffer[] = [];
  sink.on('data', (chunk: Buffer) => chunks.push(chunk));
  const ended = new Promise((resolve) => sink.on('end', resolve));
  await exportTenant(tenantId, sink, getTenantDb(tenantId, 'admin'));
  await ended;
  return Buffer.concat(chunks);
}

beforeEach(() => {
  fakes.events.length = 0;
  fakes.rows = [
    { tenant_id: TENANT, id: LIVE, deleted_at: null },
    { tenant_id: TENANT, id: MISSING, deleted_at: null },
    { tenant_id: TENANT, id: DELETED, deleted_at: '2026-12-01T00:00:00.000Z' },
  ];
  fakes.store = {
    async read(ref) {
      fakes.events.push(`object:${ref.tenantId}:${ref.fileId}`);
      return ref.fileId === MISSING ? null : new Uint8Array(Buffer.from(`bytes of ${ref.fileId}`));
    },
    async removeTenant(tenantId) {
      fakes.events.push(`objects:${tenantId}`);
    },
  };
});

describe('the object store in the tenant export', () => {
  it('reads the live rows of the exported tenant only, after the read transaction', async () => {
    const entries = untar(await exportBytes(TENANT.toUpperCase()));
    const end = fakes.events.indexOf('read:end');
    const objects = fakes.events.filter((e) => e.startsWith('object:'));
    // Only the live rows, under the exported tenant (in the lower case of every key).
    expect(objects).toEqual([`object:${TENANT}:${LIVE}`, `object:${TENANT}:${MISSING}`]);
    // Not one read inside the transaction.
    expect(end).toBeGreaterThan(-1);
    for (const e of objects) expect(fakes.events.indexOf(e)).toBeGreaterThan(end);
    expect(entries.get(`file_objects/${LIVE}`)?.toString('utf8')).toBe(`bytes of ${LIVE}`);
    expect(entries.has(`file_objects/${MISSING}`)).toBe(false);
    expect(entries.has(`file_objects/${DELETED}`)).toBe(false);
    const manifest = JSON.parse(entries.get('manifest.json')?.toString('utf8') ?? '{}') as {
      objects: number;
      counts: Record<string, number>;
    };
    expect(manifest.objects).toBe(1);
    expect(manifest.counts['tenant.file_objects']).toBe(3);
  });

  it('fails the export when the store fails, rather than leaving the bytes out', async () => {
    fakes.store = {
      ...(fakes.store as NonNullable<typeof fakes.store>),
      read: async () => {
        throw new Error('object-store: read failed');
      },
    };
    await expect(exportBytes(TENANT)).rejects.toThrow('read failed');
  });
});

describe('the object store in the tenant deletion', () => {
  it('removes the objects of the tenant before its rows', async () => {
    await deleteTenant(TENANT.toUpperCase());
    expect(fakes.events).toEqual([
      `objects:${TENANT}`,
      `purge:${TENANT.toUpperCase()}`,
      'platform',
    ]);
  });

  it('leaves every row in place when the store fails', async () => {
    fakes.store = {
      ...(fakes.store as NonNullable<typeof fakes.store>),
      removeTenant: async () => {
        throw new Error('object-store: remove failed');
      },
    };
    await expect(deleteTenant(TENANT)).rejects.toThrow('remove failed');
    expect(fakes.events).toEqual([]);
  });

  it('deletes the rows when there is no object store', async () => {
    fakes.store = null;
    await deleteTenant(TENANT);
    expect(fakes.events).toEqual([`purge:${TENANT}`, 'platform']);
  });
});
