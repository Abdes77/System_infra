// Migration platform/4245 (TOF3S06, Q42.304): another price of its plan for one company. What a row says and
// who may write it, which price a company holds with one, and what becomes of it when the price a company
// pays is noted. Staff's writes run as `erp_admin`, the client's calls as `erp_client` through
// `platformApi()`; the database is this file's own.
import { beforeAll, describe, expect, it } from 'vitest';
import { platformApi } from '../../src/index.ts';
import { newTenantId as uuid, withConn } from '../../src/testing.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from '../dated/scratch.ts';

const dbs = scratchDatabases('erp_priceforone_');
let db: ScratchDb;
const PLAN = 'pfo_plan';
const OTHER = 'pfo_other';
const DAY = 86_400_000;
/** Lines of the plan by their amount; of the other mode, of another plan, unfinished. */
const lines = {
  low: '',
  mid: '',
  high: '',
  year: '',
  dollar: '',
  inclusive: '',
  live: '',
  foreign: '',
  unfinished: '',
};
const STAFF = uuid();

type Role = 'migrator' | 'admin' | 'client';
const as = (role: Role, text: string, params: unknown[] = []) =>
  withConn(role, 'platform', (c) => c.query(text, params), db.env);
const sql = (text: string, params: unknown[] = []) => as('migrator', text, params);
const api = () => platformApi('client', db.env);
/** `ok`, or the code and the message of the refusal. */
const outcome = (call: Promise<unknown>): Promise<string> =>
  call.then(
    () => 'ok',
    (error: { code?: string; message?: string }) => `${error.code} ${error.message}`,
  );

interface LineInput {
  plan?: string;
  live?: boolean;
  ready?: boolean;
  currency?: string;
  interval?: string;
  tax?: string;
}
async function line(amount: number, l: LineInput = {}): Promise<string> {
  const id = uuid();
  await sql(
    `select platform_api.plan_price_add(
       $1::uuid, $2, 'us', $3::bool, $4, $5::int8, $6, $7, null)`,
    [
      id,
      l.plan ?? PLAN,
      l.live ?? false,
      l.currency ?? 'EUR',
      amount,
      l.interval ?? 'month',
      l.tax ?? 'exclusive',
    ],
  );
  if (l.ready !== false) {
    await sql('select platform_api.plan_price_ready($1::uuid, $2)', [id, `price_${id}`]);
  }
  return id;
}

/** A company without a signup; with `signup` the one it came from stored that line. */
async function company(c: { plan?: string; signup?: string } = {}): Promise<string> {
  const id = uuid();
  const name = `pfo${id.replaceAll('-', '').slice(-14)}`;
  await sql(
    `insert into platform.tenants (id, subdomain, name, region, database_id, plan_key)
     values ($1::uuid, $2, 'PFO', 'eu', 'main', $3)`,
    [id, name, c.plan ?? PLAN],
  );
  await sql(
    `insert into auth.organization (id, name, slug, created_at) values ($1::uuid, 'PFO', $2, now())`,
    [id, name],
  );
  if (c.signup) {
    await sql(
      `insert into platform.signups
         (id, email, user_id, company_name, subdomain, plan_key, seats, status, tenant_id, price_id)
       values ($1::uuid, $2, $3::uuid, 'PFO', $4, $5, 1, 'provisioned', $6::uuid, $7::uuid)`,
      [uuid(), `${name}@example.test`, uuid(), name, PLAN, id, c.signup],
    );
  }
  return id;
}
/** A subscription of the company; `days` since its period began. Answers its Stripe id. */
async function subscribe(tenantId: string, status = 'active', days = 1): Promise<string> {
  const id = `sub_${uuid()}`;
  await sql(
    `insert into auth.subscription
       (id, plan, reference_id, stripe_subscription_id, status, seats, period_start)
     values ($1::uuid, $2, $3::uuid, $4, $5, 1, now() - make_interval(days => $6::int))`,
    [uuid(), PLAN, tenantId, id, status, days],
  );
  return id;
}
const statusOf = (subscription: string, status: string) =>
  sql('update auth.subscription set status = $2 where stripe_subscription_id = $1', [
    subscription,
    status,
  ]);
