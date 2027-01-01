// T11FS05, slow (suite `lifecycle:slow`): the deletion operation (docs/design/part-11.md 2.10,
// 2.11, 4.6) over every tenant table. Tenant A has a row in every table that has a row factory
// (packages/db/test/tenant-rows.ts) and a file object; the default runner, with pages of 3 and
// batches of 2, is stopped after every phase and by its budget inside them, and run again to the
// end. Every table of A is empty, the certificate counts per table what A held, every audit row
// (both tables, a twin once) is in exactly one retained file and equal to it, the files outlive
// the removal of A's objects, and every row of B is unchanged (key, `xmin`, content). A has posted
// documents of two months with their files besides (T15DS5b): each is in exactly one retained file, byte
// for byte, a file that is lost for good as the note staff's reason allows. The same with
// a handful of tables, fast, is delete.test.ts.
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  fingerprint,
  plantEveryTable,
  rowCounts,
  tenantTables,
} from '../../../db/test/lifecycle/support.ts';
import { createDeleteRunner, type DeletePhase } from '../../src/lifecycle/delete.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { opsStore } from '../../src/lifecycle/ops-store.ts';
import {
  auditLog,
  newTenant,
  operationRow,
  plantAudit,
  plantDocument,
  plantDocumentFile,
  platformCount,
  registered,
  retainedLines,
  runToEnd,
  settlePlantedCharge,
  settlePlantedRefund,
  stubStores,
} from './delete-support.ts';
import { untar } from './export-support.ts';

afterAll(() => {
  vi.unstubAllEnvs();
});

let stores: ReturnType<typeof stubStores>;
let a: { tenantId: string; subdomain: string };
let b: { tenantId: string; subdomain: string };
const twin = newId();
/** The posted documents of A, and what its bundles hold of their files. */
let march: string;
let april: string;
const REASON = 'The file was lost before the move; nobody has a copy.';

