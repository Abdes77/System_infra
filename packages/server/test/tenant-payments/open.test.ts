// Opening a pay address (steps TWS9S04 and TWS9S12; autobuild/SPEC.md Q45.904, Q45.908, Q45.909)
// through the whole client app, with the stand-in for Stripe behind the gate for outgoing calls:
// where each state of a payment leads, that one payment gets one page however often, at once or
// interrupted it is opened, that an address works on its own tenant's host only, that strangers are
// counted, and that the token reaches no log and no report.
import { spawn } from 'node:child_process';
import { createHmac, hkdfSync } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspect } from 'node:util';
import {
  DatabaseMismatchError,
  platformApi,
  registerPreCommitCheck,
  setTransactionLimitMs,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { strangerKey } from '../../src/routes/payments-pay.ts';
import en from '../../src/tenant-payments/locales/en.json' with { type: 'json' };
import { openPayment } from '../../src/tenant-payments/open.ts';
import { preparePayment } from '../../src/tenant-payments/prepare.ts';
import {
  type PaymentProvider,
  setPaymentProviderForTests,
} from '../../src/tenant-payments/provider/index.ts';
import { definePaymentPurpose } from '../../src/tenant-payments/purposes.ts';
import { type CountStranger, setPaymentSeamsForTests } from '../../src/tenant-payments/seams.ts';
import type { PreparePaymentInput } from '../../src/tenant-payments/types.ts';
import { testApp } from '../../src/testing.ts';
import { inChange } from '../inbox/support.ts';
import { asMigrator } from '../schedule/support.ts';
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
  withoutIds,
} from './support.ts';

const PURPOSE = 'test.open';
definePaymentPurpose({
  key: PURPOSE,
  ...{ paid: async () => {}, waiting: async () => {}, expired: async () => {} },
  ...{ refunded: async () => {}, disputed: async () => {}, differs: async () => {} },
});
const CANCEL = 'https://shop.example.test/basket';
const root = fileURLToPath(new URL('../../../..', import.meta.url));
const childFile = fileURLToPath(new URL('./pay-child.ts', import.meta.url));

const TX_LIMIT = process.env.TENANT_TX_LIMIT_MS;

const app = testApp();
let rig: PaymentsRig;
let shop: PayingTenant;
const logged: string[] = [];
const tokens: string[] = [];
beforeAll(async () => {
  rig = await startRig('gate');
  rig.use();
  shop = await payingTenant(rig);
});
afterAll(() => rig.close());
beforeEach(() => {
  rig.use();
  rig.sent.length = 0;
  logged.length = 0;
  for (const name of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, name).mockImplementation((...args) => {
      logged.push(args.map(String).join(' '));
    });
  }
});
afterEach(() => {
  vi.restoreAllMocks();
  setPaymentProviderForTests(undefined);
  rig.mock.connect.clearFaults();
  // Whatever happened: no token, page, person or account in a log.
  const text = logged.join('\n');
  expect(text).not.toMatch(/acct_|@example\.test|pages\.stripe\.example|cs_test|shop\.example/);
  for (const token of tokens) expect(text).not.toContain(token);
});

interface Made {
  t: PayingTenant;
  paymentId: string;
  token: string;
  input: PreparePaymentInput;
}
async function made(t: PayingTenant, extra: Partial<PreparePaymentInput> = {}): Promise<Made> {
  const input = paymentInput(PURPOSE, extra);
  const { paymentId, payUrl } = prepared(await inChange(t.db, (tx) => preparePayment(tx, input)));
  const token = tokenOf(payUrl);
  tokens.push(token);
  return { t, paymentId, token, input };
}
const visit = (host: string, path: string, headers: Record<string, string> = {}) =>
  app.fetch(new Request(`https://${host}${path}`, { headers }));
/** What every answer has to have. */
function checkHeaders(res: Response) {
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(res.headers.get('referrer-policy')).toBe('no-referrer');
  expect(res.headers.get('set-cookie')).toBeNull();
}
/** Opens an address as a browser does. */
async function open(token: string, host: string, query = '') {
  const res = await visit(host, `/api/pay/${token}${query}`);
  checkHeaders(res);
  return { status: res.status, location: res.headers.get('location'), res };
}
type Why = keyof typeof en.why;
/** The page an address may show: the sentence of `why` and the way back, and nothing else. */
const pageOf = (why: Why, back: string | null) =>
  [en.title, en.title, en.why[why], ...(back === null ? [] : [en.back])].join('|');
/** An answer of the address: where it leads, or what its page says and where that leads. */
async function answerOf(res: Response) {
  const location = res.headers.get('location');
  if (location !== null) return { status: res.status, location };
  const html = await res.text();
  expect(res.headers.get('content-security-policy')).toMatch(/^default-src 'none';/);
  const text = html.replace(/<[^>]*>/g, '\n').split('\n');
  const back = /<a href="([^"]*)">/.exec(html)?.[1] ?? null;
  return { status: res.status, says: text.filter((line) => line !== '').join('|'), back };
}
const opened = async (p: Made) => answerOf((await open(p.token, p.t.host)).res);
const to = (location: unknown) => ({ status: 303, location });
const says = (why: Why, status = 200, back: string | null = CANCEL) => ({
  status,
  says: pageOf(why, back),
  back,
});