const onPlan = (tenantId: string, plan: string) =>
  sql('update platform.tenants set plan_key = $2 where id = $1::uuid', [tenantId, plan]);

const GIVE = `insert into platform.tenant_prices
    (id, tenant_id, price_id, was_price_id, stripe_subscription_id, reason, given_by, not_before)
  values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7::uuid, $8::timestamptz)`;
interface Given {
  subscription?: string;
  was?: string;
  notBefore?: string;
  reason?: string;
  role?: Role;
}
/** Staff's row, as `tenants.price.give` writes it. */
async function give(tenantId: string, price: string, g: Given = {}): Promise<string> {
  const id = uuid();
  await as(g.role ?? 'admin', GIVE, [
    id,
    tenantId,
    price,
    g.was ?? null,
    g.subscription ?? null,
    g.reason ?? 'They asked for it',
    STAFF,
    g.notBefore ?? null,
  ]);
  return id;
}
const endAs = (id: string, why: string) =>
  as(
    'admin',
    'update platform.tenant_prices set ended_at = now(), ended_why = $2 where id = $1::uuid',
    [id, why],
  );
interface Row {
  subscription: string | null;
  not_before: Date | null;
  told: boolean;
  applied: boolean;
  why: string | null;
}
async function rowOf(id: string): Promise<Row> {
  const [row] = await sql(
    `select stripe_subscription_id as subscription, not_before, told_at is not null as told,
            applied_at is not null as applied, ended_why as why
       from platform.tenant_prices where id = $1::uuid`,
    [id],
  );
  return row as unknown as Row;
}
/** `open`, `applied`, or why it ended. */
const stateOf = async (id: string) => {
  const row = await rowOf(id);
  return row.why ?? (row.applied ? 'applied' : 'open');
};
const held = async (tenantId: string, live = false) =>
  (await api().tenant_held_price(tenantId, live))?.id ?? null;
const heldBy = async (tenantId: string, live = false) =>
  (
    await as('admin', 'select * from platform.tenant_held_line($1::uuid, $2::bool)', [
      tenantId,
      live,
    ])
  ).map((r) => r.held_by);
const note = (tenantId: string, price: string | null) => api().tenant_price_note(tenantId, price);
const noted = async (tenantId: string) =>
  (
    await sql(
      'select price_id::text as id from platform.tenant_billing where tenant_id = $1::uuid',
      [tenantId],
    )
  )[0]?.id ?? null;

beforeAll(async () => {
  db = await dbs.createMigrated();
  await sql(
    `insert into platform.plans (key, name, public) values ($1, 'PFO', false), ($2, 'PFO other', false)`,
    [PLAN, OTHER],
  );
  lines.low = await line(500);
  lines.mid = await line(900);
  lines.high = await line(1200);
  lines.year = await line(900, { interval: 'year' });
  lines.dollar = await line(900, { currency: 'USD' });
  lines.inclusive = await line(900, { tax: 'inclusive' });
  lines.live = await line(600, { live: true });
  lines.foreign = await line(800, { plan: OTHER });
  lines.unfinished = await line(400, { ready: false });
}, SCRATCH_TIMEOUT_MS);

