// Migration 5997: what a closing by staff sets at Stripe is not the customer's. While it may be left on an open
// workspace no planned end is mailed, and the end of an older subscription with a debt waits, as it does while the
// workspace is closed (track TUI26 joined with chain E's repairs 18). Times are seconds from now.
import { describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import { newTenantId as uuid } from '../../src/testing.ts';
import {
  DAY,
  onDatabase,
  ownDatabase,
  rolledBack,
  type Sub,
  seed,
  sub,
  type World,
  world,
} from './ended-support.ts';

ownDatabase();

const ASKED = 'billing.closing_end';
const SETTLED = 'billing.closing_end_settled';
const days = (n: number) => n * DAY;
const at = (secs: string) => `now() + make_interval(secs => ${secs}::float8)`;

/** A note of the staff's log, `secs` from now. */
const note = (c: SqlRunner, { id }: World, action: string, secs: number) =>
  c.query(
    `insert into platform.staff_audit (id, at, action, target)
     values ($1::uuid, ${at('$2')}, $3, 'tenant:' || $4::text)`,
    [uuid(), secs, action, id],
  );
const waits = async (c: SqlRunner, { id }: World) =>
  (await c.query('select platform.billing_closing_waits($1::uuid) as w', [id]))[0]?.w;
const press = (c: SqlRunner, { id }: World) =>
  c.query('select platform_api.billing_end_pressed($1::uuid)', [id]);
const pressedAt = async (c: SqlRunner, { id }: World) =>
  (
    await c.query('select end_pressed_at as at from platform.tenant_billing where tenant_id = $1', [
      id,
    ])
  )[0]?.at;
const setStatus = (c: SqlRunner, { id }: World, status: 'active' | 'closed') =>
  c.query(
    `update platform.tenants set status = $2, closed_at = case when $2 = 'closed' then now() end
      where id = $1::uuid`,
    [id, status],
  );

describe('whether an end of a closing may be left', () => {
  it('the newest of the two notes says it, until the customer pressed since; of his workspace alone', async () => {
    await rolledBack(async (c) => {
      const [one, other] = [world(), world()];
      await seed(c, [one, other]);
      expect(await waits(c, one)).toBe(false);
      await press(c, one);
      expect(await pressedAt(c, one)).toBeNull();
      await note(c, one, ASKED, -500);
      await note(c, one, 'tenants.close', -400);
      expect([await waits(c, one), await waits(c, other)]).toEqual([true, false]);
      await note(c, one, SETTLED, -300);
      expect(await waits(c, one)).toBe(false);
      await note(c, one, ASKED, -200);
      expect(await waits(c, one)).toBe(true);
      await press(c, other);
      expect(await waits(c, one)).toBe(true);
      await press(c, one);
      expect(await pressedAt(c, one)).not.toBeNull();
      expect(await waits(c, one)).toBe(false);
      // Staff close once more after his press: that one has to be settled too.
      await note(c, one, ASKED, 10);
      expect(await waits(c, one)).toBe(true);
    });
  });

  it('is read by an index of the two notes', async () => {
    await rolledBack(async (c) => {
      await c.query('set local enable_seqscan = off');
      const plan = await c.query(
        `explain select a.action from platform.staff_audit a
          where a.target = 'tenant:' || $1::uuid::text and a.action in ('${ASKED}', '${SETTLED}')
          order by a.at desc, a.id desc limit 1`,
        [uuid()],
      );
      expect(JSON.stringify(plan)).toContain('staff_audit_closing_end_idx');
      expect(JSON.stringify(plan)).not.toContain('Sort');
    });
  });
});

describe('the mail of a planned end', () => {
  const cancelled = (day: number) => sub('active', { periodEnd: day, atPeriodEnd: true });
  const claimed = async (c: SqlRunner, of: World) =>
    (await c.query('select * from platform_api.billing_notices_claim(1000)'))
      .filter((n) => n.tenant_id === of.id)
      .map((n) => n.kind);

  it('waits while it may be the end of a closing; settled, it goes out once', async () => {
    await rolledBack(async (c) => {
      const [w, plain] = [world([cancelled(days(20))]), world([cancelled(days(20))])];
      await seed(c, [w, plain]);
      await note(c, w, ASKED, -60);
      const first = await c.query('select * from platform_api.billing_notices_claim(1000)');
      expect(first.map((n) => n.tenant_id)).toEqual([plain.id]);
      await note(c, w, SETTLED, -30);
      expect(await claimed(c, w)).toEqual(['ending']);
      expect(await claimed(c, w)).toEqual([]);
    });
  });

  it('goes out when he cancelled himself meanwhile', async () => {
    await rolledBack(async (c) => {
      const w = world([cancelled(days(20))]);
      await seed(c, [w]);
      await note(c, w, ASKED, -60);
      expect(await claimed(c, w)).toEqual([]);
      await press(c, w);
      expect(await claimed(c, w)).toEqual(['ending']);
    });
  });

  it('of an end that has come goes out at once: nothing takes that back', async () => {
    await rolledBack(async (c) => {
      const over = sub('canceled', { ended: -60, periodEnd: -60 });
      const held = { for: -60, at: -60, until: days(14) };
      const w = world([over], { hold: held });
      await seed(c, [w]);
      await note(c, w, ASKED, -60);
      expect(await claimed(c, w)).toEqual(['ending']);
    });
  });
});

describe('the end of an older subscription with a debt', () => {
  /** A is cancelled to `last`, U owes and has the end `end` (none: null). */
  async function owing(c: SqlRunner, end: number | null, last = days(20)) {
    const a = sub('active', { periodEnd: last, atPeriodEnd: true });
    const u = sub('unpaid', { periodEnd: days(3), cancelAt: end });
    const w = world([a, u], { since: -days(40), clockAt: -days(40) });
    await seed(c, [w]);
    return { w, a, u };
  }
  const wished = (c: SqlRunner, u: Sub, end: number | null) =>
    c.query(
      `insert into platform.billing_end_wishes
         (stripe_subscription_id, last_day, tried_at, under_way, set_end, set_for, ours)
       values ($1, ${at('$2')}, now() - interval '2 days', false,
               ${at('$3')}, case when $3 is not null then ${at('$2')} end, $3 is not null)`,
      [u.id, days(20), end],
    );
  const rowOf = async (c: SqlRunner, u: Sub) =>
    (
      await c.query(
        'select w::text as w from platform.billing_end_wishes w where stripe_subscription_id = $1',
        [u.id],
      )
    )[0]?.w;
  const next = async (c: SqlRunner, u: Sub) =>
    (await c.query('select todo, ours from platform_api.billing_end_next($1)', [u.id]))[0];
  const take = async (c: SqlRunner) =>
    (await c.query(`select todo from platform_api.billing_end_wishes_take('eu', 10)`)).map(
      (r) => r.todo,
    );
  const endAt = (c: SqlRunner, u: Sub, end: number | null) =>
    c.query(
      `update auth.subscription set cancel_at = ${at('$2')} where stripe_subscription_id = $1`,
      [u.id, end],
    );
  const alerts = async (c: SqlRunner, u: Sub) =>
    (
      await c.query('select resolved_at is null as open from platform.alerts where key = $1', [
        `billing_end_refused:${u.id}`,
      ])
    ).map((a) => a.open);
  const said = async (c: SqlRunner, call: string, ...args: unknown[]) =>
    Object.values((await c.query(`select platform_api.${call}`, args))[0] ?? {})[0];

  /** While it waits nothing is taken, recorded, told or dropped, whatever a request under way comes back with. */
  async function nothingHappens(c: SqlRunner, w: World, u: Sub) {
    const before = await rowOf(c, u);
    const told = await alerts(c, u);
    expect(await next(c, u)).toEqual({ todo: 'wait', ours: false });
    expect(await take(c)).toEqual([]);
    for (const has of [true, false, null]) {
      expect(await said(c, 'billing_end_wish_settled($1, $2)', u.id, has)).toBe(true);
    }
    expect(await said(c, `billing_end_asking($1, null)`, u.id)).toBe(false);
    expect(await said(c, `billing_end_asking($1, now() + interval '30 days')`, u.id)).toBe(false);
    expect(await said(c, `billing_end_wish($1, $2, now() + interval '20 days')`, w.id, u.id)).toBe(
      false,
    );
    await said(c, 'billing_end_wishes_dropped($1)', w.id);
    expect(await said(c, `billing_end_wish_failed($1, 'refused', null)`, u.id)).toBe(false);
    expect(await rowOf(c, u)).toBe(before);
    expect(await alerts(c, u)).toEqual(told);
  }

  it.each(['closed', 'a closing that is not settled'])(
    'ours is known again after it: %s',
    async (why) => {
      await rolledBack(async (c) => {
        const ours = days(20) + 3600;
        const { w, u } = await owing(c, ours);
        await wished(c, u, ours);
        expect(await next(c, u)).toEqual({ todo: 'keep', ours: true });
        await note(c, w, ASKED, -60);
        if (why === 'closed') await setStatus(c, w, 'closed');
        // The closing set another day, before the last paid one even.
        await endAt(c, u, days(3));
        await nothingHappens(c, w, u);
        await setStatus(c, w, 'active');
        await nothingHappens(c, w, u);
        // The opening put the day of before back, and is done.
        await endAt(c, u, ours);
        await note(c, w, SETTLED, -30);
        expect(await next(c, u)).toEqual({ todo: 'keep', ours: true });
        expect(await take(c)).toEqual([]);
        expect(await alerts(c, u)).toEqual([]);
      });
    },
  );

  it('one that Stripe refused is wished for on after the opening, and its alert stays', async () => {
    await rolledBack(async (c) => {
      const { w, u } = await owing(c, null);
      await wished(c, u, null);
      expect(await said(c, `billing_end_wish_failed($1, 'refused', 'x')`, u.id)).toBe(true);
      await note(c, w, ASKED, -60);
      await setStatus(c, w, 'closed');
      await endAt(c, u, days(20) + 3600);
      await nothingHappens(c, w, u);
      await setStatus(c, w, 'active');
      await endAt(c, u, null);
      await nothingHappens(c, w, u);
      await note(c, w, SETTLED, -30);
      expect(await take(c)).toEqual(['ask']);
      expect(await alerts(c, u)).toEqual([true]);
    });
  });

  it('his own press ends the waiting: his wish is noted and may be asked for', async () => {
    await rolledBack(async (c) => {
      const { w, u } = await owing(c, null);
      await note(c, w, ASKED, -60);
      const wish = `billing_end_wish($1, $2, now() + interval '20 days')`;
      expect(await said(c, wish, w.id, u.id)).toBe(false);
      await press(c, w);
      expect(await said(c, wish, w.id, u.id)).toBe(true);
      expect(await next(c, u)).toMatchObject({ todo: 'ask' });
    });
  });
});

it('only the two servers may note a press, and nobody may ask the rest', async () => {
  const may = await onDatabase((c) =>
    c.query(
      `select r.role, has_function_privilege(r.role, 'platform_api.billing_end_pressed(uuid)', 'EXECUTE') as press,
              has_function_privilege(r.role, 'platform.billing_closing_waits(uuid)', 'EXECUTE') as ask
         from (values ('erp_client'), ('erp_admin'), ('erp_dispatch')) r(role) order by 1`,
    ),
  );
  expect(may).toEqual([
    { role: 'erp_admin', press: true, ask: false },
    { role: 'erp_client', press: true, ask: false },
    { role: 'erp_dispatch', press: false, ask: false },
  ]);
});