interface StoredRow {
  state: string;
  session_id: string | null;
  session_url: string | null;
  alarm_code: string | null;
  pay_until: Date;
}
const stored = async (p: Made) => {
  const [row] = await asMigrator<StoredRow>(
    p.t.tenantId,
    `select state, session_id, session_url, alarm_code, pay_until
       from tenant.payments where tenant_id = $1::uuid and id = $2::uuid`,
    [p.t.tenantId, p.paymentId],
  );
  return row as StoredRow;
};
/** Changes the row as its owner, past the guard: what a later step or the clock would do. */
const set = (p: Made, change: string) =>
  asMigrator(
    p.t.tenantId,
    `update tenant.payments set ${change} where tenant_id = $1::uuid and id = $2::uuid`,
    [p.t.tenantId, p.paymentId],
  );
/** What the openings of a payment left in the audit log and the outbox. */
const trace = async (p: Made) => {
  const audit = await asMigrator<{ detail: unknown }>(
    p.t.tenantId,
    `select detail from tenant.audit_log
      where tenant_id = $1::uuid and action = 'payments.open' and object_id = $2
     union all
     select detail from tenant.audit_log_v2
      where tenant_id = $1::uuid and action = 'payments.open' and object_id = $2`,
    [p.t.tenantId, p.paymentId],
  );
  // What was written with the payment itself (its start, its first look) has the time of its row.
  const events = await asMigrator<{ topic: string; payload: unknown }>(
    p.t.tenantId,
    `with made as (
       select created_at from tenant.payments where tenant_id = $1::uuid and id = $2::text::uuid)
     select topic, payload from tenant.outbox
      where tenant_id = $1::uuid and payload->>'paymentId' = $2
        and created_at > (select created_at from made)
     union all
     select topic, payload from tenant.outbox_v2
      where tenant_id = $1::uuid and payload->>'paymentId' = $2
        and created_at > (select created_at from made)`,
    [p.t.tenantId, p.paymentId],
  );
  return { audit: audit.map((row) => row.detail), events };
};
const OPENED = (p: Made) => ({
  audit: [{ outcome: 'opened' }],
  events: [{ topic: 'payments.opened', payload: { paymentId: p.paymentId, outcome: 'opened' } }],
});
const ALARM = (p: Made, code: string) => ({
  audit: [{ outcome: code }],
  events: [{ topic: 'payments.alarm', payload: { paymentId: p.paymentId, outcome: code } }],
});
const NOTHING = { audit: [], events: [] };
/** The pages the stand-in made for a payment. */
const pagesOf = (p: Made) =>
  rig.mock.connect
    .books()
    .sessions.filter((s) => s.object.client_reference_id === p.paymentId)
    .map((s) => ({
      account: s.account,
      id: String(s.object.id),
      url: String(s.object.url),
      expiresAt: Number(s.object.expires_at),
      amount: s.object.amount_total,
    }));
const creates = () => rig.sent.filter((r) => r.method === 'POST' && /sessions$/.test(r.url));

describe('the first opening', () => {
  it('makes the page of the stored row, stores it and sends the browser there', async () => {
    const p = await made(shop);
    const answer = await opened(p);
    const [page, ...more] = pagesOf(p);
    expect(more).toEqual([]);
    expect(answer).toEqual(to(page?.url));
    const row = await stored(p);
    expect(row).toMatchObject({
      state: 'started',
      session_id: page?.id,
      session_url: page?.url,
      alarm_code: null,
    });
    expect(page).toMatchObject({
      account: shop.accountId,
      amount: 24_950,
      // 35 minutes after the address stops making a page, computed from the row.
      expiresAt: Math.floor(row.pay_until.getTime() / 1000) + 35 * 60,
    });
    expect(creates()).toHaveLength(1);
    expect(creates()[0]?.headers['idempotency-key']).toBe(p.paymentId);
    expect(await trace(p)).toEqual(OPENED(p));
  });

  it('reads no session: a cookie changes nothing and none is set', async () => {
    const p = await made(shop);
    const res = await visit(shop.host, `/api/pay/${p.token}`, { cookie: 'erp_session=abc.def' });
    expect(res.status).toBe(303);
    expect(res.headers.get('set-cookie')).toBeNull();
  });
});

describe('an address that is none', () => {
  it('is the same 404: malformed, unknown, of another tenant, on another host', async () => {
    const other = await payingTenant(rig);
    const mine = await made(shop);
    const theirs = await made(other);
    rig.sent.length = 0;
    const bodies = new Set<string>();
    const none = async (token: string, host: string, query = '') => {
      const { status, location, res } = await open(token, host, query);
      expect({ status, location }).toEqual({ status: 404, location: null });
      bodies.add(await res.text());
    };
    await none('x', shop.host);
    await none(`${mine.token}x`, shop.host);
    await none(`${mine.token.slice(0, 42)}!`, shop.host);
    await none('%E0%A4%A', shop.host);
    await none('A'.repeat(43), shop.host);
    // Made with the right key, under the label of something else.
    const foreign = Buffer.from(
      hkdfSync('sha256', PLANTED_SITES_KEY, '', 'erp.site_ticket/v1', 32),
    );
    const ids = JSON.stringify([shop.tenantId, mine.paymentId]);
    await none(createHmac('sha256', foreign).update(ids).digest('base64url'), shop.host);
    // B's token on A's host, on the app host, and with a preview tenant on either.
    await none(theirs.token, shop.host);
    await none(theirs.token, 'app.erp.test');
    const name = other.host.split('.')[0];
    await none(theirs.token, shop.host, `?__tenant=${name}`);
    await none(theirs.token, 'app.erp.test', `?__tenant=${name}`);
    await none(theirs.token, 'app.erp.test.', `?__tenant=${name}`);
    await none(mine.token, shop.host, `?__tenant=${name}`);
    expect(bodies.size).toBe(1);
    expect(rig.sent).toEqual([]);
    for (const p of [mine, theirs]) {
      expect(await stored(p)).toMatchObject({ state: 'started', session_id: null });
      expect(await trace(p)).toEqual(NOTHING);
    }
    // And on its own host it works.
    expect((await opened(theirs)).status).toBe(303);
  });
});

