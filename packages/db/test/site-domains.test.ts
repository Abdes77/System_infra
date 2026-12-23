// The names of the tenants' websites and the one switch of every website in SQL (migrations 4500 and
// 4501, docs/design/part-45.md section 4; autobuild/SPEC.md Q45.101; step TWS1S01). Each result and
// error of the eight functions; a hostname is a workspace, a portal or a website, never two of them,
// also when requests for it run at the same time and also for a tenant that is just being made;
// tenant A's id with tenant B's name changes nothing of B.
// Every function is called as erp_client; fixtures are written as erp_migrator, on this file's own
// tenants only. The switch belongs to every tenant, so it is changed in rolled-back transactions only.
import { beforeAll, describe, expect, it } from 'vitest';
import type { SiteDomain, TestTenant } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { hostChanges, PlatformApiError, platformApi } from '../src/index.ts';
import { configuredDomains } from '../src/resolve-tenant.ts';
import { createTestTenant, pollUntil, withConn } from '../src/testing.ts';

type Row = Record<string, unknown>;
type Kind = SiteDomain['kind'];

const run = newId().replaceAll('-', '').slice(-10);
/** A name of this file: under a parent no tenant's workspace address has. */
const name = (label: string): string => `${label}.sd${run}.example.test`;
const asMigrator = (text: string, params: unknown[] = []): Promise<Row[]> =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const asClient = (text: string, params: unknown[] = []): Promise<Row[]> =>
  withConn('client', 'platform', (c) => c.query(text, params));
const api = platformApi('client');

/** The SQLSTATE and message a call is refused with, or `ok`. */
const refusal = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'ok',
    (e: { code?: string; message?: string }) => `${e.code}:${e.message}`,
  );
/** How `platformApi` refuses with one of the contract's codes. */
const coded = (code: string): string => `${code}:${code}`;

interface SiteFixture {
  siteId?: string;
  kind?: Kind;
  status?: 'pending' | 'active';
  requested?: string;
  verified?: string;
  checked?: string;
  failing?: string;
}
async function addSite(hostname: string, tenantId: string, opts: SiteFixture = {}): Promise<void> {
  const status = opts.status ?? 'active';
  await asMigrator(
    `insert into platform.site_domains
       (hostname, tenant_id, site_id, kind, status, verified_at, requested_at, checked_at, failing_since)
     values ($1, $2::uuid, $3::uuid, $4, $5, now() - $6::interval, now() - $7::interval,
             now() - $8::interval, now() - $9::interval)`,
    [
      hostname,
      tenantId,
      opts.siteId ?? newId(),
      opts.kind ?? 'custom',
      status,
      status === 'active' ? (opts.verified ?? '0 seconds') : null,
      opts.requested ?? '0 seconds',
      opts.checked ?? null,
      opts.failing ?? null,
    ],
  );
}
const addPortal = (hostname: string, tenantId: string, status = 'active'): Promise<Row[]> =>
  asMigrator(
    `insert into platform.portal_domains (hostname, tenant_id, status) values ($1, $2::uuid, $3)`,
    [hostname, tenantId, status],
  );
const addWorkspace = (hostname: string, tenantId: string, status = 'active'): Promise<Row[]> =>
  asMigrator(
    `insert into platform.tenant_domains (hostname, tenant_id, kind, status)
     values ($1, $2::uuid, 'custom', $3)`,
    [hostname, tenantId, status],
  );

const siteRow = async (hostname: string): Promise<Row | undefined> =>
  (
    await asMigrator(
      `select tenant_id::text as tenant, site_id::text as site, kind, status, verified_at,
              checked_at, failing_since
         from platform.site_domains where hostname = $1`,
      [hostname],
    )
  )[0];

/** The surfaces that hold the name, each once for every row. */
const holders = async (hostname: string): Promise<string[]> =>
  (
    await asMigrator(
      `select 'workspace' as s from platform.tenant_domains where hostname = $1
       union all select 'portal' from platform.portal_domains where hostname = $1
       union all select 'website' from platform.site_domains where hostname = $1`,
      [hostname],
    )
  ).map((r) => String(r.s));

/** Every row of the tenant in the three domain tables, as text. */
const rowsOf = async (tenantId: string): Promise<string[]> =>
  (
    await asMigrator(
      `select 'workspace:' || x::text as r from platform.tenant_domains x where x.tenant_id = $1::uuid
       union all
       select 'portal:' || x::text from platform.portal_domains x where x.tenant_id = $1::uuid
       union all
       select 'website:' || x::text from platform.site_domains x where x.tenant_id = $1::uuid
       order by 1`,
      [tenantId],
    )
  ).map((r) => String(r.r));

const timeOf = (value: unknown): number => (value instanceof Date ? value.getTime() : Number.NaN);
const isNow = (value: unknown): boolean => Math.abs(Date.now() - timeOf(value)) < 60_000;

let a: TestTenant;
let b: TestTenant;
let planKey: string;
beforeAll(async () => {
  [a, b] = await Promise.all([createTestTenant(), createTestTenant()]);
  const [row] = await asMigrator('select plan_key from platform.tenants where id = $1::uuid', [
    a.tenantId,
  ]);
  planKey = String(row?.plan_key);
});

