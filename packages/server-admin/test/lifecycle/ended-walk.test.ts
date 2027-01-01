// The whole life of a workspace that is cancelled (track TUI26, step TUI26S07, walk 2; autobuild/SPEC.md R1 to
// R5): signed up, paid, cancelled by its customer, ended by Stripe's event, shut, told on day 83, deleted on day
// 90 with its certificate. Exactly three mails in all: that it is cancelled, that access ended, and that its
// data goes. Beside it one that buys on day 89, and one that pays an old invoice on day 100. Everything is the
// real thing: the app, the webhook, the billing sweep, the hourly part and the runner; Stripe is the stand-in, and
// the mails are those of the fake inbox. Days pass by moving back every time that is known of the workspace
// (`daysPass`; here its notices and its deletion too), always by whole days, so a day in a key moves with them.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { readFakeInboxSince } from '@erp/server/adapters';
import { signInAs } from '@erp/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { rowCounts } from '../../../db/test/lifecycle/support.ts';
import {
  billingAdvanceMemory,
  runBillingAdvance,
} from '../../../server/src/billing/advance-job.ts';
import { registerServerJobs } from '../../../server/src/index.ts';
import {
  dayOf,
  FULL_BUDGET,
  holdSweep,
  narrowedPlatform,
  sweepClock,
} from '../../../server/test/billing/advance-support.ts';
import {
  atStripe,
  DAY,
  daysPass,
  endOf,
  inFourteenDays,
  stateOf,
} from '../../../server/test/billing/ended-support.ts';
import {
  type BillingRig,
  billingRig,
  ensureStandardPlan,
  paidTenant,
  testPlan,
} from '../../../server/test/billing/support.ts';
import '../../src/index.ts';
import { createAutoDeletions } from '../../src/lifecycle/auto.ts';
import { createDeleteRunner, type DeleteRunnerOptions } from '../../src/lifecycle/delete.ts';
import {
  platformCount,
  quietly,
  runToEnd,
  setAutoDelete,
  storeTenantFile,
  stubStores,
  unique,
} from './delete-support.ts';
import { sql } from './ended-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'erp-ended-walk-'));
delete process.env.RESEND_API_KEY;

let rig: BillingRig;
let planKey: string;
let stores: ReturnType<typeof stubStores>;
let clock: Awaited<ReturnType<typeof sweepClock>>;
let release: (() => Promise<void>) | undefined;
const made: string[] = [];

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  stores = stubStores();
  rig = await billingRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  await ensureStandardPlan();
  planKey = await testPlan(rig, 'walk', { unitAmount: 1000 });
}, 60_000);
beforeAll(async () => {
  release = await holdSweep();
  clock = await sweepClock();
}, 120_000);
afterAll(async () => {
  try {
    await sql('delete from platform.tenant_operations where tenant_id = any($1::uuid[])', [made]);
    await closeJobsHarness();
    resetJobs();
  } finally {
    await release?.();
  }
  await rig?.close();
  vi.unstubAllEnvs();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
}, 60_000);

