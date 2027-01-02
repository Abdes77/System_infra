// Migration platform/4246 (TOF3S07, Q42.304): a price staff gave one company, from the mail to the next
// period. Who is handed a row and how often, from when a higher price may count, the one place that says that a
// subscription may be changed now, what makes a row applied, what staff hear. The client's calls run as
// `erp_client` through `platformApi()`; the database is this file's own, so a test moves the days of a row back.
import { beforeAll, describe, expect, it } from 'vitest';
import { type PaidPrice, platformApi } from '../../src/index.ts';
import { newTenantId as uuid, withConn } from '../../src/testing.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from '../dated/scratch.ts';

const dbs = scratchDatabases('erp_pricesweep_');
let db: ScratchDb;
const PLAN = 'pfs_plan';
const OTHER = 'pfs_other';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const lines = { low: '', mid: '', high: '', foreign: '' };

const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params), db.env);
const api = () => platformApi('client', db.env);
const fromNow = (ms: number) => new Date(Date.now() + ms);
const eur = (amountMinor: number | null, more: Partial<PaidPrice> = {}): PaidPrice => ({
  amountMinor,
  currency: 'EUR',
  interval: 'month',
  tax: 'exclusive',
  ...more,
});

async function line(amount: number, plan = PLAN): Promise<string> {
  const id = uuid();
  await sql(
    `select platform_api.plan_price_add(
       $1::uuid, $2, 'us', false, 'EUR', $3::int8, 'month', 'exclusive', null)`,
    [id, plan, amount],
  );
  await sql('select platform_api.plan_price_ready($1::uuid, $2)', [id, `price_${id}`]);
  return id;
}

interface Sub {
  status?: string;
  /** In ms from now. */
  ends?: number | null;
  cancelAt?: number;
  cancelled?: boolean;
  /** Days since its period began. */
  days?: number;
}
async function subscribe(tenantId: string, s: Sub = {}): Promise<string> {
  const id = `sub_${uuid()}`;
  await sql(
    `insert into auth.subscription
       (id, plan, reference_id, stripe_subscription_id, status, seats, period_start, period_end,
        cancel_at_period_end, cancel_at)
     values ($1::uuid, $2, $3::uuid, $4, $5, 1, now() - make_interval(days => $6::int), $7, $8, $9)`,
    [
      uuid(),
      PLAN,
      tenantId,
      id,
      s.status ?? 'active',
      s.days ?? 1,
      s.ends === null ? null : fromNow(s.ends ?? 20 * DAY),
      s.cancelled ?? false,
      s.cancelAt === undefined ? null : fromNow(s.cancelAt),
    ],
  );
  return id;
}
const sub = (id: string, set: string, params: unknown[] = []) =>
  sql(`update auth.subscription set ${set} where stripe_subscription_id = $1`, [id, ...params]);

async function company(region = 'eu'): Promise<string> {
  const id = uuid();
  const name = `pfs${id.replaceAll('-', '').slice(-14)}`;
  await sql(
    `insert into platform.tenants (id, subdomain, name, region, database_id, plan_key)
     values ($1::uuid, $2, 'PFS', 'eu', 'main', $3)`,
    [id, name, PLAN],
  );
  if (region !== 'eu') {
    await sql('update platform.tenants set region = $2 where id = $1::uuid', [id, region]);
  }
  await sql(
    `insert into auth.organization (id, name, slug, created_at) values ($1::uuid, 'PFS', $2, now())`,
    [id, name],
  );
  return id;
}
async function give(
  tenantId: string,
  price: string,
  subscription: string | null = null,
  was: string | null = null,
): Promise<string> {
  const id = uuid();
  await withConn(
    'admin',
    'platform',
    (c) =>
      c.query(
        `insert into platform.tenant_prices
           (id, tenant_id, price_id, was_price_id, stripe_subscription_id, reason, given_by)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, 'x', $6::uuid)`,
        [id, tenantId, price, was, subscription, uuid()],
      ),
    db.env,
  );
  return id;
}
/** Writes what no role may write: days that lie back. */
const force = (id: string, set: string, params: unknown[] = []) =>
  withConn(
    'migrator',
    'platform',
    async (c) => {
      await c.query('begin');
      await c.query('alter table platform.tenant_prices disable trigger user');
      await c.query(`update platform.tenant_prices set ${set} where id = $1::uuid`, [
        id,
        ...params,
      ]);
      await c.query('alter table platform.tenant_prices enable trigger user');
      await c.query('commit');
    },
    db.env,
  );
const end = (id: string, why = 'taken_back') =>
  sql('update platform.tenant_prices set ended_at = now(), ended_why = $2 where id = $1::uuid', [
    id,
    why,
  ]);
interface Row {
  subscription: string | null;
  not_before: Date | null;
  told_at: Date | null;
  applied_at: Date | null;
  claimed_at: Date | null;
  why: string | null;
}
const rowOf = async (id: string) =>
  (
    await sql(
      `select stripe_subscription_id as subscription, not_before, told_at, applied_at, claimed_at,
              ended_why as why from platform.tenant_prices where id = $1::uuid`,
      [id],
    )
  )[0] as unknown as Row;