describe('a price given (4245)', () => {
  it('one is open per company: of 20 at once one is written, and another only once that one is over', async () => {
    const tenantId = await company();
    const all = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        outcome(give(tenantId, i % 2 ? lines.low : lines.high, { reason: `Try ${i}` })),
      ),
    );
    expect(all.filter((o) => o === 'ok')).toHaveLength(1);
    expect(all.filter((o) => o !== 'ok').every((o) => o.startsWith('23505 '))).toBe(true);
    const [row] = await sql(
      'select id::text as id from platform.tenant_prices where tenant_id = $1::uuid',
      [tenantId],
    );
    await endAs(String(row?.id), 'replaced');
    const second = await give(tenantId, lines.mid);
    expect(await outcome(give(tenantId, lines.low))).toContain('23505');
    expect(await stateOf(second)).toBe('open');
    // Another company is not in its way.
    await give(await company(), lines.low);
  });

  it('only a finished line of the company’s present plan, for its own running subscription or for none, and nothing done yet', async () => {
    const [payer, free, unpaid] = [await company(), await company(), await company()];
    const [own, debt] = [await subscribe(payer), await subscribe(unpaid, 'unpaid')];
    const refused = async (...args: Parameters<typeof give>) => outcome(give(...args));
    expect(await refused(free, lines.foreign)).toContain('TENANT_PRICE_PLAN');
    expect(await refused(free, lines.unfinished)).toContain('TENANT_PRICE_NOT_READY');
    expect(await refused(free, uuid())).toContain('23503');
    expect(await refused(uuid(), lines.low)).toMatch(/^23503|TENANT_PRICE_PLAN/);
    // The subscription of another company, one that does not run, and none named although one runs.
    for (const [tenantId, subscription] of [
      [free, own],
      [unpaid, debt],
      [payer, undefined],
      [free, 'sub_nobody'],
    ] as const) {
      expect(
        await refused(tenantId, lines.low, subscription ? { subscription } : {}),
        String(subscription),
      ).toContain('TENANT_PRICE_SUBSCRIPTION');
    }
    for (const reason of ['', 'x'.repeat(501)]) {
      expect(await refused(free, lines.low, { reason })).toContain('23514');
    }
    for (const column of ['told_at', 'applied_at']) {
      const insert = `insert into platform.tenant_prices
          (id, tenant_id, price_id, reason, given_by, ${column})
        values ($1::uuid, $2::uuid, $3::uuid, 'x', $4::uuid, now())`;
      expect(await outcome(as('admin', insert, [uuid(), free, lines.low, STAFF]))).toContain(
        'TENANT_PRICE_NEW',
      );
    }
    await give(payer, lines.low, { subscription: own });
    await give(unpaid, lines.low);
  });

  it('what was given never changes, to the owner of the table too, and a row that is over stays as it ended', async () => {
    const tenantId = await company();
    const id = await give(tenantId, lines.low, { was: lines.mid });
    const set = (what: string, params: unknown[] = []) =>
      outcome(
        sql(`update platform.tenant_prices set ${what} where id = $1::uuid`, [id, ...params]),
      );
    const other = await company();
    for (const [what, params] of [
      ['id = $2::uuid', [uuid()]],
      ['tenant_id = $2::uuid', [other]],
      ['price_id = $2::uuid', [lines.high]],
      ['was_price_id = $2::uuid', [lines.high]],
      ['was_price_id = null', []],
      ['reason = $2', ['Another one']],
      ['given_by = $2::uuid', [uuid()]],
      [`given_at = now() + interval '1 day'`, []],
    ] as const) {
      expect(await set(what, [...params]), what).toContain('23001');
    }
    // Told once; when it may count is counted anew from that.
    expect(await set('told_at = now(), not_before = now()')).toBe('ok');
    expect(await set('told_at = null')).toContain('23001');
    expect(await set(`told_at = now() + interval '1 hour'`)).toContain('23001');
    expect(await set(`ended_at = now()`), 'without why').toContain('23514');
    expect(await set(`ended_at = now(), ended_why = 'because'`)).toContain('23514');
    expect(await set(`applied_at = now(), ended_at = now(), ended_why = 'replaced'`)).toContain(
      '23514',
    );
    expect(await set(`ended_at = now(), ended_why = 'taken_back'`)).toBe('ok');
    for (const what of [
      'ended_at = null, ended_why = null',
      `ended_why = 'replaced'`,
      'not_before = null',
      'applied_at = now()',
      `stripe_subscription_id = 'sub_x'`,
    ]) {
      expect(await set(what), what).toContain('23001');
    }
  });

  it('a mail that was on its way is noted on a row that is over, once', async () => {
    const id = await give(await company(), lines.low);
    await endAs(id, 'replaced');
    const told = `update platform.tenant_prices set told_at = now() where id = $1::uuid`;
    expect(await outcome(sql(told, [id]))).toBe('ok');
    const again = `update platform.tenant_prices set told_at = now() + interval '1 day' where id = $1::uuid`;
    expect(await outcome(sql(again, [id]))).toContain('23001');
  });

  it('a row goes only with its company', async () => {
    const tenantId = await company();
    await give(tenantId, lines.low);
    const remove = 'delete from platform.tenant_prices where tenant_id = $1::uuid';
    expect(await outcome(as('admin', remove, [tenantId]))).toContain('23001');
    expect(await outcome(sql(remove, [tenantId]))).toContain('23001');
    expect(await outcome(sql('truncate platform.tenant_prices'))).toContain('23001');
    await withConn(
      'migrator',
      'platform',
      async (c) => {
        await c.query('begin');
        await c.query('delete from auth.organization where id = $1::uuid', [tenantId]);
        await c.query(remove, [tenantId]);
        await c.query('delete from platform.tenants where id = $1::uuid', [tenantId]);
        await c.query('commit');
      },
      db.env,
    );
    expect(
      await sql('select 1 from platform.tenant_prices where tenant_id = $1::uuid', [tenantId]),
    ).toEqual([]);
  });

  it('the client’s role has nothing on the table and its helpers; staff’s role writes only what it ends', async () => {
    const tenantId = await company();
    const id = await give(tenantId, lines.low, { reason: 'Secret reason' });
    for (const text of [
      'select 1 from platform.tenant_prices',
      'delete from platform.tenant_prices',
      `update platform.tenant_prices set ended_at = now(), ended_why = 'replaced'`,
      `select * from platform.tenant_held_line('${tenantId}', false)`,
      `select platform.tenant_price_over('${tenantId}', null)`,
      `select platform.tenant_subscription_now('${tenantId}')`,
      `select platform.tenant_price_not_before('${lines.low}', 1, 'EUR', 'month', 'exclusive')`,
    ]) {
      expect(await outcome(as('client', text)), text).toContain('42501');
    }
    for (const column of [
      'reason',
      'price_id',
      'stripe_subscription_id',
      'tenant_id',
      'given_by',
    ]) {
      const same = `update platform.tenant_prices set ${column} = ${column} where id = $1::uuid`;
      expect(await outcome(as('admin', same, [id])), column).toContain('42501');
    }
    expect(await outcome(as('admin', 'truncate platform.tenant_prices'))).toContain('42501');
    // What the client's role is answered: a price line, by no word why or by whom it was given.
    const answer = await as(
      'client',
      'select * from platform_api.tenant_held_price($1::uuid, false)',
      [tenantId],
    );
    expect(answer).toHaveLength(1);
    expect(JSON.stringify(answer)).not.toMatch(new RegExp(`Secret|${STAFF}|${tenantId}|${id}`));
    expect(
      await as('client', 'select * from platform_api.plan_price_get($1::uuid)', [lines.low]),
    ).toEqual(answer);
  });
});