/** A customer who signed up and paid, with a file of his own and the key of the automatic deletion on. */
async function customer() {
  const t = await paidTenant(rig);
  const { tenantId, subscriptionId } = t;
  made.push(tenantId);
  await setAutoDelete(tenantId);
  await storeTenantFile(stores.objects, tenantId, 'bytes');
  const owner = await signInAs(t.ownerEmail, t.host);
  const since = Date.now();
  const subs = [subscriptionId];
  const call = async (procedure: string, input?: unknown) => {
    const res = await rig.app.as(owner, t.host).call(procedure, input);
    return { status: res.status, data: res.data as Record<string, unknown> };
  };
  const ok = async (procedure: string, input?: unknown) => {
    const res = await call(procedure, input);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data;
  };
  /** The ten-minute sweep, and the jobs of what it claimed. */
  const sweep = async () => {
    const result = await runBillingAdvance(FULL_BUDGET, {
      now: () => clock.next(),
      platform: narrowedPlatform([tenantId]),
      memory: billingAdvanceMemory(),
      stripe: rig.stripe,
      report: () => {},
    });
    expect(result?.failed).toBe(0);
    await runJobsUntilIdle({ tenantIds: [tenantId] });
  };
  return {
    ...t,
    ok,
    sweep,
    /** What a change of the workspace answers while its stage refuses it, else null. */
    refusal: async () => {
      const res = await call('records.create', { typeId: 'none', values: {} });
      return res.status === 402 ? res.data.code : null;
    },
    /** The subjects of every mail he got since he paid, in order. */
    mails: async () => (await readFakeInboxSince(t.ownerEmail, since)).map((m) => m.subject),
    lastMail: async () =>
      JSON.stringify((await readFakeInboxSince(t.ownerEmail, since)).at(-1) ?? null),
    /** `days` go by, each with its sweeps: one at the end stands for them. */
    async later(days: number) {
      const [heard] = await sql<{ at: string | null }>(
        `select clock_event_at::text as at from platform.tenant_billing where tenant_id = $1::uuid`,
        [tenantId],
      );
      await daysPass(rig, tenantId, subs, days);
      // `daysPass` writes the clock, and a trigger of the table takes that for an event of now: it goes back too.
      await sql(
        `update platform.tenant_billing
            set clock_event_at = $3::text::timestamptz - make_interval(days => $2::int),
                state_since = state_since - make_interval(days => $2::int)
          where tenant_id = $1::uuid`,
        [tenantId, days, heard?.at ?? null],
      );
      await sql(
        `update platform.billing_notices n
            set key = coalesce((
                  select string_agg(case when p.part ~ '^\\d{4}-\\d{2}-\\d{2}$'
                                         then (p.part::date - $2::int)::text else p.part end, ':'
                                    order by p.n)
                    from unnest(string_to_array(n.key, ':')) with ordinality p(part, n)), n.key),
                names_day = names_day - make_interval(days => $2::int),
                claimed_at = claimed_at - make_interval(days => $2::int),
                sent_at = sent_at - make_interval(days => $2::int)
          where tenant_id = $1::uuid`,
        [tenantId, days],
      );
      await sql(
        `update platform.tenant_operations
            set created_at = created_at - make_interval(days => $2::int),
                notice_sent_at = notice_sent_at - make_interval(days => $2::int),
                not_before = not_before - make_interval(days => $2::int)
          where tenant_id = $1::uuid and kind = 'delete'`,
        [tenantId, days],
      );
      await sweep();
    },
    /** The hourly part, with its real clock. */
    hourly: async () =>
      (
        await createAutoDeletions()({
          now: new Date(),
          left: () => 60_000,
          databaseNow: async () => new Date(),
          cursorPrefix: unique('walk'),
          tenantIds: [tenantId],
        })
      ).detail as Record<string, unknown>,
    deletions: () =>
      sql<{ id: string; state: string; error_code: string | null; told: boolean }>(
        `select id::text as id, state, error_code, notice_sent_at is not null as told
           from platform.tenant_operations where tenant_id = $1::uuid and kind = 'delete'
          order by created_at, id`,
        [tenantId],
      ),
    /** The tick's runner, now. */
    run: async (id: string, options: DeleteRunnerOptions = {}) =>
      (
        await quietly(() =>
          runToEnd(id, {
            runner: createDeleteRunner(options),
            base: new Date(Date.now() - 61_000),
          }),
        )
      ).state,
    async buy() {
      const { url } = await ok('billing.checkout', { planKey, seats: 2 });
      const session = await rig.mock.pay(String(url).split('/').at(-1) as string);
      subs.push(session.subscription as string);
    },
    /** An older subscription that Stripe left `unpaid`, its period over for 30 days. */
    async leftBehind() {
      const id = unique('sub_left');
      const end = Math.floor(Date.now() / 1000) - 30 * 86_400;
      const held = structuredClone(atStripe(rig, subscriptionId));
      Object.assign(held, { id, status: 'unpaid' });
      Object.assign(held.items.data[0] ?? {}, { current_period_end: end });
      rig.mock.state.subscriptions.set(id, held);
      await sql(
        `insert into auth.subscription
           (id, plan, reference_id, stripe_customer_id, stripe_subscription_id, status, seats, period_end)
         select gen_random_uuid(), plan, reference_id, stripe_customer_id, $2, 'unpaid', 1,
                to_timestamp($3::float8)
           from auth.subscription where stripe_subscription_id = $1`,
        [subscriptionId, id, end],
      );
      subs.push(id);
      return id;
    },
    /** Every row and file is there. */
    async whole() {
      expect((await rowCounts('tenant', tenantId, ['file_objects'])).file_objects).toBe(1);
      expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(1);
    },
  };
}
type Customer = Awaited<ReturnType<typeof customer>>;