/** What the sweep of a region is handed, of these companies alone. */
async function due(own: string[], region = 'eu'): Promise<string[]> {
  return (await api().tenant_prices_due(region, 1000))
    .filter((d) => own.includes(d.tenantId))
    .map((d) => `${d.id} ${d.todo} ${d.subscriptionId}`);
}
/** What is to be done about the row now, without handing it out; `over` is ended by the next sweep. */
const todo = async (id: string) =>
  (await sql('select platform.tenant_price_todo($1::uuid) as todo', [id]))[0]?.todo ?? null;

beforeAll(async () => {
  db = await dbs.createMigrated();
  await sql(
    `insert into platform.plans (key, name, public) values ($1, 'PFS', false), ($2, 'PFS other', false)`,
    [PLAN, OTHER],
  );
  lines.low = await line(500);
  lines.mid = await line(900);
  lines.high = await line(1200);
  lines.foreign = await line(800, OTHER);
}, SCRATCH_TIMEOUT_MS);

describe('what the sweep is handed (4246)', () => {
  it('each row once in 60 minutes, whether the caller comes to it or not', async () => {
    const [free, payer] = [await company(), await company()];
    const s = await subscribe(payer);
    const [a, b] = [await give(free, lines.low), await give(payer, lines.low, s)];
    const own = [free, payer];
    expect(await due(own)).toEqual([`${a} tell null`, `${b} look ${s}`]);
    expect(await due(own)).toEqual([]);
    for (const [minutes, handed] of [
      [59, []],
      [61, [`${a} tell null`]],
    ] as const) {
      await force(a, 'claimed_at = now() - make_interval(mins => $2::int)', [minutes]);
      expect(await due(own), String(minutes)).toEqual(handed);
    }
  });

  it('of sweeps at once each gets others, at most as many as it asked for; one that is being written is left out', async () => {
    const own = await Promise.all(Array.from({ length: 12 }, () => company()));
    const ids = await Promise.all(own.map((t) => give(t, lines.low)));
    await expect(api().tenant_prices_due('eu', -1)).rejects.toMatchObject({
      code: 'INVALID_LIMIT',
    });
    expect(await api().tenant_prices_due('eu', 0)).toEqual([]);
    const held = own[0] as string;
    await withConn(
      'admin',
      'platform',
      async (c) => {
        await c.query('begin');
        await c.query('select 1 from platform.tenants where id = $1::uuid for no key update', [
          held,
        ]);
        const handed = (
          await Promise.all(Array.from({ length: 10 }, () => api().tenant_prices_due('eu', 2)))
        ).map((d) => d.map((r) => r.id));
        expect(handed.every((h) => h.length <= 2)).toBe(true);
        const all = handed.flat();
        expect(new Set(all).size).toBe(all.length);
        expect(ids.slice(1).every((id) => all.includes(id))).toBe(true);
        expect(all).not.toContain(ids[0]);
        await c.query('commit');
      },
      db.env,
    );
    expect(await due(own)).toEqual([`${ids[0]} tell null`]);
  });

  it('one not handed out yet before those that were, and of these the longest ago first: what never succeeds holds up no other', async () => {
    const made = [];
    for (const claimed of ['61 minutes', '5 hours', null, '2 hours']) {
      const tenantId = await company();
      const id = await give(tenantId, lines.low, await subscribe(tenantId));
      made.push(id);
      if (claimed) await force(id, 'claimed_at = now() - $2::interval', [claimed]);
    }
    const handed = (await api().tenant_prices_due('eu', 1000)).map((r) => r.id);
    const [hour, longest, fresh, longer] = made;
    expect(handed.filter((id) => made.includes(id))).toEqual([fresh, longest, longer, hour]);
  });

  it('only for the region that serves the company, and none of a closed one', async () => {
    const [here, there, closed] = [await company(), await company('na'), await company()];
    const ids = [await give(here, lines.low), await give(there, lines.low)];
    await give(closed, lines.low);
    await sql(`update platform.tenants set status = 'closed' where id = $1::uuid`, [closed]);
    const own = [here, there, closed];
    expect(await due(own, 'na')).toEqual([`${ids[1]} tell null`]);
    expect(await due(own)).toEqual([`${ids[0]} tell null`]);
  });

  it('a row whose subscription is over ends and is not handed out', async () => {
    const tenantId = await company();
    const s = await subscribe(tenantId);
    const id = await give(tenantId, lines.low, s);
    await sub(s, `status = 'canceled'`);
    expect(await due([tenantId])).toEqual([]);
    expect(await rowOf(id)).toMatchObject({ why: 'subscription_over', claimed_at: null });
  });

  it('a row without a subscription while one runs is read at Stripe, never told as of a company without one', async () => {
    const tenantId = await company();
    const id = await give(tenantId, lines.low);
    const s = await subscribe(tenantId);
    expect(await due([tenantId])).toEqual([`${id} look ${s}`]);
    expect(await api().tenant_price_telling(tenantId, id, null, null)).toBeNull();
  });

  it('a company that was told: nothing without a subscription; with one a price that is not higher at once, a higher one only in the last 48 hours of a period that ends on its day or later', async () => {
    const free = await company();
    const held = await give(free, lines.high);
    await api().tenant_price_told(free, held, null);
    expect(await todo(held)).toBeNull();

    const tenantId = await company();
    const s = await subscribe(tenantId);
    const id = await give(tenantId, lines.high, s);
    expect(await todo(id)).toBe('look');
    await force(id, 'told_at = now(), not_before = null');
    expect(await todo(id)).toBe('look');
    for (const [ends, notBefore, expected] of [
      [47 * HOUR, 47 * HOUR, 'look'],
      [47 * HOUR, 46 * HOUR, 'look'],
      [47 * HOUR, 48 * HOUR, null],
      [49 * HOUR, 40 * HOUR, null],
      [-1 * HOUR, -2 * HOUR, null],
    ] as const) {
      const at = fromNow(ends);
      await sub(s, 'period_end = $2', [at]);
      await force(id, 'not_before = $2', [new Date(at.getTime() + notBefore - ends)]);
      expect(await todo(id), `${ends / HOUR} ${notBefore / HOUR}`).toBe(expected);
    }
    // Seen to be paid by a note: looked at whenever that is.
    await api().tenant_price_note(tenantId, lines.high);
    expect(await todo(id)).toBe('look');
  });

  it.each([
    ['unpaid', { status: 'unpaid' }, null],
    ['overdue', { status: 'past_due' }, 'look'],
    ['in a trial', { status: 'trialing' }, 'look'],
    ['cancelled to the end of its period', { cancelled: true }, null],
    ['cancelled to a day of this period', { ends: 20 * DAY, cancelAt: 20 * DAY - HOUR }, null],
    ['cancelled to a day of a later period', { ends: 20 * DAY, cancelAt: 40 * DAY }, 'look'],
  ] as const)('of a subscription that is %s', async (_, state, expected) => {
    const tenantId = await company();
    const s = await subscribe(tenantId);
    const id = await give(tenantId, lines.low, s);
    const { status, cancelled, ends, cancelAt } = state as Sub;
    await sub(s, `status = $2, cancel_at_period_end = $3, period_end = $4, cancel_at = $5`, [
      status ?? 'active',
      cancelled ?? false,
      fromNow(ends ?? 20 * DAY),
      cancelAt === undefined ? null : fromNow(cancelAt),
    ]);
    expect(await todo(id)).toBe(expected);
  });
});

