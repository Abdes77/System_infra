// Migration platform/0645 (step T06BS09b), the slower cases, with real concurrency:
//   1. one connection deletes tenants, one at a time and committed (as `tenants.delete` does), while
//      another runs `billing_advance` and `billing_notices_claim` in a loop, each run in a
//      transaction that is rolled back (both act on every tenant of the shared test database):
//      no run fails (before 0645 a tenant deleted during a run raised `TENANT_NOT_FOUND`), and no
//      run answers a tenant deleted before it started;
//   2. two connections attach two different paid subscriptions to one tenant at the same moment,
//      for many tenants: exactly one call of each pair saves, and each tenant keeps exactly one
//      subscription.
// Left out of `pnpm verify` (`*.slow.test.ts`); `ERP_SLOW_TESTS=1` collects it.
import { describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import { newTenantId as uuid, withConn } from '../../src/testing.ts';

const DAY = 86_400;
const BIG = 1_000_000;
const RUN = Math.random().toString(36).slice(2, 8);
const PLAN = `brs_${RUN}`;
const TENANTS = 120;
const PAIRS = 25;

/** One tenant overdue for 60 days and stored `active` (a candidate of both sweeps). */
async function overdueTenant(c: SqlRunner): Promise<string> {
  const id = uuid();
  await c.query(
    `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
     values ($1::uuid, 'BRS', $2, 'active', 'eu', 'main', $3)`,
    [id, `brs${id.replaceAll('-', '').slice(-14)}`, PLAN],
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

describe('the sweep while tenants are deleted (0645, slow)', () => {
  it('billing_advance and billing_notices_claim in a loop never fail while another connection deletes their candidates', async () => {
    await withConn('migrator', 'platform', (c) =>
      c.query(`insert into platform.plans (key, name) values ($1, 'BRS')`, [PLAN]),
    );
    const ids = await withConn('migrator', 'platform', async (c) => {
      const out: string[] = [];
      for (let i = 0; i < TENANTS; i += 1) out.push(await overdueTenant(c));
      return out;
    });
    const deleted = new Set<string>();
    let done = false;
    const failures: string[] = [];
    let runs = 0;
    try {
      const deleter = withConn('migrator', 'platform', async (c) => {
        try {
          for (const id of ids) {
            await c.query('begin');
            await deleteTenants(c, [id]);
            await c.query('commit');
            deleted.add(id);
            await new Promise((r) => setTimeout(r, 5));
          }
        } finally {
          done = true;
        }
      });
      const sweeper = withConn('migrator', 'platform', async (c) => {
        while (!done || runs < 3) {
          for (const sweep of ['billing_advance', 'billing_notices_claim']) {
            const before = new Set(deleted);
            await c.query('begin');
            try {
              await c.query(`set local lock_timeout = '10s'`);
              const rows = await c.query(`select * from platform_api.${sweep}($1::int)`, [BIG]);
              const stale = rows.map((r) => String(r.tenant_id)).filter((id) => before.has(id));
              if (stale.length > 0) failures.push(`${sweep}: answered deleted ${stale.join(',')}`);
            } catch (error) {
              failures.push(`${sweep}: ${(error as Error).message}`);
            } finally {
              await c.query('rollback');
            }
          }
          runs += 1;
        }
      });
      await Promise.all([deleter, sweeper]);
    } finally {
      await withConn('migrator', 'platform', async (c) => {
        await deleteTenants(c, ids);
        await c.query('delete from platform.plans where key = $1', [PLAN]);
      });
    }
    expect(failures).toEqual([]);
    expect(deleted.size).toBe(TENANTS);
    expect(runs).toBeGreaterThan(3);
  }, 300_000);
});

/** The row of `auth_subscription_save` for a tenant and a Stripe subscription. */
const subRow = (tenantId: string, sub: string) =>
  JSON.stringify({
    id: uuid(),
    plan: 'standard',
    reference_id: tenantId,
    stripe_subscription_id: sub,
    status: 'active',
    seats: 1,
  });
const ATTACH = 'select r from platform_api.billing_subscription_attach($1::jsonb) as r';

describe('concurrent attaches of one tenant (0645, slow)', () => {
  it('two different subscriptions attached at the same moment: exactly one is kept, for every tenant', async () => {
    const tenants = await withConn('migrator', 'platform', async (c) => {
      const out: string[] = [];
      for (let i = 0; i < PAIRS; i += 1) {
        const id = uuid();
        await c.query(
          `insert into auth.organization (id, name, slug, created_at)
           values ($1::uuid, 'BRS', $2, now())`,
          [id, `brs-${id}`],
        );
        out.push(id);
      }
      return out;
    });
    try {
      await withConn('client', 'platform', (one) =>
        withConn('client', 'platform', async (two) => {
          for (const tenant of tenants) {
            const [a, b] = await Promise.all([
              one.query(ATTACH, [subRow(tenant, `sub_brs_a_${uuid()}`)]),
              two.query(ATTACH, [subRow(tenant, `sub_brs_b_${uuid()}`)]),
            ]);
            expect(a.length + b.length, tenant).toBe(1);
          }
        }),
      );
      const counts = await withConn('migrator', 'platform', (c) =>
        c.query(
          `select o.id::text as id, count(s.id)::int as n
             from auth.organization o left join auth.subscription s on s.reference_id = o.id
            where o.id = any($1::uuid[]) group by o.id`,
          [tenants],
        ),
      );
      expect(counts.map((r) => r.n)).toEqual(tenants.map(() => 1));
    } finally {
      await withConn('migrator', 'platform', async (c) => {
        await c.query('delete from auth.subscription where reference_id = any($1::uuid[])', [
          tenants,
        ]);
        await c.query('delete from auth.organization where id = any($1::uuid[])', [tenants]);
      });
    }
  }, 120_000);
});
