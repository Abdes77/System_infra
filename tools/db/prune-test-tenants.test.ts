// pruneTestTenants closes old active tenants only, once, and the global setup of this run pruned.
// deleteClosedTestTenants deletes closed tenants with every row they own (the tenant tables of
// every tenant database, the job rows, the platform and sign-in rows); deleteOldTestRows deletes
// the old rows that outlive a tenant or never had one. Neither ever touches anything but a local
// test database (assertLocalTestDatabases).
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest';
import { newId } from '../../packages/db/src/id.ts';
import { createTestTenant, tenantDatabases, withConn } from '../../packages/db/src/testing.ts';
import { seedRestoreTenant } from '../../packages/server-admin/test/restore/support.ts';
import { holdOldRows } from '../../packages/server-admin/test/revenue/old-rows.ts';
import { SETUP_DELETE } from './global-setup.mjs';
import { literal, psql, superuser, TEST_LOCKS } from './lib.mjs';
import {
  assertLocalTestDatabases,
  deleteClosedTestTenants,
  deleteOldTestRows,
  pruneTestTenants,
  testPlatformDatabase,
} from './prune-test-tenants.mjs';

declare module 'vitest' {
  export interface ProvidedContext {
    staleTenantsClosed: number;
    staleTenantsDeleted: number;
    oldRowsDeleted: number;
  }
}

/** The sign-ups of `plantWithoutTenant`, some of them fifty and a hundred years old. */
const plantedSignups: string[] = [];
let release: (() => Promise<void>) | undefined;
beforeAll(async () => {
  release = await holdOldRows();
}, 120_000);
// What a case leaves on purpose goes too: a test of revenue empties those years, and a sign-up with
// a funnel event stops it.
afterAll(async () => {
  try {
    await withConn('migrator', 'platform', async (conn) => {
      await conn.query('delete from platform.funnel_events where signup_id = any($1::uuid[])', [
        plantedSignups,
      ]);
      await conn.query('delete from platform.signups where id = any($1::uuid[])', [plantedSignups]);
    });
  } finally {
    await release?.();
  }
});

async function swept(): Promise<Set<string>> {
  return withConn('client', 'platform', async (conn) => {
    const ids = new Set<string>();
    let after: string | null = null;
    for (;;) {
      const rows: { sweep_tenants: string }[] = await conn.query(
        'select * from platform_api.sweep_tenants($1::uuid, 1000) as sweep_tenants',
        [after],
      );
      if (rows.length === 0) return ids;
      for (const r of rows) ids.add(r.sweep_tenants);
      after = rows[rows.length - 1]!.sweep_tenants;
    }
  });
}

async function closedAt(id: string): Promise<string | null> {
  return withConn('migrator', 'platform', async (conn) => {
    const rows = await conn.query(
      'select closed_at::text as c, status from platform.tenants where id = $1::uuid',
      [id],
    );
    return rows[0]!.c as string | null;
  });
}

describe('pruneTestTenants', () => {
  it('rejects a limit that is not a positive whole number', () => {
    for (const bad of [0, -1, 1.5, Number.NaN, '5' as unknown as number]) {
      expect(() => pruneTestTenants(testPlatformDatabase(), bad)).toThrow();
    }
  });

  it('closes a tenant moved back three days, once, and leaves a new tenant active', async () => {
    const old = await createTestTenant();
    const fresh = await createTestTenant();
    await withConn('migrator', 'platform', (conn) =>
      conn.query(
        `update platform.tenants set created_at = now() - interval '3 days' where id = $1::uuid`,
        [old.tenantId],
      ),
    );
    expect((await swept()).has(old.tenantId)).toBe(true);

    const db = testPlatformDatabase();
    expect(pruneTestTenants(db, 2 * 24 * 60)).toBeGreaterThanOrEqual(1);
    const first = await closedAt(old.tenantId);
    expect(first).not.toBeNull();
    const ids = await swept();
    expect(ids.has(old.tenantId)).toBe(false);
    expect(ids.has(fresh.tenantId)).toBe(true);
    expect(await closedAt(fresh.tenantId)).toBeNull();

    pruneTestTenants(db, 2 * 24 * 60);
    expect(await closedAt(old.tenantId)).toBe(first);
    expect(await closedAt(fresh.tenantId)).toBeNull();
  });

  it('takes the age of a restore test tenant from its id: a running one stays, an old one goes', async () => {
    const running = await seedRestoreTenant('pr');
    // An id of 20 minutes ago: its first 48 bits are the time.
    const then = (Date.now() - 20 * 60_000).toString(16).padStart(12, '0');
    const left = `${then.slice(0, 8)}-${then.slice(8)}${newId().slice(13)}`;
    await withConn('migrator', 'platform', async (conn) => {
      await conn.query(
        `insert into platform.tenants
         select (jsonb_populate_record(t, jsonb_build_object('id', $2::text, 'subdomain', $3::text))).*
           from platform.tenants t where t.id = $1::uuid`,
        [running.tenantId, left, `rstold${left.replaceAll('-', '').slice(-10)}`],
      );
    });
    pruneTestTenants(testPlatformDatabase());
    expect(await closedAt(running.tenantId)).toBeNull();
    expect(await closedAt(left)).not.toBeNull();
  });

  // A closed tenant's account at an advertising platform is watched until it has ended (migration
  // 4126): the tenants closed here would otherwise fill the list of every test that reads all of
  // them (`ads_watch_next` of the isolation suite read 180 of an earlier run and ran out of time).
  it('ends the advertising accounts of the old tenants it closes and of old closed ones, and of no other', async () => {
    const [toClose, wasClosed, justClosed, active] = await Promise.all(
      [0, 1, 2, 3].map(async () => (await createTestTenant()).tenantId),
    );
    const mine = [toClose, wasClosed, justClosed, active] as string[];
    const state = () =>
      withConn('migrator', 'platform', async (conn) => {
        const rows = await conn.query(
          `select s.tenant_id::text as tenant, s.ended_at is not null as ended,
                  exists (select 1 from platform.ads_slots_watched w where w.slot_id = s.id) as watched
             from platform.ads_slots s where s.tenant_id = any($1::uuid[])`,
          [mine],
        );
        const of = (id: string | undefined) => {
          const row = rows.find((r) => r.tenant === id);
          return row && { ended: row.ended, watched: row.watched };
        };
        return {
          toClose: of(toClose),
          wasClosed: of(wasClosed),
          justClosed: of(justClosed),
          active: of(active),
        };
      });
    await withConn('migrator', 'platform', async (conn) => {
      for (const id of mine) {
        await conn.query(
          `insert into platform.ads_slots
             (id, platform, tenant_id, state, asked_at, seen_at, taken_at, external_id)
           values ($1::uuid, 'google', $2::uuid, 'used', now(), now(), now(), $3)`,
          [newId(), id, `prune-slot-${id}`],
        );
      }
      await conn.query(
        `update platform.tenants set created_at = now() - interval '3 days'
          where id = any($1::uuid[])`,
        [[toClose, wasClosed]],
      );
      await conn.query(
        `update platform.tenants set status = 'closed', closed_at = now()
          where id = any($1::uuid[])`,
        [[wasClosed, justClosed]],
      );
    });
    expect(await state()).toEqual({
      toClose: { ended: false, watched: false },
      wasClosed: { ended: false, watched: true },
      justClosed: { ended: false, watched: true },
      active: { ended: false, watched: false },
    });

    pruneTestTenants(testPlatformDatabase(), 2 * 24 * 60);
    expect(await closedAt(toClose as string)).not.toBeNull();
    expect(await state()).toEqual({
      toClose: { ended: true, watched: false },
      wasClosed: { ended: true, watched: false },
      // Closed by a test that may still run, and a living tenant: as they were.
      justClosed: { ended: false, watched: true },
      active: { ended: false, watched: false },
    });
  });

  it('was run by the global setup of this run', () => {
    const n = inject('staleTenantsClosed');
    expect(Number.isInteger(n)).toBe(true);
    expect(n).toBeGreaterThanOrEqual(0);
  });
});

