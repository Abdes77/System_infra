// The stock ledger of a deleted tenant (part 16; `RETAINED_ON_DELETION` of `retained.ts`): its
// entries are bookkeeping, so a deletion writes them, each once, to `retained/<tenant>/stockledger/`
// before it removes them, and names the files in the certificate.
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { insertSql } from '../../../db/test/contract/support.ts';
import { tenantRows } from '../../../db/test/tenant-rows.ts';
import '../../src/index.ts';
import { createDeleteRunner } from '../../src/lifecycle/delete.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import {
  inTenant,
  newTenant,
  quietly,
  registered,
  retainedLines,
  runToEnd,
  stubStores,
} from './delete-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
const made: string[] = [];
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.tenant_operations where id = any($1::uuid[])', [made]),
  );
  await closeConnections();
  vi.resetModules();
});
beforeAll(() => {
  stubStores();
});

/** Plants an entry of the ledger made at `at`; answers its id. */
async function plantEntry(tenantId: string, at: string): Promise<string> {
  const row = { ...tenantRows.rt_stock_entry?.(tenantId).row, created_at: at, updated_at: at };
  const { text, params } = insertSql('rt_stock_entry', row);
  await inTenant(tenantId, (q) => q(text, params));
  return String((row as Record<string, unknown>).id);
}
const entries = (tenantId: string) =>
  inTenant(tenantId, async (q) =>
    (
      await q(
        `select to_jsonb(t)::text as line from tenant.rt_stock_entry t
          where t.tenant_id = $1::uuid order by t.created_at, t.id`,
        [tenantId],
      )
    ).map((r) => JSON.parse(String(r.line)) as Record<string, unknown>),
  );

it('writes every entry of the stock ledger once, a file per month, before it removes them', async () => {
  const { tenantId } = await newTenant('stl');
  const other = await newTenant('stl');
  const ids = [
    await plantEntry(tenantId, '2026-01-15T10:00:00Z'),
    await plantEntry(tenantId, '2026-01-20T10:00:00Z'),
    await plantEntry(tenantId, '2026-02-03T10:00:00Z'),
  ];
  const theirs = await plantEntry(other.tenantId, '2026-01-16T10:00:00Z');
  const before = await entries(tenantId);
  expect(before.map((r) => r.id)).toEqual(ids);

  const { id } = await createOperation(tenantId, 'delete', { requestedBy: newId() });
  made.push(id);
  const runner = createDeleteRunner({
    onlyTables: ['file_objects', 'rt_stock_entry'],
    cancelSubscriptions: false,
  });
  expect(await quietly(() => runToEnd(id, { runner }))).toMatchObject({ state: 'done' });

  const files = (await registered(tenantId)).filter((f) => f.kind === 'stockledger');
  expect(files.map((f) => [f.period_from.slice(0, 7), Number(f.rows)]).sort()).toEqual([
    ['2026-01', 2],
    ['2026-02', 1],
  ]);
  const lines: Record<string, unknown>[] = [];
  for (const f of files) {
    expect(f.object_key.startsWith(`retained/${tenantId}/stockledger/`)).toBe(true);
    lines.push(...(await retainedLines(f.object_key)));
  }
  const time = (r: Record<string, unknown>) => ({
    ...r,
    created_at: new Date(String(r.created_at)).toISOString(),
    updated_at: new Date(String(r.updated_at)).toISOString(),
  });
  const byId = (a: Record<string, unknown>, b: Record<string, unknown>) =>
    String(a.id).localeCompare(String(b.id));
  expect(lines.map(time).sort(byId)).toEqual(before.map(time).sort(byId));

  expect(await entries(tenantId)).toEqual([]);
  expect((await entries(other.tenantId)).map((r) => r.id)).toEqual([theirs]);
  const certificate = await withConn('migrator', 'platform', async (c) => {
    const [row] = await c.query<{ text: string }>(
      'select retained::text as text from platform.deletion_certificates where tenant_id = $1::uuid',
      [tenantId],
    );
    return row?.text ?? '';
  });
  for (const f of files) expect(certificate).toContain(f.object_key);
}, 30_000);