describe('from when a price may count', () => {
  /** In days from now, rounded; null: at once. */
  const days = async (
    price: string,
    paid: [amount: number | null, currency?: string, interval?: string, tax?: string],
  ) => {
    const [amount, currency = 'EUR', interval = 'month', tax = 'exclusive'] = paid;
    const [row] = await as(
      'admin',
      `select platform.tenant_price_not_before($1::uuid, $2::int8, $3, $4, $5) as at`,
      [price, amount, currency, interval, tax],
    );
    const at = row?.at as Date | null;
    return at && Math.round((at.getTime() - Date.now()) / DAY);
  };

  it('at once when it is not higher, else 14 days from now; what cannot be compared counts as higher', async () => {
    expect(await days(lines.mid, [901])).toBeNull();
    expect(await days(lines.mid, [900])).toBeNull();
    expect(await days(lines.mid, [899])).toBe(14);
    expect(await days(lines.mid, [null])).toBe(14);
    expect(await days(lines.mid, [5000, 'USD'])).toBe(14);
    expect(await days(lines.mid, [5000, 'EUR', 'year'])).toBe(14);
  });

  it('tax that comes on top of an amount that held it makes the price higher', async () => {
    expect(await days(lines.mid, [900, 'EUR', 'month', 'inclusive'])).toBe(14);
    expect(await days(lines.mid, [900, 'EUR', 'month', 'unspecified'])).toBe(14);
    expect(await days(lines.inclusive, [900])).toBeNull();
    expect(await days(lines.inclusive, [900, 'EUR', 'month', 'inclusive'])).toBeNull();
  });
});