describe('from when a higher price counts', () => {
  const midnight = (at: Date | null | undefined) => (at?.getTime() ?? 1) % DAY === 0;
  /** In days from now, rounded up. */
  const days = (at: Date | null | undefined) => at && Math.ceil((at.getTime() - Date.now()) / DAY);

  it('the first midnight (UTC) 14 days or more after the mail; counted again when the mail went out later', async () => {
    const tenantId = await company();
    const s = await subscribe(tenantId);
    const id = await give(tenantId, lines.high, s);
    const first = (await api().tenant_price_telling(tenantId, id, s, eur(900))) as {
      notBefore: Date;
    };
    expect(midnight(first.notBefore)).toBe(true);
    expect([14, 15]).toContain(days(first.notBefore));
    expect(first.notBefore.getTime()).toBeGreaterThanOrEqual(Date.now() + 14 * DAY - 60_000);
    expect(await rowOf(id)).toMatchObject({ told_at: null, not_before: first.notBefore });
    // The mail of that day failed, and went out three days later.
    const earlier = new Date(first.notBefore.getTime() - 3 * DAY);
    await force(id, 'not_before = $2', [earlier]);
    expect(await api().tenant_price_told(tenantId, id, s)).toBe(true);
    const row = await rowOf(id);
    expect(row.not_before?.getTime()).toBeGreaterThanOrEqual(
      (row.told_at as Date).getTime() + 14 * DAY,
    );
    expect(midnight(row.not_before)).toBe(true);
    // Once.
    expect(await api().tenant_price_told(tenantId, id, s)).toBe(false);
    expect(await api().tenant_price_telling(tenantId, id, s, eur(900))).toBeNull();
    expect(await rowOf(id)).toEqual(row);
  });

  it('a day that was told is never brought forward', async () => {
    const tenantId = await company();
    const s = await subscribe(tenantId);
    const id = await give(tenantId, lines.high, s);
    const later = new Date(Math.ceil(Date.now() / DAY) * DAY + 30 * DAY);
    await force(id, 'not_before = $2', [later]);
    await api().tenant_price_told(tenantId, id, s);
    expect((await rowOf(id)).not_before).toEqual(later);
  });

  it('a price that is not higher than what is paid at this moment has no day; what cannot be said counts as higher', async () => {
    const tenantId = await company();
    const s = await subscribe(tenantId);
    const id = await give(tenantId, lines.mid, s);
    const told = async (paid: PaidPrice) =>
      days((await api().tenant_price_telling(tenantId, id, s, paid))?.notBefore) ?? null;
    expect(await told(eur(900))).toBeNull();
    expect(await told(eur(1000))).toBeNull();
    expect(await told(eur(899))).toBeGreaterThanOrEqual(14);
    expect(await told(eur(null))).toBeGreaterThanOrEqual(14);
    expect(await told(eur(900, { tax: 'inclusive' }))).toBeGreaterThanOrEqual(14);
  });

  it('nothing is told of a row that is over, of another subscription, or of another company', async () => {
    const [tenantId, other] = [await company(), await company()];
    const s = await subscribe(tenantId);
    const beside = await subscribe(tenantId);
    const id = await give(tenantId, lines.high, s);
    for (const [t, of] of [
      [tenantId, 'sub_other'],
      [tenantId, beside],
      [tenantId, null],
      [other, s],
    ] as const) {
      expect(await api().tenant_price_telling(t, id, of, eur(900))).toBeNull();
      expect(await api().tenant_price_told(t, id, of)).toBe(false);
    }
    expect((await rowOf(id)).told_at).toBeNull();
    await sub(s, `status = 'canceled'`);
    expect(await api().tenant_price_telling(tenantId, id, s, eur(900))).toBeNull();
    // A mail that was on its way is noted all the same, and its day stays.
    await end(id, 'replaced');
    expect(await api().tenant_price_told(tenantId, id, s)).toBe(true);
    expect(await rowOf(id)).toMatchObject({ not_before: null, why: 'replaced' });
  });

  it('once told of a price that is not higher it is looked at by the next sweep', async () => {
    const tenantId = await company();
    const s = await subscribe(tenantId);
    const id = await give(tenantId, lines.low, s);
    expect(await due([tenantId])).toEqual([`${id} look ${s}`]);
    await api().tenant_price_told(tenantId, id, s);
    expect(await due([tenantId])).toEqual([`${id} look ${s}`]);
  });
});

