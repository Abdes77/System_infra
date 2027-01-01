// `platform_api.site_domain_give_main` (migration 4567, autobuild/SPEC.md Q45.1209; step TWS12S04): the
// main domain and its `www.` for one website of the owner's own company. Every refusal, each of which
// writes nothing; on and off twice; what goes when they are taken off; who may call it; and what happens
// beside another call for one of the names, or while the company loses its right.
//
// Who the owner is depends on every active tenant of the database, so this file has databases of its own.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SqlRunner, TestTenant } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { hostChanges, platformApi } from '../src/index.ts';
import { closeConnections, pollUntil, withConn } from '../src/testing.ts';
import { SCRATCH_TIMEOUT_MS, type TwoRegions, twoRegions } from './regions/two-regions.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

type Row = Record<string, unknown>;
const MAIN = 'main.example.test';
const WWW = `www.${MAIN}`;
const BOTH = [MAIN, WWW] as const;
const GIVE = `select platform_api.site_domain_give_main($1::uuid, $2::uuid, $3::text, $4::boolean) as changed`;

let regions: TwoRegions;
/** The owner's company with two websites, and another company with one. */
let owner: TestTenant;
let other: TestTenant;
const [siteId, second, theirs] = [newId(), newId(), newId()];

const sql = (text: string, params: unknown[] = []): Promise<Row[]> =>
  regions.sql('platform', text, params);
const give = (over: { t?: string; site?: string; domain?: string; on?: boolean } = {}) =>
  platformApi('admin').site_domain_give_main(
    over.t ?? owner.tenantId,
    over.site ?? siteId,
    over.domain ?? MAIN,
    over.on ?? true,
  );
/** The code a call is refused with, or what it answers. */
const outcome = (call: Promise<unknown>): Promise<unknown> =>
  call.catch((e: { code?: string; message?: string }) => `${e.code}:${e.message}`);
const coded = (code: string): string => `${code}:${code}`;

const features = (t: TestTenant, value: object | null): Promise<Row[]> =>
  value === null
    ? sql('delete from platform.tenant_overrides where tenant_id = $1::uuid', [t.tenantId])
    : sql(
        `insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, $2::text::jsonb)
         on conflict (tenant_id) do update set features = excluded.features`,
        [t.tenantId, JSON.stringify(value)],
      );
const status = (t: TestTenant, to: 'active' | 'closed'): Promise<Row[]> =>
  sql('update platform.tenants set status = $2 where id = $1::uuid', [t.tenantId, to]);
const plan = (on: boolean): Promise<Row[]> =>
  sql(
    on
      ? `insert into platform.plan_features (plan_key, feature_key) values ('testing', 'staff')`
      : `delete from platform.plan_features where plan_key = 'testing' and feature_key = 'staff'`,
  );

const HOLD = {
  workspace: `insert into platform.tenant_domains (hostname, tenant_id, kind, status)
              values ($1, $2::uuid, 'custom', $3)`,
  portal: `insert into platform.portal_domains (hostname, tenant_id, status) values ($1, $2::uuid, $3)`,
};
const addSite = (
  hostname: string,
  t: TestTenant,
  site: string,
  kind: 'custom' | 'subdomain' = 'custom',
  state: 'pending' | 'active' = 'active',
): Promise<Row[]> =>
  sql(
    `insert into platform.site_domains (hostname, tenant_id, site_id, kind, status, verified_at)
     values ($1, $2::uuid, $3::uuid, $4, $5, now() - interval '1 day')`,
    [hostname, t.tenantId, site, kind, state],
  );

/** Every row of the three surfaces, as text. */
const names = async (): Promise<unknown[]> =>
  (
    await sql(
      `select 'website ' || x::text as r from platform.site_domains x
       union all select 'portal ' || x::text from platform.portal_domains x
       union all select 'workspace ' || x::text from platform.tenant_domains x order by 1`,
    )
  ).map((row) => row.r);
