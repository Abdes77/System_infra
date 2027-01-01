// The price a signup was shown is the price it is charged (TOF2S06; Q42.206; O4 of
// docs/design/part-43.md 10.2): at once, after coming back, or at the end of a trial without a card,
// whatever staff did to the plan's price in between. On the real functions of migration 4220, the real
// provisioning and the stand-in of tools/stripe-mock. Every plan here is this file's own.
import { mkdtempSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type * as db from '@erp/db';
import { type PlanPrice, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { findOrCreateUser } from '../../src/auth/index.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { type LinedPlan, linedPlan, retirePlans } from '../billing/price-lines.ts';
import { type BillingRig, billingRig, ensureStandardPlan } from '../billing/support.ts';
import { APP_HOST, unique } from '../request-path/support.ts';
import { clientAddresses } from '../support/client-address.ts';
import { DOMAIN, ensureCrmTemplate, payCheckout } from './support.ts';

// `platformApi()` with functions replaced by a test: what staff do between two steps of a signup.
const over = vi.hoisted(() => ({ api: {} as Record<string, unknown> }));
vi.mock('@erp/db', async (original) => {
  const real = await original<typeof db>();
  return {
    ...real,
    platformApi: (...args: Parameters<typeof real.platformApi>) =>
      Object.assign(real.platformApi(...args), over.api),
  };
});

let rig: BillingRig;
let relay: Server;
/** What this process asked the payment service, and whether it answers. */
const service = { asked: [] as string[], away: false };
const savedInbox = process.env.FAKE_INBOX_DIR;
const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** Passes every request on to the stand-in, unless the service is away. */
async function startRelay(target: string): Promise<string> {
  relay = createServer(async (req, res) => {
    service.asked.push(`${req.method} ${req.url?.split('?')[0]}`);
    if (service.away) return void req.socket.destroy();
    const parts: Buffer[] = [];
    for await (const part of req) parts.push(part as Buffer);
    const headers: Record<string, string> = {};
    for (const name of ['authorization', 'content-type', 'idempotency-key', 'stripe-version']) {
      const value = req.headers[name];
      if (typeof value === 'string') headers[name] = value;
    }
    const answer = await fetch(`${target}${req.url}`, {
      method: req.method ?? 'GET',
      headers,
      ...(parts.length > 0 ? { body: Buffer.concat(parts).toString() } : {}),
    });
    res.writeHead(answer.status, { 'content-type': 'application/json' });
    res.end(await answer.text());
  });
  await new Promise<void>((done) => relay.listen(0, '127.0.0.1', done));
  return `http://127.0.0.1:${(relay.address() as AddressInfo).port}`;
}

beforeAll(async () => {
  process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'erp-inbox-price-'));
  rig = await billingRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', await startRelay(rig.mock.url));
  await ensureStandardPlan();
  await ensureCrmTemplate();
}, 60_000);
afterEach(() => {
  over.api = {};
  service.away = false;
  service.asked.length = 0;
});
afterAll(async () => {
  await retirePlans();
  if (savedInbox === undefined) delete process.env.FAKE_INBOX_DIR;
  else process.env.FAKE_INBOX_DIR = savedInbox;
  vi.unstubAllEnvs();
  relay?.closeAllConnections();
  relay?.close();
  await rig?.close();
});

const plan = (unitAmount?: number) =>
  linedPlan(rig, 'sp', unitAmount === undefined ? {} : { unitAmount });
/** A plan sold at 9.00, and a dearer price that is ready. */
async function priced(): Promise<{ p: LinedPlan; shown: PlanPrice; dearer: PlanPrice }> {
  const p = await plan();
  const shown = await p.sell({ amountMinor: 900 });
  return { p, shown, dearer: await p.ready({ amountMinor: 1200 }) };
}

/** The offer of a plan for whoever names no code. */
async function offerOf(planKey: string, card: boolean): Promise<string> {
  const id = newId();
  await sql(
    `insert into platform.trial_offers (id, scope, plan_key, days, card_required, created_by)
     values ($1::uuid, 'plan', $2, 14, $3, gen_random_uuid())`,
    [id, planKey, card],
  );
  return id;
}