/** A paid signup of its own, ready for `provision_tenant` under `parent`. */
async function paidSignup(parent: string): Promise<{ id: string; hostname: string }> {
  const id = newId();
  const subdomain = `s${id.replaceAll('-', '').slice(-14)}`;
  await api.signup_create({
    id,
    email: `founder.${subdomain}@example.test`,
    userId: null,
    companyName: 'Björk Trading',
    subdomain,
    planKey,
    seats: 1,
  } as Parameters<typeof api.signup_create>[0]);
  await api.signup_mark_paid(id);
  return { id, hostname: `${subdomain}.${parent}` };
}

describe('platform.site_domains and platform.site_switch', () => {
  it('erp_client holds no privilege on either table (42501)', async () => {
    for (const text of [
      'select * from platform.site_domains',
      `insert into platform.site_domains (hostname, tenant_id, site_id, kind, status)
       values ('x.example.test', gen_random_uuid(), gen_random_uuid(), 'custom', 'pending')`,
      `update platform.site_domains set status = 'active' where hostname = 'x.example.test'`,
      `delete from platform.site_domains where hostname = 'x.example.test'`,
      'select * from platform.site_switch',
      'update platform.site_switch set "on" = false where false',
      'delete from platform.site_switch where false',
    ]) {
      expect(await refusal(asClient(text)), text).toMatch(/^42501:/);
    }
  });

  it('keeps hostnames in lower case, two kinds, two states, and one subdomain for each site', async () => {
    const insert = (hostname: string, kind: string, status: string, siteId = newId()) =>
      refusal(
        asMigrator(
          `insert into platform.site_domains (hostname, tenant_id, site_id, kind, status)
           values ($1, $2::uuid, $3::uuid, $4, $5)`,
          [hostname, a.tenantId, siteId, kind, status],
        ),
      );
    expect(await insert(`Shop.sd${run}.example.test`, 'custom', 'pending')).toMatch(/^23514:/);
    expect(await insert(name('badkind'), 'portal', 'pending')).toMatch(/^23514:/);
    expect(await insert(name('badstatus'), 'custom', 'failed')).toMatch(/^23514:/);
    const siteId = newId();
    expect(await insert(name('one-free'), 'subdomain', 'active', siteId)).toBe('ok');
    expect(await insert(name('two-free'), 'subdomain', 'active', siteId)).toMatch(/^23505:/);
    expect(await insert(name('own-1'), 'custom', 'active', siteId)).toBe('ok');
    expect(await insert(name('own-2'), 'custom', 'active', siteId)).toBe('ok');
  });
});

describe('site_domain_list', () => {
  it('answers every name of the tenant’s sites with its clocks, oldest first, and no other tenant’s', async () => {
    const t = await createTestTenant();
    const [one, two] = [newId(), newId()];
    await addSite(name('list-new'), t.tenantId, { siteId: two, status: 'pending' });
    await addSite(name('list-old'), t.tenantId, {
      siteId: one,
      kind: 'subdomain',
      requested: '2 days',
    });
    await addSite(name('list-mid'), t.tenantId, {
      siteId: one,
      requested: '1 day',
      checked: '1 hour',
      failing: '3 hours',
    });
    await addSite(name('list-b'), b.tenantId);
    const list = await api.site_domain_list(t.tenantId);
    expect(list.map((d) => [d.hostname, d.siteId, d.kind, d.status])).toEqual([
      [name('list-old'), one, 'subdomain', 'active'],
      [name('list-mid'), one, 'custom', 'active'],
      [name('list-new'), two, 'custom', 'pending'],
    ]);
    expect(list[1]).toEqual({
      hostname: name('list-mid'),
      siteId: one,
      kind: 'custom',
      status: 'active',
      requestedAt: expect.any(Date),
      verifiedAt: expect.any(Date),
      checkedAt: expect.any(Date),
      failingSince: expect.any(Date),
    });
    expect(list[2]).toMatchObject({ verifiedAt: null, checkedAt: null, failingSince: null });
    expect(await api.site_domain_list(newId())).toEqual([]);
  });
});

