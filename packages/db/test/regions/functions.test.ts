// Migration platform/3110 (docs/design/part-31.md 2.15, 3.3): the regions the platform knows, the
// region of a signup, and the functions `regions_open`, `signup_set_region`,
// `sweep_region_tenants` and `billing_notices_claim_region`, called as erp_client through
// `platformApi`. Everything runs in a database of this file (`regionScratch`), so a region can be
// opened and every tenant of a sweep is one planted here. Each case plants its own rows; the
// cases that open a region close it again.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PlatformApi } from '../../src/contract.ts';
import { PlatformApiError, platformApi } from '../../src/index.ts';
import { closeConnections, pollUntil, newTenantId as uuid, withConn } from '../../src/testing.ts';
import { type RegionScratch, regionScratch, SCRATCH_TIMEOUT_MS } from './scratch.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const PLAN = 'regions_test';
const DENIED = '42501';
let db: RegionScratch;
let api: PlatformApi;

beforeAll(async () => {
  db = await regionScratch();
  api = platformApi('client', db.env);
  await db.sql(`insert into platform.plans (key, name) values ($1, 'Regions')`, [PLAN]);
}, SCRATCH_TIMEOUT_MS);
afterAll(async () => {
  await db?.drop();
}, SCRATCH_TIMEOUT_MS);

const short = (id: string): string => id.replaceAll('-', '').slice(-14);

/**
 * A tenant of `region`; `overdueDays` gives it a payment overdue for that long. The trigger
 * `tenants_place` (migration 3002) puts a tenant only into an accepting shared database of its
 * region, so a region other than that of `main` gets one first (a row, nothing connects to it).
 */
async function tenant(
  region: string,
  opts: { status?: 'active' | 'closed'; overdueDays?: number } = {},
): Promise<string> {
  const id = uuid();
  await db.sql(
    `insert into platform.databases (id, region) select $1, $1
      where $1 <> (select region from platform.databases where id = 'main')
     on conflict (id) do nothing`,
    [region],
  );
  await db.sql(
    `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
     values ($1::uuid, 'Regions', $2, $3, $4, 'main', $5)`,
    [id, `r${short(id)}`, opts.status ?? 'active', region, PLAN],
  );
  if (opts.overdueDays !== undefined) {
    await db.sql(
      `insert into platform.tenant_billing (tenant_id, past_due_since)
       values ($1::uuid, now() - $2::int * interval '1 day')`,
      [id, opts.overdueDays],
    );
  }
  return id;
}

async function signup(status: string): Promise<string> {
  const id = uuid();
  await db.sql(
    `insert into platform.signups (id, email, user_id, company_name, subdomain, plan_key, seats, status)
     values ($1::uuid, 'regions@example.test', $2::uuid, 'Regions', $3, $4, 1, $5)`,
    [id, uuid(), `s${short(id)}`, PLAN, status],
  );
  return id;
}

const regionOf = async (signupId: string): Promise<unknown> =>
  (await db.sql('select region from platform.signups where id = $1::uuid', [signupId]))[0]?.region;

const setOpen = (id: string, open: boolean): Promise<unknown> =>
  db.sql('update platform.regions set open = $2 where id = $1', [id, open]);

/** Runs `fn` while `ids` are open, and closes them afterwards. */
async function whileOpen(ids: string[], fn: () => Promise<void>): Promise<void> {
  for (const id of ids) await setOpen(id, true);
  try {
    await fn();
  } finally {
    for (const id of ids) await setOpen(id, false);
  }
}

/** The code a call is refused with: of `PlatformApiError`, else the SQLSTATE; or 'resolved'. */
const codeOf = (call: Promise<unknown>): Promise<string> =>
  call.then(
    () => 'resolved',
    (e: { code?: string }) =>
      e instanceof PlatformApiError ? `PlatformApiError ${e.code}` : String(e.code ?? e),
  );

/** Every page of the sweep of `region`, `limit` ids each, until one is not full. */
async function pagesOf(region: string, limit: number): Promise<string[][]> {
  const pages: string[][] = [];
  let after: string | null = null;
  for (;;) {
    const page: string[] = await api.sweep_region_tenants(region, after, limit);
    pages.push(page);
    if (page.length < limit) return pages;
    after = page.at(-1) ?? null;
  }
}