// ---------- deleting ----------

const platformDb = testPlatformDatabase();
const tenantDbNames = (): string[] => [...new Set(tenantDatabases().map((d) => d.name))];

/** Makes the tenant a closed one: made `createdMin` and closed `closedMin` minutes ago. */
async function age(id: string, createdMin: number, closedMin: number | null): Promise<void> {
  await withConn('migrator', 'platform', (conn) =>
    conn.query(
      `update platform.tenants
          set created_at = now() - make_interval(mins => $2::int),
              status = case when $3::int is null then 'active' else 'closed' end,
              closed_at = case when $3::int is null then null
                               else now() - make_interval(mins => $3::int) end
        where id = $1::uuid`,
      [id, createdMin, closedMin],
    ),
  );
}

const YEARS = 365 * 24 * 60;

/**
 * Cutoffs that reach only the tenants this file moved ten years back: the rest of the shared
 * database (other files' tenants, the closed tenants of earlier runs) is neither deleted nor
 * counted, so the counts below are this file's own (docs/HOWTO.md, "Write a test that runs beside
 * the whole suite").
 */
const OWN = { closedMinutes: 5 * YEARS };

/**
 * The test of the setup's and `--all`'s cutoffs runs with those, both the cutoffs and the ages of
 * its tenants moved back by this much: `now() - cutoff` is compared in the same way, and only its
 * own tenants are in reach. Unmoved, it deleted every closed tenant of the shared database (all
 * those the setup had closed, over 1,000 after a full run or two, at 11 to 33 ms each alone and
 * more beside the suite). Less than `OWN`, so no other test of this file meets what it leaves.
 */
const SHIFT = 2 * YEARS;

async function present(id: string): Promise<boolean> {
  return withConn('migrator', 'platform', async (conn) => {
    const rows = await conn.query('select 1 from platform.tenants where id = $1::uuid', [id]);
    return rows.length === 1;
  });
}

/** Rows of the tenant in every table of the schema `tenant` (read from the catalog) of every tenant database, in `jobs` and in `hosting.tenants`. */
function tenantSideRows(id: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const db of tenantDbNames()) {
    const lines = psql(
      `select c.relname || '|' ||
              (xpath('/row/n/text()', query_to_xml(
                 format('select count(*) as n from tenant.%I where tenant_id = %L', c.relname, '${id}'),
                 false, true, '')))[1]::text
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'tenant' and c.relkind in ('r', 'p')
       union all
       select 'jobs.' || t || '|' ||
              (xpath('/row/n/text()', query_to_xml(
                 format('select count(*) as n from jobs.%I where tenant_id = %L', t, '${id}'),
                 false, true, '')))[1]::text
         from unnest(array['due', 'failures']) t
        where to_regclass('jobs.' || t) is not null
       union all
       select 'hosting.tenants|' || count(*)::text
         from hosting.tenants where tenant_id = '${id}'`,
      { db },
    ).split('\n');
    for (const line of lines.filter(Boolean)) {
      const [name, n] = line.split('|');
      if (Number(n) > 0) out[`${db}.${name}`] = Number(n);
    }
  }
  return out;
}

/** Rows of the tenant in every table of `platform` and `auth` with a `tenant_id` column, and in the sign-in tables that name it differently. */
function platformSideRows(id: string): Record<string, number> {
  const lines = psql(
    `select t || '|' ||
            (xpath('/row/n/text()', query_to_xml(
               format('select count(*) as n from %s where %s = %L', t, col, '${id}'),
               false, true, '')))[1]::text
       from (
         select c.table_schema || '.' || c.table_name as t, 'tenant_id' as col
           from information_schema.columns c
           join information_schema.tables x
             on x.table_schema = c.table_schema and x.table_name = c.table_name
          where c.column_name = 'tenant_id' and c.table_schema in ('platform', 'auth')
            and x.table_type = 'BASE TABLE'
         union all select 'platform.tenants', 'id'
         union all select 'auth.organization', 'id'
         union all select 'auth.member', 'organization_id'
         union all select 'auth.invitation', 'organization_id'
         union all select 'auth.session', 'active_organization_id'
         union all select 'auth.subscription', 'reference_id'
       ) q`,
    { db: platformDb },
  ).split('\n');
  const out: Record<string, number> = {};
  for (const line of lines.filter(Boolean)) {
    const [name, n] = line.split('|');
    if (Number(n) > 0) out[String(name)] = Number(n);
  }
  return out;
}

const allRows = (id: string): Record<string, number> => ({
  ...tenantSideRows(id),
  ...platformSideRows(id),
});

/** A tenant with rows in several tenant tables of every tenant database, job rows, an `active` hosting row and sign-in rows. */
async function seedTenant(): Promise<string> {
  const { tenantId } = await createTestTenant();
  for (const db of tenantDatabases()) {
    await withConn('migrator', db.target, async (conn) => {
      await conn.query('begin');
      try {
        await conn.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
        await conn.query(
          `insert into tenant.records (tenant_id, id, type_id) values ($1::uuid, $2::uuid, $3::uuid)`,
          [tenantId, randomUUID(), randomUUID()],
        );
        await conn.query(
          `insert into tenant.config_state (tenant_id, published_version) values ($1::uuid, 1)
           on conflict (tenant_id) do nothing`,
          [tenantId],
        );
        await conn.query(
          `insert into tenant.org_units (tenant_id, id, kind, name)
           values ($1::uuid, $2::uuid, 'unit', '{"en":"Unit"}')`,
          [tenantId, randomUUID()],
        );
        await conn.query('commit');
      } catch (error) {
        await conn.query('rollback');
        throw error;
      }
    });
  }
  for (const db of tenantDbNames()) {
    psql(
      `insert into jobs.due (tenant_id, outbox_id, topic) values (${literal(tenantId)}, gen_random_uuid(), 'x.test');
       insert into jobs.failures (id, queue, job, tenant_id, attempts, code, message)
       values (gen_random_uuid(), 'q', 'j', ${literal(tenantId)}, 1, 'c', 'm');
       insert into hosting.tenants (tenant_id, state) values (${literal(tenantId)}, 'active')`,
      { db },
    );
  }
  const [user, member, invitation, session, subscription] = Array.from({ length: 5 }, randomUUID);
  psql(
    `insert into auth."user" (id, name, email) values (${literal(user)}, 'Prune', ${literal(`${user}@prune.test`)});
     insert into auth.organization (id, name, slug, created_at)
       values (${literal(tenantId)}, 'Org', ${literal(`o${user}`)}, now());
     insert into auth.member (id, organization_id, user_id, role, created_at)
       values (${literal(member)}, ${literal(tenantId)}, ${literal(user)}, 'owner', now());
     insert into auth.invitation (id, organization_id, email, expires_at, inviter_id)
       values (${literal(invitation)}, ${literal(tenantId)}, 'x@prune.test', now() + interval '1 day', ${literal(user)});
     insert into auth.session (id, expires_at, token, updated_at, user_id, active_organization_id, tenant_id)
       values (${literal(session)}, now() + interval '1 day', ${literal(`tok-${session}`)}, now(), ${literal(user)}, ${literal(tenantId)}, ${literal(tenantId)});
     insert into auth.subscription (id, plan, reference_id)
       values (${literal(subscription)}, 'standard', ${literal(tenantId)});
     insert into platform.service_credits
       (tenant_id, month, availability_pct, fee_minor, currency, credit_pct, credit_minor, state)
       values (${literal(tenantId)}, '2026-01-01', 99.9, 1000, 'USD', 0, 0, 'none')`,
    { db: platformDb },
  );
  return tenantId;
}