describe('site_domain_request', () => {
  it('custom: adds a pending name and answers the tenant’s names, oldest first', async () => {
    const t = await createTestTenant();
    const siteId = newId();
    await addSite(name('req-older'), t.tenantId, { requested: '2 days' });
    const list = await api.site_domain_request(t.tenantId, siteId, name('req-newer'), 'custom');
    expect(list.map((d) => d.hostname)).toEqual([name('req-older'), name('req-newer')]);
    expect(list[1]).toMatchObject({
      siteId,
      kind: 'custom',
      status: 'pending',
      verifiedAt: null,
      checkedAt: null,
      failingSince: null,
    });
    expect(isNow(list[1]?.requestedAt)).toBe(true);
    expect(await api.site_domain_list(t.tenantId)).toEqual(list);
    expect((await siteRow(name('req-newer')))?.tenant).toBe(t.tenantId);
  });

  it('subdomain: active at once with verified_at now', async () => {
    const t = await createTestTenant();
    const siteId = newId();
    const list = await api.site_domain_request(t.tenantId, siteId, name('free'), 'subdomain');
    expect(list).toEqual([
      expect.objectContaining({ siteId, kind: 'subdomain', status: 'active', checkedAt: null }),
    ]);
    expect(isNow(list[0]?.verifiedAt)).toBe(true);
  });

  it('refuses an invalid hostname, null among them', async () => {
    for (const bad of [
      '',
      'nodot',
      'UPPER.example.test',
      'a_b.example.test',
      'x?team=y.example.test',
      '-a.example.test',
      'a..example.test',
      'example.test.',
      `${'a'.repeat(64)}.example.test`,
      `${'a.'.repeat(126)}test`,
      null as unknown as string,
    ]) {
      for (const kind of ['custom', 'subdomain'] as const) {
        expect(await refusal(api.site_domain_request(a.tenantId, newId(), bad, kind)), bad).toBe(
          coded('INVALID_HOSTNAME'),
        );
      }
    }
    const error = await api
      .site_domain_request(a.tenantId, newId(), 'nodot', 'custom')
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PlatformApiError);
  });

  it('refuses an unknown or closed tenant before it looks at the name', async () => {
    const closed = await createTestTenant({ status: 'closed' });
    for (const tenantId of [newId(), closed.tenantId]) {
      for (const hostname of [name('nobody'), 'nodot', b.host]) {
        for (const kind of ['custom', 'subdomain'] as const) {
          expect(await refusal(api.site_domain_request(tenantId, newId(), hostname, kind))).toBe(
            coded('TENANT_NOT_FOUND'),
          );
        }
      }
    }
    expect(await holders(name('nobody'))).toEqual([]);
  });

  it('an unknown kind and a missing site id are refused by the table and store nothing', async () => {
    const call = 'select * from platform_api.site_domain_request($1::uuid, $2::uuid, $3, $4)';
    const hostname = name('odd');
    expect(await refusal(asClient(call, [a.tenantId, newId(), hostname, 'portal']))).toMatch(
      /^23514:/,
    );
    expect(await refusal(asClient(call, [a.tenantId, newId(), hostname, null]))).toMatch(/^23502:/);
    expect(await refusal(asClient(call, [a.tenantId, null, hostname, 'custom']))).toMatch(
      /^23502:/,
    );
    expect(await holders(hostname)).toEqual([]);
  });

  it('custom: refuses a name at or under the parent domain of any tenant’s workspace address', async () => {
    const appDomain = configuredDomains().app || 'erp.test';
    const tenantDomain = `sw${run}.example.test`;
    const [p, q] = await Promise.all([createTestTenant(), createTestTenant()]);
    for (const [t, domain] of [
      [p, appDomain],
      [q, tenantDomain],
    ] as const) {
      await asMigrator(
        `update platform.tenant_domains set hostname = $2
          where tenant_id = $1::uuid and kind = 'subdomain'`,
        [t.tenantId, `${t.subdomain}.${domain}`],
      );
    }
    for (const t of [p, q]) {
      for (const domain of [appDomain, tenantDomain]) {
        for (const hostname of [domain, `shop.${domain}`, `a.b.${domain}`]) {
          expect(
            await refusal(api.site_domain_request(t.tenantId, newId(), hostname, 'custom')),
            hostname,
          ).toBe(coded('RESERVED_HOSTNAME'));
        }
      }
      expect(await api.site_domain_list(t.tenantId)).toEqual([]);
    }
    // A name that only ends like a parent, without the dot, is not under it.
    const lookAlike = `shop${tenantDomain}`;
    expect(await api.site_domain_request(q.tenantId, newId(), lookAlike, 'custom')).toEqual([
      expect.objectContaining({ hostname: lookAlike }),
    ]);
    // The free address of a site may lie under one: `<name>.sites.localhost` on a local stack.
    const free = `acme${run}.sites.${tenantDomain}`;
    expect(await api.site_domain_request(p.tenantId, newId(), free, 'subdomain')).toEqual([
      expect.objectContaining({ hostname: free, status: 'active' }),
    ]);
  });

  it('subdomain: refuses a reserved or look-alike first label, which an own domain may have', async () => {
    for (const label of ['www', 'admin', 'portal', 'l0gin', 'acme-support', 'ad-min']) {
      expect(
        await refusal(api.site_domain_request(a.tenantId, newId(), name(label), 'subdomain')),
        label,
      ).toBe(coded('RESERVED_HOSTNAME'));
      expect(await holders(name(label))).toEqual([]);
    }
    const t = await createTestTenant();
    expect(await api.site_domain_request(t.tenantId, newId(), name('www'), 'custom')).toEqual([
      expect.objectContaining({ hostname: name('www'), status: 'pending' }),
    ]);
  });

  it('refuses the fourth custom name and the second subdomain of one site: TOO_MANY_DOMAINS', async () => {
    const t = await createTestTenant();
    const [one, two] = [newId(), newId()];
    const ask = (siteId: string, label: string, kind: Kind) =>
      refusal(api.site_domain_request(t.tenantId, siteId, name(label), kind));
    for (const label of ['many-1', 'many-2', 'many-3']) {
      expect(await ask(one, label, 'custom')).toBe('ok');
    }
    expect(await ask(one, 'many-4', 'custom')).toBe(coded('TOO_MANY_DOMAINS'));
    // Each kind counts on its own, and so does each site.
    expect(await ask(one, 'many-free', 'subdomain')).toBe('ok');
    expect(await ask(one, 'many-free-2', 'subdomain')).toBe(coded('TOO_MANY_DOMAINS'));
    expect(await ask(two, 'many-5', 'custom')).toBe('ok');
    expect(await ask(two, 'many-free-3', 'subdomain')).toBe('ok');
    expect(await api.site_domain_list(t.tenantId)).toHaveLength(6);
    expect(await holders(name('many-4'))).toEqual([]);
    expect(await holders(name('many-free-2'))).toEqual([]);
    // A name taken comes before a name reserved, and both before the limit.
    expect(await ask(one, 'many-5', 'custom')).toBe(coded('HOSTNAME_TAKEN'));
    expect(await ask(one, 'admin', 'subdomain')).toBe(coded('RESERVED_HOSTNAME'));
    // A name let go makes room again.
    await api.site_domain_deactivate(t.tenantId, name('many-2'));
    expect(await ask(one, 'many-4', 'custom')).toBe('ok');
  });

  it('the limits hold for requests of one site at the same time', async () => {
    const t = await createTestTenant();
    const siteId = newId();
    const at = async (kind: Kind, n: number) =>
      (
        await Promise.all(
          Array.from({ length: n }, (_, i) =>
            withConn('client', 'platform', (c) =>
              refusal(
                c.query(
                  'select 1 from platform_api.site_domain_request($1::uuid, $2::uuid, $3, $4)',
                  [t.tenantId, siteId, name(`crowd-${kind}-${i}`), kind],
                ),
              ),
            ),
          ),
        )
      ).sort();
    const tooMany = 'P0001:TOO_MANY_DOMAINS';
    expect(await at('custom', 6)).toEqual([tooMany, tooMany, tooMany, 'ok', 'ok', 'ok']);
    expect(await at('subdomain', 4)).toEqual([tooMany, tooMany, tooMany, 'ok']);
  });
});

