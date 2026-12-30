// T07DS08 review: `writeComputed` (records.md §6.15) while the online step 0250_records_split
// moves its tenant (state `copying`). The copy engine copies an old row over its split row only
// when its version is higher, and `writeComputed` keeps the version, so a computed value written
// into an old row the engine had already copied must reach the split row too; otherwise the
// tenant reads the value from before the recalculation once it is `split`. The engine runs on
// this tenant alone with an in-memory default, independent of the layout of the run.
import { type Actor, commitChange, getTenantDb, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { createTestTenant, purgeTenant, tenantDatabases, withConn } from '@erp/db/testing';
import { afterAll, describe, expect, it } from 'vitest';
import { type SplitPoint, splitRecords } from '../../../db/src/records-split.ts';
import {
  createRecordStore,
  type FieldDef,
  type RecordTypeDef,
  type SchemaView,
  writeComputed,
} from '../../src/index.ts';
import { systemPolicy } from '../../src/system.ts';
import { sampleSchema } from '../../src/testing.ts';

const ACTOR: Actor = { userId: null, staffId: null, requestId: 'test.computed-write-copying' };
const base = sampleSchema().types.find((t) => t.storage === 'json') as RecordTypeDef;
const NUMBER = (base.fields.find((f) => f.key === 'number') as FieldDef).id;
const DOUBLE = newId();
const TYPE: RecordTypeDef = {
  ...base,
  fields: [
    ...base.fields,
    { id: DOUBLE, key: 'x_double', type: 'number', computed: { formula: 'number * 2' } },
  ],
};
const VIEW: SchemaView = { types: [TYPE] };

const created: string[] = [];
afterAll(async () => {
  for (const id of created) await purgeTenant(id);
}, 60_000);

describe('writeComputed while the tenant moves to the split tables', () => {
  it('a value written into an old row already copied reaches the split row, without a version', async () => {
    // The split of the shared record table is the subject.
    const t = await createTestTenant({ placement: 'shared' });
    created.push(t.tenantId);
    await setRecordStorage(t.tenantId, 'legacy');
    const db = getTenantDb(t.tenantId);
    const seeded = Array.from({ length: 3 }, (_, i) => ({ id: newId(), n: i + 1 }));
    await withConn('migrator', t.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      await c.query(
        `insert into tenant.records (tenant_id, id, type_id, data)
         select $1::uuid, x.id, $2::uuid, jsonb_build_object($3::text, x.n)
           from jsonb_to_recordset($4::jsonb) as x(id uuid, n int)`,
        [t.tenantId, TYPE.id, NUMBER, JSON.stringify(seeded)],
      );
      await c.query('commit');
    });

    let written: string[] | null = null;
    let stateThen: string | null = null;
    const write = () =>
      commitChange(db, {
        actor: ACTOR,
        action: 'test.write_computed',
        object: { kind: 'test', id: newId() },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          stateThen = tx.storage.records;
          return writeComputed(
            tx,
            TYPE,
            seeded.map((s) => ({ id: s.id, values: { [DOUBLE]: 2 * s.n } })),
          );
        },
        audit: () => ({}),
        events: () => [{ topic: 'test.write_computed', payload: {} }],
      });

    let state: Json | null = null;
    const defaults = new Map(tenantDatabases().map((d) => [d.id, 'legacy' as 'legacy' | 'split']));
    await splitRecords({
      env: process.env,
      databases: [...defaults.keys()],
      async walk(fn) {
        await fn(t.tenantId);
      },
      async databaseOf() {
        return t.databaseId;
      },
      defaults: {
        async get(databaseId) {
          return defaults.get(databaseId) ?? 'legacy';
        },
        async set(databaseId, value) {
          defaults.set(databaseId, value);
        },
      },
      state,
      async saveState(next) {
        state = next;
      },
      log: () => {},
      async at(point: SplitPoint) {
        // After the batch that copied every seeded row, before the catch-up and the flip.
        if (point === 'copied' && written === null) written = await write();
      },
    });

    expect(stateThen).toBe('copying');
    expect(written).toEqual(seeded.map((s) => s.id));
    expect(await db.read(async (tx) => tx.storage.records)).toBe('split');
    // The split rows hold the written values (the field has no `ready` row, so a read of the
    // store would compute it again and hide a stale stored value: the rows are read as they are).
    const v2 = await withConn('migrator', t.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      const rows = await c.query(
        `select id::text as id, version, data from tenant.records_v2
          where tenant_id = $1::uuid order by id`,
        [t.tenantId],
      );
      await c.query('commit');
      return (Array.isArray(rows) ? rows : (rows as { rows: unknown[] }).rows) as {
        id: string;
        version: number;
        data: Record<string, unknown>;
      }[];
    });
    expect(v2.map((r) => [r.id, Number(r.version), r.data])).toEqual(
      seeded.map((s) => [s.id, 1, { [NUMBER]: s.n, [DOUBLE]: 2 * s.n }]),
    );
    const store = createRecordStore({ db, schema: VIEW, policy: systemPolicy(), actor: ACTOR });
    const rows = await store.getMany(
      TYPE.id,
      seeded.map((s) => s.id),
    );
    expect(rows.map((r) => r.version)).toEqual([1, 1, 1]);
  }, 120_000);
});
