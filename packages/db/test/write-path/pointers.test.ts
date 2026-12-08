// The write path writes pointers (docs/contracts/tenancy.md §5.1, §5.2; design part-02 2.2): one
// row in `jobs.due` per outbox row, in the same transaction, for the transaction's tenant only.
// Pointers are read back as `erp_dispatch`, the one role that may read them.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OutboxEvent, TestTenant } from '../../src/contract.ts';
import {
  commitChange,
  getTenantDb,
  InvalidChangeError,
  writeEvent,
  writePointer,
} from '../../src/index.ts';
import { tenantDbFor } from '../../src/tenant-db.ts';
import { createTestTenant, newTenantId, purgeTenant } from '../../src/testing.ts';
import { inTenantAs, pointers, testChange, uniqueTopic } from './support.ts';

const OUTBOX = `select id::text, topic,
    to_char(available_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') as available_at,
    available_at > now() + interval '30 minutes' as later
  from tenant.outbox where payload->>'request' = $1 order by available_at, topic`;

interface OutboxRead {
  id: string;
  topic: string;
  available_at: string;
  later: boolean;
}

describe('the write path writes pointers', () => {
  let tenant: TestTenant;
  beforeAll(async () => {
    tenant = await createTestTenant();
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  const outbox = (request: string) =>
    inTenantAs('admin', tenant, (q) => q<OutboxRead>(OUTBOX, [request]));
  const pointersOf = (ids: string[]) => pointers(tenant, 'outbox_id = any($1::uuid[])', [ids]);
  const pointersByTopic = (topic: string) => pointers(tenant, 'topic = $1', [topic]);

  it('writes one pointer per outbox row with the same tenant, id and topic; run_at is the available_at, also in the future', async () => {
    const request = newTenantId();
    const later = new Date(Date.now() + 3_600_000);
    const events: OutboxEvent[] = [
      { topic: 'test.pointer.now', payload: { request } },
      { topic: 'test.pointer.later', payload: { request }, availableAt: later },
    ];
    await commitChange(getTenantDb(tenant.tenantId), testChange(request, { events: () => events }));
    const rows = await outbox(request);
    expect(rows.map((r) => [r.topic, r.later])).toEqual([
      ['test.pointer.now', false],
      ['test.pointer.later', true],
    ]);
    expect(new Date(`${rows[1]?.available_at}Z`).getTime()).toBe(later.getTime());
    const got = await pointersOf(rows.map((r) => r.id));
    expect(got).toEqual(
      rows.map((r) => ({
        tenant_id: tenant.tenantId,
        outbox_id: r.id,
        topic: r.topic,
        run_at: r.available_at,
      })),
    );
  });

  it('writeEvent inside apply writes its row and pointer and resolves to the outbox id; writePointer adds a pointer for the tenant of the transaction', async () => {
    const request = newTenantId();
    const id = await commitChange(
      getTenantDb(tenant.tenantId),
      testChange<string>(request, {
        apply: (tx) => writeEvent(tx, { topic: 'test.pointer.apply', payload: { request } }),
      }),
    );
    const rows = await outbox(request);
    expect(rows.map((r) => r.topic).sort()).toEqual(['test.pointer', 'test.pointer.apply']);
    expect(rows.map((r) => r.id)).toContain(id);
    expect(await pointersOf([id])).toHaveLength(1);

    const runAt = new Date(Date.now() + 120_000);
    await commitChange(
      getTenantDb(tenant.tenantId),
      testChange(newTenantId(), {
        apply: async (tx) => {
          await writePointer(tx, { outboxId: id, topic: 'test.pointer.apply', runAt });
          return 'x';
        },
      }),
    );
    const again = await pointersOf([id]);
    expect(again).toHaveLength(2);
    expect(again[1]).toMatchObject({ tenant_id: tenant.tenantId, topic: 'test.pointer.apply' });
    expect(new Date(`${again[1]?.run_at}Z`).getTime()).toBe(runAt.getTime());
  });

  it.each([
    ['apply', 'after writing an event itself'],
    ['audit', 'after apply'],
    ['the third event', 'after the second event'],
  ])('a throw in %s (%s) leaves no outbox row and no pointer', async (where) => {
    const request = newTenantId();
    const topic = uniqueTopic();
    const boom = new Error(`thrown in ${where}`);
    const event = (n: number): OutboxEvent => ({ topic, payload: { request, n } });
    const change = testChange(request, {
      apply: async (tx) => {
        await writeEvent(tx, event(0));
        if (where === 'apply') throw boom;
        return 'x';
      },
      audit: () => {
        if (where === 'audit') throw boom;
        return { request };
      },
      // The third event carries a time that is not a date: it is refused after two were written.
      events: () => [event(1), event(2), { ...event(3), availableAt: new Date(Number.NaN) }],
    });
    const thrown = await commitChange(getTenantDb(tenant.tenantId), change).catch((e) => e);
    if (where === 'the third event') expect(thrown).toBeInstanceOf(InvalidChangeError);
    else expect(thrown).toBe(boom);
    expect(await outbox(request)).toEqual([]);
    expect(await pointersByTopic(topic)).toEqual([]);
  });

  it('a change committed as the migrator writes its pointer', async () => {
    const request = newTenantId();
    const topic = uniqueTopic('test.migrator');
    await commitChange(
      tenantDbFor(tenant.tenantId, 'migrator'),
      testChange(request, { events: () => [{ topic, payload: { request } }] }),
    );
    const rows = await outbox(request);
    expect(rows).toHaveLength(1);
    expect(await pointersByTopic(topic)).toEqual([
      {
        tenant_id: tenant.tenantId,
        outbox_id: rows[0]?.id,
        topic,
        run_at: rows[0]?.available_at,
      },
    ]);
  });

  it('the client role may not write an event of topic job.staff.*: the database refuses it (42501) and nothing is left; the admin role may', async () => {
    const topic = uniqueTopic('job.staff.x');
    const make = (request: string) =>
      testChange(request, { events: () => [{ topic, payload: { request } }] });
    const refused = newTenantId();
    await expect(
      commitChange(getTenantDb(tenant.tenantId, 'client'), make(refused)),
    ).rejects.toMatchObject({ code: '42501' });
    expect(await outbox(refused)).toEqual([]);
    expect(await pointersByTopic(topic)).toEqual([]);

    const allowed = newTenantId();
    await commitChange(getTenantDb(tenant.tenantId, 'admin'), make(allowed));
    const rows = await outbox(allowed);
    expect(rows).toHaveLength(1);
    expect(await pointersByTopic(topic)).toEqual([
      { tenant_id: tenant.tenantId, outbox_id: rows[0]?.id, topic, run_at: rows[0]?.available_at },
    ]);
  });

  it('refuses a pointer or an event that is not well formed, before any statement', async () => {
    const statements: string[] = [];
    const tx = {
      tenantId: tenant.tenantId,
      query: async (text: string) => {
        statements.push(text);
        return [];
      },
    };
    await expect(writeEvent(tx, { topic: '', payload: null })).rejects.toBeInstanceOf(
      InvalidChangeError,
    );
    await expect(
      writeEvent(tx, { topic: 't', payload: null, availableAt: 'soon' as never }),
    ).rejects.toBeInstanceOf(InvalidChangeError);
    await expect(writePointer(tx, { outboxId: 'x', topic: 't' })).rejects.toBeInstanceOf(TypeError);
    await expect(writePointer(tx, { outboxId: newTenantId(), topic: '' })).rejects.toBeInstanceOf(
      TypeError,
    );
    expect(statements).toEqual([]);
  });
});
