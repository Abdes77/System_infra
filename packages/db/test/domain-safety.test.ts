// Custom-domain safety in SQL (migration 0104, docs/design/part-01.md 2.7, 3.1 and section 5, row
// 1.10). `domain_check_record` sets `failing_since` once and clears it on success, only on that
// tenant's custom row; `domain_deactivate` deletes the tenant's custom row and ends exactly the
// sessions of that tenant created on that host; `domain_due` and `domain_list` answer only the
// tenant's custom rows. Attack cases: tenant A's id with tenant B's hostname changes nothing, so
// expiry or deactivation can never free a name another tenant holds or is verifying.
// Every function is called as erp_client; fixtures are written as erp_migrator.
import { beforeAll, describe, expect, it } from 'vitest';
import type { TestTenant } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { PlatformApiError, platformApi } from '../src/index.ts';
import { createTestTenant, withConn } from '../src/testing.ts';

type Row = Record<string, unknown>;

const run = newId().replaceAll('-', '').slice(-10);
const name = (label: string): string => `${label}-${run}.example.test`;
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

async function addDomain(
  hostname: string,
  tenantId: string,
  status: 'pending' | 'active',
  clocks: { requested?: string; checked?: string | null; failing?: string | null } = {},
): Promise<void> {
  await asMigrator(
    `insert into platform.tenant_domains
       (hostname, tenant_id, kind, status, verified_at, requested_at, checked_at, failing_since)
     values ($1, $2::uuid, 'custom', $3, case when $3 = 'active' then now() end,
             now() - $4::interval, now() - $5::interval, now() - $6::interval)`,
    [
      hostname,
      tenantId,
      status,
      clocks.requested ?? '0 seconds',
      clocks.checked ?? null,
      clocks.failing ?? null,
    ],
  );
}

/** The instant of a timestamp column; NaN when it is missing. */
const timeOf = (value: unknown): number => (value instanceof Date ? value.getTime() : Number.NaN);

const domainRow = async (hostname: string): Promise<Row | undefined> =>
  (
    await asMigrator(
      `select tenant_id::text as tenant, status, checked_at, failing_since, requested_at
         from platform.tenant_domains where hostname = $1`,
      [hostname],
    )
  )[0];

let userId: string;
async function addSession(tenantId: string | null, host: string | null): Promise<string> {
  const id = newId();
  await asMigrator(
    `insert into auth.session (id, expires_at, token, updated_at, user_id, tenant_id, host)
     values ($1::uuid, now() + interval '1 day', $2, now(), $3::uuid, $4::uuid, $5)`,
    [id, `ds-${id}`, userId, tenantId, host],
  );
  return id;
}
const sessionExists = async (id: string): Promise<boolean> =>
  (await asMigrator('select 1 from auth.session where id = $1::uuid', [id])).length === 1;

let a: TestTenant;
let b: TestTenant;
beforeAll(async () => {
  a = await createTestTenant();
  b = await createTestTenant();
  userId = newId();
  await asMigrator(
    `insert into auth."user" (id, name, email, email_verified) values ($1::uuid, 'DS', $2, true)`,
    [userId, `ds-${run}@example.test`],
  );
});

describe('the new columns of platform.tenant_domains', () => {
  it('requested_at defaults to now; checked_at and failing_since start null', async () => {
    const hostname = name('fresh');
    await asMigrator(
      `insert into platform.tenant_domains (hostname, tenant_id, kind, status)
       values ($1, $2::uuid, 'custom', 'pending')`,
      [hostname, a.tenantId],
    );
    const row = await domainRow(hostname);
    expect(Date.now() - timeOf(row?.requested_at)).toBeLessThan(60_000);
    expect(row).toMatchObject({ checked_at: null, failing_since: null });
  });
});

