// A company whose plan ended goes on with the offer its plan names (migration 6190, TOF3S09), beside the automatic
// deletion of who is gone: one that waits is withdrawn or stops by itself, and nothing is removed; one that has
// begun refuses the offer; and the hourly part never finds such a company again. The workspaces are those of
// ended.test.ts, each on a plan of this file, so that no other file's company is offered anything.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Overrides } from '@erp/api-contract-admin';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { endOf } from '../../src/auth/subscription-end.ts';
import { createAutoDeletions } from '../../src/lifecycle/auto.ts';
import { subscriptionAfterOpening } from '../../src/lifecycle/closing.ts';
import { createDeleteRunner } from '../../src/lifecycle/delete.ts';
import { signInStaff, staffApp } from '../../src/testing.ts';
import {
  giveBillingUser,
  newTenant,
  operationRow,
  quietly,
  runToEnd,
  setAutoDelete,
  setStatus,
  storeTenantFile,
  stubStores,
  unique,
  useFakeInbox,
} from './delete-support.ts';
import { deletionToldOf, endedSince, saveSubscription, sql, standing } from './ended-support.ts';

useFakeInbox();

const PREFIX = unique('after');
const PLAN = unique('zz-after');
const OFFER = newId();
const tenants: string[] = [];
let stores: ReturnType<typeof stubStores>;

beforeAll(async () => {
  stores = stubStores();
  await sql(`insert into platform.plans (key, name, next_family) values ($1, 'After', $2::uuid)`, [
    PLAN,
    OFFER,
  ]);
  await sql(
    `insert into platform.trial_offers
       (id, scope, code, plan_key, days, card_required, limits, created_by)
     values ($1::uuid, 'campaign', $2, $3, null, false, '{"seats": 2}', $1::uuid)`,
    [OFFER, PLAN, PLAN],
  );
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await sql('delete from platform.tenant_operations where tenant_id = any($1::uuid[])', [tenants]);
  await sql(`update platform.trial_offers set status = 'ended' where id = $1::uuid`, [OFFER]);
  await sql(`update platform.plans set status = 'retired', next_family = null where key = $1`, [
    PLAN,
  ]);
});

/** A workspace that ended so many days ago, with a stored file, a person to tell and the key. */
async function workspace(days: number): Promise<string> {
  const { tenantId: id } = await newTenant('aft', 'active');
  tenants.push(id);
  await storeTenantFile(stores.objects, id, 'bytes');
  await setAutoDelete(id);
  await giveBillingUser(id);
  await sql('update platform.tenants set plan_key = $2 where id = $1::uuid', [id, PLAN]);
  await endedSince(id, days);
  expect(await standing(id)).toMatchObject({ status: 'active', state: 'shut' });
  return id;
}
const hourly = async (id: string) => {
  const now = new Date();
  const report = await createAutoDeletions()({
    now,
    left: () => 60_000,
    databaseNow: async () => now,
    cursorPrefix: PREFIX,
    tenantIds: [id],
  });
  return report.detail as Record<string, unknown>;
};
const take = (id: string): Promise<unknown> =>
  platformApi()
    .tenant_take_offer(id, OFFER)
    .catch((error: unknown) => (error as { code?: unknown }).code);
const deletions = (id: string) =>
  sql<{ id: string; state: string; error_code: string | null }>(
    `select id::text as id, state, error_code from platform.tenant_operations
      where tenant_id = $1::uuid and kind = 'delete' order by created_at, id`,
    [id],
  );
const runs = (opId: string, afterLine?: () => Promise<void>) =>
  quietly(() =>
    runToEnd(opId, {
      runner: createDeleteRunner({
        onlyTables: ['file_objects'],
        revenue: false,
        cancelSubscriptions: false,
        ...(afterLine ? { afterLine } : {}),
      }),
    }),
  );
/** Open on the offer, with its data, and nothing on the way that would remove it. */
async function expectKept(id: string): Promise<void> {
  expect(await standing(id)).toMatchObject({
    status: 'active',
    closed_at: null,
    gone_at: null,
    state: 'active',
  });
  expect(existsSync(join(stores.objectsDir, 't', id))).toBe(true);
}

describe('a deletion that waits', () => {
  it('is withdrawn by the next hour once the offer is taken, and none is made again', async () => {
    const id = await workspace(84);
    expect(await hourly(id)).toMatchObject({ created: 1 });
    expect(await take(id)).toMatchObject({ taken: true });
    expect(await hourly(id)).toMatchObject({ cancelled: 1, created: 0 });
    expect(await deletions(id)).toMatchObject([{ state: 'cancelled', error_code: 'not_closed' }]);
    await expectKept(id);
  });

  it('runs before that hour: it looks itself, and removes nothing', async () => {
    const id = await workspace(100);
    const opId = await deletionToldOf(id);
    expect(await take(id)).toMatchObject({ taken: true });
    await runs(opId);
    expect(await operationRow(opId)).toMatchObject({ state: 'cancelled' });
    await expectKept(id);
  });
});

