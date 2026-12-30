// Migration 5981 (TUI08S12c): the stored Checkout session of a signup, the record of an applied
// event, and the saves of a subscription and of the clock of an unpaid invoice, which write only
// over the state that was read.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { platformApi } from '../../src/index.ts';
import { createTestTenant, newTenantId as uuid, withConn } from '../../src/testing.ts';

const api = () => platformApi('client');
const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const TERMS = 'a'.repeat(64);
const made: string[] = [];
const signups: string[] = [];
const stripeId = (kind: string) => `${kind}_once_${uuid().replaceAll('-', '')}`;
const at = (seconds: number) => new Date(Math.floor(Date.now() / 1000 + seconds) * 1000);

async function tenant(): Promise<string> {
  const { tenantId } = await createTestTenant();
  made.push(tenantId);
  await sql(
    `insert into auth.organization (id, name, slug, created_at)
     values ($1::uuid, 'Once', $2, now()) on conflict (id) do nothing`,
    [tenantId, `once-${tenantId}`],
  );
  return tenantId;
}
/** `first` in a transaction that stays open while `second` runs; answers what `second` came to. */
const during = <T>(first: [string, unknown[]], second: () => Promise<T>): Promise<T> =>
  withConn('migrator', 'platform', async (c) => {
    await c.query('begin');
    await c.query(...first);
    let done = false;
    const answer = second().finally(() => {
      done = true;
    });
    await new Promise((go) => setTimeout(go, 300));
    const waited = !done;
    await c.query('commit');
    const result = await answer;
    expect(waited, 'it waits for the one before').toBe(true);
    return result;
  });
const row = (tenantId: string, sub: string, status = 'active', seats = 1) => ({
  id: uuid(),
  plan: 'standard',
  reference_id: tenantId,
  stripe_subscription_id: sub,
  status,
  seats,
});
const tokenOf = async (sub: string) => (await api().billing_event_state('', sub, at(0))).token;
/** Saves over the state as it is now. */
const save = async (r: ReturnType<typeof row>, asOf: Date | null = null, beside = false) =>
  api().billing_subscription_save(r, {
    planKey: null,
    token: await tokenOf(r.stripe_subscription_id),
    asOf,
    beside,
  });
const rowsOf = (tenantId: string) =>
  sql('select status, seats from auth.subscription where reference_id = $1::uuid order by seats', [
    tenantId,
  ]);

afterAll(async () => {
  await sql('delete from auth.subscription where reference_id = any($1::uuid[])', [made]);
  await sql('delete from auth.organization where id = any($1::uuid[])', [made]);
  await sql('delete from platform.signups where id = any($1::uuid[])', [signups]);
});

describe('signup_checkout_session and signup_checkout_store', () => {
  let id = '';
  beforeEach(async () => {
    id = uuid();
    signups.push(id);
    await sql(`insert into platform.plans (key, name) values ('standard', 'Standard')
               on conflict do nothing`);
    await api().signup_create({
      id,
      email: `once.${id}@example.test`,
      userId: uuid(),
      companyName: 'Once',
      subdomain: `once${id.replaceAll('-', '').slice(-12)}`,
      planKey: 'standard',
      seats: 1,
    });
  });

  it('stores from the version read, once, and only while the signup is started', async () => {
    expect(await api().signup_checkout_session(id)).toEqual({
      sessionId: null,
      terms: null,
      version: 0,
    });
    const won = await Promise.all(
      [1, 2, 3, 4].map((n) => api().signup_checkout_store(id, 0, `cs_test_${n}`, TERMS)),
    );
    expect(won.filter(Boolean)).toHaveLength(1);
    const stored = { sessionId: `cs_test_${won.indexOf(true) + 1}`, terms: TERMS, version: 1 };
    expect(await api().signup_checkout_session(id)).toEqual(stored);
    await api().signup_mark_paid(id);
    expect(await api().signup_checkout_store(id, 1, 'cs_test_9', TERMS)).toBe(false);
    expect(await api().signup_checkout_session(id)).toEqual(stored);
    // Forgetting is always possible.
    expect(await api().signup_checkout_store(id, 1, null, null)).toBe(true);
  });

  it('stores no session for a signup that is being marked paid at that moment', async () => {
    const stored = await during(['select platform_api.signup_mark_paid($1::uuid)', [id]], () =>
      api().signup_checkout_store(id, 0, 'cs_test_1', TERMS),
    );
    expect(stored).toBe(false);
    expect((await api().signup_checkout_session(id)).sessionId).toBeNull();
  });

  it('refuses an unknown signup and an address in place of an id', async () => {
    const codeOf = (call: Promise<unknown>) =>
      call.then(
        () => null,
        (e: { code?: unknown }) => e.code,
      );
    expect(await codeOf(api().signup_checkout_store(uuid(), 0, 'cs_test_1', TERMS))).toBe('23503');
    expect(await codeOf(api().signup_checkout_store(id, 0, 'https://x', TERMS))).toBe('23514');
  });
});