/** Our sum came in. */
const MONEY = 'received_minor = amount_minor, received_currency = currency';

describe('a payment that is over, or can no longer begin', () => {
  it.each<[Why, string]>([
    ['waiting', `state = 'waiting', waiting_at = now()`],
    ['paid', `state = 'paid', paid_at = now(), ${MONEY}`],
    ['paid', `state = 'paid', paid_at = now(), ${MONEY}, dispute = 'open'`],
    ['differs', `state = 'differs', received_minor = 100, received_currency = 'NOK'`],
    [
      'partly_refunded',
      `state = 'partly_refunded', paid_at = now(), ${MONEY}, refunded_minor = 100`,
    ],
    ['refunded', `state = 'refunded', paid_at = now(), ${MONEY}, refunded_minor = amount_minor`],
    ['expired', `state = 'expired', expired_at = now()`],
    ['late', `pay_until = now() - interval '1 second'`],
  ])('%s: a sentence and the way back', async (why, change) => {
    const p = await made(shop);
    await set(p, change);
    expect(await opened(p)).toEqual(says(why));
    // The same when it had a page, and when its hour is over too.
    await set(p, `session_id = 'cs_test_${p.token.slice(0, 8)}', session_url = 'https://x.test/'`);
    expect(await opened(p)).toEqual(says(why));
    await set(p, `pay_until = now() - interval '1 second'`);
    expect(await opened(p)).toEqual(says(why));
    expect(rig.sent).toEqual([]);
    expect(await trace(p)).toEqual(NOTHING);
  });

  it('tells nothing of the payment beside how it stands', async () => {
    const p = await made(shop);
    await set(p, `state = 'paid', paid_at = now(), ${MONEY}`);
    const html = await (await open(p.token, shop.host)).res.text();
    for (const secret of [p.token, p.paymentId, p.input.referenceId, shop.accountId]) {
      expect(html).not.toContain(secret);
    }
    expect(html).not.toMatch(/249|SEK|Chair|payer@/);
  });

  it('switched off, an account that is not ready, another account, no key here', async () => {
    const t = await payingTenant(rig);
    const p = await made(t);
    const api = platformApi();
    const account = async (state: 'ready' | 'limited' | 'closed') => {
      const row = await api.payment_account_get(t.tenantId);
      if (!row) throw new Error('no account');
      expect(await api.payment_account_set(t.tenantId, t.accountId, state, row.askedAt)).toBe(true);
    };
    const back = async () => {
      rig.sent.length = 0;
      expect(await opened(p)).toEqual(says('closed'));
      expect(rig.sent).toEqual([]);
    };
    await setPayments(t.tenantId, false);
    await back();
    await setPayments(t.tenantId, true);
    setPaymentProviderForTests(null);
    await back();
    setPaymentProviderForTests(undefined);
    await account('limited');
    await back();
    await account('closed');
    await back();
    await giveAccount(rig, t.tenantId);
    await back();
    expect(await stored(p)).toMatchObject({ state: 'started', session_id: null, alarm_code: null });
    expect(await trace(p)).toEqual(NOTHING);
  });
});

describe('a tenant that does not pay the platform', () => {
  it.each(['restricted', 'shut'] as const)(
    '%s: starts no payment, and the payer of one begun before finishes it',
    async (stage) => {
      const t = await payingTenant(rig);
      const p = await made(t);
      await setStage(t.tenantId, stage);
      const fresh = await inChange(t.db, (tx) => preparePayment(tx, paymentInput(PURPOSE)));
      expect(fresh).toEqual({ ok: false, code: 'tenant_restricted' });
      expect(await opened(p)).toEqual(to(pagesOf(p)[0]?.url));
      expect(pagesOf(p)).toHaveLength(1);
      expect(await trace(p)).toEqual(OPENED(p));
    },
  );
});

describe('a payment that has its page', () => {
  it('leads to the stored page without a call, also switched off, for its hour', async () => {
    const t = await payingTenant(rig);
    const p = await made(t);
    const first = await opened(p);
    rig.sent.length = 0;
    expect(await opened(p)).toEqual(first);
    await setPayments(t.tenantId, false);
    expect(await opened(p)).toEqual(first);
    await set(p, `pay_until = now() - interval '1 second'`);
    expect(await opened(p)).toEqual(says('late'));
    expect(rig.sent).toEqual([]);
    expect(pagesOf(p)).toHaveLength(1);
    expect(await trace(p)).toEqual(OPENED(p));
  });

  it('the address of the command asked for again leads there', async () => {
    const p = await made(shop);
    const first = await opened(p);
    const again = prepared(await inChange(shop.db, (tx) => preparePayment(tx, p.input)));
    expect(tokenOf(again.payUrl)).toBe(p.token);
    expect(await opened({ ...p, token: tokenOf(again.payUrl) })).toEqual(first);
    expect(pagesOf(p)).toHaveLength(1);
  });

  it('needs no key of the pay addresses: it opens without one, and after the key was changed', async () => {
    const [none, changed] = [await made(shop), await made(shop)];
    try {
      // The client app has no `SITES_SIGNING_KEY`: it compares hashes.
      vi.stubEnv('SITES_SIGNING_KEY', '');
      expect(await opened(none)).toEqual(to(pagesOf(none)[0]?.url));
      expect(pagesOf(none)).toHaveLength(1);
      // The key was changed: the address that was given out works on, and no other is given.
      vi.stubEnv('SITES_SIGNING_KEY', `${PLANTED_SITES_KEY}-changed`);
      expect(await opened(changed)).toEqual(to(pagesOf(changed)[0]?.url));
      expect(await inChange(shop.db, (tx) => preparePayment(tx, changed.input))).toEqual({
        ok: false,
        code: 'pay_key_missing',
      });
      expect(await opened(changed)).toEqual(to(pagesOf(changed)[0]?.url));
      expect(pagesOf(changed)).toHaveLength(1);
    } finally {
      vi.unstubAllEnvs();
    }
    for (const p of [none, changed]) expect(await trace(p)).toEqual(OPENED(p));
  });

  it('opened at once by several: one page, stored once', { timeout: 15_000 }, async () => {
    const p = await made(shop);
    // Every request is at the stand-in before the first one is answered.
    let waiting = 0;
    let go = () => {};
    const all = new Promise<void>((resolve) => {
      go = resolve;
    });
    const stop = rig.mock.connect.onRequest(({ op, phase }) => {
      if (op !== 'sessions.create' || phase !== 'received') return undefined;
      waiting += 1;
      if (waiting === 3) go();
      return all;
    });
    const answers = await Promise.all([opened(p), opened(p), opened(p)]);
    stop();
    const [page, ...more] = pagesOf(p);
    expect(more).toEqual([]);
    expect(answers).toEqual([to(page?.url), to(page?.url), to(page?.url)]);
    expect(creates().length).toBeGreaterThanOrEqual(3);
    expect(new Set(creates().map((r) => r.body)).size).toBe(1);
    expect(await trace(p)).toEqual(OPENED(p));
  });
});