/** The price with the plan's lookup key at the stand-in. */
const keyed = (planKey: string) => {
  const found = [...rig.mock.state.prices.values()].find((p) => p.lookup_key === planKey);
  if (!found) throw new Error(`no price of ${planKey}`);
  return found as { id: string; tax_behavior?: string | null };
};
/**
 * Staff take the price of the lookup key over: the line, its Stripe price, in use, and given to the
 * signups there are. Each call here ends before the next begins; the takeover of staff is not built yet.
 */
async function takeOver(p: LinedPlan, amountMinor: number): Promise<PlanPrice> {
  const line = await p.draft({ amountMinor });
  await withConn('admin', 'platform', (c) =>
    c.query(
      `with r as materialized (select id from platform_api.plan_price_ready($1::uuid, $2::text))
       select id from r`,
      [line.id, keyed(p.key).id],
    ),
  );
  const used = await p.use(line);
  await withConn('admin', 'platform', (c) =>
    c.query('select platform_api.plan_price_hold_started($1::uuid)', [line.id]),
  );
  return used;
}

interface Visitor {
  email: string;
  session: TestSession;
  /** The client address the host forwards: three trials a day are allowed for each (0643). */
  ip: string;
}
const freshAddress = clientAddresses('others');
async function visitor(): Promise<Visitor> {
  const email = `${unique('price')}@example.test`;
  await findOrCreateUser(email);
  return { email, session: await signInAs(email, APP_HOST), ip: freshAddress() };
}
type Input = Record<string, unknown>;
type Answer = Promise<{ status: number; data: unknown }>;
async function call(who: Visitor, procedure: string, input: unknown) {
  const res = await testApp().fetch(
    new Request(`https://${APP_HOST}/api/rpc/${procedure.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${APP_HOST}`,
        cookie: who.session.cookie,
        'content-type': 'application/json',
        'x-forwarded-for': who.ip,
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const text = await res.text();
  return { status: res.status, data: (text ? JSON.parse(text).json : undefined) as unknown };
}
const ok = async <T>(res: Answer): Promise<T> => {
  const { status, data } = await res;
  expect(status, JSON.stringify(data)).toBe(200);
  return data as T;
};
const refusedWith = async (res: Answer) => {
  const { status, data } = await res;
  expect(status, JSON.stringify(data)).toBe(422);
  return (data as { data?: { issues?: unknown[] } }).data?.issues;
};
const CHANGED = [{ path: 'seen', code: 'terms_changed' }];

interface Terms {
  offer: { id: string; days: number } | null;
  price: { amount: number; currency: string; interval: string; tax: string } | null;
  seller?: string;
  total: number | null;
  priceUnknown?: true;
}
const terms = (who: Visitor, planKey: string) =>
  ok<Terms>(call(who, 'signup.terms', { planKey, seats: 2 }));
/** What a page sends back of the terms it showed. */
const seenOf = (t: Terms) => ({
  offerId: t.offer?.id ?? null,
  days: t.offer?.days ?? null,
  amount: t.price?.amount ?? null,
  currency: t.price?.currency ?? null,
  interval: t.price?.interval ?? null,
  tax: t.price?.tax ?? null,
});
const start = (who: Visitor, planKey: string, more: Input = {}) =>
  call(who, 'signup.start', {
    workspaceName: 'Price Ltd',
    subdomain: unique('p'),
    seats: 2,
    planKey,
    ...more,
  });
interface Started {
  signupId: string;
  checkoutUrl?: string;
  verify?: boolean;
}
const started = (res: Answer) => ok<Started>(res);

const storedOf = async (signupId: string) => (await platformApi().signup_get(signupId))?.priceId;
/** The amount per user in Stripe's units, and the users, of the payment page behind an address. */
function pageOf(url: string | undefined): { amount: number; seats: number } {
  const session = rig.mock.state.sessions.get(url?.split('/').at(-1) as string) as unknown as {
    _line_items: { price: string; quantity: number }[];
  };
  const [item] = session._line_items;
  const price = rig.mock.state.prices.get(item?.price as string);
  return { amount: price?.unit_amount as number, seats: item?.quantity as number };
}
/** The code mailed to a visitor since a moment. */
async function codeSince(who: Visitor, since: number): Promise<string> {
  const mail = (await readFakeInboxSince(who.email, since)).at(-1);
  return mail?.subject.match(/\b(\d{6})\b/)?.[1] as string;
}

/** Everything a start of the visitor could leave that lasts or reaches anybody. */
async function leftBy(who: Visitor, planKey: string, since: number) {
  const [row] = await sql(
    `select (select count(*)::int from platform.funnel_events f join platform.signups s
                on s.id = f.signup_id where s.email = $1) as events,
            (select count(*)::int from platform.signups s
              where s.email = $1 and (s.price_id is not null or s.trial_offer_id is not null)) as kept,
            (select coalesce(sum(uses), 0)::int from platform.trial_offers where plan_key = $2) as uses`,
    [who.email, planKey],
  );
  return {
    ...row,
    sessions: rig.mock.state.sessions.size,
    customers: rig.mock.state.customers.size,
    mails: (await readFakeInboxSince(who.email, since)).length,
  };
}

/** Runs `work` right after the signup is written: after the comparison, before its price is stored. */
function afterWritten(work: () => Promise<unknown>): void {
  const api = platformApi();
  over.api = {
    signup_create: async (input: Parameters<typeof api.signup_create>[0]) => {
      const made = await api.signup_create(input);
      await work();
      return made;
    },
  };
}

/**
 * Runs `work` right before the signup is written: after the price was read and compared. What staff do
 * here, `plan_price_hold_started` included, finds no signup of this visitor yet.
 */
function beforeWritten(work: () => Promise<unknown>): void {
  const api = platformApi();
  over.api = {
    signup_create: async (input: Parameters<typeof api.signup_create>[0]) => {
      await work();
      return api.signup_create(input);
    },
  };
}

describe('the amount charged is the amount shown (Q42.206)', () => {
  it('without an offer: the line is told with its seller and tax, stored, and is what is paid', async () => {
    const { p, shown } = await priced();
    const who = await visitor();
    const said = await terms(who, p.key);
    expect(said).toMatchObject({
      price: { amount: 900, currency: 'eur', interval: 'month', tax: 'exclusive' },
      seller: shown.sellerName,
      total: 1800,
    });
    const out = await started(start(who, p.key, { seen: seenOf(said) }));
    expect(await storedOf(out.signupId)).toBe(shown.id);
    expect(pageOf(out.checkoutUrl)).toEqual({ amount: 900, seats: 2 });
  });

  it.each(['no offer', 'a trial with a card'])(
    '%s: the price changes after the terms: terms_changed; the new terms are stored and charged',
    async (kind) => {
      const { p, dearer } = await priced();
      if (kind !== 'no offer') await offerOf(p.key, true);
      const who = await visitor();
      const old = seenOf(await terms(who, p.key));
      await p.use(dearer);
      expect(await refusedWith(start(who, p.key, { seen: old }))).toEqual(CHANGED);
      const seen = seenOf(await terms(who, p.key));
      const out = await started(start(who, p.key, { seen }));
      expect(await storedOf(out.signupId)).toBe(dearer.id);
      expect(pageOf(out.checkoutUrl).amount).toBe(1200);
    },
  );

  it('another tax at the same amount is another price', async () => {
    const { p } = await priced();
    const who = await visitor();
    const seen = seenOf(await terms(who, p.key));
    await p.sell({ amountMinor: 900, tax: 'inclusive' });
    expect(await refusedWith(start(who, p.key, { seen }))).toEqual(CHANGED);
  });

  it('the price changes while the payment page is open: the page and the payment keep the one shown', async () => {
    const { p, shown, dearer } = await priced();
    const who = await visitor();
    const seen = seenOf(await terms(who, p.key));
    const out = await started(start(who, p.key, { seen }));
    await p.use(dearer);
    await payCheckout(rig.mock, out.checkoutUrl as string);
    const signup = await platformApi().signup_get(out.signupId);
    expect(signup).toMatchObject({ status: 'provisioned', priceId: shown.id });
    const [subscription] = [...rig.mock.state.subscriptions.values()].filter(
      (s) => s.metadata.signupId === out.signupId,
    );
    expect(subscription?.items.data[0]?.price.id).toBe(shown.stripePriceId);
  });

  it('a trial that is refused after its code: coming back to pay, twice, costs the price shown', async () => {
    const { p, shown, dearer } = await priced();
    await offerOf(p.key, false);
    const who = await visitor();
    const seen = seenOf(await terms(who, p.key));
    const since = Date.now();
    const out = await started(start(who, p.key, { seen }));
    expect(out).toMatchObject({ verify: true });
    await p.use(dearer);
    // The address had its trial in the meantime: this one is refused and goes on as a paid signup.
    over.api = { signup_mark_trial: async () => null };
    const code = await codeSince(who, since);
    await ok(call(who, 'signup.verify', { signupId: out.signupId, code }));
    over.api = {};
    const back = () => ok<Started>(call(who, 'signup.status', { signupId: out.signupId }));
    const first = await back();
    expect(pageOf(first.checkoutUrl).amount).toBe(900);
    await p.sell({ amountMinor: 1500 });
    expect((await back()).checkoutUrl).toBe(first.checkoutUrl);
    expect(await storedOf(out.signupId)).toBe(shown.id);
  });

  it('O4: a trial without a card pays 14 days later what it was shown, though the price changed twice', async () => {
    const { p, shown, dearer } = await priced();
    await offerOf(p.key, false);
    const who = await visitor();
    const seen = seenOf(await terms(who, p.key));
    const since = Date.now();
    const subdomain = unique('p');
    const out = await started(start(who, p.key, { seen, subdomain }));
    await p.use(dearer);
    const code = await codeSince(who, since);
    expect(await ok(call(who, 'signup.verify', { signupId: out.signupId, code }))).toEqual({
      ok: true,
    });
    await p.sell({ amountMinor: 1500 });
    const tenantId = (await platformApi().signup_get(out.signupId))?.tenantId as string;
    await sql(
      `update platform.tenant_billing set trial_ends_at = now() - interval '1 hour'
        where tenant_id = $1::uuid`,
      [tenantId],
    );
    const host = `${subdomain}.${DOMAIN}`;
    const owner = testApp().as(await signInAs(who.email, host), host);
    const paid = await ok<{ url: string }>(
      owner.call('billing.checkout', { planKey: p.key, seats: 3 }),
    );
    expect(pageOf(paid.url)).toEqual({ amount: 900, seats: 3 });
    expect(await storedOf(out.signupId)).toBe(shown.id);
  });

  it('who sends nothing they saw gets the price of now, and that one is kept', async () => {
    const { p, shown, dearer } = await priced();
    const free = await priced();
    await offerOf(free.p.key, false);
    const who = await visitor();
    const out = await started(start(who, p.key));
    expect(await storedOf(out.signupId)).toBe(shown.id);
    expect(pageOf(out.checkoutUrl).amount).toBe(900);
    // It changes at that moment: nothing was shown, so the new one is taken, once more.
    afterWritten(() => p.use(dearer));
    const later = await started(start(who, p.key));
    expect(await storedOf(later.signupId)).toBe(dearer.id);
    expect(pageOf(later.checkoutUrl).amount).toBe(1200);
    over.api = {};
    service.asked.length = 0;
    const trial = await started(start(who, free.p.key));
    expect(await storedOf(trial.signupId)).toBe(free.shown.id);
    expect(service.asked).toEqual([]);
  });

  it('nothing a visitor sends chooses a price', async () => {
    const { p, dearer } = await priced();
    const who = await visitor();
    const real = seenOf(await terms(who, p.key));
    for (const wrong of [
      { amount: 1 },
      { amount: 1200 },
      { currency: 'usd' },
      { interval: 'year' },
    ]) {
      const res = start(who, p.key, { seen: { ...real, ...wrong } });
      expect(await refusedWith(res), JSON.stringify(wrong)).toEqual(CHANGED);
    }
    const out = await started(
      start(who, p.key, { seen: real, priceId: dearer.id, price: dearer.stripePriceId, amount: 1 }),
    );
    expect(pageOf(out.checkoutUrl).amount).toBe(900);
  });
});

describe('a change between the comparison and the storing', () => {
  it.each([
    ['no offer', null],
    ['a trial with a card', true],
    ['a trial without a card', false],
  ] as const)('%s: terms_changed, and nothing of the signup goes on', async (_, card) => {
    const { p, dearer } = await priced();
    if (card !== null) await offerOf(p.key, card);
    const who = await visitor();
    const seen = seenOf(await terms(who, p.key));
    const since = Date.now();
    const before = await leftBy(who, p.key, since);
    afterWritten(() => p.use(dearer));
    expect(await refusedWith(start(who, p.key, { seen }))).toEqual(CHANGED);
    over.api = {};
    expect(await leftBy(who, p.key, since)).toEqual(before);
    // The same address again, with the new terms.
    const now = seenOf(await terms(who, p.key));
    const out = await started(start(who, p.key, { seen: now }));
    expect(await storedOf(out.signupId)).toBe(dearer.id);
  });

  it('a signup that was refused so never gets a payment page', async () => {
    const { p, dearer } = await priced();
    const who = await visitor();
    const seen = seenOf(await terms(who, p.key));
    afterWritten(() => p.use(dearer));
    await refusedWith(start(who, p.key, { seen }));
    over.api = {};
    const [row] = await sql('select id::text from platform.signups where email = $1', [who.email]);
    const status = await ok<Started>(call(who, 'signup.status', { signupId: row?.id }));
    expect(status).toEqual({ status: 'started', host: null, handoffUrl: null });
  });

  it('the page asks again with the same entries, the subdomain too, and gets the new price', async () => {
    const { p, dearer } = await priced();
    const who = await visitor();
    const subdomain = unique('p');
    const seen = seenOf(await terms(who, p.key));
    afterWritten(() => p.use(dearer));
    expect(await refusedWith(start(who, p.key, { seen, subdomain }))).toEqual(CHANGED);
    over.api = {};
    const now = await terms(who, p.key);
    expect(now).toMatchObject({ price: { amount: 1200 }, total: 2400 });
    const out = await started(start(who, p.key, { seen: seenOf(now), subdomain }));
    expect(await storedOf(out.signupId)).toBe(dearer.id);
    expect(pageOf(out.checkoutUrl)).toEqual({ amount: 1200, seats: 2 });
    // The one left behind holds nothing and has no payment page.
    const rows = await sql(
      `select s.price_id::text as price,
              (select count(*)::int from platform.signup_checkouts c
                where c.signup_id = s.id and c.session_id is not null) as pages
         from platform.signups s where s.email = $1 and s.id <> $2::uuid`,
      [who.email, out.signupId],
    );
    expect(rows).toEqual([{ price: null, pages: 0 }]);
  });

  it('the price is read once: one question to our lines and one to the payment service', async () => {
    const { p } = await priced();
    const who = await visitor();
    const seen = seenOf(await terms(who, p.key));
    const api = platformApi();
    let lines = 0;
    let before = { lines: -1, asked: -1 };
    over.api = {
      plan_prices_in_use: (...args: Parameters<typeof api.plan_prices_in_use>) => {
        lines += 1;
        return api.plan_prices_in_use(...args);
      },
      signup_create: (input: Parameters<typeof api.signup_create>[0]) => {
        before = { lines, asked: service.asked.length };
        return api.signup_create(input);
      },
    };
    service.asked.length = 0;
    await started(start(who, p.key, { seen }));
    expect(before).toEqual({ lines: 1, asked: 1 });
  });
});

describe('a price by lookup key that staff take over', () => {
  const sold = async (amount = 1000) => {
    const p = await plan(amount);
    keyed(p.key).tax_behavior = 'exclusive';
    return p;
  };

  it('no line: nothing is stored, and it is sold at the price of its key', async () => {
    const p = await sold();
    const who = await visitor();
    const said = await terms(who, p.key);
    expect(said).not.toHaveProperty('seller');
    const out = await started(start(who, p.key, { seen: seenOf(said) }));
    expect(await storedOf(out.signupId)).toBeUndefined();
    expect(pageOf(out.checkoutUrl).amount).toBe(1000);
  });

  it('at that moment, at the same terms: the line is stored', async () => {
    const p = await sold();
    const who = await visitor();
    const seen = seenOf(await terms(who, p.key));
    let line: PlanPrice | undefined;
    afterWritten(async () => {
      line = await takeOver(p, 1000);
    });
    const out = await started(start(who, p.key, { seen }));
    expect(await storedOf(out.signupId)).toBe(line?.id);
    expect(pageOf(out.checkoutUrl).amount).toBe(1000);
  });

  it('at that moment, and another price right after it: terms_changed', async () => {
    const p = await sold();
    await offerOf(p.key, false);
    const who = await visitor();
    const seen = seenOf(await terms(who, p.key));
    const since = Date.now();
    afterWritten(async () => {
      await takeOver(p, 1000);
      await p.sell({ amountMinor: 1300 });
    });
    expect(await refusedWith(start(who, p.key, { seen }))).toEqual(CHANGED);
    expect(await readFakeInboxSince(who.email, since)).toEqual([]);
  });

  it('before the signup is written, at the same terms: the line is stored, and kept when the price changes', async () => {
    const p = await sold();
    const who = await visitor();
    const seen = seenOf(await terms(who, p.key));
    let line: PlanPrice | undefined;
    // The takeover is over, and gave its line to the signups there were, before this one exists.
    beforeWritten(async () => {
      line = await takeOver(p, 1000);
    });
    const out = await started(start(who, p.key, { seen }));
    over.api = {};
    expect(line).toBeDefined();
    expect(await storedOf(out.signupId)).toBe(line?.id);
    expect(pageOf(out.checkoutUrl).amount).toBe(1000);
    await p.sell({ amountMinor: 1300 });
    expect(await storedOf(out.signupId)).toBe(line?.id);
  });

  it.each([
    ['no offer', null],
    ['a trial with a card', true],
    ['a trial without a card', false],
  ] as const)(
    '%s: before the signup is written, and another price right after it: terms_changed, never the new price',
    async (_, card) => {
      const p = await sold();
      if (card !== null) await offerOf(p.key, card);
      const who = await visitor();
      const seen = seenOf(await terms(who, p.key));
      expect(seen.amount).toBe(1000);
      const since = Date.now();
      const before = await leftBy(who, p.key, since);
      let dearer: PlanPrice | undefined;
      beforeWritten(async () => {
        await takeOver(p, 1000);
        dearer = await p.sell({ amountMinor: 1300 });
      });
      expect(await refusedWith(start(who, p.key, { seen }))).toEqual(CHANGED);
      over.api = {};
      // No funnel event, no offer used, no payment page, no customer, no mail; and no price on what is left.
      expect(await leftBy(who, p.key, since)).toEqual(before);
      // They read the terms again: those are stored and charged.
      const now = await terms(who, p.key);
      expect(now.price?.amount).toBe(1300);
      const out = await started(start(who, p.key, { seen: seenOf(now) }));
      expect(await storedOf(out.signupId)).toBe(dearer?.id);
      if (card !== false) expect(pageOf(out.checkoutUrl).amount).toBe(1300);
    },
  );

  it('before the signup is written: who sends nothing they saw gets the line of now', async () => {
    const p = await sold();
    const who = await visitor();
    let dearer: PlanPrice | undefined;
    beforeWritten(async () => {
      await takeOver(p, 1000);
      dearer = await p.sell({ amountMinor: 1300 });
    });
    const out = await started(start(who, p.key));
    over.api = {};
    expect(await storedOf(out.signupId)).toBe(dearer?.id);
    expect(pageOf(out.checkoutUrl).amount).toBe(1300);
  });

  it('between the storing and the payment page, and another price after it: what was shown is charged', async () => {
    const p = await sold();
    const who = await visitor();
    const seen = seenOf(await terms(who, p.key));
    const api = platformApi();
    let asked = 0;
    over.api = {
      // The signup is read for its payment page; then the price changes twice.
      signup_get: async (id: string) => {
        const found = await api.signup_get(id);
        asked += 1;
        if (asked === 1) {
          await takeOver(p, 1000);
          await p.sell({ amountMinor: 1300 });
        }
        return found;
      },
    };
    const out = await started(start(who, p.key, { seen }));
    expect(pageOf(out.checkoutUrl).amount).toBe(1000);
  });

  it('a trial begun before it pays its amount after two later changes', async () => {
    const p = await sold();
    await offerOf(p.key, false);
    const who = await visitor();
    const seen = seenOf(await terms(who, p.key));
    const since = Date.now();
    const subdomain = unique('p');
    const out = await started(start(who, p.key, { seen, subdomain }));
    const code = await codeSince(who, since);
    await ok(call(who, 'signup.verify', { signupId: out.signupId, code }));
    const line = await takeOver(p, 1000);
    await p.sell({ amountMinor: 1300 });
    await p.sell({ amountMinor: 1600 });
    expect(await storedOf(out.signupId)).toBe(line.id);
    const host = `${subdomain}.${DOMAIN}`;
    const owner = testApp().as(await signInAs(who.email, host), host);
    const paid = await ok<{ url: string }>(
      owner.call('billing.checkout', { planKey: p.key, seats: 1 }),
    );
    expect(pageOf(paid.url).amount).toBe(1000);
  });
});

describe('the payment service is away', () => {
  it('no card is needed: a line is shown, compared and stored; only a price by lookup key is not known', async () => {
    const { p, shown, dearer } = await priced();
    const byKey = await plan(1000);
    await offerOf(p.key, false);
    await offerOf(byKey.key, false);
    const who = await visitor();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      service.away = true;
      const said = await terms(who, p.key);
      expect(said).toMatchObject({ price: { amount: 900 }, total: 1800, seller: shown.sellerName });
      expect(said).not.toHaveProperty('priceUnknown');
      const out = await started(start(who, p.key, { seen: seenOf(said) }));
      expect(await storedOf(out.signupId)).toBe(shown.id);
      await p.use(dearer);
      expect(await refusedWith(start(who, p.key, { seen: seenOf(said) }))).toEqual(CHANGED);

      const unknown = await terms(who, byKey.key);
      expect(unknown).toMatchObject({ price: null, priceUnknown: true });
      const going = await started(start(who, byKey.key, { seen: seenOf(unknown) }));
      expect(await storedOf(going.signupId)).toBeUndefined();
    } finally {
      log.mockRestore();
    }
  });

  it('a card or a payment is needed: the error stays', async () => {
    const { p } = await priced();
    const who = await visitor();
    const seen = seenOf(await terms(who, p.key));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      service.away = true;
      expect((await call(who, 'signup.terms', { planKey: p.key })).status).toBeGreaterThanOrEqual(
        500,
      );
      expect((await start(who, p.key, { seen })).status).toBeGreaterThanOrEqual(500);
      const rows = await sql('select 1 from platform.signups where email = $1', [who.email]);
      expect(rows).toEqual([]);
    } finally {
      log.mockRestore();
    }
  });
});

