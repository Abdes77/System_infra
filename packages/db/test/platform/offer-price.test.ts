// Migration platform/4240 (TOF3S04, Q42.303): an offer with a price of its own. What a version may name,
// what a signup stores by it, and which price a company holds that came by an offer or went on with one.
// The calls run as `erp_client` through `platformApi()`; the database is this file's own.
import { createHash } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { platformApi } from '../../src/index.ts';
import { newTenantId as uuid, withConn } from '../../src/testing.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from '../dated/scratch.ts';

const dbs = scratchDatabases('erp_offerprice_');
let db: ScratchDb;
const PLAN = 'ofq_plan';
const OTHER = 'ofq_other';
/** Lines of the plan: in use, never in use, stopped since; one of live mode; one of another plan. */
const lines = { used: '', never: '', stopped: '', live: '', foreign: '', unfinished: '' };

const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params), db.env);
const api = () => platformApi('client', db.env);
const outcome = <T>(call: Promise<T>): Promise<T | string> =>
  call.catch((error: unknown) => String((error as { message?: unknown }).message));
/** `ok`, or the code, the message and the detail of the refusal, as the test of 4202 reads them. */
const change = (id: string, set: string, params: unknown[] = []): Promise<string> =>
  sql(`update platform.trial_offers set ${set} where id = $1::uuid`, [id, ...params]).then(
    () => 'ok',
    (error: { code?: string; message?: string; detail?: string }) =>
      [error.code, error.message, error.detail].filter(Boolean).join(' '),
  );
/** The refusal of another price on a version, which is the one of 4202 for any other column. */
const FIXED = '23514 OFFER_VERSION_FIXED price_id';
const network = (): string => createHash('sha256').update(uuid()).digest('hex');

async function line(amount: number, l: { plan?: string; live?: boolean; ready?: boolean } = {}) {
  const id = uuid();
  await sql(
    `select platform_api.plan_price_add(
       $1::uuid, $2, 'us', $3::bool, 'EUR', $4::int8, 'month', 'exclusive', null)`,
    [id, l.plan ?? PLAN, l.live ?? false, amount],
  );
  if (l.ready !== false) {
    await sql('select platform_api.plan_price_ready($1::uuid, $2)', [id, `price_${id}`]);
  }
  return id;
}
const use = (id: string) => sql('select platform_api.plan_price_use($1::uuid)', [id]);

interface Version {
  /** Its id, for two offers that name each other as the next. */
  id?: string;
  price?: string | null;
  plan?: string;
  scope?: 'campaign' | 'prospect';
  email?: string;
  card?: boolean;
  days?: number | null;
  status?: 'draft' | 'active' | 'ended';
  family?: string;
  offered?: boolean;
  nextFamily?: string;
  /** Until when it is valid; default: without a time. */
  until?: string;
}
async function version(v: Version = {}): Promise<string> {
  const id = v.id ?? uuid();
  const scope = v.scope ?? 'campaign';
  await sql(
    `insert into platform.trial_offers
       (id, scope, code, email, plan_key, days, card_required, status, family, offered, next_family,
        price_id, valid_until, created_by)
     values ($1::uuid, $2, $3, $4, $5, $6::int, $7, $8, $9::uuid, $10, $11::uuid, $12::uuid,
             $13::timestamptz, $1::uuid)`,
    [
      id,
      scope,
      scope === 'campaign' ? `ofq-${id.slice(-12)}` : null,
      scope === 'prospect' ? (v.email ?? 'nobody@example.test') : null,
      v.plan ?? PLAN,
      v.days === undefined ? 14 : v.days,
      v.card ?? false,
      v.status ?? 'active',
      v.family ?? '00000000-0000-0000-0000-000000000000',
      v.offered ?? true,
      v.nextFamily ?? null,
      v.price ?? null,
      v.until ?? null,
    ],
  );
  return id;
}
const notOffered = (id: string) =>
  sql('update platform.trial_offers set offered = false where id = $1::uuid', [id]);
interface Signup {
  id: string;
  subdomain: string;
  email: string;
}
async function signup(s: { plan?: string; status?: string; email?: string } = {}): Promise<Signup> {
  const id = uuid();
  const made = {
    id,
    subdomain: `ofq${id.replaceAll('-', '').slice(-14)}`,
    email: s.email ?? `ofq.${id.slice(-12)}@example.test`,
  };
  await sql(
    `insert into platform.signups (id, email, user_id, company_name, subdomain, plan_key, seats, status)
     values ($1::uuid, $2, $3::uuid, 'OFQ', $4, $5, 1, $6)`,
    [id, made.email, uuid(), made.subdomain, s.plan ?? PLAN, s.status ?? 'started'],
  );
  return made;
}
const priceOf = async (s: Signup) =>
  (await sql('select price_id::text as id from platform.signups where id = $1::uuid', [s.id]))[0]
    ?.id;