describe('site_domain_activate', () => {
  it('turns a pending name active with verified_at now; an active one stays as it is', async () => {
    const t = await createTestTenant();
    await addSite(name('act-active'), t.tenantId, { requested: '1 day', verified: '1 day' });
    await addSite(name('act-pending'), t.tenantId, { status: 'pending' });
    const was = await siteRow(name('act-active'));
    const list = await api.site_domain_activate(t.tenantId, name('act-pending'));
    expect(list.map((d) => [d.hostname, d.status])).toEqual([
      [name('act-active'), 'active'],
      [name('act-pending'), 'active'],
    ]);
    expect(isNow(list[1]?.verifiedAt)).toBe(true);
    await api.site_domain_activate(t.tenantId, name('act-active'));
    expect(await siteRow(name('act-active'))).toEqual(was);
  });
});

describe('site_domain_check_record', () => {
  it('a failure sets failing_since once, a later failure keeps it, a success clears it', async () => {
    const hostname = name('check');
    await addSite(hostname, a.tenantId);
    expect(isNow(await api.site_domain_check_record(a.tenantId, hostname, false))).toBe(true);
    expect(isNow((await siteRow(hostname))?.checked_at)).toBe(true);
    await asMigrator(
      `update platform.site_domains set failing_since = failing_since - interval '5 hours',
              checked_at = checked_at - interval '2 hours' where hostname = $1`,
      [hostname],
    );
    const moved = await siteRow(hostname);
    expect(await api.site_domain_check_record(a.tenantId, hostname, false)).toEqual(
      moved?.failing_since,
    );
    expect(isNow((await siteRow(hostname))?.checked_at)).toBe(true);
    expect(await api.site_domain_check_record(a.tenantId, hostname, true)).toBeNull();
    expect((await siteRow(hostname))?.failing_since).toBeNull();
  });
});

describe('site_domain_deactivate', () => {
  it('deletes the name, which is then free for every surface', async () => {
    const hostname = name('gone');
    const next = await createTestTenant();
    await addSite(hostname, a.tenantId);
    expect(await api.site_domain_deactivate(a.tenantId, hostname)).toBeUndefined();
    expect(await holders(hostname)).toEqual([]);
    expect(await api.site_host(hostname)).toBeNull();
    await api.portal_domain_request(next.tenantId, hostname);
    expect(await holders(hostname)).toEqual(['portal']);
  });
});

