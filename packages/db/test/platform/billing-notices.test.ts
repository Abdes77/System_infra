// Migration platform/0644: `platform_api.billing_advance` (the stored state follows the computed
// one; only a card-less trial that ended unpaid is closed), `billing_notices_claim` (the due
// notices of docs/design/part-06.md 3.3, each claimed once, only the newest passed reminder day)
// and `billing_notice_sent`. Both claim and advance act on every tenant of the shared test
// database, so each of their cases runs as the migrator in a transaction that is rolled back and
// asserts only on the tenants it planted there; the calls through `platformApi()` that commit
// touch nothing but a tenant of their own.
import { describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import { BILLING_NOTICE_KINDS, PlatformApiError, platformApi } from '../../src/index.ts';
import { createTestTenant, newTenantId as uuid, withConn } from '../../src/testing.ts';

const DAY = 86_400;
const BIG = 1_000_000;
const RUN = Math.random().toString(36).slice(2, 8);
const PLAN = `bn_${RUN}`;

/** Runs `fn` on one migrator connection in a transaction that is always rolled back. */
async function rolledBack<T>(fn: (c: SqlRunner) => Promise<T>): Promise<T> {
  return withConn('migrator', 'platform', async (c) => {
    await c.query('begin');
    try {
      await c.query(`set local timezone = 'UTC'`);
      await c.query(`set local lock_timeout = '10s'`);
      await c.query(`insert into platform.plans (key, name) values ($1, 'BN')`, [PLAN]);
      return await fn(c);
    } finally {
      await c.query('rollback');
    }
  });
}

interface Fixture {
  status?: 'active' | 'closed';
  /** Seconds from the transaction's `now()`. */
  pastDue?: number;
  trialEnds?: number;
  /** The stored state (default `active`). */
  stored?: string;
  /** An `auth.subscription` row: status and trial end in seconds from now. */
  sub?: { status: string; trialEnd?: number };
}

/** Inserts one tenant with its billing row as the fixture says; returns its id. */
async function tenant(c: SqlRunner, f: Fixture): Promise<string> {
  const id = uuid();
  const at = (s: number | undefined) => (s === undefined ? null : s);
  await c.query(
    `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key, closed_at)
     values ($1::uuid, 'BN', $2, $3, 'eu', 'main', $4,
             case when $3 = 'closed' then now() - interval '2 days' end)`,
    [id, `bn${id.replaceAll('-', '').slice(-14)}`, f.status ?? 'active', PLAN],
  );
  await c.query(
    `insert into platform.tenant_billing (tenant_id, past_due_since, trial_ends_at, state)
     values ($1::uuid, now() + make_interval(secs => $2::float8),
             now() + make_interval(secs => $3::float8), $4)`,
    [id, at(f.pastDue), at(f.trialEnds), f.stored ?? 'active'],
  );
  if (f.sub) {
    await c.query(
      `insert into auth.organization (id, name, slug, created_at) values ($1::uuid, 'BN', $2, now())`,
      [id, `bn-${id}`],
    );
    await c.query(
      `insert into auth.subscription (id, plan, reference_id, status, trial_end)
       values ($1::uuid, $2, $3::uuid, $4, now() + make_interval(secs => $5::float8))`,
      [uuid(), PLAN, id, f.sub.status, at(f.sub.trialEnd)],
    );
  }
  return id;
}

type Row = Record<string, unknown>;
const only = (rows: Row[], ids: string[]): Row[] =>
  rows.filter((r) => ids.includes(String(r.tenant_id)));
const advance = (c: SqlRunner, limit = BIG) =>
  c.query('select * from platform_api.billing_advance($1::int)', [limit]);
const claim = (c: SqlRunner, limit = BIG) =>
  c.query('select * from platform_api.billing_notices_claim($1::int)', [limit]);

/** The stored state, `state_since` in seconds from now, the status and whether `closed_at` is now. */
async function storedOf(c: SqlRunner, id: string) {
  const [row] = await c.query(
    `select b.state, round(extract(epoch from (b.state_since - now())))::int as since,
            t.status, t.closed_at = now() as closed_now
       from platform.tenant_billing b join platform.tenants t on t.id = b.tenant_id
      where b.tenant_id = $1::uuid`,
    [id],
  );
  return row;
}

/** The notices of the tenants: `key kind sent|unsent attempts`, sorted. */
async function noticesOf(c: SqlRunner, ids: string[]): Promise<string[]> {
  const rows = await c.query(
    `select n.key, n.kind, n.sent_at is not null as sent, n.attempts
       from platform.billing_notices n where n.tenant_id = any($1::uuid[]) order by 1`,
    [ids],
  );
  return rows.map((r) => `${r.key} ${r.kind} ${r.sent ? 'sent' : 'unsent'} ${r.attempts}`);
}

/** The UTC day (`YYYY-MM-DD`) of a time `secs` from the transaction's `now()`. */
async function dayOf(c: SqlRunner, secs: number): Promise<string> {
  const [row] = await c.query(
    `select to_char(timezone('UTC', now() + make_interval(secs => $1::float8)), 'YYYY-MM-DD') as d`,
    [secs],
  );
  return String(row?.d);
}

describe('platform_api.billing_advance (migration 0644)', () => {
  it('stores the computed state with state_since, answers what changed, closes only an ended card-less trial', async () => {
    await rolledBack(async (c) => {
      const ids = {
        ok: await tenant(c, {}),
        inLine: await tenant(c, { pastDue: -2 * DAY, stored: 'past_due' }),
        overdue: await tenant(c, { pastDue: -2 * DAY }),
        graceOver: await tenant(c, { pastDue: -20 * DAY }),
        unpaidLong: await tenant(c, { pastDue: -400 * DAY }),
        trial: await tenant(c, { trialEnds: 5 * DAY }),
        trialOver: await tenant(c, { trialEnds: -5 * DAY }),
        trialGone: await tenant(c, { trialEnds: -40 * DAY }),
        trialPaid: await tenant(c, { trialEnds: -40 * DAY, sub: { status: 'active' } }),
        stripeTrial: await tenant(c, { sub: { status: 'trialing', trialEnd: 3 * DAY } }),
        staffClosed: await tenant(c, { status: 'closed' }),
        backToActive: await tenant(c, { stored: 'restricted' }),
      };
      const own = Object.values(ids);
      const rows = only(await advance(c), own);
      const changed = Object.fromEntries(
        rows.map((r) => [String(r.tenant_id), `${r.from_state}>${r.to_state}`]),
      );
      const name = (id: string) => Object.entries(ids).find(([, v]) => v === id)?.[0];
      expect(Object.fromEntries(Object.entries(changed).map(([k, v]) => [name(k), v]))).toEqual({
        overdue: 'active>past_due',
        graceOver: 'active>restricted',
        unpaidLong: 'active>shut',
        trial: 'active>trialing',
        trialOver: 'active>restricted',
        trialGone: 'active>closed',
        stripeTrial: 'active>trialing',
        staffClosed: 'active>closed',
        backToActive: 'restricted>active',
      });
      // Ascending by tenant id.
      const order = rows.map((r) => String(r.tenant_id));
      expect(order).toEqual(order.slice().sort());

      // state_since: where the dates say the state began (default policy: 14 and 30 days, read
      // only 30 days after a trial), else now.
      expect(await storedOf(c, ids.overdue)).toMatchObject({ state: 'past_due', since: -2 * DAY });
      expect(await storedOf(c, ids.graceOver)).toMatchObject({
        state: 'restricted',
        since: -6 * DAY,
        status: 'active',
      });
      expect(await storedOf(c, ids.unpaidLong)).toMatchObject({
        state: 'shut',
        since: -370 * DAY,
        status: 'active',
        closed_now: null,
      });
      expect(await storedOf(c, ids.trial)).toMatchObject({ state: 'trialing', since: 0 });
      expect(await storedOf(c, ids.trialOver)).toMatchObject({
        state: 'restricted',
        since: -5 * DAY,
        status: 'active',
      });
      expect(await storedOf(c, ids.trialGone)).toEqual({
        state: 'closed',
        since: -10 * DAY,
        status: 'closed',
        closed_now: true,
      });
      expect(await storedOf(c, ids.trialPaid)).toMatchObject({ state: 'active', status: 'active' });
      expect(await storedOf(c, ids.staffClosed)).toEqual({
        state: 'closed',
        since: -2 * DAY,
        status: 'closed',
        closed_now: false,
      });
      expect(await storedOf(c, ids.backToActive)).toMatchObject({ state: 'active', since: 0 });

      // In line now: a second call changes none of them.
      expect(only(await advance(c), own)).toEqual([]);
    });
  });

  it('a failed payment never closes a tenant, whatever its overrides', async () => {
    await rolledBack(async (c) => {
      const id = await tenant(c, { pastDue: -900 * DAY });
      await c.query(
        `insert into platform.tenant_overrides (tenant_id, shut_until) values ($1::uuid, now() - interval '800 days')`,
        [id],
      );
      expect(only(await advance(c), [id])).toEqual([
        { tenant_id: id, from_state: 'active', to_state: 'shut' },
      ]);
      expect(await storedOf(c, id)).toMatchObject({ state: 'shut', status: 'active' });
    });
  });

  it('answers at most p_limit rows; 0 changes nothing; INVALID_LIMIT for null and negative', async () => {
    await rolledBack(async (c) => {
      const ids = [
        await tenant(c, { pastDue: -DAY }),
        await tenant(c, { pastDue: -DAY }),
        await tenant(c, { pastDue: -DAY }),
      ];
      expect(await advance(c, 0)).toEqual([]);
      // Three of its own differ and none can be held by another transaction: exactly one row.
      const one = await advance(c, 1);
      expect(one.length).toBe(1);
      const rest = only(await advance(c), ids).length;
      expect(only(await advance(c), ids)).toEqual([]);
      expect(rest + only(one, ids).length).toBe(3);
    });
    for (const limit of [-1, null]) {
      const failed = await withConn('migrator', 'platform', (c) =>
        c.query('select * from platform_api.billing_advance($1::int)', [limit]).then(
          () => 'resolved',
          (e: { message?: string }) => String(e.message),
        ),
      );
      expect(failed).toBe('INVALID_LIMIT');
    }
  });
});

describe('platform_api.billing_notices_claim and billing_notice_sent (migration 0644)', () => {
  it('names the seven kinds', () => {
    expect(BILLING_NOTICE_KINDS).toEqual([
      'payment_failed',
      'trial_ending',
      'restricted',
      'shut',
      'closed',
      'ending',
      'ended',
    ]);
  });

  it('claims each due notice once with its key and kind; of the reminder days passed only the newest', async () => {
    await rolledBack(async (c) => {
      const ids = {
        overdue: await tenant(c, { pastDue: -8 * DAY - 60 }),
        graceOver: await tenant(c, { pastDue: -20 * DAY }),
        soon: await tenant(c, { trialEnds: DAY - 3600 }),
        week: await tenant(c, { trialEnds: 3 * DAY }),
        later: await tenant(c, { trialEnds: 10 * DAY }),
        gone: await tenant(c, { trialEnds: -40 * DAY }),
        stripe: await tenant(c, { sub: { status: 'trialing', trialEnd: DAY / 2 } }),
        paid: await tenant(c, {}),
      };
      const own = Object.values(ids);
      await advance(c);
      const rows = only(await claim(c), own);
      for (const row of rows) expect(Object.keys(row).sort()).toEqual(['key', 'kind', 'tenant_id']);
      const overdue = await dayOf(c, -8 * DAY - 60);
      const graceOver = await dayOf(c, -20 * DAY);
      const restrictedSince = await dayOf(c, -6 * DAY);
      const closedSince = await dayOf(c, -10 * DAY);
      const want = [
        [ids.overdue, `past_due:${overdue}:d7`, 'payment_failed'],
        [ids.graceOver, `past_due:${graceOver}:d12`, 'payment_failed'],
        [ids.graceOver, `restricted:${restrictedSince}`, 'restricted'],
        [ids.soon, `trial:${await dayOf(c, DAY - 3600)}:b1`, 'trial_ending'],
        [ids.week, `trial:${await dayOf(c, 3 * DAY)}:b7`, 'trial_ending'],
        [ids.gone, `closed:${closedSince}`, 'closed'],
        [ids.stripe, `trial:${await dayOf(c, DAY / 2)}:b1`, 'trial_ending'],
      ].map(([tenant_id, key, kind]) => ({ tenant_id, key, kind }));
      const sort = (list: Row[]) =>
        list
          .map((r) => `${r.tenant_id} ${r.key} ${r.kind}`)
          .sort()
          .join('\n');
      expect(sort(rows)).toBe(sort(want));

      // The older reminder days are inserted as sent; the claimed ones are not sent yet.
      expect(await noticesOf(c, [ids.overdue])).toEqual([
        `past_due:${overdue}:d0 payment_failed sent 1`,
        `past_due:${overdue}:d3 payment_failed sent 1`,
        `past_due:${overdue}:d7 payment_failed unsent 1`,
      ]);
      expect(await noticesOf(c, [ids.graceOver])).toEqual([
        `past_due:${graceOver}:d0 payment_failed sent 1`,
        `past_due:${graceOver}:d12 payment_failed unsent 1`,
        `past_due:${graceOver}:d3 payment_failed sent 1`,
        `past_due:${graceOver}:d7 payment_failed sent 1`,
        `restricted:${restrictedSince} restricted unsent 1`,
      ]);
      const soonDay = await dayOf(c, DAY - 3600);
      expect(await noticesOf(c, [ids.soon])).toEqual([
        `trial:${soonDay}:b1 trial_ending unsent 1`,
        `trial:${soonDay}:b7 trial_ending sent 1`,
      ]);
      expect(await noticesOf(c, [ids.later, ids.paid])).toEqual([]);

      // Claimed once: a second call answers none of them and writes nothing for them.
      const before = await noticesOf(c, own);
      expect(only(await claim(c), own)).toEqual([]);
      expect(await noticesOf(c, own)).toEqual(before);

      // billing_notice_sent: sets sent_at once; a sent or unknown notice stays as it is.
      const sent = async (id: string, key: string) =>
        c.query('select platform_api.billing_notice_sent($1::uuid, $2::text)', [id, key]);
      const sentAt = async (id: string, key: string) =>
        (
          await c.query(
            `select sent_at from platform.billing_notices where tenant_id = $1::uuid and key = $2`,
            [id, key],
          )
        )[0]?.sent_at;
      const key = `past_due:${overdue}:d7`;
      await sent(ids.overdue, key);
      const first = await sentAt(ids.overdue, key);
      expect(first).toBeInstanceOf(Date);
      await c.query(
        `update platform.billing_notices set sent_at = sent_at - interval '1 minute'
          where tenant_id = $1::uuid and key = $2`,
        [ids.overdue, key],
      );
      const moved = await sentAt(ids.overdue, key);
      await sent(ids.overdue, key);
      expect(await sentAt(ids.overdue, key)).toEqual(moved);
      // Another tenant's id with this key, or an unknown key: nothing changes.
      const all = await noticesOf(c, own);
      await sent(ids.graceOver, key);
      await sent(ids.overdue, 'past_due:2000-01-01:d0');
      expect(await noticesOf(c, own)).toEqual(all);
    });
  });

  it('the state notices follow the stored state only while billing_state gives the same', async () => {
    await rolledBack(async (c) => {
      // Stored `shut`, but the payment came: no `shut` notice; the advance then stores `active`.
      const paid = await tenant(c, { stored: 'shut' });
      expect(only(await claim(c), [paid])).toEqual([]);
      expect(only(await advance(c), [paid])).toEqual([
        { tenant_id: paid, from_state: 'shut', to_state: 'active' },
      ]);
      expect(await noticesOf(c, [paid])).toEqual([]);
    });
  });

  it('answers at most p_limit rows; 0 reads and writes nothing; INVALID_LIMIT for null and negative', async () => {
    await rolledBack(async (c) => {
      const ids = [
        await tenant(c, { pastDue: -60 }),
        await tenant(c, { pastDue: -60 }),
        await tenant(c, { pastDue: -60 }),
      ];
      expect(await claim(c, 0)).toEqual([]);
      expect(await noticesOf(c, ids)).toEqual([]);
      expect((await claim(c, 1)).length).toBe(1);
      only(await claim(c), ids);
      expect((await noticesOf(c, ids)).length).toBe(3);
    });
    // The repeats count against the limit: with the oldest unsent claim of the database planted
    // more than an hour back, a limit of 1 answers that repeat alone and claims nothing new.
    await rolledBack(async (c) => {
      const [old, fresh] = [await tenant(c, { pastDue: -60 }), await tenant(c, { pastDue: -60 })];
      await c.query(
        `insert into platform.billing_notices (tenant_id, key, kind, claimed_at)
         values ($1::uuid, 'past_due:2000-01-01:d0', 'payment_failed', '2000-01-01T00:00:00Z')`,
        [old],
      );
      expect(await claim(c, 1)).toEqual([
        { tenant_id: old, key: 'past_due:2000-01-01:d0', kind: 'payment_failed' },
      ]);
      expect(await noticesOf(c, [old, fresh])).toEqual([
        'past_due:2000-01-01:d0 payment_failed unsent 2',
      ]);
    });
    for (const limit of [-1, null]) {
      const failed = await withConn('migrator', 'platform', (c) =>
        c.query('select * from platform_api.billing_notices_claim($1::int)', [limit]).then(
          () => 'resolved',
          (e: { message?: string }) => String(e.message),
        ),
      );
      expect(failed).toBe('INVALID_LIMIT');
    }
  });

  it('through platformApi(): INVALID_LIMIT is a PlatformApiError, a limit of 0 answers nothing, billing_notice_sent marks a notice of its own tenant', async () => {
    const pa = platformApi('client');
    const code = (p: Promise<unknown>) =>
      p.then(
        () => 'resolved',
        (e: unknown) => (e instanceof PlatformApiError ? e.code : String(e)),
      );
    expect(await code(pa.billing_advance(-1))).toBe('INVALID_LIMIT');
    expect(await code(pa.billing_notices_claim(-1))).toBe('INVALID_LIMIT');
    expect(await pa.billing_advance(0)).toEqual([]);
    expect(await pa.billing_notices_claim(0)).toEqual([]);
    const { tenantId } = await createTestTenant();
    const key = `past_due:2026-01-02:d0`;
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.billing_notices (tenant_id, key, kind) values ($1::uuid, $2, 'payment_failed')`,
        [tenantId, key],
      ),
    );
    await pa.billing_notice_sent(tenantId, key);
    const [row] = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select sent_at is not null as sent, attempts from platform.billing_notices
          where tenant_id = $1::uuid and key = $2`,
        [tenantId, key],
      ),
    );
    expect(row).toEqual({ sent: true, attempts: 1 });
  });
});

describe('0644 grants and settings', () => {
  it('every function is security definer with pg_temp last, executable by the two app roles only; the table by no client', async () => {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select p.proname::text as name, p.prosecdef as definer,
                replace(array_to_string(p.proconfig, ';'), ' ', '') as config,
                has_function_privilege('erp_client', p.oid, 'EXECUTE') as client,
                has_function_privilege('erp_admin', p.oid, 'EXECUTE') as admin,
                has_function_privilege('public', p.oid, 'EXECUTE') as public
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'platform_api'
            and p.proname in ('billing_advance', 'billing_notices_claim', 'billing_notice_sent')
          order by 1`,
      ),
    );
    const want = (name: string) => ({
      name,
      definer: true,
      config: 'search_path=pg_catalog,platform,pg_temp',
      client: true,
      admin: true,
      public: false,
    });
    expect(rows).toEqual(
      ['billing_advance', 'billing_notice_sent', 'billing_notices_claim'].map(want),
    );
    const [table] = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select has_table_privilege('erp_client', 'platform.billing_notices',
                  'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') as client`,
      ),
    );
    expect(table).toEqual({ client: false });
  });
});
