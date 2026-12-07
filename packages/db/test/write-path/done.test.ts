// The small transactions beside commitChange (docs/contracts/tenancy.md §5.1; design part-02 2.4,
// 2.12): markEventDone records which job finished an event and closes the event once every
// subscriber is recorded; settleEvents closes events nobody subscribed to; failEvent stops an
// event for good. They touch only `tenant.outbox` and `tenant.jobs_done` and write no audit row.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TestTenant } from '../../src/contract.ts';
import {
  commitChange,
  failEvent,
  getTenantDb,
  markEventDone,
  recordEventDone,
  settleEvents,
  writeEvent,
} from '../../src/index.ts';
import { tenantDbFor } from '../../src/tenant-db.ts';
import { createTestTenant, newTenantId, purgeTenant } from '../../src/testing.ts';
import { inTenantAs, testChange } from './support.ts';

const EVENT = `select processed_at is not null as processed, attempts,
    (select count(*)::int from tenant.jobs_done d where d.tenant_id = o.tenant_id
      and d.outbox_id = o.id) as done
  from tenant.outbox o where o.id = $1::uuid`;
const DONE = `select job from tenant.jobs_done where outbox_id = $1::uuid order by job`;
const AUDIT = 'select count(*)::int as n from tenant.audit_log';

describe('markEventDone, settleEvents and failEvent', () => {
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

  /** One new event of the tenant, written by `writeEvent` inside a change; its outbox id. */
  const newEvent = (t: TestTenant = tenant) =>
    commitChange(
      getTenantDb(t.tenantId),
      testChange<string>(newTenantId(), {
        apply: (tx) => writeEvent(tx, { topic: 'test.done', payload: { n: 1 } }),
      }),
    );
  const event = (id: string, t: TestTenant = tenant) =>
    inTenantAs('admin', t, async (q) => (await q(EVENT, [id]))[0]);
  const doneJobs = (id: string) =>
    inTenantAs('admin', tenant, async (q) =>
      (await q<{ job: string }>(DONE, [id])).map((r) => r.job),
    );
  const audits = (t: TestTenant = tenant) =>
    inTenantAs('admin', t, async (q) => (await q<{ n: number }>(AUDIT))[0]?.n);

  it('markEventDone twice leaves one jobs_done row; processed_at is set exactly when every subscriber is recorded', async () => {
    const id = await newEvent();
    const db = getTenantDb(tenant.tenantId);
    const subscribers = ['on.a', 'on.b'];
    await markEventDone(db, id, 'on.a', subscribers);
    await markEventDone(db, id, 'on.a', subscribers);
    expect(await doneJobs(id)).toEqual(['on.a']);
    expect(await event(id)).toEqual({ processed: false, attempts: 0, done: 1 });
    await markEventDone(db, id, 'on.b', subscribers);
    expect(await event(id)).toEqual({ processed: true, attempts: 0, done: 2 });
    await markEventDone(db, id, 'on.b', subscribers);
    expect(await doneJobs(id)).toEqual(['on.a', 'on.b']);
  });

  it('with null it only records, even when every other job is recorded', async () => {
    const id = await newEvent();
    const db = getTenantDb(tenant.tenantId, 'admin');
    await markEventDone(db, id, 'on.a', ['on.a', 'on.b']);
    await markEventDone(db, id, 'on.b', null);
    expect(await event(id)).toEqual({ processed: false, attempts: 0, done: 2 });
    // The next call with the list sees both names and closes the event.
    await markEventDone(db, id, 'on.b', ['on.a', 'on.b']);
    expect(await event(id)).toMatchObject({ processed: true, done: 2 });
  });

  it('an empty list closes the event at once; a name given twice counts once', async () => {
    const empty = await newEvent();
    await markEventDone(getTenantDb(tenant.tenantId), empty, 'on.a', []);
    expect(await event(empty)).toEqual({ processed: true, attempts: 0, done: 1 });
    const twice = await newEvent();
    await markEventDone(getTenantDb(tenant.tenantId), twice, 'on.a', ['on.a', 'on.a']);
    expect(await event(twice)).toEqual({ processed: true, attempts: 0, done: 1 });
  });

  it('recordEventDone runs inside a change: it commits with the change and rolls back with it', async () => {
    const id = await newEvent();
    const boom = new Error('later failure');
    await expect(
      commitChange(
        getTenantDb(tenant.tenantId),
        testChange(newTenantId(), {
          apply: async (tx) => {
            await recordEventDone(tx, id, 'on.a', ['on.a']);
            return 'x';
          },
          audit: () => {
            throw boom;
          },
        }),
      ),
    ).rejects.toBe(boom);
    expect(await event(id)).toEqual({ processed: false, attempts: 0, done: 0 });
    await commitChange(
      getTenantDb(tenant.tenantId),
      testChange(newTenantId(), {
        apply: async (tx) => {
          await recordEventDone(tx, id, 'on.a', ['on.a']);
          return 'x';
        },
      }),
    );
    expect(await event(id)).toEqual({ processed: true, attempts: 0, done: 1 });
  });

  it('two jobs that finish the same event at the same moment still close it', async () => {
    const id = await newEvent();
    const db = getTenantDb(tenant.tenantId);
    const subscribers = ['on.a', 'on.b'];
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let recorded = () => {};
    const firstRecorded = new Promise<void>((resolve) => {
      recorded = resolve;
    });
    // The first job records inside a change whose transaction stays open.
    const first = commitChange(
      db,
      testChange(newTenantId(), {
        apply: async (tx) => {
          await recordEventDone(tx, id, 'on.a', subscribers);
          recorded();
          await held;
          return 'x';
        },
      }),
    );
    await firstRecorded;
    // The second job records meanwhile. It cannot see the uncommitted `on.a`, so it must wait
    // for the first transaction instead of deciding that a subscriber is still missing.
    const second = markEventDone(db, id, 'on.b', subscribers);
    await Promise.race([second, new Promise((resolve) => setTimeout(resolve, 300))]);
    release();
    await Promise.all([first, second]);
    expect(await event(id)).toEqual({ processed: true, attempts: 0, done: 2 });
  });

  it("does not close another tenant's event with that tenant's id", async () => {
    const theirs = await newEvent(other);
    await markEventDone(getTenantDb(tenant.tenantId), theirs, 'on.a', ['on.a']);
    expect(await event(theirs, other)).toEqual({ processed: false, attempts: 0, done: 0 });
  });

  it('settleEvents sets processed_at for the given ids of this tenant only, and ignores ids of another tenant', async () => {
    const [a1, a2, b1] = [await newEvent(), await newEvent(), await newEvent(other)];
    const db = getTenantDb(tenant.tenantId);
    expect(await settleEvents(db, [a1, b1])).toBe(1);
    expect(await event(a1)).toMatchObject({ processed: true });
    expect(await event(a2)).toMatchObject({ processed: false });
    expect(await event(b1, other)).toMatchObject({ processed: false });
    expect(await settleEvents(db, [a1])).toBe(0);
    expect(await settleEvents(db, [])).toBe(0);
    const tooMany = Array.from({ length: 501 }, () => newTenantId());
    await expect(settleEvents(db, tooMany)).rejects.toBeInstanceOf(RangeError);
    await expect(settleEvents(db, ['not-an-id'])).rejects.toBeInstanceOf(TypeError);
  });

  it('failEvent sets attempts to 10, for this tenant only', async () => {
    const [mine, theirs] = [await newEvent(), await newEvent(other)];
    await failEvent(getTenantDb(tenant.tenantId), mine);
    await failEvent(getTenantDb(tenant.tenantId), theirs);
    expect(await event(mine)).toEqual({ processed: false, attempts: 10, done: 0 });
    expect(await event(theirs, other)).toEqual({ processed: false, attempts: 0, done: 0 });
  });

  it('none of them writes an audit row', async () => {
    const ids = [await newEvent(), await newEvent(), await newEvent()];
    const before = await audits();
    const db = getTenantDb(tenant.tenantId);
    await markEventDone(db, ids[0] as string, 'on.a', ['on.a']);
    await markEventDone(db, ids[0] as string, 'on.b', null);
    await settleEvents(db, [ids[1] as string]);
    await failEvent(db, ids[2] as string);
    expect(await audits()).toBe(before);
  });

  it.each(['client', 'admin', 'migrator'] as const)(
    'works for a handle of role %s',
    async (role) => {
      const db = tenantDbFor(tenant.tenantId, role);
      const [done, settled, failed] = [await newEvent(), await newEvent(), await newEvent()];
      await markEventDone(db, done, 'on.a', ['on.a']);
      expect(await settleEvents(db, [settled])).toBe(1);
      await failEvent(db, failed);
      expect(await event(done)).toMatchObject({ processed: true, done: 1 });
      expect(await event(settled)).toMatchObject({ processed: true, done: 0 });
      expect(await event(failed)).toMatchObject({ processed: false, attempts: 10 });
    },
  );

  it('refuses arguments that are not well formed', async () => {
    const db = getTenantDb(tenant.tenantId);
    const id = await newEvent();
    await expect(markEventDone(db, 'nope', 'on.a', null)).rejects.toBeInstanceOf(TypeError);
    await expect(markEventDone(db, id, '', null)).rejects.toBeInstanceOf(TypeError);
    await expect(markEventDone(db, id, 'on.a', 'on.a' as never)).rejects.toBeInstanceOf(TypeError);
    await expect(failEvent(db, 'nope')).rejects.toBeInstanceOf(TypeError);
    expect(await event(id)).toEqual({ processed: false, attempts: 0, done: 0 });
  });
});
