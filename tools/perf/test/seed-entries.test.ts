// The perf seed's index entries (step T01BS06): the SQL the seed runs (`entrySql`, built from
// `indexValueSql` and `indexColumnOf`) writes the same entries `maintainIndex` writes when the
// record store creates the records, and `stateRowsSql` writes ready state rows.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { newId } from '../../../packages/db/src/id.ts';
import type { TestTenant } from '../../../packages/db/src/index.ts';
import { getTenantDb } from '../../../packages/db/src/index.ts';
import { setRecordStorage } from '../../../packages/db/src/storage.ts';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  restoreProcessEnv,
  withConn,
} from '../../../packages/db/src/testing.ts';
import { createRecordStore } from '../../../packages/records/src/index.ts';
import { systemPolicy } from '../../../packages/records/src/system.ts';
import { INDEXED_KEYS, type PerfState, schemaOf } from '../model.ts';
import { entrySql, stateRowsSql } from '../seed.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const state = (): PerfState => ({
  bigTenantId: newId(),
  smallTenantIds: [],
  typeId: newId(),
  fields: {
    status: newId(),
    category: newId(),
    amount: newId(),
    price: newId(),
    day: newId(),
    moment: newId(),
    title: newId(),
    assignee: newId(),
  },
  statusOptions: ['status_1', 'status_2'],
  categoryOptions: ['category_1'],
  unusedCategory: 'category_archived',
  userIds: [newId()],
  bigRecords: 0,
  smallTenants: 0,
  perSmallTenant: 0,
  seededAt: new Date().toISOString(),
});

interface Entry {
  record_id: string;
  field_id: string;
  v_num: string | null;
  v_date: string | null;
  v_time: string | null;
  v_text: string | null;
  v_id: string | null;
}

let tenant: TestTenant;
const perf = state();

/** One transaction as the table owner with the tenant set (the seed's way). */
const asOwner = <T>(fn: (q: (text: string, p?: unknown[]) => Promise<T[]>) => Promise<T[]>) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      const rows = await fn((text, p) => c.query(text, p ?? []) as Promise<T[]>);
      await c.query('commit');
      return rows;
    } catch (e) {
      await c.query('rollback');
      throw e;
    }
  });

const entries = () =>
  asOwner<Entry>((q) =>
    q(
      `select record_id::text, field_id::text, v_num::text, v_date::text, v_time::text, v_text, v_id::text
         from tenant.record_index order by record_id, field_id`,
    ),
  );

beforeAll(async () => {
  tenant = await createTestTenant();
  // The perf seed writes the old tables (T02BS18 moves it): this tenant stays on them, whatever
  // the layout of the run, so the store writes where the seed's SQL and `entries()` read.
  await setRecordStorage(tenant.tenantId, 'legacy');
});
afterAll(async () => {
  await purgeTenant(tenant.tenantId);
});

describe('the seed entry SQL', () => {
  it('flags exactly the three fields the seed writes', () => {
    const flagged = schemaOf(perf)
      .types[0]?.fields.filter((f) => f.indexed === true)
      .map((f) => f.key)
      .sort();
    expect(flagged).toEqual([...INDEXED_KEYS].sort());
  });

  it('writes the entries maintainIndex writes, and ready state rows', async () => {
    const f = perf.fields;
    const store = createRecordStore({
      db: getTenantDb(tenant.tenantId),
      schema: schemaOf(perf),
      policy: systemPolicy(),
      actor: { userId: perf.userIds[0] as string, staffId: null, requestId: 'test.seed-entries' },
    });
    const full = (n: number, extra: Record<string, unknown> = {}) =>
      ({
        [f.status]: perf.statusOptions[n % 2],
        [f.category]: 'category_1',
        [f.amount]: 100 * n + 0.5,
        [f.price]: { amount: 1000 + n, currency: 'EUR' },
        [f.day]: `2024-0${1 + (n % 9)}-1${n % 9}`,
        [f.moment]: '2024-05-04T10:20:30.000Z',
        [f.title]: `Record ${n}`,
        [f.assignee]: perf.userIds[0],
        ...extra,
      }) as never;
    await store.create(perf.typeId, { values: full(1) });
    await store.create(perf.typeId, { values: full(2) });
    // A record without an amount and a record without a status or a day get fewer entries.
    await store.create(perf.typeId, { values: full(3, { [f.amount]: null }) });
    await store.create(perf.typeId, {
      values: full(4, { [f.status]: null, [f.day]: null }),
    });
    const gone = await store.create(perf.typeId, { values: full(5) });
    await store.remove(perf.typeId, gone.id, { expectedVersion: 1 });

    const written = await entries();
    // 3 + 3 + 2 + 1 entries for the four live records, none for the removed one.
    expect(written).toHaveLength(9);
    const states = await asOwner<{ field_id: string; ready: boolean }>((q) =>
      q(`select field_id::text, ready from tenant.record_index_fields`),
    );
    expect(states).toHaveLength(3);
    expect(states.every((s) => !s.ready)).toBe(true);

    // Empty the index, write it with the seed's SQL.
    await asOwner((q) =>
      q('delete from tenant.record_index').then(() => q('delete from tenant.record_index_fields')),
    );
    expect(await entries()).toEqual([]);
    for (const key of INDEXED_KEYS) {
      await asOwner((q) => q(entrySql(perf, key), [tenant.tenantId]));
    }
    expect(await entries()).toEqual(written);

    await asOwner((q) => q(stateRowsSql(perf), [tenant.tenantId]));
    const seeded = await asOwner<{ field_id: string; ready: boolean; ready_at: string | null }>(
      (q) =>
        q(
          `select field_id::text, ready, ready_at::text from tenant.record_index_fields order by field_id`,
        ),
    );
    expect(seeded.map((s) => s.field_id)).toEqual([f.status, f.amount, f.day].sort());
    expect(seeded.every((s) => s.ready && s.ready_at !== null)).toBe(true);
  });
});