describe('whether a subscription may be changed now', () => {
  async function told(price: string, notBefore: Date | null) {
    const tenantId = await company();
    const s = await subscribe(tenantId);
    const id = await give(tenantId, price, s);
    const may = (paid: PaidPrice, ends: number | Date, of = s, t = tenantId) =>
      api().tenant_price_may_change(t, id, of, paid, ends instanceof Date ? ends : fromNow(ends));
    const before = await may(eur(900), DAY);
    await force(id, 'told_at = now(), not_before = $2', [notBefore]);
    return { tenantId, id, s, may, before };
  }

  it('never before the company was told, lower or not', async () => {
    for (const price of [lines.low, lines.high]) {
      expect((await told(price, fromNow(0))).before).toBe('untold');
    }
  });

  it('a price that is not higher: at once, whatever the period', async () => {
    const { may } = await told(lines.mid, null);
    for (const ends of [20 * DAY, HOUR, -HOUR]) {
      expect(await may(eur(900), ends)).toBe('yes');
      expect(await may(eur(1000), ends)).toBe('yes');
    }
    // Something else is paid by now, and it was told as one that is not higher.
    expect(await may(eur(899), HOUR)).toBe('unannounced');
  });

  it('a higher one: in the last 48 hours of a period that does not end before its day, and not in the last minutes', async () => {
    const day = fromNow(40 * HOUR);
    const { may } = await told(lines.high, day);
    expect(await may(eur(900), day)).toBe('yes');
    expect(await may(eur(900), new Date(day.getTime() - 1))).toBe('wait');
    expect(await may(eur(900), 48 * HOUR - 60_000)).toBe('yes');
    expect(await may(eur(900), 48 * HOUR + 60_000)).toBe('wait');
    const past = await told(lines.high, fromNow(-DAY));
    for (const [minutes, answer] of [
      [7, 'yes'],
      [4, 'wait'],
      [-1, 'wait'],
    ] as const) {
      expect(await past.may(eur(900), minutes * 60_000), String(minutes)).toBe(answer);
    }
    // What is paid went up meanwhile, so it is not higher any more.
    expect(await may(eur(1200), 20 * DAY)).toBe('yes');
  });

  it('never for another subscription, for another company, or once the row is over', async () => {
    const t = await told(lines.low, null);
    expect(await t.may(eur(900), DAY, 'sub_other')).toBe('gone');
    expect(await t.may(eur(900), DAY, t.s, await company())).toBe('gone');
    await end(t.id);
    expect(await t.may(eur(900), DAY)).toBe('gone');
    const applied = await told(lines.low, null);
    expect(await api().tenant_price_applied(applied.tenantId, applied.id, applied.s)).toBe(true);
    expect(await applied.may(eur(900), DAY)).toBe('gone');
  });
});

