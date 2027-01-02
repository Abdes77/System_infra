// The websites, attacked in the database (step TWS1S12; autobuild/SPEC.md Q45.101, Q45.103): one name
// on two surfaces, by another spelling, by order and by all who can write a name at once; a version
// online without a person's yes, by `erp_client` and by `erp_admin`, through every writing statement,
// through what switches a trigger off and through each function that runs as the owner; and what a
// restore of the tenant leaves of its websites and their private links. Each case asserts the safe
// result. What the triggers and the names do one by one is in sites-yes.test.ts and
// site-domains.test.ts. Tenants and names of this file only.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbRole, DbTarget, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/index.ts';
import { RESTORE_SWAP_SQL } from '../src/restore.ts';
import { TENANT_TABLES, TRANSIENT_TABLES } from '../src/tenant-tables.ts';
import {
  createTestTenant,
  newTenantId,
  purgeTenant,
  type TestTenant,
  tenantDatabases,
  withConn,
} from '../src/testing.ts';

const SHA = 'a'.repeat(64);
const run = newId().replaceAll('-', '').slice(-10);
const name = (label: string): string => `${label}.sa${run}.example.test`;
const api = platformApi('client');

const asMigrator = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
/** `ok`, or the SQLSTATE and the message of what refused it. */
const outcome = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'ok',
    (e: { code?: string; message?: string }) => `${e.code}:${e.message}`,
  );