beforeAll(async () => {
  stores = stubStores();
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.plans (key, name) values ('standard', 'Standard') on conflict do nothing`,
    ),
  );
  [a, b] = await Promise.all([newTenant('dsa'), newTenant('dsb', 'active')]);
  await plantEveryTable('tenant', a.tenantId);
  await plantEveryTable('tenant', b.tenantId);
  // Open money would hold the deletion or be settled by it.
  await settlePlantedCharge(a.tenantId);
  await settlePlantedRefund(a.tenantId);
  march = await plantDocument(a.tenantId, '2026-03-31T23:59:59.999999Z');
  april = await plantDocument(a.tenantId, '2026-04-01T00:00:00Z', 'reversed');
  await plantDocumentFile(stores, a.tenantId, march, 'pdf', '%PDF of march');
  await plantDocumentFile(stores, a.tenantId, march, 'einvoice', '<Invoice>march</Invoice>');
  rmSync((await plantDocumentFile(stores, a.tenantId, april, 'pdf', '%PDF lost')).path);
  await plantAudit(a.tenantId, [
    { table: 'audit_log', id: twin, at: '2025-02-01T00:00:00Z' },
    { table: 'audit_log_v2', id: twin, at: '2025-02-01T00:00:00Z' },
    { table: 'audit_log_v2', id: newId(), at: '2024-11-30T23:59:59.999999Z' },
  ]);
  const fileId = newId();
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [a.tenantId]);
    await c.query(
      `insert into tenant.file_objects (tenant_id, id, kind, name, content_type, size, status)
       values ($1, $2, 'attachment', 'f.txt', 'text/plain', 4, 'clean')`,
      [a.tenantId, fileId],
    );
    await c.query('commit');
  });
  await stores.objects.write({
    tenantId: a.tenantId,
    fileId,
    contentType: 'text/plain',
    bytes: new Uint8Array(Buffer.from('of A')),
  });
}, 120_000);

describe('the deletion of a tenant with a row in every table (T11FS05)', () => {
  it('stops after every phase, then empties every table of A, keeps its audit log once, and leaves B unchanged', async () => {
    const tables = await tenantTables('tenant');
    const names = tables.map((t) => t.name);
    const bBefore = await fingerprint('tenant', b.tenantId, tables);
    // What A holds once `check` is over: from then on the deletion writes nothing in A's database.
    let before: Record<string, number> = {};
    let audit = new Map<string, unknown>();

    const stops: DeletePhase[] = [];
    const runner = createDeleteRunner({
      pageSize: 3,
      batchSize: 2,
      async afterPhase(next) {
        if (stops.includes(next) || next === 'check') return;
        stops.push(next);
        if (next === 'retain') {
          before = await rowCounts('tenant', a.tenantId, names);
          audit = await auditLog(a.tenantId);
        }
        throw new Error(`test stop before ${next}`);
      },
    });
    const op = await createOperation(a.tenantId, 'delete', {
      requestedBy: newId(),
      acceptLostFiles: { reason: REASON, files: 1, by: null },
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { state } = await runToEnd(op.id, {
      runner,
      budgetMs: 10_000,
      step: 100,
      maxRuns: 2_000,
    });
    vi.mocked(console.error).mockRestore();
    expect(state).toBe('done');
    expect(stops).toEqual(['retain', 'documents', 'objects', 'purge', 'platform']);

    const filled = Object.entries(before).filter(([, n]) => n > 0);
    expect(filled.length).toBeGreaterThan(20);
    expect(audit.has(twin)).toBe(true);
    const left = await rowCounts('tenant', a.tenantId, names);
    expect(Object.entries(left).filter(([, n]) => n !== 0)).toEqual([]);
    const [cert] = await withConn('migrator', 'platform', (c) =>
      c.query<{ rows: Record<string, number>; files_removed: string }>(
        'select rows, files_removed from platform.deletion_certificates where tenant_id = $1::uuid',
        [a.tenantId],
      ),
    );
    expect(cert?.rows).toEqual(Object.fromEntries(filled));
    expect(Number(cert?.files_removed)).toBe(before.file_objects);

    const seen = new Map<string, unknown>();
    // The payments of invoices and the books of the advertising money are kept beside the audit log
    // (`kept-tables.ts`).
    const books: Record<string, number> = {};
    const documents: string[] = [];
    const stored: [string, string][] = [];
    for (const f of await registered(a.tenantId)) {
      if (f.kind === 'documentfiles') {
        const bytes = (await opsStore()?.read(f.object_key)) as Uint8Array;
        stored.push(
          ...untar(gunzipSync(bytes)).map(([n, b]): [string, string] => [n, b.toString()]),
        );
        continue;
      }
      if (f.kind === 'documents') {
        const [, ...lines] = await retainedLines(f.object_key);
        documents.push(...lines.map((l) => String((l.document as { id: string }).id)));
        continue;
      }
      for (const line of await retainedLines(f.object_key)) {
        const id = String(line.id);
        expect(seen.has(id), `row ${id} kept twice`).toBe(false);
        if (f.kind === 'audit') seen.set(id, line);
        else books[f.kind] = (books[f.kind] ?? 0) + 1;
      }
    }
    expect(seen).toEqual(audit);
    expect(books).toEqual({ payments: 1, adsfunds: 1, adscharges: 1, adsrefunds: 1 });
    expect(documents.sort()).toEqual([march, april].sort());
    expect(stored.map(([name]) => name).sort()).toEqual(
      [`${march}/einvoice.xml`, `${march}/pdf.pdf`, `${april}/pdf.missing.json`].sort(),
    );
    const files = Object.fromEntries(stored);
    expect(files[`${march}/pdf.pdf`]).toBe('%PDF of march');
    expect(files[`${march}/einvoice.xml`]).toBe('<Invoice>march</Invoice>');
    expect(files[`${april}/pdf.missing.json`]).toContain(REASON);
    const kept = (await registered(a.tenantId)).reduce((n, f) => n + Number(f.rows), 0);
    expect((await operationRow(op.id))?.result).toMatchObject({
      retainedRows: kept,
      documentFilesLost: 1,
    });
    expect(await platformCount('platform.tenants where id = $1::uuid', a.tenantId)).toBe(0);
    expect(existsSync(join(stores.objectsDir, 't', a.tenantId))).toBe(false);

    expect(await fingerprint('tenant', b.tenantId, tables)).toEqual(bBefore);
    expect(await platformCount('platform.tenants where id = $1::uuid', b.tenantId)).toBe(1);
  }, 600_000);
});
