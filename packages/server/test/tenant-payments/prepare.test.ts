// Starting a payment (step TWS9S04; autobuild/SPEC.md Q45.904): what `preparePayment` refuses, that
// it lives and dies with the caller's change, that one command makes one payment whoever repeats
// it, and that nobody outside is asked.
import { createHash } from 'node:crypto';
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
import { createTestTenant, withConn } from '@erp/db/testing';
import { currencyDigits } from '@erp/money';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MINIMUM_AMOUNT } from '../../../../tools/stripe-mock/connect.mjs';
import { tenantOrigin } from '../../src/domain.ts';
import { MAXIMUM_MINOR, MINIMUM_MINOR, sumOfLines } from '../../src/tenant-payments/amounts.ts';
import { preparePayment } from '../../src/tenant-payments/prepare.ts';
import { definePaymentPurpose, paymentPurpose } from '../../src/tenant-payments/purposes.ts';
import { lockPayment, paymentRow } from '../../src/tenant-payments/rows.ts';
import type { PreparePaymentInput } from '../../src/tenant-payments/types.ts';
import { inChange } from '../inbox/support.ts';
import { asMigrator } from '../schedule/support.ts';
import {
  giveAccount,
  type PayingTenant,
  type PaymentsRig,
  payingTenant,
  paymentInput,
  setPayments,
  startRig,
  tokenOf,
} from './support.ts';

const PURPOSE = 'test.prepare';
const nothing = { paid: async () => {}, expired: async () => {}, refunded: async () => {} };
definePaymentPurpose({ key: PURPOSE, ...nothing });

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
const prepare = (db: TenantDb, i: PreparePaymentInput) =>
  inChange(db, (tx) => preparePayment(tx, i));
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
const hashesOf = async (t: { tenantId: string }, paymentId: string) =>
  (
    await asMigrator<{ token_hash: string }>(
      t.tenantId,
      `select token_hash from tenant.payment_tokens
        where tenant_id = $1::uuid and payment_id = $2::uuid order by created_at`,
      [t.tenantId, paymentId],
    )
  ).map((row) => row.token_hash);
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
  it('holds currencies of two digits, with the minimum the stand-in knows', () => {
    for (const currency of MINIMUM_MINOR.keys()) expect(currencyDigits(currency)).toBe(2);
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
  const line = { name: 'Chair', quantity: 1, unitMinor: 1000 };
  const lines = (...extra: object[]) => ({ lines: extra.map((e) => ({ ...line, ...e })) as never });
  const at = (length: number) => `https://a.test/${'u'.repeat(length - 15)}`;

  it.each<[string, string[], Partial<PreparePaymentInput>]>([
    ['a purpose nobody defined', ['purpose: unknown_purpose'], { purpose: 'test.none' }],
    ['no reference', ['referenceId: invalid'], { referenceId: '' }],
    ['a long reference', ['referenceId: invalid'], { referenceId: 'r'.repeat(201) }],
    ['a text no database holds', ['referenceId: invalid'], { referenceId: 'a\0b' }],
    ['half a character', ['referenceId: invalid'], { referenceId: 'a\ud800' }],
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
    expect(await refusal(prepare(shop.db, input(extra)))).toEqual(issues);
    expect(await paymentsOf(shop)).toHaveLength(before);
  });

  it('takes the limits themselves', async () => {
    const made = await prepare(
      shop.db,
      input({
        referenceId: 'r'.repeat(200),
        email: `${'e'.repeat(307)}@example.test`,
        currency: 'EUR',
        lines: [
          { name: 'n'.repeat(250), quantity: 9999, unitMinor: 0 },
          { name: 'x', quantity: 1, unitMinor: MAXIMUM_MINOR },
        ],
        successUrl: at(2000),
      }),
    );
    expect(paymentRow(await paymentOf(shop, made.paymentId))).toMatchObject({
      amountMinor: MAXIMUM_MINOR,
      currency: 'EUR',
    });
    const least = input({ email: null, lines: [{ name: 'x', quantity: 1, unitMinor: 300 }] });
    await prepare(shop.db, least);
  });

  it('takes http for this machine in a local environment only', async () => {
    const hosts = ['localhost:3000', 'shop.localhost:3000', '127.0.0.1', '[::1]:80'];
    for (const host of hosts) {
      const local = input({ successUrl: `http://${host}/thanks`, cancelUrl: `http://${host}/` });
      await prepare(shop.db, local);
      vi.stubEnv('APP_ENV', 'staging');
      expect(await refusal(prepare(shop.db, local))).toEqual([
        'successUrl: invalid_address',
        'cancelUrl: invalid_address',
      ]);
      vi.unstubAllEnvs();
    }
    for (const host of ['localhost.example.test', '127.0.0.1.example.test', 'notlocalhost']) {
      expect(await refusal(prepare(shop.db, input({ successUrl: `http://${host}/` })))).toEqual([
        'successUrl: invalid_address',
      ]);
    }
  });

  it('a tenant without the feature, without an account, or with one that is not ready', async () => {
    const { tenantId } = await createTestTenant();
    const own = getTenantDb(tenantId);
    const refusedWith = async (code: string) => {
      expect(await refusal(prepare(own, input()))).toEqual([`payment: ${code}`]);
      expect(await paymentsOf({ tenantId })).toEqual([]);
      expect(await startedOf({ tenantId })).toEqual([]);
    };
    await refusedWith('payments_off');
    await setPayments(tenantId, true);
    await refusedWith('payments_not_ready');
    const accountId = await giveAccount(rig, tenantId);
    rig.sent.length = 0;
    const api = platformApi();
    for (const state of ['open', 'limited', 'closed'] as const) {
      const row = await api.payment_account_get(tenantId);
      if (!row) throw new Error('no account');
      expect(await api.payment_account_set(tenantId, accountId, state, row.askedAt)).toBe(true);
      await refusedWith('payments_not_ready');
    }
    await setPayments(tenantId, false);
    await refusedWith('payments_off');
  });
});