describe('domain_check_record', () => {
  it('a failure sets failing_since once, a later failure keeps it, a success clears it', async () => {
    const hostname = name('check');
    await addDomain(hostname, a.tenantId, 'active');
    const first = await api.domain_check_record(a.tenantId, hostname, false);
    expect(first).toBeInstanceOf(Date);
    const afterFirst = await domainRow(hostname);
    expect(afterFirst?.failing_since).toEqual(first);
    expect(afterFirst?.checked_at).toBeInstanceOf(Date);

    // A second failure: checked again, the clock does not move.
    await asMigrator(
      `update platform.tenant_domains set failing_since = failing_since - interval '5 hours',
              checked_at = checked_at - interval '2 hours' where hostname = $1`,
      [hostname],
    );
    const moved = await domainRow(hostname);
    const second = await api.domain_check_record(a.tenantId, hostname, false);
    expect(second).toEqual(moved?.failing_since);
    const afterSecond = await domainRow(hostname);
    expect(timeOf(afterSecond?.checked_at)).toBeGreaterThan(timeOf(moved?.checked_at));

    // A success clears it.
    expect(await api.domain_check_record(a.tenantId, hostname, true)).toBeNull();
    expect((await domainRow(hostname))?.failing_since).toBeNull();
  });

  it('a success on a healthy domain only moves checked_at', async () => {
    const hostname = name('healthy');
    await addDomain(hostname, a.tenantId, 'active', { checked: '2 hours' });
    expect(await api.domain_check_record(a.tenantId, hostname, true)).toBeNull();
    const row = await domainRow(hostname);
    expect(Date.now() - timeOf(row?.checked_at)).toBeLessThan(60_000);
    expect(row?.failing_since).toBeNull();
  });

  it('refuses a name the tenant has no custom row for, and a null outcome', async () => {
    expect(await refusal(api.domain_check_record(a.tenantId, name('none'), false))).toBe(
      'DOMAIN_NOT_FOUND:DOMAIN_NOT_FOUND',
    );
    // The tenant's own subdomain is not a custom domain.
    expect(await refusal(api.domain_check_record(a.tenantId, a.host, false))).toBe(
      'DOMAIN_NOT_FOUND:DOMAIN_NOT_FOUND',
    );
    const hostname = name('nullok');
    await addDomain(hostname, a.tenantId, 'active');
    const raw = asClient('select platform_api.domain_check_record($1::uuid, $2, null)', [
      a.tenantId,
      hostname,
    ]);
    expect(await refusal(raw)).toBe('P0001:DOMAIN_NOT_FOUND');
    expect((await domainRow(hostname))?.checked_at).toBeNull();
  });

  it("attack: tenant A's id with tenant B's hostname changes nothing of B", async () => {
    const hostname = name('b-check');
    await addDomain(hostname, b.tenantId, 'active', { checked: '3 hours', failing: '3 hours' });
    const before = await domainRow(hostname);
    for (const ok of [true, false]) {
      const answer = await refusal(api.domain_check_record(a.tenantId, hostname, ok));
      expect(answer).toBe('DOMAIN_NOT_FOUND:DOMAIN_NOT_FOUND');
    }
    expect(await refusal(api.domain_check_record(a.tenantId, b.host, false))).toBe(
      'DOMAIN_NOT_FOUND:DOMAIN_NOT_FOUND',
    );
    expect(await domainRow(hostname)).toEqual(before);
  });
});

