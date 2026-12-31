// What the tests of provisioning across regions share (TS7BS12): the settings of the hosting, a
// provider that can be down or held, and what a tenant left in each database of `twoRegions`.
import { vi } from 'vitest';
import { psql } from '../../../db/test/dated/scratch.ts';
import type { TwoRegions } from '../../../db/test/regions/two-regions.ts';
import { setMockDomains } from '../../src/adapters/hosting.ts';

/** This process is the deployment of `region`, with the mock hosting and nothing in it. */
export function deployWithMockHosting(regions: TwoRegions, region: 'eu' | 'na'): void {
  for (const [name, value] of Object.entries(regions.stubWithHelpers(region))) {
    vi.stubEnv(name, value);
  }
  // Nothing of the machine's own settings reaches a case; without a token the mock answers.
  for (const name of [
    'HOSTING_API_TOKEN',
    'HOSTING_TEAM_ID',
    'HOSTING_MOCK_VERIFIED',
    'HOSTING_PROJECT_ID',
    'HOSTING_PROJECT_ID_EU',
    'HOSTING_PROJECT_ID_NA',
  ]) {
    vi.stubEnv(name, undefined);
  }
  setMockDomains({});
}

/**
 * The hosting is the provider from here on, and `answer` its status for every call (its
 * `fetch` is stubbed); returns the calls as `METHOD /path`. `mockHosting` ends it.
 */
export function providerHosting(answer: () => number | Promise<number>): string[] {
  vi.stubEnv('HOSTING_API_TOKEN', 'token-of-the-provision-test');
  vi.stubEnv('HOSTING_PROJECT_ID', 'prj_eu');
  vi.stubEnv('HOSTING_PROJECT_ID_NA', 'prj_na');
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: URL, init: RequestInit) => {
      calls.push(`${init.method ?? 'GET'} ${new URL(String(input)).pathname}`);
      const status = await answer();
      return new Response(JSON.stringify({ verified: true, misconfigured: false }), { status });
    }),
  );
  return calls;
}
export function mockHosting(): void {
  vi.stubEnv('HOSTING_API_TOKEN', undefined);
  vi.unstubAllGlobals();
}

/**
 * The tables of tenant data in `database` that hold a row of the tenant, as the superuser (past
 * row security). The platform's own schemas, which are in `main`'s database here, are left out.
 */
export function tablesNaming(database: string, tenantId: string): string[] {
  if (!/^[0-9a-f-]{36}$/.test(tenantId)) throw new Error('tablesNaming: not a tenant id');
  const found = psql(
    `with tables as materialized (
       select n.nspname, c.relname
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
         join pg_attribute a on a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped
        where c.relkind in ('r', 'p') and not c.relispartition
          and n.nspname not in ('platform', 'auth', 'staff', 'pg_catalog', 'information_schema'))
     select nspname || '.' || relname from tables
      where (xpath('/row/n/text()', query_to_xml(format(
              'select count(*) as n from %I.%I where tenant_id::text = %L',
              nspname, relname, '${tenantId}'), false, true, '')))[1]::text::int > 0
      order by 1`,
    database,
  );
  return found.split('\n').filter(Boolean);
}

/** The client's connections to `database`, each with the time of its last statement. */
export function clientSessions(database: string): string[] {
  const found = psql(
    `select pid || ' ' || coalesce(query_start::text, '') from pg_stat_activity
      where datname = '${database}' and usename = 'erp_client' order by 1`,
  );
  return found.split('\n').filter(Boolean);
}