describe('site_domain_due', () => {
  it('pending names, and active ones checked 60 minutes ago or more, never, or failing 48 hours; oldest first; never a subdomain; only the tenant’s', async () => {
    const [t, other] = await Promise.all([createTestTenant(), createTestTenant()]);
    const add = (label: string, opts: SiteFixture) => addSite(name(label), t.tenantId, opts);
    await add('due-pending-new', { status: 'pending', requested: '1 hour' });
    await add('due-pending-old', { status: 'pending', requested: '8 days' });
    await add('due-never', { requested: '2 days' });
    await add('due-recent', { requested: '3 days', checked: '10 minutes' });
    await add('due-hour', { requested: '4 days', checked: '61 minutes' });
    await add('due-failing', { requested: '5 days', checked: '5 minutes', failing: '49 hours' });
    await add('due-free', { kind: 'subdomain', requested: '9 days' });
    await addSite(name('due-other'), other.tenantId, { status: 'pending', requested: '9 days' });
    const due = await api.site_domain_due(t.tenantId);
    expect(due.map((d) => d.hostname)).toEqual(
      ['due-pending-old', 'due-failing', 'due-hour', 'due-never', 'due-pending-new'].map(name),
    );
    expect(due[0]).toEqual({
      hostname: name('due-pending-old'),
      status: 'pending',
      requestedAt: expect.any(Date),
      checkedAt: null,
      failingSince: null,
    });
    expect(due[1]?.failingSince).toBeInstanceOf(Date);
    expect((await api.site_domain_due(other.tenantId)).map((d) => d.hostname)).toEqual([
      name('due-other'),
    ]);
    expect(await api.site_domain_due(newId())).toEqual([]);
  });
});

describe('site_host', () => {
  it('answers the site, the kind of the name asked, the main and the free address', async () => {
    const t = await createTestTenant();
    const siteId = newId();
    const [free, first, second] = [name('host-free'), name('host-first'), name('host-second')];
    const pending = name('host-pending');
    await addSite(free, t.tenantId, { siteId, kind: 'subdomain', verified: '9 days' });
    const answer = { tenantId: t.tenantId, siteId, tenantStatus: 'active' };
    // Without an active own domain the name asked is the main one; a pending one counts for nothing.
    await addSite(pending, t.tenantId, { siteId, status: 'pending', requested: '9 days' });
    expect(await api.site_host(free)).toEqual({
      ...answer,
      kind: 'subdomain',
      mainHostname: free,
      freeHostname: free,
    });
    // The own domain verified first is the main one, whichever was asked for first.
    await addSite(second, t.tenantId, { siteId, requested: '5 days', verified: '1 day' });
    await addSite(first, t.tenantId, { siteId, requested: '2 days', verified: '2 days' });
    const main = { mainHostname: first, freeHostname: free };
    expect(await api.site_host(free)).toEqual({ ...answer, kind: 'subdomain', ...main });
    expect(await api.site_host(first)).toEqual({ ...answer, kind: 'custom', ...main });
    expect(await api.site_host(second)).toEqual({ ...answer, kind: 'custom', ...main });
    expect(await api.site_host(pending)).toBeNull();
  });

  it('names nothing of another site or of another tenant that used the same site id', async () => {
    const siteId = newId();
    const [mine, sibling, foreign] = [name('ho-mine'), name('ho-sibling'), name('ho-foreign')];
    await addSite(mine, a.tenantId, { siteId });
    await addSite(sibling, a.tenantId, { kind: 'subdomain', verified: '9 days' });
    await addSite(foreign, b.tenantId, { siteId, verified: '9 days' });
    await addSite(name('ho-foreign-free'), b.tenantId, { siteId, kind: 'subdomain' });
    expect(await api.site_host(mine)).toEqual({
      tenantId: a.tenantId,
      siteId,
      tenantStatus: 'active',
      kind: 'custom',
      mainHostname: mine,
      freeHostname: null,
    });
  });

  it('answers nothing for an unknown, a workspace’s and a portal’s name, and a site’s name leads to neither', async () => {
    const [portal, site] = [name('ho-portal'), name('ho-site')];
    await addPortal(portal, a.tenantId);
    await addSite(site, a.tenantId);
    for (const hostname of [name('ho-unknown'), portal, a.host, site.toUpperCase()]) {
      expect(await api.site_host(hostname), hostname).toBeNull();
    }
    expect(await api.resolve_host(site)).toBeNull();
    expect(await api.portal_domain_resolve(site)).toBeNull();
  });

  it('answers a closed tenant as closed', async () => {
    const closed = await createTestTenant({ status: 'closed' });
    await addSite(name('ho-closed'), closed.tenantId);
    expect(await api.site_host(name('ho-closed'))).toMatchObject({
      tenantId: closed.tenantId,
      tenantStatus: 'closed',
    });
  });
});

describe('site_switch', () => {
  it('is on from the start; staff change it with their table rights; without its row it is off', async () => {
    await pollUntil(async () => (await api.site_switch()).on);
    expect(await api.site_switch()).toEqual({ on: true, changedAt: expect.any(Date) });
    await withConn('admin', 'platform', async (c) => {
      const read = () => c.query('select * from platform_api.site_switch()');
      await c.query('begin');
      try {
        const staffId = newId();
        await c.query(
          'update platform.site_switch set "on" = false, changed_at = now(), changed_by = $1::uuid',
          [staffId],
        );
        const [off] = await read();
        expect([off?.is_on, isNow(off?.changed_at)]).toEqual([false, true]);
        await c.query('update platform.site_switch set "on" = true');
        expect((await read())[0]?.is_on).toBe(true);
        await c.query('delete from platform.site_switch');
        const none = await read();
        expect(none).toEqual([{ is_on: false, changed_at: new Date(0) }]);
      } finally {
        await c.query('rollback');
      }
    });
  });

  it('holds one row only', async () => {
    const insert = (id: number) =>
      refusal(asMigrator('insert into platform.site_switch (id, "on") values ($1, true)', [id]));
    expect(await insert(1)).toMatch(/^23505:/);
    expect(await insert(2)).toMatch(/^23514:/);
  });
});