describe('billing_unprovisioned', () => {
  const failed = { subscriptionId: 'sub_1', invoiceId: 'in_1', reason: 'failed' } as const;
  const alertsOf = (id: string) =>
    sql(
      `select rule, code, severity, subject_kind, params, resolved_at is not null as resolved
         from platform.alerts where key = $1 order by first_seen_at`,
      [`billing_unprovisioned:${id}`],
    );

  it('one open alert per paid signup, ids and a reason only, until the workspace is there', async () => {
    const id = uuid();
    signups.push(id);
    await sql(`insert into platform.plans (key, name) values ('standard', 'Standard')
               on conflict do nothing`);
    await api().signup_create({
      id,
      email: `once.${id}@example.test`,
      userId: uuid(),
      companyName: 'Once',
      subdomain: `once${id.replaceAll('-', '').slice(-12)}`,
      planKey: 'standard',
      seats: 1,
    });
    // Not paid, or unknown: nothing to tell.
    expect(await api().billing_unprovisioned(id, failed)).toBe(false);
    expect(await api().billing_unprovisioned(uuid(), failed)).toBe(false);
    await api().signup_mark_paid(id);
    expect(await api().billing_unprovisioned(id, { ...failed, reason: 'other' as never })).toBe(
      false,
    );
    expect(await alertsOf(id)).toEqual([]);
    expect(await api().billing_unprovisioned(id, failed)).toBe(true);
    const again = {
      subscriptionId: 'https://x',
      invoiceId: null,
      reason: 'address_taken',
    } as const;
    expect(await api().billing_unprovisioned(id, again)).toBe(true);
    const alert = {
      rule: 'billing_unprovisioned',
      code: 'billing_unprovisioned',
      severity: 'critical',
      subject_kind: 'platform',
      params: {
        signupId: id,
        subscriptionId: 'none',
        invoiceId: 'none',
        reason: 'address_taken',
      },
    };
    expect(await alertsOf(id)).toEqual([{ ...alert, resolved: false }]);
    expect(await api().billing_unprovisioned(id, null)).toBe(true);
    expect(await api().billing_unprovisioned(id, null)).toBe(false);
    expect(await alertsOf(id)).toEqual([{ ...alert, resolved: true }]);
    await sql('delete from platform.alerts where subject_id = $1', [id]);
  });
});