describe('the price a company without a subscription holds', () => {
  it('the one given, then that of its offer, then that of its signup; each says where it comes from', async () => {
    const offer = uuid();
    await sql(
      `insert into platform.trial_offers
         (id, scope, code, plan_key, days, card_required, price_id, created_by)
       values ($1::uuid, 'campaign', $2, $3, 14, false, $4::uuid, $1::uuid)`,
      [offer, `pfo-${offer.slice(-12)}`, PLAN, lines.high],
    );
    const tenantId = await company({ signup: lines.mid });
    expect([await held(tenantId), await heldBy(tenantId)]).toEqual([lines.mid, ['signup']]);
    await sql(
      `insert into platform.tenant_billing (tenant_id, trial_offer_id, offer_taken_at)
       values ($1::uuid, $2::uuid, now())`,
      [tenantId, offer],
    );
    expect([await held(tenantId), await heldBy(tenantId)]).toEqual([lines.high, ['offer']]);
    const id = await give(tenantId, lines.low);
    expect([await held(tenantId), await heldBy(tenantId)]).toEqual([lines.low, ['given']]);
    await endAs(id, 'taken_back');
    expect([await held(tenantId), await heldBy(tenantId)]).toEqual([lines.high, ['offer']]);
  });

  it('a signup at the price of its own offer holds it by the offer', async () => {
    const offer = uuid();
    await sql(
      `insert into platform.trial_offers
         (id, scope, code, plan_key, days, card_required, price_id, created_by)
       values ($1::uuid, 'campaign', $2, $3, 14, false, $4::uuid, $1::uuid)`,
      [offer, `pfo-${offer.slice(-12)}`, PLAN, lines.high],
    );
    const tenantId = await company({ signup: lines.high });
    await sql('update platform.signups set trial_offer_id = $2::uuid where tenant_id = $1::uuid', [
      tenantId,
      offer,
    ]);
    await sql(
      'insert into platform.tenant_billing (tenant_id, trial_offer_id) values ($1::uuid, $2::uuid)',
      [tenantId, offer],
    );
    expect([await held(tenantId), await heldBy(tenantId)]).toEqual([lines.high, ['offer']]);
  });

  it('only on the plan and in the mode of the line given; else what it held before', async () => {
    const tenantId = await company({ signup: lines.mid });
    await give(tenantId, lines.live);
    expect(await held(tenantId)).toBe(lines.mid);
    expect(await held(tenantId, true)).toBe(lines.live);
    await onPlan(tenantId, OTHER);
    expect([await held(tenantId), await held(tenantId, true)]).toEqual([null, null]);
    // Back on the plan it holds what it held before staff gave it a price: that one is over.
    await onPlan(tenantId, PLAN);
    expect([await held(tenantId), await held(tenantId, true)]).toEqual([lines.mid, null]);
  });

  it('a former customer holds the one given and nothing else', async () => {
    const tenantId = await company({ signup: lines.mid });
    const subscription = await subscribe(tenantId, 'canceled');
    expect(await held(tenantId)).toBeNull();
    await give(tenantId, lines.low);
    expect(await held(tenantId)).toBe(lines.low);
    // While one runs the price is the subscription's.
    for (const status of ['active', 'trialing', 'past_due']) {
      await statusOf(subscription, status);
      expect(await held(tenantId), status).toBeNull();
    }
  });

  it('a former customer that had gone on with an offer before it bought holds the price of that offer no more', async () => {
    const offer = uuid();
    await sql(
      `insert into platform.trial_offers
         (id, scope, code, plan_key, days, card_required, price_id, created_by)
       values ($1::uuid, 'campaign', $2, $3, 14, false, $4::uuid, $1::uuid)`,
      [offer, `pfo-${offer.slice(-12)}`, PLAN, lines.low],
    );
    const tenantId = await company({ signup: lines.mid });
    await sql(
      `insert into platform.tenant_billing (tenant_id, trial_offer_id, offer_taken_at)
       values ($1::uuid, $2::uuid, now())`,
      [tenantId, offer],
    );
    expect(await held(tenantId)).toBe(lines.low);
    const subscription = await subscribe(tenantId);
    for (const status of ['active', 'unpaid', 'canceled']) {
      await statusOf(subscription, status);
      expect(await held(tenantId), status).toBeNull();
    }
  });

  it('a row given for a subscription is never answered: not while that runs, nor when it is over, before and after the note', async () => {
    const tenantId = await company({ signup: lines.mid });
    const first = await subscribe(tenantId);
    const id = await give(tenantId, lines.low, { subscription: first });
    expect(await held(tenantId)).toBeNull();
    await statusOf(first, 'canceled');
    expect(await stateOf(id)).toBe('open');
    expect(await held(tenantId)).toBeNull();
    await subscribe(tenantId);
    await note(tenantId, lines.low);
    // Its own price was noted, but of another subscription.
    expect(await stateOf(id)).toBe('subscription_over');
    await sql(`update auth.subscription set status = 'canceled' where reference_id = $1::uuid`, [
      tenantId,
    ]);
    expect(await held(tenantId)).toBeNull();
  });
});

