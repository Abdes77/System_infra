// The field type `orgUnit` costs nothing where it is not used (step T12CS03): a `create` and an
// `update` of a type without an `orgUnit` field send exactly as many statements as before the
// step. `commitChange` is wrapped so that every stage of the write (`authorize`, `validate`,
// `apply`) gets a transaction that counts what is sent through it; the audit and outbox rows of
// `commitChange` itself are not counted, they are the same for every write.
import type { Change, TenantDb, TenantWriteTx, TestTenant } from '@erp/db';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRecordStore, type RecordStore, type SchemaView } from '../../src/index.ts';
import { systemPolicy } from '../../src/system.ts';
import { sampleSchema } from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const sent = vi.hoisted(() => ({ count: 0 }));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const counting = (tx: TenantWriteTx): TenantWriteTx => ({
    tenantId: tx.tenantId,
    storage: tx.storage,
    query: ((text: string, params?: unknown[]) => {
      sent.count += 1;
      return tx.query(text, params as never);
    }) as TenantWriteTx['query'],
  });
  return {
    ...real,
    commitChange: <T>(db: TenantDb, change: Change<T>) =>
      real.commitChange(db, {
        ...change,
        authorize: (tx: TenantWriteTx) => change.authorize(counting(tx)),
        validate: (tx: TenantWriteTx) => change.validate(counting(tx)),
        apply: (tx: TenantWriteTx) => change.apply(counting(tx)),
      }),
  };
});

/**
 * Statements of one write of the sample types, without `indexed` flags, unique, numbered or
 * attachment fields, with `systemPolicy()` and no `commandId`. Measured on the code before this
 * step's first edit: this file was run on commit 0c68578c (the store without `orgUnit`), and the
 * counts it printed are these literals. Equal on both storage settings.
 */
const BEFORE = { create: 4, update: 5 } as const;

/** The sample schema with no field flagged `indexed`, whatever `SAMPLE_FORCE_INDEXED` says. */
const plainSchema = (): SchemaView => ({
  types: sampleSchema().types.map((t) => ({
    ...t,
    fields: t.fields.map(({ indexed: _indexed, ...f }) => f),
  })),
});

describe.each(['json', 'table'] as const)('statements of a write on %s storage', (storage) => {
  let tenant: TestTenant;
  let store: RecordStore;
  const schema = plainSchema();
  const type = schema.types.find((t) => t.storage === storage) as SchemaView['types'][number];
  const text = type.fields.find((f) => f.key === 'text')?.id as string;
  const user = type.fields.find((f) => f.key === 'user')?.id as string;

  beforeAll(async () => {
    // The number was counted on the shared record table, with the write of its index entries.
    tenant = await createTestTenant({ placement: 'shared' });
    store = createRecordStore({
      db: getTenantDb(tenant.tenantId),
      schema,
      policy: systemPolicy(),
      actor: { userId: newId(), staffId: null, requestId: 'test.org-unit-statements' },
    });
  }, 60_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('create and update of a type without orgUnit fields send as many statements as before', async () => {
    sent.count = 0;
    const row = await store.create(type.id, { values: { [text]: 'Counted', [user]: newId() } });
    const created = sent.count;
    sent.count = 0;
    await store.update(type.id, row.id, {
      expectedVersion: row.version,
      values: { [text]: 'Counted again', [user]: newId() },
    });
    const updated = sent.count;
    expect({ create: created, update: updated }).toEqual(BEFORE);
  });
});