describe('applied', () => {
  it('only by who read that subscription, once, and not of a row that is over', async () => {
    const tenantId = await company();
    const s = await subscribe(tenantId);
    const id = await give(tenantId, lines.low, s);
    for (const [t, of] of [
      [tenantId, 'sub_other'],
      [await company(), s],
    ] as const) {
      expect(await api().tenant_price_applied(t, id, of)).toBe(false);
    }
    expect(await api().tenant_price_applied(tenantId, id, s)).toBe(true);
    const row = await rowOf(id);
    expect(row.applied_at).not.toBeNull();
    expect(await api().tenant_price_applied(tenantId, id, s)).toBe(false);
    expect(await rowOf(id)).toEqual(row);
    const second = await give(tenantId, lines.mid, s);
    await end(second);
    expect(await api().tenant_price_applied(tenantId, second, s)).toBe(false);
  });

  it('never by a note: of two subscriptions side by side the price may be that of the other one', async () => {
    const tenantId = await company();
    const older = await subscribe(tenantId, { days: 9 });
    const newer = await subscribe(tenantId, { days: 1 });
    const id = await give(tenantId, lines.high, newer);
    await api().tenant_price_telling(tenantId, id, newer, eur(900));
    await api().tenant_price_told(tenantId, id, newer);
    expect(await todo(id)).toBeNull();
    // The older one pays it: nothing is taken for done, and the row is looked at.
    await api().tenant_price_note(tenantId, lines.high);
    expect(await rowOf(id)).toMatchObject({ applied_at: null, why: null, subscription: newer });
    expect(await due([tenantId])).toEqual([`${id} look ${newer}`]);
    expect(older).not.toBe(newer);
    // Noted again it is not handed out more often.
    await api().tenant_price_note(tenantId, lines.high);
    expect(await due([tenantId])).toEqual([]);
  });
});

describe('what was told and does not come', () => {
  /** A price that was told and then ended for that reason, an hour ago. */
  async function ended(why: string, more: { free?: boolean; told?: boolean } = {}) {
    const tenantId = await company();
    const s = more.free ? null : await subscribe(tenantId);
    const id = await give(tenantId, lines.low, s);
    if (more.told !== false) await api().tenant_price_told(tenantId, id, s);
    await end(id, why);
    expect(await todo(id), 'a change may be under way').toBeNull();
    await force(
      id,
      `ended_at = now() - interval '1 hour', given_at = given_at - interval '1 hour'`,
    );
    return { tenantId, s, id };
  }

  it('the company hears of it once, with a subscription or without', async () => {
    for (const free of [true, false]) {
      const { tenantId, s, id } = await ended('taken_back', { free });
      expect(await due([tenantId])).toEqual([`${id} back ${s}`]);
      expect(await api().tenant_price_back_told(await company(), id)).toBe(false);
      expect(await api().tenant_price_back_told(tenantId, id)).toBe(true);
      expect(await api().tenant_price_back_told(tenantId, id)).toBe(false);
      await force(id, 'claimed_at = null');
      expect(await due([tenantId])).toEqual([]);
      // Nor by a mail job that comes a second time.
      expect(await api().tenant_price_get(tenantId, id)).toMatchObject({ backDue: false });
    }
  });

  it('not of one nobody told it of, nor when its plan or its subscription is another one', async () => {
    expect(await todo((await ended('taken_back', { told: false })).id)).toBeNull();
    // (Of a change of the plan the company is told nothing; what it was billed is looked at once, below.)
    const changed = await ended('taken_back');
    await force(changed.id, `ended_why = 'plan_changed'`);
    expect(await todo(changed.id)).toBe('billed');
    await force(changed.id, 'not_before = now()');
    expect(await todo(changed.id)).toBeNull();
    const moved = await ended('taken_back');
    await sql('update platform.tenants set plan_key = $2 where id = $1::uuid', [
      moved.tenantId,
      OTHER,
    ]);
    expect(await todo(moved.id)).toBeNull();
    const over = await ended('taken_back');
    await sub(over.s as string, `status = 'canceled'`);
    expect(await todo(over.id)).toBeNull();
    const bought = await ended('taken_back', { free: true });
    await subscribe(bought.tenantId);
    expect(await todo(bought.id)).toBeNull();
  });

  it('a newer price speaks for it, as long as it is open or was told', async () => {
    const { tenantId, s, id } = await ended('replaced');
    const next = await give(tenantId, lines.mid, s);
    expect(await todo(id)).toBeNull();
    const of = async (row: string) =>
      (await api().tenant_price_get(tenantId, row))?.replacesToldAt ?? null;
    expect(await of(next)).toEqual((await rowOf(id)).told_at);
    expect(await of(id)).toBeNull();
    // Taken back before anybody told it: what was told first is still what the company believes.
    await end(next);
    expect(await todo(id)).toBe('back');
    const third = await give(tenantId, lines.high, s);
    expect(await of(third)).toEqual((await rowOf(id)).told_at);
    await api().tenant_price_told(tenantId, third, s);
    await end(third);
    expect(await todo(id)).toBeNull();
  });

  it('a newer price takes the place of none that came, nor of one the company knows does not come', async () => {
    const of = async (tenantId: string, row: string) =>
      (await api().tenant_price_get(tenantId, row))?.replacesToldAt ?? null;
    const came = await company();
    const s = await subscribe(came);
    const first = await give(came, lines.low, s);
    await api().tenant_price_told(came, first, s);
    await api().tenant_price_applied(came, first, s);
    expect(await of(came, await give(came, lines.mid, s))).toBeNull();
    const known = await ended('taken_back');
    await api().tenant_price_back_told(known.tenantId, known.id);
    expect(await of(known.tenantId, await give(known.tenantId, lines.mid, known.s))).toBeNull();
  });
});