describe('tenant A’s id with tenant B’s names', () => {
  it('changes nothing of B in any function, and answers nothing of B', async () => {
    const siteOfB = newId();
    const names = [name('of-b-active'), name('of-b-pending'), name('of-b-free')] as const;
    await addSite(names[0], b.tenantId, {
      siteId: siteOfB,
      checked: '3 hours',
      failing: '3 hours',
    });
    await addSite(names[1], b.tenantId, { siteId: siteOfB, status: 'pending' });
    await addSite(names[2], b.tenantId, { siteId: siteOfB, kind: 'subdomain' });
    const before = await rowsOf(b.tenantId);
    const ofA = await rowsOf(a.tenantId);
    for (const hostname of [...names, b.host]) {
      for (const kind of ['custom', 'subdomain'] as const) {
        expect(await refusal(api.site_domain_request(a.tenantId, siteOfB, hostname, kind))).toBe(
          coded('HOSTNAME_TAKEN'),
        );
      }
      for (const call of [
        () => api.site_domain_activate(a.tenantId, hostname),
        () => api.site_domain_check_record(a.tenantId, hostname, true),
        () => api.site_domain_check_record(a.tenantId, hostname, false),
        () => api.site_domain_deactivate(a.tenantId, hostname),
      ]) {
        expect(await refusal(call()), hostname).toBe(coded('DOMAIN_NOT_FOUND'));
      }
    }
    const seen = [
      ...(await api.site_domain_list(a.tenantId)),
      ...(await api.site_domain_due(a.tenantId)),
    ].map((d) => d.hostname);
    for (const hostname of names) expect(seen).not.toContain(hostname);
    expect(await rowsOf(b.tenantId)).toEqual(before);
    expect(await rowsOf(a.tenantId)).toEqual(ofA);
  });

  it('a workspace’s, a portal’s and an unknown name, null, and a null outcome are DOMAIN_NOT_FOUND', async () => {
    const [custom, portal] = [name('nf-custom'), name('nf-portal')];
    await addWorkspace(custom, a.tenantId, 'pending');
    await addPortal(portal, a.tenantId, 'pending');
    await addSite(name('nf-own'), a.tenantId, { status: 'pending' });
    const before = await rowsOf(a.tenantId);
    for (const hostname of [
      custom,
      portal,
      a.host,
      name('nf-unknown'),
      null as unknown as string,
    ]) {
      for (const call of [
        () => api.site_domain_activate(a.tenantId, hostname),
        () => api.site_domain_check_record(a.tenantId, hostname, true),
        () => api.site_domain_deactivate(a.tenantId, hostname),
      ]) {
        expect(await refusal(call()), String(hostname)).toBe(coded('DOMAIN_NOT_FOUND'));
      }
    }
    expect(
      await refusal(
        api.site_domain_check_record(a.tenantId, name('nf-own'), null as unknown as boolean),
      ),
    ).toBe(coded('DOMAIN_NOT_FOUND'));
    expect(await rowsOf(a.tenantId)).toEqual(before);
  });

  it('a site id of B sent by A takes nothing from B’s site', async () => {
    const [mine, theirs] = await Promise.all([createTestTenant(), createTestTenant()]);
    const siteOfB = newId();
    const ask = (t: TestTenant, label: string, kind: Kind) =>
      refusal(api.site_domain_request(t.tenantId, siteOfB, name(label), kind));
    for (const t of [mine, theirs]) {
      const who = t === mine ? 'a' : 'b';
      expect(await ask(t, `sid-${who}-free`, 'subdomain')).toBe('ok');
      for (const n of [1, 2, 3]) expect(await ask(t, `sid-${who}-${n}`, 'custom')).toBe('ok');
    }
  });
});