describe('deleteClosedTestTenants: what is deleted', () => {
  let id = '';
  let bystander = '';
  let before: Record<string, number> = {};
  let result: { deleted: number; failed: number; left: number };

  beforeAll(async () => {
    id = await seedTenant();
    bystander = await seedTenant();
    await age(id, 10 * YEARS, 10 * YEARS - 60);
    expect(Object.keys(allRows(id)).length).toBeGreaterThan(8);
    before = allRows(bystander);
    result = await deleteClosedTestTenants(OWN);
  }, 120_000);

  it('removes the tenant row and reports the run (a)', async () => {
    expect(await present(id)).toBe(false);
    expect(result.deleted).toBe(1);
    expect(result.failed).toBe(0);
    expect(result.left).toBe(0);
  });

  it('leaves no row in any table of the schema tenant of any tenant database, nor in jobs (b)', () => {
    expect(tenantSideRows(id)).toEqual({});
  });

  it('leaves no row in the platform and sign-in tables (c)', () => {
    expect(platformSideRows(id)).toEqual({});
  });

  it("leaves an active tenant's rows as they were (d)", async () => {
    expect(await present(bystander)).toBe(true);
    expect(allRows(bystander)).toEqual(before);
  });
});

/** The tenant's `hosting.tenants` states, one per tenant database that holds a row. */
function hostingStates(id: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const db of tenantDbNames()) {
    const state = psql(`select state from hosting.tenants where tenant_id = ${literal(id)}`, {
      db,
    });
    if (state) out[db] = state;
  }
  return out;
}

describe('deleteClosedTestTenants: hosting rows (design part 30, 2.4)', () => {
  let active = '';
  let moved = '';

  afterAll(() => {
    for (const db of tenantDbNames()) {
      psql(
        `delete from hosting.tenants where tenant_id = any(array[${literal(active)}, ${literal(moved)}]::uuid[])`,
        {
          db,
        },
      );
    }
  });

  it('deletes the active or closed hosting row of a deleted tenant and keeps a moved one', async () => {
    active = await seedTenant();
    moved = await seedTenant();
    for (const db of tenantDbNames()) {
      psql(
        `update hosting.tenants set state = 'moved', moved_to = 'elsewhere'
          where tenant_id = ${literal(moved)}`,
        { db },
      );
    }
    const every = Object.fromEntries(tenantDbNames().map((db) => [db, 'moved']));
    expect(hostingStates(moved)).toEqual(every);
    expect(Object.values(hostingStates(active))).toEqual(tenantDbNames().map(() => 'active'));
    // As a deletion past its line leaves it, in one of the databases.
    psql(`update hosting.tenants set state = 'read_only' where tenant_id = ${literal(active)}`, {
      db: tenantDbNames()[0] as string,
    });
    await age(active, 10 * YEARS, 10 * YEARS - 60);
    await age(moved, 10 * YEARS, 10 * YEARS - 60);

    const result = await deleteClosedTestTenants(OWN);
    expect(result).toEqual({ deleted: 2, failed: 0, left: 0 });
    expect(await present(active)).toBe(false);
    expect(await present(moved)).toBe(false);
    expect(hostingStates(active)).toEqual({});
    // The row that refuses a stale route outlives the tenant's other rows.
    expect(hostingStates(moved)).toEqual(every);
    expect(tenantSideRows(moved)).toEqual(
      Object.fromEntries(tenantDbNames().map((db) => [`${db}.hosting.tenants`, 1])),
    );
  }, 120_000);
});

