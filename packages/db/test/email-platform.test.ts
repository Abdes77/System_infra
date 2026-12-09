// The platform part of tenant mail (T09CS01, design part 9, 3.3): `platform.email_domains`,
// `platform.email_sends` and `platform.email_tenant_state`, reached as erp_client only through
// the nine functions of migration 0910. Each writing function changes the named tenant's rows
// alone; erp_client holds nothing on the tables.
import { describe, expect, it } from 'vitest';
import { type DbRole, PlatformApiError } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/platform-api.ts';
import { createTestTenant, newTenantId, withConn } from '../src/testing.ts';

const RUN = newId().replaceAll('-', '').slice(-10);
const NAMES = `email_domain_add email_domain_set email_domain_remove email_domains_of
  email_domains_due email_send_note email_send_find email_tenant_info email_tenant_pause`
  .trim()
  .split(/\s+/);
const pa = (role: DbRole = 'client') => platformApi(role);
const sql = (text: string, params: unknown[] = [], role: DbRole = 'migrator') =>
  withConn(role, 'platform', (c) => c.query(text, params));
/** The PlatformApiError code a call fails with, the SQLSTATE of another error, or 'resolved'. */
const failure = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'resolved',
    (e: unknown) =>
      e instanceof PlatformApiError ? e.code : String((e as { code?: unknown }).code ?? e),
  );
let seq = 0;
const domain = (label: string): string => `${label}-${RUN}-${++seq}.example.test`;
/** Every email row of one tenant in the three tables, as text, to prove nothing changed. */
const rowsOf = async (tenantId: string): Promise<string[]> =>
  (
    await sql(
      `select 'd' || x::text as r from platform.email_domains x where x.tenant_id = $1::uuid
       union all
       select 's' || x::text from platform.email_sends x where x.tenant_id = $1::uuid
       union all
       select 't' || x::text from platform.email_tenant_state x where x.tenant_id = $1::uuid
       order by 1`,
      [tenantId],
    )
  ).map((r) => String(r.r));