describe('meanwhile, while Stripe makes the page', () => {
  /** Opens `p`; `change` is made of its row when the page is ready and not yet answered. */
  async function meanwhile(p: Made, change: string) {
    const stop = rig.mock.connect.onRequest(({ op, phase }) =>
      op === 'sessions.create' && phase === 'done' ? set(p, change) : undefined,
    );
    try {
      return await opened(p);
    } finally {
      stop();
    }
  }

  it.each([
    ['paid', `state = 'paid', paid_at = now(), ${MONEY}`],
    ['expired', `state = 'expired', expired_at = now()`],
  ] as const)(
    'it was %s: nobody is sent to the page, and it is not stored',
    async (why, change) => {
      const p = await made(shop);
      expect(await meanwhile(p, change)).toEqual(says(why));
      expect(await stored(p)).toMatchObject({ session_id: null, session_url: null });
      expect(await trace(p)).toEqual(NOTHING);
    },
  );

  it('another page was stored: an alarm, and that page is used', async () => {
    const p = await made(shop);
    const other = 'https://pages.stripe.example/other';
    const change = `session_id = 'cs_test_other${p.token.slice(0, 6)}', session_url = '${other}'`;
    expect(await meanwhile(p, change)).toEqual(to(other));
    expect(await stored(p)).toMatchObject({ session_url: other, alarm_code: 'session_mismatch' });
    expect(await trace(p)).toEqual(ALARM(p, 'session_mismatch'));
    expect(logged.join('\n')).toContain('payments: session_mismatch');
  });

  it('another session became known, without its address: an alarm, and nobody is sent on', async () => {
    const p = await made(shop);
    const change = `session_id = 'cs_test_other${p.token.slice(0, 6)}'`;
    expect(await meanwhile(p, change)).toEqual(says('closed'));
    expect(await stored(p)).toMatchObject({ session_url: null, alarm_code: 'session_mismatch' });
  });

  it('its hour ended: it was opened in time, so it goes on', async () => {
    const p = await made(shop);
    const change = `pay_until = now() - interval '1 second'`;
    expect(await meanwhile(p, change)).toEqual(to(pagesOf(p)[0]?.url));
    expect(await stored(p)).toMatchObject({ session_url: pagesOf(p)[0]?.url });
  });

  it('its page became known without the address: the address is added', async () => {
    const p = await made(shop);
    const stop = rig.mock.connect.onRequest(({ op, phase }) =>
      op === 'sessions.create' && phase === 'done'
        ? set(p, `session_id = '${pagesOf(p)[0]?.id}'`)
        : undefined,
    );
    const answer = await opened(p);
    stop();
    expect(answer).toEqual(to(pagesOf(p)[0]?.url));
    expect(await stored(p)).toMatchObject({ session_url: pagesOf(p)[0]?.url, alarm_code: null });
  });
});

