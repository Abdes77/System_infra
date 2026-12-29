// The online step 0100_launch_tenant_domain_hosts (tools/domains/backfill.ts, item 1.11): every
// tenant gets `<subdomain>.<TENANT_DOMAIN>` as an active subdomain row and that host in its
// organization's metadata; nothing happens when the two domains are equal; without
// `TENANT_DOMAIN` it throws on a database that is not local (so the step is not marked done);
// it resumes after a stop and a second run changes nothing. Runs through the real runner with
// bookkeeping in a scratch schema; the step only touches the tenants of this file (the others
// belong to tests running at the same time). The runner's walk reads only this file's tenants
// (`owned`): every active tenant of the shared database would make each walk, with a cursor write
// per tenant, as long as what the other files left there, and the cases would race the test time
// limit against them (docs/DECISIONS.md, "Chain C test repairs 2").
import { randomBytes } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { OnlineStep, OnlineStepContext } from '../../../packages/db/src/contract.ts';
import { runOnline } from '../../../packages/db/src/online.ts';
import { closeConnections, createTestTenant, withConn } from '../../../packages/db/src/testing.ts';
import { backfillTenantDomainHosts, type TenantDomainBackfill } from '../backfill.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** The tenants this file made; the runner's walk sees these and no others. */
const owned = vi.hoisted(() => ({ ids: [] as string[] }));

// `sweep_tenants` answers from `owned`: each id is read through the real function (the smallest
// active id above the one just below it is the id itself while it is active), so the runner
// still walks in pages through the platform API and writes its cursor after every tenant, but
// never reads a tenant of another file (the pattern of packages/server/test/background/cron.test.ts).
vi.mock('../../../packages/db/src/platform-api.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../packages/db/src/platform-api.ts')>();
  /** The UUID just below `id`, in the order of `sweep_tenants`. */
  const below = (id: string): string => {
    const hex = (BigInt(`0x${id.replaceAll('-', '')}`) - 1n).toString(16).padStart(32, '0');
    const parts = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20)];
    return [...parts, hex.slice(20)].join('-');
  };
  return {
    ...real,
    platformApi(...args: Parameters<typeof real.platformApi>) {
      const api = real.platformApi(...args);
      return {
        ...api,
        async sweep_tenants(after: string | null, limit: number): Promise<string[]> {
          const page: string[] = [];
          for (const id of [...owned.ids].sort()) {
            if (page.length === limit) break;
            if (after !== null && id <= after) continue;
            const [found] = await api.sweep_tenants(below(id), 1);
            if (found === id) page.push(id);
          }
          return page;
        },
      };
    },
  };
});

/** `createTestTenant`, with the tenant added to `owned`. */
async function ownTenant() {
  const t = await createTestTenant();
  owned.ids.push(t.tenantId);
  return t;
}

const STEP_ID = '0100_launch_tenant_domain_hosts';
let meta: string | undefined;

afterEach(async () => {
  const schema = meta;
  meta = undefined;
  if (schema) {
    await withConn('migrator', 'platform', (c) =>
      c.query(`drop schema if exists ${schema} cascade`),
    );
  }
});