describe('deleteClosedTestTenants: cutoffs and the time limit', () => {
  /** A clock that lets `allow` checks of the time limit pass, then runs past any limit. */
  function clockAllowing(allow: number): () => number {
    let calls = 0;
    return () => (calls++ <= allow ? 0 : 1e12);
  }

  it('touches no tenant inside a cutoff, and the long cutoffs differ from the short one (d)', async () => {
    const justClosed = await seedTenant();
    await age(justClosed, SHIFT + 3 * 60, SHIFT);
    const active = await seedTenant();
    await age(active, SHIFT + 3 * 60, null);
    const closed30 = await seedTenant();
    await age(closed30, SHIFT + 3 * 60, SHIFT + 30);
    const created90 = await seedTenant();
    await age(created90, SHIFT + 90, SHIFT + 70);
    const old = await seedTenant();
    await age(old, SHIFT + 4 * 60, SHIFT + 3 * 60);
    const before = Object.fromEntries(
      [justClosed, active, closed30, created90].map((t) => [t, allRows(t)]),
    );

    // The real cutoffs, tried on this test's tenants: an earlier run on the same databases left
    // up to thousands of closed ones, which took longer to delete than this test may run.
    const { timeLimitMs: _unused, ...setupCutoffs } = SETUP_DELETE;
    const first = await deleteClosedTestTenants({
      ...setupCutoffs,
      closedMinutes: SHIFT + setupCutoffs.closedMinutes,
      createdMinutes: SHIFT + setupCutoffs.createdMinutes,
    });
    expect(first.failed).toBe(0);
    expect(await present(old)).toBe(false);
    for (const t of [justClosed, active, closed30, created90]) {
      expect(await present(t)).toBe(true);
      expect(allRows(t)).toEqual(before[t]);
    }

    const second = await deleteClosedTestTenants({
      closedMinutes: SHIFT + 5,
      createdMinutes: SHIFT,
    });
    expect(second.failed).toBe(0);
    expect(await present(closed30)).toBe(false);
    expect(await present(created90)).toBe(false);
    expect(tenantSideRows(closed30)).toEqual({});
    expect(platformSideRows(created90)).toEqual({});
    for (const t of [justClosed, active]) {
      expect(await present(t)).toBe(true);
      expect(allRows(t)).toEqual(before[t]);
    }
  }, 120_000);

  it('stops at the time limit, the next run continues, a further one finds nothing (d, f)', async () => {
    const first = await seedTenant();
    await age(first, 10 * YEARS, 10 * YEARS - 60);
    const second = await seedTenant();
    await age(second, 10 * YEARS, 10 * YEARS - 120);
    const bystander = await seedTenant();
    await age(bystander, 3 * 60, null);
    const before = allRows(bystander);

    const stopped = await deleteClosedTestTenants({
      ...OWN,
      timeLimitMs: 1000,
      groupSize: 1,
      clock: clockAllowing(1),
    });
    expect(stopped.deleted).toBe(1);
    expect(stopped.left).toBe(1);
    expect(await present(first)).toBe(false);
    expect(await present(second)).toBe(true);
    expect(allRows(second)).not.toEqual({});

    const next = await deleteClosedTestTenants(OWN);
    expect(next).toEqual({ deleted: 1, failed: 0, left: 0 });
    expect(await present(second)).toBe(false);
    expect(allRows(second)).toEqual({});

    expect(await deleteClosedTestTenants(OWN)).toEqual({
      deleted: 0,
      failed: 0,
      left: 0,
    });
    expect(await present(bystander)).toBe(true);
    expect(allRows(bystander)).toEqual(before);
  }, 120_000);

  it('points a tenant of a database this target does not have at main and deletes it', async () => {
    const stray = (await createTestTenant({ database: 'nodb' })).tenantId;
    await age(stray, 10 * YEARS, 10 * YEARS - 60);
    try {
      expect(await deleteClosedTestTenants(OWN)).toEqual({ deleted: 1, failed: 0, left: 0 });
      expect(await present(stray)).toBe(false);
      expect(allRows(stray)).toEqual({});
    } finally {
      psql(
        `delete from platform.tenant_domains where tenant_id = ${literal(stray)};
         delete from platform.tenants where id = ${literal(stray)};
         delete from platform.databases where id = 'nodb'`,
        { db: platformDb },
      );
    }
  }, 120_000);

  it('skips a tenant that fails, counts it and goes on; the next run is clean (f)', async () => {
    const broken = (await createTestTenant()).tenantId;
    await age(broken, 10 * YEARS, 10 * YEARS - 60);
    const good = await seedTenant();
    await age(good, 10 * YEARS, 10 * YEARS - 120);
    // The platform refuses to delete the one tenant, as a row that blocks the delete would.
    const trigger = `prune_test_block_${broken.replaceAll('-', '')}`;
    psql(
      `create function platform.${trigger}() returns trigger language plpgsql as
         $$ begin
              if old.id = ${literal(broken)}::uuid then raise exception 'blocked for a test'; end if;
              return old;
            end $$;
       create trigger ${trigger} before delete on platform.tenants
         for each row execute function platform.${trigger}()`,
      { db: platformDb },
    );
    try {
      const errors: string[] = [];
      const run = await deleteClosedTestTenants({
        ...OWN,
        groupSize: 1,
        onError: (tenant: string) => errors.push(tenant),
      });
      expect(errors).toEqual([broken]);
      expect(run.failed).toBe(1);
      expect(run.left).toBe(1);
      expect(await present(good)).toBe(false);
      expect(await present(broken)).toBe(true);
    } finally {
      psql(`drop trigger ${trigger} on platform.tenants; drop function platform.${trigger}()`, {
        db: platformDb,
      });
    }
    // The failed run left the tenant without its rows; the next run deletes it.
    expect(await deleteClosedTestTenants(OWN)).toEqual({ deleted: 1, failed: 0, left: 0 });
    expect(await present(broken)).toBe(false);
    expect(await deleteClosedTestTenants(OWN)).toEqual({ deleted: 0, failed: 0, left: 0 });
  }, 120_000);

  it('keeps a closed tenant with an open restore run, as tenants.delete refuses it, and deletes the others', async () => {
    const restoring = await seedTenant();
    await age(restoring, 10 * YEARS, 10 * YEARS - 60);
    const other = await seedTenant();
    await age(other, 10 * YEARS, 10 * YEARS - 120);
    const run = randomUUID();
    psql(
      `insert into platform.tenant_restore_runs
         (id, tenant_id, at, dry_run, reason, requested_by, via, state)
       values (${literal(run)}, ${literal(restoring)}, now() - interval '1 hour', true,
               'prune test', ${literal(randomUUID())}, 'command', 'staging')`,
      { db: platformDb },
    );
    const before = allRows(restoring);
    expect(before['platform.tenant_restore_runs']).toBe(1);

    const kept: [string, string][] = [];
    const errors: string[] = [];
    const first = await deleteClosedTestTenants({
      ...OWN,
      groupSize: 1,
      onKept: (tenant: string, reason: string) => kept.push([tenant, reason]),
      onError: (tenant: string) => errors.push(tenant),
    });
    expect(first).toEqual({ deleted: 1, failed: 0, left: 1 });
    expect(kept).toEqual([[restoring, 'restore_open']]);
    expect(errors).toEqual([]);
    expect(await present(other)).toBe(false);
    expect(allRows(other)).toEqual({});
    // Kept whole: its tenant rows, its sign-in rows and its restore run are as they were.
    expect(await present(restoring)).toBe(true);
    expect(allRows(restoring)).toEqual(before);

    // Once the run is ended, the next run deletes the tenant with its run.
    psql(
      `update platform.tenant_restore_runs set state = 'cancelled', finished_at = now()
        where id = ${literal(run)}`,
      { db: platformDb },
    );
    expect(await deleteClosedTestTenants(OWN)).toEqual({ deleted: 1, failed: 0, left: 0 });
    expect(await present(restoring)).toBe(false);
    expect(allRows(restoring)).toEqual({});
  }, 120_000);

  it('with `among` deletes and counts only tenants of the list, and refuses anything but ids', async () => {
    const listed = (await createTestTenant()).tenantId;
    const other = (await createTestTenant()).tenantId;
    for (const id of [listed, other]) await age(id, 10 * YEARS, 10 * YEARS - 60);
    const done = { deleted: 1, failed: 0, left: 0 };
    expect(await deleteClosedTestTenants({ ...OWN, among: [listed] })).toEqual(done);
    expect(await present(listed)).toBe(false);
    expect(await present(other)).toBe(true);
    expect(await deleteClosedTestTenants({ ...OWN, among: [] })).toEqual({ ...done, deleted: 0 });
    for (const among of ['x', ['x'], [`${other}' or true --`]]) {
      await expect(deleteClosedTestTenants({ ...OWN, among })).rejects.toThrow(/among/);
    }
    expect(await present(other)).toBe(true);
    expect(await deleteClosedTestTenants(OWN)).toEqual(done);
    expect(await present(other)).toBe(false);
  });

  it('rejects cutoffs that are not whole numbers from 0', async () => {
    await expect(deleteClosedTestTenants({ closedMinutes: -1 })).rejects.toThrow();
    await expect(deleteClosedTestTenants({ createdMinutes: 1.5 })).rejects.toThrow();
    await expect(deleteClosedTestTenants({ timeLimitMs: -5 })).rejects.toThrow();
  });
});