describe('what was billed against the mail, where nothing else has the subscription looked at', () => {
  /** A company that was told of a price, and whose row then ended for that reason. */
  async function over(why: string, set: string | null = null, free = false) {
    const tenantId = await company();
    const s = free ? null : await subscribe(tenantId);
    const id = await give(tenantId, lines.low, s);
    await api().tenant_price_told(tenantId, id, s);
    if (set) await force(id, set);
    await end(id, why);
    return { tenantId, s, id };
  }

  it.each(['plan_changed', 'subscription_over'])(
    'of a row that ended as %s: handed out until it was looked at, then never again',
    async (why) => {
      const { tenantId, s, id } = await over(why);
      // Its plan and its subscription are others by now.
      await sql('update platform.tenants set plan_key = $2 where id = $1::uuid', [tenantId, OTHER]);
      await sub(s as string, `status = 'canceled'`);
      const handed = [`${id} billed ${s}`];
      expect(await due([tenantId])).toEqual(handed);
      expect(await due([tenantId])).toEqual([]);
      await force(id, `claimed_at = now() - interval '61 minutes'`);
      expect(await due([tenantId])).toEqual(handed);
      expect(await api().tenant_price_back_told(tenantId, id)).toBe(true);
      expect(await todo(id)).toBeNull();
      await force(id, 'claimed_at = null');
      expect(await due([tenantId])).toEqual([]);
    },
  );

  it('not of a higher price, of one nobody told it of, nor of one it was to pay from the day it buys', async () => {
    for (const row of [
      await over('plan_changed', 'not_before = now()'),
      await over('subscription_over', 'told_at = null'),
      await over('plan_changed', null, true),
    ]) {
      expect(await todo(row.id)).toBeNull();
    }
  });

  it('a subscription over that nobody noted: the row ends, and is then looked at once', async () => {
    const tenantId = await company();
    const s = await subscribe(tenantId);
    const id = await give(tenantId, lines.low, s);
    await api().tenant_price_told(tenantId, id, s);
    await sub(s, `status = 'canceled'`);
    expect(await due([tenantId])).toEqual([]);
    expect(await due([tenantId])).toEqual([`${id} billed ${s}`]);
    expect(await due([tenantId])).toEqual([]);
  });

  it('a subscription cancelled to the end of a period that began after the mail: looked at in its first two days, until staff have the alert', async () => {
    const tenantId = await company();
    const s = await subscribe(tenantId, { cancelled: true });
    const id = await give(tenantId, lines.low, s);
    expect(await todo(id), 'not told').toBeNull();
    await api().tenant_price_told(tenantId, id, s);
    expect(await todo(id), 'the period began before the mail').toBeNull();
    await force(id, `told_at = now() - interval '30 days'`);
    expect(await todo(id)).toBe('look');
    await force(id, 'not_before = now()');
    expect(await todo(id), 'a higher price').toBeNull();
    await force(id, 'not_before = null');
    for (const [hours, expected] of [
      [47, 'look'],
      [49, null],
    ] as const) {
      await sub(s, 'period_start = now() - make_interval(hours => $2::int)', [hours]);
      expect(await todo(id), `${hours} h`).toBe(expected);
    }
    await sub(s, 'period_start = now()');
    await api().tenant_price_missed(tenantId, id, 'other_terms');
    expect(await todo(id), 'another alert').toBe('look');
    await api().tenant_price_missed(tenantId, id, 'billed_before');
    expect(await todo(id)).toBeNull();
    await sql('update platform.alerts set resolved_at = now() where subject_id = $1', [tenantId]);
    expect(await todo(id), 'closed by a person').toBeNull();
  });
});

