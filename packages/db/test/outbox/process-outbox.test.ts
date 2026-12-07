// processOutbox (docs/contracts/tenancy.md §5.4).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OutboxDelivery, TestTenant } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { processOutbox } from '../../src/index.ts';
import { createTestTenant, purgeTenant, withConn } from '../../src/testing.ts';

describe('processOutbox', () => {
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

  const seed = (t: TestTenant, topic: string, n: number): Promise<string[]> =>
    withConn('admin', t.target, async (c) => {
      const ids: string[] = [];
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      for (let i = 0; i < n; i++) {
        const id = newId();
        ids.push(id);
        await c.query(
          `insert into tenant.outbox (tenant_id, id, topic, payload, available_at)
           values ($1::uuid, $2::uuid, $3, $4::jsonb, now() - ($5 || ' seconds')::interval)`,
          [t.tenantId, id, topic, JSON.stringify({ i }), String(n - i)],
        );
      }
      await c.query('commit');
      return ids;
    });

  const rowOf = (t: TestTenant, id: string) =>
    withConn('admin', t.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      const rows = await c.query<{
        attempts: number;
        processed_at: Date | null;
        later: boolean;
      }>(
        `select attempts, processed_at, available_at > now() as later from tenant.outbox where id = $1::uuid`,
        [id],
      );
      await c.query('rollback');
      return rows[0];
    });

  it('respects the batch limit', async () => {
    const topic = `batch.${newId()}`;
    const ids = await seed(a, topic, 5);
    const seen: string[] = [];
    const handlers = { [topic]: async (e: OutboxDelivery) => void seen.push(e.id) };
    const first = await processOutbox({ handlers, batchSize: 2, tenantId: a.tenantId });
    expect(first.processed).toBeGreaterThanOrEqual(2);
    expect(seen).toHaveLength(2);
    expect(seen).toEqual(ids.slice(0, 2));
    const rest = await processOutbox({ handlers, batchSize: 50, tenantId: a.tenantId });
    expect(rest.failed).toBe(0);
    expect(seen).toEqual(ids);
  });

  it('delivers each row once when two processors run together', async () => {
    const topic = `pair.${newId()}`;
    const ids = await seed(a, topic, 12);
    const seen: string[] = [];
    const handlers = {
      [topic]: async (e: OutboxDelivery) => {
        await new Promise((r) => setTimeout(r, 5));
        seen.push(e.id);
      },
    };
    await Promise.all([
      processOutbox({ handlers, batchSize: 6, tenantId: a.tenantId }),
      processOutbox({ handlers, batchSize: 6, tenantId: a.tenantId }),
    ]);
    await processOutbox({ handlers, batchSize: 50, tenantId: a.tenantId });
    expect([...seen].sort()).toEqual([...ids].sort());
  });

  it('delivers nothing again on a second run', async () => {
    const topic = `again.${newId()}`;
    await seed(a, topic, 3);
    let calls = 0;
    const handlers = { [topic]: async () => void calls++ };
    await processOutbox({ handlers, tenantId: a.tenantId });
    expect(calls).toBe(3);
    await processOutbox({ handlers, tenantId: a.tenantId });
    expect(calls).toBe(3);
  });

  it('retries a failing row later without blocking other rows', async () => {
    const topic = `retry.${newId()}`;
    const [bad, good] = await seed(a, topic, 2);
    let goodCalls = 0;
    const handlers = {
      [`${topic.split('.')[0]}.*`]: async (e: OutboxDelivery) => {
        if (e.id === bad) throw new Error('boom');
        goodCalls++;
      },
    };
    const run = await processOutbox({ handlers, tenantId: a.tenantId });
    expect(run.failed).toBe(1);
    expect(goodCalls).toBe(1);
    const failed = await rowOf(a, bad as string);
    expect(failed).toMatchObject({ attempts: 1, processed_at: null, later: true });
    expect((await rowOf(a, good as string))?.processed_at).not.toBeNull();
    // Not due yet, so a second run leaves it alone.
    const again = await processOutbox({ handlers, tenantId: a.tenantId });
    expect(again.failed).toBe(0);
    expect((await rowOf(a, bad as string))?.attempts).toBe(1);
  });

  it('never claims a row of another tenant', async () => {
    const topic = `other.${newId()}`;
    const [foreign] = await seed(b, topic, 1);
    const seen: OutboxDelivery[] = [];
    await processOutbox({
      handlers: { [topic]: async (e) => void seen.push(e) },
      tenantId: a.tenantId,
    });
    expect(seen).toHaveLength(0);
    expect((await rowOf(b, foreign as string))?.processed_at).toBeNull();
    await processOutbox({
      handlers: { [topic]: async (e) => void seen.push(e) },
      tenantId: b.tenantId,
    });
    expect(seen.map((e) => [e.id, e.tenantId, e.topic])).toEqual([[foreign, b.tenantId, topic]]);
  });
});
