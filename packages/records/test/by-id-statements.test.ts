// The statements of the store that find records by their ids name the tenant (`ofTenant`, get.ts), so
// PostgreSQL plans one partition of `tenant.records_v2` and not all 32: without it each read and each
// write of one record took about 1.2 ms longer, nine times in one run of `inbox.ingest` (KINB1).
// Recorded are the statements of reads through a wrapped `TenantDb` and those inside a write through a
// wrapped `commitChange`; what a writing store reads before its change is one of the reads.
import type { Change, TenantDb, TenantReadTx, TenantWriteTx, TestTenant } from '@erp/db';
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { closeConnections, createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type AccessPolicy,
  type AccessRule,
  createRecordStore,
  holdReadable,
  mayAllLinked,
  mayWrite,
  type RecordStore,
} from '../src/index.ts';
import { applyDeleteRules } from '../src/store/links.ts';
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
/** A field that points at a record of the same type and is emptied when that one is deleted. */
const POINTS = { id: newId(), key: 'points', type: 'reference' as const, targetTypeId: type.id };
type.fields.push(POINTS);
const USER = newId();
const actor = { userId: USER, staffId: null, requestId: 'test.by-id-statements' };
const ALLOW: AccessRule = { allow: true };
const OWN: AccessRule = {
  allow: true,
  when: { v: 1, root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } } },
};
/** Everything, but only of one's own records: each statement carries a condition on the row. */
const own: AccessPolicy = {
  types: {
    [type.id]: { read: OWN, create: ALLOW, update: OWN, delete: OWN, hidden: [], readonly: [] },
  },
};

describe('a statement that finds records by their ids', () => {
  let tenant: TestTenant;
  let db: TenantDb;
  let reads: RecordStore;
  let writes: RecordStore;
  let watched: TenantDb;
  let ownWrites: RecordStore;
  const schema = { types: [type] };

  beforeAll(async () => {
    tenant = await createTestTenant();
    await setRecordStorage(tenant.tenantId, 'split');
    db = getTenantDb(tenant.tenantId);
    watched = { tenantId: db.tenantId, read: (fn) => db.read((tx) => fn(recorded(tx))) };
    const storeOn = (handle: TenantDb, policy: AccessPolicy = systemPolicy()) =>
      createRecordStore({ db: handle, schema, policy, actor });
    writes = storeOn(db);
    reads = storeOn(watched);
    ownWrites = storeOn(db, own);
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

  /** Each call looks into the record table, and every statement of it names the tenant. */
  async function allNameTheTenant(calls: Record<string, () => Promise<unknown>>): Promise<void> {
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
    await allNameTheTenant(calls);
    expect((await reads.get(type.id, id))?.values[TEXT]).toBe('two');
  });

  it('also where a rule holds only for some records, for questions of rights and for a deletion', async () => {
    const made = await writes.create(type.id, { values: { [TEXT]: 'target' } });
    const points = await writes.create(type.id, { values: { [POINTS.id]: made.id } });
    const asked = { db: watched, schema, policy: own, actor };
    const link = { fieldId: POINTS.id, to: made.id };
    const rules = {
      db: watched,
      schema,
      commit: <T>(change: Change<T>) => commitChange(db, change),
    };
    const sees = async (answer: Promise<boolean>) => expect(await answer).toBe(true);
    await allNameTheTenant({
      mayWrite: () => sees(mayWrite(asked, type.id, made.id, 'update')),
      mayAllLinked: () => sees(mayAllLinked(asked, type.id, link, 'read')),
      holdReadable: () =>
        sees(
          commitChange(db, {
            actor,
            action: 'test.hold',
            object: { kind: 'test', id: made.id },
            authorize: async () => {},
            validate: async () => {},
            apply: (tx) => holdReadable(tx, asked, type.id, made.id),
            audit: () => ({}),
            events: () => [{ topic: 'test.hold', payload: {} }],
          }),
        ),
      update: () =>
        ownWrites.update(type.id, made.id, { expectedVersion: 1, values: { [TEXT]: 'mine' } }),
      remove: () => ownWrites.remove(type.id, made.id, { expectedVersion: 2 }),
      'the delete rules': () =>
        applyDeleteRules(rules, { typeId: type.id, recordId: made.id, limit: 9 }),
    });
    expect((await writes.get(type.id, points.id))?.values[POINTS.id] ?? null).toBeNull();
  });
});