describe('Stripe fails', () => {
  const CLOSED = { kind: 'page', why: 'closed', cancelUrl: CANCEL };

  it('for a while: 503, nothing stored, and the address works later', {
    timeout: 15_000,
  }, async () => {
    const p = await made(shop);
    rig.mock.connect.fail('sessions.create', 503, { times: 3 });
    const { res } = await open(p.token, shop.host);
    expect(res.headers.get('retry-after')).toBe('5');
    expect(await answerOf(res)).toEqual(says('unavailable', 503));
    // The operators can see why; the check after each case keeps ids and addresses out.
    expect(logged.join('\n')).toMatch(/\/api\/pay\/:token: request \S+: .*openCheckout: http_503/);
    expect(await stored(p)).toMatchObject({ session_id: null, alarm_code: null });
    expect(await trace(p)).toEqual(NOTHING);
    expect(await opened(p)).toEqual(to(pagesOf(p)[0]?.url));
  });

  it('with a failure it keeps: a sentence, one alarm', { timeout: 15_000 }, async () => {
    const p = await made(shop);
    rig.mock.connect.fail('sessions.create', 500);
    const report = vi.fn();
    const options = { requestId: newId(), report };
    for (let n = 0; n < 3; n += 1) {
      expect(await openPayment(shop.tenantId, p.token, options)).toEqual(CLOSED);
    }
    expect(await opened(p)).toEqual(says('closed'));
    expect(pagesOf(p)).toEqual([]);
    expect(await stored(p)).toMatchObject({ session_id: null, alarm_code: 'session_refused' });
    expect(await trace(p)).toEqual(ALARM(p, 'session_refused'));
    expect(report.mock.calls.map(([e, info]) => [(e as Error).message, info])).toEqual([
      ['payments: session_refused', { requestId: options.requestId }],
    ]);
    const lines = logged.filter((line) => line.startsWith('payments: '));
    expect(lines).toEqual([
      `payments: session_refused ${JSON.stringify({
        tenantId: shop.tenantId,
        paymentId: p.paymentId,
        requestId: options.requestId,
      })}`,
    ]);
  });

  it('by refusing: a sentence, and an alarm that may fail to be sent', async () => {
    const p = await made(shop);
    rig.mock.connect.fail('sessions.create', 400);
    const report = vi.fn(async () => {
      throw new Error('no network');
    });
    expect(await openPayment(shop.tenantId, p.token, { requestId: newId(), report })).toEqual(
      CLOSED,
    );
    expect(report).toHaveBeenCalledTimes(1);
    expect(await trace(p)).toEqual(ALARM(p, 'session_refused'));
  });

  it('because the key was used for another request: a sentence and an alarm', async () => {
    const p = await made(shop);
    await interrupted(p);
    await set(p, `lines = '[{"name":"Chair","quantity":1,"unitMinor":24950}]'::jsonb`);
    expect(await opened(p)).toEqual(says('closed'));
    expect(await stored(p)).toMatchObject({ session_id: null, alarm_code: 'session_refused' });
    expect(pagesOf(p)).toHaveLength(1);
  });

  /** An opening whose change fails after Stripe made the page. */
  async function interrupted(p: Made) {
    const remove = registerPreCommitCheck(async (change) => {
      if (change.action === 'payments.open') throw new Error('stopped');
    });
    try {
      const { status, location, res } = await open(p.token, shop.host);
      expect({ status, location }).toEqual({ status: 500, location: null });
      expect(await res.text()).not.toContain('stopped');
    } finally {
      remove();
    }
    expect(await stored(p)).toMatchObject({ session_id: null });
    expect(logged.join('\n')).toMatch(/\/api\/pay\/:token: request \S+: Error: stopped/);
  }

  it('or the tenant is being moved: a sentence and when to try again, and nothing is asked', async () => {
    const t = await payingTenant(rig);
    const p = await made(t);
    const setState = (state: string | null) =>
      withConn('migrator', 'tenant', (c) =>
        c.query('select hosting.set_state($1::uuid, $2::text, $3::text)', [
          t.tenantId,
          state,
          state && 'gone',
        ]),
      );
    await setState('moved');
    try {
      const { res } = await open(p.token, t.host);
      expect(res.headers.get('retry-after')).toBe('30');
      expect(await answerOf(res)).toEqual(says('unavailable', 503, null));
      expect(pagesOf(p)).toHaveLength(0);
    } finally {
      await setState(null);
    }
    expect((await opened(p)).status).toBe(303);
  });

  it('or the tenant may only be read for its move: Stripe makes one page, and the same one is used after it', async () => {
    const t = await payingTenant(rig);
    const p = await made(t);
    const setState = (state: string | null) =>
      withConn('migrator', 'tenant', (c) =>
        c.query('select hosting.set_state($1::uuid, $2::text, null)', [t.tenantId, state]),
      );
    await setState('read_only');
    try {
      // The row is read and Stripe is asked, then the page cannot be stored: twice.
      for (const visitNo of [1, 2]) {
        const { res } = await open(p.token, t.host);
        expect(res.headers.get('retry-after'), `visit ${visitNo}`).toBe('30');
        expect(await answerOf(res), `visit ${visitNo}`).toEqual(says('unavailable', 503, null));
      }
      expect(await stored(p)).toMatchObject({ session_id: null, alarm_code: null });
      expect(await trace(p)).toEqual(NOTHING);
    } finally {
      await setState(null);
    }
    const [page] = pagesOf(p);
    expect(await opened(p)).toEqual(to(page?.url));
    expect(pagesOf(p)).toHaveLength(1);
    expect(creates()).toHaveLength(3);
    expect(new Set(creates().map((r) => r.body)).size).toBe(1);
    expect(await trace(p)).toEqual(OPENED(p));
    // A move is no failure: nothing of it is logged.
    expect(logged.join('\n')).not.toContain('/api/pay/');
  });

  it('or a tenant restore holds the change up: a sentence and when to try again, and the same page is used after it', async () => {
    const p = await made(shop);
    delete process.env.TENANT_TX_LIMIT_MS;
    setTransactionLimitMs(700);
    try {
      await withConn('migrator', 'tenant', async (c) => {
        await c.query('begin');
        try {
          // The tenant's records lock, which the swap of a restore holds alone.
          await c.query(
            `select pg_advisory_xact_lock(hashtextextended('erp.records:' || ($1::uuid)::text, 0))`,
            [shop.tenantId],
          );
          const { res } = await open(p.token, shop.host);
          expect(await answerOf(res)).toEqual(says('unavailable', 503, null));
          expect(res.headers.get('retry-after')).toBe('5');
        } finally {
          await c.query('rollback');
        }
      });
    } finally {
      setTransactionLimitMs(5000);
      if (TX_LIMIT !== undefined) process.env.TENANT_TX_LIMIT_MS = TX_LIMIT;
    }
    expect(await stored(p)).toMatchObject({ session_id: null, alarm_code: null });
    expect(await trace(p)).toEqual(NOTHING);
    const [page] = pagesOf(p);
    expect(await opened(p)).toEqual(to(page?.url));
    expect(pagesOf(p)).toHaveLength(1);
    // Nothing failed: nothing of it is logged.
    expect(logged.join('\n')).not.toContain('/api/pay/');
  });

  it('or the database cannot be reached: 503 as everywhere, and the token stays inside', async () => {
    const p = await made(shop);
    const openCheckout = async () => {
      const text = `connect ECONNREFUSED at /api/pay/${p.token}`;
      throw Object.assign(new Error(text), { code: 'ECONNREFUSED', syscall: 'connect' });
    };
    setPaymentProviderForTests({ openCheckout } as unknown as PaymentProvider);
    const { status, res } = await open(p.token, shop.host);
    expect(status).toBe(503);
    expect(await res.text()).not.toContain(p.token);
    // What goes to the operators: the route by its pattern, the code of the failure, no token.
    const reported: unknown[] = [];
    const reporting = testApp({ reportError: (error) => void reported.push(error) });
    const again = await reporting.fetch(new Request(`https://${shop.host}/api/pay/${p.token}`));
    expect(again.status).toBe(503);
    expect(reported).toHaveLength(1);
    expect(reported[0]).toMatchObject({ code: 'ECONNREFUSED', syscall: 'connect' });
    expect(inspect(reported[0])).toContain('/api/pay/:token: ');
    expect(inspect(reported[0])).not.toContain(p.token);
  });

  it('or the database is not the one it was routed to: 500, reported, and the one line of database ids', async () => {
    const p = await made(shop);
    const openCheckout = async () => {
      throw new DatabaseMismatchError('routed-db', 'own-db');
    };
    setPaymentProviderForTests({ openCheckout } as unknown as PaymentProvider);
    const reported: unknown[] = [];
    const reporting = testApp({ reportError: (error) => void reported.push(error) });
    const res = await reporting.fetch(new Request(`https://${shop.host}/api/pay/${p.token}`));
    expect(res.status).toBe(500);
    expect(res.headers.get('retry-after')).toBeNull();
    expect(await res.text()).not.toContain(p.token);
    // As on every other route (docs/RUNBOOK.md, "What TENANT_MOVING and db.mismatch mean").
    expect(logged.filter((line) => line.startsWith('db.'))).toEqual([
      'db.mismatch {"routed":"routed-db","own":"own-db"}',
    ]);
    expect(reported).toHaveLength(1);
    expect(inspect(reported[0])).toContain('/api/pay/:token: ');
    expect(inspect(reported[0])).not.toContain(p.token);
  });

  it('or our database after it: the next opening gets the same page', async () => {
    const p = await made(shop);
    await interrupted(p);
    const [page] = pagesOf(p);
    expect(await opened(p)).toEqual(to(page?.url));
    expect(pagesOf(p)).toHaveLength(1);
    expect(new Set(creates().map((r) => r.body)).size).toBe(1);
    expect(await trace(p)).toEqual(OPENED(p));
  });
});

