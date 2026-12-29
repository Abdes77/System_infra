// Migration platform/0645 (step T06BS09b): the two races of track T06B.
//   1. `billing_advance` and `billing_notices_claim` (0644) survive a tenant deleted during the
//      run: `billing_state` is STABLE, so it reads the snapshot of the statement that calls it and
//      finds every candidate that statement found. The race is made to happen every time: a
//      second connection holds `platform.tenant_overrides` (read by `billing_state`, not by the
//      two sweeps' own queries) and has deleted two candidates without committing; the sweep
//      starts, waits on that table inside `billing_state`, and the deletion commits while it waits.
//      Before 0645 `billing_state`'s next query took a fresh snapshot and raised
//      `TENANT_NOT_FOUND`. Every sweep runs in a transaction that is rolled back (it acts on every
//      tenant of the shared test database) and is asserted on its own tenants only.
//   2. `billing_subscription_attach` keeps one current subscription per tenant: the first is
//      saved, another refused, the same one again updated, and of two concurrent attaches the
//      second waits for the first and is refused.
// And the reading of one tenant's subscriptions, migration platform/0648.
// The slow file (`billing-races.slow.test.ts`) runs both races many times with real concurrency.
import { describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import { newTenantId as uuid, withConn } from '../../src/testing.ts';

const DAY = 86_400;
const BIG = 1_000_000;
const RUN = Math.random().toString(36).slice(2, 8);
const PLAN = `br_${RUN}`;

/** A plan for the planted tenants, committed once (a plan names no tenant). */
let planMade = false;
async function ensurePlan(): Promise<void> {
  if (planMade) return;
  await withConn('migrator', 'platform', (c) =>
    c.query(`insert into platform.plans (key, name) values ($1, 'BR') on conflict do nothing`, [
      PLAN,
    ]),
  );
  planMade = true;
}

/** One tenant overdue for 60 days and stored `active` (a candidate of both sweeps). */
async function overdueTenant(c: SqlRunner): Promise<string> {
  const id = uuid();
  await c.query(
    `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
     values ($1::uuid, 'BR', $2, 'active', 'eu', 'main', $3)`,
    [id, `br${id.replaceAll('-', '').slice(-14)}`, PLAN],
  );
  await c.query(
    `insert into platform.tenant_billing (tenant_id, past_due_since)
     values ($1::uuid, now() - make_interval(secs => $2::float8))`,
    [id, 60 * DAY],
  );
  return id;
}

/** Deletes tenants as `tenants.delete` does for these rows: notices, billing row, tenant. */
async function deleteTenants(c: SqlRunner, ids: string[]): Promise<void> {
  await c.query('delete from platform.billing_notices where tenant_id = any($1::uuid[])', [ids]);
  await c.query('delete from platform.tenant_billing where tenant_id = any($1::uuid[])', [ids]);
  await c.query('delete from platform.tenants where id = any($1::uuid[])', [ids]);
}

/** Waits until the backend `pid` waits for a lock (at most 5 s). */
async function waitsForLock(c: SqlRunner, pid: number): Promise<void> {
  for (let i = 0; i < 250; i += 1) {
    const [row] = await c.query(
      'select exists (select 1 from pg_locks where pid = $1::int and not granted) as waits',
      [pid],
    );
    if (row?.waits) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`backend ${pid} never waited for a lock`);
}

type Row = Record<string, unknown>;
const tenantsOf = (rows: Row[]): string[] => rows.map((r) => String(r.tenant_id));

/**
 * Runs `sweep` (a statement of `billing_advance` or `billing_notices_claim`) in a rolled-back
 * transaction while two committed candidates are deleted by another connection that commits only
 * once the sweep waits inside `billing_state`. Answers the sweep's rows or its error.
 */
async function sweepDuringDelete(
  sweep: string,
): Promise<{ rows: Row[]; error: string | null; gone: string[] }> {
  await ensurePlan();
  const gone = await withConn('migrator', 'platform', async (c) => [
    await overdueTenant(c),
    await overdueTenant(c),
  ]);
  try {
    return await withConn('migrator', 'platform', (deleter) =>
      withConn('migrator', 'platform', async (sweeper) => {
        const [me] = await sweeper.query('select pg_backend_pid() as pid');
        await deleter.query('begin');
        await deleter.query(`set local lock_timeout = '10s'`);
        await deleter.query('lock table platform.tenant_overrides in access exclusive mode');
        await deleteTenants(deleter, gone);
        await sweeper.query('begin');
        await sweeper.query(`set local lock_timeout = '10s'`);
        const running = sweeper.query(sweep, [BIG]).then(
          (rows) => ({ rows, error: null as string | null }),
          (e: { message?: string }) => ({ rows: [] as Row[], error: String(e.message ?? e) }),
        );
        try {
          await waitsForLock(deleter, Number(me?.pid));
        } finally {
          await deleter.query('commit');
        }
        const out = await running;
        await sweeper.query('rollback');
        return { ...out, gone };
      }),
    );
  } finally {
    await withConn('migrator', 'platform', (c) => deleteTenants(c, gone));
  }
}

describe('the sweep and a deleted tenant (0645)', () => {
  it('billing_state is STABLE: it reads the snapshot of the statement that calls it', async () => {
    const [row] = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select p.provolatile::text as v from pg_proc p
          where p.oid = 'platform_api.billing_state(uuid)'::regprocedure`,
      ),
    );
    expect(row?.v).toBe('s');
  });

  it('billing_advance: a candidate deleted in the same transaction before the call is skipped, the others are advanced', async () => {
    await ensurePlan();
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(`set local lock_timeout = '10s'`);
        const ids = [await overdueTenant(c), await overdueTenant(c), await overdueTenant(c)];
        const [gone, ...kept] = ids as [string, ...string[]];
        await deleteTenants(c, [gone]);
        const rows = (await c.query('select * from platform_api.billing_advance($1::int)', [
          BIG,
        ])) as Row[];
        const own = rows.filter((r) => ids.includes(String(r.tenant_id)));
        expect(own.map((r) => `${r.tenant_id} ${r.from_state}>${r.to_state}`).sort()).toEqual(
          kept.map((id) => `${id} active>shut`).sort(),
        );
        const claimed = (await c.query(
          'select * from platform_api.billing_notices_claim($1::int)',
          [BIG],
        )) as Row[];
        const noticed = new Set(tenantsOf(claimed).filter((id) => ids.includes(id)));
        expect([...noticed].sort()).toEqual([...kept].sort());
      } finally {
        await c.query('rollback');
      }
    });
  });

  it('billing_advance: candidates deleted and committed while the run waits inside billing_state are skipped, the run goes on', async () => {
    const out = await sweepDuringDelete('select * from platform_api.billing_advance($1::int)');
    expect(out.error).toBeNull();
    // The deleted tenants were in the run's snapshot: their rows are dropped where they are locked.
    expect(tenantsOf(out.rows).filter((id) => out.gone.includes(id))).toEqual([]);
  });

  it('billing_notices_claim: candidates deleted and committed while the run waits inside billing_state do not fail it', async () => {
    const out = await sweepDuringDelete(
      'select * from platform_api.billing_notices_claim($1::int)',
    );
    expect(out.error).toBeNull();
  });
});

/** The row of `auth_subscription_save` for a tenant and a Stripe subscription. */
const subRow = (tenantId: string, sub: string, status = 'active') =>
  JSON.stringify({
    id: uuid(),
    plan: 'standard',
    reference_id: tenantId,
    stripe_subscription_id: sub,
    status,
    seats: 1,
  });
const ATTACH = 'select r from platform_api.billing_subscription_attach($1::jsonb) as r';

/** An organization (the tenant of a subscription row) of its own. */
async function organization(c: SqlRunner): Promise<string> {
  const id = uuid();
  await c.query(
    `insert into auth.organization (id, name, slug, created_at) values ($1::uuid, 'BR', $2, now())`,
    [id, `br-${id}`],
  );
  return id;
}

const subsOf = (c: SqlRunner, tenantId: string) =>
  c
    .query(
      `select stripe_subscription_id as s, status from auth.subscription
        where reference_id = $1::uuid order by stripe_subscription_id`,
      [tenantId],
    )
    .then((rows) => rows.map((r) => `${r.s} ${r.status}`));

describe('platform_api.billing_subscription_attach (0645)', () => {
  it('saves the first current subscription, refuses another, updates the same one, never reaches another tenant', async () => {
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        const [t1, t2, t3] = [await organization(c), await organization(c), await organization(c)];
        const [a, b, ended, later] = ['a', 'b', 'ended', 'later'].map(
          (k) => `sub_br_${k}_${uuid()}`,
        );
        const attach = async (row: string) => (await c.query(ATTACH, [row])) as Row[];
        // The first current subscription: saved and answered.
        const [first] = await attach(subRow(t1, String(a)));
        expect(first?.r).toMatchObject({ reference_id: t1, stripe_subscription_id: a });
        // Another one while it is current: refused, nothing written.
        expect(await attach(subRow(t1, String(b)))).toEqual([]);
        // The same one again (completed, then async-paid): updated.
        expect(await attach(subRow(t1, String(a), 'past_due'))).toHaveLength(1);
        expect(await subsOf(c, t1)).toEqual([`${a} past_due`]);
        // t1's subscription named for t2 (no current subscription): t1's row is left alone.
        expect(await attach(subRow(t2, String(a)))).toEqual([]);
        expect(await subsOf(c, t2)).toEqual([]);
        // A tenant whose subscription ended may attach a new one.
        expect(await attach(subRow(t3, String(ended), 'canceled'))).toHaveLength(1);
        expect(await attach(subRow(t3, String(later)))).toHaveLength(1);
        expect(await subsOf(c, t3)).toEqual([`${ended} canceled`, `${later} active`].sort());
        // A row that names no tenant: nothing.
        expect(
          await attach(JSON.stringify({ id: uuid(), stripe_subscription_id: `sub_br_${uuid()}` })),
        ).toEqual([]);
      } finally {
        await c.query('rollback');
      }
    });
  });

  it('of two concurrent attaches of one tenant the second waits for the first and is refused', async () => {
    const tenant = await withConn('migrator', 'platform', (c) => organization(c));
    const [a, b] = [`sub_br_a_${uuid()}`, `sub_br_b_${uuid()}`];
    try {
      await withConn('client', 'platform', (one) =>
        withConn('client', 'platform', async (two) => {
          const [me] = await two.query('select pg_backend_pid() as pid');
          await one.query('begin');
          expect(await one.query(ATTACH, [subRow(tenant, a)])).toHaveLength(1);
          const second = two.query(ATTACH, [subRow(tenant, b)]);
          try {
            await withConn('migrator', 'platform', (c) => waitsForLock(c, Number(me?.pid)));
          } finally {
            await one.query('commit');
          }
          expect(await second).toEqual([]);
        }),
      );
      expect(await withConn('migrator', 'platform', (c) => subsOf(c, tenant))).toEqual([
        `${a} active`,
      ]);
    } finally {
      await withConn('migrator', 'platform', async (c) => {
        await c.query('delete from auth.subscription where reference_id = $1::uuid', [tenant]);
        await c.query('delete from auth.organization where id = $1::uuid', [tenant]);
      });
    }
  });
});

describe('platform_api.billing_subscription_ids (0648)', () => {
  it("answers the Stripe ids of one tenant's rows, whatever their status, up to the limit", async () => {
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        const [t1, t2] = [await organization(c), await organization(c)];
        const made: string[] = [];
        for (const status of ['canceled', 'unpaid', 'active']) {
          const sub = `sub_br_${uuid()}`;
          await c.query(ATTACH, [subRow(t1, sub, status)]);
          made.push(sub);
        }
        await c.query(ATTACH, [subRow(t2, `sub_br_${uuid()}`)]);
        const ids = async (tenant: string | null, limit: number | null) =>
          (
            (await c.query(
              'select platform_api.billing_subscription_ids($1::uuid, $2::int) as id',
              [tenant, limit],
            )) as { id: string }[]
          ).map((r) => r.id);
        expect((await ids(t1, 20)).sort()).toEqual(made.sort());
        expect(await ids(t1, 2)).toEqual((await ids(t1, 20)).slice(0, 2));
        for (const none of [0, -1, null]) expect(await ids(t1, none)).toEqual([]);
        expect(await ids(null, 20)).toEqual([]);
        expect(await ids(uuid(), 20)).toEqual([]);
      } finally {
        await c.query('rollback');
      }
    });
  });
});
