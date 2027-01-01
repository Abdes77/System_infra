// An erasure inside a restore (step T12IS03; design section 5): the staff role may write neither
// index table nor its state rows, and nothing may be sent. With `index: 'later'` and `event: false`
// the record is emptied and these tables stay as they are, row for row.
import { getTenantDb, type TenantWriteTx } from '@erp/db';
import { afterAll, describe, expect, it } from 'vitest';
import { anyValue, eraseRecordValues } from '../../src/store/erase.ts';
import { actor, cause, inChange, STORES, worlds } from './support.ts';

const { world, purge } = worlds();
afterAll(purge);

const TABLES = ['search_index', 'record_index', 'record_index_v2', 'outbox', 'outbox_v2'];

describe.each(STORES)('the staff role, %s storage', (store) => {
  it.each([
    ['live', false],
    ['deleted', true],
  ])('empties a %s record and leaves search, index and outbox as they are', async (_n, deleted) => {
    const w = await world(store);
    const { values } = await w.plant();
    const id = await w.create(values);
    await w.runJobs(w.type.id, id);
    if (deleted) await w.remove(id);
    const admin = getTenantDb(w.tenant.tenantId, 'admin');
    const input = { typeId: w.type.id, id, fieldIds: w.all, actor, cause };

    // Without the option the role is refused: the test would not notice a write otherwise.
    await expect(
      inChange(admin, (tx) => eraseRecordValues(tx, w.schema, { ...input, event: false })),
    ).rejects.toMatchObject({ code: '42501' });

    const rows = async (tx: TenantWriteTx) => {
      const out: Record<string, unknown[]> = {};
      for (const t of TABLES) {
        out[t] = await tx.query(
          `select to_jsonb(r)::text as row, r.xmin::text as written from tenant.${t} r
            where tenant_id = $1::uuid order by 1`,
          [tx.tenantId],
        );
      }
      return out;
    };
    // Counted inside the transaction: the change around the call has an event of its own.
    const seen = await inChange(admin, async (tx) => {
      const before = await rows(tx);
      const result = await eraseRecordValues(tx, w.schema, {
        ...{ ...input, goneFields: 'all' as const },
        ...{ index: 'later' as const, event: false as const },
      });
      return { before, after: await rows(tx), result };
    });
    expect(seen.after).toEqual(seen.before);
    if (!deleted) expect(seen.before.search_index).not.toEqual([]);
    expect(seen.result).toMatchObject({ found: true, events: [], files: values.files });
    const left = await w.db.read((tx) => anyValue(tx, w.schema, input));
    expect(left).toEqual([]);
    const side = await w.rowsOf('record_links', 'record_unique_keys');
    expect(side).toEqual({ record_links: [], record_unique_keys: [] });
  });
});