describe('platform.regions', () => {
  it('holds eu (open), na and ca (served by na), only eu open', async () => {
    const rows = await db.sql(
      'select id, serving_region, open, hosting_region from platform.regions order by id',
    );
    expect(rows).toEqual([
      { id: 'ca', serving_region: 'na', open: false, hosting_region: null },
      { id: 'eu', serving_region: 'eu', open: true, hosting_region: 'fra1' },
      { id: 'na', serving_region: 'na', open: false, hosting_region: 'iad1' },
    ]);
  });

  it('refuses a malformed id, a serving region that is none and a malformed hosting region', async () => {
    const insert = (id: string, serving: string, hosting: string | null) =>
      codeOf(
        db.sql(
          `insert into platform.regions (id, serving_region, hosting_region) values ($1, $2, $3)`,
          [id, serving, hosting],
        ),
      );
    expect(await insert('EU1', 'eu', null)).toBe('23514');
    expect(await insert('xx', 'zz', null)).toBe('23503');
    expect(await insert('xx', 'xx', 'frankfurt')).toBe('23514');
  });

  it('serving_region: the row of the region, else the region itself', async () => {
    const [row] = await db.sql(
      `select platform.serving_region('eu') as eu, platform.serving_region('na') as na,
              platform.serving_region('ca') as ca, platform.serving_region('zz') as zz,
              platform.serving_region(null) as none`,
    );
    expect(row).toEqual({ eu: 'eu', na: 'na', ca: 'na', zz: 'zz', none: null });
  });

  it('grants: erp_client nothing on the table, erp_admin only SELECT, serving_region its owner alone', async () => {
    const [rights] = await db.sql(
      `select (select string_agg(p, ',' order by p) from unnest(array['SELECT','INSERT','UPDATE',
                 'DELETE','TRUNCATE','REFERENCES','TRIGGER']) p
                where has_table_privilege('erp_client', 'platform.regions', p)) as client,
              (select string_agg(p, ',' order by p) from unnest(array['SELECT','INSERT','UPDATE',
                 'DELETE','TRUNCATE','REFERENCES','TRIGGER']) p
                where has_table_privilege('erp_admin', 'platform.regions', p)) as admin`,
    );
    expect(rights).toEqual({ client: null, admin: 'SELECT' });
    const runners = await db.sql(
      `select r.rolname::text as role from pg_roles r
        where not r.rolsuper and has_function_privilege(r.oid, 'platform.serving_region(text)', 'EXECUTE')`,
    );
    expect(runners).toEqual([{ role: 'erp_migrator' }]);
    // As the roles themselves, on the shared test database (the same migrations): both are refused
    // before anything runs.
    for (const role of ['client', 'admin'] as const) {
      const call = withConn(role, 'platform', (c) =>
        c.query(`select platform.serving_region('eu')`),
      );
      expect(await codeOf(call), role).toBe(DENIED);
    }
    const read = withConn('client', 'platform', (c) => c.query('select id from platform.regions'));
    expect(await codeOf(read)).toBe(DENIED);
  });
});

describe('regions_open', () => {
  it('answers the open regions that serve themselves, eu first, then by id', async () => {
    expect(await api.regions_open()).toEqual(['eu']);
    await db.sql(
      `insert into platform.regions (id, serving_region, open) values ('ap', 'ap', true)`,
    );
    try {
      // `ca` is open here too, but served by `na`: never offered.
      await whileOpen(['na', 'ca'], async () => {
        expect(await api.regions_open()).toEqual(['eu', 'ap', 'na']);
      });
    } finally {
      await db.sql(`delete from platform.regions where id = 'ap'`);
    }
    expect(await platformApi('admin', db.env).regions_open()).toEqual(['eu']);
  });
});

describe('signup_set_region', () => {
  it('a new signup has region eu', async () => {
    expect(await regionOf(await signup('started'))).toBe('eu');
  });

  it.each(['started', 'paid', 'trial'])('sets an open region on a %s signup', async (status) => {
    const id = await signup(status);
    await whileOpen(['na'], async () => {
      await api.signup_set_region(id, 'na');
      expect(await regionOf(id)).toBe('na');
      await api.signup_set_region(id, 'eu');
      expect(await regionOf(id)).toBe('eu');
    });
  });

  it('SIGNUP_NOT_FOUND, SIGNUP_PROVISIONED and REGION_CLOSED; nothing changes', async () => {
    const [started, provisioned] = [await signup('started'), await signup('provisioned')];
    const set = (id: string, region: string | null) =>
      codeOf(api.signup_set_region(id, region as string));
    expect(await set(uuid(), 'eu')).toBe('PlatformApiError SIGNUP_NOT_FOUND');
    expect(await set(provisioned, 'eu')).toBe('PlatformApiError SIGNUP_PROVISIONED');
    for (const region of ['na', 'ca', 'zz', '', null]) {
      expect(await set(started, region), String(region)).toBe('PlatformApiError REGION_CLOSED');
    }
    await whileOpen(['ca'], async () => {
      expect(await set(started, 'ca'), 'open, but served by na').toBe(
        'PlatformApiError REGION_CLOSED',
      );
    });
    expect([await regionOf(started), await regionOf(provisioned)]).toEqual(['eu', 'eu']);
  });

  it('waits for a running provision_tenant of the signup, then answers SIGNUP_PROVISIONED', async () => {
    const id = await signup('paid');
    await whileOpen(['na'], async () => {
      await db.sql('begin');
      let ended = false;
      try {
        await db.sql(`select platform_api.provision_tenant($1::uuid, $2::uuid, $3::uuid, $4)`, [
          id,
          uuid(),
          uuid(),
          `s${short(id)}.erp.test`,
        ]);
        const call = codeOf(api.signup_set_region(id, 'na'));
        await pollUntil(async () => {
          const [row] = await db.sql(
            `select count(*)::int as n from pg_stat_activity a
              where a.datname = current_database() and pg_backend_pid() = any(pg_blocking_pids(a.pid))`,
          );
          return row?.n === 1;
        });
        await db.sql('commit');
        ended = true;
        expect(await call).toBe('PlatformApiError SIGNUP_PROVISIONED');
      } finally {
        if (!ended) await db.sql('rollback');
      }
    });
    expect(await regionOf(id)).toBe('eu');
  });
});

