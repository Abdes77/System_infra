// The outbox-only transactions and processOutbox act on a row wherever it is (T11AS03, design
// part-11 2.3; tenancy §5.1, §5.4): `outbox_v2` first, then the old `outbox`, always for the
// transaction's tenant and never on another tenant's row. Rows are seeded straight into either
// table, so these cases hold whatever the database's flag is.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OutboxDelivery, TestTenant } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import {
  commitChange,
  failEvent,
  getTenantDb,
  markEventDone,
  outboxRow,
  processOutbox,
  settleEvents,
  settleOutboxRows,
  updateOutboxRow,
} from '../../src/index.ts';
import { createTestTenant, newTenantId, purgeTenant } from '../../src/testing.ts';
import { pointers, testChange } from '../write-path/support.ts';
import { asAdmin, type OutboxName, outboxIn, seedOutbox } from './support.ts';

const TABLES: OutboxName[] = ['tenant.outbox_v2', 'tenant.outbox'];

describe('the outbox, in either table', () => {
  let tenant: TestTenant;
  let other: TestTenant;
  beforeAll(async () => {
    tenant = await createTestTenant();
    other = await createTestTenant();
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
    await purgeTenant(other.tenantId);
  });
  const db = () => getTenantDb(tenant.tenantId);
  /** Runs `fn` in a write transaction of the tenant (a change that writes one audit row). */
  const inWrite = <T>(fn: Parameters<typeof testChange<T>>[1]['apply']) => {
    let out: T | undefined;
    return commitChange(
      db(),
      testChange<T>(newTenantId(), {
        apply: async (tx) => {
          out = await fn?.(tx);
          return out as T;
        },
      }),
    ).then(() => out as T);
  };

  it.each(TABLES)('markEventDone records the job and closes an event of %s', async (table) => {
    const id = await seedOutbox(tenant, table, 'test.logs.done');
    await markEventDone(db(), id, 'on.a', ['on.a', 'on.b']);
    expect((await outboxIn(tenant, table, id))?.processed).toBe(false);
    await markEventDone(db(), id, 'on.b', ['on.a', 'on.b']);
    expect((await outboxIn(tenant, table, id))?.processed).toBe(true);
    const done = await asAdmin(tenant, (q) =>
      q<{ job: string }>(`select job from tenant.jobs_done where outbox_id = $1 order by job`, [
        id,
      ]),
    );
    expect(done.map((d) => d.job)).toEqual(['on.a', 'on.b']);
  });

  it.each(TABLES)('markEventDone with hold points again at an open event of %s', async (table) => {
    const topic = `test.logs.hold.${newId().replaceAll('-', '')}`;
    const id = await seedOutbox(tenant, table, topic);
    await markEventDone(db(), id, 'on.a', ['on.a'], { hold: true });
    expect((await outboxIn(tenant, table, id))?.processed).toBe(false);
    const due = await pointers(tenant, 'outbox_id = $1::uuid', [id]);
    expect(due.map((p) => p.topic)).toEqual([topic]);
  });

  it('markEventDone, settleEvents and failEvent never touch an event of another tenant', async () => {
    for (const table of TABLES) {
      const foreign = await seedOutbox(other, table, 'test.logs.foreign');
      await markEventDone(db(), foreign, 'on.a', ['on.a']);
      expect(await settleEvents(db(), [foreign])).toBe(0);
      await failEvent(db(), foreign);
      expect(await outboxIn(other, table, foreign)).toMatchObject({
        attempts: 0,
        processed: false,
      });
      // The pointer of a hold is written only for an event of the transaction's tenant.
      await markEventDone(db(), foreign, 'on.b', ['on.b'], { hold: true });
      expect(await pointers(tenant, 'outbox_id = $1::uuid', [foreign])).toEqual([]);
    }
  });

  it('settleEvents closes the given open events of both tables and counts them', async () => {
    const inV2 = await seedOutbox(tenant, 'tenant.outbox_v2', 'test.logs.settle');
    const inOld = await seedOutbox(tenant, 'tenant.outbox', 'test.logs.settle');
    const foreign = await seedOutbox(other, 'tenant.outbox_v2', 'test.logs.settle');
    expect(await settleEvents(db(), [inV2, inOld, foreign, newId()])).toBe(2);
    expect((await outboxIn(tenant, 'tenant.outbox_v2', inV2))?.processed).toBe(true);
    expect((await outboxIn(tenant, 'tenant.outbox', inOld))?.processed).toBe(true);
    expect((await outboxIn(other, 'tenant.outbox_v2', foreign))?.processed).toBe(false);
    // Settled already: nothing to set.
    expect(await settleEvents(db(), [inV2, inOld])).toBe(0);
  });

  it.each(TABLES)('failEvent stops an event of %s for good', async (table) => {
    const id = await seedOutbox(tenant, table, 'test.logs.fail');
    await failEvent(db(), id);
    expect(await outboxIn(tenant, table, id)).toMatchObject({ attempts: 10, processed: false });
  });

  it('outboxRow finds a row in v2, else in the old table, for the tenant only', async () => {
    const inV2 = await seedOutbox(tenant, 'tenant.outbox_v2', 'test.logs.row');
    const inOld = await seedOutbox(tenant, 'tenant.outbox', 'test.logs.row');
    const foreign = await seedOutbox(other, 'tenant.outbox_v2', 'test.logs.row');
    const found = await db().read(async (tx) => ({
      v2: await outboxRow(tx, inV2),
      old: await outboxRow(tx, inOld),
      foreign: await outboxRow(tx, foreign),
      gone: await outboxRow(tx, newId()),
    }));
    expect(found.v2).toMatchObject({
      table: 'tenant.outbox_v2',
      tenantId: tenant.tenantId,
      id: inV2,
      topic: 'test.logs.row',
      payload: { topic: 'test.logs.row' },
      attempts: 0,
      processedAt: null,
    });
    expect(found.v2?.createdAt).toBeInstanceOf(Date);
    expect(found.v2?.availableAt).toBeInstanceOf(Date);
    expect(found.old).toMatchObject({ table: 'tenant.outbox', id: inOld });
    expect(found.foreign).toBeNull();
    expect(found.gone).toBeNull();
    // Locked, in a write transaction: the same answers.
    const locked = await inWrite(async (tx) => [
      await outboxRow(tx, inV2, { lock: true }),
      await outboxRow(tx, inOld, { lock: true }),
      await outboxRow(tx, foreign, { lock: true }),
    ]);
    expect(locked.map((r) => r?.table ?? null)).toEqual([
      'tenant.outbox_v2',
      'tenant.outbox',
      null,
    ]);
    await expect(db().read((tx) => outboxRow(tx, 'nope'))).rejects.toBeInstanceOf(TypeError);
  });

  it('outboxRow and updateOutboxRow prefer v2 when a row is in both tables', async () => {
    const id = newId();
    await seedOutbox(tenant, 'tenant.outbox_v2', 'test.logs.twin.v2', { id });
    await seedOutbox(tenant, 'tenant.outbox', 'test.logs.twin.old', { id });
    expect((await db().read((tx) => outboxRow(tx, id)))?.topic).toBe('test.logs.twin.v2');
    expect(await inWrite((tx) => updateOutboxRow(tx, id, { attempts: 3 }))).toBe(true);
    expect((await outboxIn(tenant, 'tenant.outbox_v2', id))?.attempts).toBe(3);
    expect((await outboxIn(tenant, 'tenant.outbox', id))?.attempts).toBe(0);
  });

  it('updateOutboxRow updates the row where it is and says whether there was one', async () => {
    for (const table of TABLES) {
      const id = await seedOutbox(tenant, table, 'test.logs.update');
      await asAdmin(tenant, (q) => q(`update ${table} set attempts = 10 where id = $1`, [id]));
      expect(
        await inWrite((tx) => updateOutboxRow(tx, id, { attempts: 0, availableAt: 'now' })),
      ).toBe(true);
      expect(await outboxIn(tenant, table, id)).toMatchObject({ attempts: 0, processed: false });
      expect(await inWrite((tx) => updateOutboxRow(tx, id, { processedAt: 'now' }))).toBe(true);
      const first = (await outboxIn(tenant, table, id))?.processed_at;
      expect(first).toBeInstanceOf(Date);
      // A processed row keeps its time.
      expect(await inWrite((tx) => updateOutboxRow(tx, id, { processedAt: 'now' }))).toBe(true);
      expect((await outboxIn(tenant, table, id))?.processed_at).toEqual(first);
      // Another tenant's row is not found and stays as it is.
      const foreign = await seedOutbox(other, table, 'test.logs.update');
      expect(await inWrite((tx) => updateOutboxRow(tx, foreign, { attempts: 10 }))).toBe(false);
      expect((await outboxIn(other, table, foreign))?.attempts).toBe(0);
    }
    expect(await inWrite((tx) => updateOutboxRow(tx, newId(), { attempts: 0 }))).toBe(false);
    for (const set of [{}, { attempts: 11 }, { attempts: 1.5 }, { processedAt: 'later' }]) {
      await expect(
        inWrite((tx) => updateOutboxRow(tx, newId(), set as never)),
      ).rejects.toBeInstanceOf(TypeError);
    }
  });

  it('settleOutboxRows resolves to the ids it closed, in both tables', async () => {
    const inV2 = await seedOutbox(tenant, 'tenant.outbox_v2', 'test.logs.settle');
    const inOld = await seedOutbox(tenant, 'tenant.outbox', 'test.logs.settle');
    const foreign = await seedOutbox(other, 'tenant.outbox', 'test.logs.settle');
    const ids = await inWrite((tx) => settleOutboxRows(tx, [inV2, inOld, foreign]));
    expect([...ids].sort()).toEqual([inV2, inOld].sort());
    expect(await inWrite((tx) => settleOutboxRows(tx, [inV2, inOld]))).toEqual([]);
    expect(await inWrite((tx) => settleOutboxRows(tx, []))).toEqual([]);
    await expect(inWrite((tx) => settleOutboxRows(tx, ['x']))).rejects.toBeInstanceOf(TypeError);
  });
});

