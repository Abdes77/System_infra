// Starting a payment (steps TWS9S04 and TWS9S12; autobuild/SPEC.md Q45.904): what `preparePayment`
// refuses and in which order, that it lives and dies with the caller's change, that one command
// makes one payment with one address whoever repeats it and whatever became of the tenant, and that
// nobody outside is asked.
import { createHash, createHmac, hkdfSync } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getTenantDb,
  platformApi,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, restoreProcessEnv, withConn } from '@erp/db/testing';
import { currencyDigits } from '@erp/money';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MINIMUM_AMOUNT } from '../../../../tools/stripe-mock/connect.mjs';
import { fromStripe, toStripe } from '../../src/adapters/stripe-decimals.ts';
import { tenantOrigin } from '../../src/domain.ts';
import { MAXIMUM_MINOR, MINIMUM_MINOR, sumOfLines } from '../../src/tenant-payments/amounts.ts';
import { payKey, payToken } from '../../src/tenant-payments/pay-token.ts';
import { forgetPayer, preparePayment } from '../../src/tenant-payments/prepare.ts';
import { definePaymentPurpose, paymentPurpose } from '../../src/tenant-payments/purposes.ts';
import { lockPayment, paymentRow } from '../../src/tenant-payments/rows.ts';
import { setPaymentSeamsForTests } from '../../src/tenant-payments/seams.ts';
import type { PreparePaymentInput } from '../../src/tenant-payments/types.ts';
import { inChange } from '../inbox/support.ts';
import { asMigrator } from '../schedule/support.ts';
import {
  makeSite,
  nameSite,
  platformSql,
  removeSiteNames,
  setFeatures,
  setStatus,
} from '../sites/support.ts';
import {
  giveAccount,
  type PayingTenant,
  type PaymentsRig,
  PLANTED_SITES_KEY,
  payingTenant,
  paymentInput,
  prepared,
  setPayments,
  setStage,
  startRig,
  testSeams,
  tokenOf,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const PURPOSE = 'test.prepare';
const nothing = {
  ...{ paid: async () => {}, waiting: async () => {}, expired: async () => {} },
  ...{ refunded: async () => {}, disputed: async () => {}, differs: async () => {} },
};
definePaymentPurpose({ key: PURPOSE, ...nothing });
definePaymentPurpose({ key: 'test.other', ...nothing });

let rig: PaymentsRig;
let shop: PayingTenant;
beforeAll(async () => {
  rig = await startRig('gate');
  rig.use();
  shop = await payingTenant(rig);
});
afterAll(() => rig.close());
beforeEach(() => {
  rig.use();
  rig.sent.length = 0;
});
// Whatever a case did: nobody outside was asked.
afterEach(() => {
  vi.unstubAllEnvs();
  expect(rig.sent).toEqual([]);
});

const input = (extra: Partial<PreparePaymentInput> = {}) => paymentInput(PURPOSE, extra);
const ask = (db: TenantDb, i: PreparePaymentInput) => inChange(db, (tx) => preparePayment(tx, i));
const prepare = async (db: TenantDb, i: PreparePaymentInput) => prepared(await ask(db, i));
/** The issues a call was refused with, as `path: code`. */
async function refusal(work: Promise<unknown>): Promise<string[]> {
  const error = await work.then(
    () => null,
    (e: unknown) => e,
  );
  if (!(error instanceof ValidationError)) throw error ?? new Error('nothing was refused');
  return error.issues.map(({ path, code }) => `${path}: ${code}`);
}
const paymentsOf = (t: { tenantId: string }) =>
  asMigrator<Record<string, unknown>>(
    t.tenantId,
    'select * from tenant.payments where tenant_id = $1::uuid order by created_at',
    [t.tenantId],
  );
const paymentOf = async (t: { tenantId: string }, id: string) =>
  (await paymentsOf(t)).find((row) => row.id === id) as Record<string, unknown>;
/** The code a payment was refused with; nothing was written then. */
async function code(t: { tenantId: string }, i: PreparePaymentInput = input()): Promise<string> {
  const before = [await paymentsOf(t), await startedOf(t)];
  const made = await ask(getTenantDb(t.tenantId), i);
  if (made.ok) throw new Error('nothing was refused');
  expect([await paymentsOf(t), await startedOf(t)]).toEqual(before);
  return made.code;
}
const startedOf = async (t: { tenantId: string }) =>
  (
    await asMigrator<{ payload: { paymentId: string } }>(
      t.tenantId,
      `select payload from tenant.outbox where tenant_id = $1::uuid and topic = 'payments.started'
       union all
       select payload from tenant.outbox_v2
        where tenant_id = $1::uuid and topic = 'payments.started'`,
      [t.tenantId],
    )
  ).map((row) => row.payload);
const hashOf = (payUrl: string) => createHash('sha256').update(tokenOf(payUrl)).digest('hex');
/** A promise and what ends it. */
function signal() {
  let done = () => {};
  const come = new Promise<void>((resolve) => {
    done = resolve;
  });
  return { come, done };
}

describe('purposes', () => {
  it('knows a purpose by its key, and refuses another one under it', () => {
    const p = { key: 'test.twice', ...nothing };
    expect(definePaymentPurpose(p)).toBe(p);
    expect(definePaymentPurpose(p)).toBe(p);
    expect(paymentPurpose('test.twice')).toBe(p);
    expect(paymentPurpose('test.none')).toBeUndefined();
    expect(() => definePaymentPurpose({ ...p })).toThrow('defined twice');
    expect(() => definePaymentPurpose({ ...p, key: 'Test key' })).toThrow('is no key');
  });
});

describe('amounts', () => {
  it('holds currencies of two digits, here and at Stripe, with the minimum the stand-in knows', () => {
    for (const [currency, least] of MINIMUM_MINOR) {
      expect(currencyDigits(currency)).toBe(2);
      // So an amount goes to Stripe and comes back as it is (`adapters/stripe-decimals.ts`).
      expect(toStripe(least, currency), currency).toBe(least);
      expect(fromStripe(least, currency, 'nearest'), currency).toBe(least);
    }
    const standin = Object.entries(MINIMUM_AMOUNT).map(([key, least]) => [
      key.toUpperCase(),
      least,
    ]);
    expect([...MINIMUM_MINOR]).toEqual(standin);
  });

  it('answers no sum that is not exact', () => {
    expect(sumOfLines([{ quantity: 3, unitMinor: 5 }])).toBe(15);
    const most = { quantity: 1, unitMinor: Number.MAX_SAFE_INTEGER };
    expect(sumOfLines([most])).toBe(Number.MAX_SAFE_INTEGER);
    expect(sumOfLines([most, { quantity: 1, unitMinor: 1 }])).toBeNull();
    expect(sumOfLines([{ quantity: 9999, unitMinor: Number.MAX_SAFE_INTEGER }])).toBeNull();
  });
});

describe('what is refused', () => {
  const line = { name: 'Chair', quantity: 1, unitMinor: 1000, kind: 'item' as const };
  const lines = (...extra: object[]) => ({ lines: extra.map((e) => ({ ...line, ...e })) as never });
  const at = (length: number) => `https://shop.example.test/${'u'.repeat(length - 26)}`;

  it.each<[string, string[], Partial<PreparePaymentInput>]>([
    ['a purpose nobody defined', ['purpose: unknown_purpose'], { purpose: 'test.none' }],
    ['no reference', ['referenceId: invalid'], { referenceId: '' }],
    ['a long reference', ['referenceId: invalid'], { referenceId: 'r'.repeat(101) }],
    ['a reference that is a text', ['referenceId: invalid'], { referenceId: 'two chairs' }],
    ['a reference that is a person', ['referenceId: invalid'], { referenceId: 'p@example.test' }],
    ['a reference with a line after it', ['referenceId: invalid'], { referenceId: 'order\n' }],
    ['a name no database holds', ['lines.0.name: invalid'], lines({ name: 'a\0b' })],
    ['half a character', ['lines.0.name: invalid'], lines({ name: 'a\ud800' })],
    ['a line of no kind', ['lines.1.kind: invalid'], lines({}, { kind: undefined })],
    ['a line of another kind', ['lines.0.kind: invalid'], lines({ kind: 'tip' })],
    ['a command that is no id', ['commandId: invalid_id'], { commandId: 'one' }],
    ['a command in capitals', ['commandId: invalid_id'], { commandId: newId().toUpperCase() }],
    ['no line', ['lines: required'], { lines: [] }],
    ['101 lines', ['lines: too_many'], { lines: Array.from({ length: 101 }, () => line) }],
    ['a line without a name', ['lines.1.name: invalid'], lines({}, { name: '' })],
    ['a long name', ['lines.0.name: invalid'], lines({ name: 'n'.repeat(251) })],
    ['quantity 0', ['lines.0.quantity: out_of_range'], lines({ quantity: 0 })],
    ['quantity 10000', ['lines.0.quantity: out_of_range'], lines({ quantity: 10_000 })],
    ['half a piece', ['lines.0.quantity: out_of_range'], lines({ quantity: 1.5 })],
    ['a negative price', ['lines.1.unitMinor: out_of_range'], lines({}, { unitMinor: -1 })],
    ['a broken price', ['lines.0.unitMinor: out_of_range'], lines({ unitMinor: 10.5 })],
    ['a price as text', ['lines.0.unitMinor: out_of_range'], lines({ unitMinor: '1000' })],
    [
      'a sum beyond whole numbers',
      ['lines: amount_too_large'],
      lines({ quantity: 9999, unitMinor: Number.MAX_SAFE_INTEGER }),
    ],
    ['one above the most', ['lines: amount_too_large'], lines({ unitMinor: MAXIMUM_MINOR + 1 })],
    ['one below the least', ['lines: amount_too_small'], lines({ unitMinor: 299 })],
    ['nothing to pay', ['lines: amount_too_small'], lines({ unitMinor: 0 })],
    ['another currency', ['currency: currency_not_supported'], { currency: 'JPY' }],
    ['a currency in small letters', ['currency: currency_not_supported'], { currency: 'sek' }],
    ['a long address of the payer', ['email: invalid'], { email: `${'e'.repeat(310)}@example.te` }],
    ['a path for an address', ['successUrl: invalid_address'], { successUrl: '/thanks' }],
    ['http', ['successUrl: invalid_address'], { successUrl: 'http://shop.example.test/' }],
    ['a script', ['cancelUrl: invalid_address'], { cancelUrl: 'javascript:alert(1)' }],
    ['a user name', ['cancelUrl: invalid_address'], { cancelUrl: 'https://a@shop.example.test/' }],
    [
      'a password',
      ['cancelUrl: invalid_address'],
      { cancelUrl: 'https://:secret@shop.example.test/' },
    ],
    [
      'a place for the provider to fill in',
      ['successUrl: invalid_address'],
      { successUrl: 'https://shop.example.test/{CHECKOUT_SESSION_ID}' },
    ],
    [
      'a wide brace that becomes a plain one in a host name',
      ['successUrl: invalid_address'],
      { successUrl: 'https://\uff5bshop\uff5d.example.test/' },
    ],
    ['a long address', ['successUrl: invalid_address'], { successUrl: at(2001) }],
    [
      'an address that is long in ASCII',
      ['cancelUrl: invalid_address'],
      { cancelUrl: `https://a.test/${'å'.repeat(500)}` },
    ],
    [
      'several faults at once',
      ['purpose: unknown_purpose', 'referenceId: invalid', 'lines: required'],
      { purpose: 'x', referenceId: '', lines: [] },
    ],
  ])('%s', async (_name, issues, extra) => {
    const before = (await paymentsOf(shop)).length;
    expect(await refusal(ask(shop.db, input(extra)))).toEqual(issues);
    expect(await paymentsOf(shop)).toHaveLength(before);
  });

  it('takes the limits themselves', async () => {
    const made = await prepare(
      shop.db,
      input({
        referenceId: `R${'9._:-'.repeat(19)}abcd`,
        email: `${'e'.repeat(307)}@example.test`,
        currency: 'EUR',
        lines: [
          { name: 'n'.repeat(250), quantity: 9999, unitMinor: 0, kind: 'item' },
          { name: 'x', quantity: 1, unitMinor: MAXIMUM_MINOR, kind: 'delivery' },
        ],
        successUrl: at(2000),
      }),
    );
    expect(paymentRow(await paymentOf(shop, made.paymentId))).toMatchObject({
      amountMinor: MAXIMUM_MINOR,
      currency: 'EUR',
    });
    await prepare(shop.db, input({ email: null, ...lines({ unitMinor: 300 }) }));
  });

  it('takes http for this machine in a local environment only', async () => {
    const hosts = ['localhost:3000', 'shop.localhost:3000', '127.0.0.1', '[::1]:80'];
    for (const host of hosts) {
      const local = input({ successUrl: `http://${host}/thanks`, cancelUrl: `http://${host}/` });
      await prepare(shop.db, local);
      vi.stubEnv('APP_ENV', 'staging');
      expect(await refusal(ask(shop.db, local))).toEqual([
        'successUrl: invalid_address',
        'cancelUrl: invalid_address',
      ]);
      vi.unstubAllEnvs();
    }
    for (const host of ['localhost.example.test', '127.0.0.1.example.test', 'notlocalhost']) {
      expect(await refusal(ask(shop.db, input({ successUrl: `http://${host}/` })))).toEqual([
        'successUrl: invalid_address',
      ]);
    }
  });

  it('a way back that is on no active address of the tenant, and one with a port', async () => {
    const asked: [string, string][] = [];
    setPaymentSeamsForTests({
      isActiveSiteAddress: async (tenantId, hostname) => {
        asked.push([tenantId, hostname]);
        return hostname === 'shop.example.test' || hostname === 'localhost';
      },
    });
    const other = 'https://other.example.test/';
    const both = ['successUrl: not_own_address', 'cancelUrl: not_own_address'];
    const count = (await paymentsOf(shop)).length;
    expect(await refusal(ask(shop.db, input({ successUrl: other, cancelUrl: other })))).toEqual(
      both,
    );
    expect(await refusal(ask(shop.db, input({ cancelUrl: other })))).toEqual([both[1]]);
    expect(asked).toEqual([
      [shop.tenantId, 'other.example.test'],
      [shop.tenantId, 'other.example.test'],
      [shop.tenantId, 'shop.example.test'],
      [shop.tenantId, 'other.example.test'],
    ]);
    const port = input({ successUrl: 'https://shop.example.test:8443/' });
    expect(await refusal(ask(shop.db, port))).toEqual([both[0]]);
    expect(await paymentsOf(shop)).toHaveLength(count);
    // The host as a browser reads it; a port that is the usual one is none.
    await prepare(shop.db, input({ successUrl: 'https://SHOP.example.test:443/a' }));
    // A name of this machine may have a port, and is asked about all the same.
    asked.length = 0;
    await prepare(shop.db, input({ successUrl: 'http://localhost:3000/' }));
    expect(asked[0]).toEqual([shop.tenantId, 'localhost']);
    const loopback = input({ successUrl: 'http://127.0.0.1:3000/' });
    expect(await refusal(ask(shop.db, loopback))).toEqual([both[0]]);
  });

  it('every address, with the seam as it is shipped', async () => {
    setPaymentSeamsForTests(null);
    for (const successUrl of [
      'https://shop.example.test/',
      `${await tenantOrigin(shop.tenantId)}/`,
      'http://localhost:3000/',
    ]) {
      expect(await refusal(ask(shop.db, input({ successUrl })))).toEqual([
        'successUrl: not_own_address',
        'cancelUrl: not_own_address',
      ]);
    }
  });
});

// Each kind of "off" is in site-address.test.ts; here the whole way, inside the caller's change.
describe('the way back, with the seam as it is shipped', () => {
  afterAll(removeSiteNames);

  it("a site of the tenant that is online; not one that is paused, nor another tenant's", async () => {
    const [t, other] = [await payingTenant(rig), await payingTenant(rig)];
    rig.sent.length = 0;
    const siteOf = async ({ tenantId }: PayingTenant) => {
      await setFeatures(tenantId, { 'sites.core': true });
      const at = { tenantId, target: 'tenant' as const };
      const { siteId } = await makeSite(at);
      const label = `s${newId().replaceAll('-', '').slice(-12)}`;
      return { at, siteId, host: await nameSite(tenantId, siteId, `${label}.pp.example.test`) };
    };
    const [online, paused, theirs] = [await siteOf(t), await siteOf(t), await siteOf(other)];
    await setStatus(paused.at, paused.siteId, 'paused');
    setPaymentSeamsForTests(null);
    const back = (host: string, extra = {}) =>
      input({ successUrl: `https://${host}/thanks`, cancelUrl: `https://${host}/`, ...extra });

    await prepare(t.db, back(online.host));
    await prepare(other.db, back(theirs.host));
    expect(await paymentsOf(t)).toHaveLength(1);
    const both = ['successUrl: not_own_address', 'cancelUrl: not_own_address'];
    for (const host of [paused.host, theirs.host]) {
      expect(await refusal(ask(t.db, back(host))), host).toEqual(both);
    }
    // One of the two is enough, and so is a port.
    const mixed = back(online.host, { cancelUrl: `https://${theirs.host}/` });
    expect(await refusal(ask(t.db, mixed))).toEqual([both[1]]);
    expect(await refusal(ask(t.db, back(`${online.host}:8443`)))).toEqual(both);
    expect(await paymentsOf(t)).toHaveLength(1);
  });

  // A pool has 10 connections: with one more for the question, 10 orders that begin together would
  // hold all of them and wait for each other until every one of them ran out of time.
  it('many orders at once, more than the pool has connections, with nothing kept of the site', async () => {
    const at = async (limits: Record<string, number>) => {
      const t = await payingTenant(rig);
      await setFeatures(t.tenantId, { 'sites.core': true });
      await platformSql(
        'update platform.tenant_overrides set limits = $2::jsonb where tenant_id = $1::uuid',
        [t.tenantId, JSON.stringify(limits)],
      );
      const { siteId } = await makeSite({ tenantId: t.tenantId, target: 'tenant' });
      const label = `s${newId().replaceAll('-', '').slice(-12)}`;
      const host = await nameSite(t.tenantId, siteId, `${label}.pp.example.test`);
      const back = { successUrl: `https://${host}/thanks`, cancelUrl: `https://${host}/` };
      return { t, order: () => prepare(t.db, input(back)) };
    };
    const [busy, capped] = [
      await at({ 'limits.enforce': 0 }),
      // One transaction of the tenant at a time: the question runs under the caller's place.
      await at({ 'limits.enforce': 1, 'db.concurrent': 1 }),
    ];
    rig.sent.length = 0;
    setPaymentSeamsForTests(null);
    await Promise.all(Array.from({ length: 20 }, () => busy.order()));
    expect(await paymentsOf(busy.t)).toHaveLength(20);
    await capped.order();
    await Promise.all([capped.order(), capped.order()]);
    expect(await paymentsOf(capped.t)).toHaveLength(3);
  });
});

describe('no payment starts, with a code for a sentence and nothing written', () => {
  it('account_not_ready: no feature, no account, or one that is not ready', async () => {
    const { tenantId } = await createTestTenant();
    expect(await code({ tenantId })).toBe('account_not_ready');
    await setPayments(tenantId, true);
    expect(await code({ tenantId })).toBe('account_not_ready');
    const accountId = await giveAccount(rig, tenantId);
    rig.sent.length = 0;
    await prepare(getTenantDb(tenantId), input());
    await setPayments(tenantId, false);
    expect(await code({ tenantId })).toBe('account_not_ready');
    await setPayments(tenantId, true);
    const api = platformApi();
    for (const state of ['open', 'limited', 'closed'] as const) {
      const row = await api.payment_account_get(tenantId);
      if (!row) throw new Error('no account');
      expect(await api.payment_account_set(tenantId, accountId, state, row.askedAt)).toBe(true);
      expect(await code({ tenantId }), state).toBe('account_not_ready');
    }
  });

  it('tenant_restricted: restricted or shut for not paying the platform', async () => {
    const t = await payingTenant(rig);
    rig.sent.length = 0;
    for (const stage of ['restricted', 'shut'] as const) {
      await setStage(t.tenantId, stage);
      expect(await code(t), stage).toBe('tenant_restricted');
    }
    await setStage(t.tenantId, 'ok');
    await prepare(t.db, input());
  });

  it('pay_key_missing: no key, or one that is too short', async () => {
    for (const value of ['', '   ', 'k'.repeat(31), `  ${'k'.repeat(31)}  `]) {
      vi.stubEnv('SITES_SIGNING_KEY', value);
      expect(await code(shop), `"${value}"`).toBe('pay_key_missing');
    }
    vi.stubEnv('SITES_SIGNING_KEY', undefined);
    expect(await code(shop)).toBe('pay_key_missing');
    vi.stubEnv('SITES_SIGNING_KEY', ` ${'k'.repeat(32)}\n`);
    await prepare(shop.db, input());
  });

  it('in this order: the input, the command, the key, the stage, the account, the addresses', async () => {
    const t = await payingTenant(rig);
    rig.sent.length = 0;
    const known = input();
    await prepare(t.db, known);
    // Everything is wrong at once, and is put right one after the other.
    await setPayments(t.tenantId, false);
    await setStage(t.tenantId, 'restricted');
    vi.stubEnv('SITES_SIGNING_KEY', '');
    const successUrl = 'https://other.example.test/';
    const bad = { ...known, referenceId: 'a b', currency: 'NOK', successUrl };
    expect(await refusal(ask(t.db, bad))).toEqual(['referenceId: invalid']);
    const used = { ...known, currency: 'NOK', successUrl };
    expect(await refusal(ask(t.db, used))).toEqual(['commandId: key_reused']);
    const fresh = input({ successUrl });
    expect(await code(t, fresh)).toBe('pay_key_missing');
    vi.unstubAllEnvs();
    expect(await code(t, fresh)).toBe('tenant_restricted');
    await setStage(t.tenantId, 'ok');
    expect(await code(t, fresh)).toBe('account_not_ready');
    await setPayments(t.tenantId, true);
    expect(await refusal(ask(t.db, fresh))).toEqual(['successUrl: not_own_address']);
    await prepare(t.db, { ...fresh, successUrl: known.successUrl });
  });
});

describe('a new payment', () => {
  it('is a row and an event, and an address on the client app for an hour', async () => {
    const i = input({ successUrl: 'https://shop.example.test/tack/åäö' });
    const { paymentId, payUrl } = await prepare(shop.db, i);
    const token = tokenOf(payUrl);
    expect(payUrl).toBe(`${await tenantOrigin(shop.tenantId)}/api/pay/${token}`);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const row = await paymentOf(shop, paymentId);
    expect(row).toMatchObject({
      command_id: i.commandId,
      lines: i.lines,
      email: i.email,
      automatic_tax: false,
      // In the form a header can carry.
      success_url: 'https://shop.example.test/tack/%C3%A5%C3%A4%C3%B6',
      cancel_url: i.cancelUrl,
      session_id: null,
      alarm_code: null,
    });
    expect(paymentRow(row)).toEqual({
      id: paymentId,
      purpose: PURPOSE,
      referenceId: i.referenceId,
      amountMinor: 24_950,
      currency: 'SEK',
      state: 'started',
      dispute: null,
      receivedMinor: 0,
      receivedCurrency: null,
      refundedMinor: 0,
      accountId: shop.accountId,
      createdAt: expect.any(Date),
      paidAt: null,
    });
    const lives = (row.pay_until as Date).getTime() - (row.created_at as Date).getTime();
    expect(lives).toBe(3_600_000);
    expect(row.pay_token_hash).toBe(hashOf(payUrl));
    expect((await startedOf(shop)).filter((e) => e.paymentId === paymentId)).toEqual([
      { paymentId, purpose: PURPOSE, referenceId: i.referenceId },
    ]);
  });

  it('goes with the change of the caller', async () => {
    const before = [await paymentsOf(shop), await startedOf(shop)];
    const work = inChange(shop.db, async (tx) => {
      prepared(await preparePayment(tx, input()));
      throw new Error('the order was refused');
    });
    await expect(work).rejects.toThrow('the order was refused');
    expect([await paymentsOf(shop), await startedOf(shop)]).toEqual(before);
  });

  it('leaves no token in clear in any table', async () => {
    const i = input();
    const token = tokenOf((await prepare(shop.db, i)).payUrl);
    await prepare(shop.db, i);
    const tables = ['payments', 'audit_log', 'audit_log_v2', 'outbox', 'outbox_v2'];
    let rows = 0;
    for (const table of tables) {
      const found = await asMigrator<{ text: string }>(
        shop.tenantId,
        `select to_jsonb(t)::text as text from tenant.${table} t where tenant_id = $1::uuid`,
        [shop.tenantId],
      );
      rows += found.length;
      for (const { text } of found) expect(text).not.toContain(token);
    }
    expect(rows).toBeGreaterThan(4);
  });
});

describe('the token', () => {
  const key = () => payKey() as Buffer;

  it('is the HMAC of the tenant and the payment under a key of its own label', async () => {
    const { paymentId, payUrl } = await prepare(shop.db, input());
    const derived = (label: string) =>
      createHmac('sha256', Buffer.from(hkdfSync('sha256', PLANTED_SITES_KEY, '', label, 32)))
        .update(JSON.stringify([shop.tenantId, paymentId]))
        .digest('base64url');
    expect(tokenOf(payUrl)).toBe(derived('erp.site_pay/v1'));
    expect(tokenOf(payUrl)).not.toBe(derived('erp.site_ticket/v1'));
  });

  it('is another one for another payment, another tenant and another key', () => {
    const [a, b, one, two] = [newId(), newId(), newId(), newId()];
    const tokens = [
      payToken(key(), a, one),
      payToken(key(), a, two),
      payToken(key(), b, one),
      payToken(key(), one, a),
    ];
    vi.stubEnv('SITES_SIGNING_KEY', `${PLANTED_SITES_KEY}x`);
    tokens.push(payToken(key(), a, one));
    expect(new Set(tokens).size).toBe(5);
    vi.unstubAllEnvs();
    expect(payToken(key(), a, one)).toBe(tokens[0]);
    expect(payToken(key(), a.toUpperCase(), one)).toBe(tokens[0]);
  });
});

describe('the same command again', () => {
  it('answers the same payment with the same address, and what was agreed stays', async () => {
    const i = input();
    const first = await prepare(shop.db, i);
    const second = await prepare(shop.db, { ...i, email: null, successUrl: 'https://b.test/' });
    expect(second).toEqual(first);
    expect(await paymentOf(shop, first.paymentId)).toMatchObject({
      email: i.email,
      success_url: i.successUrl,
      pay_token_hash: hashOf(first.payUrl),
    });
    expect((await startedOf(shop)).filter((e) => e.paymentId === first.paymentId)).toHaveLength(1);
    // Within one change too.
    const twice = await inChange(shop.db, async (tx) => [
      await preparePayment(tx, i),
      await preparePayment(tx, i),
    ]);
    expect(twice).toEqual([first, first]);
  });

  it('refuses the command for something else', async () => {
    const i = input();
    const first = await prepare(shop.db, i);
    for (const other of [
      { purpose: 'test.other' },
      { referenceId: 'another' },
      { currency: 'NOK' },
      { lines: [{ name: 'Chair', quantity: 1, unitMinor: 1000, kind: 'item' as const }] },
    ]) {
      expect(await refusal(ask(shop.db, { ...i, ...other }))).toEqual(['commandId: key_reused']);
    }
    expect(await prepare(shop.db, i)).toEqual(first);
  });

  it('answers whatever became of the tenant: feature off, account closed, shut, addresses gone', async () => {
    const t = await payingTenant(rig);
    rig.sent.length = 0;
    const i = input();
    const first = await prepare(t.db, i);
    await setPayments(t.tenantId, false);
    expect(await prepare(t.db, i)).toEqual(first);
    const api = platformApi();
    const row = await api.payment_account_get(t.tenantId);
    await api.payment_account_set(t.tenantId, t.accountId, 'closed', row?.askedAt as Date);
    expect(await prepare(t.db, i)).toEqual(first);
    await setStage(t.tenantId, 'shut');
    setPaymentSeamsForTests(null);
    // Twice, from two connections.
    expect(await Promise.all([prepare(t.db, i), prepare(t.db, i)])).toEqual([first, first]);
    // Also when the payment is over.
    await asMigrator(
      t.tenantId,
      `update tenant.payments set pay_until = now() - interval '1 day', expired_at = now(),
              state = 'expired' where tenant_id = $1::uuid`,
      [t.tenantId],
    );
    expect(await prepare(t.db, i)).toEqual(first);
    expect(await code(t)).toBe('tenant_restricted');
  });

  it('gives no address that would be a 404: the key was changed, or is gone', async () => {
    const i = input();
    const first = await prepare(shop.db, i);
    vi.stubEnv('SITES_SIGNING_KEY', `${PLANTED_SITES_KEY}-changed`);
    expect(await code(shop, i)).toBe('pay_key_missing');
    vi.stubEnv('SITES_SIGNING_KEY', '');
    expect(await code(shop, i)).toBe('pay_key_missing');
    vi.unstubAllEnvs();
    expect(await prepare(shop.db, i)).toEqual(first);
  });

  it('is another payment in another tenant', async () => {
    const t = await payingTenant(rig);
    rig.sent.length = 0;
    const i = input();
    const here = await prepare(shop.db, i);
    const there = await prepare(t.db, i);
    expect(there.paymentId).not.toBe(here.paymentId);
    expect(tokenOf(there.payUrl)).not.toBe(tokenOf(here.payUrl));
    expect(await paymentsOf(t)).toHaveLength(1);
  });
});

/** Resolves when a session of the tenant database waits for one that `pid` holds up. */
async function heldUpBy(pid: number): Promise<void> {
  await withConn('migrator', 'tenant', async (c) => {
    for (let n = 0; n < 400; n += 1) {
      const [row] = await c.query(
        `select count(*)::int as n from pg_stat_activity a
          where $1::int = any(pg_blocking_pids(a.pid))`,
        [pid],
      );
      if (Number(row?.n) > 0) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error('nobody waits');
  });
}
const pidOf = async (tx: TenantWriteTx) =>
  Number((await tx.query('select pg_backend_pid() as pid'))[0]?.pid);

describe('two connections', () => {
  it.each(['commits', 'is rolled back'])(
    'the same new command at once is one payment when the first %s',
    async (end) => {
      const i = input();
      const started = signal();
      let pid = 0;
      const one = inChange(shop.db, async (tx) => {
        pid = await pidOf(tx);
        const made = await preparePayment(tx, i);
        started.done();
        await heldUpBy(pid);
        if (end !== 'commits') throw new Error('changed its mind');
        return made;
      }).catch((error: Error) => error);
      await started.come;
      const second = await prepare(shop.db, i);
      const first = await one;
      const rows = (await paymentsOf(shop)).filter((row) => row.command_id === i.commandId);
      expect(rows.map((row) => row.id)).toEqual([second.paymentId]);
      expect(rows[0]?.pay_token_hash).toBe(hashOf(second.payUrl));
      if (end === 'commits') expect(first).toEqual(second);
      else expect(first).toMatchObject({ message: 'changed its mind' });
      expect((await startedOf(shop)).filter((e) => e.paymentId === second.paymentId)).toHaveLength(
        1,
      );
    },
  );

  it('one holds the payment and wants the order, the other the other way round: both finish', async () => {
    const i = input();
    const first = await prepare(shop.db, i);
    const { paymentId } = first;
    // A row of the caller, as its order would be.
    const order = newId();
    await inChange(shop.db, (tx) =>
      tx.query(
        `insert into tenant.inbox_channels (tenant_id, id, kind, name, external_id)
         values ($1::uuid, $2::uuid, 'test', 'an order', $3)`,
        [tx.tenantId, order, order],
      ),
    );
    const lockOrder = (tx: TenantWriteTx) =>
      tx.query(
        `select id from tenant.inbox_channels
          where tenant_id = $1::uuid and id = $2::uuid for update`,
        [tx.tenantId, order],
      );
    const paymentHeld = signal();
    const orderHeld = signal();
    let caller = 0;
    const event = inChange(shop.db, async (tx) => {
      await lockPayment(tx, paymentId);
      paymentHeld.done();
      await orderHeld.come;
      return lockOrder(tx);
    });
    const again = inChange(shop.db, async (tx) => {
      caller = await pidOf(tx);
      await lockOrder(tx);
      orderHeld.done();
      await paymentHeld.come;
      await heldUpBy(caller);
      return preparePayment(tx, i);
    });
    const [locked, made] = await Promise.all([event, again]);
    expect(locked).toHaveLength(1);
    expect(made).toEqual(first);
  });
});

describe('forgetPayer', () => {
  it('empties the e-mail address of the payments of one reference, and nothing else', async () => {
    const t = await payingTenant(rig);
    rig.sent.length = 0;
    const i = input();
    // Two tries of one order, another order, another purpose, and the same order of another tenant.
    const mine = [await prepare(t.db, i), await prepare(t.db, { ...i, commandId: newId() })];
    const others = [
      await prepare(t.db, input()),
      await prepare(t.db, input({ referenceId: i.referenceId, purpose: 'test.other' })),
    ];
    const there = await prepare(shop.db, { ...i, commandId: newId() });
    const before = await paymentsOf(t);
    const of = { purpose: PURPOSE, referenceId: i.referenceId };
    await inChange(t.db, (tx) => forgetPayer(tx, of));
    const kept = others.map((p) => p.paymentId);
    expect(await paymentsOf(t)).toEqual(
      before.map((row) =>
        kept.includes(row.id as string)
          ? row
          : { ...row, email: null, updated_at: expect.any(Date) },
      ),
    );
    for (const p of mine) expect((await paymentOf(t, p.paymentId)).email).toBeNull();
    expect((await paymentOf(shop, there.paymentId)).email).toBe(i.email);
    // Again, and for nothing: no harm.
    await inChange(t.db, (tx) => forgetPayer(tx, of));
    await inChange(t.db, (tx) => forgetPayer(tx, { ...of, referenceId: 'none' }));
  });
});

describe('the seams', () => {
  it('are filled by a test only, and those left out stay as they are shipped', async () => {
    vi.stubEnv('APP_ENV', 'development');
    expect(() => setPaymentSeamsForTests(testSeams)).toThrow('only with APP_ENV=test');
    vi.unstubAllEnvs();
    setPaymentSeamsForTests({ countStranger: testSeams.countStranger });
    expect(await refusal(ask(shop.db, input()))).toHaveLength(2);
  });
});

describe('the imports of prepare.ts', () => {
  const src = fileURLToPath(new URL('../../src/', import.meta.url));
  /** What a file loads when it runs; `import type` loads nothing. */
  const loaded = (file: string): string[] =>
    [
      ...readFileSync(file, 'utf8').matchAll(
        /^\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?'([^']+)'|\bimport\(\s*'([^']+)'/gm,
      ),
    ].map((m) => (m[1] ?? m[2]) as string);
  function walk(entry: string) {
    const files = new Set<string>();
    const packages = new Set<string>();
    const todo = [`${src}${entry}`];
    for (let file = todo.pop(); file !== undefined; file = todo.pop()) {
      if (files.has(file)) continue;
      expect(existsSync(file), file).toBe(true);
      files.add(file);
      for (const name of loaded(file)) {
        if (name.startsWith('.')) todo.push(fileURLToPath(new URL(name, `file://${file}`)));
        else packages.add(name);
      }
    }
    return { files: [...files].map((file) => relative(src, file)), packages: [...packages] };
  }

  it('never reach the provider or its SDK', () => {
    const { files, packages } = walk('tenant-payments/prepare.ts');
    expect(files).toContain('tenant-payments/amounts.ts');
    expect(files).toContain('domain.ts');
    expect(files).toContain('tenant-payments/pay-token.ts');
    expect(files).toContain('tenant-payments/seams.ts');
    expect(
      files.filter((file) => /^(tenant-payments\/provider|billing|auth)\//.test(file)),
    ).toEqual([]);
    expect(packages).toContain('@erp/db');
    expect(packages).not.toContain('stripe');
    // The walk does see the provider where it is used.
    const opening = walk('tenant-payments/open.ts');
    expect(opening.files).toContain('tenant-payments/provider/stripe.ts');
    expect(opening.packages).toContain('stripe');
  });
});