describe('billing_event_state and billing_event_done', () => {
  /** A run that takes the event, does its work and leaves the note. */
  const done = async (about: Parameters<ReturnType<typeof api>['billing_event_done']>[2]) => {
    const [event, run] = [stripeId('evt'), uuid()];
    expect(await api().billing_event_begin(event, run)).toBe('run');
    expect(await api().billing_event_done(event, run, about)).toBe(true);
  };

  it('ends the claim, records the event and notes the invoice in one step, only for the run that holds it', async () => {
    const [event, sub, run] = [stripeId('evt'), stripeId('sub'), uuid()];
    const about = { subscriptionId: sub, paidInvoiceId: 'in_noted' };
    const stateNow = async () => {
      const { applied, paidInvoiceId } = await api().billing_event_state(event, sub, at(0));
      return { applied, paidInvoiceId };
    };
    await api().billing_event_begin(event, run);
    expect(await api().billing_event_done(event, uuid(), about)).toBe(false);
    expect(await stateNow()).toEqual({ applied: false, paidInvoiceId: null });
    expect(await api().billing_event_begin(event, uuid())).toBe('busy');
    expect(await api().billing_event_done(event, run, about)).toBe(true);
    expect(await stateNow()).toEqual({ applied: true, paidInvoiceId: 'in_noted' });
    expect(await api().billing_event_begin(event, uuid())).toBe('done');
  });

  it('records an event once, and an event recorded by the function before counts', async () => {
    const [one, two] = [stripeId('evt'), stripeId('evt')];
    expect((await api().billing_event_state(one, null, at(0))).applied).toBe(false);
    const run = uuid();
    await api().billing_event_begin(one, run);
    const first = await Promise.all([1, 2, 3].map(() => api().billing_event_done(one, run)));
    expect(first.filter(Boolean)).toHaveLength(1);
    expect((await api().billing_event_state(one, null, at(0))).applied).toBe(true);
    await api().billing_event_once(two);
    expect((await api().billing_event_state(two, null, at(0))).applied).toBe(true);
  });

  it('believes only an event newer than the newest one applied', async () => {
    const sub = stripeId('sub');
    const believed = async (when: Date) =>
      (await api().billing_event_state('', sub, when)).believed;
    expect(await believed(at(-9999))).toBe(true);
    const time = at(-60);
    await done({ subscriptionId: sub, eventAt: time });
    // An older one later does not turn the mark back.
    await done({ subscriptionId: sub, eventAt: at(-600) });
    expect(await believed(new Date(time.getTime() - 1000))).toBe(false);
    expect(await believed(time)).toBe(false);
    expect(await believed(new Date(time.getTime() + 1000))).toBe(true);
    await done({ subscriptionId: sub, paidInvoiceId: 'in_1' });
    expect((await api().billing_event_state('', sub, at(0))).paidInvoiceId).toBe('in_1');
  });

  it('believes no event about a row that somebody else wrote', async () => {
    const [t, sub] = [await tenant(), stripeId('sub')];
    expect(await save(row(t, sub), at(-60))).toBe('saved');
    expect((await api().billing_event_state('', sub, at(0))).believed).toBe(true);
    await sql('update auth.subscription set seats = 9 where stripe_subscription_id = $1', [sub]);
    expect((await api().billing_event_state('', sub, at(3600))).believed).toBe(false);
  });
});

