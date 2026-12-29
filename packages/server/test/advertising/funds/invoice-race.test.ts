/** An attempt that runs while its charge is voided, or while another attempt runs (Q41.509). */
import type { TenantDb } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type ChargeRow, chargeOf } from '../../../src/advertising/funds/charges.ts';
import type { FundsDeps, FundsPoint } from '../../../src/advertising/funds/deps.ts';
import {
  ensureInvoice,
  markVoid,
  payInvoice,
  settleVoid,
} from '../../../src/advertising/funds/invoice.ts';
import {
  Crash,
  change,
  claim,
  claimedCharge,
  crashAt,
  type FundsRig,
  type FundsTenant,
  fundsRig,
  invoicesAt,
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
afterAll(async () => {
  await rig.close();
});

const PAID = { paid: true };
const NOT_OPEN = { paid: false, reason: 'not_open' };

async function attempt(db: TenantDb, charge: ChargeRow, deps: FundsDeps = rig.deps()) {
  const invoice = await ensureInvoice(db, charge, deps);
  return typeof invoice === 'string' ? invoice : payInvoice(db, charge, deps);
}
async function charged() {
  const tenant = await rig.tenant();
  return { ...tenant, tenant, charge: await claimedCharge(tenant, rig.now()) };
}
const rowOf = (db: TenantDb, id: string) => db.read((tx) => chargeOf(tx, id));
const invoicesOf = (tenant: FundsTenant) => invoicesAt(rig.stripe, tenant.customer);
const voided = (db: TenantDb, id: string) => change(db, (tx) => markVoid(tx, id, rig.now()));

/** Void and nothing paid or payable, or paid, known to the row and still to be settled. */
async function expectNoUnseenPayment(tenant: FundsTenant, chargeId: string, isPaid: boolean) {
  const row = await rowOf(tenant.db, chargeId);
  expect(row.state).toBe('void');
  const invoices = await invoicesOf(tenant);
  if (isPaid) {
    expect(invoices).toMatchObject([{ id: row.stripeInvoiceId, status: 'paid', payments: 1 }]);
    expect(row.nextAt).not.toBeNull();
    return;
  }
  expect(row.nextAt).toBeNull();
  expect(invoices.filter(({ status, payments }) => status !== 'void' || payments > 0)).toEqual([]);
}

describe('invoice: void at each point of a running attempt', () => {
  /** The attempt's answer at each point: Stripe told at once, or only after the attempt ended. */
  const CASES: [FundsPoint, unknown, unknown][] = [
    ['draft', 'void', 'void'],
    ['stored', 'void', 'void'],
    ['line_advertising', 'void', 'void'],
    ['line_fee', 'void', 'void'],
    ['finalized', 'void', 'void'],
    ['opened', NOT_OPEN, NOT_OPEN],
    ['paid', PAID, PAID],
  ];

  it.each(CASES)('at %s, and Stripe is told at once', async (point, answer) => {
    const { db, tenant, charge } = await charged();
    const [attempted, settled] = await whileAt(
      point,
      (at) => attempt(db, charge, rig.deps(at)),
      async () => {
        await voided(db, charge.id);
        return settleVoid(db, charge.id, rig.deps());
      },
    );
    expect(attempted).toEqual(answer);
    expect(settled).toBe(point === 'paid' ? 'paid' : 'void');
    await expectNoUnseenPayment(tenant, charge.id, point === 'paid');
  });

  it.each(CASES)('at %s, and Stripe is told after the attempt', async (point, _, answer) => {
    const { db, tenant, charge } = await charged();
    const [attempted] = await whileAt(
      point,
      (at) => attempt(db, charge, rig.deps(at)),
      () => voided(db, charge.id),
    );
    expect(attempted).toEqual(answer);
    expect(await settleVoid(db, charge.id, rig.deps())).toBe(point === 'paid' ? 'paid' : 'void');
    await expectNoUnseenPayment(tenant, charge.id, point === 'paid');
  });

  it.each(['invoices.create', 'invoiceItems.create', 'invoices.finalizeInvoice'] as const)(
    'between the last look and %s',
    async (path) => {
      const { db, tenant, charge } = await charged();
      let isDone = false;
      const stripe = withCall(rig.stripe, path, async (call, args) => {
        if (!isDone) {
          isDone = true;
          await voided(db, charge.id);
          await settleVoid(db, charge.id, rig.deps());
        }
        return call(...args);
      });
      expect(await attempt(db, charge, { ...rig.deps(), stripe })).toBe('void');
      expect(isDone).toBe(true);
      await expectNoUnseenPayment(tenant, charge.id, false);
    },
  );

  it('between the last look at the row and the payment: Stripe decides', async () => {
    for (const isToldFirst of [true, false]) {
      const { db, tenant, charge } = await charged();
      const stripe = withCall(rig.stripe, 'invoices.pay', async (call, args) => {
        await voided(db, charge.id);
        if (isToldFirst) await settleVoid(db, charge.id, rig.deps());
        return call(...args);
      });
      const answer = await attempt(db, charge, { ...rig.deps(), stripe });
      expect(answer).toEqual(isToldFirst ? NOT_OPEN : PAID);
      const settled = await settleVoid(db, charge.id, rig.deps());
      expect(settled).toBe(isToldFirst ? 'void' : 'paid');
      await expectNoUnseenPayment(tenant, charge.id, !isToldFirst);
    }
  });

  it.each(['stored', 'opened', 'paid'] as const)(
    'another try took over the draft and came to %s: its invoice is left to the void',
    async (point) => {
      const { db, tenant, charge } = await charged();
      const [attempted] = await whileAt(
        'draft',
        (at) => attempt(db, charge, rig.deps(at)),
        async () => {
          // The lease ran out: the next try finds the draft, stores its id and dies later.
          const next = await claim(db, charge.id, rig.now());
          await expect(attempt(db, next, rig.deps(crashAt(point)))).rejects.toThrow(Crash);
          await voided(db, charge.id);
        },
      );
      expect(attempted).toBe('void');
      expect(await settleVoid(db, charge.id, rig.deps())).toBe(point === 'paid' ? 'paid' : 'void');
      await expectNoUnseenPayment(tenant, charge.id, point === 'paid');
    },
  );
});

describe('invoice: two processes', () => {
  /** One paid invoice with two lines, and no other one. */
  async function expectOne(tenant: FundsTenant, chargeId: string) {
    const { stripeInvoiceId: id } = await rowOf(tenant.db, chargeId);
    expect(await invoicesOf(tenant)).toEqual([
      {
        id,
        status: 'paid',
        lines: [
          ['advertising', 100_000],
          ['fee', 15_000],
        ],
        payments: 1,
      },
    ]);
  }

  it('both found none and made a draft: one is kept, the other deleted', async () => {
    const { db, tenant, charge } = await charged();
    let other: unknown;
    const stripe = withCall(rig.stripe, 'invoices.create', async (call, args) => {
      // The lease of the first ran out: a second try runs from its claim to its end.
      other = await attempt(db, await claim(db, charge.id, rig.now()));
      const draft = await call(...args);
      expect(await invoicesOf(tenant)).toHaveLength(2);
      return draft;
    });
    expect(await attempt(db, charge, { ...rig.deps(), stripe })).toBe('again');
    expect(other).toEqual(PAID);
    await expectOne(tenant, charge.id);
  });

  it.each([
    'draft',
    'stored',
    'line_advertising',
    'line_fee',
    'finalized',
    'opened',
    'paid',
  ] as const)('the second goes on with the invoice of the first, waiting at %s', async (point) => {
    const { db, tenant, charge } = await charged();
    const answers = await whileAt(
      point,
      (at) => attempt(db, charge, rig.deps(at)),
      async () => attempt(db, await claim(db, charge.id, rig.now())),
    );
    expect(answers).toEqual([PAID, PAID]);
    await expectOne(tenant, charge.id);
  });

  it.each(['invoiceItems.create', 'invoices.finalizeInvoice', 'invoices.pay'] as const)(
    'the second does the work just before the first calls %s',
    async (path) => {
      const { db, tenant, charge } = await charged();
      let other: unknown;
      const stripe = withCall(rig.stripe, path, async (call, args) => {
        other ??= await attempt(db, await claim(db, charge.id, rig.now()));
        return call(...args);
      });
      expect(await attempt(db, charge, { ...rig.deps(), stripe })).toEqual(PAID);
      expect(other).toEqual(PAID);
      await expectOne(tenant, charge.id);
    },
  );

  it('both run freely, with the same claim or each with its own', async () => {
    for (const isSameClaim of [true, false]) {
      const { db, tenant, charge } = await charged();
      const second = isSameClaim ? charge : await claim(db, charge.id, rig.now());
      const ended = await Promise.allSettled([attempt(db, charge), attempt(db, second)]);
      expect(ended).toContainEqual({ status: 'fulfilled', value: PAID });
      await expectOne(tenant, charge.id);
    }
  });
});