describe('a deletion that has begun', () => {
  it('refuses the offer by name, and goes on', async () => {
    const id = await workspace(100);
    const opId = await deletionToldOf(id);
    let said: unknown;
    await runs(opId, async () => {
      said = await take(id);
    });
    expect(said).toBe('DELETION_STARTED');
    expect(await operationRow(opId)).toMatchObject({ state: 'done' });
    expect(await sql('select 1 as one from platform.tenants where id = $1::uuid', [id])).toEqual(
      [],
    );
  });
});

describe('what staff are told', () => {
  it('over, until it takes the offer; then nothing of an end, with a debt neither', async () => {
    const id = await workspace(40);
    const said = async () => endOf({ id, status: 'active' });
    const owes = (since: string | null) =>
      sql(
        'update platform.tenant_billing set past_due_since = now() - $2::interval where tenant_id = $1::uuid',
        [id, since],
      );
    expect((await said()).subscription).toMatchObject({ ended: true });
    await take(id);
    expect(await said()).toEqual({});
    await owes('3 days');
    expect(await said()).toEqual({});
  });

  it('on which offer it is since when; nothing before it took one, and nothing once it pays again', async () => {
    const id = await workspace(40);
    const staff = staffApp();
    const { cookie } = await signInStaff('support');
    const said = async () => {
      const res = await staff.call('overrides.get', { tenantId: id }, cookie);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return (res.data as Overrides).billing.offerAfterPlan;
    };
    expect(await said()).toBeUndefined();
    const from = Date.now();
    await take(id);
    const on = await said();
    expect(on).toEqual({ family: OFFER, code: PLAN, title: null, since: expect.any(String) });
    expect(Math.abs(Date.parse(on?.since ?? '') - from)).toBeLessThan(60_000);
    await saveSubscription(id, unique('sub_'), 'active');
    expect(await said()).toBeUndefined();
  });

  it('closed and opened again: nothing says that it has to buy a plan', async () => {
    const [id, other] = [await workspace(40), await workspace(40)];
    await take(id);
    for (const one of [id, other]) await setStatus(one, 'closed');
    expect((await endOf({ id, status: 'closed' })).subscription).toBeUndefined();
    expect((await endOf({ id: other, status: 'closed' })).subscription).toMatchObject({
      ended: true,
    });
    for (const one of [id, other]) await setStatus(one, 'active');
    expect(await subscriptionAfterOpening(id, newId())).toBeUndefined();
    expect(await subscriptionAfterOpening(other, newId())).toBe('ended');
    await expectKept(id);
  });

  it('the same with one left unpaid beside it, with a debt, and while Stripe does not answer', async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', '');
    vi.stubEnv('STRIPE_MOCK_URL', 'http://127.0.0.1:9');
    const [id, other] = [await workspace(40), await workspace(40)];
    for (const one of [id, other]) {
      await sql(
        `insert into auth.subscription (id, plan, reference_id, stripe_subscription_id, status, period_end)
         values ($1::uuid, $2, $3::uuid, $4, 'unpaid', now() - interval '41 days')`,
        [newId(), PLAN, one, unique('sub_')],
      );
    }
    expect(await take(id)).toMatchObject({ taken: true });
    for (const one of [id, other]) {
      await sql(
        `update platform.tenant_billing set past_due_since = now() - interval '3 days' where tenant_id = $1::uuid`,
        [one],
      );
      await setStatus(one, 'closed');
    }
    expect((await endOf({ id, status: 'closed' })).subscription).toBeUndefined();
    expect((await endOf({ id: other, status: 'closed' })).subscription).toMatchObject({
      ended: false,
      at: null,
    });
    for (const one of [id, other]) await setStatus(one, 'active');
    const opened = (one: string) => quietly(() => subscriptionAfterOpening(one, newId()));
    expect(await opened(id)).toBeUndefined();
    expect(await opened(other)).toBe('ended');
  });
});

describe('the automatic deletion', () => {
  it('never finds a company on the offer, however long ago its plan ended, and with a debt neither', async () => {
    const id = await workspace(900);
    expect(await take(id)).toMatchObject({ taken: true });
    for (const since of [null, '400 days']) {
      await sql(
        'update platform.tenant_billing set past_due_since = now() - $2::interval where tenant_id = $1::uuid',
        [id, since],
      );
      expect(await hourly(id), String(since)).toMatchObject({ created: 0 });
      expect(await standing(id), String(since)).toMatchObject({ gone_at: null, closed_at: null });
    }
    expect(await deletions(id)).toEqual([]);
  });
});
