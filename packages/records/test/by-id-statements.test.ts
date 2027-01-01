// The statements of the store that find records by their ids name the tenant (`ofTenant`, get.ts), so
// PostgreSQL plans one partition of `tenant.records_v2` and not all 32: without it each read and each
// write of one record took about 1.2 ms longer, nine times in one run of `inbox.ingest` (KINB1).
// Every statement that reads, locks or changes the record table is recorded, those of reads through a
// wrapped `TenantDb`, those of writes through a wrapped `commitChange`.
import type { Change, TenantDb, TenantReadTx, TenantWriteTx, TestTenant } from '@erp/db';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { closeConnections, createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRecordStore, type RecordStore } from '../src/index.ts';
import { systemPolicy } from '../src/system.ts';
import { sampleSchema } from '../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

interface Sent {
  text: string;
  params: readonly unknown[];
}
const sent = vi.hoisted(() => [] as Sent[]);
const recorded = vi.hoisted(
  () =>
    <T extends TenantReadTx>(tx: T): T => ({
      ...tx,
      tenantId: tx.tenantId,
      storage: tx.storage,
      query: (text: string, params: unknown[] = []) => {
        sent.push({ text, params: [...params] });
        return tx.query(text, params);
      },
    }),
);
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    commitChange: <T>(db: TenantDb, change: Change<T>) =>
      real.commitChange(db, {
        ...change,
        authorize: (tx: TenantWriteTx) => change.authorize(recorded(tx)),
        validate: (tx: TenantWriteTx) => change.validate(recorded(tx)),
        apply: (tx: TenantWriteTx) => change.apply(recorded(tx)),
      }),
  };
});

/** The sample type stored in the split table, without `indexed` fields: no index statements. */
const sample = sampleSchema().types.find((t) => t.storage === 'json');
if (!sample) throw new Error('no json sample type');
const type = { ...sample, fields: sample.fields.map(({ indexed: _, ...f }) => f) };
const TEXT = type.fields.find((f) => f.key === 'text')?.id as string;

describe('a statement that finds records by their ids', () => {
  let tenant: TestTenant;
  let db: TenantDb;
  let reads: RecordStore;
  let writes: RecordStore;

  beforeAll(async () => {
    tenant = await createTestTenant();
    await setRecordStorage(tenant.tenantId, 'split');
    db = getTenantDb(tenant.tenantId);
    const storeOn = (handle: TenantDb) =>
      createRecordStore({
        db: handle,
        schema: { types: [type] },
        policy: systemPolicy(),
        actor: { userId: newId(), staffId: null, requestId: 'test.by-id-statements' },
      });
    writes = storeOn(db);
    reads = storeOn({ tenantId: db.tenantId, read: (fn) => db.read((tx) => fn(recorded(tx))) });
  }, 60_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  /** The statements of `call` that look into the record table. */
  async function sentBy(call: () => Promise<unknown>): Promise<Sent[]> {
    sent.length = 0;
    await call();
    return sent.filter(
      (s) =>
        s.text.includes('tenant.records_v2') && !/^\s*insert into tenant\.records_v2/.test(s.text),
    );
  }

  /** The partitions of the record table that the plan of a statement holds or had to leave out. */
  async function planned({ text, params }: Sent): Promise<number> {
    const rows = await db.read((tx) =>
      tx.query<{ 'QUERY PLAN': string }>(`explain ${text}`, [...params]),
    );
    const plan = rows.map((r) => r['QUERY PLAN']).join('\n');
    const held = new Set(plan.match(/records_v2_p\d+(?= )/g) ?? []).size;
    return held + Number(/Subplans Removed: (\d+)/.exec(plan)?.[1] ?? 0);
  }

  it('names the tenant and plans its one partition, for reads and for writes', async () => {
    const id = newId();
    let version = 0;
    const calls: Record<string, () => Promise<unknown>> = {
      create: async () => {
        version = (await writes.create(type.id, { id, values: { [TEXT]: 'one' } })).version;
      },
      get: () => reads.get(type.id, id),
      getMany: () => reads.getMany(type.id, [id, newId()]),
      labels: () => reads.labels(type.id, [id]),
      history: () => reads.history(type.id, id),
      update: () =>
        writes.update(type.id, id, { expectedVersion: version, values: { [TEXT]: 'two' } }),
    };
    for (const [name, call] of Object.entries(calls)) {
      const statements = await sentBy(call);
      expect(statements.length, name).toBeGreaterThan(0);
      for (const s of statements) {
        expect(s.text, name).toMatch(/\btenant_id = \$\d+::uuid/);
        expect(s.params, name).toContain(tenant.tenantId);
        // The plan of a statement that writes or locks needs the rights of a write.
        if (!/^\s*(with|update)|for update|for key share/.test(s.text)) {
          expect(await planned(s), `${name}: ${s.text}`).toBe(1);
        }
      }
    }
    expect((await reads.get(type.id, id))?.values[TEXT]).toBe('two');
  });
});