describe('strangers', () => {
  /** A counter that refuses from the `max`th request of a key on, and what it was asked. */
  function counting(max = Number.POSITIVE_INFINITY) {
    const keys: string[] = [];
    const countStranger: CountStranger = async (key, rule) => {
      expect(rule).toEqual({ window: 60, max: 60 });
      keys.push(key);
      const allowed = keys.filter((k) => k === key).length < max;
      return { allowed, retryAfter: allowed ? null : 17 };
    };
    setPaymentSeamsForTests({ ...testSeams, countStranger });
    return keys;
  }
  const from = async (address: string, token: string, host = shop.host) => {
    const res = await visit(host, `/api/pay/${token}`, { 'x-forwarded-for': address });
    checkHeaders(res);
    return res;
  };

  it('are counted before the token is looked at, by sender and tenant, never by address', async () => {
    const keys = counting();
    const other = await payingTenant(rig);
    const p = await made(shop);
    const guess = 'A'.repeat(43);
    expect((await from('203.0.113.7', p.token)).status).toBe(303);
    expect((await from('203.0.113.7', guess)).status).toBe(404);
    expect((await from('203.0.113.7', 'x')).status).toBe(404);
    expect((await from('203.0.113.8', guess)).status).toBe(404);
    expect((await from('203.0.113.7', guess, other.host)).status).toBe(404);
    // One subscriber has a whole /64.
    expect((await from('2001:db8:1:2::1', guess)).status).toBe(404);
    expect((await from('2001:db8:1:2:ffff::9', guess)).status).toBe(404);
    // Without an address too, and never on a host that is no tenant's.
    expect((await visit(shop.host, `/api/pay/${guess}`)).status).toBe(404);
    expect((await from('203.0.113.7', guess, 'app.erp.test')).status).toBe(404);
    expect(keys).toHaveLength(8);
    const [one, two, three, sender, tenant, v6, v6too, none] = keys;
    expect([two, three]).toEqual([one, one]);
    expect(v6too).toBe(v6);
    expect(new Set([one, sender, tenant, v6, none]).size).toBe(5);
    // The sender is in a key as its MAC alone: 43 letters, which hold `db8` by chance on one day
    // in a thousand. Each has that shape, which no address has, and none stands before it.
    const macs = keys.map((key) => key.slice(key.lastIndexOf(':') + 1));
    for (const mac of macs) expect(mac).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const before = keys.map((key, n) => key.slice(0, -(macs[n] as string).length));
    expect(withoutIds(before.join())).not.toMatch(/203\.0|2001|db8/);
    expect(keys.join()).not.toContain(p.token);
  });

  it('are counted under a key that changes with the UTC day', () => {
    const request = new Request('https://x.test/', {
      headers: { 'x-forwarded-for': '203.0.113.7' },
    });
    const at = (time: string) => strangerKey(shop.tenantId, request, Date.parse(time));
    expect(at('2026-12-23T00:00:00Z')).toBe(at('2026-12-23T23:59:59Z'));
    expect(at('2026-12-24T00:00:00Z')).not.toBe(at('2026-12-23T23:59:59Z'));
    vi.stubEnv('AUTH_SECRET', 'another-secret-0123456789abcdefghij');
    const other = at('2026-12-23T00:00:00Z');
    vi.unstubAllEnvs();
    expect(other).not.toBe(at('2026-12-23T00:00:00Z'));
  });

  it('get 429 when there are too many, the same for a guess and for an address that works', async () => {
    counting(1);
    const p = await made(shop);
    for (const token of [p.token, 'A'.repeat(43)]) {
      const res = await from('203.0.113.7', token);
      expect(res.headers.get('retry-after')).toBe('17');
      expect(await answerOf(res)).toEqual(says('busy', 429, null));
    }
    expect(rig.sent).toEqual([]);
    expect(await trace(p)).toEqual(NOTHING);
  });

  it('get 503 when nobody counts: nobody is let through', async () => {
    const countStranger = () => Promise.reject(new Error('no counter'));
    setPaymentSeamsForTests({ ...testSeams, countStranger });
    const p = await made(shop);
    const res = await from('203.0.113.7', p.token);
    expect(res.headers.get('retry-after')).toBe('5');
    expect(await answerOf(res)).toEqual(says('unavailable', 503, null));
    expect(logged.join('\n')).toMatch(/\/api\/pay\/:token: request \S+: the counter: .*no counter/);
    expect(rig.sent).toEqual([]);
  });

  it('are counted at most 10 at once for one sender, at all tenants together', async () => {
    let held = 0;
    let go = () => {};
    const gate = new Promise<void>((resolve) => {
      go = resolve;
    });
    setPaymentSeamsForTests({
      ...testSeams,
      countStranger: async () => {
        held += 1;
        await gate;
        return { allowed: true, retryAfter: null };
      },
    });
    const other = await payingTenant(rig);
    rig.sent.length = 0;
    const guess = 'A'.repeat(43);
    const first = Array.from({ length: 10 }, () => from('203.0.113.7', guess));
    await vi.waitFor(() => expect(held).toBe(10));
    // The 11th is not counted, at this tenant or another; another sender is.
    for (const host of [shop.host, other.host]) {
      const res = await from('203.0.113.7', guess, host);
      expect(res.headers.get('retry-after')).toBe('5');
      expect(await answerOf(res)).toEqual(says('busy', 429, null));
    }
    const neighbour = from('203.0.113.8', guess);
    await vi.waitFor(() => expect(held).toBe(11));
    go();
    for (const res of await Promise.all([...first, neighbour])) expect(res.status).toBe(404);
    // Its turns are free again.
    expect((await from('203.0.113.7', guess)).status).toBe(404);
    expect(held).toBe(12);
    expect(rig.sent).toEqual([]);
  });

  it('take those 10 turns together from all networks of one IPv6 /48', async () => {
    let held = 0;
    let go = () => {};
    const gate = new Promise<void>((resolve) => {
      go = resolve;
    });
    setPaymentSeamsForTests({
      ...testSeams,
      countStranger: async () => {
        held += 1;
        await gate;
        return { allowed: true, retryAfter: null };
      },
    });
    const guess = 'A'.repeat(43);
    const first = Array.from({ length: 10 }, (_, i) => from(`2001:db8:7:${i + 1}::1`, guess));
    await vi.waitFor(() => expect(held).toBe(10));
    expect((await from('2001:db8:7:ff::1', guess)).status).toBe(429);
    expect(held).toBe(10);
    const neighbour = from('2001:db8:8:1::1', guess);
    await vi.waitFor(() => expect(held).toBe(11));
    go();
    for (const res of await Promise.all([...first, neighbour])) expect(res.status).toBe(404);
  });

  // With the seams as shipped strangers are counted by the door's table (stranger.test.ts); what no
  // address opens to is a payment to a site, since no address of one is known (Q45.904).
  it('with the seams as shipped no payment starts: no address of a site is known', async () => {
    setPaymentSeamsForTests(null);
    const input = paymentInput(PURPOSE);
    await expect(inChange(shop.db, (tx) => preparePayment(tx, input))).rejects.toMatchObject({
      issues: [
        { path: 'successUrl', code: 'not_own_address' },
        { path: 'cancelUrl', code: 'not_own_address' },
      ],
    });
  });
});