describe('sweep_region_tenants', () => {
  it('answers the active tenants a region serves: ca in the sweep of na, none in eu; closed ones left out', async () => {
    const eu = await tenant('eu');
    const na = await tenant('na');
    const ca = await tenant('ca');
    const other = await tenant('zz');
    const closed = [
      await tenant('eu', { status: 'closed' }),
      await tenant('na', { status: 'closed' }),
      await tenant('ca', { status: 'closed' }),
    ];
    const mine = [eu, na, ca, other, ...closed];
    const sweep = async (region: string | null) =>
      (await api.sweep_region_tenants(region as string, null, 1000)).filter((t) =>
        mine.includes(t),
      );
    expect(await sweep('eu')).toEqual([eu]);
    expect(await sweep('na')).toEqual([na, ca].sort());
    // `ca` serves nobody, not even itself; a region without a row serves itself.
    expect(await sweep('ca')).toEqual([]);
    expect(await sweep('zz')).toEqual([other]);
    expect(await sweep('yy')).toEqual([]);
    expect(await sweep(null)).toEqual([]);
  });

  it('pages in id order over 3 pages without a gap or a repeat', async () => {
    // A region of its own, so that the pages hold exactly these tenants.
    const ids: string[] = [];
    for (let i = 0; i < 7; i++) ids.push(await tenant('pages'));
    await tenant('eu');
    const pages = await pagesOf('pages', 3);
    expect(pages.map((p) => p.length)).toEqual([3, 3, 1]);
    expect(pages.flat()).toEqual(ids.sort());
  });

  it('INVALID_LIMIT outside 1 to 1000 and for null', async () => {
    for (const limit of [0, -1, 1001, null]) {
      expect(await codeOf(api.sweep_region_tenants('eu', null, limit as number))).toBe(
        'PlatformApiError INVALID_LIMIT',
      );
    }
    for (const limit of [1, 1000]) {
      expect(await codeOf(api.sweep_region_tenants('eu', null, limit))).toBe('resolved');
    }
  });

  it('the index of migration 3112 is valid and covers region, status and id', async () => {
    const [index] = await db.sql(
      `select i.indisvalid as valid, pg_get_indexdef(i.indexrelid) as def
         from pg_index i where i.indexrelid = 'platform.tenants_region_status_idx'::regclass`,
    );
    expect(index?.valid).toBe(true);
    expect(String(index?.def)).toContain('ON platform.tenants USING btree (region, status, id)');
  });
});