describe('a row as the sweep reads it', () => {
  it('says what it is for and how far it is, never why it was given or by whom, and only to its company', async () => {
    const tenantId = await company();
    const s = await subscribe(tenantId);
    const id = await give(tenantId, lines.high, s, lines.mid);
    expect(await api().tenant_price_get(tenantId, id)).toEqual({
      subscriptionId: s,
      runsSubscriptionId: s,
      priceId: lines.high,
      wasPriceId: lines.mid,
      wasNotHigher: true,
      notBefore: null,
      toldAt: null,
      applied: false,
      endedAt: null,
      endedWhy: null,
      backDue: false,
      replacesToldAt: null,
      onItsWay: false,
    });
    expect(await api().tenant_price_get(await company(), id)).toBeNull();
    await sub(s, `status = 'canceled'`);
    expect(await api().tenant_price_get(tenantId, id)).toMatchObject({
      runsSubscriptionId: null,
      endedAt: null,
      endedWhy: 'subscription_over',
    });
    await end(id);
    const row = await api().tenant_price_get(tenantId, id);
    expect(Math.abs((row?.endedAt?.getTime() ?? 0) - Date.now())).toBeLessThan(60_000);
  });

  it('a change was on its way when it ended: only within 5 minutes of the last "yes", and not once it is settled', async () => {
    const tenantId = await company();
    const s = await subscribe(tenantId);
    const id = await give(tenantId, lines.low, s);
    const onItsWay = async () => (await api().tenant_price_get(tenantId, id))?.onItsWay;
    const may = () => api().tenant_price_may_change(tenantId, id, s, eur(900), fromNow(DAY));
    expect(await may()).toBe('untold');
    await api().tenant_price_told(tenantId, id, s);
    await end(id);
    expect(await onItsWay(), 'it was never let go').toBe(false);
    await force(id, 'ended_at = null, ended_why = null');
    expect(await may()).toBe('yes');
    expect(await onItsWay(), 'it is open').toBe(false);
    await end(id);
    expect(await onItsWay()).toBe(true);
    // It was let go long ago: had it arrived, staff would have seen it as the price held.
    await force(id, `ended_at = ended_at + interval '6 minutes'`);
    expect(await onItsWay()).toBe(false);
    await force(id, `ended_at = ended_at - interval '2 minutes'`);
    expect(await onItsWay()).toBe(true);
    expect(await api().tenant_price_back_told(tenantId, id)).toBe(true);
    expect(await onItsWay()).toBe(false);
  });

  it('the line held before is not higher only when it is one of ours and is not', async () => {
    for (const [was, price, expected] of [
      [lines.low, lines.mid, true],
      [lines.mid, lines.mid, true],
      [lines.high, lines.mid, false],
      [null, lines.mid, false],
    ] as const) {
      const tenantId = await company();
      const id = await give(tenantId, price, null, was);
      expect((await api().tenant_price_get(tenantId, id))?.wasNotHigher).toBe(expected);
    }
  });
});

describe('what staff hear', () => {
  const alertsOf = (id: string) =>
    sql(
      `select rule, severity, subject_id, params ->> 'code' as code, resolved_at is not null as resolved
         from platform.alerts where key like '%:' || $1 order by first_seen_at, rule`,
      [id],
    );
  async function open() {
    const tenantId = await company();
    const s = await subscribe(tenantId);
    return { tenantId, s, id: await give(tenantId, lines.low, s) };
  }

  it('one alert that the company was not told, brought up to date, closed once it was', async () => {
    const { tenantId, s, id } = await open();
    const missed = (code: string) => api().tenant_price_missed(tenantId, id, code);
    expect([await missed('nobody'), await missed('nobody'), await missed('mail_failed')]).toEqual([
      true,
      true,
      true,
    ]);
    const alert = {
      rule: 'billing_price_untold',
      severity: 'warning',
      subject_id: tenantId,
      code: 'mail_failed',
    };
    expect(await alertsOf(id)).toEqual([{ ...alert, resolved: false }]);
    await api().tenant_price_told(tenantId, id, s);
    expect(await alertsOf(id)).toEqual([{ ...alert, resolved: true }]);
    expect(await missed('nobody')).toBe(false);
  });

  it('one that Stripe did not take the price, closed when it is applied or over, whoever ends it', async () => {
    for (const how of ['applied', 'ended'] as const) {
      const { tenantId, s, id } = await open();
      expect(await api().tenant_price_missed(await company(), id, 'resource_missing')).toBe(false);
      expect(await api().tenant_price_missed(tenantId, id, 'resource_missing')).toBe(true);
      await api().tenant_price_told(tenantId, id, s);
      const [alert] = await alertsOf(id);
      expect(alert).toMatchObject({
        rule: 'billing_price_refused',
        code: 'resource_missing',
        resolved: false,
      });
      if (how === 'applied') await api().tenant_price_applied(tenantId, id, s);
      else {
        await withConn(
          'admin',
          'platform',
          (c) =>
            c.query(
              `update platform.tenant_prices set ended_at = now(), ended_why = 'replaced' where id = $1::uuid`,
              [id],
            ),
          db.env,
        );
      }
      expect((await alertsOf(id)).map((a) => a.resolved)).toEqual([true]);
      if (how === 'applied') {
        expect(await api().tenant_price_missed(tenantId, id, 'resource_missing')).toBe(false);
      }
    }
  });

  it('what a person closed is not opened again for the same code; a text is never kept', async () => {
    const { tenantId, id } = await open();
    await api().tenant_price_missed(tenantId, id, 'No such price: what Stripe wrote');
    expect((await alertsOf(id))[0]?.code).toBe('none');
    await sql(
      `update platform.alerts set resolved_at = now(), params = params || '{"resolvedBy":"staff"}'
        where key like '%:' || $1`,
      [id],
    );
    expect(await api().tenant_price_missed(tenantId, id, 'none')).toBe(false);
    expect(await api().tenant_price_missed(tenantId, id, 'other_terms')).toBe(true);
    expect((await alertsOf(id)).map((a) => a.code)).toEqual(['none', 'other_terms']);
  });

  it('a bill at the price of before is an alert of its own, which a person closes once and for all', async () => {
    const { tenantId, s, id } = await open();
    await api().tenant_price_told(tenantId, id, s);
    const missed = (code: string) => api().tenant_price_missed(tenantId, id, code);
    for (const code of ['resource_missing', 'billed_before', 'resource_missing', 'billed_before']) {
      expect(await missed(code)).toBe(true);
    }
    const said = async () => (await alertsOf(id)).map((a) => [a.code, a.resolved]);
    expect(await said()).toEqual([
      ['resource_missing', false],
      ['billed_before', false],
    ]);
    await sql(
      `update platform.alerts set resolved_at = now(), params = params || '{"resolvedBy":"staff"}'
        where key like '%:' || $1 and params ->> 'code' = 'billed_before'`,
      [id],
    );
    expect(await missed('other_terms')).toBe(true);
    expect(await missed('billed_before')).toBe(false);
    await api().tenant_price_applied(tenantId, id, s);
    expect(await said()).toEqual([
      ['other_terms', true],
      ['billed_before', true],
    ]);
  });

  it('of a price that was taken back: until the company was told that; that it stayed all the same is for a person to close', async () => {
    const never = await open();
    await end(never.id);
    expect(await api().tenant_price_missed(never.tenantId, never.id, 'nobody')).toBe(false);
    const { tenantId, s, id } = await open();
    await api().tenant_price_told(tenantId, id, s);
    await end(id);
    const missed = (code: string) => api().tenant_price_missed(tenantId, id, code);
    expect(await missed('resource_missing')).toBe(true);
    expect(await missed('taken_back_late')).toBe(true);
    expect(await missed('nobody')).toBe(true);
    await api().tenant_price_back_told(tenantId, id);
    expect(await missed('nobody')).toBe(false);
    expect((await alertsOf(id)).map((a) => [a.rule, a.resolved])).toEqual([
      ['billing_price_refused', false],
      ['billing_price_untold', true],
    ]);
    // Stripe did not take back what was there, and then it did.
    const other = await open();
    await api().tenant_price_told(other.tenantId, other.id, other.s);
    await end(other.id);
    await api().tenant_price_missed(other.tenantId, other.id, 'resource_missing');
    await api().tenant_price_back_told(other.tenantId, other.id);
    expect((await alertsOf(other.id)).map((a) => a.resolved)).toEqual([true]);
  });
});