/** He cancels on `/billing`; the last day comes, and Stripe's event ends the subscription. */
async function cancelsAndEnds(c: Customer): Promise<void> {
  // Its period ends in 20 days, to the second.
  Object.assign(atStripe(rig, c.subscriptionId).items.data[0] ?? {}, {
    current_period_end: Math.floor(Date.now() / 1000) + 20 * 86_400,
  });
  await rig.mock.setQuantity(c.subscriptionId, 2);
  await c.sweep();
  expect(await c.mails()).toEqual([]);
  const { cancelEndsAt } = await c.ok('billing.status');
  const said = await c.ok('billing.cancel', { endsAt: cancelEndsAt });
  const end = new Date(String(cancelEndsAt));
  expect(said).toMatchObject({
    endsAt: cancelEndsAt,
    keptUntil: new Date(end.getTime() + 90 * DAY).toISOString(),
  });
  await c.sweep();
  expect(await c.mails()).toEqual([
    expect.stringMatching(/^Your subscription of .* is cancelled$/),
  ]);
  expect(await c.lastMail()).toContain(dayOf(end));
  await c.later(19);
  expect(await c.refusal(), 'the day before the last one').toBeNull();
  await c.later(1);
  // Nobody is shut by our clock alone: its event is not here.
  expect(await c.refusal()).toBeNull();
  await rig.mock.endPeriod(c.subscriptionId);
  expect(await c.refusal()).toBe('TENANT_LOCKED');
  expect(await stateOf(c.tenantId)).toMatchObject({ state: 'shut', restrictedAt: null });
  await c.sweep();
  expect((await c.mails()).slice(1)).toEqual([expect.stringMatching(/^Access to .* has ended$/)]);
}
/** Day 83 after the end: told once, with the day. The deletion that waits. */
async function toldOnDay83(c: Customer, mailsBefore: number, passed = 0): Promise<string> {
  await c.later(82 - passed);
  expect(await c.hourly()).toMatchObject({ created: 0, noticesSent: 0 });
  expect(await c.mails()).toHaveLength(mailsBefore);
  await c.later(1);
  const { deleteAt } = await endOf(c.tenantId);
  expect(Math.abs(Number(deleteAt?.getTime()) - Date.now() - 7 * DAY)).toBeLessThan(5 * 60_000);
  expect(await c.hourly()).toMatchObject({ created: 1, noticesSent: 1 });
  expect(await c.mails()).toHaveLength(mailsBefore + 1);
  const [subject] = (await c.mails()).slice(-1);
  const [op, ...more] = await c.deletions();
  expect(more).toEqual([]);
  expect(op).toMatchObject({ state: 'queued', told: true });
  // At least 7 days after the mail: sent around midnight it names the later day.
  const days = [deleteAt as Date, new Date(Date.now() + 7 * DAY)].map(dayOf);
  expect(
    days.some((day) => subject?.includes(day)),
    subject,
  ).toBe(true);
  return String(op?.id);
}