describe('a price at Stripe that is not what our line says', () => {
  it('who has to pay is refused before anything is written, with what they saw or without', async () => {
    const p = await plan();
    await p.sell({ amountMinor: 900, unlike: { unit_amount: 950 } });
    const who = await visitor();
    const seen = seenOf(await terms(who, p.key));
    const noPrice = [{ path: 'planKey', code: 'no_price' }];
    expect(await refusedWith(start(who, p.key))).toEqual(noPrice);
    expect(await refusedWith(start(who, p.key, { seen }))).toEqual(noPrice);
    expect(await sql('select 1 from platform.signups where email = $1', [who.email])).toEqual([]);
  });

  it('is neither told nor sold, and a trial without a card is promised none', async () => {
    const p = await plan();
    await p.sell({ amountMinor: 900, unlike: { unit_amount: 950 } });
    const who = await visitor();
    expect(await terms(who, p.key)).toMatchObject({ price: null, total: null });
    expect(await refusedWith(start(who, p.key))).toEqual([{ path: 'planKey', code: 'no_price' }]);
    await offerOf(p.key, false);
    const said = await terms(who, p.key);
    const out = await started(start(who, p.key, { seen: seenOf(said) }));
    expect(await storedOf(out.signupId)).toBeUndefined();
  });
});
