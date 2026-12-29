// T11FS07, slow (suite `lifecycle:slow`): the export operation (docs/design/part-11.md 2.13 to
// 2.15, 4.6) over every tenant table. Tenant A has four rows in every table that has a row factory
// (packages/db/test/tenant-rows.ts; a row a table keeps once per tenant, once), files and file
// objects; the runner, with pages of 2 and entries of 3, is stopped by its budget inside the phases
// and once inside a unit of the tables and of the files phase, and run again to the end. The file
// reads back with every table in it, the manifest's counts equal to the database's, no entry over
// 3 rows, every planted table with rows, and nothing of B, which has the same rows. The same on a
// small tenant, fast, is export.test.ts.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { plantEveryTable } from '../../../db/test/lifecycle/support.ts';
import { createExportRunner, type ExportPhase } from '../../src/lifecycle/export.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { opsStore } from '../../src/lifecycle/ops-store.ts';
import { inTenant, newTenant, operationRow, stubStores } from './delete-support.ts';
import { checkTables, exportedFile, readArchive, runExport } from './export-support.ts';

afterAll(() => {
  vi.unstubAllEnvs();
});

const ENTRY_ROWS = 3;
let stores: ReturnType<typeof stubStores>;
let a: { tenantId: string; subdomain: string };
let b: { tenantId: string; subdomain: string };
let planted: string[] = [];
const objects = new Map<string, string>();

/** Rows of `tenant.files` and stored files of the object store, each naming its tenant. */
async function plantFiles(tenantId: string, n: number): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const fileId = newId();
    const objectId = newId();
    ids.push(objectId);
    await inTenant(tenantId, async (q) => {
      await q(
        `insert into tenant.files (tenant_id, id, kind, content_type, size, bytes)
         values ($1::uuid, $2::uuid, 'test', 'text/plain', 4, $3)`,
        [tenantId, fileId, Buffer.from(`file of ${tenantId}`)],
      );
      await q(
        `insert into tenant.file_objects (tenant_id, id, kind, name, content_type, size, status)
         values ($1, $2, 'attachment', 'f.txt', 'text/plain', 4, 'clean')`,
        [tenantId, objectId],
      );
    });
    await stores.objects.write({
      tenantId,
      fileId: objectId,
      contentType: 'text/plain',
      bytes: new Uint8Array(Buffer.from(`object of ${tenantId}`)),
    });
  }
  return ids;
}

beforeAll(async () => {
  stores = stubStores();
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.plans (key, name) values ('standard', 'Standard') on conflict do nothing`,
    ),
  );
  [a, b] = await Promise.all([newTenant('efa', 'active'), newTenant('efb', 'active')]);
  planted = await plantEveryTable('tenant', a.tenantId, 4);
  await plantEveryTable('tenant', b.tenantId, 4);
  for (const id of await plantFiles(a.tenantId, 5)) objects.set(id, `object of ${a.tenantId}`);
  await plantFiles(b.tenantId, 2);
}, 120_000);

describe('the export of a tenant with rows in every table (T11FS07)', () => {
  it('stops inside its phases, resumes, and writes every table of A and nothing of B', async () => {
    const cut = new Set<ExportPhase>();
    const runner = createExportRunner({
      pageRows: 2,
      entryRows: ENTRY_ROWS,
      afterAppend: (phase, unit) => {
        // The third unit of the tables phase in a slice, the first of the files phase.
        if (
          unit === (phase === 'tables' ? 3 : 1) &&
          (phase === 'tables' || phase === 'files') &&
          !cut.has(phase)
        ) {
          cut.add(phase);
          throw new Error(`cut in ${phase}`);
        }
      },
    });
    const op = await createOperation(a.tenantId, 'export', { notBefore: new Date() });
    const ran = await runExport(op.id, {
      runner,
      start: new Date(),
      budgetMs: 10_000,
      step: 200,
      maxRuns: 400,
    });
    expect(ran.state, JSON.stringify(await operationRow(op.id))).toBe('done');
    expect(ran.runs).toBeGreaterThan(3);
    expect([...cut].sort()).toEqual(['files', 'tables']);

    const store = opsStore();
    if (!store) throw new Error('no ops store');
    const archive = readArchive(await exportedFile(op.id, store));
    const counts = await checkTables(archive, a.tenantId, ENTRY_ROWS);
    // Every planted table the export holds has its rows, in more than one entry where it has more
    // than three.
    const held = planted.filter((t) => t in counts);
    expect(held.length).toBeGreaterThan(20);
    for (const table of held) expect(counts[table], table).toBeGreaterThan(0);
    expect(Object.values(counts).some((n) => n > ENTRY_ROWS)).toBe(true);
    // The files: every row's bytes and every stored object.
    expect(archive.manifest.entries.files).toBe(counts.files);
    expect(archive.manifest.entries.file_objects).toBe(objects.size);
    for (const [id, text] of objects) {
      expect(archive.entries.get(`file_objects/${id}`)?.toString('utf8'), id).toBe(text);
    }
    // Nothing of B, whose rows were planted the same way.
    const text = [...archive.entries.values()].map((e) => e.toString('latin1')).join('\n');
    expect(text).toContain(a.tenantId);
    expect(text).not.toContain(b.tenantId);
    expect(text).not.toContain(b.subdomain);
  }, 300_000);
});
