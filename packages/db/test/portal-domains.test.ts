// A tenant's portal names in SQL (migration 2002, docs/design/part-20.md 2.23, 3.3 and 5.4;
// autobuild/SPEC.md Q20.51; step T20ES01). Each result and error of the six functions; a
// hostname is a workspace name or a portal name, never both, also when two requests for it run at
// the same time; the reserved parents are those of every tenant's subdomain address; the limit of
// 5; tenant A's id with tenant B's name changes nothing of B; the reserved subdomain `portal`.
// Every function is called as erp_client; fixtures are written as erp_migrator, on this file's
// own tenants only.
import { beforeAll, describe, expect, it } from 'vitest';
import type { TestTenant } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import {
  isReservedSubdomain,
  PlatformApiError,
  platformApi,
  RESERVED_SUBDOMAINS,
} from '../src/index.ts';
import { configuredDomains } from '../src/resolve-tenant.ts';
import { createTestTenant, pollUntil, withConn } from '../src/testing.ts';

type Row = Record<string, unknown>;

const run = newId().replaceAll('-', '').slice(-10);
/** A portal name of this file: under a parent no tenant's subdomain address has. */
const name = (label: string): string => `${label}.pd${run}.example.test`;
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

async function addPortal(
  hostname: string,
  tenantId: string,
  status: 'pending' | 'active',
  clocks: { requested?: string; checked?: string | null; failing?: string | null } = {},
): Promise<void> {
  await asMigrator(
    `insert into platform.portal_domains
       (hostname, tenant_id, status, verified_at, requested_at, checked_at, failing_since)
     values ($1, $2::uuid, $3, case when $3 = 'active' then now() end,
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

async function addCustom(hostname: string, tenantId: string): Promise<void> {
  await asMigrator(
    `insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
     values ($1, $2::uuid, 'custom', 'active', now())`,
    [hostname, tenantId],
  );
}

const portalRow = async (hostname: string): Promise<Row | undefined> =>
  (
    await asMigrator(
      `select tenant_id::text as tenant, status, verified_at, checked_at, failing_since,
              requested_at
         from platform.portal_domains where hostname = $1`,
      [hostname],
    )
  )[0];

/** How many rows of each table hold the name. */
const holders = async (hostname: string): Promise<{ workspace: number; portal: number }> => {
  const [row] = await asMigrator(
    `select (select count(*)::int from platform.tenant_domains where hostname = $1) as workspace,
            (select count(*)::int from platform.portal_domains where hostname = $1) as portal`,
    [hostname],
  );
  return { workspace: Number(row?.workspace), portal: Number(row?.portal) };
};

/** Every row of the tenant in both domain tables, as text. */
const rowsOf = async (tenantId: string): Promise<string[]> =>
  (
    await asMigrator(
      `select 'portal:' || x::text as r from platform.portal_domains x where x.tenant_id = $1::uuid
       union all
       select 'workspace:' || x::text from platform.tenant_domains x where x.tenant_id = $1::uuid
       order by 1`,
      [tenantId],
    )
  ).map((r) => String(r.r));

const timeOf = (value: unknown): number => (value instanceof Date ? value.getTime() : Number.NaN);

let a: TestTenant;
let b: TestTenant;
beforeAll(async () => {
  [a, b] = await Promise.all([createTestTenant(), createTestTenant()]);
});

describe('platform.portal_domains', () => {
  it('erp_client holds no privilege on the table (42501)', async () => {
    for (const text of [
      'select * from platform.portal_domains',
      `insert into platform.portal_domains (hostname, tenant_id, status)
       values ('x.example.test', gen_random_uuid(), 'pending')`,
      `delete from platform.portal_domains where hostname = 'x.example.test'`,
    ]) {
      expect(await refusal(asClient(text)), text).toMatch(/^42501:/);
    }
  });

  it('keeps hostnames in lower case and the status pending or active', async () => {
    expect(await refusal(addPortal(`Shop.pd${run}.example.test`, a.tenantId, 'pending'))).toMatch(
      /^23514:/,
    );
    const bad = asMigrator(
      `insert into platform.portal_domains (hostname, tenant_id, status)
       values ($1, $2::uuid, 'failed')`,
      [name('badstatus'), a.tenantId],
    );
    expect(await refusal(bad)).toMatch(/^23514:/);
  });
});

describe('portal_domain_request', () => {
  it('adds a pending name and lists the tenant’s names oldest first; a null name only lists', async () => {
    const t = await createTestTenant();
    await addPortal(name('older'), t.tenantId, 'active', {
      requested: '2 days',
      checked: '1 hour',
    });
    const list = await api.portal_domain_request(t.tenantId, name('newer'));
    expect(list.map((d) => d.hostname)).toEqual([name('older'), name('newer')]);
    expect(list[1]).toMatchObject({
      status: 'pending',
      verifiedAt: null,
      checkedAt: null,
      failingSince: null,
    });
    expect(Date.now() - timeOf(list[1]?.requestedAt)).toBeLessThan(60_000);
    expect(list[0]).toMatchObject({ status: 'active', verifiedAt: expect.any(Date) });
    expect(list[0]?.checkedAt).toBeInstanceOf(Date);
    expect(await api.portal_domain_request(t.tenantId, null)).toEqual(list);
    expect((await portalRow(name('newer')))?.tenant).toBe(t.tenantId);
  });

  it('refuses an invalid hostname', async () => {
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
    ]) {
      expect(await refusal(api.portal_domain_request(a.tenantId, bad)), bad).toBe(
        'INVALID_HOSTNAME:INVALID_HOSTNAME',
      );
    }
  });

  it('refuses an unknown or closed tenant, also when it only lists', async () => {
    const closed = await createTestTenant({ status: 'closed' });
    for (const tenantId of [newId(), closed.tenantId]) {
      for (const hostname of [name('nobody'), null]) {
        expect(await refusal(api.portal_domain_request(tenantId, hostname))).toBe(
          'TENANT_NOT_FOUND:TENANT_NOT_FOUND',
        );
      }
    }
    expect(await holders(name('nobody'))).toEqual({ workspace: 0, portal: 0 });
  });

  it('refuses a name either table holds, of any tenant and kind: HOSTNAME_TAKEN', async () => {
    const ownPortal = name('own-portal');
    const otherPortal = name('other-portal');
    const custom = name('b-custom');
    await addPortal(ownPortal, a.tenantId, 'pending');
    await addPortal(otherPortal, b.tenantId, 'active');
    await addCustom(custom, b.tenantId);
    const before = await rowsOf(b.tenantId);
    // B's subdomain address and B's custom domain: a workspace name is never a portal name.
    for (const hostname of [ownPortal, otherPortal, custom, b.host, a.host]) {
      expect(await refusal(api.portal_domain_request(a.tenantId, hostname)), hostname).toBe(
        'HOSTNAME_TAKEN:HOSTNAME_TAKEN',
      );
    }
    expect(await rowsOf(b.tenantId)).toEqual(before);
    expect(await api.portal_domain_request(a.tenantId, null)).toEqual([
      expect.objectContaining({ hostname: ownPortal }),
    ]);
  });

  it('domain_request refuses a name of portal_domains: HOSTNAME_TAKEN', async () => {
    const pending = name('dr-pending');
    const active = name('dr-active');
    await addPortal(pending, b.tenantId, 'pending');
    await addPortal(active, a.tenantId, 'active');
    for (const hostname of [pending, active]) {
      for (const tenantId of [a.tenantId, b.tenantId]) {
        expect(await refusal(api.domain_request(tenantId, hostname)), hostname).toBe(
          'HOSTNAME_TAKEN:HOSTNAME_TAKEN',
        );
      }
      expect(await holders(hostname)).toEqual({ workspace: 0, portal: 1 });
    }
    // A free name is still a workspace name for the tenant (control).
    const free = name('dr-free');
    expect(await api.domain_request(a.tenantId, free)).toMatchObject({
      hostname: free,
      status: 'pending',
    });
    expect(await holders(free)).toEqual({ workspace: 1, portal: 0 });
  });

  it('refuses a name at or under the parent domain of any tenant’s subdomain address', async () => {
    // P's address lies under APP_DOMAIN, Q's under a tenant domain of its own: names under either
    // are refused for both, not only for the tenant whose address it is.
    const appDomain = configuredDomains().app || 'erp.test';
    const tenantDomain = `ws${run}.example.test`;
    const [p, q] = await Promise.all([createTestTenant(), createTestTenant()]);
    await asMigrator(
      `update platform.tenant_domains set hostname = $2
        where tenant_id = $1::uuid and kind = 'subdomain'`,
      [p.tenantId, `${p.subdomain}.${appDomain}`],
    );
    await asMigrator(
      `update platform.tenant_domains set hostname = $2
        where tenant_id = $1::uuid and kind = 'subdomain'`,
      [q.tenantId, `${q.subdomain}.${tenantDomain}`],
    );
    const reserved = [
      appDomain,
      `shop.${appDomain}`,
      `a.b.${appDomain}`,
      tenantDomain,
      `shop.${tenantDomain}`,
      `a.b.${tenantDomain}`,
    ];
    for (const t of [p, q]) {
      for (const hostname of reserved) {
        expect(await refusal(api.portal_domain_request(t.tenantId, hostname)), hostname).toBe(
          'RESERVED_HOSTNAME:RESERVED_HOSTNAME',
        );
      }
      expect(await api.portal_domain_request(t.tenantId, null)).toEqual([]);
    }
    // A name that only ends like a parent, without the dot, is not under it.
    const lookAlike = `shop${tenantDomain}`;
    expect(await api.portal_domain_request(q.tenantId, lookAlike)).toEqual([
      expect.objectContaining({ hostname: lookAlike, status: 'pending' }),
    ]);
  });

  it('holds at most 5 names per tenant: TOO_MANY_DOMAINS', async () => {
    const t = await createTestTenant();
    for (let i = 1; i <= 5; i++) {
      expect(await api.portal_domain_request(t.tenantId, name(`limit${i}`))).toHaveLength(i);
    }
    expect(await refusal(api.portal_domain_request(t.tenantId, name('limit6')))).toBe(
      'TOO_MANY_DOMAINS:TOO_MANY_DOMAINS',
    );
    expect(await holders(name('limit6'))).toEqual({ workspace: 0, portal: 0 });
    // Another tenant's names do not count.
    expect(await api.portal_domain_request(a.tenantId, name('limit-other'))).toEqual(
      expect.arrayContaining([expect.objectContaining({ hostname: name('limit-other') })]),
    );
  });

  it('the error is a PlatformApiError with the code', async () => {
    const error = await api.portal_domain_request(a.tenantId, 'nodot').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PlatformApiError);
    expect((error as PlatformApiError).code).toBe('INVALID_HOSTNAME');
  });
});

describe('portal_domain_activate', () => {
  it('turns a pending name active with verified_at now; an active one stays as it is', async () => {
    const t = await createTestTenant();
    const pending = name('act-pending');
    const active = name('act-active');
    await addPortal(active, t.tenantId, 'active', { requested: '1 day' });
    await addPortal(pending, t.tenantId, 'pending');
    const was = await portalRow(active);
    const list = await api.portal_domain_activate(t.tenantId, pending);
    expect(list.map((d) => [d.hostname, d.status])).toEqual([
      [active, 'active'],
      [pending, 'active'],
    ]);
    expect(Date.now() - timeOf(list[1]?.verifiedAt)).toBeLessThan(60_000);
    await api.portal_domain_activate(t.tenantId, active);
    expect(await portalRow(active)).toEqual(was);
  });

  it("refuses a name the tenant has no portal row for, B's name, a workspace name and null", async () => {
    const ofB = name('act-b');
    const customOfA = name('act-custom');
    await addPortal(ofB, b.tenantId, 'pending');
    await addCustom(customOfA, a.tenantId);
    const before = await rowsOf(b.tenantId);
    for (const hostname of [name('act-unknown'), ofB, customOfA, a.host]) {
      expect(await refusal(api.portal_domain_activate(a.tenantId, hostname)), hostname).toBe(
        'DOMAIN_NOT_FOUND:DOMAIN_NOT_FOUND',
      );
    }
    const raw = asClient('select * from platform_api.portal_domain_activate($1::uuid, null)', [
      a.tenantId,
    ]);
    expect(await refusal(raw)).toBe('P0001:DOMAIN_NOT_FOUND');
    expect(await rowsOf(b.tenantId)).toEqual(before);
    expect((await portalRow(ofB))?.status).toBe('pending');
  });
});

describe('portal_domain_resolve', () => {
  it('answers the tenant of an active name; a pending, unknown or workspace name answers nothing', async () => {
    const active = name('res-active');
    const pending = name('res-pending');
    await addPortal(active, a.tenantId, 'active');
    await addPortal(pending, a.tenantId, 'pending');
    const ref = await api.portal_domain_resolve(active);
    expect(ref).toEqual(await api.resolve_host(a.host));
    expect(ref?.tenantId).toBe(a.tenantId);
    expect(ref?.status).toBe('active');
    for (const hostname of [pending, name('res-unknown'), a.host]) {
      expect(await api.portal_domain_resolve(hostname), hostname).toBeNull();
    }
    // A portal name never resolves as a workspace.
    expect(await api.resolve_host(active)).toBeNull();
  });

  it('answers a closed tenant with status closed', async () => {
    const closed = await createTestTenant({ status: 'closed' });
    const hostname = name('res-closed');
    await addPortal(hostname, closed.tenantId, 'active');
    expect(await api.portal_domain_resolve(hostname)).toMatchObject({
      tenantId: closed.tenantId,
      status: 'closed',
    });
  });
});

describe('portal_domain_check_record', () => {
  it('a failure sets failing_since once, a later failure keeps it, a success clears it', async () => {
    const hostname = name('check');
    await addPortal(hostname, a.tenantId, 'active');
    const first = await api.portal_domain_check_record(a.tenantId, hostname, false);
    expect(first).toBeInstanceOf(Date);
    expect((await portalRow(hostname))?.checked_at).toBeInstanceOf(Date);
    await asMigrator(
      `update platform.portal_domains set failing_since = failing_since - interval '5 hours',
              checked_at = checked_at - interval '2 hours' where hostname = $1`,
      [hostname],
    );
    const moved = await portalRow(hostname);
    expect(await api.portal_domain_check_record(a.tenantId, hostname, false)).toEqual(
      moved?.failing_since,
    );
    expect(timeOf((await portalRow(hostname))?.checked_at)).toBeGreaterThan(
      timeOf(moved?.checked_at),
    );
    expect(await api.portal_domain_check_record(a.tenantId, hostname, true)).toBeNull();
    expect((await portalRow(hostname))?.failing_since).toBeNull();
  });

  it("refuses an unknown name, a workspace name, a null outcome, and A's id with B's name", async () => {
    const ofB = name('check-b');
    await addPortal(ofB, b.tenantId, 'active', { checked: '3 hours', failing: '3 hours' });
    const before = await rowsOf(b.tenantId);
    for (const hostname of [name('check-unknown'), a.host, ofB, b.host]) {
      for (const ok of [true, false]) {
        expect(await refusal(api.portal_domain_check_record(a.tenantId, hostname, ok))).toBe(
          'DOMAIN_NOT_FOUND:DOMAIN_NOT_FOUND',
        );
      }
    }
    const raw = asClient('select platform_api.portal_domain_check_record($1::uuid, $2, null)', [
      b.tenantId,
      ofB,
    ]);
    expect(await refusal(raw)).toBe('P0001:DOMAIN_NOT_FOUND');
    expect(await rowsOf(b.tenantId)).toEqual(before);
  });
});

describe('portal_domain_deactivate', () => {
  it('deletes the tenant’s name, which is then free', async () => {
    const hostname = name('gone');
    const next = await createTestTenant();
    await addPortal(hostname, a.tenantId, 'active');
    expect(await api.portal_domain_deactivate(a.tenantId, hostname)).toBeUndefined();
    expect(await holders(hostname)).toEqual({ workspace: 0, portal: 0 });
    expect(await api.portal_domain_resolve(hostname)).toBeNull();
    expect(await api.portal_domain_request(next.tenantId, hostname)).toEqual([
      expect.objectContaining({ hostname, status: 'pending' }),
    ]);
  });

  it("refuses an unknown name, a workspace name, null, and A's id with B's names; nothing is deleted", async () => {
    const held = name('deact-held');
    const verifying = name('deact-verifying');
    const customOfA = name('deact-custom');
    await addPortal(held, b.tenantId, 'active');
    await addPortal(verifying, b.tenantId, 'pending', { requested: '8 days' });
    await addCustom(customOfA, a.tenantId);
    const before = await rowsOf(b.tenantId);
    for (const hostname of [name('deact-unknown'), held, verifying, b.host, customOfA, a.host]) {
      expect(await refusal(api.portal_domain_deactivate(a.tenantId, hostname)), hostname).toBe(
        'DOMAIN_NOT_FOUND:DOMAIN_NOT_FOUND',
      );
    }
    const raw = asClient('select platform_api.portal_domain_deactivate($1::uuid, null)', [
      a.tenantId,
    ]);
    expect(await refusal(raw)).toBe('P0001:DOMAIN_NOT_FOUND');
    expect(await rowsOf(b.tenantId)).toEqual(before);
    expect(await holders(customOfA)).toEqual({ workspace: 1, portal: 0 });
    // The names stay taken: A cannot request them.
    for (const hostname of [held, verifying]) {
      expect(await refusal(api.portal_domain_request(a.tenantId, hostname))).toBe(
        'HOSTNAME_TAKEN:HOSTNAME_TAKEN',
      );
    }
  });
});

describe('portal_domain_due', () => {
  it('pending names, and active ones checked 60 minutes ago or more, never, or failing 48 hours; oldest first; only the tenant’s', async () => {
    const [t, other] = await Promise.all([createTestTenant(), createTestTenant()]);
    const names = {
      pendingNew: name('due-pending-new'),
      pendingOld: name('due-pending-old'),
      neverChecked: name('due-never'),
      checkedRecently: name('due-recent'),
      checkedHourAgo: name('due-hour'),
      failingLong: name('due-failing'),
    };
    await addPortal(names.pendingNew, t.tenantId, 'pending', { requested: '1 hour' });
    await addPortal(names.pendingOld, t.tenantId, 'pending', { requested: '8 days' });
    await addPortal(names.neverChecked, t.tenantId, 'active', { requested: '2 days' });
    await addPortal(names.checkedRecently, t.tenantId, 'active', {
      requested: '3 days',
      checked: '10 minutes',
    });
    await addPortal(names.checkedHourAgo, t.tenantId, 'active', {
      requested: '4 days',
      checked: '61 minutes',
    });
    await addPortal(names.failingLong, t.tenantId, 'active', {
      requested: '5 days',
      checked: '5 minutes',
      failing: '49 hours',
    });
    await addPortal(name('due-other'), other.tenantId, 'pending', { requested: '9 days' });
    await addCustom(name('due-custom'), t.tenantId);
    const due = await api.portal_domain_due(t.tenantId);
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
    expect((await api.portal_domain_due(other.tenantId)).map((d) => d.hostname)).toEqual([
      name('due-other'),
    ]);
    expect(await api.portal_domain_due(newId())).toEqual([]);
  });
});

describe('one hostname, one table, also under concurrency', () => {
  // Tenants of their own: the rounds must not reach the limit of 5 of a tenant of other cases.
  let c: TestTenant;
  let d: TestTenant;
  beforeAll(async () => {
    [c, d] = await Promise.all([createTestTenant(), createTestTenant()]);
  });
  type Call = { fn: 'domain_request' | 'portal_domain_request'; tenantId: () => string };
  const callText = (fn: Call['fn']) => `select * from platform_api.${fn}($1::uuid, $2::text)`;

  /**
   * Connection 1 requests the name in an open transaction; connection 2 requests it and waits on
   * the hostname's lock (seen in pg_locks); connection 1 commits; connection 2's outcome.
   */
  async function race(first: Call, second: Call, hostname: string): Promise<string> {
    return withConn('client', 'platform', async (c1) => {
      await c1.query('begin');
      let open = true;
      try {
        await c1.query(callText(first.fn), [first.tenantId(), hostname]);
        let seen: (pid: number) => void = () => {};
        const pid = new Promise<number>((resolve) => {
          seen = resolve;
        });
        const outcome = withConn('client', 'platform', async (c2) => {
          const [me] = await c2.query('select pg_backend_pid() as pid');
          seen(Number(me?.pid));
          return c2.query(callText(second.fn), [second.tenantId(), hostname]).then(
            () => 'ok',
            (e: { code?: string; message?: string }) => `${e.code}:${e.message}`,
          );
        });
        const waiting = await pid;
        await pollUntil(
          async () =>
            (
              await asMigrator(
                `select 1 from pg_catalog.pg_locks
                  where pid = $1 and locktype = 'advisory' and not granted`,
                [waiting],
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

  const pairings: [string, Call, Call, { workspace: number; portal: number }][] = [
    [
      'workspace then portal',
      { fn: 'domain_request', tenantId: () => c.tenantId },
      { fn: 'portal_domain_request', tenantId: () => d.tenantId },
      { workspace: 1, portal: 0 },
    ],
    [
      'portal then portal, two tenants',
      { fn: 'portal_domain_request', tenantId: () => c.tenantId },
      { fn: 'portal_domain_request', tenantId: () => d.tenantId },
      { workspace: 0, portal: 1 },
    ],
    [
      'portal then workspace',
      { fn: 'portal_domain_request', tenantId: () => d.tenantId },
      { fn: 'domain_request', tenantId: () => c.tenantId },
      { workspace: 0, portal: 1 },
    ],
  ];

  it.each(pairings)(
    '%s: the second request waits, then gets HOSTNAME_TAKEN (3 rounds)',
    async (label, first, second, held) => {
      const slug = label.replaceAll(/[^a-z]+/g, '-');
      for (let round = 1; round <= 3; round++) {
        const hostname = name(`race-${slug}-${round}`);
        expect(await race(first, second, hostname)).toBe('P0001:HOSTNAME_TAKEN');
        expect(await holders(hostname)).toEqual(held);
      }
      // The portal names the rounds left are released, so the limit of 5 is not reached.
      await asMigrator(`delete from platform.portal_domains where hostname like $1`, [
        `race-${slug}-%.pd${run}.example.test`,
      ]);
    },
  );
});

describe('the functions and their grants', () => {
  it('are SECURITY DEFINER, owned by erp_migrator, pg_temp last, executable by both app roles only', async () => {
    const fns = [
      'domain_request',
      'portal_domain_activate',
      'portal_domain_check_record',
      'portal_domain_deactivate',
      'portal_domain_due',
      'portal_domain_request',
      'portal_domain_resolve',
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

describe('the reserved subdomain portal', () => {
  it('is in platform.reserved_subdomains, in RESERVED_SUBDOMAINS and refused by isReservedSubdomain', async () => {
    const [row] = await asMigrator(
      `select (select count(*)::int from platform.reserved_subdomains where name = 'portal') as n,
              platform.subdomain_reserved('portal') as reserved,
              (select count(*)::int from platform.tenants where subdomain = 'portal') as tenants`,
    );
    expect(row).toEqual({ n: 1, reserved: true, tenants: 0 });
    expect(RESERVED_SUBDOMAINS).toContain('portal');
    expect(isReservedSubdomain('portal')).toBe(true);
  });
});