/** A company that signed up on this version without a card, with this price stored by the offer or the plan. */
async function company(offer: string, price: { offer?: string; plan?: string } = {}) {
  const s = await signup();
  if (price.offer) expect(await api().signup_set_offer_price(s.id, offer, price.offer)).toBe(true);
  if (price.plan) expect(await api().signup_set_price(s.id, price.plan)).toBe(true);
  await api().signup_set_offer(s.id, offer);
  expect(await api().signup_mark_trial(s.id, network())).toBe(true);
  return api().provision_tenant(s.id, uuid(), uuid(), `${s.subdomain}.ofq.test`);
}
const held = async (tenantId: string, live = false) =>
  (await api().tenant_held_price(tenantId, live))?.id ?? null;

beforeAll(async () => {
  db = await dbs.createMigrated();
  await sql(
    `insert into platform.plans (key, name, public) values ($1, 'OFQ', false), ($2, 'OFQ other', false)`,
    [PLAN, OTHER],
  );
  lines.stopped = await line(700);
  await use(lines.stopped);
  lines.used = await line(900);
  await use(lines.used);
  lines.never = await line(500);
  lines.live = await line(600, { live: true });
  lines.foreign = await line(800, { plan: OTHER });
  lines.unfinished = await line(400, { ready: false });
}, SCRATCH_TIMEOUT_MS);

describe('the price of a version (4240)', () => {
  it('is a finished line of its plan, in use or not', async () => {
    for (const name of ['used', 'never', 'stopped', 'live'] as const) {
      const offer = await version({ price: lines[name] });
      expect(await api().offer_price(offer), name).toEqual(await api().plan_price_get(lines[name]));
    }
    expect(await outcome(version({ price: lines.foreign }))).toBe('OFFER_PRICE_PLAN');
    expect(await outcome(version({ price: lines.unfinished }))).toBe('OFFER_PRICE_NOT_READY');
    expect(await outcome(version({ price: uuid() }))).toContain('foreign key');
  });

  it('never changes on a version that is not a draft: not to another, not to none, not from none, not under another plan', async () => {
    const [priced, ended, plain] = [
      await version({ price: lines.never }),
      await version({ price: lines.never, status: 'ended' }),
      await version(),
    ];
    for (const id of [priced, ended]) {
      expect(await change(id, 'price_id = $2::uuid', [lines.used])).toBe(FIXED);
      expect(await change(id, 'price_id = null')).toBe(FIXED);
      // Beside a column that may change, and in a statement that would make the row a draft again.
      expect(await change(id, 'uses = uses + 1, price_id = null')).toBe(FIXED);
      expect(await change(id, `status = 'draft', price_id = $2::uuid`, [lines.used])).toBe(FIXED);
      // The value it has is no change.
      expect(await change(id, 'price_id = $2::uuid', [lines.never])).toBe('ok');
    }
    expect(await change(plain, 'price_id = $2::uuid', [lines.used])).toBe(FIXED);
    // The other way to write a row that is there.
    const again = `insert into platform.trial_offers
        (id, scope, code, plan_key, days, card_required, price_id, created_by)
      select id, scope, code, plan_key, days, card_required, $2::uuid, created_by
        from platform.trial_offers where id = $1::uuid
      on conflict (id) do update set price_id = excluded.price_id`;
    expect(await outcome(sql(again, [priced, lines.used]))).toBe('OFFER_VERSION_FIXED');
    expect(await change(priced, 'plan_key = $2', [OTHER])).toBe(
      '23514 OFFER_VERSION_FIXED plan_key',
    );
    expect(await change(plain, 'plan_key = $2', [OTHER])).toBe(
      '23514 OFFER_VERSION_FIXED plan_key',
    );
    // Everything that is counted or ended on a version goes on as before.
    expect(await change(priced, `uses = uses + 1, status = 'ended'`)).toBe('ok');
    expect((await api().offer_price(priced))?.id).toBe(lines.never);
    expect((await api().offer_price(ended))?.id).toBe(lines.never);
    expect(await api().offer_price(plain)).toBeNull();
  });

  it('a draft may get another price, none, or its first one; what it names is checked, and the statement that publishes it changes none', async () => {
    const draft = await version({ price: lines.never, status: 'draft' });
    const price = 'price_id = $2::uuid';
    expect(await change(draft, price, [lines.used])).toBe('ok');
    expect(await change(draft, 'price_id = null')).toBe('ok');
    expect(await change(draft, price, [lines.stopped])).toBe('ok');
    expect(await change(draft, price, [lines.foreign])).toBe('P0001 OFFER_PRICE_PLAN');
    expect(await change(draft, price, [lines.unfinished])).toBe('P0001 OFFER_PRICE_NOT_READY');
    // Another plan takes a price of that plan with it.
    expect(await change(draft, 'plan_key = $2', [OTHER])).toBe('P0001 OFFER_PRICE_PLAN');
    const both = 'plan_key = $2, price_id = $3::uuid';
    expect(await change(draft, both, [OTHER, lines.foreign])).toBe('ok');
    expect(await change(draft, both, [PLAN, lines.stopped])).toBe('ok');
    expect(await change(draft, `status = 'active', ${price}`, [lines.used])).toBe(FIXED);
    expect(await api().offer_price(draft)).toBeNull();
    expect(await change(draft, `status = 'active'`)).toBe('ok');
    expect(await change(draft, price, [lines.used])).toBe(FIXED);
    expect((await api().offer_price(draft))?.id).toBe(lines.stopped);
  });

  it('offer_price: also of an older version and an ended one; none of a draft, of a version without one, of no version', async () => {
    const old = await version({ price: lines.never, offered: false });
    const now = await version({ price: lines.used, family: old });
    expect((await api().offer_price(old))?.id).toBe(lines.never);
    expect((await api().offer_price(now))?.id).toBe(lines.used);
    expect(
      await api().offer_price(await version({ price: lines.never, status: 'draft' })),
    ).toBeNull();
    expect(await api().offer_price(await version())).toBeNull();
    expect(await api().offer_price(uuid())).toBeNull();
  });
});

