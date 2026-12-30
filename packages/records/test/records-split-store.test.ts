// T02BS07: the record store keeps working while the online step 0250_records_split moves its
// tenant (docs/design/part-02.md 2.15, section 3). A tenant pinned `legacy` with records and
// ready index entries is moved by the copy engine of `@erp/db` while the store creates, updates
// and removes records of it; afterwards the tenant is `split`, the store reads every record as it
// was last written, and a list still finds records through the index (now `record_index_v2`).
// The engine runs on this tenant alone with an in-memory default, independent of the layout of
// the run (`pnpm test:legacy` runs this file too).
import type { Actor, Json } from '@erp/db';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { createTestTenant, purgeTenant, tenantDatabases, withConn } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { type SplitPoint, splitRecords } from '../../db/src/records-split.ts';
import {
  createRecordStore,
  type Expr,
  ensureRecordIndexFields,
  type FillBudget,
  fillRecordIndex,
  indexPlanCounts,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
} from '../src/index.ts';
import { systemPolicy } from '../src/system.ts';
import { sampleSchema } from '../src/testing.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const ACTOR: Actor = { userId: newId(), staffId: null, requestId: 'test.records-split-store' };
const UNLIMITED: FillBudget = {
  remainingMs: () => Number.POSITIVE_INFINITY,
  expired: () => false,
};
const base = sampleSchema().types.find((t) => t.storage === 'json') as RecordTypeDef;
// Only `number` is flagged, also with `SAMPLE_FORCE_INDEXED=1`: the state rows are counted.
const TYPE: RecordTypeDef = {
  ...base,
  fields: base.fields.map((f) => ({ ...f, indexed: f.key === 'number' })),
};
const VIEW: SchemaView = { types: [TYPE] };
const fid = (key: string): string => {
  const field = TYPE.fields.find((f) => f.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field.id;
};
const TEXT = fid('text');
const NUMBER = fid('number');
const eqNumber = (value: number): Expr => ({
  v: 1,
  root: { op: 'eq', left: { field: NUMBER }, right: { value } },
});
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

vi.stubEnv('RECORD_INDEX', '');

const created: string[] = [];
afterAll(async () => {
  for (const id of created) await purgeTenant(id);
}, 60_000);

interface Kept {
  version: number;
  text: string;
  number: number;
  removed: boolean;
}

describe('the record store while its tenant moves to the split tables', () => {
  it('loses no create, update or remove, and reads and lists through the index afterwards', async () => {
    // The split of the shared record table is the subject.
    const t = await createTestTenant({ placement: 'shared' });
    created.push(t.tenantId);
    await setRecordStorage(t.tenantId, 'legacy');
    const db = getTenantDb(t.tenantId);
    const store: RecordStore = createRecordStore({
      db,
      schema: VIEW,
      policy: systemPolicy(),
      actor: ACTOR,
    });

    // 1,500 records in the old table (two copy batches), then their index entries, ready.
    const seeded = Array.from({ length: 1500 }, (_, i) => ({ id: newId(), n: i + 1 }));
    await withConn('migrator', t.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      await c.query(
        `insert into tenant.records (tenant_id, id, type_id, data)
         select $1::uuid, x.id, $2::uuid, jsonb_build_object($3::text, 'r-' || x.n, $4::text, x.n)
           from jsonb_to_recordset($5::jsonb) as x(id uuid, n int)`,
        [t.tenantId, TYPE.id, TEXT, NUMBER, JSON.stringify(seeded)],
      );
      await c.query('commit');
    });
    expect(await ensureRecordIndexFields(db, VIEW)).toEqual([{ typeId: TYPE.id, fieldId: NUMBER }]);
    const fill = await fillRecordIndex(db, VIEW, UNLIMITED, {
      now: () => new Date(Date.now() + 61_000),
    });
    expect(fill).toMatchObject({ ready: [NUMBER], done: true });

    const kept = new Map<string, Kept>();
    for (const s of seeded) {
      kept.set(s.id, { version: 1, text: `r-${s.n}`, number: s.n, removed: false });
    }
    // Writer k changes only the records of share k, so its own view of each is current.
    const shares: string[][] = [[], [], []];
    seeded.forEach((s, i) => {
      shares[i % 3]?.push(s.id);
    });
    const errors: unknown[] = [];
    const states = new Set<string>();
    let nextNumber = 100_000;

    const step = async (share: number): Promise<void> => {
      const mine = shares[share] ?? [];
      const live = mine.filter((id) => kept.get(id)?.removed === false);
      const roll = Math.random();
      if (roll < 0.3 || live.length === 0) {
        const number = nextNumber++;
        const row = await store.create(TYPE.id, {
          values: { [TEXT]: `new-${number}`, [NUMBER]: number },
        });
        kept.set(row.id, { version: row.version, text: `new-${number}`, number, removed: false });
        mine.push(row.id);
      } else {
        const id = live[Math.floor(Math.random() * live.length)] as string;
        const was = kept.get(id) as Kept;
        if (roll < 0.85) {
          const number = nextNumber++;
          const row = await store.update(TYPE.id, id, {
            expectedVersion: was.version,
            values: { [TEXT]: `upd-${number}`, [NUMBER]: number },
          });
          kept.set(id, { version: row.version, text: `upd-${number}`, number, removed: false });
        } else {
          await store.remove(TYPE.id, id, { expectedVersion: was.version });
          kept.set(id, { ...was, removed: true });
        }
      }
      states.add(await db.read(async (tx) => tx.storage.records));
    };

    let running = true;
    const writers = [0, 1, 2].map(async (share) => {
      while (running) {
        try {
          await step(share);
        } catch (error) {
          errors.push(error);
        }
        await sleep(Math.random() * 3);
      }
    });
    const readers = (async () => {
      while (running) {
        try {
          const page = await store.list({ typeId: TYPE.id, limit: 20 });
          if (page.rows.length === 0) throw new Error('a list found no record');
        } catch (error) {
          errors.push(error);
        }
        await sleep(5);
      }
    })();

    let state: Json | null = null;
    const defaults = new Map(tenantDatabases().map((d) => [d.id, 'legacy' as 'legacy' | 'split']));
    const result = await splitRecords({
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
        // Room for the store's writes between the batches, and writers queued behind the flip.
        if (point === 'copied') await sleep(40);
        if (point === 'flip') await sleep(30);
      },
    });
    await sleep(200);
    running = false;
    await Promise.all([...writers, readers]);

    expect(errors).toEqual([]);
    // Writes went on while the tenant was copied and after it was split.
    expect(states.has('copying')).toBe(true);
    expect(states.has('split')).toBe(true);
    expect(result.tenants).toHaveLength(1);
    expect(result.lockMs).toBeLessThan(500);
    expect(result.repaired).toBe(0);
    expect(await db.read(async (tx) => tx.storage.records)).toBe('split');

    // Every record reads as it was last written; a removed one is gone.
    const ids = [...kept.keys()];
    for (let i = 0; i < ids.length; i += 100) {
      const part = ids.slice(i, i + 100);
      const rows = await store.getMany(TYPE.id, part);
      const got = new Map(rows.map((r) => [r.id, r]));
      for (const id of part) {
        const want = kept.get(id) as Kept;
        const row = got.get(id);
        if (want.removed) {
          expect(row, id).toBeUndefined();
        } else {
          expect(row?.version, id).toBe(want.version);
          expect(row?.values[TEXT], id).toBe(want.text);
          expect(row?.values[NUMBER], id).toBe(want.number);
        }
      }
    }
    const live = [...kept.values()].filter((k) => !k.removed);
    const totals = await store.totals({ typeId: TYPE.id, measures: [{ fn: 'count' }] });
    expect(totals.groups).toEqual([{ key: null, values: [live.length] }]);

    // The index moved with the records: a filter on the indexed field is a lookup and finds
    // the right record, for a seeded, an updated and a created one.
    const samples = [
      ...live.filter((k) => k.text.startsWith('r-')).slice(0, 2),
      ...live.filter((k) => k.text.startsWith('upd-')).slice(0, 2),
      ...live.filter((k) => k.text.startsWith('new-')).slice(0, 2),
    ];
    expect(samples.length).toBeGreaterThanOrEqual(4);
    for (const k of samples) {
      const before = indexPlanCounts().lookup;
      const page = await store.list({ typeId: TYPE.id, filter: eqNumber(k.number) });
      expect(page.rows.map((r) => r.values[TEXT])).toEqual([k.text]);
      expect(indexPlanCounts().lookup).toBe(before + 1);
    }
  }, 120_000);
});
