// The purchase documents of a deleted tenant (track T17O, step T17OS17; docs/REQUIREMENTS.md section
// 9, rule 10 of the track): placed and cancelled orders and posted and reversed receipts stand whole
// in the ops store with their lines, a draft and a line that was removed do not, and the rows go with
// the tenant. The phase itself takes its tables from the registry; its stops, its files and its second
// looks are documents.test.ts, on invoices.
import type { JsonObject, SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  closedPurchase,
  draftPurchase,
  LINES,
  lineRow,
  PURCHASE_TABLES,
  type PurchaseDocument,
} from '../../../db/test/documents/purchasing-support.ts';
import { fullRow, newEntity, put } from '../../../db/test/documents/support.ts';
import { rowCounts } from '../../../db/test/lifecycle/support.ts';
import '../../src/index.ts';
import { createDeleteRunner } from '../../src/lifecycle/delete.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import {
  inTenant,
  newTenant,
  operationRow,
  platformCount,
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
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});
beforeAll(() => {
  stubStores();
});

const DOCUMENTS = ['rt_purchase_order', 'rt_purchase_receipt'] as const;
/** The month each kept document is posted in: a file holds one month of one table. */
const POSTED = { posted: '2026-03-31T23:59:59.999999Z', reversed: '2026-04-01T00:00:00Z' } as const;
const STATES = ['posted', 'reversed'] as const;

/** A closed document with two lines, the later place first, and one that was removed. */
async function plant(
  c: SqlRunner,
  table: PurchaseDocument,
  tenantId: string,
  entity: string,
  state: (typeof STATES)[number],
): Promise<string> {
  const at = POSTED[state];
  const { document } = await closedPurchase(c, table, tenantId, entity, state, {
    document: { posted_at: at },
    line: { position: '2' },
  });
  const own = LINES[table];
  // The owner of the tables passes the guard, which lets nobody else add a line now.
  for (const over of [{ position: '1' }, { position: '3', deleted_at: at }] as JsonObject[]) {
    const line = { [own.column]: document, ...over };
    await put(c, own.table, await fullRow(c, own.table, tenantId, line));
  }
  return document;
}

/** The document and its live lines by place, whole, as the database writes them. */
async function stored(tenantId: string, table: PurchaseDocument, id: string) {
  const own = LINES[table];
  return inTenant(tenantId, async (q) => {
    const rows = async (text: string) =>
      (await q(text, [tenantId, id])).map((r) => JSON.parse(String(r.row)) as JsonObject);
    const [document] = await rows(
      `select to_jsonb(d)::text as row from tenant.${table} d where d.tenant_id = $1 and d.id = $2`,
    );
    const lines = await rows(
      `select to_jsonb(l)::text as row from tenant.${own.table} l
        where l.tenant_id = $1 and l.${own.column} = $2 and l.deleted_at is null
        order by l.position, l.id`,
    );
    return { document, children: { [own.table]: lines } };
  });
}

describe('a deletion of a tenant that bought', () => {
  it('keeps placed orders and posted receipts with their lines, and no draft', async () => {
    const [{ tenantId }, other] = [await newTenant('pda'), await newTenant('pdb', 'active')];
    try {
      const kept = new Map<string, { table: PurchaseDocument; state: (typeof STATES)[number] }>();
      const drafts: string[] = [];
      await inTenant(tenantId, async (query) => {
        const c = { query } as SqlRunner;
        const entity = await newEntity(c, tenantId);
        for (const table of DOCUMENTS) {
          for (const state of STATES) {
            kept.set(await plant(c, table, tenantId, entity, state), { table, state });
          }
          const draft = await draftPurchase(c, table, tenantId);
          await put(c, LINES[table].table, lineRow(table, tenantId, draft));
          drafts.push(draft);
        }
      });
      await inTenant(other.tenantId, async (query) => {
        const c = { query } as SqlRunner;
        const entity = await newEntity(c, other.tenantId);
        for (const table of DOCUMENTS) await plant(c, table, other.tenantId, entity, 'posted');
      });
      const theirs = await rowCounts('tenant', other.tenantId, [...PURCHASE_TABLES]);
      const expected = new Map<string, Awaited<ReturnType<typeof stored>>>();
      for (const [id, { table }] of kept) expected.set(id, await stored(tenantId, table, id));

      const { id } = await createOperation(tenantId, 'delete', { requestedBy: newId() });
      const runner = createDeleteRunner({
        onlyTables: ['file_objects'],
        cancelSubscriptions: false,
      });
      const { state } = await quietly(() =>
        runToEnd(id, { runner, base: new Date(Date.now() + 3_600_000) }),
      );
      expect(state).toBe('done');

      // One file per table and month, and in it exactly the document of that month.
      const files = (await registered(tenantId)).filter(({ kind }) => kind === 'documents');
      const name = (table: PurchaseDocument, at: string) =>
        `retained/${tenantId}/documents/${at.slice(0, 7)}-${table}-deletion-${id}.jsonl.gz`;
      expect(files.map((f) => f.object_key).sort()).toEqual(
        [...kept.values()].map(({ table, state: of }) => name(table, POSTED[of])).sort(),
      );
      for (const [document, { table, state: of }] of kept) {
        const [head, ...lines] = await retainedLines(name(table, POSTED[of]));
        expect(head).toMatchObject({ format: 'posted-documents', table });
        expect(lines, `${table} ${of}`).toHaveLength(1);
        const wanted = expected.get(document);
        expect(lines[0], `${table} ${of}`).toMatchObject({ ...wanted, files: [] });
        expect(wanted?.document).toMatchObject({ id: document, status: of });
        const children = wanted?.children[LINES[table].table] ?? [];
        expect(children.map((line) => line.position)).toEqual([1, 2]);
      }
      const everything = JSON.stringify(
        await Promise.all(files.map(({ object_key }) => retainedLines(object_key))),
      );
      for (const draft of drafts) expect(everything).not.toContain(draft);

      // The rows are gone with the tenant, the operation counts what it kept, and nobody else lost any.
      expect((await operationRow(id))?.progress).toMatchObject({ documentsKept: 4 });
      const gone = await rowCounts('tenant', tenantId, [...PURCHASE_TABLES]);
      expect(Object.values(gone)).toEqual([0, 0, 0, 0]);
      expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
      expect(await rowCounts('tenant', other.tenantId, [...PURCHASE_TABLES])).toEqual(theirs);
    } finally {
      await purgeTenant(other.tenantId);
    }
  }, 60_000);
});