describe('billing_subscription_save', () => {
  it('writes only over the state that was read', async () => {
    const [t, sub] = [await tenant(), stripeId('sub')];
    const token = await tokenOf(sub);
    const answers = await Promise.all(
      [1, 2, 3].map((seats) =>
        api().billing_subscription_save(row(t, sub, 'active', seats), {
          planKey: null,
          token,
          asOf: at(0),
          beside: false,
        }),
      ),
    );
    expect(answers.sort()).toEqual(['changed', 'changed', 'saved']);
    expect(await rowsOf(t)).toHaveLength(1);
  });

  it('waits for a writer of before, and does not write over what that one wrote', async () => {
    const [t, sub] = [await tenant(), stripeId('sub')];
    expect(await save(row(t, sub))).toBe('saved');
    const token = await tokenOf(sub);
    // `billing.change`, or an old server: it takes no lock on the workspace.
    const answer = await during(
      [
        'select platform_api.auth_subscription_save($1::text::jsonb)',
        [JSON.stringify(row(t, sub, 'active', 9))],
      ],
      () =>
        api().billing_subscription_save(row(t, sub, 'active', 2), {
          planKey: null,
          token,
          asOf: at(0),
          beside: false,
        }),
    );
    expect(answer).toBe('changed');
    expect(await rowsOf(t)).toEqual([{ status: 'active', seats: 9 }]);
  });

  it('keeps one current subscription, also of two that have a row', async () => {
    const t = await tenant();
    const [a, b] = [stripeId('sub'), stripeId('sub')];
    expect(await save(row(t, a, 'unpaid', 1))).toBe('saved');
    expect(await save(row(t, b, 'unpaid', 2))).toBe('saved');
    const both = await Promise.all([save(row(t, a, 'active', 1)), save(row(t, b, 'active', 2))]);
    expect(both.sort()).toEqual(['saved', 'second']);
    expect((await rowsOf(t)).map((r) => r.status).sort()).toEqual(['active', 'unpaid']);
    expect(await save(row(t, stripeId('sub'), 'active', 3))).toBe('second');
    expect(await rowsOf(t)).toHaveLength(2);
    // Staff made it at Stripe.
    const staffs = stripeId('sub');
    expect(await save(row(t, staffs, 'active', 4), null, true)).toBe('saved');
    // It is not taken for a second one either when it was unpaid for a time.
    expect(await save(row(t, staffs, 'unpaid', 4), null, true)).toBe('saved');
    expect(await save(row(t, staffs, 'active', 4), null, true)).toBe('saved');
  });

  it('a trace that calls it a second one is over once the workspace runs on it, and not before', async () => {
    const t = await tenant();
    const [a, b] = [stripeId('sub'), stripeId('sub')];
    const traceOf = async () =>
      (
        await sql(
          `select params ->> 'state' as state, resolved_at is not null as resolved
             from platform.alerts where key = $1`,
          [`billing_duplicate:${b}`],
        )
      )[0];
    expect(await save(row(t, a))).toBe('saved');
    expect(await api().billing_duplicate_open(t, b, null)).not.toBeNull();
    const open = { state: 'not_cancelled_yet', resolved: false };
    expect(await save(row(t, b))).toBe('second');
    expect(await save(row(t, b, 'canceled', 1), null, true)).toBe('saved');
    expect(await traceOf()).toEqual(open);
    await sql('delete from auth.subscription where stripe_subscription_id = $1', [b]);
    expect(await save(row(t, a, 'canceled'))).toBe('saved');
    expect(await traceOf()).toEqual(open);
    expect(await save(row(t, b))).toBe('saved');
    expect(await traceOf()).toEqual({ state: 'kept', resolved: true });
    await sql('delete from platform.alerts where subject_id = $1', [t]);
  });

  it('an ended one stays ended, and another tenant’s is refused', async () => {
    const [t, other, sub] = [await tenant(), await tenant(), stripeId('sub')];
    expect(await save(row(t, sub, 'canceled'))).toBe('saved');
    expect(await save(row(t, sub, 'active'))).toBe('ended');
    expect(await save(row(other, sub, 'canceled'))).toBe('refused');
    // Whatever it says: it is not the other tenant's business that it ended.
    expect(await save(row(other, sub, 'active'))).toBe('refused');
    expect((await rowsOf(t)).map((r) => r.status)).toEqual(['canceled']);
    expect(await rowsOf(other)).toEqual([]);
  });

  it('the plan of the price follows, a key no plan has changes nothing', async () => {
    const [t, sub] = [await tenant(), stripeId('sub')];
    const plan = `once${uuid().replaceAll('-', '').slice(-12)}`;
    await sql('insert into platform.plans (key, name, public) values ($1, $1, false)', [plan]);
    const planOf = async () =>
      (await sql('select plan_key from platform.tenants where id = $1::uuid', [t]))[0]?.plan_key;
    for (const planKey of [plan, 'no_such_plan']) {
      const token = await tokenOf(sub);
      const as = { planKey, token, asOf: null, beside: false };
      expect(await api().billing_subscription_save(row(t, sub), as)).toBe('saved');
      expect(await planOf()).toBe(plan);
    }
    // Nor does one that is not current: the workspace may have bought another plan since.
    const later = `${plan}b`;
    await sql('insert into platform.plans (key, name, public) values ($1, $1, false)', [later]);
    for (const status of ['unpaid', 'canceled']) {
      const as = { planKey: later, token: await tokenOf(sub), asOf: null, beside: false };
      expect(await api().billing_subscription_save(row(t, sub, status), as)).toBe('saved');
      expect(await planOf()).toBe(plan);
    }
  });

  // Only a workspace whose AI use is billed takes that lock.
  it.each([
    ['tenant', 'select 1 from platform.tenants where id = $1::uuid and $2::text <> $3 for update'],
    [
      'plan',
      'select 1 from platform.plans where $1::uuid is not null and key in ($2, $3) for update',
    ],
  ])('waits for the row of the %s before it takes the lock of the AI meter', async (_row, hold) => {
    const id = await tenant();
    const sub = stripeId('sub');
    const planKey = `once-${uuid().slice(-12)}`;
    await sql('insert into platform.plans (key, name) values ($1, $1)', [planKey]);
    await sql(
      `insert into platform.tenant_overrides (tenant_id, limits)
       values ($1::uuid, '{"ai.overage": 1, "ai.tokens_month": 1000}'::jsonb)`,
      [id],
    );
    const token = await tokenOf(sub);
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      await c.query(hold, [id, planKey, '']);
      const change = { planKey, token, asOf: null, beside: false };
      const saved = api().billing_subscription_save(row(id, sub), change);
      await new Promise((go) => setTimeout(go, 300));
      // What staff code writes next takes this lock: the save that waits must not hold it.
      await c.query("set local lock_timeout = '2s'");
      await c.query(
        `select pg_advisory_xact_lock(hashtextextended('platform.meter_reports:open', 0))`,
      );
      await c.query('commit');
      expect(await saved).toBe('saved');
    });
    const [now] = await sql('select plan_key from platform.tenants where id = $1::uuid', [id]);
    expect(now?.plan_key).toBe(planKey);
  });
});