describe('the company leaves the plan of the price given', () => {
  it('the row ends in that moment, whoever changes the plan, and not by the same plan written again', async () => {
    for (const role of ['admin', 'migrator'] as const) {
      const [tenantId, other] = [await company(), await company()];
      const [id, beside] = [await give(tenantId, lines.low), await give(other, lines.low)];
      const change = (plan: string) =>
        as(role, 'update platform.tenants set plan_key = $2 where id = $1::uuid', [tenantId, plan]);
      await change(PLAN);
      expect(await stateOf(id)).toBe('open');
      await change(OTHER);
      expect([await stateOf(id), await stateOf(beside)]).toEqual(['plan_changed', 'open']);
      // Another one can be given at once, of the plan it is on now.
      await give(tenantId, lines.foreign);
      expect(await held(tenantId)).toBe(lines.foreign);
    }
  });

  it('one given for a subscription that is over was over before', async () => {
    const tenantId = await company();
    const first = await subscribe(tenantId);
    const id = await give(tenantId, lines.low, { subscription: first });
    await statusOf(first, 'canceled');
    await onPlan(tenantId, OTHER);
    expect(await stateOf(id)).toBe('subscription_over');
  });

  it('one that was applied stays as it is', async () => {
    const tenantId = await company();
    const id = await give(tenantId, lines.low);
    const bought = await subscribe(tenantId);
    await note(tenantId, lines.low);
    await api().tenant_price_applied(tenantId, id, bought);
    await onPlan(tenantId, OTHER);
    expect(await stateOf(id)).toBe('applied');
  });

  it('the plan is bought again at the price of now: nothing that was given before is due for it', async () => {
    const tenantId = await company({ signup: lines.mid });
    const id = await give(tenantId, lines.high);
    await onPlan(tenantId, OTHER);
    await onPlan(tenantId, PLAN);
    await subscribe(tenantId);
    await note(tenantId, lines.mid);
    expect(await rowOf(id)).toMatchObject({ subscription: null, why: 'plan_changed' });
  });
});

