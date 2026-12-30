/**
 * What keeps two charges from being taken at once (contract section 6): the lease of a try, and that
 * nothing is tried while Stripe has not said what became of a charge that was voided. Real
 * connections, and a Stripe client for each side, so that it is seen who talks to Stripe.
 */
import type { TenantDb } from '@erp/db';
import { closeConnections, pollUntil, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { attemptCharge } from '../../../src/advertising/funds/attempt.ts';
import { lockFunding } from '../../../src/advertising/funds/book.ts';
import { chargeOf } from '../../../src/advertising/funds/charges.ts';
import type { FundsDeps } from '../../../src/advertising/funds/deps.ts';
import { runFunds } from '../../../src/advertising/funds/job.ts';
import { setBudget } from '../../../src/advertising/funds/set-budget.ts';
import { createStripeClient } from '../../../src/billing/index.ts';
import {
  agreedTenant,
  Crash,
  change,
  crashAt,
  dueCharge,
  type FundsRig,
  type FundsTenant,
  finishCharges,
  fundsRig,
  invoicesAt,
  jobContext,
  payableNow,
  receivedOf,
  START,
  whileAt,
  withCall,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let rig: FundsRig;
beforeAll(async () => {
  rig = await fundsRig();
});
afterEach(() => rig.setClock(START));
afterAll(() => rig.close());

async function due() {
  const tenant = await agreedTenant(rig);
  const { id } = await dueCharge(tenant, rig.now());
  return { tenant, id };
}
/** A process with a client of its own: how often it asked Stripe for anything, and to do something. */
function process(at?: FundsDeps['at']) {
  const stripe = createStripeClient({ mockUrl: rig.mock.url });
  const talk = { all: 0, orders: 0 };
  stripe.on('request', ({ method }) => {
    talk.all += 1;
    if (method === 'POST') talk.orders += 1;
  });
  return { talk, deps: { ...rig.deps(at), stripe } };
}
const rowOf = (db: TenantDb, id: string) => db.read((tx) => chargeOf(tx, id));
const paymentsOf = async ({ customer }: FundsTenant) =>
  (await invoicesAt(rig.stripe, customer)).reduce((sum, { payments }) => sum + payments, 0);

/** Starts all of them while the tenant's row is locked, and lets go once each waits for it. */
async function atOneMoment<T>(db: TenantDb, works: (() => Promise<T>)[]): Promise<T[]> {
  let running: Promise<T[]> | undefined;
  await change(db, async (tx) => {
    await lockFunding(tx);
    const [row] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
    running = Promise.all(works.map((work) => work()));
    await withConn('client', 'tenant', (c) =>
      pollUntil(async () => {
        const [waiting] = await c.query(
          `with next as (select pid from pg_stat_activity where $1::int = any(pg_blocking_pids(pid)))
            select count(*)::int as n from pg_stat_activity
              where pid in (select pid from next)
                or pg_blocking_pids(pid) && array(select pid from next)`,
          [row?.pid],
        );
        return waiting?.n === works.length;
      }, 3_000),
    );
  });
  return (await running) as T[];
}

/** Who may come beside a try: the plan of the charge, a person, and the job. */
const COMERS: [string, (tenant: FundsTenant, id: string, deps: FundsDeps) => Promise<unknown>][] = [
  ['by the plan', ({ db }, id, deps) => attemptCharge(db, id, deps)],
  ['because a person asks', ({ db }, id, deps) => attemptCharge(db, id, deps, { asked: true })],
  ['by the job', ({ db }, _id, deps) => runFunds(jobContext(db), deps)],
];

describe('funds lease', () => {
  it('two tries at the same moment: only one talks to Stripe, the other answers how it stands', async () => {
    const { tenant, id } = await due();
    const [one, other] = [process(), process()];
    const answers = await atOneMoment(
      tenant.db,
      [one, other].map(
        ({ deps }) =>
          () =>
            attemptCharge(tenant.db, id, deps),
      ),
    );
    const talked = [one, other].map(({ talk }) => talk.all > 0);
    expect(talked.toSorted()).toEqual([false, true]);
    expect(answers[talked.indexOf(true)]?.state).toBe('paid');
    // Refused before the winner made anything, or after: never an error, never a failure.
    expect(answers[talked.indexOf(false)]?.code).toBeNull();
    expect((await rowOf(tenant.db, id)).tries).toBe(1);
    expect(await paymentsOf(tenant)).toBe(1);
  });

  it.each(COMERS)('while it stands a second try %s is refused', async (_, come) => {
    const { tenant, id } = await due();
    const second = process();
    const [first] = await whileAt(
      'opened',
      (at) => attemptCharge(tenant.db, id, rig.deps(at)),
      () => come(tenant, id, second.deps),
    );
    expect(first.state).toBe('paid');
    // The job may read the invoice; it orders nothing.
    expect(second.talk.orders).toBe(0);
    expect((await rowOf(tenant.db, id)).tries).toBe(1);
    expect(await paymentsOf(tenant)).toBe(1);
  });

  it.each(COMERS)('one that ran out is taken over %s, not a second before', async (_, come) => {
    const { tenant, id } = await due();
    const dying = attemptCharge(tenant.db, id, rig.deps(crashAt('opened')));
    await expect(dying).rejects.toThrow(Crash);
    await rig.advance(599);
    const early = process();
    await come(tenant, id, early.deps);
    expect(early.talk.orders).toBe(0);
    expect(await rowOf(tenant.db, id)).toMatchObject({ state: 'open', tries: 1 });
    await rig.advance(1);
    await come(tenant, id, process().deps);
    expect(await rowOf(tenant.db, id)).toMatchObject({ state: 'paid', tries: 2 });
    expect(await paymentsOf(tenant)).toBe(1);
  });
});

describe('funds void outcome', () => {
  const B100 = 100_000;
  const B150 = 150_000;
  const ask = ({ db, actor }: FundsTenant, budgetMinor: number, deps: FundsDeps = rig.deps()) =>
    setBudget(db, actor(), { budgetMinor, currency: 'EUR' }, deps);

  it.each(COMERS)(
    'a charge replaced while Stripe is silent is paid on its page: none is tried %s, and the tenant pays once',
    async (_, come) => {
      const tenant = await agreedTenant(rig);
      await rig.control(`/mock/customers/${tenant.customer}/next-payment`, {
        fail: 'card_declined',
      });
      expect(await ask(tenant, B100)).toMatchObject({ paid: false });
      const [replaced] = await invoicesAt(rig.stripe, tenant.customer);
      const silent = {
        ...rig.deps(),
        stripe: withCall(rig.stripe, 'invoices.voidInvoice', async () => {
          throw new rig.stripe.errors.StripeConnectionError({ message: 'silent' } as never);
        }),
      };
      const asked = await ask(tenant, B150, silent);
      expect(asked).toMatchObject({ ok: true, paid: false });

      // Nobody knows yet whether the first one can still be paid. It can, and it is.
      const unpaid = async () =>
        tenant.db.read((tx) =>
          tx.query<{ id: string }>(
            `select id from tenant.ads_charges where tenant_id = $1::uuid and state = 'draft'`,
            [tx.tenantId],
          ),
        );
      const [next] = await unpaid();
      await come(tenant, next?.id as string, silent).catch((error: Error) => {
        // The job says so when an item failed; what it goes on with is what counts here.
        expect(error.message).toContain('an item failed');
      });
      await rig.control(`/mock/invoices/${replaced?.id}/pay`);
      expect(await paymentsOf(tenant)).toBe(1);

      // Stripe answers again: the money counts, and only the difference is charged.
      await finishCharges(tenant.db, rig.deps());
      const straight = await agreedTenant(rig);
      expect(await ask(straight, B150)).toMatchObject({ paid: true });
      expect(await receivedOf(tenant.db)).toEqual(await receivedOf(straight.db));
      expect(await paymentsOf(tenant)).toBe(2);
      expect(payableNow(rig, tenant.customer)).toBe(0);
    },
  );
});