describe('billing_clock_at and billing_clock_save', () => {
  const sinceOf = async (tenantId: string) =>
    (await api().tenant_runtime(tenantId))?.pastDueSince ?? null;

  it('writes only over the time that was read, and any other writer is known as of now', async () => {
    const t = await tenant();
    await sql(
      `insert into platform.tenant_billing (tenant_id) values ($1::uuid) on conflict do nothing`,
      [t],
    );
    const seen = await api().billing_clock_at(t);
    const failedAt = at(-60);
    expect(await api().billing_clock_save(t, failedAt, seen, failedAt)).toBe(true);
    expect(await sinceOf(t)).toEqual(failedAt);
    expect(await api().billing_clock_at(t)).toEqual(failedAt);
    expect(await api().billing_clock_save(t, null, seen, at(0))).toBe(false);
    expect(await sinceOf(t)).toEqual(failedAt);
    // An old server, or staff: what the clock says is from now, and can be read back exactly.
    const before = Date.now();
    await api().billing_set_past_due(t, null);
    const now = await api().billing_clock_at(t);
    expect(now?.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(await api().billing_clock_save(t, at(-5), now, at(1))).toBe(true);
  });

  it('of two writers that read the same time the second waits and writes nothing', async () => {
    const t = await tenant();
    await sql(
      `insert into platform.tenant_billing (tenant_id) values ($1::uuid) on conflict do nothing`,
      [t],
    );
    const seen = at(-600);
    await api().billing_clock_save(t, null, await api().billing_clock_at(t), seen);
    const failedAt = at(-60);
    const text = 'select platform_api.billing_clock_save($1::uuid, $2, $3, $2)';
    const second = await during([text, [t, failedAt.toISOString(), seen.toISOString()]], () =>
      api().billing_clock_save(t, null, seen, at(-90)),
    );
    expect(second).toBe(false);
    expect(await sinceOf(t)).toEqual(failedAt);
  });

  // Only a workspace whose AI use is billed takes that lock; staff who change a limit hold the row first.
  it.each(['tenants', 'tenant_billing', 'tenant_overrides'])(
    'waits for the row of %s before it takes the lock of the AI meter',
    async (table) => {
      const t = await tenant();
      await sql(
        `insert into platform.tenant_overrides (tenant_id, limits, grace_until)
         values ($1::uuid, '{"ai.overage": 1, "ai.tokens_month": 1000}'::jsonb, now())`,
        [t],
      );
      await api().billing_clock_save(t, at(-60), await api().billing_clock_at(t), at(-60));
      const seen = await api().billing_clock_at(t);
      await withConn('migrator', 'platform', async (c) => {
        await c.query('begin');
        const key = table === 'tenants' ? 'id' : 'tenant_id';
        await c.query(`select 1 from platform.${table} where ${key} = $1::uuid for update`, [t]);
        const saved = api().billing_clock_save(t, null, seen, at(1));
        await new Promise((go) => setTimeout(go, 300));
        await c.query("set local lock_timeout = '2s'");
        await c.query(
          `select pg_advisory_xact_lock(hashtextextended('platform.meter_reports:open', 0))`,
        );
        await c.query('commit');
        expect(await saved).toBe(true);
      });
      expect(await sinceOf(t)).toBeNull();
    },
  );

  it('an unknown tenant: no time, and TENANT_NOT_FOUND', async () => {
    expect(await api().billing_clock_at(uuid())).toBeNull();
    await expect(api().billing_clock_save(uuid(), null, null, at(0))).rejects.toMatchObject({
      message: expect.stringContaining('TENANT_NOT_FOUND'),
    });
  });
});
