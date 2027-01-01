// T02BS08: the way back of `pnpm db:storage revert` (docs/design/part-02.md section 3, "the online
// step"). A tenant is split with the copy engine on this file's own tenants (an in-memory database
// default, as in records-split.test.ts); records are then written in the split layout by an app
// role (created, updated with a long-text value in `data_long`, soft deleted, removed, an index
// row of a field filled after the split); the revert must bring every one of those writes back
// to the old tables and leave the other tenants' rows alone. Then the round trip: a change made
// after the revert wins when the tenant is split again.
import { afterAll, describe, expect, it } from 'vitest';
import type { Row, TenantWriteTx, TestTenant } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { commitChange, getTenantDb } from '../src/index.ts';
import { recordStorageStatus, revertTenantRecords, splitRecords } from '../src/records-split.ts';
import { setRecordStorage } from '../src/storage.ts';
import {
  createTestTenant,
  pollUntil,
  purgeTenant,
  tenantDatabases,
  testRecordLayout,
  withConn,
} from '../src/testing.ts';

const F1 = newId();
const F2 = newId();
const LONG_A = 'a'.repeat(6000);
const LONG_B = 'b'.repeat(7000);

const created: string[] = [];
afterAll(async () => {
  for (const id of created) await purgeTenant(id);
}, 120_000);

async function tenant(state: 'legacy' | 'split' | 'copying' | null): Promise<TestTenant> {
  const t = await createTestTenant();
  created.push(t.tenantId);
  await setRecordStorage(t.tenantId, state);
  return t;
}