/** A tenant with an organization whose metadata names its current host. */
async function tenantWithOrganization(extra: Record<string, unknown> = {}) {
  const t = await ownTenant();
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into auth.organization (id, name, slug, created_at, metadata)
       values ($1::uuid, $2, $3, now(), $4)`,
      [t.tenantId, `Org ${t.subdomain}`, t.subdomain, JSON.stringify({ host: t.host, ...extra })],
    ),
  );
  return t;
}

const rowsOf = (tenantId: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query<{ hostname: string; kind: string; status: string }>(
      `select hostname, kind, status from platform.tenant_domains
        where tenant_id = $1::uuid order by hostname`,
      [tenantId],
    ),
  );

const metadataOf = async (tenantId: string): Promise<Record<string, unknown> | null> => {
  const [row] = await withConn('migrator', 'platform', (c) =>
    c.query<{ metadata: string | null }>('select metadata from auth.organization where id = $1', [
      tenantId,
    ]),
  );
  return row?.metadata ? JSON.parse(row.metadata) : null;
};

/**
 * Runs the step through `runOnline` on the tenants `mine` only. `crashAt` stops the run when it
 * reaches that tenant, before the step works on it.
 */
async function runStep(
  env: Record<string, string | undefined>,
  mine: string[],
  crashAt?: string,
): Promise<{ result: TenantDomainBackfill | undefined; error: unknown }> {
  let result: TenantDomainBackfill | undefined;
  const visited: string[] = [];
  const step: OnlineStep = {
    id: STEP_ID,
    async run(ctx) {
      const only: OnlineStepContext = {
        ...ctx,
        forEachTenant: (fn) =>
          ctx.forEachTenant(async (db, tenantId) => {
            visited.push(tenantId);
            if (!mine.includes(tenantId)) return; // tenants of other tests
            if (tenantId === crashAt) throw new Error('interrupted');
            await fn(db, tenantId);
          }),
      };
      result = await backfillTenantDomainHosts(only);
    },
  };
  meta ??= `meta_td_${randomBytes(4).toString('hex')}`;
  let error: unknown;
  try {
    await runOnline({ env, schema: meta, steps: [step], log: () => {} });
  } catch (failure) {
    error = failure;
  }
  // The walk was narrowed: it visited no tenant but this file's.
  expect(visited.filter((id) => !owned.ids.includes(id))).toEqual([]);
  return { result, error };
}

const isDone = async (): Promise<boolean> => {
  const [row] = await withConn('migrator', 'platform', (c) =>
    c.query<{ status: string }>(`select status from ${meta}.online_steps where id = $1`, [STEP_ID]),
  );
  return row?.status === 'done';
};

/** The test environment with the two domain variables set as given (undefined: removed). */
function envWith(domains: { APP_DOMAIN?: string; TENANT_DOMAIN?: string }) {
  const env: Record<string, string | undefined> = { ...process.env };
  delete env.TENANT_DOMAIN;
  delete env.APP_DOMAIN;
  return { ...env, ...domains };
}

describe('0100_launch_tenant_domain_hosts', () => {
  let tenantDomain: string;
  beforeAll(() => {
    expect(process.env.TENANT_DOMAIN ?? '', 'the test environment sets no TENANT_DOMAIN').toBe('');
    tenantDomain = `ws-${randomBytes(3).toString('hex')}.example`;
  });

  it('adds <subdomain>.<TENANT_DOMAIN> and sets the host in the metadata; the old row stays', async () => {
    const a = await tenantWithOrganization({ other: 'kept' });
    const b = await ownTenant(); // no organization
    const env = envWith({ APP_DOMAIN: 'erp.test:3000', TENANT_DOMAIN: `${tenantDomain}:3000` });
    const { result, error } = await runStep(env, [a.tenantId, b.tenantId]);
    expect(error).toBeUndefined();
    expect(result).toEqual({ skipped: null, rowsAdded: 2, metadataSet: 1 });
    expect(await isDone()).toBe(true);
    for (const t of [a, b]) {
      expect(await rowsOf(t.tenantId)).toEqual(
        [
          { hostname: t.host, kind: 'subdomain', status: 'active' },
          { hostname: `${t.subdomain}.${tenantDomain}`, kind: 'subdomain', status: 'active' },
        ].sort((x, y) => x.hostname.localeCompare(y.hostname)),
      );
    }
    expect(await metadataOf(a.tenantId)).toEqual({
      host: `${a.subdomain}.${tenantDomain}`,
      other: 'kept',
    });
  });

  it('does nothing when the two domains are equal', async () => {
    const a = await tenantWithOrganization();
    const before = await rowsOf(a.tenantId);
    const env = envWith({ APP_DOMAIN: 'Same.Example', TENANT_DOMAIN: 'same.example:443' });
    const { result, error } = await runStep(env, [a.tenantId]);
    expect(error).toBeUndefined();
    expect(result).toEqual({ skipped: 'domains-equal', rowsAdded: 0, metadataSet: 0 });
    expect(await rowsOf(a.tenantId)).toEqual(before);
    expect(await metadataOf(a.tenantId)).toEqual({ host: a.host });
  });

  it('without TENANT_DOMAIN: does nothing on a local database, throws on another and is not done', async () => {
    const a = await tenantWithOrganization();
    const before = await rowsOf(a.tenantId);
    const local = envWith({ APP_DOMAIN: 'erp.test' });
    const quiet = await runStep(local, [a.tenantId]);
    expect(quiet.error).toBeUndefined();
    expect(quiet.result).toEqual({ skipped: 'no-tenant-domain', rowsAdded: 0, metadataSet: 0 });
    expect(await rowsOf(a.tenantId)).toEqual(before);

    // The same with the platform URL on a hosted name: the step is not reached through
    // `runOnline` (its connection would fail), so its context is built here, with the test
    // database's platform functions behind it.
    const ctx = {
      env: {
        MIGRATOR_PLATFORM_DATABASE_URL: 'postgres://erp_migrator:x@db.example.com:5432/erp',
        MIGRATOR_TENANT_DATABASE_URL: 'postgres://erp_migrator:x@db.example.com:5432/erp',
        APP_DOMAIN: 'erp.example',
      },
      platform: {
        sweep_tenants: async () => [a.tenantId],
      },
      state: null,
      saveState: async () => {},
      forEachTenant: async () => {
        throw new Error('no tenant may be visited');
      },
    } as unknown as OnlineStepContext;
    await expect(backfillTenantDomainHosts(ctx)).rejects.toThrow(/TENANT_DOMAIN is not set/);
    // With no active tenant there is nothing to do, also on a hosted database.
    const empty = { ...ctx, platform: { sweep_tenants: async () => [] } } as OnlineStepContext;
    expect(await backfillTenantDomainHosts(empty)).toEqual({
      skipped: 'no-tenant-domain',
      rowsAdded: 0,
      metadataSet: 0,
    });
    expect(await rowsOf(a.tenantId)).toEqual(before);
  });

  it('a throw of the step leaves it not done; it resumes after a stop and a second run changes nothing', async () => {
    const made = await Promise.all([1, 2, 3].map(() => tenantWithOrganization()));
    const mine = made.map((t) => t.tenantId).sort();
    const env = envWith({ APP_DOMAIN: 'erp.test', TENANT_DOMAIN: tenantDomain });
    const wanted = (id: string) => {
      const t = made.find((x) => x.tenantId === id);
      return `${t?.subdomain}.${tenantDomain}`;
    };
    const has = async (id: string) =>
      (await rowsOf(id)).some((r) => r.hostname === wanted(id) && r.status === 'active');

    const stopped = await runStep(env, mine, mine[2]);
    expect(String(stopped.error)).toContain('interrupted');
    expect(await isDone()).toBe(false);
    expect([await has(mine[0] ?? ''), await has(mine[1] ?? ''), await has(mine[2] ?? '')]).toEqual([
      true,
      true,
      false,
    ]);

    const resumed = await runStep(env, mine);
    expect(resumed.error).toBeUndefined();
    // Only the tenant the stop left behind is worked on.
    expect(resumed.result).toEqual({ skipped: null, rowsAdded: 1, metadataSet: 1 });
    expect(await isDone()).toBe(true);
    for (const id of mine) {
      expect(await has(id)).toBe(true);
      expect((await metadataOf(id))?.host).toBe(wanted(id));
    }
    const after = await Promise.all(mine.map((id) => rowsOf(id)));

    // A second, complete run (a fresh bookkeeping schema) changes nothing.
    await withConn('migrator', 'platform', (c) => c.query(`drop schema ${meta} cascade`));
    meta = undefined;
    const again = await runStep(env, mine);
    expect(again.error).toBeUndefined();
    expect(again.result).toEqual({ skipped: null, rowsAdded: 0, metadataSet: 0 });
    expect(await Promise.all(mine.map((id) => rowsOf(id)))).toEqual(after);
  });

  it('a stopped run is not finished under another TENANT_DOMAIN, or without one', async () => {
    const made = await Promise.all([1, 2, 3].map(() => tenantWithOrganization()));
    const mine = made.map((t) => t.tenantId).sort();
    const other = `ws-${randomBytes(3).toString('hex')}.example`;
    const env = envWith({ APP_DOMAIN: 'erp.test', TENANT_DOMAIN: `${tenantDomain}:3000` });
    const hostsOf = async (id: string) => (await rowsOf(id)).map((r) => r.hostname);
    const subdomainOf = (id: string) => made.find((t) => t.tenantId === id)?.subdomain;

    const stopped = await runStep(env, mine, mine[1]);
    expect(String(stopped.error)).toContain('interrupted');
    expect(await hostsOf(mine[0] ?? '')).toContain(`${subdomainOf(mine[0] ?? '')}.${tenantDomain}`);

    // Continued with another domain, the pass would end after the tenants the stop left behind:
    // the first tenant would never get `<subdomain>.<other>`, and the step would be done.
    for (const changed of [
      envWith({ APP_DOMAIN: 'erp.test', TENANT_DOMAIN: other }),
      envWith({ APP_DOMAIN: 'erp.test' }), // none, on a local database: "nothing to do"
      envWith({ APP_DOMAIN: 'erp.test', TENANT_DOMAIN: 'erp.test' }), // equal: "nothing to do"
    ]) {
      const refused = await runStep(changed, mine);
      expect(String(refused.error)).toContain(`began with TENANT_DOMAIN=${tenantDomain}`);
      expect(await isDone()).toBe(false);
    }
    for (const id of mine) {
      expect(await hostsOf(id)).not.toContain(`${subdomainOf(id)}.${other}`);
    }
    // No row was added by the refused runs: only the first tenant has its new host so far.
    expect(await hostsOf(mine[1] ?? '')).toHaveLength(1);

    // With the value it began with (case, port and a trailing dot do not count) it finishes.
    const resumed = await runStep(
      envWith({ APP_DOMAIN: 'erp.test', TENANT_DOMAIN: `${tenantDomain.toUpperCase()}.:443` }),
      mine,
    );
    expect(resumed.error).toBeUndefined();
    expect(resumed.result).toEqual({ skipped: null, rowsAdded: 2, metadataSet: 2 });
    expect(await isDone()).toBe(true);
    for (const id of mine) {
      expect(await hostsOf(id)).toContain(`${subdomainOf(id)}.${tenantDomain}`);
    }
  });

  it("never takes another tenant's row of the same name", async () => {
    const a = await tenantWithOrganization();
    const b = await ownTenant();
    // B holds A's future workspace host as a custom domain (made before the refusal existed).
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
         values ($1, $2::uuid, 'custom', 'active', now())`,
        [`${a.subdomain}.${tenantDomain}`, b.tenantId],
      ),
    );
    const env = envWith({ APP_DOMAIN: 'erp.test', TENANT_DOMAIN: tenantDomain });
    const { error } = await runStep(env, [a.tenantId]);
    expect(String(error)).toContain('is a row of another tenant');
    expect(await isDone()).toBe(false);
    expect((await rowsOf(a.tenantId)).map((r) => r.hostname)).toEqual([a.host]);
    expect(await metadataOf(a.tenantId)).toEqual({ host: a.host });
  });
});
