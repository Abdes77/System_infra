/**
 * The port for track TADS (Q41.523, contract sections 9 and 17.5). As in `set-budget.test.ts`, `B100`
 * is a budget of 310.00: 220.00 for the 22 days that are left on 10 December.
 */
import { readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { AUDIT_LOG_SOURCE, getTenantDb, platformApi, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { attemptCharge } from '../../../src/advertising/funds/attempt.ts';
import { bookEntry } from '../../../src/advertising/funds/book.ts';
import { unsettledVoids } from '../../../src/advertising/funds/charges.ts';
import type { FundsDeps } from '../../../src/advertising/funds/deps.ts';
import { setFeeOverride } from '../../../src/advertising/funds/fee.ts';
import { markVoid } from '../../../src/advertising/funds/invoice.ts';
import {
  budgetInForce,
  createFundsPort,
  startFundsPort,
} from '../../../src/advertising/funds/port.ts';
import type { LedgerEntry, LedgerKind } from '../../../src/advertising/funds/types.ts';
import {
  type FundsPort,
  fundsPort,
  registerFundsPort,
} from '../../../src/advertising/funds-port.ts';
import { registerBudgetShare } from '../../../src/advertising/share-port.ts';
import { createApp } from '../../../src/app.ts';
import {
  change,
  chargesOf,
  dueCharge,
  eventsOf,
  type FundsRig,
  type FundsTenant,
  fund,
  fundingOf,
  fundsRig,
  ledgerRows,
  payableNow,
  receivedOf,
  START,
  withCall,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

let rig: FundsRig;
let port: FundsPort;
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await rig?.setClock(START);
});
afterAll(async () => {
  await rig?.close();
});

const B100 = 31_000;
const B300 = 93_000;
/** Each member throws: a port that no part of the product made. */
const foreignPort = (): FundsPort => {
  const never = () => Promise.reject(new Error('the foreign port was used'));
  return { view: never, setBudget: never, summary: never, stop: never, bookSpend: never };
};
const newDb = async (): Promise<TenantDb> => getTenantDb((await createTestTenant()).tenantId);
const set = (tenant: FundsTenant, budgetMinor: number) =>
  port.setBudget(tenant.db, tenant.actor(), { budgetMinor, currency: tenant.currency });
const decline = ({ customer }: FundsTenant) =>
  rig.control(`/mock/customers/${customer}/next-payment`, { fail: 'card_declined' });
/** `B100` in force and paid. */
async function started(): Promise<FundsTenant> {
  const tenant = await rig.tenant();
  expect(await set(tenant, B100)).toMatchObject({ ok: true, paid: true });
  return tenant;
}
/** The platform with these answers in place of its own. */
const platformWith = (answers: object): Pick<FundsDeps, 'platform'> => ({
  platform: Object.assign(Object.create(platformApi()), answers),
});

/** The interface of Q41.523, as both tracks were given it. */
const BLOCK = `/** TADY gives it, TADS takes it: packages/server/src/advertising/funds-port.ts, word for word in both; the later merged keeps one. */
export interface FundsPort {
  /** Inside the claim's transaction. received: 'received' + 'adjusted' + 'absorbed' less 'refunded' and 'disputed', without fee and tax. */
  view(tx: TenantWriteTx): Promise<{ receivedMinor: number; currency: string } | null>;
  /** Starts or changes the monthly collection. The higher budget holds only when \`paid\`. */
  setBudget(db: TenantDb, actor: Actor, input: { budgetMinor: number; currency: string }): Promise<
    | { ok: true; paid: boolean; chargeMinor: number; paymentUrl: string | null }
    | { ok: false; reason: 'fee_not_set' | 'no_customer' | 'currency' }>;
  summary(db: TenantDb): Promise<{ leftMinor: number; feeMinor: number; feeBp: number; nextChargeOn: string | null; nextChargeMinor: number } | null>;
  stop(db: TenantDb, actor: Actor, input: { refundNow: boolean }): Promise<void>;
  /** Settled spending of a managed account's day; the same day again books only the difference. */
  bookSpend(tx: TenantWriteTx, input: { accountId: string; day: string; spendMinor: number; currency: string }): Promise<void>;
}
`;

describe('funds port: word for word', () => {
  it('the interface and its comments, and the two functions', () => {
    const file = readFileSync(
      new URL('../../../src/advertising/funds-port.ts', import.meta.url),
      'utf8',
    );
    // The formatter moves only these.
    const words = (text: string) => text.replace(/[\s,;]/g, '');
    const from = file.indexOf('/** TADY gives it');
    const to = file.indexOf('export function registerFundsPort');
    expect(words(file.slice(from, to))).toBe(words(BLOCK));
    expect(file).toContain('export function registerFundsPort(port: FundsPort): void {');
    expect(file).toContain('export function fundsPort(): FundsPort | null {');
  });
});

// Nothing takes a port away again, and the rig makes an app: these cases stand before every other.
describe('funds port: start', () => {
  const bare = () => {
    vi.stubEnv('APP_ENV', 'production');
    for (const name of ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'STRIPE_MOCK_URL']) {
      vi.stubEnv(name, undefined);
    }
  };

  it('twice, hosted and without a Stripe variable: one port, no request, no variable read', async () => {
    expect(fundsPort()).toBeNull();
    bare();
    const requests = [
      vi.spyOn(http, 'request').mockName('http'),
      vi.spyOn(https, 'request').mockName('https'),
      vi.spyOn(globalThis, 'fetch').mockName('fetch'),
    ];
    const read: PropertyKey[] = [];
    vi.stubGlobal(
      'process',
      new Proxy(process, {
        get(target, name) {
          if (name === 'env') read.push(name);
          return Reflect.get(target, name);
        },
      }),
    );
    startFundsPort();
    const first = fundsPort();
    startFundsPort();
    vi.unstubAllGlobals();
    expect(read).toEqual([]);
    expect(first).not.toBeNull();
    expect(fundsPort()).toBe(first);

    // The key is off for this tenant.
    const db = await newDb();
    const actor = { userId: newId(), staffId: null, requestId: newId() };
    const asked = first?.setBudget(db, actor, { budgetMinor: B100, currency: 'EUR' });
    await expect(asked).rejects.toMatchObject({ name: 'FundsError', code: 'feature_off' });
    for (const request of requests) expect(request).not.toHaveBeenCalled();
  });

  it('createApp() registers it, with no variable of .env.example but the databases', () => {
    startFundsPort();
    const ours = fundsPort();
    registerFundsPort(foreignPort());
    const example = readFileSync(new URL('../../../../../.env.example', import.meta.url), 'utf8');
    const names = [...example.matchAll(/^#?\s*([A-Z][A-Z0-9_]*)=/gm)].map(([, name]) => `${name}`);
    expect(names).toContain('STRIPE_SECRET_KEY');
    for (const name of names) if (!name.endsWith('DATABASE_URL')) vi.stubEnv(name, undefined);
    expect(() => createApp()).not.toThrow();
    expect(fundsPort()).toBe(ours);
  });
});

describe('funds port', () => {
  beforeAll(async () => {
    rig = await fundsRig();
    port = createFundsPort(rig.deps());
  });

  // ---- The ledger ----

  const DAY = '2026-12-01';
  const CHARGE = newId();
  const entry = (
    kind: LedgerKind,
    sourceKey: string,
    mediaMinor: number,
    more: Partial<LedgerEntry> = {},
  ): LedgerEntry => ({
    sourceKey,
    kind,
    mediaMinor,
    feeMinor: 0,
    taxMinor: 0,
    currency: 'EUR',
    accountId: null,
    day: null,
    chargeId: null,
    note: null,
    ...more,
  });
  const ofCharge = (kind: LedgerKind, mediaMinor: number) =>
    entry(kind, `${kind}:1`, mediaMinor, {
      feeMinor: mediaMinor * 0.15,
      taxMinor: mediaMinor * 0.25,
      chargeId: CHARGE,
    });
  const book = (db: TenantDb, one: LedgerEntry) => change(db, (tx) => bookEntry(tx, one));
  const spend = (db: TenantDb, spendMinor: number, day = DAY) =>
    change(db, (tx) => port.bookSpend(tx, { accountId: 'a1', day, spendMinor, currency: 'EUR' }));
  const viewOf = (db: TenantDb) => change(db, (tx) => port.view(tx));
  const euros = (receivedMinor: number) => ({ receivedMinor, currency: 'EUR' });

  describe('funds port: view', () => {
    it('null before any ledger row, with and without a funding row', async () => {
      expect(await viewOf(await newDb())).toBeNull();
      expect(await viewOf((await rig.tenant()).db)).toBeNull();
    });

    it('received, adjusted and absorbed less the losses, without fee and tax; spending is no part', async () => {
      const db = await newDb();
      await book(db, ofCharge('received', 100_000));
      expect(await viewOf(db)).toEqual(euros(100_000));
      await book(db, entry('adjusted', 'adjust:1', 5_000));
      expect(await viewOf(db)).toEqual(euros(105_000));
      await spend(db, 90_000);
      expect(await viewOf(db)).toEqual(euros(105_000));
      await book(db, ofCharge('refunded', -10_000));
      expect(await viewOf(db)).toEqual(euros(95_000));
      // 5,000 are left of it: 35,000 are our loss.
      await book(db, ofCharge('disputed', -40_000));
      expect(await viewOf(db)).toEqual(euros(95_000 - 40_000 + 35_000));
    });

    it('holds the funding row for share: a booking waits, another view does not', async () => {
      const db = await newDb();
      await book(db, ofCharge('received', 100_000));
      const lock = (how: string) =>
        change(db, (tx) =>
          tx.query(
            `select 1 from tenant.ads_funding where tenant_id = $1::uuid for ${how} nowait`,
            [db.tenantId],
          ),
        );
      await change(db, async (tx) => {
        await port.view(tx);
        await expect(lock('update')).rejects.toMatchObject({ code: '55P03' });
        expect(await lock('share')).toHaveLength(1);
      });
      expect(await lock('update')).toHaveLength(1);
    });
  });

  describe('funds port: a shared row', () => {
    const shared = (n: number, mediaMinor: number) =>
      entry('shared', `finder:${DAY}:${n}`, mediaMinor, { day: DAY });

    it('lowers it by its amount; what lead finding keeps open is not taken off (contract 17.5)', async () => {
      const db = await newDb();
      await book(db, ofCharge('received', 100_000));
      await spend(db, 50_000);
      expect(await viewOf(db)).toEqual(euros(100_000));
      await book(db, shared(1, -10_000));
      expect(await viewOf(db)).toEqual(euros(90_000));

      const ask = vi.fn(async () => ({ claimedMinor: 40_000, openMinor: 30_000 }));
      registerBudgetShare({ view: ask, settle: async () => 'open' });
      expect(await viewOf(db)).toEqual(euros(90_000));
      await book(db, shared(2, -5_000));
      expect(await viewOf(db)).toEqual(euros(85_000));
      expect(ask).not.toHaveBeenCalled();
      registerBudgetShare({
        view: async () => ({ claimedMinor: 0, openMinor: 0 }),
        settle: async () => 'settled',
      });
    });
  });

  // ---- The page ----

  describe('funds port: summary', () => {
    const NOTHING = { leftMinor: 0, feeMinor: 0, nextChargeOn: null, nextChargeMinor: 0 };
    const setFee = ({ db }: FundsTenant, feeBp: number | null) =>
      setFeeOverride(db, { userId: null, staffId: newId(), requestId: newId() }, feeBp);

    it('the fee before anything was bought, that of the plan too; null only without one', async () => {
      const tenant = await rig.tenant();
      expect(await port.summary(tenant.db)).toEqual({ ...NOTHING, feeBp: 1_500 });
      await setFee(tenant, 0);
      expect(await port.summary(tenant.db)).toEqual({ ...NOTHING, feeBp: 0 });
      await setFee(tenant, null);
      expect(await port.summary(tenant.db)).toBeNull();
      // A tenant with no row of this track at all.
      const ofPlan = createFundsPort(platformWith({ ads_fee_of: async () => 1_200 }));
      expect(await ofPlan.summary(await newDb())).toEqual({ ...NOTHING, feeBp: 1_200 });
    });

    it('with a budget: what is left, the fee of a month, and the next charge five days before the month', async () => {
      const tenant = await started();
      const summary = {
        leftMinor: 22_000,
        feeMinor: 4_650,
        feeBp: 1_500,
        nextChargeOn: '2026-12-27',
        nextChargeMinor: 35_650,
      };
      expect(await port.summary(tenant.db)).toEqual(summary);
      await spend(tenant.db, 7_000);
      expect(await port.summary(tenant.db)).toEqual({ ...summary, leftMinor: 15_000 });
      // The day has passed and no renewal was made: the next run makes it.
      await rig.setClock('2026-12-29T12:00:00Z');
      expect(await port.summary(tenant.db)).toMatchObject({ nextChargeOn: '2026-12-29' });
      // January has its charge now; February begins after 31 days of it.
      const { id } = await dueCharge(tenant, rig.now(), {
        purpose: 'renewal',
        month: '2027-01',
        throughMonth: '2027-01',
        budgetMinor: B100,
        mediaMinor: B100,
      });
      expect(await port.summary(tenant.db)).toMatchObject({ nextChargeOn: '2027-01-27' });
      // Void again, January has none, and a raise is not the charge of a month.
      await change(tenant.db, (tx) => markVoid(tx, id, rig.now()));
      await dueCharge(tenant, rig.now(), {
        purpose: 'raise',
        month: '2026-12',
        throughMonth: '2027-01',
        budgetMinor: B300,
        mediaMinor: B300 - B100,
      });
      expect(await port.summary(tenant.db)).toMatchObject({ nextChargeOn: '2026-12-29' });
    });

    it('a first charge late in the month pays for the next one too', async () => {
      await rig.setClock('2026-12-25T12:00:00Z');
      expect(await port.summary((await started()).db)).toMatchObject({
        nextChargeOn: '2027-01-27',
      });
    });

    it('a budget that waits for its payment is the wanted one', async () => {
      const tenant = await started();
      await decline(tenant);
      expect(await set(tenant, B300)).toMatchObject({ paid: false });
      expect(await port.summary(tenant.db)).toMatchObject({
        leftMinor: 22_000,
        feeMinor: 13_950,
        nextChargeMinor: 106_950,
      });
    });

    it('a higher fee is shown and not charged before somebody agrees; a lower one holds at once', async () => {
      const tenant = await started();
      await setFee(tenant, 2_000);
      const higher = { feeBp: 2_000, feeMinor: 6_200, nextChargeMinor: 35_650 };
      expect(await port.summary(tenant.db)).toMatchObject(higher);
      await setFee(tenant, 1_000);
      const lower = { feeBp: 1_000, feeMinor: 3_100, nextChargeMinor: 34_100 };
      expect(await port.summary(tenant.db)).toMatchObject(lower);
    });

    it('after a stop there is no next charge', async () => {
      const tenant = await started();
      await port.stop(tenant.db, tenant.actor(), { refundNow: false });
      const after = { ...NOTHING, leftMinor: 22_000, feeBp: 1_500 };
      expect(await port.summary(tenant.db)).toEqual(after);
    });
  });

  // ---- The budget ----

  describe('funds port: budget in force', () => {
    const held = ({ db }: Pick<FundsTenant, 'db'>, at = rig.now()) =>
      db.read((tx) => budgetInForce(tx, at));

    it('null without a row, before the payment and after a stop; else the budget paid for', async () => {
      expect(await held({ db: await newDb() })).toBeNull();
      const tenant = await rig.tenant();
      expect(await held(tenant)).toBeNull();
      await decline(tenant);
      expect(await set(tenant, B100)).toMatchObject({ ok: true, paid: false });
      expect(await held(tenant)).toBeNull();
      expect(await set(tenant, B100)).toMatchObject({ ok: true, paid: true });
      expect(await held(tenant)).toEqual({ budgetMinor: B100, currency: 'EUR' });
      await decline(tenant);
      expect(await set(tenant, B300)).toMatchObject({ ok: true, paid: false });
      expect(await held(tenant)).toEqual({ budgetMinor: B100, currency: 'EUR' });
      await port.stop(tenant.db, tenant.actor(), { refundNow: false });
      expect(await held(tenant)).toBeNull();
    });

    it('a renewal of 300 tried again answers paid, and 100 holds until its month begins', async () => {
      const tenant = await started();
      await rig.setClock('2026-12-28T12:00:00Z');
      await fund(tenant.db, { agreedBudgetMinor: B300, wantedMinor: B300 });
      const { id } = await dueCharge(tenant, rig.now(), {
        purpose: 'renewal',
        month: '2027-01',
        throughMonth: '2027-01',
        budgetMinor: B300,
        mediaMinor: B300,
      });
      await decline(tenant);
      expect(await attemptCharge(tenant.db, id, rig.deps())).toMatchObject({ state: 'failed' });

      expect(await set(tenant, B300)).toMatchObject({ ok: true, paid: true });
      expect(await held(tenant)).toMatchObject({ budgetMinor: B100 });
      const december = new Date('2026-12-31T23:59:59Z');
      expect(await held(tenant, december)).toMatchObject({ budgetMinor: B100 });
      const january = new Date('2027-01-01T00:00:00Z');
      expect(await held(tenant, january)).toMatchObject({ budgetMinor: B300 });
    });
  });

  describe('funds port: setBudget and bookSpend', () => {
    it('setBudget answers the reasons and passes the errors on', async () => {
      const tenant = await rig.tenant({ feeBp: null });
      expect(await set(tenant, B100)).toEqual({ ok: false, reason: 'fee_not_set' });
      await expect(set(tenant, 0)).rejects.toMatchObject({ code: 'bad_input' });
      const other = await rig.tenant();
      // The rest of December and all of January together pass the safe integers.
      await rig.setClock('2026-12-28T12:00:00Z');
      await expect(set(other, Number.MAX_SAFE_INTEGER)).rejects.toThrow(/safe integer|bad_entry/);
      expect(await chargesOf(other.db)).toEqual([]);
    });

    it('bookSpend books the day, then only the difference', async () => {
      const db = await newDb();
      await book(db, ofCharge('received', 100_000));
      for (const total of [30_000, 30_000, 28_000]) await spend(db, total);
      expect((await ledgerRows(db)).slice(1).map(([kind, , media]) => [kind, media])).toEqual([
        ['spent', -30_000],
        ['corrected', 2_000],
      ]);
    });
  });

  // ---- The end ----

  describe('funds port: stop', () => {
    const dueBack = async (tenant: FundsTenant) => (await fundingOf(tenant.db)).refundAfter;
    const inDays = (days: number) => new Date(rig.now().getTime() + days * 86_400_000);
    /** 100 in force and an open invoice for 300. */
    async function withUnpaid(): Promise<FundsTenant> {
      const tenant = await started();
      await decline(tenant);
      expect(await set(tenant, B300)).toMatchObject({ paid: false });
      expect(payableNow(rig, tenant.customer)).toBe(1);
      return tenant;
    }

    it('ends collection at once: no renewal, no budget, no invoice that can be paid', async () => {
      const tenant = await withUnpaid();
      await port.stop(tenant.db, tenant.actor(), { refundNow: false });
      expect(await fundingOf(tenant.db)).toMatchObject({
        renew: false,
        budgetMinor: null,
        wantedMinor: null,
        nextBudgetMinor: null,
        nextFrom: null,
        stoppedAt: rig.now(),
        refundAfter: inDays(30),
      });
      expect((await chargesOf(tenant.db)).map(({ state }) => state)).toEqual(['paid', 'void']);
      expect(payableNow(rig, tenant.customer)).toBe(0);
      expect(await tenant.db.read(unsettledVoids)).toEqual([]);
      expect(await receivedOf(tenant.db)).toEqual([22_000, 3_300, 6_325]);
      expect((await eventsOf(tenant.tenantId)).at(-1)).toEqual({
        topic: 'advertising.funds.lowered',
        payload: { cause: 'ended' },
      });
      const rows = await getTenantDb(tenant.tenantId, 'admin').read((tx) =>
        tx.query(
          `select a.actor_user_id as "by", a.detail from ${AUDIT_LOG_SOURCE} a
            where a.tenant_id = $1::uuid and a.action = 'advertising.funds.stopped'`,
          [tenant.tenantId],
        ),
      );
      expect(rows).toMatchObject([{ by: tenant.userId, detail: { refundNow: false } }]);
    });

    it('with refundNow in 7 days; a second stop only moves that day forward', async () => {
      const tenant = await started();
      await port.stop(tenant.db, tenant.actor(), { refundNow: false });
      await port.stop(tenant.db, tenant.actor(), { refundNow: true });
      expect(await dueBack(tenant)).toEqual(inDays(7));
      const due = await dueBack(tenant);
      await rig.advance(3_600);
      await port.stop(tenant.db, tenant.actor(), { refundNow: true });
      await port.stop(tenant.db, tenant.actor(), { refundNow: false });
      expect(await dueBack(tenant)).toEqual(due);
    });

    it('also with the key off, and while Stripe is silent: the void waits to be settled', async () => {
      const tenant = await withUnpaid();
      const runtime = await platformApi().tenant_runtime(tenant.tenantId);
      const stripe = withCall(rig.stripe, 'invoices.voidInvoice', () => {
        throw new rig.stripe.errors.StripeConnectionError({ type: 'api_error', message: 'silent' });
      });
      const off = platformWith({
        tenant_runtime: async () => ({ ...runtime, features: ['core'] }),
      });
      const silent = createFundsPort({ ...rig.deps(), ...off, stripe });
      await silent.stop(tenant.db, tenant.actor(), { refundNow: false });
      expect(await fundingOf(tenant.db)).toMatchObject({ renew: false, budgetMinor: null });
      expect(await tenant.db.read(unsettledVoids)).toHaveLength(1);
      await port.stop(tenant.db, tenant.actor(), { refundNow: false });
      expect(await tenant.db.read(unsettledVoids)).toEqual([]);
      expect(payableNow(rig, tenant.customer)).toBe(0);
    });

    it('an invoice paid just before the stop is counted, and starts nothing', async () => {
      const tenant = await withUnpaid();
      const raise = (await chargesOf(tenant.db)).at(-1);
      await rig.control(`/mock/invoices/${raise?.stripeInvoiceId}/pay`);
      await port.stop(tenant.db, tenant.actor(), { refundNow: false });
      expect((await receivedOf(tenant.db))[0]).toBe(22_000 * 3);
      expect(await fundingOf(tenant.db)).toMatchObject({ renew: false, budgetMinor: null });
      expect(await tenant.db.read(unsettledVoids)).toEqual([]);
    });
  });
});