describe('a new payment', () => {
  it('is a row, a token and an event, and an address on the client app', async () => {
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
      refundedMinor: 0,
      accountId: shop.accountId,
      createdAt: expect.any(Date),
      paidAt: null,
    });
    const hours = (name: string) =>
      ((row[name] as Date).getTime() - (row.created_at as Date).getTime()) / 3_600_000;
    expect([hours('opens_until'), hours('expires_at')]).toEqual([22, 23]);
    expect(await hashesOf(shop, paymentId)).toEqual([hashOf(payUrl)]);
    expect((await startedOf(shop)).filter((e) => e.paymentId === paymentId)).toEqual([
      { paymentId, purpose: PURPOSE, referenceId: i.referenceId },
    ]);
  });

  it('goes with the change of the caller', async () => {
    const before = [await paymentsOf(shop), await startedOf(shop)];
    let payUrl = '';
    const work = inChange(shop.db, async (tx) => {
      ({ payUrl } = await preparePayment(tx, input()));
      throw new Error('the order was refused');
    });
    await expect(work).rejects.toThrow('the order was refused');
    expect([await paymentsOf(shop), await startedOf(shop)]).toEqual(before);
    const [found] = await asMigrator<{ n: number }>(
      shop.tenantId,
      `select count(*)::int as n from tenant.payment_tokens
        where tenant_id = $1::uuid and token_hash = $2`,
      [shop.tenantId, hashOf(payUrl)],
    );
    expect(found?.n).toBe(0);
  });

  it('leaves no token in clear in any table', async () => {
    const i = input();
    const first = tokenOf((await prepare(shop.db, i)).payUrl);
    const second = tokenOf((await prepare(shop.db, i)).payUrl);
    const tables = [
      'payments',
      'payment_tokens',
      'audit_log',
      'audit_log_v2',
      'outbox',
      'outbox_v2',
    ];
    let rows = 0;
    for (const table of tables) {
      const found = await asMigrator<{ text: string }>(
        shop.tenantId,
        `select to_jsonb(t)::text as text from tenant.${table} t where tenant_id = $1::uuid`,
        [shop.tenantId],
      );
      rows += found.length;
      for (const { text } of found) {
        expect(text).not.toContain(first);
        expect(text).not.toContain(second);
      }
    }
    expect(rows).toBeGreaterThan(4);
  });
});