/** Plain SQL as the migrator with the tenant set; committed with `commit`, else rolled back. */
async function asTenant<T>(
  t: TestTenant,
  fn: (q: (text: string, params?: unknown[]) => Promise<Row[]>) => Promise<T>,
  commit = false,
): Promise<T> {
  return withConn('migrator', t.target, async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      const result = await fn((text, params = []) => c.query(text, params));
      await c.query(commit ? 'commit' : 'rollback');
      return result;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

/** `n` records with an index row each, in the old or the split tables. */
async function seed(
  t: TestTenant,
  typeId: string,
  n: number,
  layout: 'old' | 'v2',
): Promise<string[]> {
  const records = layout === 'old' ? 'tenant.records' : 'tenant.records_v2';
  const index = layout === 'old' ? 'tenant.record_index' : 'tenant.record_index_v2';
  const items = Array.from({ length: n }, (_, i) => ({ id: newId(), n: i + 1 }));
  await asTenant(
    t,
    async (q) => {
      await q(
        `insert into ${records} (tenant_id, id, type_id, data)
         select $1::uuid, x.id, $2::uuid, jsonb_build_object('n', x.n)
           from jsonb_to_recordset($3::jsonb) as x(id uuid, n int)`,
        [t.tenantId, typeId, JSON.stringify(items)],
      );
      await q(
        `insert into ${index} (tenant_id, type_id, record_id, field_id, v_num)
         select $1::uuid, $2::uuid, x.id, $4::uuid, x.n
           from jsonb_to_recordset($3::jsonb) as x(id uuid, n int)`,
        [t.tenantId, typeId, JSON.stringify(items), F1],
      );
    },
    true,
  );
  return items.map((x) => x.id);
}

/** A write of an app role in the layout its transaction's state names; resolves to that state. */
async function write(
  t: TestTenant,
  apply: (tx: TenantWriteTx, records: string, index: string) => Promise<void>,
): Promise<string> {
  return commitChange(getTenantDb(t.tenantId, 'client'), {
    actor: { userId: null, staffId: null, requestId: 'records-revert-test' },
    action: 'test.records_revert',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const split = tx.storage.records === 'split';
      await apply(
        tx,
        split ? 'tenant.records_v2' : 'tenant.records',
        split ? 'tenant.record_index_v2' : 'tenant.record_index',
      );
      return tx.storage.records;
    },
    audit: () => ({}),
    events: () => [{ topic: 'test.records_revert', payload: {} }],
  });
}

/** The copy engine on one tenant, with an in-memory default per tenant database. */
async function split(t: TestTenant): Promise<void> {
  const defaults = new Map(tenantDatabases().map((d) => [d.id, 'legacy' as 'legacy' | 'split']));
  await splitRecords({
    env: process.env,
    databases: [...defaults.keys()],
    async walk(fn) {
      await fn(t.tenantId);
    },
    async databaseOf(id) {
      return id === t.tenantId ? t.databaseId : null;
    },
    defaults: {
      async get(d) {
        return defaults.get(d) ?? 'legacy';
      },
      async set(d, value) {
        defaults.set(d, value);
      },
    },
    state: null,
    async saveState() {},
    log: () => {},
  });
}

const RECORD_SELECT = `id::text as id, type_id::text as type_id, owner_id, created_at, created_by,
  updated_at, updated_by, version, deleted_at, data`;
const INDEX_SELECT = `type_id::text as type_id, record_id::text as record_id,
  field_id::text as field_id, v_num::float8 as v_num, v_date::text as v_date, v_time, v_text,
  v_id::text as v_id`;

interface Tables {
  state: string | null;
  old: Row[];
  v2: Row[];
  oldIndex: Row[];
  v2Index: Row[];
}

async function tables(t: TestTenant): Promise<Tables> {
  return asTenant(t, async (q) => {
    const [state] = await q(
      `select value from tenant.storage_state where tenant_id = $1::uuid and key = 'records'`,
      [t.tenantId],
    );
    return {
      state: (state?.value as string | undefined) ?? null,
      old: await q(
        `select ${RECORD_SELECT} from tenant.records where tenant_id = $1::uuid order by id`,
        [t.tenantId],
      ),
      v2: await q(
        `select ${RECORD_SELECT}, data_long from tenant.records_v2 where tenant_id = $1::uuid order by id`,
        [t.tenantId],
      ),
      oldIndex: await q(
        `select ${INDEX_SELECT} from tenant.record_index where tenant_id = $1::uuid
          order by type_id, record_id, field_id`,
        [t.tenantId],
      ),
      v2Index: await q(
        `select ${INDEX_SELECT} from tenant.record_index_v2 where tenant_id = $1::uuid
          order by type_id, record_id, field_id`,
        [t.tenantId],
      ),
    };
  });
}

async function revertRows(t: TestTenant): Promise<{ audit: Row[]; events: Row[] }> {
  return asTenant(t, async (q) => ({
    audit: await q(
      `select action, object_kind, object_id, detail from tenant.audit_log
        where tenant_id = $1::uuid and action = 'record_storage.revert' order by at, id`,
      [t.tenantId],
    ),
    events: await q(
      `select payload from tenant.outbox
        where tenant_id = $1::uuid and topic = 'record_storage.changed'
          and payload ->> 'stage' = 'revert' order by created_at, id`,
      [t.tenantId],
    ),
  }));
}

/** The key of the tenant's records lock, as every write of an app role takes it (tenant-db.ts). */
const LOCK_KEY = `hashtextextended('erp.records:' || $1::uuid::text, 0)`;
/** The sessions that wait for that lock in this database. */
const LOCK_WAITERS = `select count(*)::int as n from pg_locks l, (select ${LOCK_KEY} as key) k
  where l.locktype = 'advisory' and not l.granted and l.objsubid = 1
    and l.database = (select oid from pg_database where datname = current_database())
    and ((l.classid::int8 << 32) | l.objid::int8) = k.key`;

/**
 * Starts the revert while an open transaction holds the tenant's lock shared, as a write of an app
 * role does, and ends that transaction (after `meanwhile`) only once the database shows the revert
 * waiting for it. A revert that ended before it waited fails the test. Answers how the revert ended.
 */
async function revertBehindWriter(
  t: TestTenant,
  meanwhile: (q: (text: string, params?: unknown[]) => Promise<Row[]>) => Promise<unknown>,
) {
  return withConn('migrator', t.target, async (writer) => {
    await writer.query('begin');
    let open = true;
    let revert: Promise<unknown> | undefined;
    try {
      await writer.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      await writer.query(`select pg_advisory_xact_lock_shared(${LOCK_KEY})`, [t.tenantId]);
      let settled = false;
      const outcome = revertTenantRecords(t.tenantId).then(
        (value) => ({ value }),
        (error: Error) => ({ error }),
      );
      revert = outcome.finally(() => {
        settled = true;
      });
      await withConn('migrator', t.target, (look) =>
        pollUntil(async () => {
          const [row] = await look.query<{ n: number }>(LOCK_WAITERS, [t.tenantId]);
          if (row?.n) return true;
          if (settled) throw new Error('the revert did not wait for the open write');
          return false;
        }),
      );
      await meanwhile((text, params = []) => writer.query(text, params));
      expect(settled, 'the revert ended while the write was open').toBe(false);
      await writer.query('commit');
      open = false;
      return await outcome;
    } finally {
      if (open) await writer.query('rollback');
      await revert;
    }
  });
}

describe('db:storage revert', () => {
  it('brings every write made in the split layout back to the old tables, and only the tenant’s', async () => {
    const a = await tenant('legacy');
    const typeId = newId();
    const [r1, r2, r3, r4, r5] = await seed(a, typeId, 5, 'old');
    // Two tenants that stay where they are: their four tables must not change.
    const other = await tenant('legacy');
    await seed(other, newId(), 3, 'old');
    const splitOther = await tenant('split');
    await seed(splitOther, newId(), 3, 'v2');
    const before = [await tables(other), await tables(splitOther)];

    await split(a);
    expect((await tables(a)).state).toBe('split');

    // Writes in the split layout, as the record store makes them.
    const created = newId();
    const states = [
      await write(a, async (tx, records, index) => {
        await tx.query(
          `insert into ${records} (tenant_id, id, type_id, data, data_long)
           values ($1::uuid, $2::uuid, $3::uuid, '{"n": 9}'::jsonb, $4::jsonb)`,
          [tx.tenantId, created, typeId, JSON.stringify({ notes: LONG_A })],
        );
        await tx.query(
          `insert into ${index} (tenant_id, type_id, record_id, field_id, v_num)
           values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 9)`,
          [tx.tenantId, typeId, created, F1],
        );
      }),
      await write(a, async (tx, records, index) => {
        await tx.query(
          `update ${records} set data = data || '{"n": 100}'::jsonb, data_long = $3::jsonb,
                 version = version + 1, updated_at = now()
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, r1, JSON.stringify({ notes: LONG_B })],
        );
        await tx.query(
          `update ${index} set v_num = 100
            where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid and field_id = $4::uuid`,
          [tx.tenantId, typeId, r1, F1],
        );
      }),
      await write(a, async (tx, records, index) => {
        await tx.query(
          `update ${records} set deleted_at = now(), version = version + 1, updated_at = now()
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, r2],
        );
        await tx.query(
          `delete from ${index} where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid`,
          [tx.tenantId, typeId, r2],
        );
      }),
      // An index row of a field filled after the split: the record's version stays.
      await write(a, async (tx, _records, index) => {
        await tx.query(
          `insert into ${index} (tenant_id, type_id, record_id, field_id, v_num)
           values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 33)`,
          [tx.tenantId, typeId, r3, F2],
        );
      }),
      // A record removed from the split table.
      await write(a, async (tx, records, index) => {
        await tx.query(
          `delete from ${index} where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid`,
          [tx.tenantId, typeId, r4],
        );
        await tx.query(`delete from ${records} where tenant_id = $1::uuid and id = $2::uuid`, [
          tx.tenantId,
          r4,
        ]);
      }),
    ];
    expect(new Set(states)).toEqual(new Set(['split']));
    const splitTables = await tables(a);

    const result = await revertTenantRecords(a.tenantId);
    expect(result).toMatchObject({
      tenantId: a.tenantId,
      previous: 'split',
      records: 3, // created, r1 and r2
      removed: 1, // r4
      indexRows: splitTables.v2Index.length,
    });

    const after = await tables(a);
    expect(after.state).toBe('legacy');
    // The split tables keep their rows.
    expect(after.v2).toEqual(splitTables.v2);
    expect(after.v2Index).toEqual(splitTables.v2Index);
    // Every v2 row reads back from the old table with its version and its long text in `data`.
    expect(after.old.map((r) => r.id)).toEqual(splitTables.v2.map((r) => r.id));
    for (const v of splitTables.v2) {
      const { data_long, data, ...rest } = v;
      const old = after.old.find((r) => r.id === v.id);
      expect(old).toEqual({ ...rest, data: { ...(data as object), ...(data_long as object) } });
    }
    const byId = new Map(after.old.map((r) => [String(r.id), r]));
    expect(byId.get(created)).toMatchObject({ version: 1, data: { n: 9, notes: LONG_A } });
    expect(byId.get(r1)).toMatchObject({ version: 2, data: { n: 100, notes: LONG_B } });
    expect(byId.get(r2)?.version).toBe(2);
    expect(byId.get(r2)?.deleted_at).not.toBeNull();
    expect(byId.get(r4)).toBeUndefined();
    expect(byId.get(r5)).toMatchObject({ version: 1, data: { n: 5 } });
    expect(after.oldIndex).toEqual(splitTables.v2Index);
    expect(after.oldIndex).toContainEqual(
      expect.objectContaining({ record_id: r3, field_id: F2, v_num: 33 }),
    );
    expect(after.oldIndex.some((r) => r.record_id === r2)).toBe(false);

    // One change: its audit row and its event.
    const { audit, events } = await revertRows(a);
    expect(audit).toEqual([
      {
        action: 'record_storage.revert',
        object_kind: 'tenant_storage',
        object_id: a.tenantId,
        detail: { stage: 'revert', rows: 3, removed: 1, index_rows: splitTables.v2Index.length },
      },
    ]);
    expect(events.map((e) => e.payload)).toEqual([{ stage: 'revert', rows: 3 }]);

    // The other tenants' rows did not change in any of the four tables.
    expect([await tables(other), await tables(splitOther)]).toEqual(before);

    // Already legacy: left as it is.
    const again = await revertTenantRecords(a.tenantId);
    expect(again).toMatchObject({ previous: 'legacy', records: 0, removed: 0, indexRows: 0 });
    expect(await tables(a)).toEqual(after);
    expect((await revertRows(a)).audit).toHaveLength(1);

    // The app writes the old tables again.
    expect(
      await write(a, async (tx, records) => {
        await tx.query(
          `update ${records} set data = data || '{"notes": "latest"}'::jsonb, version = version + 1
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, r1],
        );
      }),
    ).toBe('legacy');

    // Split again: the re-copy resets `data_long`, so the read finds the latest value.
    await split(a);
    const resplit = await tables(a);
    expect(resplit.state).toBe('split');
    const [read] = await asTenant(a, (q) =>
      q(
        `select version, coalesce(data_long -> 'notes', data -> 'notes') as notes, data_long
           from tenant.records_v2 where tenant_id = $1::uuid and id = $2::uuid`,
        [a.tenantId, r1],
      ),
    );
    expect(read).toEqual({ version: 3, notes: 'latest', data_long: {} });
    // A record not changed since the revert keeps its v2 row (same version), long text included.
    const createdRow = resplit.v2.find((r) => r.id === created);
    expect(createdRow).toMatchObject({ version: 1, data: { n: 9 }, data_long: { notes: LONG_A } });
  }, 120_000);

  it('refuses a tenant being copied and an unknown tenant, and changes nothing', async () => {
    const c = await tenant('copying');
    await seed(c, newId(), 2, 'old');
    const before = await tables(c);
    await expect(revertTenantRecords(c.tenantId)).rejects.toThrow(/being copied/);
    expect(await tables(c)).toEqual(before);
    expect((await revertRows(c)).audit).toEqual([]);

    // `status` reads each given tenant's effective state and writes nothing.
    const legacy = await tenant('legacy');
    const status = await recordStorageStatus([
      { id: c.tenantId, databaseId: c.databaseId },
      { id: legacy.tenantId, databaseId: legacy.databaseId },
    ]);
    const main = status.find((d) => d.databaseId === c.databaseId);
    expect(main).toMatchObject({
      default: expect.stringMatching(/^(legacy|split)$/),
      counts: { legacy: 1, copying: 1, split: 0 },
      unread: 0,
    });
    expect(await tables(c)).toEqual(before);

    const unknown = newId();
    await expect(revertTenantRecords(unknown)).rejects.toThrow(`tenant ${unknown} not found`);
  }, 60_000);

  // The test databases' default is the run's layout (`split` for this package): a tenant without a
  // state row follows it, like one made before the default changed that the online step has not
  // adopted yet (T02BS07, the residual window). Its old rows v2 never got must survive the revert.
  it.runIf(testRecordLayout() === 'split')(
    'keeps the old rows of a tenant the online step has not adopted yet',
    async () => {
      const t = await tenant(null);
      const typeId = newId();
      const [o1, o2] = await seed(t, typeId, 2, 'old');
      const made = newId();
      expect(
        await write(t, async (tx, records, index) => {
          await tx.query(
            `insert into ${records} (tenant_id, id, type_id, data, data_long)
             values ($1::uuid, $2::uuid, $3::uuid, '{"n": 7}'::jsonb, $4::jsonb)`,
            [tx.tenantId, made, typeId, JSON.stringify({ notes: LONG_A })],
          );
          await tx.query(
            `insert into ${index} (tenant_id, type_id, record_id, field_id, v_num)
             values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 7)`,
            [tx.tenantId, typeId, made, F1],
          );
        }),
      ).toBe('split');
      const before = await tables(t);
      expect(before.state).toBeNull();

      const result = await revertTenantRecords(t.tenantId);
      expect(result).toMatchObject({ previous: 'split', records: 1, removed: 0, indexRows: 1 });

      const after = await tables(t);
      expect(after.state).toBe('legacy');
      expect(after.v2).toEqual(before.v2);
      expect(after.v2Index).toEqual(before.v2Index);
      const ids = after.old.map((r) => String(r.id));
      expect(ids).toEqual(expect.arrayContaining([o1, o2, made]));
      expect(ids).toHaveLength(3);
      expect(after.old.find((r) => r.id === made)).toMatchObject({
        version: 1,
        data: { n: 7, notes: LONG_A },
      });
      expect(after.old.find((r) => r.id === o1)).toEqual(before.old.find((r) => r.id === o1));
      // The old records keep their index rows; the new one gets its v2 row.
      expect(after.oldIndex.map((r) => r.record_id).sort()).toEqual([o1, o2, made].sort());
    },
    60_000,
  );

  it('changes nothing when the revert fails halfway (one transaction)', async () => {
    const t = await tenant('legacy');
    const typeId = newId();
    const [r1] = await seed(t, typeId, 2, 'old');
    await split(t);
    await write(t, async (tx, records) => {
      await tx.query(
        `update ${records} set data = data || '{"n": 50}'::jsonb, version = version + 1
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, r1],
      );
    });
    const before = await tables(t);
    // Another session holds a lock on one of the tenant's old index rows: the revert writes the
    // records, then waits at the index past its 10 seconds and its transaction ends.
    await withConn('migrator', t.target, async (c) => {
      await c.query('begin');
      try {
        await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
        await c.query(
          `select 1 from tenant.record_index where tenant_id = $1::uuid and record_id = $2::uuid
             for update`,
          [t.tenantId, r1],
        );
        await expect(revertTenantRecords(t.tenantId)).rejects.toMatchObject({ code: '55P03' });
      } finally {
        await c.query('rollback');
      }
    });
    expect(await tables(t)).toEqual(before);
    expect((await revertRows(t)).audit).toEqual([]);
  }, 60_000);

  it('waits for a write that is under way, and brings back what it wrote', async () => {
    const t = await tenant('legacy');
    const typeId = newId();
    const [r1] = await seed(t, typeId, 2, 'old');
    await split(t);
    const late = newId();
    const outcome = await revertBehindWriter(t, async (q) => {
      await q(
        `insert into tenant.records_v2 (tenant_id, id, type_id, data)
         values ($1::uuid, $2::uuid, $3::uuid, '{"n": 9}'::jsonb)`,
        [t.tenantId, late, typeId],
      );
      await q(
        `update tenant.records_v2 set data = data || '{"n": 77}'::jsonb, version = version + 1
          where tenant_id = $1::uuid and id = $2::uuid`,
        [t.tenantId, r1],
      );
    });
    expect(outcome).toMatchObject({ value: { previous: 'split', records: 2, removed: 0 } });
    const after = await tables(t);
    expect(after.state).toBe('legacy');
    expect(after.old.find((r) => r.id === late)).toMatchObject({ version: 1, data: { n: 9 } });
    expect(after.old.find((r) => r.id === r1)).toMatchObject({ version: 2, data: { n: 77 } });
  }, 60_000);

  it('looks at the state again once it has the lock: reverted meanwhile, it changes nothing', async () => {
    const t = await tenant('legacy');
    const typeId = newId();
    const [r1] = await seed(t, typeId, 2, 'old');
    await split(t);
    // What another revert leaves: the state `legacy`, and a later write in the old tables that the
    // split tables never got.
    const later = newId();
    const outcome = await revertBehindWriter(t, async (q) => {
      await q(
        `update tenant.storage_state set value = 'legacy', updated_at = now()
          where tenant_id = $1::uuid and key = 'records'`,
        [t.tenantId],
      );
      await q(
        `insert into tenant.records (tenant_id, id, type_id, data)
         values ($1::uuid, $2::uuid, $3::uuid, '{"n": 5}'::jsonb)`,
        [t.tenantId, later, typeId],
      );
    });
    expect(outcome).toMatchObject({
      error: { message: `tenant ${t.tenantId} became legacy while the revert waited` },
    });
    const after = await tables(t);
    expect(after.state).toBe('legacy');
    expect(after.old.map((r) => r.id)).toEqual(expect.arrayContaining([r1, later]));
    expect(after.old).toHaveLength(3);
    expect(after.oldIndex).toHaveLength(2);
    expect((await revertRows(t)).audit).toEqual([]);
  }, 60_000);
});