describe('one name, one surface', () => {
  const surfaces = {
    workspace: {
      hold: addWorkspace,
      ask: (tenantId: string, hostname: string) => api.domain_request(tenantId, hostname),
    },
    portal: {
      hold: addPortal,
      ask: (tenantId: string, hostname: string) => api.portal_domain_request(tenantId, hostname),
    },
    website: {
      hold: (hostname: string, tenantId: string, status = 'active') =>
        addSite(hostname, tenantId, { status: status as 'pending' | 'active' }),
      ask: (tenantId: string, hostname: string) =>
        api.site_domain_request(tenantId, newId(), hostname, 'custom'),
    },
  };
  type Surface = keyof typeof surfaces;
  const all = Object.keys(surfaces) as Surface[];
  const pairs = all.flatMap((held) => all.map((asked) => [held, asked] as const));

  it.each(pairs)('held as a %s, refused as a %s: HOSTNAME_TAKEN', async (held, asked) => {
    const [holder, other] = await Promise.all([createTestTenant(), createTestTenant()]);
    for (const status of ['pending', 'active']) {
      const hostname = name(`pair-${held}-${asked}-${status}`);
      await surfaces[held].hold(hostname, holder.tenantId, status);
      for (const t of [holder, other]) {
        expect(await refusal(surfaces[asked].ask(t.tenantId, hostname))).toBe(
          coded('HOSTNAME_TAKEN'),
        );
      }
      expect(await holders(hostname)).toEqual([held]);
    }
    // Control: a free name is taken on that surface.
    const free = name(`pair-${held}-${asked}-none`);
    expect(await refusal(surfaces[asked].ask(other.tenantId, free))).toBe('ok');
    expect(await holders(free)).toEqual([asked]);
  });

  it('a workspace’s own address and a name another site has are taken for a subdomain too', async () => {
    const [custom, free] = [name('sub-custom'), name('sub-free')];
    await addSite(custom, a.tenantId, { status: 'pending' });
    await addSite(free, b.tenantId, { kind: 'subdomain' });
    for (const hostname of [custom, free, a.host, b.host]) {
      expect(
        await refusal(api.site_domain_request(a.tenantId, newId(), hostname, 'subdomain')),
      ).toBe(coded('HOSTNAME_TAKEN'));
    }
  });

  it('provision_tenant refuses a website’s name, pending or active: SUBDOMAIN_TAKEN, and nothing is made', async () => {
    for (const [status, kind] of [
      ['pending', 'custom'],
      ['active', 'custom'],
      ['active', 'subdomain'],
    ] as const) {
      const signup = await paidSignup(`sp${run}.example.test`);
      await addSite(signup.hostname, a.tenantId, { status, kind });
      const tenantId = newId();
      expect(
        await refusal(api.provision_tenant(signup.id, tenantId, newId(), signup.hostname)),
      ).toBe(coded('SUBDOMAIN_TAKEN'));
      expect(await holders(signup.hostname)).toEqual(['website']);
      expect(
        await asMigrator('select 1 from platform.tenants where id = $1::uuid', [tenantId]),
      ).toEqual([]);
      expect((await api.signup_get(signup.id))?.status).toBe('paid');
      // Let go, the name is the workspace's.
      await api.site_domain_deactivate(a.tenantId, signup.hostname);
      expect(await api.provision_tenant(signup.id, tenantId, newId(), signup.hostname)).toBe(
        tenantId,
      );
      expect(await holders(signup.hostname)).toEqual(['workspace']);
    }
  });

  const TEXT = {
    workspace: 'select 1 from platform_api.domain_request($1::uuid, $2::text)',
    portal: 'select 1 from platform_api.portal_domain_request($1::uuid, $2::text)',
    website: `select 1 from platform_api.site_domain_request($1::uuid, $3::uuid, $2::text, 'custom')`,
  } as const;

  it('20 rounds of three requests for one name at once, one on each surface: exactly one row', async () => {
    const tenants = await Promise.all([createTestTenant(), createTestTenant(), createTestTenant()]);
    await withConn('client', 'platform', (c1) =>
      withConn('client', 'platform', (c2) =>
        withConn('client', 'platform', async (c3) => {
          const conns = [c1, c2, c3];
          for (let round = 0; round < 20; round++) {
            const hostname = name(`crowd-${round}`);
            // Each surface goes first in turn, on a connection and for a tenant of its own.
            const order = all.map((_, i) => all[(i + round) % 3] as Surface);
            const outcomes = await Promise.all(
              order.map((surface, i) => {
                const values = [(tenants[i] as TestTenant).tenantId, hostname];
                if (surface === 'website') values.push(newId());
                return refusal((conns[i] as typeof c1).query(TEXT[surface], values));
              }),
            );
            expect(outcomes.slice().sort(), `round ${round}`).toEqual([
              'P0001:HOSTNAME_TAKEN',
              'P0001:HOSTNAME_TAKEN',
              'ok',
            ]);
            expect(await holders(hostname)).toEqual([order[outcomes.indexOf('ok')]]);
            // Let go, so no tenant reaches the limit of a surface.
            await asMigrator(
              `with w as (delete from platform.tenant_domains where hostname = $1),
                    p as (delete from platform.portal_domains where hostname = $1)
               delete from platform.site_domains where hostname = $1`,
              [hostname],
            );
          }
        }),
      ),
    );
  });

  /**
   * Connection 1 runs `first` in an open transaction; connection 2 runs `second` and waits for a
   * lock of connection 1; connection 1 commits; connection 2's outcome.
   */
  async function after(
    first: [text: string, params: unknown[]],
    second: () => Promise<unknown>,
    role: 'client' | 'migrator' = 'client',
  ): Promise<string> {
    return withConn(role, 'platform', async (c1) => {
      const [me] = await c1.query('select pg_backend_pid() as pid');
      await c1.query('begin');
      let open = true;
      try {
        await c1.query(...first);
        const outcome = refusal(second());
        await pollUntil(
          async () =>
            (
              await asMigrator(
                `select 1 from pg_catalog.pg_stat_activity
                  where $1::int = any(pg_catalog.pg_blocking_pids(pid))`,
                [me?.pid],
              )
            ).length > 0,
        );
        await c1.query('commit');
        open = false;
        return await outcome;
      } finally {
        if (open) await c1.query('rollback');
      }
    });
  }

  it.each(pairs.filter((p) => p.includes('website')))(
    'a %s requested in an open transaction: the request as a %s waits, then gets HOSTNAME_TAKEN',
    async (held, asked) => {
      const [first, second] = await Promise.all([createTestTenant(), createTestTenant()]);
      const hostname = name(`wait-${held}-${asked}`);
      const params = [first.tenantId, hostname, ...(held === 'website' ? [newId()] : [])];
      expect(
        await after([TEXT[held], params], () => surfaces[asked].ask(second.tenantId, hostname)),
      ).toBe(coded('HOSTNAME_TAKEN'));
      expect(await holders(hostname)).toEqual([held]);
    },
  );

  it('a workspace being made and a website’s request for its name wait for each other, both ways', async () => {
    const provision = 'select platform_api.provision_tenant($1::uuid, $2::uuid, $3::uuid, $4)';
    const parent = `sr${run}.example.test`;
    const t = await createTestTenant();
    const lost = await paidSignup(parent);
    expect(
      await after([TEXT.website, [t.tenantId, lost.hostname, newId()]], () =>
        api.provision_tenant(lost.id, newId(), newId(), lost.hostname),
      ),
    ).toBe(coded('SUBDOMAIN_TAKEN'));
    expect(await holders(lost.hostname)).toEqual(['website']);
    const won = await paidSignup(parent);
    expect(
      await after([provision, [won.id, newId(), newId(), won.hostname]], () =>
        api.site_domain_request(t.tenantId, newId(), won.hostname, 'subdomain'),
      ),
    ).toBe(coded('HOSTNAME_TAKEN'));
    expect(await holders(won.hostname)).toEqual(['workspace']);
  });

  it('a name let go and taken by another tenant in between is not activated for the first', async () => {
    const [first, second] = await Promise.all([createTestTenant(), createTestTenant()]);
    const hostname = name('between');
    await api.site_domain_request(first.tenantId, newId(), hostname, 'custom');
    // The activation waits for the deletion and then finds no row.
    expect(
      await after(
        [
          'select platform_api.site_domain_deactivate($1::uuid, $2::text)',
          [first.tenantId, hostname],
        ],
        () => api.site_domain_activate(first.tenantId, hostname),
      ),
    ).toBe(coded('DOMAIN_NOT_FOUND'));
    await api.site_domain_request(second.tenantId, newId(), hostname, 'custom');
    expect(await refusal(api.site_domain_activate(first.tenantId, hostname))).toBe(
      coded('DOMAIN_NOT_FOUND'),
    );
    expect(await siteRow(hostname)).toMatchObject({ tenant: second.tenantId, status: 'pending' });
  });

  it('a row written past the locks is still refused by the keys, with the contract’s codes', async () => {
    const t = await createTestTenant();
    const siteId = newId();
    const insert = `insert into platform.site_domains (hostname, tenant_id, site_id, kind, status)
                    values ($1, $2::uuid, $3::uuid, 'subdomain', 'active')`;
    const taken = name('past-taken');
    expect(
      await after(
        [insert, [taken, b.tenantId, newId()]],
        () => api.site_domain_request(t.tenantId, siteId, taken, 'custom'),
        'migrator',
      ),
    ).toBe(coded('HOSTNAME_TAKEN'));
    expect(
      await after(
        [insert, [name('past-first'), t.tenantId, siteId]],
        () => api.site_domain_request(t.tenantId, siteId, name('past-second'), 'subdomain'),
        'migrator',
      ),
    ).toBe(coded('TOO_MANY_DOMAINS'));
  });
});