describe('signup_set_offer_price', () => {
  it('stores the line because the version names it, in use or not, once', async () => {
    for (const name of ['used', 'never', 'stopped'] as const) {
      const offer = await version({ price: lines[name] });
      const s = await signup();
      expect(await api().signup_set_offer_price(s.id, offer, lines[name]), name).toBe(true);
      expect(await priceOf(s)).toBe(lines[name]);
      expect(await api().signup_set_offer_price(s.id, offer, lines[name]), 'again').toBe(true);
    }
    // The plan's own rule stays: a line that is not in use is not stored without an offer.
    const s = await signup();
    expect(await api().signup_set_price(s.id, lines.never)).toBe(false);
    expect(await priceOf(s)).toBeNull();
  });

  it('false, and nothing is written: another line, no line, a draft, an ended one, one out of time, another plan or address, another price, not started', async () => {
    const offer = await version({ price: lines.never });
    const cases: [string, Signup, string, string][] = [
      ['a line the version does not name', await signup(), offer, lines.used],
      ['a version without a price', await signup(), await version(), lines.used],
      [
        'a draft',
        await signup(),
        await version({ price: lines.never, status: 'draft' }),
        lines.never,
      ],
      [
        'ended',
        await signup(),
        await version({ price: lines.never, status: 'ended' }),
        lines.never,
      ],
      [
        'out of time: `signup_set_offer` would refuse the offer',
        await signup(),
        await version({ price: lines.never, until: '2020-01-01T00:00:00Z' }),
        lines.never,
      ],
      ['another plan', await signup({ plan: OTHER }), offer, lines.never],
      [
        'the offer of another address',
        await signup(),
        await version({ price: lines.never, scope: 'prospect' }),
        lines.never,
      ],
      ['paid', await signup({ status: 'paid' }), offer, lines.never],
      ['no such version', await signup(), uuid(), lines.never],
    ];
    for (const [name, s, version_, price] of cases) {
      expect(await api().signup_set_offer_price(s.id, version_, price), name).toBe(false);
      expect(await priceOf(s), name).toBeNull();
    }
    const s = await signup();
    expect(await api().signup_set_price(s.id, lines.used)).toBe(true);
    expect(await api().signup_set_offer_price(s.id, offer, lines.never)).toBe(false);
    expect(await priceOf(s)).toBe(lines.used);
    expect(await api().signup_set_offer_price(uuid(), offer, lines.never)).toBe(false);
  });

  it('a prospect offer: whoever it is for, however they write their address; and a version with a time to come', async () => {
    const s = await signup({ email: `Ofq.${uuid().slice(-12)}@Example.test` });
    const offer = await version({
      price: lines.never,
      scope: 'prospect',
      email: s.email.toLowerCase(),
      until: '2999-01-01T00:00:00Z',
    });
    expect(await api().signup_set_offer_price(s.id, offer, lines.never)).toBe(true);
    expect(await priceOf(s)).toBe(lines.never);
  });
});