/** Who has the two names, and how. */
const holders = (): Promise<Row[]> =>
  sql(
    `select hostname, tenant_id::text as tenant, site_id::text as site, kind, status,
            abs(extract(epoch from now() - verified_at)) < 60 as now
       from platform.site_domains where hostname = any($1::text[]) order by hostname`,
    [[...BOTH]],
  );
const held = (site: string) =>
  BOTH.map((hostname) => ({
    ...{ hostname, tenant: owner.tenantId, site },
    ...{ kind: 'custom', status: 'active', now: true },
  }));

beforeAll(async () => {
  regions = await twoRegions();
  for (const [name, value] of Object.entries(regions.stubWithHelpers('eu')))
    vi.stubEnv(name, value);
  owner = await regions.createTenant('eu');
  other = await regions.createTenant('eu');
  await sql(`insert into platform.features (key) values ('staff') on conflict do nothing`);
}, SCRATCH_TIMEOUT_MS);
afterAll(async () => {
  await regions?.drop();
}, SCRATCH_TIMEOUT_MS);
beforeEach(async () => {
  for (const table of ['site_domains', 'portal_domains'])
    await sql(`delete from platform.${table}`);
  await sql(`delete from platform.tenant_domains where kind = 'custom'`);
  await plan(false);
  for (const t of [owner, other]) await status(t, 'active');
  await features(owner, { staff: true });
  await features(other, null);
  await addSite('one.sites.example.test', owner, siteId, 'subdomain');
  await addSite('two.sites.example.test', owner, second, 'subdomain');
  await addSite('theirs.sites.example.test', other, theirs, 'subdomain');
});

/** The call is refused with `code`, and no surface has another row than before. */
async function refused(call: () => Promise<unknown>, code: string, label = code): Promise<void> {
  const before = await names();
  expect(await outcome(call()), label).toBe(coded(code));
  expect(await names(), label).toEqual(before);
}

describe('giving and taking', () => {
  it('gives exactly the two names, active and verified now; once more changes nothing', async () => {
    const before = await names();
    const changes = hostChanges();
    expect(await give()).toBe(true);
    expect(hostChanges()).toBe(changes + 1);
    expect(await holders()).toEqual(held(siteId));
    const given = await names();
    expect(given).toHaveLength(before.length + 2);
    for (const hostname of BOTH) {
      expect(await platformApi().site_host(hostname)).toMatchObject({
        ...{ tenantId: owner.tenantId, siteId, tenantStatus: 'active', kind: 'custom' },
        ...{ mainHostname: MAIN, freeHostname: 'one.sites.example.test' },
      });
    }
    expect(await give()).toBe(false);
    expect(await names()).toEqual(given);
  });

  it('takes these two from this site and nothing else; once more changes nothing', async () => {
    await addSite('own.example.test', owner, siteId);
    await addSite(`shop.${MAIN}`, owner, siteId);
    const before = await names();
    await give();
    // Another site, and another company that names this one.
    expect(await give({ site: second, on: false })).toBe(false);
    expect(await give({ t: other.tenantId, on: false })).toBe(false);
    expect(await holders()).toEqual(held(siteId));
    expect(await give({ on: false })).toBe(true);
    expect(await names()).toEqual(before);
    expect(await give({ on: false })).toBe(false);
    expect(await names()).toEqual(before);
  });

  it('completes the pair when the company removed one of the names', async () => {
    for (const hostname of BOTH) {
      await give();
      await platformApi().site_domain_deactivate(owner.tenantId, hostname);
      expect(await give()).toBe(true);
      expect(await holders()).toEqual(held(siteId));
      await platformApi().site_domain_deactivate(owner.tenantId, hostname);
      expect(await give({ on: false })).toBe(true);
      expect(await holders()).toEqual([]);
    }
  });

  it('asks no limit of names', async () => {
    for (const n of [1, 2, 3]) await addSite(`own${n}.example.test`, owner, siteId);
    expect(await give()).toBe(true);
  });

  it('is checked every hour as any own name is', async () => {
    await give();
    const due = await platformApi().site_domain_due(owner.tenantId);
    expect(due.map((d) => [d.hostname, d.status])).toEqual(BOTH.map((name) => [name, 'active']));
  });

  it('takes them whatever became of the right', async () => {
    for (const lose of [
      () => features(owner, { staff: false }),
      () => features(owner, null),
      () => features(other, { staff: true }),
      () => status(owner, 'closed'),
    ]) {
      await give();
      await lose();
      expect(await give({ on: false })).toBe(true);
      expect(await holders()).toEqual([]);
      await status(owner, 'active');
      await features(owner, { staff: true });
      await features(other, null);
    }
  });

  it('without an answer to on or off does nothing', async () => {
    const nothing = null as unknown as boolean;
    await give();
    const before = await names();
    const call = platformApi('admin').site_domain_give_main;
    expect(await call(owner.tenantId, siteId, MAIN, nothing)).toBe(false);
    expect(await names()).toEqual(before);
  });
});

