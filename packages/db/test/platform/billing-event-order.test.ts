// Migration 5983 (TUI08S13b): the last event applied to a subscription, by Stripe's time and id; an
// event older than it is recorded as `older`; the token of a subscription changes with every write; an
// event that failed is noted, and does not count as applied.
import { afterAll, describe, expect, it } from 'vitest';
import { platformApi } from '../../src/index.ts';
import { createTestTenant, newTenantId as uuid, withConn } from '../../src/testing.ts';

const api = () => platformApi('client');
const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const stripeId = (kind: string) => `${kind}_order_${uuid().replaceAll('-', '')}`;
const base = Math.floor(Date.now() / 1000);
const at = (seconds: number) => new Date((base + seconds) * 1000);
const made: string[] = [];

/** A subscription with a row of `seats` seats, saved as the payment events save it. */
async function subscription(seats = 1) {
  const { tenantId } = await createTestTenant();
  made.push(tenantId);
  await sql(
    `insert into auth.organization (id, name, slug, created_at)
     values ($1::uuid, 'Order', $2, now()) on conflict (id) do nothing`,
    [tenantId, `order-${tenantId}`],
  );
  const sub = stripeId('sub');
  const save = async (quantity: number, token?: string) =>
    api().billing_subscription_save(
      {
        id: uuid(),
        plan: 'standard',
        reference_id: tenantId,
        stripe_subscription_id: sub,
        status: 'active',
        seats: quantity,
      },
      { planKey: null, token: token ?? (await tokenOf(sub)), asOf: null, beside: false },
    );
  expect(await save(seats)).toBe('saved');
  return { sub, save };
}
const tokenOf = async (sub: string) => (await api().billing_event_state('', sub, at(0))).token;
const applied = (sub: string, seconds: number, id = stripeId('evt'), token: string | null = null) =>
  api().billing_event_applied(id, { subscriptionId: sub, eventAt: at(seconds), token });
const older = (sub: string, seconds: number, id = stripeId('evt')) =>
  api().billing_event_older(id, sub, at(seconds));
const lastOf = async (sub: string) =>
  (
    await sql(
      `select newest_event_id as id, newest_event_at as at
         from platform.billing_subscription_marks where stripe_subscription_id = $1`,
      [sub],
    )
  )[0];
const recordOf = (id: string) =>
  sql('select outcome from platform.billing_events where event_id = $1', [id]);

afterAll(async () => {
  await sql('delete from auth.subscription where reference_id = any($1::uuid[])', [made]);
  await sql('delete from auth.organization where id = any($1::uuid[])', [made]);
});

describe('billing_event_applied', () => {
  it('records an event once and names the latest one, of two of the same second the last', async () => {
    const { sub } = await subscription();
    const [first, late, same] = [stripeId('evt'), stripeId('evt'), stripeId('evt')];
    expect(await applied(sub, -20, first)).toBe('first');
    expect(await applied(sub, -20, first)).toBe('again');
    expect(await lastOf(sub)).toEqual({ id: first, at: at(-20) });
    expect(await applied(sub, -30, late)).toBe('first');
    expect(await lastOf(sub)).toEqual({ id: first, at: at(-20) });
    expect(await applied(sub, -20, same)).toBe('first');
    expect(await lastOf(sub)).toEqual({ id: same, at: at(-20) });
    expect(await recordOf(first)).toEqual([{ outcome: null }]);
    expect((await api().billing_event_state(first, sub, at(0))).applied).toBe(true);
  });

  it('given a token, records nothing when the subscription was written since', async () => {
    const { sub, save } = await subscription();
    const [id, token] = [stripeId('evt'), await tokenOf(sub)];
    expect(await save(2)).toBe('saved');
    expect(await applied(sub, -20, id, token)).toBe('changed');
    expect(await recordOf(id)).toEqual([]);
    expect(await lastOf(sub)).toEqual({ id: null, at: null });
    expect(await applied(sub, -20, id, await tokenOf(sub))).toBe('first');
    // A subscription nothing is known of has a token too.
    const unknown = stripeId('sub');
    expect(await applied(unknown, -20, stripeId('evt'), await tokenOf(unknown))).toBe('first');
  });
});