describe('the same command again', () => {
  it('answers the same payment with another address, and both work', async () => {
    const i = input();
    const first = await prepare(shop.db, i);
    const second = await prepare(shop.db, { ...i, email: null, successUrl: 'https://b.test/' });
    expect(second.paymentId).toBe(first.paymentId);
    expect(second.payUrl).not.toBe(first.payUrl);
    expect(await hashesOf(shop, first.paymentId)).toEqual([
      hashOf(first.payUrl),
      hashOf(second.payUrl),
    ]);
    // What was agreed the first time stays.
    expect(await paymentOf(shop, first.paymentId)).toMatchObject({
      email: i.email,
      success_url: i.successUrl,
    });
    expect((await startedOf(shop)).filter((e) => e.paymentId === first.paymentId)).toHaveLength(1);
  });

  it('refuses the command for something else', async () => {
    definePaymentPurpose({ key: 'test.other', ...nothing });
    const i = input();
    const { paymentId } = await prepare(shop.db, i);
    for (const other of [
      { purpose: 'test.other' },
      { referenceId: 'another' },
      { currency: 'NOK' },
      { lines: [{ name: 'Chair', quantity: 1, unitMinor: 1000 }] },
    ]) {
      expect(await refusal(prepare(shop.db, { ...i, ...other }))).toEqual([
        'commandId: key_reused',
      ]);
    }
    expect(await hashesOf(shop, paymentId)).toHaveLength(1);
  });

  it('keeps the ten newest addresses, also within one change', async () => {
    const i = input();
    const made: string[] = [];
    for (let n = 0; n < 7; n += 1) made.push((await prepare(shop.db, i)).payUrl);
    const { paymentId } = await inChange(shop.db, async (tx) => {
      for (let n = 0; n < 4; n += 1) made.push((await preparePayment(tx, i)).payUrl);
      const last = await preparePayment(tx, i);
      made.push(last.payUrl);
      return last;
    });
    expect(made).toHaveLength(12);
    expect(await hashesOf(shop, paymentId)).toEqual(made.slice(2).map(hashOf));
  });

  it('works after the feature was switched off, where a new command is refused', async () => {
    const t = await payingTenant(rig);
    rig.sent.length = 0;
    const i = input();
    const first = await prepare(t.db, i);
    await setPayments(t.tenantId, false);
    expect((await prepare(t.db, i)).paymentId).toBe(first.paymentId);
    expect(await refusal(prepare(t.db, input()))).toEqual(['payment: payments_off']);
  });

  it('is another payment in another tenant', async () => {
    const t = await payingTenant(rig);
    rig.sent.length = 0;
    const i = input();
    const here = await prepare(shop.db, i);
    const there = await prepare(t.db, i);
    expect(there.paymentId).not.toBe(here.paymentId);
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
      const prepared = signal();
      let pid = 0;
      const one = inChange(shop.db, async (tx) => {
        pid = await pidOf(tx);
        const made = await preparePayment(tx, i);
        prepared.done();
        await heldUpBy(pid);
        if (end !== 'commits') throw new Error('changed its mind');
        return made;
      }).catch((error: Error) => error);
      await prepared.come;
      const second = await prepare(shop.db, i);
      const first = await one;
      const rows = (await paymentsOf(shop)).filter((row) => row.command_id === i.commandId);
      expect(rows.map((row) => row.id)).toEqual([second.paymentId]);
      const hashes = [hashOf(second.payUrl)];
      if (end === 'commits') {
        const made = first as Awaited<ReturnType<typeof preparePayment>>;
        expect(made.paymentId).toBe(second.paymentId);
        hashes.push(hashOf(made.payUrl));
      } else {
        expect(first).toMatchObject({ message: 'changed its mind' });
      }
      expect((await hashesOf(shop, second.paymentId)).sort()).toEqual(hashes.sort());
      expect((await startedOf(shop)).filter((e) => e.paymentId === second.paymentId)).toHaveLength(
        1,
      );
    },
  );

  it('neither waits for the other to remove the oldest addresses', async () => {
    const i = input();
    for (let n = 0; n < 10; n += 1) await prepare(shop.db, i);
    const { paymentId } = await inChange(shop.db, async (tx) => {
      await preparePayment(tx, i);
      // Inside the first change, which has removed one and not committed.
      return prepare(shop.db, i);
    });
    expect(await hashesOf(shop, paymentId)).toHaveLength(11);
    await prepare(shop.db, i);
    expect(await hashesOf(shop, paymentId)).toHaveLength(10);
  });

  it('one holds the payment and wants the order, the other the other way round: both finish', async () => {
    const i = input();
    const { paymentId } = await prepare(shop.db, i);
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
    expect(made.paymentId).toBe(paymentId);
    expect(await hashesOf(shop, paymentId)).toContain(hashOf(made.payUrl));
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
    expect(files.filter((file) => /^(tenant-payments\/provider|billing)\//.test(file))).toEqual([]);
    expect(packages).toContain('@erp/db');
    expect(packages).not.toContain('stripe');
    // The walk does see the provider where it is used.
    const opening = walk('tenant-payments/open.ts');
    expect(opening.files).toContain('tenant-payments/provider/stripe.ts');
    expect(opening.packages).toContain('stripe');
  });
});