describe('refusals', () => {
  it('NOT_THE_OWNER: a company that is not active or whose overrides do not switch on staff', async () => {
    await refused(() => give({ t: other.tenantId, site: theirs }), 'NOT_THE_OWNER');
    await refused(() => give({ t: newId() }), 'NOT_THE_OWNER', 'no such tenant');
    for (const value of [
      null,
      {},
      { staff: false },
      { staff: 'true' },
      { staff: 1 },
      { Staff: true },
    ]) {
      await features(owner, value);
      await refused(() => give(), 'NOT_THE_OWNER', JSON.stringify(value));
    }
    // A plan does not make an owner.
    await plan(true);
    await refused(() => give(), 'NOT_THE_OWNER', 'by the plan');
    await plan(false);
    await features(owner, { staff: true });
    await status(owner, 'closed');
    await refused(() => give(), 'NOT_THE_OWNER', 'closed');
  });

  it('MORE_THAN_ONE_OWNER: for both of them, until one is left', async () => {
    await features(other, { staff: true });
    await refused(() => give(), 'MORE_THAN_ONE_OWNER');
    await refused(() => give({ t: other.tenantId, site: theirs }), 'MORE_THAN_ONE_OWNER');
    await features(other, {});
    await plan(true);
    await refused(() => give(), 'MORE_THAN_ONE_OWNER', 'by the plan');
    // Neither a company without it nor a closed one stands in the way.
    await features(other, { staff: false });
    expect(await give()).toBe(true);
    await features(other, { staff: true });
    await status(other, 'closed');
    expect(await give()).toBe(false);
  });

  it('SITE_NOT_FOUND: a site the company has no name of', async () => {
    await refused(() => give({ site: newId() }), 'SITE_NOT_FOUND');
    await refused(() => give({ site: theirs }), 'SITE_NOT_FOUND', 'of another company');
  });

  it('INVALID_HOSTNAME: what is no hostname, also with www. before it', async () => {
    const long = `${`${'a'.repeat(60)}.`.repeat(4)}test`;
    expect([long.length < 253, `www.${long}`.length > 250]).toEqual([true, true]);
    for (const domain of [
      null as unknown as string,
      '',
      'localhost',
      'Main.example.test',
      `${MAIN}.`,
      `.${MAIN}`,
      `${MAIN}:443`,
      `*.${MAIN}`,
      `https://${MAIN}`,
      `${MAIN}\n`,
      `${'a'.repeat(61)}.${'b'.repeat(61)}.${'c'.repeat(61)}.${'d'.repeat(61)}.te`,
    ]) {
      const call = platformApi('admin').site_domain_give_main;
      await refused(() => call(owner.tenantId, siteId, domain, true), 'INVALID_HOSTNAME', domain);
      expect(await call(owner.tenantId, siteId, domain, false)).toBe(false);
    }
  });

  it('HOSTNAME_TAKEN: one of the names held by any surface, for anybody, in any state', async () => {
    for (const hostname of BOTH) {
      for (const state of ['pending', 'active'] as const) {
        for (const t of [owner, other]) {
          for (const [surface, text] of Object.entries(HOLD)) {
            await sql(text, [hostname, t.tenantId, state]);
            await refused(() => give(), 'HOSTNAME_TAKEN', `${surface} ${hostname} ${state}`);
            await sql('delete from platform.portal_domains');
            await sql(`delete from platform.tenant_domains where kind = 'custom'`);
          }
        }
      }
      for (const [t, site, kind, state] of [
        [other, theirs, 'custom', 'active'],
        [other, siteId, 'custom', 'active'],
        [owner, second, 'custom', 'active'],
        [owner, second, 'custom', 'pending'],
        [owner, siteId, 'custom', 'pending'],
      ] as const) {
        await addSite(hostname, t, site, kind, state);
        await refused(() => give(), 'HOSTNAME_TAKEN', `website ${hostname} ${state}`);
        await sql('delete from platform.site_domains where hostname = $1', [hostname]);
      }
    }
    expect(await give()).toBe(true);
    await refused(() => give({ site: second }), 'HOSTNAME_TAKEN', 'the other site');
  });

  it('HOSTNAME_TAKEN: a call of another company to the hosting is under way for one of the names', async () => {
    const begin = (t: TestTenant, hostname: string) =>
      platformApi().hosting_call_begin(t.tenantId, hostname, newId(), 600);
    for (const hostname of BOTH) {
      expect(await begin(other, hostname)).toBe(true);
      await refused(() => give(), 'HOSTNAME_TAKEN', hostname);
      expect(await holders()).toEqual([]);
      await sql(
        `update platform.hosting_calls set until = now() - interval '1 second'
          where tenant_id = $1::uuid and hostname = $2`,
        [other.tenantId, hostname],
      );
      expect(await give()).toBe(true);
      expect(await holders()).toEqual(held(siteId));
      await give({ on: false });
    }
    // A call for the owner's own company holds nobody up.
    for (const hostname of BOTH) expect(await begin(owner, hostname)).toBe(true);
    expect(await give()).toBe(true);
    await sql(
      `delete from platform.hosting_calls
        where tenant_id = any($1::uuid[]) and hostname = any($2::text[])`,
      [[owner.tenantId, other.tenantId], [...BOTH]],
    );
  });
});

