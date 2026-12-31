// Migration platform/5989: the closed workspaces of a person (`closed_tenants_of`): members only, since
// when and why, and nothing else. Called in a transaction that is rolled back; the rows are this file's.
import { describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import { platformApi } from '../../src/platform-api.ts';
import { newTenantId as uuid, withConn } from '../../src/testing.ts';

async function rolledBack<T>(fn: (c: SqlRunner) => Promise<T>): Promise<T> {
  return withConn('migrator', 'platform', async (c) => {
    await c.query('begin');
    try {
      await c.query(
        `insert into platform.plans (key, name) values ('cw_plan', 'CW') on conflict do nothing`,
      );
      return await fn(c);
    } finally {
      await c.query('rollback');
    }
  });
}

async function user(c: SqlRunner): Promise<string> {
  const id = uuid();
  await c.query(
    `insert into auth."user" (id, name, email, email_verified, created_at, updated_at)
     values ($1::uuid, 'CW', $2, true, now(), now())`,
    [id, `${id}@example.test`],
  );
  return id;
}

/** A tenant with its organization; `trialEnd`: days from now to the end of a trial without a card. */
async function tenant(c: SqlRunner, name: string, trialEnd: number | null = null): Promise<string> {
  const id = uuid();
  const subdomain = `c${id.replaceAll('-', '').slice(-14)}`;
  await c.query(
    `insert into platform.tenants (id, subdomain, name, region, database_id, plan_key)
     select $1::uuid, $2, $3, 'eu', (select id from platform.databases limit 1), 'cw_plan'`,
    [id, subdomain, name],
  );
  await c.query(
    `insert into platform.tenant_billing (tenant_id, trial_ends_at)
     values ($1::uuid, now() + $2::int * interval '1 day')`,
    [id, trialEnd],
  );
  await c.query(
    `insert into auth.organization (id, name, slug, created_at) values ($1::uuid, $2, $3, now())`,
    [id, `Organization ${name}`, subdomain],
  );
  return id;
}
const member = (c: SqlRunner, tenantId: string, userId: string) =>
  c.query(
    `insert into auth.member (id, organization_id, user_id, created_at)
     values ($1::uuid, $2::uuid, $3::uuid, now())`,
    [uuid(), tenantId, userId],
  );
const close = (c: SqlRunner, tenantId: string) =>
  c.query(`update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`, [
    tenantId,
  ]);
const closedOf = (c: SqlRunner, userId: string) =>
  c.query('select * from platform_api.closed_tenants_of($1::uuid)', [userId]);

describe('platform_api.closed_tenants_of', () => {
  it('answers exactly id, name, time and reason of the closed workspaces the person is a member of', async () => {
    await rolledBack(async (c) => {
      const [me, other, invited] = [await user(c), await user(c), await user(c)];
      const [open, shut, theirs] = [
        await tenant(c, 'Open'),
        await tenant(c, 'Shut'),
        await tenant(c, 'Theirs'),
      ];
      for (const id of [open, shut]) await member(c, id, me);
      await member(c, theirs, other);
      await close(c, shut);
      await close(c, theirs);
      await c.query(
        `insert into auth.invitation (id, organization_id, email, status, expires_at, inviter_id)
         values ($1::uuid, $2::uuid, $3, 'pending', now() + interval '2 days', $4::uuid)`,
        [uuid(), shut, `${invited}@example.test`, me],
      );
      expect(await closedOf(c, me)).toEqual([
        { tenant_id: shut, name: 'Shut', closed_at: expect.any(Date), reason: 'closed' },
      ]);
      expect((await closedOf(c, other)).map((r) => r.tenant_id)).toEqual([theirs]);
      expect(await closedOf(c, invited)).toEqual([]);
      expect(await closedOf(c, uuid())).toEqual([]);
      // While its data is being deleted its member reads the same, until his membership is gone too.
      await c.query(
        `insert into platform.tenant_operations (id, tenant_id, kind, state, cursor)
         values ($1::uuid, $2::uuid, 'delete', 'running', '{"phase": "purge"}')`,
        [uuid(), shut],
      );
      expect(await closedOf(c, me)).toMatchObject([{ tenant_id: shut, reason: 'closed' }]);
      await c.query('delete from auth.member where organization_id = $1::uuid', [shut]);
      expect(await closedOf(c, me)).toEqual([]);
    });
  });

  it('a trial that ended says so before the sweep stored it, after it, and whatever staff set since', async () => {
    await rolledBack(async (c) => {
      const me = await user(c);
      // The policy `default` reads on for 30 days: this trial is over since a day.
      const ended = await tenant(c, 'Ended', -31);
      const reading = await tenant(c, 'Reading', -5);
      for (const id of [ended, reading]) await member(c, id, me);
      const [before, ...more] = await closedOf(c, me);
      expect(more).toEqual([]);
      expect(before).toMatchObject({ tenant_id: ended, reason: 'trial_ended' });
      const since = before?.closed_at as Date;
      expect(Date.now() - since.getTime()).toBeGreaterThan(86_000_000);

      await c.query('select * from platform_api.billing_advance(1000000)');
      const [row] = await c.query('select status from platform.tenants where id = $1::uuid', [
        ended,
      ]);
      expect(row?.status).toBe('closed');
      const stored = { tenant_id: ended, reason: 'trial_ended' };
      expect(await closedOf(c, me)).toMatchObject([stored]);
      // A fixed shut date in the future would make it a trial that closes later.
      await c.query(
        `insert into platform.tenant_overrides (tenant_id, shut_until)
         values ($1::uuid, now() + interval '20 days')
         on conflict (tenant_id) do update set shut_until = excluded.shut_until`,
        [ended],
      );
      await c.query('select * from platform_api.billing_advance(1000000)');
      expect(await closedOf(c, me)).toMatchObject([stored]);
    });
  });

  it('a trial that staff closed while it ran, or while it was read-only, is "closed", swept or not', async () => {
    await rolledBack(async (c) => {
      const me = await user(c);
      for (const [name, days] of [
        ['A', 5],
        ['B', -5],
      ] as const) {
        const id = await tenant(c, name, days);
        await member(c, id, me);
        await close(c, id);
      }
      const reasons = async () => (await closedOf(c, me)).map((r) => [r.name, r.reason]);
      const want = [
        ['A', 'closed'],
        ['B', 'closed'],
      ];
      expect(await reasons()).toEqual(want);
      await c.query('select * from platform_api.billing_advance(1000000)');
      expect(await reasons()).toEqual(want);
    });
  });

  it('an unpaid workspace is shut, not closed: no row', async () => {
    await rolledBack(async (c) => {
      const me = await user(c);
      const id = await tenant(c, 'Unpaid');
      await member(c, id, me);
      await c.query(
        `update platform.tenant_billing set past_due_since = now() - interval '400 days'
          where tenant_id = $1::uuid`,
        [id],
      );
      await c.query('select * from platform_api.billing_advance(1000000)');
      const [state] = await c.query('select state from platform_api.billing_state($1::uuid)', [id]);
      expect(state?.state).toBe('shut');
      expect(await closedOf(c, me)).toEqual([]);
    });
  });

  it('is security definer with a fixed search_path, for the two API roles by name', async () => {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select p.prosecdef as definer, array_to_string(p.proconfig, ';') as config,
                (select string_agg(a.grantee::regrole::text, ',' order by a.grantee::regrole::text)
                   from aclexplode(p.proacl) a where a.grantee <> p.proowner) as grantees
           from pg_proc p where p.oid = 'platform_api.closed_tenants_of(uuid)'::regprocedure`,
      ),
    );
    expect(rows).toEqual([
      {
        definer: true,
        config: 'search_path=pg_catalog, platform, pg_temp',
        grantees: 'erp_admin,erp_client',
      },
    ]);
    expect(await platformApi('client').closed_tenants_of(uuid())).toEqual([]);
  });
});