describe('question 1 and 2: one name, one tenant, one surface', () => {
  let tenants: TestTenant[];
  let planKey = '';
  beforeAll(async () => {
    tenants = [await createTestTenant(), await createTestTenant(), await createTestTenant()];
    const [row] = await asMigrator('select plan_key from platform.tenants where id = $1::uuid', [
      tenants[0]?.tenantId,
    ]);
    planKey = String(row?.plan_key);
  });
  const tenant = (i: number): string => (tenants[i % tenants.length] as TestTenant).tenantId;

  /** A paid signup, in `region` when one is named, whose workspace would stand at its `hostname`. */
  async function signup(region?: string): Promise<{ id: string; hostname: string }> {
    const id = newId();
    const subdomain = `s${id.replaceAll('-', '').slice(-14)}`;
    await api.signup_create({
      id,
      email: `founder.${subdomain}@example.test`,
      userId: null,
      companyName: 'Example Joinery',
      subdomain,
      planKey,
      seats: 1,
    } as Parameters<typeof api.signup_create>[0]);
    if (region !== undefined) {
      await asMigrator('update platform.signups set region = $2 where id = $1::uuid', [id, region]);
    }
    await api.signup_mark_paid(id);
    // A parent of its own: below that of a workspace nobody else gets a name.
    return { id, hostname: `${subdomain}.p${subdomain}.example.test` };
  }
  /** Where the name stands, with its tenant. */
  const holders = async (hostname: string): Promise<string[]> =>
    (
      await asMigrator(
        `select 'workspace ' || tenant_id as held from platform.tenant_domains where hostname = $1
         union all select 'portal ' || tenant_id from platform.portal_domains where hostname = $1
         union all select 'website ' || tenant_id from platform.site_domains where hostname = $1`,
        [hostname],
      )
    ).map((row) => String(row.held));

  it('no other spelling of a held name is a second name', async () => {
    const held = name('bakery');
    await api.site_domain_request(tenant(0), newId(), held, 'custom');
    await api.site_domain_activate(tenant(0), held);
    const spellings = [
      held.toUpperCase(),
      `${held}.`,
      ` ${held}`,
      `${held}\n`,
      `${held}:443`,
      held.replace('bakery', 'b%61kery'),
      held.replace('bakery', 'ｂakery'),
      held.replaceAll('.', '。'),
      `${held}\u200b`,
    ];
    const asks = [
      (h: string) => api.site_domain_request(tenant(1), newId(), h, 'custom'),
      (h: string) => api.site_domain_request(tenant(1), newId(), h, 'subdomain'),
      (h: string) => api.domain_request(tenant(1), h),
      (h: string) => api.portal_domain_request(tenant(1), h),
    ];
    for (const spelling of [held, ...spellings]) {
      for (const ask of asks) {
        expect(await outcome(ask(spelling)), JSON.stringify(spelling)).toMatch(
          /^(HOSTNAME_TAKEN|INVALID_HOSTNAME):/,
        );
      }
      expect((await api.site_host(spelling))?.tenantId ?? tenant(0)).toBe(tenant(0));
    }
    const rows = await asMigrator(
      `select count(*)::int as n from platform.site_domains where hostname like '%' || $1`,
      [name('').slice(1)],
    );
    expect(rows[0]?.n).toBe(1);
  });

  it('a name let go and taken on another surface comes back to nobody by an old activation', async () => {
    const site = newId();
    const takers = [
      ['workspace', (h: string) => api.domain_request(tenant(1), h)],
      ['portal', (h: string) => api.portal_domain_request(tenant(1), h)],
      ['website', (h: string) => api.site_domain_request(tenant(1), newId(), h, 'custom')],
    ] as const;
    for (const [surface, take] of takers) {
      const hostname = name(`again-${surface}`);
      await api.site_domain_request(tenant(0), site, hostname, 'custom');
      await api.site_domain_deactivate(tenant(0), hostname);
      await take(hostname);
      const attempts = [
        () => api.site_domain_activate(tenant(0), hostname),
        () => api.site_domain_check_record(tenant(0), hostname, true),
        () => api.site_domain_deactivate(tenant(0), hostname),
        () => api.site_domain_request(tenant(0), site, hostname, 'custom'),
      ];
      for (const attempt of attempts) expect(await outcome(attempt())).not.toBe('ok');
      expect(await holders(hostname)).toEqual([`${surface} ${tenant(1)}`]);
      // Nor does it lead anywhere while nobody has proved it is theirs.
      expect(await api.site_host(hostname)).toBeNull();
    }
  });

  it('all four who can write a name, at once: one has it, ten rounds', async () => {
    for (let round = 0; round < 10; round += 1) {
      const { id, hostname } = await signup();
      const calls = [
        () => api.provision_tenant(id, newId(), newId(), hostname),
        () => api.domain_request(tenant(0), hostname),
        () => api.portal_domain_request(tenant(1), hostname),
        () => api.site_domain_request(tenant(2), newId(), hostname, 'custom'),
      ];
      // Each is the first to be sent in its turn.
      const order = calls.map(
        (_, i) => calls[(i + round) % calls.length] as () => Promise<unknown>,
      );
      const ended = await Promise.all(order.map((call) => outcome(call())));
      expect(
        ended.filter((e) => e === 'ok'),
        `round ${round}: ${ended}`,
      ).toHaveLength(1);
      expect(await holders(hostname), `round ${round}`).toHaveLength(1);
    }
  });

  it('a company being made with a region looks at the names of the websites too', async () => {
    const [region] = await asMigrator(
      'select region from platform.databases where region is not null order by 1 limit 1',
    );
    for (const status of ['pending', 'active']) {
      const { id, hostname } = await signup(String(region?.region));
      await api.site_domain_request(tenant(0), newId(), hostname, 'custom');
      if (status === 'active') await api.site_domain_activate(tenant(0), hostname);
      const made = newId();
      expect(await outcome(api.provision_tenant(id, made, newId(), hostname)), status).toMatch(
        /^SUBDOMAIN_TAKEN:/,
      );
      expect(await holders(hostname)).toEqual([`website ${tenant(0)}`]);
      expect(await asMigrator('select 1 from platform.tenants where id = $1', [made])).toEqual([]);
    }
  });
});