describe('billing_notices_claim_region', () => {
  const BIG = 1_000_000;
  const claimed = async (region: string, ids: string[], limit = BIG) =>
    (await api.billing_notices_claim_region(region, limit)).filter((n) => ids.includes(n.tenantId));
  const noticesOf = (ids: string[]) =>
    db.sql(
      `select tenant_id::text as tenant, split_part(key, ':', 3) as day, attempts,
              sent_at is not null as sent
         from platform.billing_notices where tenant_id = any($1::uuid[]) order by 1, 2`,
      [ids],
    );
  /** Makes the claims of `ids` look `minutes` old. */
  const age = (ids: string[], minutes: number) =>
    db.sql(
      `update platform.billing_notices set claimed_at = now() - $2::int * interval '1 minute'
        where tenant_id = any($1::uuid[]) and sent_at is null`,
      [ids, minutes],
    );

  it('claims the notice of a na and a ca tenant for na once, never for eu', async () => {
    const [na, ca] = [
      await tenant('na', { overdueDays: 0 }),
      await tenant('ca', { overdueDays: 0 }),
    ];
    const eu = await tenant('eu', { overdueDays: 0 });
    const all = [na, ca, eu];
    const first = await claimed('eu', all);
    expect(first.map((n) => n.tenantId)).toEqual([eu]);
    expect((await noticesOf(all)).map((n) => n.tenant)).toEqual([eu]);
    const second = await claimed('na', all);
    expect(second.map((n) => [n.tenantId, n.kind])).toEqual(
      [na, ca].sort().map((id) => [id, 'payment_failed']),
    );
    expect(second.every((n) => /^past_due:\d{4}-\d{2}-\d{2}:d0$/.test(n.key))).toBe(true);
    expect(await claimed('na', all)).toEqual([]);
    expect(await claimed('eu', all)).toEqual([]);
    expect(await claimed('ca', all)).toEqual([]);
  });

  it('claims again after an hour for the serving region only, three times at most', async () => {
    const na = await tenant('na', { overdueDays: 0 });
    expect(await claimed('na', [na])).toHaveLength(1);
    await age([na], 30);
    expect(await claimed('na', [na]), 'within the hour').toEqual([]);
    for (const attempts of [2, 3]) {
      await age([na], 61);
      expect(await claimed('eu', [na]), 'eu never').toEqual([]);
      expect(await claimed('na', [na])).toHaveLength(1);
      expect(await noticesOf([na])).toEqual([{ tenant: na, day: 'd0', attempts, sent: false }]);
    }
    await age([na], 61);
    expect(await claimed('na', [na]), 'after three attempts').toEqual([]);
  });

  it('claims only the newest passed reminder day, marks the older ones sent, and only for its region', async () => {
    const na = await tenant('na', { overdueDays: 8 });
    expect(await claimed('eu', [na])).toEqual([]);
    expect(await noticesOf([na]), 'eu marks nothing sent either').toEqual([]);
    const rows = await claimed('na', [na]);
    expect(rows.map((n) => n.key.split(':')[2])).toEqual(['d7']);
    const stored = await noticesOf([na]);
    expect(stored.filter((n) => !n.sent).map((n) => n.day)).toEqual(['d7']);
    expect(stored.length).toBeGreaterThan(1);
  });

  it('answers exactly what billing_notices_claim answers when one region serves every tenant', async () => {
    // Everything planted so far is moved to `eu` inside a transaction that is rolled back.
    for (const overdueDays of [0, 1, 4, 8, 20]) await tenant('eu', { overdueDays });
    const trial = await tenant('eu');
    await db.sql(
      `insert into platform.tenant_billing (tenant_id, trial_ends_at)
       values ($1::uuid, now() + interval '12 hours')`,
      [trial],
    );
    const shut = await tenant('eu');
    await db.sql(
      `insert into platform.tenant_billing (tenant_id, past_due_since, state)
       values ($1::uuid, now() - interval '400 days', 'shut')`,
      [shut],
    );
    const run = async (call: string) => {
      await db.sql('begin');
      try {
        await db.sql(`update platform.tenants set region = 'eu'`);
        await db.sql(`update platform.billing_notices set claimed_at = now() - interval '2 hours'`);
        const answers = await db.sql(call);
        const stored = await db.sql(
          `select tenant_id, key, kind, attempts, sent_at is not null as sent,
                  claimed_at = now() as claimed_now
             from platform.billing_notices order by 1, 2`,
        );
        return { answers, stored };
      } finally {
        await db.sql('rollback');
      }
    };
    for (const limit of [3, BIG]) {
      const old = await run(`select * from platform_api.billing_notices_claim(${limit})`);
      const now = await run(
        `select * from platform_api.billing_notices_claim_region('eu', ${limit})`,
      );
      expect(old.answers.length).toBeGreaterThanOrEqual(3);
      expect(now, `limit ${limit}`).toEqual(old);
    }
  });

  it('INVALID_LIMIT for null and a negative limit; 0 claims nothing; a limit holds', async () => {
    const ids = [
      await tenant('limits', { overdueDays: 0 }),
      await tenant('limits', { overdueDays: 0 }),
      await tenant('limits', { overdueDays: 0 }),
    ];
    for (const limit of [-1, null]) {
      expect(await codeOf(api.billing_notices_claim_region('limits', limit as number))).toBe(
        'PlatformApiError INVALID_LIMIT',
      );
    }
    expect(await claimed('limits', ids, 0)).toEqual([]);
    expect(await noticesOf(ids)).toEqual([]);
    expect(await claimed('limits', ids, 2)).toHaveLength(2);
    expect(await claimed('limits', ids, 2)).toHaveLength(1);
  });
});