describe('when the price a company pays is noted', () => {
  // A note names no subscription, so since 4246 (TOF3S07) it has the row looked at and applies nothing: who read
  // the subscription at Stripe says that it is applied (price-for-one-sweep.test.ts).
  it('its own price: the row is that subscription’s and is looked at; applied once that was read, and then a note changes nothing of it', async () => {
    for (const before of [true, false]) {
      const tenantId = await company();
      const was = before ? await subscribe(tenantId) : undefined;
      const id = await give(tenantId, lines.low, was ? { subscription: was } : {});
      const pays = was ?? (await subscribe(tenantId));
      await note(tenantId, lines.low);
      expect(await rowOf(id)).toMatchObject({ subscription: pays, applied: false, why: null });
      expect(await held(tenantId)).toBeNull();
      await api().tenant_price_applied(tenantId, id, pays);
      expect(await stateOf(id)).toBe('applied');
      const row = await sql('select * from platform.tenant_prices where id = $1::uuid', [id]);
      await note(tenantId, lines.low);
      await note(tenantId, lines.mid);
      expect(await sql('select * from platform.tenant_prices where id = $1::uuid', [id])).toEqual(
        row,
      );
      expect(await noted(tenantId)).toBe(lines.mid);
    }
  });

  it('another price of a subscription that runs: a row given for it stays open', async () => {
    const tenantId = await company();
    const id = await give(tenantId, lines.low, { subscription: await subscribe(tenantId) });
    for (const price of [lines.mid, null, lines.mid]) await note(tenantId, price);
    expect(await stateOf(id)).toBe('open');
  });

  it('another subscription runs beside the one it was given for: a price that may be of that one applies nothing', async () => {
    const tenantId = await company();
    const first = await subscribe(tenantId, 'active', 3);
    const id = await give(tenantId, lines.low, { subscription: first });
    const beside = await subscribe(tenantId, 'active', 1);
    await note(tenantId, lines.low);
    expect(await rowOf(id)).toMatchObject({ subscription: first, applied: false, why: null });
    await statusOf(beside, 'canceled');
    // Nor afterwards: the note can be one about the other that comes late.
    await note(tenantId, lines.low);
    expect(await stateOf(id)).toBe('open');
  });

  it('bought at another price: the row counts for that subscription from then on, and whoever was told is told again', async () => {
    const tenantId = await company({ signup: lines.mid });
    const id = await give(tenantId, lines.high);
    await sql('update platform.tenant_prices set told_at = now() where id = $1::uuid', [id]);
    const bought = await subscribe(tenantId, 'trialing');
    await note(tenantId, lines.mid);
    const row = await rowOf(id);
    expect(row).toMatchObject({ subscription: bought, told: false, applied: false, why: null });
    expect(Math.round(((row.not_before as Date).getTime() - Date.now()) / DAY)).toBe(14);
    await note(tenantId, lines.mid);
    expect(await rowOf(id)).toEqual(row);
    await statusOf(bought, 'canceled');
    expect(await held(tenantId)).toBeNull();
  });

  it.each([
    ['lower', 'low', 'mid', false],
    ['the same amount', 'mid', 'inclusive', true],
    ['per year', 'low', 'year', true],
    ['in another currency', 'low', 'dollar', true],
    ['than one that is no line', 'low', null, true],
  ] as const)('bought at another price: %s', async (_, given, paid, waits) => {
    const tenantId = await company();
    const id = await give(tenantId, lines[given]);
    await subscribe(tenantId);
    await note(tenantId, paid && lines[paid]);
    expect((await rowOf(id)).not_before !== null).toBe(waits);
  });

  it('the company is on another plan: it ends, also when the company comes back', async () => {
    for (const bought of [true, false]) {
      const tenantId = await company();
      const subscription = bought ? await subscribe(tenantId) : undefined;
      const id = await give(tenantId, lines.low, subscription ? { subscription } : {});
      await onPlan(tenantId, OTHER);
      await note(tenantId, lines.foreign);
      expect(await stateOf(id)).toBe('plan_changed');
      await onPlan(tenantId, PLAN);
      expect(await held(tenantId)).toBeNull();
    }
  });

  it('without a subscription that runs nothing is applied: an older note that comes late', async () => {
    const tenantId = await company();
    const over = await subscribe(tenantId, 'canceled');
    const id = await give(tenantId, lines.low);
    for (const price of [lines.low, lines.mid]) await note(tenantId, price);
    expect(await rowOf(id)).toMatchObject({ subscription: null, applied: false, why: null });
    expect(await held(tenantId)).toBe(lines.low);
    await statusOf(over, 'unpaid');
    await note(tenantId, lines.low);
    expect(await stateOf(id)).toBe('open');
  });

  it('a debt that is paid goes on: a row given for it waits while it is unpaid, and ends once another one runs', async () => {
    const tenantId = await company();
    const first = await subscribe(tenantId);
    const id = await give(tenantId, lines.low, { subscription: first });
    await statusOf(first, 'unpaid');
    await note(tenantId, lines.low);
    expect(await stateOf(id)).toBe('open');
    await statusOf(first, 'active');
    await note(tenantId, lines.mid);
    expect(await stateOf(id)).toBe('open');
    await statusOf(first, 'unpaid');
    await subscribe(tenantId);
    await note(tenantId, lines.mid);
    expect(await stateOf(id)).toBe('subscription_over');
  });

  it('only of the company that is noted, and as before for one without a row', async () => {
    const [one, two] = [await company(), await company()];
    const id = await give(one, lines.low);
    await subscribe(one);
    await subscribe(two);
    await note(two, lines.low);
    expect(await noted(two)).toBe(lines.low);
    expect(await stateOf(id)).toBe('open');
    await note(two, null);
    expect(await noted(two)).toBeNull();
    await expect(note(uuid(), lines.low)).rejects.toMatchObject({ code: 'TENANT_NOT_FOUND' });
    await expect(note(one, uuid())).rejects.toMatchObject({ code: 'PRICE_NOT_FOUND' });
    expect(await stateOf(id)).toBe('open');
  });

  it('a purchase while staff give a price: the note waits for them and then finds the row', async () => {
    const tenantId = await company();
    const id = uuid();
    const waiting = await withConn(
      'admin',
      'platform',
      async (c) => {
        const [me] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
        await c.query('begin');
        await c.query('select 1 from platform.tenants where id = $1::uuid for no key update', [
          tenantId,
        ]);
        await c.query(GIVE, [id, tenantId, lines.low, null, null, 'At once', STAFF, null]);
        // The purchase is saved, and its price noted, before the row can be seen.
        await subscribe(tenantId);
        const call = note(tenantId, lines.mid);
        call.catch(() => {});
        await expect
          .poll(
            async () =>
              (
                await sql(
                  `select 1 from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))`,
                  [me?.pid],
                )
              ).length,
            { timeout: 4_000, interval: 20 },
          )
          .toBe(1);
        await c.query('commit');
        return call;
      },
      db.env,
    );
    expect(waiting).toBeUndefined();
    expect((await rowOf(id)).subscription).toMatch(/^sub_/);
  });
});

it('staff’s answer of the price a company holds is the client’s, for any company', async () => {
  // One rule: `tenant_held_price` reads `tenant_held_line`, and so does the staff's page.
  for (const tenantId of [await company(), await company({ signup: lines.mid })]) {
    for (const given of [false, true]) {
      if (given) await give(tenantId, lines.high);
      const [line_] = await as(
        'admin',
        'select price_id::text as id from platform.tenant_held_line($1::uuid, false)',
        [tenantId],
      );
      expect(line_?.id ?? null).toBe(await held(tenantId));
    }
  }
});