describe.each(tenantDatabases())('database $id', ({ target }: { target: DbTarget }) => {
  const tenants: string[] = [];
  afterAll(async () => {
    for (const tenant of tenants) await purgeTenant(tenant);
  });

  interface Site {
    tenant: string;
    id: string;
    version: string;
    yes: string | null;
  }
  /** One transaction as `role` behind `tenant`: committed, or the refusal. */
  const as = (role: DbRole, tenant: string, work: (c: SqlRunner) => Promise<unknown>) =>
    withConn(role, target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant]);
      const got = await outcome(work(c));
      if (got !== 'ok') {
        await c.query('rollback');
        return got;
      }
      return outcome(c.query('commit'));
    });
  const YES = `insert into tenant.site_approvals
      (tenant_id, id, site_id, version_id, sha256, decision, purpose, user_id, at)
    values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, 'yes', 'go_live', $6::uuid,
      now() + $7::interval)`;
  const yesOf = (s: Site, id: string, ahead = '0 seconds'): unknown[] => [
    ...[s.tenant, id, s.id, s.version, SHA],
    ...[newId(), ahead],
  ];
  const WITHDRAWN = `insert into tenant.site_approvals
      (tenant_id, id, site_id, version_id, decision, user_id)
    values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'withdrawn', $5::uuid)`;
  const LIVE = `update tenant.sites set status = 'live', live_approval_id = $2::uuid
    where id = $1::uuid`;

  /** A site with one version, agreed to when `agreed`; it is not online. */
  async function site(agreed: boolean): Promise<Site> {
    const s: Site = { tenant: newTenantId(), id: newId(), version: newId(), yes: null };
    tenants.push(s.tenant);
    const made = await as('client', s.tenant, async (c) => {
      await c.query(
        `insert into tenant.sites (tenant_id, id, name) values ($1::uuid, $2::uuid, 'Example')`,
        [s.tenant, s.id],
      );
      await c.query(
        `insert into tenant.site_versions (tenant_id, id, site_id, number, origin, doc, sha256)
         values ($1::uuid, $2::uuid, $3::uuid, 1, 'person', '{"format":1}', $4)`,
        [s.tenant, s.version, s.id, SHA],
      );
      if (agreed) {
        s.yes = newId();
        await c.query(YES, yesOf(s, s.yes));
      }
    });
    expect(made).toBe('ok');
    return s;
  }
  const rows = (tenant: string, table: string) =>
    withConn('migrator', target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant]);
      const found = await c.query<{ row: string }>(
        `select to_jsonb(x)::text as row from tenant.${table} x where tenant_id = $1::uuid order by 1`,
        [tenant],
      );
      await c.query('rollback');
      return found.map(({ row }) => row);
    });
  const SITE_TABLES = ['sites', 'site_versions', 'site_approvals', 'site_flags'];
  const everything = async (tenant: string) =>
    Object.fromEntries(
      await Promise.all(SITE_TABLES.map(async (t) => [t, await rows(tenant, t)] as const)),
    );

  it.each(['client', 'admin'] as const)(
    'question 3: as erp_%s no statement puts a version online that nobody agreed to',
    async (role) => {
      const s = await site(false);
      const before = await everything(s.tenant);
      const planted = newId();
      const upsert = `insert into tenant.sites (tenant_id, id, name, status, live_approval_id)
        values ($2::uuid, $1::uuid, 'Example', 'live', $3::uuid)
        on conflict (tenant_id, id) do update
          set status = 'live', live_approval_id = excluded.live_approval_id`;
      const attempts: Record<string, (c: SqlRunner) => Promise<unknown>> = {
        'a pointer to nothing': (c) => c.query(LIVE, [s.id, planted]),
        'on conflict': (c) => c.query(upsert, [s.id, s.tenant, planted]),
        'a new site with its pointer': (c) => c.query(upsert, [newId(), s.tenant, planted]),
        merge: (c) =>
          c.query(
            `merge into tenant.sites t using (select $1::uuid as id) n on t.id = n.id
             when matched then update set status = 'live', live_approval_id = $2::uuid`,
            [s.id, planted],
          ),
        'a yes that is rolled back': async (c) => {
          await c.query('savepoint planted');
          // Staff are refused here already.
          await c.query(YES, yesOf(s, planted, '1 day')).catch(() => {});
          await c.query('rollback to savepoint planted');
          await c.query(LIVE, [s.id, planted]);
        },
        'both in one statement, for another content': (c) =>
          c.query(
            `with agreed as (
               insert into tenant.site_approvals
                 (tenant_id, id, site_id, version_id, sha256, decision, purpose, user_id)
               values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, 'yes', 'go_live', $2::uuid)
               returning id)
             update tenant.sites set status = 'live', live_approval_id = agreed.id
               from agreed where sites.id = $3::uuid`,
            [s.tenant, planted, s.id, s.version, 'b'.repeat(64)],
          ),
        'the triggers of the session off': async (c) => {
          await c.query(`set local session_replication_role = 'replica'`);
          await c.query(LIVE, [s.id, planted]);
        },
        'the trigger off': async (c) => {
          await c.query('alter table tenant.sites disable trigger sites_guard');
          await c.query(LIVE, [s.id, planted]);
        },
        'another function in its place': (c) =>
          c.query(
            `create or replace function tenant_fn.sites_guard() returns trigger
             language plpgsql as $$ begin return new; end $$`,
          ),
        'the role the triggers let through': async (c) => {
          await c.query('set local role erp_migrator');
          await c.query(LIVE, [s.id, planted]);
        },
        'an empty table': (c) => c.query('truncate tenant.site_flags'),
      };
      for (const [what, attempt] of Object.entries(attempts)) {
        expect(await as(role, s.tenant, attempt), what).toMatch(/^42501:/);
      }
      expect(await everything(s.tenant)).toEqual(before);
    },
  );

  it('question 3: staff cannot give the yes, and a date in the future outlives no withdrawal', async () => {
    const none = await site(false);
    expect(await as('admin', none.tenant, (c) => c.query(YES, yesOf(none, newId())))).toBe(
      '42501:SITE_NO_YES',
    );
    const s = await site(false);
    const ahead = newId();
    // The database writes the time itself, so the later withdrawal is the later one.
    expect(await as('client', s.tenant, (c) => c.query(YES, yesOf(s, ahead, '10 years')))).toBe(
      'ok',
    );
    const withdrawal = [s.tenant, newId(), s.id, s.version, newId()];
    expect(await as('client', s.tenant, (c) => c.query(WITHDRAWN, withdrawal))).toBe('ok');
    for (const role of ['client', 'admin'] as const) {
      expect(await as(role, s.tenant, (c) => c.query(LIVE, [s.id, ahead])), role).toBe(
        '42501:SITE_NO_YES',
      );
    }
  });

  it('question 3: two at once, a yes put online and the same yes taken back: never both; staff put none online', async () => {
    for (const role of ['client', 'admin'] as const) {
      for (let round = 0; round < 10; round += 1) {
        const s = await site(true);
        const withdrawal = [s.tenant, newId(), s.id, s.version, newId()];
        const ended = await Promise.all([
          as(role, s.tenant, (c) => c.query(LIVE, [s.id, s.yes])),
          as('client', s.tenant, (c) => c.query(WITHDRAWN, withdrawal)),
        ]);
        expect(
          ended.filter((e) => e === 'ok'),
          `${role} ${round}: ${ended}`,
        ).toHaveLength(1);
        if (role === 'admin') expect(ended).toEqual([expect.stringMatching(/^42501:/), 'ok']);
      }
    }
  });

  it('question 3: no function that runs as the owner writes a yes, a flag or a pointer by name', async () => {
    const found = await withConn('migrator', target, (c) =>
      c.query<{ name: string }>(
        `select n.nspname || '.' || p.proname as name
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where p.prosecdef and n.nspname not in ('pg_catalog', 'information_schema')
            and (has_function_privilege('erp_client', p.oid, 'execute')
              or has_function_privilege('erp_admin', p.oid, 'execute'))
            and p.prosrc ~ 'tenant[.](sites|site_[a-z]+)'`,
      ),
    );
    expect(found).toEqual([]);
  });

  it('question 3: the way of a restore plants no yes, no pointer and takes no withdrawal away', async () => {
    const s = await site(false);
    const before = await everything(s.tenant);
    const planted = newId();
    const at = new Date().toISOString();
    const pages: Record<string, Record<string, unknown>> = {
      site_approvals: {
        ...{ tenant_id: s.tenant, id: planted, site_id: s.id, version_id: s.version, sha256: SHA },
        ...{ decision: 'yes', purpose: 'go_live', user_id: newId(), at },
      },
      sites: {
        ...{ tenant_id: s.tenant, id: s.id, name: 'Example', status: 'live', rev: 2 },
        ...{ live_approval_id: planted, created_at: at, updated_at: at },
      },
      site_versions: {
        ...{ tenant_id: s.tenant, id: s.version, site_id: s.id, number: 1, origin: 'person' },
        ...{ doc: { format: 1, name: 'Another' }, sha256: SHA, created_at: at },
      },
      site_flags: {
        ...{ tenant_id: s.tenant, id: newId(), site_id: s.id, version_id: s.version },
        ...{ codes: ['x'], source: 'nightly', at },
      },
    };
    for (const [table, row] of Object.entries(pages)) {
      const staged = newId();
      const put = (c: SqlRunner) =>
        c.query(
          `select tenant_fn.restore_stage_put($1::uuid, $2::uuid, $3::text, 0, $4::text[],
             $5::text::jsonb)`,
          [s.tenant, staged, table, Object.keys(row), JSON.stringify([row])],
        );
      const swap = (replace: string[], merge: object) => (c: SqlRunner) =>
        c.query(RESTORE_SWAP_SQL, [s.tenant, staged, replace, JSON.stringify(merge)]);
      for (const attempt of [put, swap([table], {}), swap([], { [table]: [] })]) {
        expect(await as('admin', s.tenant, attempt), table).toBe('P0001:invalid_table');
        expect(await as('client', s.tenant, attempt), table).toMatch(/^42501:/);
      }
    }
    expect(await as('admin', s.tenant, (c) => c.query(LIVE, [s.id, planted]))).toBe(
      '42501:SITE_NO_YES',
    );
    expect(await everything(s.tenant)).toEqual(before);
  });

  it('question 5: a restore leaves the private links, and the versions they show, as they are', async () => {
    const s = await site(true);
    const hash = newId().replaceAll('-', '').padEnd(64, '0');
    const link = `insert into tenant.site_previews (tenant_id, token_hash, version_id, expires_at)
      values ($1::uuid, $2, $3::uuid, now() + interval '7 days')`;
    expect(await as('client', s.tenant, (c) => c.query(link, [s.tenant, hash, s.version]))).toBe(
      'ok',
    );
    // What a link needs to show what it showed: none of it is rewound.
    expect(TRANSIENT_TABLES).toContain('site_previews');
    for (const table of [...SITE_TABLES, 'site_images']) {
      expect(TENANT_TABLES[table]?.restore, table).toBe('keep');
    }
    const before = [await rows(s.tenant, 'site_previews'), await everything(s.tenant)];
    expect(before[0]).toHaveLength(1);
    const staged = newId();
    const swapped = await as('admin', s.tenant, async (c) => {
      await c.query(
        `select tenant_fn.restore_stage_put($1::uuid, $2::uuid, 'user_groups', 0,
           (select array_agg(a.attname::text order by a.attnum) from pg_attribute a
             where a.attrelid = 'tenant.user_groups'::regclass and a.attnum > 0
               and not a.attisdropped), '[]'::jsonb)`,
        [s.tenant, staged],
      );
      await c.query(RESTORE_SWAP_SQL, [s.tenant, staged, ['user_groups'], '{}']);
    });
    expect(swapped).toBe('ok');
    expect([await rows(s.tenant, 'site_previews'), await everything(s.tenant)]).toEqual(before);
  });
});
