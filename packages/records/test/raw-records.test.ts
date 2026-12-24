// `insertRawRecords` of `@erp/records/testing`: many raw rows in one change are the rows
// `insertRawRecord` writes one by one, column for column.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { RecordTypeDef, Values } from '../src/index.ts';
import { insertRawRecord, insertRawRecords, recordTablesOf, sampleSchema } from '../src/testing.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

describe.each(['json', 'table'] as const)('insertRawRecords on %s storage', (storage) => {
  const type = sampleSchema().types.find((t) => t.storage === storage) as RecordTypeDef;
  const of = (values: Record<string, unknown>): Values =>
    Object.fromEntries(
      Object.entries(values).map(([key, v]) => [type.fields.find((f) => f.key === key)?.id, v]),
    ) as Values;
  let one: TestTenant;
  let many: TestTenant;
  beforeAll(async () => {
    vi.stubEnv('SAMPLE_FORCE_INDEXED', '');
    one = await createTestTenant();
    many = await createTestTenant();
  });
  afterAll(async () => {
    for (const t of [one, many]) await purgeTenant(t.tenantId);
  });

  /** Every column of the tenant's rows of the type but the tenant, in id order. */
  const rowsIn = async (db: TenantDb): Promise<string[]> => {
    const table =
      storage === 'json' ? (await recordTablesOf(db)).records : `tenant."${type.table}"`;
    const rows = await db.read((tx) =>
      tx.query<{ row: string }>(
        `select (to_jsonb(r) - 'tenant_id')::text as row from ${table} r
          where r.type_id = $1::uuid order by r.id`,
        [type.id],
      ),
    );
    return rows.map((r) => r.row);
  };

  it('writes the same rows as one call per row', async () => {
    const items = Array.from({ length: 60 }, (_, i) => ({
      values: of({
        text: `row ${i}`,
        ...(i % 3 === 0 ? {} : { number: i + 0.5 }),
        ...(i % 4 === 0 ? { money: { amount: i, currency: 'EUR' }, date: '2031-01-05' } : {}),
        ...(i % 5 === 0 ? { multi_choice: ['red', 'blue'], choice: 'todo' } : {}),
        ...(i % 7 === 0 ? { long_text: `it's "quoted" ${i}`, boolean: i % 2 === 0 } : {}),
      }),
      opts: {
        id: newId(),
        createdAt: new Date(Date.UTC(2031, 0, 1, 0, 0, i)).toISOString(),
        ...(i % 6 === 0 ? { ownerId: newId(), version: 3 } : {}),
        ...(i % 11 === 0 ? { deletedAt: '2031-02-01T00:00:00.000Z' } : {}),
      },
    }));
    const answered = await insertRawRecords(getTenantDb(many.tenantId), type.id, items);
    const single = [];
    for (const { values, opts } of items) {
      single.push(await insertRawRecord(getTenantDb(one.tenantId), type.id, values, opts));
    }
    expect(answered).toEqual(single);
    const rows = await rowsIn(getTenantDb(many.tenantId));
    expect(rows).toHaveLength(60);
    expect(rows).toEqual(await rowsIn(getTenantDb(one.tenantId)));
  });

  it('writes more rows than one change takes, answered in the order of the items', async () => {
    const db = getTenantDb(many.tenantId);
    const before = (await rowsIn(db)).length;
    const ids = Array.from({ length: 501 }, () => newId());
    const items = ids.map((id, i) => ({ values: of(i % 2 ? { text: 'odd' } : {}), opts: { id } }));
    const answered = await insertRawRecords(db, type.id, items);
    expect(answered.map((r) => r.id)).toEqual(ids);
    expect(await rowsIn(db)).toHaveLength(before + 501);
  });

  it('refuses to run where `insertRawRecord` would write index entries', async () => {
    vi.stubEnv('SAMPLE_FORCE_INDEXED', '1');
    try {
      await expect(insertRawRecords(getTenantDb(many.tenantId), type.id, [])).rejects.toThrow(
        /SAMPLE_FORCE_INDEXED/,
      );
    } finally {
      vi.stubEnv('SAMPLE_FORCE_INDEXED', '');
    }
  });
});