// ---------- the guard ----------

const HOSTED = 'postgres://u:p@db.example.invalid/erp';
const LOCAL_PLATFORM = 'postgres://erp_admin:erp_admin_local@localhost:5432/erp_test';

describe('assertLocalTestDatabases (e)', () => {
  const refused = /^prune-test-tenants: refused/;
  const cases: [string, Record<string, string>][] = [
    ['a hosted host in a platform URL', { ADMIN_PLATFORM_DATABASE_URL: HOSTED }],
    ['a hosted host in a plain URL variable', { DATABASE_URL: HOSTED }],
    ['a hosted host in a tenant URL', { CLIENT_TENANT_DATABASE_URL_B: HOSTED }],
    [
      'a database outside the list',
      { ADMIN_TENANT_DATABASE_URL: 'postgres://u:p@localhost/erp_dev' },
    ],
    [
      'a tenant database in a platform URL',
      {
        ADMIN_PLATFORM_DATABASE_URL: 'postgres://u:p@localhost/erp_test_tenant',
      },
    ],
    [
      'the platform database in a tenant URL',
      {
        ADMIN_TENANT_DATABASE_URL: 'postgres://u:p@localhost/erp_test_platform',
      },
    ],
    ['a URL that does not parse', { MIGRATOR_PLATFORM_DATABASE_URL: 'not a url' }],
    [
      'a host given as a parameter',
      {
        ADMIN_PLATFORM_DATABASE_URL: `${LOCAL_PLATFORM}?host=db.example.invalid`,
      },
    ],
    [
      'two hosts',
      {
        ADMIN_PLATFORM_DATABASE_URL: 'postgres://u:p@localhost,db.example.invalid/erp_test',
      },
    ],
    ['PGHOST at a hosted host', { PGHOST: 'db.example.invalid' }],
    [
      'PGHOST listing a hosted host after a socket path',
      { PGHOST: '/var/run/postgresql,db.example.invalid' },
    ],
    ['PGHOSTADDR listing a hosted address', { PGHOSTADDR: '127.0.0.1,203.0.113.7' }],
    ['PGHOSTADDR at a hosted host', { PGHOSTADDR: '203.0.113.7' }],
    ['PGSERVICE', { PGSERVICE: 'prod' }],
    ['PGSERVICEFILE', { PGSERVICEFILE: '/etc/pg_service.conf' }],
    ['APP_ENV=production', { APP_ENV: 'production' }],
    ['VERCEL_ENV=production', { VERCEL_ENV: 'production' }],
    ['an object-store bucket', { FILES_S3_BUCKET: 'prod-files' }],
  ];

  it.each(cases)('refuses %s', (_name, env) => {
    expect(() => assertLocalTestDatabases(env)).toThrow(refused);
  });

  it('accepts the local test URLs, a socket path and an unset or empty variable', () => {
    expect(() =>
      assertLocalTestDatabases({
        ADMIN_PLATFORM_DATABASE_URL: LOCAL_PLATFORM,
        PLATFORM_DATABASE_URL: 'postgres://u:p@127.0.0.1:5432/erp_test_platform',
        ADMIN_TENANT_DATABASE_URL: 'postgres://u:p@[::1]:5432/erp_test_tenant',
        ADMIN_TENANT_DATABASE_URL_B: 'postgres://u:p@localhost/erp_test_tenant_b',
        MIGRATOR_TENANT_DATABASE_URL: '',
        PGHOST: '/var/run/postgresql',
        PGHOSTADDR: '127.0.0.1',
        APP_ENV: 'test',
        VERCEL_ENV: 'preview',
      }),
    ).not.toThrow();
    expect(() => assertLocalTestDatabases({})).not.toThrow();
  });

  describe('through deleteClosedTestTenants', () => {
    const saved: Record<string, string | undefined> = {};
    const touched = new Set<string>();
    const setEnv = (patch: Record<string, string>) => {
      for (const [name, value] of Object.entries(patch)) {
        if (!touched.has(name)) saved[name] = process.env[name];
        touched.add(name);
        process.env[name] = value;
      }
    };
    const restore = (names: Iterable<string>) => {
      for (const name of [...names]) {
        if (saved[name] === undefined) delete process.env[name];
        else process.env[name] = saved[name];
        touched.delete(name);
      }
    };
    afterEach(() => restore(touched));

    it('refuses each case with the old tenant still there afterwards', async () => {
      const old = await seedTenant();
      await age(old, 10 * YEARS, 10 * YEARS - 60);
      for (const [name, env] of cases) {
        setEnv(env);
        try {
          await expect(deleteClosedTestTenants(OWN), name).rejects.toThrow(refused);
        } finally {
          restore(Object.keys(env));
        }
        expect(await present(old), name).toBe(true);
        expect(tenantSideRows(old), name).not.toEqual({});
      }
      expect(await deleteClosedTestTenants(OWN)).toEqual({ deleted: 1, failed: 0, left: 0 });
      expect(await present(old)).toBe(false);
    }, 120_000);

    it('deleteOldTestRows refuses each case too, with the old rows still there afterwards', async () => {
      const ofNobody = plantWithoutTenant(CENTURY);
      const planted = [plantOfTenant(randomUUID(), CENTURY), ofNobody];
      const before = await unswept(ofNobody, planted);
      for (const [name, env] of cases) {
        const after = await unswept(ofNobody, planted, async () => {
          setEnv(env);
          try {
            await expect(deleteOldTestRows(OWN_ROWS), name).rejects.toThrow(refused);
          } finally {
            restore(Object.keys(env));
          }
        });
        expect(after, name).toEqual(before);
      }
      expect((await deleteOldTestRows(OWN_ROWS)).failed).toBe(0);
      expect(planted.map(left)).toEqual([{}, {}]);
    });

    it('refuses a hosted URL of the environment as received although the local one would fill it', async () => {
      const old = await seedTenant();
      await age(old, 10 * YEARS, 10 * YEARS - 60);
      setEnv({ ADMIN_PLATFORM_DATABASE_URL: HOSTED, MIGRATOR_PLATFORM_DATABASE_URL: '' });
      try {
        await expect(deleteClosedTestTenants(OWN)).rejects.toThrow(refused);
      } finally {
        restore(['ADMIN_PLATFORM_DATABASE_URL', 'MIGRATOR_PLATFORM_DATABASE_URL']);
      }
      expect(await present(old)).toBe(true);
      expect(await deleteClosedTestTenants(OWN)).toEqual({ deleted: 1, failed: 0, left: 0 });
      expect(await present(old)).toBe(false);
    }, 60_000);

    it('refuses when the platform database is not the one of the target', async () => {
      const other = testPlatformDatabase() === 'erp_test' ? 'erp_test_platform' : 'erp_test';
      setEnv({
        ADMIN_PLATFORM_DATABASE_URL: `postgres://u:p@localhost/${other}`,
      });
      await expect(deleteClosedTestTenants()).rejects.toThrow(refused);
    });
  });
});