describe('domain_deactivate', () => {
  it("deletes the tenant's custom row and ends exactly the sessions of that tenant and host", async () => {
    const hostname = name('shop');
    await addDomain(hostname, a.tenantId, 'active');
    const onDomain = [
      await addSession(a.tenantId, hostname),
      await addSession(a.tenantId, hostname),
    ];
    const onSubdomain = await addSession(a.tenantId, a.host);
    const otherTenantSameHost = await addSession(b.tenantId, hostname);
    const noHost = await addSession(a.tenantId, null);
    const appHost = await addSession(null, hostname);

    expect(await api.domain_deactivate(a.tenantId, hostname)).toBe(2);
    expect(await domainRow(hostname)).toBeUndefined();
    for (const id of onDomain) expect(await sessionExists(id)).toBe(false);
    for (const id of [onSubdomain, otherTenantSameHost, noHost, appHost]) {
      expect(await sessionExists(id)).toBe(true);
    }
    // The tenant's subdomain still resolves; the custom name no longer does.
    expect((await api.resolve_host(a.host))?.tenantId).toBe(a.tenantId);
    expect(await api.resolve_host(hostname)).toBeNull();
  });

  it('removes a pending domain too, ending no session', async () => {
    const hostname = name('wait');
    await addDomain(hostname, a.tenantId, 'pending');
    expect(await api.domain_deactivate(a.tenantId, hostname)).toBe(0);
    expect(await domainRow(hostname)).toBeUndefined();
  });

  it("refuses a name the tenant has no custom row for, the tenant's own subdomain and null", async () => {
    const onSubdomain = await addSession(a.tenantId, a.host);
    for (const hostname of [name('unknown'), a.host]) {
      const answer = await refusal(api.domain_deactivate(a.tenantId, hostname));
      expect(answer).toBe('DOMAIN_NOT_FOUND:DOMAIN_NOT_FOUND');
    }
    const raw = asClient('select platform_api.domain_deactivate($1::uuid, null)', [a.tenantId]);
    expect(await refusal(raw)).toBe('P0001:DOMAIN_NOT_FOUND');
    expect(await sessionExists(onSubdomain)).toBe(true);
    expect((await domainRow(a.host))?.tenant).toBe(a.tenantId);
  });

  it("attack: tenant A's id with tenant B's hostname frees nothing B holds or is verifying", async () => {
    const held = name('b-held');
    const verifying = name('b-verifying');
    await addDomain(held, b.tenantId, 'active');
    await addDomain(verifying, b.tenantId, 'pending', { requested: '8 days' });
    const bSessions = [await addSession(b.tenantId, held), await addSession(b.tenantId, b.host)];
    // A session of A that names B's host (it cannot happen, but the function must not use it).
    const aOnHeld = await addSession(a.tenantId, held);
    for (const hostname of [held, verifying, b.host]) {
      const answer = await refusal(api.domain_deactivate(a.tenantId, hostname));
      expect(answer).toBe('DOMAIN_NOT_FOUND:DOMAIN_NOT_FOUND');
    }
    expect((await domainRow(held))?.tenant).toBe(b.tenantId);
    expect((await domainRow(verifying))?.tenant).toBe(b.tenantId);
    expect((await domainRow(b.host))?.tenant).toBe(b.tenantId);
    for (const id of [...bSessions, aOnHeld]) expect(await sessionExists(id)).toBe(true);
    // The names stay taken: another tenant cannot request them.
    for (const hostname of [held, verifying]) {
      expect(await refusal(api.domain_request(a.tenantId, hostname))).toBe(
        'HOSTNAME_TAKEN:HOSTNAME_TAKEN',
      );
    }
  });

  it('the error is a PlatformApiError with the code', async () => {
    await expect(api.domain_deactivate(a.tenantId, name('gone'))).rejects.toBeInstanceOf(
      PlatformApiError,
    );
  });
});

