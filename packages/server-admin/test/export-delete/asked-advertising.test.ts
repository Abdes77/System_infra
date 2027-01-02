// A deletion asked for with `tenants.delete` whose tenant has prepaid advertising money (T12HS09b): the request
// answers the reason as soon as a slice has put the operation back to wait, by the operation that stands; what the
// row says of an earlier look ends no waiting. Who has no fair time for the money does not begin with it. And an alarm that is raised while a pass of the staff worker
// settles the money is counted for staff. `delete-advertising.test.ts` has the whole way of the money. Stripe is
// the stand-in.
import { setDbRole } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { createStripeClient, type StripeClient } from '@erp/server';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { type StripeMock, startStripeMock } from '../../../../tools/stripe-mock/server.mjs';
import { setFundsAlarm } from '../../../server/src/advertising/funds/alarm.ts';
import { CRON_ASKED_MS } from '../../src/app.ts';
import { registerStaffJobs } from '../../src/jobs/index.ts';
import { createDeleteRunner } from '../../src/lifecycle/delete.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { runAskedOperations, runLifecycleTick } from '../../src/lifecycle/tick.ts';
import { startStaffTaskLoop } from '../../src/staff-tasks/index.ts';
import { runStaffTasks } from '../../src/staff-tasks/runner.ts';
import { passesEnded, passHere, startPassesBy } from '../../src/staff-tasks/start.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import { closeTenant, eurTenant, fund, stoppedTenant } from '../advertising/support.ts';
import { stubStores } from '../lifecycle/delete-support.ts';
import { sql } from '../plans/support.ts';
import { useOwnDatabase } from '../staff-tasks/beside.ts';

useOwnDatabase();

const CASE_MS = 90_000;
/** Far below the 8 seconds a request waits at most. */
const SOON_MS = 6_500;
const DAY_MS = 86_400_000;
const app = staffApp();
let mock: StripeMock;
let stripe: StripeClient;
let owner: StaffTestSession;

beforeAll(async () => {
  mock = await startStripeMock({ port: 0 });
  stripe = createStripeClient({ mockUrl: mock.url });
  stubStores();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', mock.url);
  setDbRole('admin');
});
beforeEach(async () => {
  owner = await signInStaff('owner');
  startPassesBy(passHere);
});
afterAll(async () => {
  startPassesBy(passHere);
  await passesEnded();
  setFundsAlarm(null);
  setDbRole('client');
  vi.unstubAllEnvs();
  await mock.close();
});

