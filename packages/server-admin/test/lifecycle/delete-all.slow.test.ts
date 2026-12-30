// T11FS05, slow (suite `lifecycle:slow`): the deletion operation (docs/design/part-11.md 2.10,
// 2.11, 4.6) over every tenant table. Tenant A has a row in every table that has a row factory
// (packages/db/test/tenant-rows.ts) and a file object; the default runner, with pages of 3 and
// batches of 2, is stopped after every phase and by its budget inside them, and run again to the
// end. Every table of A is empty, the certificate counts per table what A held, every audit row
// (both tables, a twin once) is in exactly one retained file and equal to it, and so is every row of the
// kept tables (`RETAINED_ON_DELETION`; their content: kept-kinds.test.ts), the files outlive
// the removal of A's objects, and every row of B is unchanged (key, `xmin`, content). The same with
// a handful of tables, fast, is delete.test.ts.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { settleFundsForDeletion } from '@erp/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  fingerprint,
  plantEveryTable,
  rowCounts,
  tenantTables,
} from '../../../db/test/lifecycle/support.ts';
import { createDeleteRunner, type DeletePhase } from '../../src/lifecycle/delete.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { RETAINED_ON_DELETION } from '../../src/lifecycle/retained.ts';
import {
  auditLog,
  newTenant,
  operationRow,
  plantAudit,
  platformCount,
  registered,
  retainedLines,
  runToEnd,
  stubStores,
} from './delete-support.ts';

afterAll(() => {
  vi.unstubAllEnvs();
});

let stores: ReturnType<typeof stubStores>;
let a: { tenantId: string; subdomain: string };
let b: { tenantId: string; subdomain: string };
const twin = newId();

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
  await plantAudit(a.tenantId, [
    { table: 'audit_log', id: twin, at: '2025-02-01T00:00:00Z' },
    { table: 'audit_log_v2', id: twin, at: '2025-02-01T00:00:00Z' },
    { table: 'audit_log_v2', id: newId(), at: '2024-11-30T23:59:59.999999Z' },
  ]);
  const fileId = newId();
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [a.tenantId]);
    // Settled: a deletion waits for a refund that is only asked for (refunds.test.ts).
    await c.query(
      `update tenant.payment_refunds set state = 'done', provider_refund_id = 're_planted'
        where tenant_id = $1::uuid`,
      [a.tenantId],
    );
    await c.query(
      `insert into tenant.file_objects (tenant_id, id, kind, name, content_type, size, status)
       values ($1, $2, 'attachment', 'f.txt', 'text/plain', 4, 'clean')`,
      [a.tenantId, fileId],
    );
    await c.query('commit');
  });
  // Settled as well: ending the unpaid charge is a change with a row of the audit log, and the case counts
  // the rows before the deletion, which else makes it itself (advertising.test.ts).
  await settleFundsForDeletion(a.tenantId, {});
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
    const before = await rowCounts('tenant', a.tenantId, names);
    const filled = Object.entries(before).filter(([, n]) => n > 0);
    expect(filled.length).toBeGreaterThan(20);
    const bBefore = await fingerprint('tenant', b.tenantId, tables);
    const audit = await auditLog(a.tenantId);
    expect(audit.has(twin)).toBe(true);

    const stops: DeletePhase[] = [];
    const runner = createDeleteRunner({
      pageSize: 3,
      batchSize: 2,
      afterPhase(next) {
        if (stops.includes(next) || next === 'check') return;
        stops.push(next);
        throw new Error(`test stop before ${next}`);
      },
    });
    const op = await createOperation(a.tenantId, 'delete');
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
    const tableOf = new Map(RETAINED_ON_DELETION.map((t) => [t.kind, t.table]));
    const kept = new Map(RETAINED_ON_DELETION.map((t) => [t.table, new Set<string>()]));
    let keptLines = 0;
    for (const f of await registered(a.tenantId)) {
      const table = tableOf.get(f.kind);
      if (table) {
        for (const line of await retainedLines(f.object_key)) {
          kept.get(table)?.add(String(line.id));
          keptLines += 1;
        }
        continue;
      }
      for (const line of await retainedLines(f.object_key)) {
        const id = String(line.id);
        expect(seen.has(id), `row ${id} kept twice`).toBe(false);
        seen.set(id, line);
      }
    }
    expect(seen).toEqual(audit);
    for (const [table, ids] of kept) {
      expect(ids.size, table).toBe(before[table]);
      expect(ids.size, table).toBeGreaterThan(0);
    }
    expect((await operationRow(op.id))?.result).toMatchObject({
      retainedRows: audit.size + keptLines,
    });
    expect(await platformCount('platform.tenants where id = $1::uuid', a.tenantId)).toBe(0);
    expect(existsSync(join(stores.objectsDir, 't', a.tenantId))).toBe(false);

    expect(await fingerprint('tenant', b.tenantId, tables)).toEqual(bBefore);
    expect(await platformCount('platform.tenants where id = $1::uuid', b.tenantId)).toBe(1);
  }, 600_000);
});
