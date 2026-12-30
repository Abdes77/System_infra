// The stock ledger of a deleted tenant (part 16; `RETAINED_ON_DELETION` of `retained.ts`): its
// entries are bookkeeping, so a deletion writes them, each once, to `retained/<tenant>/stockledger/`
// before it removes them, and names the files in the certificate. Its posted moves stand with their lines
// in a `documents` file (`documents.ts` keeps every document table of the registry; migration 1601).
import type { SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { insertSql } from '../../../db/test/contract/support.ts';
import { closedMove, draftMove, draftMoveLine } from '../../../db/test/documents/stock-support.ts';
import { newEntity } from '../../../db/test/documents/support.ts';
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
  // Books: seven years from the end of the year after, as the posted moves they belong to.
  expect(new Set(files.map((f) => f.expires_at))).toEqual(new Set(['2035-01-01T00:00:00Z']));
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

/** The rows of a stock table the tenant has, by id. */
const rowsOf = (tenantId: string, table: 'rt_stock_move' | 'rt_stock_move_line') =>
  inTenant(
    tenantId,
    async (q) =>
      new Map(
        (
          await q(`select to_jsonb(t)::text as row from tenant.${table} t where tenant_id = $1`, [
            tenantId,
          ])
        ).map((r) => {
          const row = JSON.parse(String(r.row)) as Record<string, unknown>;
          return [String(row.id), row];
        }),
      ),
  );

it('writes a posted and a reversed stock move with their lines into a documents file, and no draft', async () => {
  const { tenantId } = await newTenant('stm');
  const other = await newTenant('stm');
  const plant = (id: string) =>
    inTenant(id, async (query) => {
      const c = { query } as SqlRunner;
      const entity = await newEntity(c, id);
      const draft = await draftMove(c, id);
      await draftMoveLine(c, id, draft);
      return {
        posted: await closedMove(c, id, entity),
        reversed: await closedMove(c, id, entity, 'reversed'),
        draft,
      };
    });
  const mine = await plant(tenantId);
  await plant(other.tenantId);
  const [moves, lines] = [
    await rowsOf(tenantId, 'rt_stock_move'),
    await rowsOf(tenantId, 'rt_stock_move_line'),
  ];
  expect([moves.size, lines.size]).toEqual([3, 3]);
  // The value a receipt line was given is there to be kept.
  expect(lines.get(mine.posted.line)).toMatchObject({
    given_value: 12_345,
    given_value_currency: 'SEK',
  });

  const { id } = await createOperation(tenantId, 'delete', { requestedBy: newId() });
  made.push(id);
  const runner = createDeleteRunner({
    onlyTables: ['file_objects', 'rt_stock_move', 'rt_stock_move_line'],
    cancelSubscriptions: false,
  });
  expect(await quietly(() => runToEnd(id, { runner }))).toMatchObject({ state: 'done' });

  const kept = (await registered(tenantId)).filter((f) => f.kind === 'documents');
  expect(kept.map((f) => [f.period_from.slice(0, 7), Number(f.rows)])).toEqual([['2026-03', 2]]);
  const [head, ...documents] = await retainedLines(kept[0]?.object_key ?? '');
  expect(head).toMatchObject({ format: 'posted-documents', table: 'rt_stock_move' });
  const byMove = new Map(
    documents.map((d) => [String((d.document as Record<string, unknown>).id), d]),
  );
  expect(byMove.size).toBe(2);
  for (const { move, line } of [mine.posted, mine.reversed]) {
    // Whole: every column as the database held it.
    expect(byMove.get(move)).toEqual({
      document: moves.get(move),
      children: { rt_stock_move_line: [lines.get(line)] },
      files: [],
    });
  }
  expect(JSON.stringify(documents)).not.toContain(mine.draft);
  expect((await rowsOf(tenantId, 'rt_stock_move')).size).toBe(0);
  expect((await rowsOf(tenantId, 'rt_stock_move_line')).size).toBe(0);
  expect((await rowsOf(other.tenantId, 'rt_stock_move')).size).toBe(3);
}, 30_000);