const control = async (path: string, body: unknown = {}): Promise<void> => {
  const res = await fetch(`${mock.url}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`stand-in: ${path} answered ${res.status}`);
};
/** A closed tenant that paid for advertising and stopped so many days ago. */
async function paid(stoppedDays: number) {
  const tenant = await stoppedTenant(stripe, mock.url, { stoppedDays });
  const { tenantId, invoiceId } = tenant;
  await closeTenant(tenantId);
  const [row] = await sql<{ subdomain: string }>(
    'select subdomain from platform.tenants where id = $1::uuid',
    [tenantId],
  );
  const { customer } = await stripe.invoices.retrieve(invoiceId);
  const ask = async () => {
    const from = performance.now();
    const res = await app.call(
      'tenants.delete',
      { tenantId, confirmSubdomain: row?.subdomain },
      owner.cookie,
    );
    return { ...res, ms: performance.now() - from };
  };
  return { ...tenant, customer: String(customer), ask };
}
const operations = (tenantId: string) =>
  sql<{ id: string; state: string; reason: string | null }>(
    `select id::text as id, state, progress->>'advertising' as reason from platform.tenant_operations
      where tenant_id = $1::uuid and kind = 'delete'`,
    [tenantId],
  );
const asked = (tenantId: string) =>
  sql<{ deleted: boolean }>(
    `select (detail->>'deleted')::boolean as deleted from platform.staff_audit
      where action = 'tenants.delete' and target = 'tenant:' || $1 order by at, id`,
    [tenantId],
  );
/** A closed tenant without such money. */
async function closedTenant(): Promise<string> {
  const { tenantId } = await eurTenant();
  await closeTenant(tenantId);
  return tenantId;
}
/** The refund the stand-in holds for the tenant's invoice. */
async function heldRefund(invoice: string): Promise<string> {
  const [note] = (await stripe.creditNotes.list({ invoice })).data;
  const refund = note?.refunds[0]?.refund;
  return typeof refund === 'string' ? refund : String(refund?.id);
}

it(
  'each reason is answered as soon as the row waits, each request is on record, and settled it is deleted',
  async () => {
    const { tenantId, db, customer, invoiceId, ask } = await paid(6);
    const first = await ask();
    const [operation] = await operations(tenantId);
    const refused = (reason: string) => ({
      status: 409,
      data: { code: 'CONFLICT', data: { reason, fields: [operation?.id] } },
    });
    expect(first, JSON.stringify(first.data)).toMatchObject(refused('advertising_not_settled'));
    expect(first.ms).toBeLessThan(SOON_MS);

    await fund(db, { stoppedAt: new Date(Date.now() - 8 * DAY_MS) });
    await control(`/mock/customers/${customer}/next-refund`, { pending: 'insufficient_funds' });
    // Asked again: the same operation, and the reason of the slice that ran since, not the one it still named.
    const second = await ask();
    expect(second).toMatchObject(refused('advertising_refund_open'));
    expect(second.ms).toBeLessThan(SOON_MS);
    expect(await operations(tenantId)).toEqual([
      { id: operation?.id, state: 'queued', reason: 'advertising_refund_open' },
    ]);
    expect(await asked(tenantId)).toEqual([{ deleted: false }, { deleted: false }]);

    // Settled, it goes on by itself: the tick after its hour.
    await control(`/mock/refunds/${await heldRefund(invoiceId)}/succeed`);
    const tick = await runLifecycleTick({
      budgetMs: 60_000,
      now: new Date(Date.now() + 2 * 3_600_000),
      seams: { cursorPrefix: 'asked-ads', tenantIds: [tenantId], hourly: {}, perTick: [] },
    });
    expect(tick.operation).toEqual({ kind: 'delete', outcome: 'done' });
    expect(await sql('select 1 from platform.tenants where id = $1::uuid', [tenantId])).toEqual([]);
  },
  CASE_MS,
);

it(
  'a row that still names the reason of an earlier look ends no waiting before a slice has run',
  async () => {
    const { tenantId, db, ask } = await paid(6);
    expect((await ask()).status).toBe(409);
    await fund(db, { stoppedAt: new Date(Date.now() - 8 * DAY_MS) });
    // The count of the posted documents has its pass; the deletion gets one two seconds later.
    const pause = 2_000;
    startPassesBy(
      () =>
        void runStaffTasks({ budgetMs: 20_000, asked: false }).then(() =>
          setTimeout(passHere, pause),
        ),
    );
    const again = await ask();
    expect(again, JSON.stringify(again.data)).toMatchObject({
      status: 200,
      data: { deleted: true },
    });
    expect(again.ms).toBeGreaterThan(pause);
    expect(await asked(tenantId)).toEqual([{ deleted: false }, { deleted: true }]);
  },
  CASE_MS,
);

it(
  'a pass or a tick with little time left does not begin with the money: nothing waits an hour, and the tick of the cron route settles it',
  async () => {
    const before = await closedTenant();
    const { tenantId } = await paid(8);
    const ids = [before, tenantId];
    const requestedBy = owner.staffId;
    await createOperation(before, 'export', { requestedBy });
    const { id } = await createOperation(tenantId, 'delete', { requestedBy });
    let ms = 0;
    const seams = {
      tenantIds: ids,
      runners: {
        // It takes what it is told of the time.
        export: {
          run: async () => {
            ms += 13_500;
            return { done: {} };
          },
          cleanup: async () => {},
        },
        delete: createDeleteRunner(),
      },
    };
    const untouched = async () => {
      const [row] = await sql(
        `select state, lease_until, checkpoint_at, error_code, attempts, not_before <= now() as due,
                progress->>'advertising' as reason from platform.tenant_operations where id = $1::uuid`,
        [id],
      );
      expect(row).toEqual({
        ...{ state: 'running', lease_until: null, checkpoint_at: null, error_code: null },
        ...{ attempts: 0, due: true, reason: null },
      });
    };
    // The one before it leaves 6.5 of 20 seconds.
    const pass = await runAskedOperations({ budgetMs: 20_000, clock: () => ms, seams });
    expect(pass).toEqual({ slices: { done: 1, more: 1 }, errors: {} });
    await untouched();

    // A tick with little time passes it by, and the next one has its turn.
    await createOperation(before, 'export', { requestedBy });
    ms = 0;
    const tick = (budgetMs: number) =>
      runLifecycleTick({
        budgetMs,
        clock: () => ms,
        seams: { ...seams, cursorPrefix: 'asked-short', hourly: {}, perTick: [] },
      });
    expect((await tick(9_000)).operation).toEqual({ kind: 'export', outcome: 'done' });
    await untouched();

    // The whole cron route: the pass has too little for it, the tick after it enough.
    const { operations } = await runStaffTasks({
      budgetMs: 20_000,
      askedMs: CRON_ASKED_MS,
      asked: { tenantIds: ids },
    });
    expect(operations).toEqual({ slices: { more: 1 }, errors: {} });
    ms = 0;
    expect((await tick(20_000 - CRON_ASKED_MS)).operation).toEqual({
      kind: 'delete',
      outcome: 'done',
    });
  },
  CASE_MS,
);

it(
  'a deletion that nobody had a fair time for since an hour begins with the money in the little there is',
  async () => {
    const { tenantId } = await paid(8);
    const { id } = await createOperation(tenantId, 'delete', { requestedBy: owner.staffId });
    /** Due for so long, and last got on so long ago (null: never), in hours of the database's clock. */
    const since = (due: number, gotOn: number | null) =>
      sql(
        `update platform.tenant_operations
            set not_before = now() - make_interval(mins => $2::int),
                checkpoint_at = now() - make_interval(mins => $3::int)
          where id = $1::uuid`,
        [id, Math.round(due * 60), gotOn === null ? null : Math.round(gotOn * 60)],
      );
    const pass = async (budgetMs: number) => {
      const seams = { tenantIds: [tenantId] };
      const { slices } = await runAskedOperations({ budgetMs, clock: () => 0, seams });
      return slices;
    };
    const SHORT_MS = 5_000;
    expect(await pass(SHORT_MS)).toEqual({ more: 1 });
    // Due long ago, but it got on a moment ago: a later call has the time.
    await since(2, 0);
    expect(await pass(SHORT_MS)).toEqual({ more: 1 });
    // It waits an hour since its last look at the money, and that hour is over only now.
    await since(0, 2);
    expect(await pass(SHORT_MS)).toEqual({ more: 1 });
    await since(2, null);
    // Less than a call needs to get anywhere stays too little.
    expect(await pass(3_000)).toEqual({ more: 1 });
    expect(await pass(SHORT_MS)).toEqual({ done: 1 });
    expect(await sql('select 1 from platform.tenants where id = $1::uuid', [tenantId])).toEqual([]);
  },
  CASE_MS,
);

it(
  'an alarm raised while the worker settles the money of a deletion is counted, not only logged',
  async () => {
    const { tenantId, customer, invoiceId, ask } = await paid(8);
    await control(`/mock/customers/${customer}/next-refund`, { pending: 'insufficient_funds' });
    expect((await ask()).status).toBe(409);
    await control(`/mock/refunds/${await heldRefund(invoiceId)}/fail`);
    const counted = () =>
      sql<{ code: string; count: number }>(
        `select code, count from platform.ads_alarms where tenant_id = $1::uuid`,
        [tenantId],
      );
    expect(await counted()).toEqual([]);
    // The staff worker as it starts: no app was made in it, so only its jobs bring the listener.
    setFundsAlarm(null);
    registerStaffJobs();
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenant_operations set not_before = now() - interval '1 second'
          where tenant_id = $1::uuid`,
        [tenantId],
      ),
    );
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const loop = startStaffTaskLoop({ everyMs: 50 });
    try {
      await vi.waitFor(
        async () => expect(await counted()).toEqual([{ code: 'refund_failed', count: 1 }]),
        { timeout: 20_000, interval: 100 },
      );
    } finally {
      await loop.stop();
      error.mockRestore();
    }
  },
  CASE_MS,
);