describe('what staff hear of an earlier price, once a newer one took its place', () => {
  const resolved = async (id: string) =>
    (
      await sql(
        `select rule, resolved_at is not null as resolved
           from platform.alerts where key like '%:' || $1 order by rule`,
        [id],
      )
    ).map((a) => [a.rule, a.resolved]);

  it('that the company was not told of it ends when it is told of the newer one; that Stripe did not take it, when the newer one is applied', async () => {
    const tenantId = await company();
    const s = await subscribe(tenantId);
    const first = await give(tenantId, lines.low, s);
    await api().tenant_price_told(tenantId, first, s);
    await end(first);
    await api().tenant_price_missed(tenantId, first, 'mail_failed');
    await api().tenant_price_missed(tenantId, first, 'resource_missing');
    const next = await give(tenantId, lines.mid, s);
    const both = (refused: boolean, untold: boolean) => [
      ['billing_price_refused', refused],
      ['billing_price_untold', untold],
    ];
    expect(await resolved(first)).toEqual(both(false, false));
    await api().tenant_price_told(tenantId, next, s);
    expect(await resolved(first)).toEqual(both(false, true));
    await api().tenant_price_applied(tenantId, next, s);
    expect(await resolved(first)).toEqual(both(true, true));
  });

  it('nothing ends for another company, nor of a newer price by an older one', async () => {
    const [a, b] = [await company(), await company()];
    const [subA, subB] = [await subscribe(a), await subscribe(b)];
    // (Given before both of the other company.)
    const ofB = await give(b, lines.low, subB);
    await api().tenant_price_missed(b, ofB, 'nobody');
    const older = await give(a, lines.low, subA);
    await end(older);
    const newer = await give(a, lines.mid, subA);
    await api().tenant_price_missed(a, newer, 'nobody');
    await api().tenant_price_told(a, older, subA);
    expect(await resolved(newer)).toEqual([['billing_price_untold', false]]);
    await api().tenant_price_told(a, newer, subA);
    expect(await resolved(newer)).toEqual([['billing_price_untold', true]]);
    expect(await resolved(ofB)).toEqual([['billing_price_untold', false]]);
  });

  it('that a bill came before the price, or that a price stayed, is for a person to close', async () => {
    for (const code of ['billed_before', 'taken_back_late']) {
      const tenantId = await company();
      const s = await subscribe(tenantId);
      const id = await give(tenantId, lines.low, s);
      await api().tenant_price_told(tenantId, id, s);
      await api().tenant_price_missed(tenantId, id, code);
      await api().tenant_price_applied(tenantId, id, s);
      expect(await resolved(id), code).toEqual([['billing_price_refused', false]]);
    }
  });
});

it('the client’s role reaches the rows by these functions alone', async () => {
  for (const text of [
    `select platform.tenant_price_todo('${uuid()}')`,
    `select platform.tenant_price_locked('${uuid()}', '${uuid()}')`,
    'select claimed_at from platform.tenant_prices',
  ]) {
    await expect(
      withConn('client', 'platform', (c) => c.query(text), db.env),
      text,
    ).rejects.toMatchObject({ code: '42501' });
  }
});