describe('billing_event_failed', () => {
  it('notes every failure, and the event can still be applied, once', async () => {
    const { sub } = await subscription();
    const id = stripeId('evt');
    const noted = () =>
      sql(
        `select stripe_subscription_id as sub, tries, last_at >= first_at as later
           from platform.billing_event_failures where event_id = $1`,
        [id],
      );
    await api().billing_event_failed(id, sub);
    await api().billing_event_failed(id, sub);
    expect(await noted()).toEqual([{ sub, tries: 2, later: true }]);
    expect(await recordOf(id)).toEqual([]);
    expect((await api().billing_event_state(id, sub, at(-20))).applied).toBe(false);
    expect(await applied(sub, -20, id)).toBe('first');
    expect(await noted()).toHaveLength(1);
    // One of no subscription, a Checkout's.
    await api().billing_event_failed(stripeId('evt'), null);
  });

  it('a record says when Stripe had no such subscription, and nothing else but `older`', async () => {
    const { sub } = await subscription();
    const id = stripeId('evt');
    const about = { subscriptionId: sub, eventAt: at(-20), token: null, missing: true };
    expect(await api().billing_event_applied(id, about)).toBe('first');
    expect(await recordOf(id)).toEqual([{ outcome: 'missing' }]);
    await expect(
      sql(`insert into platform.billing_events (event_id, outcome) values ($1, 'lost')`, [
        stripeId('evt'),
      ]),
    ).rejects.toMatchObject({ code: '23514' });
  });
});

describe('billing_event_older', () => {
  it('is true, and recorded, only for an event before the last one applied', async () => {
    const { sub } = await subscription();
    // Saved by a Checkout, and no event yet: nothing says how new the row is.
    expect(await older(sub, -9999)).toBe(false);
    await applied(sub, -20);
    for (const [seconds, answer] of [
      [-10, false],
      [-20, false],
      [-21, true],
    ] as const) {
      const id = stripeId('evt');
      expect(await older(sub, seconds, id), `${seconds}`).toBe(answer);
      expect(await recordOf(id), `${seconds}`).toEqual(answer ? [{ outcome: 'older' }] : []);
      expect((await api().billing_event_state(id, sub, at(seconds))).applied).toBe(answer);
    }
    expect((await lastOf(sub))?.at).toEqual(at(-20));
  });

  it('is false without a row, for a row somebody else wrote, and for a time without an event', async () => {
    const nobodys = stripeId('sub');
    await applied(nobodys, -20);
    expect(await older(nobodys, -30)).toBe(false);

    const { sub, save } = await subscription();
    await applied(sub, -20);
    await sql('update auth.subscription set seats = 9 where stripe_subscription_id = $1', [sub]);
    expect(await older(sub, -30)).toBe(false);
    expect(await save(9)).toBe('saved');
    expect(await older(sub, -30)).toBe(true);

    // The function of 5981 keeps a time and no id.
    const { sub: timed } = await subscription();
    const [event, run] = [stripeId('evt'), uuid()];
    await api().billing_event_begin(event, run);
    await api().billing_event_done(event, run, { subscriptionId: timed, eventAt: at(-20) });
    expect(await older(timed, -30)).toBe(false);
  });

  it('does not touch the record of an event that was applied', async () => {
    const { sub } = await subscription();
    const id = stripeId('evt');
    await applied(sub, -30, id);
    await applied(sub, -20);
    expect(await older(sub, -30, id)).toBe(true);
    expect(await recordOf(id)).toEqual([{ outcome: null }]);
  });
});

describe('the token of a subscription', () => {
  it('changes with every save and every event, also one that leaves the row as it was', async () => {
    const { sub, save } = await subscription(3);
    const seen = [await tokenOf(sub)];
    const writes = [() => save(3), () => applied(sub, -20), () => applied(sub, -20), () => save(3)];
    for (const write of writes) {
      await write();
      seen.push(await tokenOf(sub));
    }
    expect(new Set(seen).size).toBe(5);
    // Whoever read one of the earlier ones writes nothing.
    for (const token of seen.slice(0, 4)) expect(await save(8, token)).toBe('changed');
    expect(await save(8, seen[4])).toBe('saved');
  });
});