describe('the price a company holds that came by an offer', () => {
  it("the offer's, also when the plan's price changed since and the offer has a new version", async () => {
    const offer = await version({ price: lines.never });
    const tenantId = await company(offer, { offer: lines.never });
    expect(await held(tenantId)).toBe(lines.never);
    await notOffered(offer);
    await version({ price: lines.used, family: offer });
    expect(await held(tenantId)).toBe(lines.never);
    expect(await held(tenantId, true), 'of the other mode').toBeNull();
  });

  it("what the signup stored decides, not what its offer names: the plan's price stays the plan's, and no price is none", async () => {
    const plain = await version();
    const priced = () => version({ price: lines.never, nextFamily: plain });
    const own = await company(await priced(), { plan: lines.used });
    expect(await held(own)).toBe(lines.used);
    // It was the plan's, so it is kept when the offer is left.
    await api().tenant_take_offer(own, plain);
    expect(await held(own)).toBe(lines.used);
    expect(await held(await company(await priced()))).toBeNull();
  });

  it('left and come back: on the version it came by its price again, on a newer one what that one names, never the old one', async () => {
    const [first, other] = [uuid(), uuid()];
    await version({ id: first, price: lines.never, days: null, nextFamily: other });
    await version({ id: other, days: null, nextFamily: first });
    const tenantId = await company(first, { offer: lines.never });
    const goOn = (versionId: string) => api().tenant_take_offer(tenantId, versionId);
    await goOn(other);
    expect(await held(tenantId)).toBeNull();
    await goOn(first);
    expect(await held(tenantId)).toBe(lines.never);
    // The offer gets a version without a price: whoever goes on with that one pays the plan's price.
    await goOn(other);
    await notOffered(first);
    const plain = await version({ family: first, days: null, nextFamily: other });
    await goOn(plain);
    expect(await held(tenantId)).toBeNull();
    // And one with another price: that one.
    await goOn(other);
    await notOffered(plain);
    await goOn(
      await version({ family: first, days: null, nextFamily: other, price: lines.stopped }),
    );
    expect(await held(tenantId)).toBe(lines.stopped);
  });

  it('goes on with another offer: its price when it has one; else none of the offer it left, and its own of the plan', async () => {
    const plain = await version();
    const priced = await version({ price: lines.stopped });
    const came = (next: string, price: string | null) => version({ price, nextFamily: next });

    // From an offer with a price to one without: the price ended with the offer.
    const left = await company(await came(plain, lines.never), { offer: lines.never });
    await api().tenant_take_offer(left, plain);
    expect(await held(left)).toBeNull();

    // Whose signup had the plan's price keeps that.
    const kept = await company(await came(plain, null), { plan: lines.used });
    await api().tenant_take_offer(kept, plain);
    expect(await held(kept)).toBe(lines.used);

    // Onto an offer with a price: that one, whatever the signup had.
    for (const from of [
      await company(await came(priced, lines.never), { offer: lines.never }),
      await company(await came(priced, null), { plan: lines.used }),
      await company(await came(priced, null)),
    ]) {
      await api().tenant_take_offer(from, priced);
      expect(await held(from)).toBe(lines.stopped);
      expect(await held(from, true)).toBeNull();
      // Only while the company is on the plan of that offer.
      await sql('update platform.tenants set plan_key = $2 where id = $1::uuid', [from, OTHER]);
      expect(await held(from)).toBeNull();
    }
  });

  it('never after a subscription, and only of the present plan', async () => {
    const offer = await version({ price: lines.never });
    const tenantId = await company(offer, { offer: lines.never });
    await sql('update platform.tenants set plan_key = $2 where id = $1::uuid', [tenantId, OTHER]);
    expect(await held(tenantId)).toBeNull();
    await sql('update platform.tenants set plan_key = $2 where id = $1::uuid', [tenantId, PLAN]);
    expect(await held(tenantId)).toBe(lines.never);
    await sql(
      `insert into auth.organization (id, name, slug, created_at) values ($1::uuid, 'OFQ', $2, now())
       on conflict (id) do nothing`,
      [tenantId, `ofq-${tenantId}`],
    );
    await sql(
      `insert into auth.subscription (id, plan, reference_id, status) values ($1::uuid, $2, $3::uuid, 'canceled')`,
      [uuid(), PLAN, tenantId],
    );
    expect(await held(tenantId)).toBeNull();
  });
});