describe('the token', () => {
  it('is in no line of the log, no report, no audit row, no event and no answer', {
    timeout: 30_000,
  }, async () => {
    const reports: string[] = [];
    const sentry = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        reports.push(Buffer.concat(chunks).toString('utf8'));
        res.end('{}');
      });
    });
    await new Promise<void>((resolve) => sentry.listen(0, '127.0.0.1', resolve));
    vi.stubEnv('SENTRY_DSN', `http://k@127.0.0.1:${(sentry.address() as AddressInfo).port}/1`);
    const p = await made(shop);
    const answers: Response[] = [];
    const go = async (host: string, status: number, on = app, method = 'GET', path = p.token) => {
      const headers = { 'x-forwarded-for': '203.0.113.9' };
      const url = `https://${host}/api/pay/${path}`;
      const res = await on.fetch(new Request(url, { method, headers }));
      expect(res.status, `${method} ${host}`).toBe(status);
      answers.push(res);
      return res;
    };
    /** Opens the address while the change that stores the page goes wrong. */
    const broken = async (wrong: Parameters<typeof registerPreCommitCheck>[0]) => {
      const remove = registerPreCommitCheck(async (change, tx) => {
        if (change.action === 'payments.open') await wrong(change, tx);
      });
      await go(shop.host, 500).finally(remove);
    };
    try {
      // Refused: by the host, by the kind of request, by the limiter in the process, by the counter.
      await go('nobody.erp.test', 404);
      await go('app.erp.test', 404);
      await go((await payingTenant(rig)).host, 404);
      await go(shop.host, 404, app, 'POST');
      await go(shop.host, 404, app, 'GET', `${p.token}/more`);
      await go(shop.host, 404, app, 'GET', '');
      const limits = [{ route: '/api/pay/*', windowSeconds: 3600, max: 1, keyByHost: true }];
      const limited = testApp({ openRouteLimits: limits });
      await go('nobody.erp.test', 404, limited);
      await go('nobody.erp.test', 429, limited);
      const full = async () => ({ allowed: false, retryAfter: 17 });
      setPaymentSeamsForTests({ ...testSeams, countStranger: full });
      await go(shop.host, 429);
      setPaymentSeamsForTests(testSeams);
      // Stripe is down.
      rig.mock.connect.fail('sessions.create', 503, { times: 3 });
      await go(shop.host, 503);
      // The database is gone in the middle, and an error that quotes the address.
      await broken(async (_change, tx) => {
        await tx.query('select pg_terminate_backend(pg_backend_pid())');
      });
      await broken(async () => {
        throw new Error(`cannot open https://${shop.host}/api/pay/${p.token}`);
      });
      await go(shop.host, 303);
      await set(p, `state = 'paid', paid_at = now(), ${MONEY}`);
      await go(shop.host, 200);

      await vi.waitFor(() => expect(reports).toHaveLength(2));
    } finally {
      vi.unstubAllEnvs();
      await new Promise<void>((resolve) => sentry.close(() => resolve()));
    }
    for (const res of answers) {
      checkHeaders(res);
      expect(JSON.stringify([...res.headers]) + (await res.text())).not.toContain(p.token);
    }
    for (const report of reports) {
      expect(report).toContain('/api/pay/:token: ');
      expect(report).toContain('"stacktrace"');
      expect(report).not.toContain(p.token);
    }
    const log = logged.join('\n');
    expect(log).toContain('/api/pay/:token: ');
    expect(log).not.toContain(p.token);
    // Not even its hash.
    expect(JSON.stringify([log, reports])).not.toMatch(/[0-9a-f]{64}/);
    for (const table of ['audit_log', 'audit_log_v2', 'outbox', 'outbox_v2']) {
      const rows = await asMigrator<{ text: string }>(
        shop.tenantId,
        `select to_jsonb(t)::text as text from tenant.${table} t where tenant_id = $1::uuid`,
        [shop.tenantId],
      );
      for (const { text } of rows) {
        expect(text).not.toContain(p.token);
        expect(withoutIds(text)).not.toMatch(/pages\.stripe|cs_test|payer@|24950/);
      }
    }
  });
});