describe('domain_due and domain_list', () => {
  let t: TestTenant;
  let other: TestTenant;
  const names = {
    pendingNew: name('due-pending-new'),
    pendingOld: name('due-pending-old'),
    neverChecked: name('due-never'),
    checkedRecently: name('due-recent'),
    checkedHourAgo: name('due-hour'),
    failingLong: name('due-failing'),
  };
  beforeAll(async () => {
    t = await createTestTenant();
    other = await createTestTenant();
    await addDomain(names.pendingNew, t.tenantId, 'pending', { requested: '1 hour' });
    await addDomain(names.pendingOld, t.tenantId, 'pending', { requested: '8 days' });
    await addDomain(names.neverChecked, t.tenantId, 'active', { requested: '2 days' });
    await addDomain(names.checkedRecently, t.tenantId, 'active', {
      requested: '3 days',
      checked: '10 minutes',
    });
    await addDomain(names.checkedHourAgo, t.tenantId, 'active', {
      requested: '4 days',
      checked: '61 minutes',
    });
    await addDomain(names.failingLong, t.tenantId, 'active', {
      requested: '5 days',
      checked: '5 minutes',
      failing: '49 hours',
    });
    await addDomain(name('due-other'), other.tenantId, 'pending', { requested: '9 days' });
    await addDomain(name('due-other-active'), other.tenantId, 'active');
  });

  it('domain_due: pending rows, and active rows checked 60 minutes ago or more, never, or failing 48 hours; oldest first', async () => {
    const due = await api.domain_due(t.tenantId);
    expect(due.map((d) => d.hostname)).toEqual([
      names.pendingOld,
      names.failingLong,
      names.checkedHourAgo,
      names.neverChecked,
      names.pendingNew,
    ]);
    expect(due[0]).toMatchObject({ status: 'pending', checkedAt: null, failingSince: null });
    expect(due[0]?.requestedAt).toBeInstanceOf(Date);
    expect(due[1]?.failingSince).toBeInstanceOf(Date);
  });

  it('domain_list: every custom row of the tenant with its clocks, oldest first', async () => {
    const list = await api.domain_list(t.tenantId);
    expect(list.map((d) => d.hostname)).toEqual([
      names.pendingOld,
      names.failingLong,
      names.checkedHourAgo,
      names.checkedRecently,
      names.neverChecked,
      names.pendingNew,
    ]);
    expect(list.find((d) => d.hostname === names.checkedRecently)).toMatchObject({
      status: 'active',
      verifiedAt: expect.any(Date),
      checkedAt: expect.any(Date),
      failingSince: null,
    });
    expect(list.find((d) => d.hostname === names.pendingNew)?.verifiedAt).toBeNull();
  });

  it('answer only the rows of the tenant named: never its subdomain, never another tenant', async () => {
    for (const rows of [await api.domain_due(t.tenantId), await api.domain_list(t.tenantId)]) {
      const hosts = rows.map((d) => d.hostname);
      expect(hosts).not.toContain(t.host);
      expect(hosts.filter((h) => h.includes('due-other'))).toEqual([]);
    }
    const ofOther = (await api.domain_list(other.tenantId)).map((d) => d.hostname);
    expect(ofOther.sort()).toEqual([name('due-other'), name('due-other-active')].sort());
    expect(await api.domain_due(newId())).toEqual([]);
    expect(await api.domain_list(newId())).toEqual([]);
  });
});

describe('the functions and their grants', () => {
  it('are SECURITY DEFINER, owned by erp_migrator, pg_temp last, executable by both app roles only', async () => {
    const rows = await asMigrator(
      `select p.proname::text as name, p.prosecdef as definer,
              pg_get_userbyid(p.proowner)::text as owner,
              replace(array_to_string(p.proconfig, ';'), ' ', '') as config,
              (select string_agg(x.grantee::regrole::text, ',' order by x.grantee::regrole::text)
                 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                where x.privilege_type = 'EXECUTE' and x.grantee <> p.proowner) as grantees
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'platform_api'
          and p.proname in ('domain_check_record', 'domain_deactivate', 'domain_due', 'domain_list')
        order by 1`,
    );
    const want = (fn: string) => ({
      name: fn,
      definer: true,
      owner: 'erp_migrator',
      config: 'search_path=pg_catalog,platform,pg_temp',
      grantees: 'erp_admin,erp_client',
    });
    expect(rows).toEqual(
      ['domain_check_record', 'domain_deactivate', 'domain_due', 'domain_list'].map(want),
    );
  });
});
