// Lists of documents and their lines, page by page in the order of a time (records.md §6.4): the
// pages give every live row exactly once, a posted document and rows of one moment too, and never a
// deleted one. The expected order is read from the table itself.
import type { TestTenant } from '@erp/db';
import { purgeTenant } from '@erp/db/testing';
import { afterEach, expect, it } from 'vitest';
import type { RecordTypeDef } from '../../src/index.ts';
import { type DocumentWorld, documentWorld, plantLines } from './support.ts';

const tenants: TestTenant[] = [];
afterEach(async () => {
  for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
});

async function paged(w: DocumentWorld, type: RecordTypeDef, dir: 'asc' | 'desc', limit: number) {
  const ids: string[] = [];
  let cursor: string | null = null;
  // A cursor that stands still would page for ever.
  for (let page = 0; page < 50; page++) {
    const got = await w.store.list({
      typeId: type.id,
      sort: [{ field: 'createdAt', dir }],
      limit,
      ...(cursor ? { cursor } : {}),
    });
    ids.push(...got.rows.map((r) => r.id));
    cursor = got.nextCursor;
    if (cursor === null) return ids;
  }
  throw new Error('the pages do not end');
}

const inTable = async (w: DocumentWorld, type: RecordTypeDef, dir: string) =>
  (
    await w.owner((c) =>
      c.query<{ id: string }>(
        `select id::text as id from tenant.${type.table}
          where tenant_id = $1 and deleted_at is null order by created_at ${dir}, id asc`,
        [w.tenant.tenantId],
      ),
    )
  ).map((r) => r.id);

it('pages documents and lines by the time they were made, without a deleted row', async () => {
  const w = await documentWorld(tenants);
  const drafts: string[] = [];
  for (let i = 0; i < 5; i++) drafts.push(await w.draft());
  const [first, second, third] = drafts as [string, string, string];
  await plantLines(w, first, 7);
  const lines = [await w.addLine(second), await w.addLine(second)] as [string, string];
  await w.post(first);
  await w.store.remove(w.line.id, lines[0], { expectedVersion: 1 });
  await w.store.remove(w.invoice.id, third, { expectedVersion: 1 });

  for (const [type, live] of [
    [w.invoice, 4],
    [w.line, 8],
  ] as const) {
    for (const dir of ['asc', 'desc'] as const) {
      const wanted = await inTable(w, type, dir);
      expect(wanted).toHaveLength(live);
      for (const limit of [1, 3, 50]) {
        expect(await paged(w, type, dir, limit), `${type.key} ${dir} ${limit}`).toEqual(wanted);
      }
    }
  }
});
