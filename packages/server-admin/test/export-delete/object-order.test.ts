// The object store in the tenant export and deletion (T03S20, design part 03 section 4.9), with
// the database and the store replaced by fakes that log what happens and when: the export runner
// (T11FS07, `lifecycle/export.ts`) reads the bytes only outside its read transactions, after the
// one that read their ids, only of rows whose bytes still exist, and only under the exported
// tenant's id; the deletion removes the tenant's objects before any row goes, and a store that
// fails leaves every row in place. The same paths against PostgreSQL and the local store are
// proved in `export-delete.test.ts`.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
    async query(sql: string, params: unknown[] = []) {
      // The catalog for the manifest: what the archive leaves out (`exportOmissions`).
      if (sql.includes('array_agg(a.attname')) {
        return [{ name: 'file_objects', columns: ['tenant_id', 'id', 'deleted_at'] }];
      }
      if (sql.includes('from pg_class')) return [{ name: 'file_objects' }];
      if (sql.includes('indisprimary')) return [{ column: 'tenant_id' }, { column: 'id' }];
      if (sql.includes('from pg_attribute')) {
        return [{ column: 'tenant_id' }, { column: 'id' }, { column: 'deleted_at' }];
      }
      // A page of the tables phase: every row at once, then none after the last.
      if (sql.includes('from tenant."file_objects"')) {
        if (sql.includes('where (')) return [];
        return fakes.rows.map((r) => ({ ...r, erp_export_key: [r.tenant_id, r.id] }));
      }
      if (sql.includes('from tenant.files')) return [];
      // The ids of the files phase: the rows not deleted, after the position.
      if (sql.includes('from tenant.file_objects')) {
        const after = params[0] as string | null;
        return fakes.rows
          .filter((r) => r.deleted_at === null && (after === null || String(r.id) > after))
          .map((r) => ({ id: r.id, status: 'clean' }));
      }
      throw new Error(`unexpected query: ${sql}`);
    },
  };
  return {
    ...real,
    getTenantDb: (tenantId: string, role = 'by its reach') => ({
      tenantId,
      async read<T>(fn: (t: typeof tx) => Promise<T>): Promise<T> {
        fakes.events.push(`read:start:${tenantId}:${role}`);
        const out = await fn(tx);
        fakes.events.push('read:end');
        return out;
      },
    }),
    authDb: () => ({
      async query(sql: string) {
        if (sql.includes('select subdomain, region from platform.tenants')) {
          return [{ subdomain: 'acme', region: 'eu' }];
        }
        return [];
      },
      async transaction<T>(fn: (t: { query: () => Promise<unknown[]> }) => Promise<T>) {
        fakes.events.push('platform');
        return fn({ query: async () => [] });
      },
    }),
    closeTenantToChanges: async (tenantId: string) => {
      fakes.events.push(`close:${tenantId}`);
      return true;
    },
    purgeTenantData: async (tenantId: string) => {
      fakes.events.push(`purge:${tenantId}`);
    },
    tenantRowsLeft: async (tenantId: string) => {
      fakes.events.push(`look:${tenantId}`);
      return [];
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

const { createExportRunner } = await import('../../src/lifecycle/export.ts');
const { createLocalOpsStore } = await import('../../src/lifecycle/ops-store.ts');
const { deleteTenant } = await import('../../src/procedures/delete.ts');

const TENANT = '0f6b2c1e-8a4d-4c7b-9e2f-3a5d6c7b8e9f';
const LIVE = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const MISSING = '2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e';
const DELETED = '3c4d5e6f-7a8b-4c9d-8e1f-2a3b4c5d6e7f';
const OPERATION = '4d5e6f7a-8b9c-4dae-9f10-3b4c5d6e7f8a';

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

/** Runs the export runner on the fakes to its end, as the tick would, and answers the file. */
async function exportBytes(tenantId: string): Promise<Buffer> {
  const store = createLocalOpsStore({ dir: mkdtempSync(join(tmpdir(), 'erp-object-order-')) });
  const runner = createExportRunner({ store: () => store, objects: () => fakes.store as never });
  let cursor: Record<string, unknown> = {};
  const now = new Date('2026-12-22T10:00:00.000Z');
  for (let slice = 0; slice < 20; slice++) {
    const answer = await runner.run(
      {
        id: OPERATION,
        tenantId,
        kind: 'export',
        state: 'running',
        requestedBy: null,
        reason: null,
        notBefore: now.toISOString(),
        progress: {},
        result: null,
        errorCode: null,
        createdAt: now.toISOString(),
        startedAt: now.toISOString(),
        finishedAt: null,
        cursor,
        attempts: 1,
        leaseUntil: now.toISOString(),
        checkpointAt: null,
      },
      {
        now,
        deadline: new Date(now.getTime() + 60_000),
        left: () => 60_000,
        databaseNow: async () => new Date(),
        async checkpoint(next) {
          cursor = structuredClone(next);
        },
        checkpointOn: async () => {
          throw new Error('an export writes its position in no transaction of its own');
        },
      },
    );
    if ('done' in answer) {
      const bytes = await store.read(String(answer.done.key));
      return Buffer.from(bytes ?? []);
    }
    if (!('more' in answer)) throw new Error(`the export ended ${JSON.stringify(answer)}`);
  }
  throw new Error('the export did not end');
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
  it('reads the live rows of the exported tenant only, outside the read transactions', async () => {
    const entries = untar(await exportBytes(TENANT.toUpperCase()));
    const objects = fakes.events.filter((e) => e.startsWith('object:'));
    // Only the live rows, under the exported tenant (in the lower case of every key).
    expect(objects).toEqual([`object:${TENANT}:${LIVE}`, `object:${TENANT}:${MISSING}`]);
    // Not one read inside a transaction, and each after the transaction that read its id.
    let open = false;
    let reads = 0;
    for (const e of fakes.events) {
      if (e.startsWith('read:start')) {
        expect(open, 'transactions do not nest').toBe(false);
        expect(e).toBe(`read:start:${TENANT.toUpperCase()}:by its reach`);
        open = true;
        reads += 1;
      } else if (e === 'read:end') {
        open = false;
      } else if (e.startsWith('object:')) {
        expect(open, e).toBe(false);
        expect(reads, e).toBeGreaterThan(1);
      }
    }
    expect(entries.get(`file_objects/${LIVE}`)?.toString('utf8')).toBe(`bytes of ${LIVE}`);
    expect(entries.has(`file_objects/${MISSING}`)).toBe(false);
    expect(entries.has(`file_objects/${DELETED}`)).toBe(false);
    const manifest = JSON.parse(entries.get('manifest.json')?.toString('utf8') ?? '{}') as {
      format: number;
      entries: Record<string, number>;
      counts: Record<string, number>;
    };
    expect(manifest.format).toBe(2);
    expect(manifest.entries.file_objects).toBe(1);
    expect(manifest.counts['tenant.file_objects']).toBe(3);
    expect(entries.has('tenant/file_objects/00001.jsonl')).toBe(true);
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
  it('closes the tenant first, then removes its objects before its rows', async () => {
    await deleteTenant(TENANT.toUpperCase());
    expect(fakes.events).toEqual([
      `close:${TENANT.toUpperCase()}`,
      `objects:${TENANT}`,
      `purge:${TENANT.toUpperCase()}`,
      'platform',
      `look:${TENANT.toUpperCase()}`,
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
    expect(fakes.events).toEqual([`close:${TENANT}`]);
  });

  it('deletes the rows when there is no object store', async () => {
    fakes.store = null;
    await deleteTenant(TENANT);
    expect(fakes.events).toEqual([
      `close:${TENANT}`,
      `purge:${TENANT}`,
      'platform',
      `look:${TENANT}`,
    ]);
  });
});