describe('who may call it', () => {
  it('erp_admin alone: erp_client gets 42501', async () => {
    const args = [owner.tenantId, siteId, MAIN, true];
    const before = await names();
    for (const on of [true, false]) {
      const call = withConn('client', 'platform', (c) => c.query(GIVE, [...args.slice(0, 3), on]));
      await expect(call).rejects.toMatchObject({ code: '42501' });
    }
    await expect(
      platformApi('client').site_domain_give_main(owner.tenantId, siteId, MAIN, true),
    ).rejects.toMatchObject({ code: '42501' });
    expect(await names()).toEqual(before);
    const grants = await sql(
      `select p.prosecdef as definer, pg_get_userbyid(p.proowner)::text as owner,
              replace(array_to_string(p.proconfig, ';'), ' ', '') as config,
              (select string_agg(x.grantee::regrole::text, ',')
                 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                where x.privilege_type = 'EXECUTE' and x.grantee <> p.proowner) as grantees
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'platform_api' and p.proname = 'site_domain_give_main'`,
    );
    expect(grants).toEqual([
      {
        definer: true,
        owner: 'erp_migrator',
        config: 'search_path=pg_catalog,platform,pg_temp',
        grantees: 'erp_admin',
      },
    ]);
  });
});

describe('at the same moment', () => {
  it('two sites: one has both names, the other is refused (20 rounds)', async () => {
    await withConn('admin', 'platform', (c1) =>
      withConn('admin', 'platform', async (c2) => {
        for (let round = 0; round < 20; round += 1) {
          const sites = round % 2 === 0 ? [siteId, second] : [second, siteId];
          const both = await Promise.all(
            [c1, c2].map((c, i) =>
              outcome(c.query(GIVE, [owner.tenantId, sites[i], MAIN, true]).then(() => 'ok')),
            ),
          );
          expect([...both].sort(), `round ${round}`).toEqual(['P0001:HOSTNAME_TAKEN', 'ok']);
          expect(await holders()).toEqual(held(String(sites[both.indexOf('ok')])));
          await sql('delete from platform.site_domains where hostname = any($1::text[])', [
            [...BOTH],
          ]);
        }
      }),
    );
  });

  /** `first` in an open transaction; `then` waits for one of its locks; it commits; what `then` came to. */
  async function after(
    role: 'client' | 'admin' | 'migrator',
    first: (c: SqlRunner) => Promise<unknown>,
    then: () => Promise<unknown>,
  ): Promise<unknown> {
    return withConn(role, 'platform', async (c) => {
      const [me] = await c.query('select pg_backend_pid() as pid');
      await c.query('begin');
      let open = true;
      try {
        await first(c);
        const waits = outcome(then());
        await pollUntil(
          async () =>
            (
              await sql(
                `select 1 from pg_catalog.pg_stat_activity
                  where $1::int = any(pg_catalog.pg_blocking_pids(pid))`,
                [me?.pid],
              )
            ).length > 0,
        );
        await c.query('commit');
        open = false;
        return await waits;
      } finally {
        if (open) await c.query('rollback');
      }
    });
  }

  const ASK = {
    workspace: 'select 1 from platform_api.domain_request($1::uuid, $2)',
    portal: 'select 1 from platform_api.portal_domain_request($1::uuid, $2)',
    website: `select 1 from platform_api.site_domain_request($1::uuid, '${theirs}'::uuid, $2, 'custom')`,
  };
  const pairs = Object.entries(ASK).flatMap(([surface, text]) =>
    BOTH.map((hostname) => [surface, hostname, text] as const),
  );

  it.each(pairs)('a %s that asks for %s: whoever is first has it', async (_surface, name, text) => {
    const args = [other.tenantId, name];
    expect(await after('client', (c) => c.query(text, args), give)).toBe(coded('HOSTNAME_TAKEN'));
    expect(await holders()).toEqual(
      _surface === 'website' ? [expect.objectContaining({ tenant: other.tenantId })] : [],
    );
    for (const table of ['site_domains', 'portal_domains', 'tenant_domains']) {
      await sql(`delete from platform.${table} where hostname = $1`, [name]);
    }
    const asked = () => withConn('client', 'platform', (c) => c.query(text, args));
    expect(
      await after('admin', (c) => c.query(GIVE, [owner.tenantId, siteId, MAIN, true]), asked),
    ).toBe('P0001:HOSTNAME_TAKEN');
    expect(await holders()).toEqual(held(siteId));
  });

  it('staff switched off meanwhile: refused', async () => {
    const off = async (c: SqlRunner) => {
      // As `overrides.setFeature` does it: the tenant's row first.
      await c.query('select 1 from platform.tenants where id = $1::uuid for no key update', [
        owner.tenantId,
      ]);
      await c.query(
        `update platform.tenant_overrides
            set features = features || jsonb_build_object('staff', false) where tenant_id = $1::uuid`,
        [owner.tenantId],
      );
    };
    const before = await names();
    expect(await after('admin', off, give)).toBe(coded('NOT_THE_OWNER'));
    expect(await names()).toEqual(before);
  });

  it('the company closed meanwhile: refused', async () => {
    const close = (c: SqlRunner) =>
      c.query(`update platform.tenants set status = 'closed' where id = $1::uuid`, [
        owner.tenantId,
      ]);
    expect(await after('admin', close, give)).toBe(coded('NOT_THE_OWNER'));
    expect(await holders()).toEqual([]);
  });
});