describe('the whole life of a cancelled workspace', () => {
  it('paid, cancelled, ended, shut, told, deleted on day 90 with its certificate: three mails', async () => {
    const c = await customer();
    await cancelsAndEnds(c);
    // Whoever pays still reaches the page that sells a plan.
    expect(await c.ok('billing.status')).toMatchObject({ locked: true, billingUser: true });
    const op = await toldOnDay83(c, 2);
    await c.later(6);
    expect(await c.run(op), 'on day 89').toBe('queued');
    await c.whole();
    await c.later(1);
    await c.hourly();
    const closed: string[] = [];
    const state = await c.run(op, {
      // The sweep of the ten minutes between the closing and the end of the deletion: it tells nobody "closed".
      async afterLine() {
        const [row] = await sql<{ status: string }>(
          'select status from platform.tenants where id = $1::uuid',
          [c.tenantId],
        );
        closed.push(String(row?.status));
        await c.sweep();
      },
      async afterPhase(next) {
        if (next === 'platform') await c.sweep();
      },
    });
    expect(state).toBe('done');
    expect(closed).toEqual(['closed']);
    await c.sweep();

    expect(await c.mails()).toEqual([
      expect.stringMatching(/^Your subscription of .* is cancelled$/),
      expect.stringMatching(/^Access to .* has ended$/),
      expect.stringMatching(/\d{4}-\d{2}-\d{2}/),
    ]);
    expect(await platformCount('platform.tenants where id = $1::uuid', c.tenantId)).toBe(0);
    expect((await rowCounts('tenant', c.tenantId, ['file_objects'])).file_objects).toBe(0);
    const [certificate] = await sql<{ ids: string[]; files: number; gone: boolean }>(
      `select stripe->'subscriptionIds' as ids, files_removed::int as files,
              closed_at between now() - interval '90 days 10 minutes' and now() - interval '90 days' as gone
         from platform.deletion_certificates where tenant_id = $1::uuid`,
      [c.tenantId],
    );
    expect(certificate).toEqual({ ids: [c.subscriptionId], files: 1, gone: true });
  }, 120_000);

  it.each(['by hand on day 50', 'by the deletion'])(
    'an older subscription left unpaid ends late, %s: no day moves, and no fourth mail',
    async (how) => {
      const c = await customer();
      await cancelsAndEnds(c);
      const left = await c.leftBehind();
      const before = await endOf(c.tenantId);
      if (how !== 'by the deletion') {
        await c.later(50);
        await rig.mock.cancel(left);
        await c.sweep();
        const told = [before.goneAt, before.deleteAt].map((day) => Number(day) - 50 * DAY);
        const { goneAt, deleteAt } = await endOf(c.tenantId);
        expect([Number(goneAt), Number(deleteAt)]).toEqual(told);
        expect(await c.mails()).toHaveLength(2);
      }
      const op = await toldOnDay83(c, 2, how === 'by the deletion' ? 0 : 50);
      await c.later(7);
      await c.hourly();
      expect(await c.deletions()).toMatchObject([{ id: op, state: 'queued', told: true }]);
      const phases: string[] = [];
      const state = await c.run(op, {
        async afterPhase(next) {
          phases.push(String(atStripe(rig, left).status));
          await c.sweep();
        },
      });
      expect(state).toBe('done');
      // Ended after the rows were gone, and the sweeps after that told nobody anything.
      if (how === 'by the deletion') expect(new Set(phases)).toEqual(new Set(['unpaid']));
      expect(atStripe(rig, left).status).toBe('canceled');
      expect(await c.mails()).toHaveLength(3);
      expect(await platformCount('platform.tenants where id = $1::uuid', c.tenantId)).toBe(0);
    },
    120_000,
  );

  it('buys on day 89: open at once with everything in it, and nothing is deleted or mailed any more', async () => {
    const c = await customer();
    await cancelsAndEnds(c);
    const op = await toldOnDay83(c, 2);
    await c.later(6);
    await c.buy();
    expect(await c.refusal()).toBeNull();
    expect(await stateOf(c.tenantId)).toMatchObject({ state: 'active', stage: 'ok' });
    await c.sweep();
    expect(await c.hourly()).toMatchObject({ cancelled: 1, created: 0 });
    expect(await c.deletions()).toMatchObject([{ state: 'cancelled', error_code: 'not_closed' }]);
    await c.later(2);
    expect(await c.hourly()).toMatchObject({ created: 0, noticesSent: 0 });
    expect(await c.run(op)).toBe('cancelled');
    await c.whole();
    expect(await endOf(c.tenantId)).toMatchObject({ goneAt: null, deleteAt: null });
    expect(await c.mails()).toHaveLength(3);
  }, 120_000);

  it('pays an old invoice on day 100: open for 14 days, told so, and kept 90 days from then', async () => {
    const c = await customer();
    const invoice = (await rig.mock.renew(c.subscriptionId, 'failed')).id as string;
    await rig.mock.cancel(c.subscriptionId);
    await c.later(100);
    expect(await c.refusal()).toBe('TENANT_LOCKED');
    // It owes: it is not gone, whatever its key.
    expect(await c.hourly()).toMatchObject({ created: 0, noticesSent: 0 });
    const before = (await c.mails()).length;

    await rig.mock.payInvoice(invoice);
    expect(await c.refusal()).toBeNull();
    const { openUntil, keepUntil } = await endOf(c.tenantId);
    expect(inFourteenDays(openUntil)).toBe(true);
    expect(keepUntil).toEqual(new Date((openUntil as Date).getTime() + 90 * DAY));
    await c.sweep();
    expect((await c.mails()).slice(before)).toEqual([
      expect.stringMatching(/^The subscription of .* is over$/),
    ]);
    expect(await c.lastMail()).toContain(dayOf(openUntil as Date));

    await c.later(13);
    expect(await c.refusal()).toBeNull();
    await c.later(1);
    expect(await stateOf(c.tenantId)).toMatchObject({ state: 'shut' });
    expect((await c.mails()).slice(before + 1)).toEqual([
      expect.stringMatching(/^Access to .* has ended$/),
    ]);
    const op = await toldOnDay83(c, before + 2);
    await c.later(6);
    expect(await c.run(op)).toBe('queued');
    await c.whole();
    await c.later(1);
    expect(await c.run(op)).toBe('done');
    expect(await platformCount('platform.tenants where id = $1::uuid', c.tenantId)).toBe(0);
    expect(await c.mails()).toHaveLength(before + 3);
  }, 120_000);
});