describe('a client app that is killed', () => {
  /** Opens the address in a process of its own; answers its lines once it was killed. */
  async function killedWhile(p: Made, moment: 'received' | 'done' | 'committed') {
    const { STRIPE_CONNECT_SECRET_KEY: _key, ...env } = process.env;
    const url = `https://${p.t.host}/api/pay/${p.token}`;
    const killed = moment === 'committed' ? 'committed' : 'provider';
    const child = spawn(
      process.execPath,
      ['--import', 'tsx', childFile, JSON.stringify({ url, killed })],
      {
        cwd: root,
        env: {
          ...env,
          STRIPE_MOCK_URL: rig.mock.url,
          TSX_TSCONFIG_PATH: join(root, 'tools/dev/tsconfig.json'),
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    let text = '';
    child.stdout.on('data', (chunk: Buffer) => {
      text += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      text += chunk.toString('utf8');
    });
    const ended = new Promise<NodeJS.Signals | null>((resolve) =>
      child.once('close', (_code, signal) => resolve(signal)),
    );
    // The stand-in holds the request until the process is dead.
    const stop = rig.mock.connect.onRequest(({ op, phase }) => {
      if (op !== 'sessions.create' || phase !== moment) return undefined;
      child.kill('SIGKILL');
      return ended;
    });
    try {
      expect(await ended, text).toBe('SIGKILL');
    } finally {
      stop();
      child.kill('SIGKILL');
    }
    expect(text).toMatch(/^opening \d+$/m);
    expect(text).not.toContain('answered');
  }

  it.each([
    ['when its request has arrived at Stripe', 'received', false],
    ['when Stripe has made the page and not answered', 'done', false],
    ['right after our commit, before the browser was answered', 'committed', true],
  ] as const)(
    '%s: the next opening gets the same page',
    { timeout: 60_000 },
    async (_n, moment, kept) => {
      const p = await made(shop);
      await killedWhile(p, moment);
      // The stand-in finishes what the dead process asked for, as Stripe does.
      await vi.waitFor(() => expect(pagesOf(p)).toHaveLength(1));
      const [page] = pagesOf(p);
      expect((await stored(p)).session_id).toBe(kept ? page?.id : null);
      rig.sent.length = 0;
      expect(await opened(p)).toEqual(to(page?.url));
      expect(await opened(p)).toEqual(to(page?.url));
      expect(creates()).toHaveLength(kept ? 0 : 1);
      expect(pagesOf(p)).toEqual([page]);
      expect(await stored(p)).toMatchObject({ session_id: page?.id, session_url: page?.url });
      expect(await trace(p)).toEqual(OPENED(p));
    },
  );
});