/** Holds the delete lock of the platform database on a connection of its own until released. */
async function holdDeleteLock(): Promise<{ release: () => Promise<void> }> {
  let release: () => void = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let locked: () => void = () => {};
  const ready = new Promise<void>((resolve) => {
    locked = resolve;
  });
  const held = withConn('migrator', 'platform', async (conn) => {
    await conn.query('select pg_advisory_lock($1, $2)', [TEST_LOCKS.namespace, TEST_LOCKS.delete]);
    locked();
    await released;
  });
  await ready;
  return {
    release: async () => {
      release();
      await held;
    },
  };
}

describe('deleteClosedTestTenants: the delete lock and parallel work', () => {
  it('without wait deletes nothing while another process holds the lock, and says so', async () => {
    const old = await seedTenant();
    await age(old, 10 * YEARS, 10 * YEARS - 60);
    const lock = await holdDeleteLock();
    try {
      expect(await deleteClosedTestTenants({ ...OWN, wait: false })).toEqual({
        deleted: 0,
        failed: 0,
        left: 1,
        busy: true,
      });
      expect(await present(old)).toBe(true);
    } finally {
      await lock.release();
    }
    expect(await deleteClosedTestTenants({ ...OWN, wait: false })).toEqual({
      deleted: 1,
      failed: 0,
      left: 0,
    });
    expect(await present(old)).toBe(false);
  });

  it('with nothing past the cutoffs answers at once, also while another process holds the lock', async () => {
    const young = await seedTenant();
    await age(young, 60, 60);
    const lock = await holdDeleteLock();
    try {
      // `wait` is the default: asking for the lock would hang until the release below.
      expect(await deleteClosedTestTenants(OWN)).toEqual({ deleted: 0, failed: 0, left: 0 });
      expect(await present(young)).toBe(true);
    } finally {
      await lock.release();
    }
  });

  it('with wait (the default) waits for the lock, then deletes', async () => {
    const old = await seedTenant();
    await age(old, 10 * YEARS, 10 * YEARS - 60);
    const lock = await holdDeleteLock();
    let settled = false;
    const run = deleteClosedTestTenants(OWN).finally(() => {
      settled = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(settled).toBe(false);
    expect(await present(old)).toBe(true);
    await lock.release();
    expect(await run).toEqual({ deleted: 1, failed: 0, left: 0 });
    expect(await present(old)).toBe(false);
  });

  describe('several at a time', () => {
    const ids: string[] = [];
    let bystander = '';
    // Seeded in the hook (its default limit), the delete and the checks in the test.
    beforeAll(async () => {
      for (let n = 0; n < 4; n += 1) ids.push(await seedTenant());
      bystander = await seedTenant();
    });

    it('deletes a group several at a time, each tenant whole, the same as one at a time', async () => {
      for (const [n, id] of ids.entries()) await age(id, 10 * YEARS, 10 * YEARS - 60 - n);
      await age(bystander, 3 * 60, null);
      const before = allRows(bystander);
      expect(await deleteClosedTestTenants({ ...OWN, parallel: 2, groupSize: 3 })).toEqual({
        deleted: 4,
        failed: 0,
        left: 0,
      });
      for (const id of ids) {
        expect(await present(id)).toBe(false);
        expect(allRows(id)).toEqual({});
      }
      expect(allRows(bystander)).toEqual(before);
    });
  });

  it('rejects a parallel count that is not a whole number from 1', async () => {
    for (const parallel of [0, -1, 1.5]) {
      await expect(deleteClosedTestTenants({ ...OWN, parallel })).rejects.toThrow(/parallel/);
    }
  });
});

// ---------- old rows ----------

/** Cutoff and age of this block's own rows: no other file's row is a century old. */
const OWN_ROWS = { olderThanMinutes: 50 * YEARS };
const CENTURY = 100 * YEARS;

interface Planted {
  /** What the rows of `tables` are found by: table (or `<database>.feed.ticks`) to condition. */
  tables: Record<string, string>;
}

const TICKS = '.feed.ticks';
/** Runs an SQL text as the local superuser in the platform database, as one transaction. */
const platformSql = (text: string) => psql(text, { db: platformDb });

/** What counts the rows of the tables of `planted` that are in the database `db`, if any are. */
function countsSql(planted: readonly Planted[], db: string): string {
  return planted
    .flatMap(({ tables }, i) =>
      Object.entries(tables)
        .filter(([name]) => (name.endsWith(TICKS) ? name === `${db}${TICKS}` : db === platformDb))
        .map(([name, condition]) => {
          const table = name.endsWith(TICKS) ? 'feed.ticks' : name;
          return `select ${i} as i, ${literal(name)} as name, count(*)::int as n
                    from ${table} where ${condition}`;
        }),
    )
    .join(' union all ');
}
const runDbs = () => [...new Set([platformDb, ...tenantDbNames()])];

/** How many rows of each planted table are left; a table without any is left out. */
function left(planted: Planted): Record<string, number> {
  const out: Record<string, number> = {};
  for (const db of runDbs()) {
    const counts = countsSql([planted], db);
    if (!counts) continue;
    for (const line of psql(counts, { db }).split('\n')) {
      const [, name, n] = line.split('|');
      if (Number(n) > 0) out[String(name)] = Number(n);
    }
  }
  return out;
}

/** One connection per database of the local superuser, as `psql` is one, for `leftOf`. */
const readers = new Map<string, ReturnType<typeof postgres>>();
afterAll(async () => {
  for (const sql of readers.values()) await sql.end();
});

/**
 * `left` of each of `planted`, on a held connection: a test reads after each of some 25
 * environments, and a psql call starts three processes.
 */
async function leftOf(planted: readonly Planted[]): Promise<Record<string, number>[]> {
  const out = planted.map((): Record<string, number> => ({}));
  for (const db of runDbs()) {
    const counts = countsSql(planted, db);
    if (!counts) continue;
    const { name: user, password } = superuser;
    const sql = readers.get(db) ?? postgres({ host: 'localhost', user, password, db, max: 1 });
    readers.set(db, sql);
    for (const { i, name, n } of await sql.unsafe<{ i: number; name: string; n: number }[]>(
      counts,
    )) {
      const rows = out[i];
      if (rows && n > 0) rows[name] = n;
    }
  }
  return out;
}

const sqlAge = (minutes: number) => `now() - make_interval(mins => ${minutes})`;

/** `count` ticks of the tenant in every tenant database, written `minutes` ago. */
function plantTicks(tenant: string, minutes: number, count = 3): Planted {
  const tables: Record<string, string> = {};
  for (const db of tenantDbNames()) {
    psql(
      `insert into feed.ticks (tenant_id, txid, at)
       select ${literal(tenant)}, n, ${sqlAge(minutes)} from generate_series(1, ${count}) n`,
      { db },
    );
    tables[`${db}${TICKS}`] = `tenant_id = ${literal(tenant)}`;
  }
  return { tables };
}

/** Rows that name the tenant, whose organization has its id: made `minutes` ago. */
function plantOfTenant(tenant: string, minutes: number): Planted {
  const [user, member, invitation, session] = [
    randomUUID(),
    randomUUID(),
    randomUUID(),
    randomUUID(),
  ];
  const at = sqlAge(minutes);
  platformSql(
    `insert into auth."user" (id, name, email, created_at, updated_at)
       values (${literal(user)}, 'Old', ${literal(`${user}@prune.test`)}, ${at}, ${at});
     insert into auth.organization (id, name, slug, created_at)
       values (${literal(tenant)}, 'Org', ${literal(`o${user}`)}, ${at});
     insert into auth.member (id, organization_id, user_id, role, created_at)
       values (${literal(member)}, ${literal(tenant)}, ${literal(user)}, 'owner', ${at});
     insert into auth.invitation (id, organization_id, email, expires_at, created_at, inviter_id)
       values (${literal(invitation)}, ${literal(tenant)}, 'x@prune.test', ${at}, ${at}, ${literal(user)});
     insert into auth.subscription (id, plan, reference_id, status)
       values (${literal(randomUUID())}, 'prune', ${literal(tenant)}, 'canceled');
     insert into auth.session (id, expires_at, token, created_at, updated_at, user_id, active_organization_id, tenant_id)
       values (${literal(session)}, ${at}, ${literal(`tok-${session}`)}, ${at}, ${at}, ${literal(user)}, ${literal(tenant)}, ${literal(tenant)});
     insert into platform.service_credits
       (tenant_id, month, availability_pct, fee_minor, currency, credit_pct, credit_minor, state, computed_at)
       values (${literal(tenant)}, '2026-01-01', 99.9, 1000, 'USD', 0, 0, 'none', ${at});
     insert into platform.staff_audit (id, at, staff_id, action, target, detail)
       values (${literal(randomUUID())}, ${at}, ${literal(randomUUID())}, 'prune.test', ${literal(tenant)}, '{}')`,
  );
  return {
    tables: {
      ...plantTicks(tenant, minutes).tables,
      'auth."user"': `id = ${literal(user)}`,
      'auth.organization': `id = ${literal(tenant)}`,
      'auth.member': `organization_id = ${literal(tenant)}`,
      'auth.invitation': `organization_id = ${literal(tenant)}`,
      'auth.subscription': `reference_id = ${literal(tenant)}`,
      'auth.session': `user_id = ${literal(user)}`,
      'platform.service_credits': `tenant_id = ${literal(tenant)}`,
      'platform.staff_audit': `target = ${literal(tenant)}`,
    },
  };
}

/** A sign-in code of nobody in the clients' and in the staff's schema, each with its twin. */
interface Codes {
  minutes: number;
  auth: { code: string; twin: string };
  staff: { code: string; twin: string };
}

/**
 * The codes, expired `minutes` ago. A sign-in of any other test file deletes every expired code
 * there is, whoever made it (the clients' code routes once a minute per process, the staff's at
 * each look-up), so a planted code can go at any moment and `deleteOldTestRows` have no part in
 * it. Each has a twin that was made just now, which `deleteOldTestRows` leaves and a sign-in
 * deletes in the same statement as the code: see `unswept`.
 */
const codesSql = ({ minutes, ...codes }: Codes) =>
  Object.entries(codes)
    .map(([schema, { code, twin }]) => {
      const at = sqlAge(minutes);
      return `insert into ${schema}.verification (id, identifier, value, expires_at, created_at, updated_at)
       values (${literal(code)}, ${literal(code)}, 'v', ${at}, ${at}, ${at}),
              (${literal(twin)}, ${literal(twin)}, 'v', ${at}, now(), now())`;
    })
    .join(';\n     ');

/**
 * `leftOf(planted)`, after `act`, while no sign-in swept the codes of `ofNobody`: when their twins,
 * counted in the same statement, are gone one did, the reading says nothing about
 * `deleteOldTestRows`, the codes are planted again and `act` and the reading run again.
 */
async function unswept(
  ofNobody: { codes: Codes },
  planted: readonly Planted[],
  act: () => Promise<void> = async () => {},
): Promise<Record<string, number>[]> {
  const { auth, staff } = ofNobody.codes;
  const twins: Planted = {
    tables: {
      'auth.verification': `id = ${literal(auth.twin)}`,
      'staff.verification': `id = ${literal(staff.twin)}`,
    },
  };
  const ids = [auth.code, auth.twin, staff.code, staff.twin].map(literal).join(', ');
  for (;;) {
    await act();
    const [there = {}, ...rows] = await leftOf([twins, ...planted]);
    if (Object.keys(there).length === 2) return rows;
    platformSql(
      `delete from auth.verification where id in (${ids});
       delete from staff.verification where id in (${ids});
       ${codesSql(ofNobody.codes)}`,
    );
  }
}

/** Rows no tenant is named in: a code, an account and a sign-up of nobody, a staff account. */
function plantWithoutTenant(
  minutes: number,
): Planted & { user: string; staff: string; codes: Codes } {
  const [code, staffCode, session, signup] = [
    randomUUID(),
    randomUUID(),
    randomUUID(),
    randomUUID(),
  ];
  const codes: Codes = {
    minutes,
    auth: { code, twin: randomUUID() },
    staff: { code: staffCode, twin: randomUUID() },
  };
  const [funnel, factor, staffSession] = [randomUUID(), randomUUID(), randomUUID()];
  const [user, staff] = [randomUUID(), randomUUID()];
  plantedSignups.push(signup);
  const at = sqlAge(minutes);
  platformSql(
    `${codesSql(codes)};
     insert into platform.billing_events (event_id, received_at)
       values (${literal(`evt_${code}`)}, ${at});
     insert into auth."user" (id, name, email, created_at, updated_at)
       values (${literal(user)}, 'Alone', ${literal(`${user}@prune.test`)}, ${at}, ${at});
     insert into auth.session (id, expires_at, token, created_at, updated_at, user_id)
       values (${literal(session)}, ${at}, ${literal(`tok-${session}`)}, ${at}, ${at}, ${literal(user)});
     insert into platform.signups (id, email, user_id, company_name, subdomain, plan_key, seats, status, created_at)
       select ${literal(signup)}, ${literal(`${user}@prune.test`)}, ${literal(user)}, 'Old',
              ${literal(`p${signup.slice(0, 12)}`)}, min(key), 1, 'started', ${at} from platform.plans;
     insert into platform.funnel_events (id, signup_id, event, at)
       values (${literal(funnel)}, ${literal(signup)}, 'signup_started', ${at});
     insert into staff."user" (id, name, email, created_at, updated_at)
       values (${literal(staff)}, 'Staff', ${literal(`${staff}@prune.test`)}, ${at}, ${at});
     insert into staff.two_factor (id, secret, backup_codes, user_id)
       values (${literal(factor)}, 's', 'b', ${literal(staff)});
     insert into staff.session (id, expires_at, token, created_at, updated_at, user_id)
       values (${literal(staffSession)}, ${at}, ${literal(`tok-${staffSession}`)}, ${at}, ${at}, ${literal(staff)})`,
  );
  return {
    user,
    staff,
    codes,
    tables: {
      'auth.verification': `id = ${literal(code)}`,
      'staff.verification': `id = ${literal(staffCode)}`,
      'platform.billing_events': `event_id = ${literal(`evt_${code}`)}`,
      'auth."user"': `id = ${literal(user)}`,
      'auth.session': `user_id = ${literal(user)}`,
      'platform.signups': `id = ${literal(signup)}`,
      'platform.funnel_events': `id = ${literal(funnel)}`,
      'staff."user"': `id = ${literal(staff)}`,
      'staff.two_factor': `user_id = ${literal(staff)}`,
      'staff.session': `user_id = ${literal(staff)}`,
    },
  };
}

describe('deleteOldTestRows', () => {
  it('deletes the old rows of a tenant that is gone and the old rows of nobody, in every table', async () => {
    const ofTenant = plantOfTenant(randomUUID(), CENTURY);
    const ofNobody = plantWithoutTenant(CENTURY);
    const before = Object.assign({}, ...(await unswept(ofNobody, [ofTenant, ofNobody])));
    expect(Object.keys(before).sort()).toEqual(
      [...new Set([...Object.keys(ofTenant.tables), ...Object.keys(ofNobody.tables)])].sort(),
    );
    const errors: string[] = [];
    const run = await deleteOldTestRows({
      ...OWN_ROWS,
      onError: (table: string, error: Error) => errors.push(`${table}: ${error.message}`),
    });
    expect(errors).toEqual([]);
    expect(left(ofTenant)).toEqual({});
    expect(left(ofNobody)).toEqual({});
    expect(run.failed).toBe(0);
    // The sessions go with their accounts and are not counted.
    const { 'auth.session': _a, 'staff.session': _b, ...counted } = run.tables;
    expect(counted).toMatchObject({
      'feed.ticks': 3 * tenantDbNames().length,
      'auth.member': 1,
      'auth."user"': 2,
      'staff."user"': 1,
    });
    expect(run.deleted).toBe(Object.values<number>(run.tables).reduce((a, b) => a + b, 0));
    expect(await deleteOldTestRows(OWN_ROWS)).toEqual({ deleted: 0, failed: 0, tables: {} });
  });

  it('leaves young rows, whoever they belong to', async () => {
    // Inside the cutoff by one hour in a century, and just written.
    for (const minutes of [50 * YEARS - 60, 0]) {
      const ofNobody = plantWithoutTenant(minutes);
      const planted = [plantOfTenant(randomUUID(), minutes), ofNobody];
      const before = await unswept(ofNobody, planted);
      const after = await unswept(ofNobody, planted, async () => {
        expect((await deleteOldTestRows(OWN_ROWS)).failed).toBe(0);
      });
      expect(after).toEqual(before);
    }
  });

  it('leaves the members and invitations another run dated back in an organization it just made', async () => {
    const organization = randomUUID();
    const planted = plantOfTenant(organization, CENTURY);
    platformSql(
      `update auth.organization set created_at = now() where id = ${literal(organization)}`,
    );
    expect((await deleteOldTestRows(OWN_ROWS)).failed).toBe(0);
    expect(left(planted)).toEqual({
      'auth."user"': 1,
      'auth.organization': 1,
      'auth.member': 1,
      'auth.invitation': 1,
      'auth.subscription': 1,
      'auth.session': 1,
    });
  });

  it('leaves the old rows of a living tenant; of a closed one only the ticks go', async () => {
    const living = (await createTestTenant()).tenantId;
    const closed = (await createTestTenant()).tenantId;
    await age(closed, 60, 0);
    const ofLiving = plantOfTenant(living, CENTURY);
    const ofClosed = plantOfTenant(closed, CENTURY);
    const [livingBefore, closedBefore] = [left(ofLiving), left(ofClosed)];
    expect((await deleteOldTestRows(OWN_ROWS)).failed).toBe(0);
    expect(left(ofLiving)).toEqual(livingBefore);
    const withoutTicks = Object.entries(closedBefore).filter(([t]) => !t.endsWith(TICKS));
    expect(withoutTicks.length).toBe(Object.keys(closedBefore).length - tenantDbNames().length);
    expect(left(ofClosed)).toEqual(Object.fromEntries(withoutTicks));
  });

  it('leaves an old account, or staff account, that signed in after the cutoff', async () => {
    const planted = plantWithoutTenant(CENTURY);
    platformSql(
      `update auth.session set updated_at = now() where user_id = ${literal(planted.user)};
       update staff.session set updated_at = now() where user_id = ${literal(planted.staff)}`,
    );
    expect((await deleteOldTestRows(OWN_ROWS)).failed).toBe(0);
    expect(left(planted)).toEqual({
      'auth."user"': 1,
      'auth.session': 1,
      'staff."user"': 1,
      'staff.two_factor': 1,
      'staff.session': 1,
    });
  });

  it('works in batches, stops at the time limit and goes on in the next run', async () => {
    const planted = plantTicks(randomUUID(), CENTURY, 5);
    const databases = tenantDbNames().length;
    const rows = () => Object.values(left(planted)).reduce((a, b) => a + b, 0);
    // The time is up as soon as the first batch is gone.
    const clock = () => (rows() === 5 * databases ? 0 : 1e12);
    const options = { ...OWN_ROWS, batchSize: 2 };
    const stopped = await deleteOldTestRows({ ...options, timeLimitMs: 1000, clock });
    expect(stopped).toEqual({ deleted: 2, failed: 0, tables: { 'feed.ticks': 2 } });
    expect(rows()).toBe(5 * databases - 2);
    expect((await deleteOldTestRows(options)).tables['feed.ticks']).toBe(5 * databases - 2);
    expect(left(planted)).toEqual({});
  });

  it('without wait deletes nothing while another process holds the delete lock, and says so', async () => {
    const planted = plantTicks(randomUUID(), CENTURY);
    const before = left(planted);
    const lock = await holdDeleteLock();
    try {
      expect(await deleteOldTestRows({ ...OWN_ROWS, wait: false })).toEqual({
        deleted: 0,
        failed: 0,
        tables: {},
        busy: true,
      });
      expect(left(planted)).toEqual(before);
    } finally {
      await lock.release();
    }
    await deleteOldTestRows({ ...OWN_ROWS, wait: false });
    expect(left(planted)).toEqual({});
  });

  it('rejects a cutoff, a batch or a time limit that would delete too much or nothing', async () => {
    for (const olderThanMinutes of [0, -1, 1.5]) {
      await expect(deleteOldTestRows({ olderThanMinutes })).rejects.toThrow(/olderThanMinutes/);
    }
    await expect(deleteOldTestRows({ ...OWN_ROWS, batchSize: 0 })).rejects.toThrow(/batchSize/);
    await expect(deleteOldTestRows({ ...OWN_ROWS, timeLimitMs: 0 })).rejects.toThrow(/timeLimitMs/);
  });
});

describe('the global setup deleted stale tenants', () => {
  it('provides how many (the delete ran, or was refused and logged)', () => {
    const n = inject('staleTenantsDeleted');
    expect(Number.isInteger(n)).toBe(true);
    expect(n).toBeGreaterThanOrEqual(0);
  });

  it('and how many old rows', () => {
    const n = inject('oldRowsDeleted');
    expect(Number.isInteger(n)).toBe(true);
    expect(n).toBeGreaterThanOrEqual(0);
  });
});