describe('processOutbox, in either table', () => {
  let a: TestTenant;
  let b: TestTenant;
  beforeAll(async () => {
    a = await createTestTenant();
    b = await createTestTenant();
  });
  afterAll(async () => {
    await purgeTenant(a.tenantId);
    await purgeTenant(b.tenantId);
  });

  it('claims from outbox_v2 first, then from the old table, for the given tenant only', async () => {
    const topic = `test.logs.process.${newId().replaceAll('-', '')}`;
    // The old row is due earlier: v2 is still claimed first.
    const inOld = await seedOutbox(a, 'tenant.outbox', topic, { agoSeconds: 60 });
    const inV2 = await seedOutbox(a, 'tenant.outbox_v2', topic, { agoSeconds: 1 });
    const foreign = await seedOutbox(b, 'tenant.outbox_v2', topic);
    const seen: string[] = [];
    const handlers = {
      [topic]: async (e: OutboxDelivery) => {
        expect(e.tenantId).toBe(a.tenantId);
        seen.push(e.id);
      },
    };
    expect(await processOutbox({ handlers, batchSize: 1, tenantId: a.tenantId })).toEqual({
      processed: 1,
      failed: 0,
    });
    expect(seen).toEqual([inV2]);
    expect(await processOutbox({ handlers, batchSize: 5, tenantId: a.tenantId })).toEqual({
      processed: 1,
      failed: 0,
    });
    expect(seen).toEqual([inV2, inOld]);
    expect((await outboxIn(a, 'tenant.outbox_v2', inV2))?.processed).toBe(true);
    expect((await outboxIn(a, 'tenant.outbox', inOld))?.processed).toBe(true);
    expect((await outboxIn(b, 'tenant.outbox_v2', foreign))?.processed).toBe(false);
  });

  it('counts a failure on the row where it is', async () => {
    const topic = `test.logs.fails.${newId().replaceAll('-', '')}`;
    const inV2 = await seedOutbox(a, 'tenant.outbox_v2', topic);
    const inOld = await seedOutbox(a, 'tenant.outbox', topic);
    const handlers = {
      [topic]: async () => {
        throw new Error('handler failed');
      },
    };
    expect(await processOutbox({ handlers, tenantId: a.tenantId })).toEqual({
      processed: 0,
      failed: 2,
    });
    for (const [table, id] of [
      ['tenant.outbox_v2', inV2],
      ['tenant.outbox', inOld],
    ] as const) {
      expect(await outboxIn(a, table, id)).toMatchObject({ attempts: 1, processed: false });
    }
  });
});