describe('the count of hostname changes', () => {
  it('moves when a website’s name is requested, activated or ended', async () => {
    const hostname = name('counted');
    const steps = [
      () => api.site_domain_request(a.tenantId, newId(), hostname, 'custom'),
      () => api.site_domain_activate(a.tenantId, hostname),
      () => api.site_domain_deactivate(a.tenantId, hostname),
    ];
    for (const step of steps) {
      const before = hostChanges();
      await step();
      expect(hostChanges()).toBe(before + 1);
    }
  });
});

describe('the functions and their grants', () => {
  it('are SECURITY DEFINER, owned by erp_migrator, pg_temp last, never overloaded, executable by both app roles only', async () => {
    const fns = [
      'domain_request',
      'portal_domain_request',
      'provision_tenant',
      'site_domain_activate',
      'site_domain_check_record',
      'site_domain_deactivate',
      'site_domain_due',
      'site_domain_list',
      'site_domain_request',
      'site_host',
      'site_switch',
    ];
    const rows = await asMigrator(
      `select p.proname::text as name, p.prosecdef as definer,
              pg_get_userbyid(p.proowner)::text as owner,
              replace(array_to_string(p.proconfig, ';'), ' ', '') as config,
              (select string_agg(x.grantee::regrole::text, ',' order by x.grantee::regrole::text)
                 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                where x.privilege_type = 'EXECUTE' and x.grantee <> p.proowner) as grantees
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'platform_api' and p.proname = any($1::text[])
        order by 1`,
      [fns],
    );
    expect(rows).toEqual(
      fns.map((fn) => ({
        name: fn,
        definer: true,
        owner: 'erp_migrator',
        config: 'search_path=pg_catalog,platform,pg_temp',
        grantees: 'erp_admin,erp_client',
      })),
    );
  });
});