describe('the email platform functions, as erp_client', () => {
  it('are security definer with a fixed search_path, granted to erp_client and erp_admin by name', async () => {
    const rows = await sql(
      `select p.proname::text as name, p.prosecdef as definer,
              pg_get_userbyid(p.proowner)::text as owner,
              array_to_string(p.proconfig, ';') as config,
              has_function_privilege('erp_client', p.oid, 'EXECUTE') as client,
              has_function_privilege('erp_admin', p.oid, 'EXECUTE') as admin
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'platform_api' and p.proname like 'email\\_%' order by 1`,
    );
    expect(rows.map((r) => r.name)).toEqual([...NAMES].sort());
    for (const r of rows) {
      expect(r, String(r.name)).toMatchObject({
        definer: true,
        owner: 'erp_migrator',
        config: 'search_path=pg_catalog, platform, pg_temp',
        client: true,
        admin: true,
      });
    }
  });

  it('erp_client gets 42501 on each of the three tables, for every verb', async () => {
    const t = await createTestTenant();
    const statements = (table: string): string[] => [
      `select 1 from platform.${table}`,
      `insert into platform.${table} (tenant_id) values ('${t.tenantId}')`,
      `update platform.${table} set tenant_id = tenant_id`,
      `delete from platform.${table}`,
    ];
    for (const table of ['email_domains', 'email_sends', 'email_tenant_state']) {
      for (const text of statements(table)) {
        expect(await failure(sql(text, [], 'client')), text).toBe('42501');
      }
    }
  });

  it('email_domain_add returns the pending row; DOMAIN_TAKEN, INVALID_DOMAIN, TENANT_NOT_FOUND', async () => {
    const [a, b] = [await createTestTenant(), await createTestTenant()];
    const name = domain('add');
    const added = await pa().email_domain_add(a.tenantId, name, 'resend');
    expect(added).toMatchObject({
      domain: name,
      tenantId: a.tenantId,
      status: 'pending',
      provider: 'resend',
      providerId: null,
      records: [],
      dmarc: null,
      verifiedAt: null,
      checkedAt: null,
      failedSince: null,
    });
    expect(added.createdAt).toBeInstanceOf(Date);
    expect(added.nextCheckAt).toBeInstanceOf(Date);

    // One domain belongs to one tenant: the second tenant is refused, and so is a second add.
    expect(await failure(pa().email_domain_add(b.tenantId, name, 'resend'))).toBe('DOMAIN_TAKEN');
    expect(await failure(pa().email_domain_add(a.tenantId, name, 'resend'))).toBe('DOMAIN_TAKEN');
    expect(await rowsOf(b.tenantId)).toEqual([]);

    for (const bad of ['Upper.example.test', 'nodot', '-lead.example.test', 'a..b.test', '']) {
      expect(await failure(pa().email_domain_add(a.tenantId, bad, 'resend')), bad).toBe(
        'INVALID_DOMAIN',
      );
    }
    expect(
      await failure(
        pa().email_domain_add(a.tenantId, `${'a'.repeat(63)}.`.repeat(4) + 'test', 'r'),
      ),
    ).toBe('INVALID_DOMAIN');
    expect(await failure(pa().email_domain_add(newTenantId(), domain('none'), 'resend'))).toBe(
      'TENANT_NOT_FOUND',
    );
    const closed = await createTestTenant({ status: 'closed' });
    expect(await failure(pa().email_domain_add(closed.tenantId, domain('c'), 'resend'))).toBe(
      'TENANT_NOT_FOUND',
    );
  });

  it('TOO_MANY_DOMAINS at the sixth domain of one tenant; another tenant may still add', async () => {
    const [c, d] = [await createTestTenant(), await createTestTenant()];
    for (let i = 0; i < 5; i += 1)
      await pa().email_domain_add(c.tenantId, domain('five'), 'resend');
    expect(await failure(pa().email_domain_add(c.tenantId, domain('six'), 'resend'))).toBe(
      'TOO_MANY_DOMAINS',
    );
    expect(await pa().email_domains_of(c.tenantId)).toHaveLength(5);
    expect((await pa().email_domain_add(d.tenantId, domain('other'), 'resend')).tenantId).toBe(
      d.tenantId,
    );
  });

  // Review of T09CS01: the limit and the one-tenant rule also hold while another add of the
  // same tenant, or of the same domain, is still open (the limit guards the platform's share of
  // the provider's domains). The first add stays uncommitted until the second was sent.
  it('an add that meets an open add of the same tenant waits for it: still 5 per tenant', async () => {
    const t = await createTestTenant();
    for (let i = 0; i < 4; i += 1)
      await pa().email_domain_add(t.tenantId, domain('four'), 'resend');
    const [fifth, sixth] = [domain('fifth'), domain('sixth')];
    let second: Promise<string> | undefined;
    await withConn('client', 'platform', async (c) => {
      await c.query('begin');
      await c.query('select platform_api.email_domain_add($1::uuid, $2, $3)', [
        t.tenantId,
        fifth,
        'resend',
      ]);
      second = failure(pa().email_domain_add(t.tenantId, sixth, 'resend'));
      // Long enough for the second call to reach the database before the first commits.
      await new Promise((done) => setTimeout(done, 300));
      await c.query('commit');
    });
    expect(await second).toBe('TOO_MANY_DOMAINS');
    const held = (await pa().email_domains_of(t.tenantId)).map((x) => x.domain);
    expect(held).toHaveLength(5);
    expect(held).toContain(fifth);
    expect(held).not.toContain(sixth);
  });

  it('a domain another tenant is adding right now is DOMAIN_TAKEN once that add commits', async () => {
    const [a, b] = [await createTestTenant(), await createTestTenant()];
    const name = domain('contest');
    let second: Promise<string> | undefined;
    await withConn('client', 'platform', async (c) => {
      await c.query('begin');
      await c.query('select platform_api.email_domain_add($1::uuid, $2, $3)', [
        a.tenantId,
        name,
        'resend',
      ]);
      second = failure(pa().email_domain_add(b.tenantId, name, 'resend'));
      await new Promise((done) => setTimeout(done, 300));
      await c.query('commit');
    });
    expect(await second).toBe('DOMAIN_TAKEN');
    expect(
      await sql('select tenant_id from platform.email_domains where domain = $1', [name]),
    ).toEqual([{ tenant_id: a.tenantId }]);
    expect(await rowsOf(b.tenantId)).toEqual([]);
  });

  it('set, remove, list and due touch only the named tenant’s rows', async () => {
    const [a, b] = [await createTestTenant(), await createTestTenant()];
    const [one, two] = [domain('one'), domain('two')];
    await pa().email_domain_add(a.tenantId, two, 'resend');
    await pa().email_domain_add(a.tenantId, one, 'resend');
    const theirs = domain('theirs');
    await pa().email_domain_add(b.tenantId, theirs, 'resend');

    // Listed by name; both are due at once (next_check_at defaults to now).
    expect((await pa().email_domains_of(a.tenantId)).map((x) => x.domain)).toEqual([one, two]);
    expect((await pa().email_domains_due(a.tenantId)).map((x) => x.domain).sort()).toEqual(
      [one, two].sort(),
    );
    expect(await pa().email_domains_of(newTenantId())).toEqual([]);

    const verifiedAt = new Date('2026-03-04T05:06:07.000Z');
    const later = new Date(Date.now() + 86_400_000);
    const records = [{ type: 'TXT', name: `resend._domainkey.${one}`, value: 'p=abc' }];
    const set = await pa().email_domain_set(a.tenantId, one, {
      status: 'verified',
      providerId: 'prov-1',
      records,
      dmarc: 'none',
      verifiedAt,
      checkedAt: verifiedAt,
      nextCheckAt: later,
    });
    expect(set).toMatchObject({
      domain: one,
      status: 'verified',
      providerId: 'prov-1',
      records,
      dmarc: 'none',
      verifiedAt,
      checkedAt: verifiedAt,
      nextCheckAt: later,
      failedSince: null,
    });
    // Only the members named change; a null clears a time.
    const patched = await pa().email_domain_set(a.tenantId, one, { checkedAt: null });
    expect(patched).toMatchObject({ status: 'verified', providerId: 'prov-1', checkedAt: null });
    // Not due any more: its next check is tomorrow.
    expect((await pa().email_domains_due(a.tenantId)).map((x) => x.domain)).toEqual([two]);

    // Tenant B's id with A's domain, A's id with B's domain, an unknown domain: nothing changes.
    const beforeA = await rowsOf(a.tenantId);
    const beforeB = await rowsOf(b.tenantId);
    expect(await pa().email_domain_set(b.tenantId, one, { status: 'failed' })).toBeNull();
    expect(await pa().email_domain_set(a.tenantId, theirs, { status: 'verified' })).toBeNull();
    expect(
      await pa().email_domain_set(a.tenantId, domain('unknown'), { dmarc: 'none' }),
    ).toBeNull();
    expect(await pa().email_domain_remove(b.tenantId, one)).toBe(false);
    expect(await pa().email_domain_remove(a.tenantId, theirs)).toBe(false);
    expect((await pa().email_domains_of(b.tenantId)).map((x) => x.domain)).toEqual([theirs]);
    expect((await pa().email_domains_due(b.tenantId)).map((x) => x.domain)).toEqual([theirs]);
    expect(await rowsOf(a.tenantId)).toEqual(beforeA);
    expect(await rowsOf(b.tenantId)).toEqual(beforeB);

    // A value the table refuses fails the call and changes nothing.
    expect(
      await failure(
        pa().email_domain_set(a.tenantId, one, {
          status: 'gone' as never,
        }),
      ),
    ).toBe('23514');
    expect(await rowsOf(a.tenantId)).toEqual(beforeA);

    expect(await pa().email_domain_remove(a.tenantId, one)).toBe(true);
    expect(await pa().email_domain_remove(a.tenantId, one)).toBe(false);
    expect((await pa().email_domains_of(a.tenantId)).map((x) => x.domain)).toEqual([two]);
    expect(await rowsOf(b.tenantId)).toEqual(beforeB);
  });

  it('email_send_note keeps one row per provider id; email_send_find answers it or null', async () => {
    const [a, b] = [await createTestTenant(), await createTestTenant()];
    const [message, other] = [newId(), newId()];
    const providerId = `prov-${RUN}-${newId()}`;
    await pa().email_send_note(a.tenantId, message, providerId);
    // The same provider id again, even naming another tenant: ignored.
    await pa().email_send_note(a.tenantId, other, providerId);
    await pa().email_send_note(b.tenantId, other, providerId);
    expect(await pa().email_send_find(providerId)).toEqual({
      tenantId: a.tenantId,
      messageId: message,
    });
    const rows = await sql(
      'select tenant_id, message_id from platform.email_sends where provider_id = $1',
      [providerId],
    );
    expect(rows).toEqual([{ tenant_id: a.tenantId, message_id: message }]);
    expect(await rowsOf(b.tenantId)).toEqual([]);
    expect(await pa().email_send_find(`unknown-${RUN}`)).toBeNull();
    // An unknown tenant is refused by the foreign key.
    expect(await failure(pa().email_send_note(newTenantId(), newId(), `x-${RUN}`))).toBe('23503');
  });

  it('email_send_note deletes at most 100 rows older than 30 days, of any tenant, oldest first', async () => {
    const [a, b] = [await createTestTenant(), await createTestTenant()];
    // In one transaction that is rolled back, so no other test's note prunes these rows meanwhile
    // and none are left behind. The function is the same for erp_admin (security definer).
    await withConn('admin', 'platform', async (c) => {
      await c.query('begin');
      // 150 old rows alternating between A and B, older than any other row, plus two kept ones.
      await c.query(
        `insert into platform.email_sends (provider_id, tenant_id, message_id, sent_at)
         select 'old-' || $3 || '-' || i,
                case when i % 2 = 0 then $1::uuid else $2::uuid end,
                gen_random_uuid(),
                now() - interval '4000 days' - make_interval(secs => 1000 - i)
           from generate_series(1, 150) i`,
        [a.tenantId, b.tenantId, RUN],
      );
      await c.query(
        `insert into platform.email_sends (provider_id, tenant_id, message_id, sent_at)
         values ('young-' || $3 || '-a', $1::uuid, gen_random_uuid(), now() - interval '29 days'),
                ('young-' || $3 || '-b', $2::uuid, gen_random_uuid(), now())`,
        [a.tenantId, b.tenantId, RUN],
      );
      await c.query('select platform_api.email_send_note($1::uuid, $2::uuid, $3)', [
        a.tenantId,
        newId(),
        `new-${RUN}`,
      ]);
      const left = await c.query(
        `select provider_id from platform.email_sends
          where provider_id like 'old-' || $1 || '-%' order by sent_at`,
        [RUN],
      );
      // The 100 oldest went (rows 1 to 100, of both tenants); rows 101 to 150 stay.
      expect(left.map((r) => r.provider_id)).toEqual(
        Array.from({ length: 50 }, (_, i) => `old-${RUN}-${101 + i}`),
      );
      const kept = await c.query(
        `select count(*)::int as n from platform.email_sends
          where provider_id in ('young-' || $1 || '-a', 'young-' || $1 || '-b', 'new-' || $1)`,
        [RUN],
      );
      expect(kept).toEqual([{ n: 3 }]);
      // A second note takes the remaining 50.
      await c.query('select platform_api.email_send_note($1::uuid, $2::uuid, $3)', [
        b.tenantId,
        newId(),
        `new2-${RUN}`,
      ]);
      const rest = await c.query(
        `select count(*)::int as n from platform.email_sends where provider_id like 'old-' || $1 || '-%'`,
        [RUN],
      );
      expect(rest).toEqual([{ n: 0 }]);
      await c.query('rollback');
    });
  });

  it('email_tenant_info answers name, subdomain and the pause; TENANT_NOT_FOUND', async () => {
    const a = await createTestTenant();
    expect(await pa().email_tenant_info(a.tenantId)).toEqual({
      name: `Test ${a.subdomain}`,
      subdomain: a.subdomain,
      pausedAt: null,
      pausedReason: null,
      resumedAt: null,
    });
    expect(await failure(pa().email_tenant_info(newTenantId()))).toBe('TENANT_NOT_FOUND');
  });

  it('email_tenant_pause pauses once: true then false, and the first reason stays', async () => {
    const [a, b] = [await createTestTenant(), await createTestTenant()];
    expect(await pa().email_tenant_pause(a.tenantId, 'bounce_rate')).toBe(true);
    const first = await pa().email_tenant_info(a.tenantId);
    expect(first.pausedReason).toBe('bounce_rate');
    expect(first.pausedAt).toBeInstanceOf(Date);
    expect(await pa().email_tenant_pause(a.tenantId, 'complaint_rate')).toBe(false);
    expect(await pa().email_tenant_info(a.tenantId)).toEqual(first);
    expect(await rowsOf(b.tenantId)).toEqual([]);
    expect((await pa().email_tenant_info(b.tenantId)).pausedAt).toBeNull();

    // Staff resume (a direct update as erp_admin); the next pause counts again.
    await sql(
      `update platform.email_tenant_state set paused_at = null, paused_reason = null,
              resumed_at = now(), updated_at = now() where tenant_id = $1::uuid`,
      [a.tenantId],
      'admin',
    );
    // The resume is answered, so the rate check counts only what was sent after it (T09CS13).
    const resumed = await pa().email_tenant_info(a.tenantId);
    expect(resumed.pausedAt).toBeNull();
    expect(resumed.resumedAt).toBeInstanceOf(Date);
    expect((await pa().email_tenant_info(b.tenantId)).resumedAt).toBeNull();
    expect(await pa().email_tenant_pause(a.tenantId, 'staff')).toBe(true);
    expect((await pa().email_tenant_info(a.tenantId)).pausedReason).toBe('staff');

    // A reason the table refuses, or none, changes nothing; an unknown tenant is refused.
    expect(await failure(pa().email_tenant_pause(b.tenantId, 'other' as never))).toBe('23514');
    expect(await failure(pa().email_tenant_pause(b.tenantId, null as never))).toBe('23514');
    expect(await rowsOf(b.tenantId)).toEqual([]);
    expect(await failure(pa().email_tenant_pause(newTenantId(), 'staff'))).toBe('23503');
  });
});
