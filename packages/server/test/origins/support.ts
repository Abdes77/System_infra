// Test support of the origins (step TADIS05a): a tenant without any advertising, an origin row to
// change member by member, and what stands in the tables afterwards. The tenants on the CRM template
// and the helper `inChange` are those of the other suites, re-exported here.
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { type OriginRow, originsForResults } from '../../src/origins/read.ts';
import { type OriginRowInput, writeOrigin } from '../../src/origins/store.ts';
import { seedTenant } from '../../src/testing.ts';
import { asMigrator, inChange, unique } from '../schedule/support.ts';

export { asMigrator, inChange };

/** A tenant with nothing: no template, no feature, no account. */
export async function plainTenant(): Promise<TenantDb> {
  const { tenantId } = await seedTenant({
    subdomain: unique('origin'),
    plan: 'standard',
    users: [`${unique('o')}@origins.test`],
  });
  return getTenantDb(tenantId);
}

/** An arrival at a website, of a new record and a new source key, with everything it can hold. */
export function arrival(over: Partial<OriginRowInput> = {}): OriginRowInput {
  return {
    typeId: newId(),
    recordId: newId(),
    source: 'ad_form',
    sourceKey: newId(),
    at: '2026-03-10T09:00:00.000Z',
    landedAt: '2026-03-10T08:55:00.000Z',
    platform: null,
    accountId: null,
    campaignId: null,
    adGroupId: null,
    adId: null,
    externalIds: {},
    platformLeadId: null,
    clickIds: { gclid: 'g-111' },
    utm: { source: 'search', medium: 'cpc', campaign: 'spring', term: 'shoes', content: 'blue' },
    landing: 'www.example.com/offer',
    referrerHost: 'search.example.org',
    country: 'SE',
    consent: 'granted',
    timeZone: null,
    ...over,
  };
}

/** `writeOrigin` in a change of its own. */
export const write = (db: TenantDb, row: OriginRowInput) =>
  inChange(db, (tx) => writeOrigin(tx, row));

export const rowsOf = (
  db: TenantDb,
  { typeId, recordId }: { typeId: string; recordId: string },
): Promise<OriginRow[]> => db.read((tx) => originsForResults(tx, typeId, recordId));

/** The payloads of the events `origin.consent.changed` of the tenant, oldest first. */
export async function consentEvents(db: TenantDb): Promise<unknown[]> {
  const rows = await asMigrator<{ payload: unknown }>(
    db.tenantId,
    `select payload from (select id, topic, payload from tenant.outbox
       union all select id, topic, payload from tenant.outbox_v2) o
      where topic = 'origin.consent.changed' order by id`,
  );
  return rows.map((r) => r.payload);
}

/** Every origin, count, audit row and event of the tenant as one text, to search for a value. */
export async function everythingOf(db: TenantDb): Promise<string> {
  const tables = ['record_origins', 'ads_lead_days', 'audit_log', 'audit_log_v2'];
  const texts = [];
  for (const table of [...tables, 'outbox', 'outbox_v2']) {
    texts.push(await asMigrator(db.tenantId, `select t::text as row from tenant.${table} t`));
  }
  return JSON.stringify(texts);
}

export interface CountRow {
  day: string;
  platform: string;
  keys: string[];
  leads: number;
}

/** The tenant's counts of leads, by day and platform. */
export const countsOf = (db: TenantDb): Promise<CountRow[]> =>
  db.read((tx) =>
    tx.query<CountRow & Record<string, unknown>>(
      `select day::text as day, platform, leads,
              jsonb_build_array(account_key, campaign_key, ad_group_key, ad_key) as keys
         from tenant.ads_lead_days where tenant_id = $1::uuid
        order by day, platform, account_key, campaign_key, ad_group_key, ad_key`,
      [tx.tenantId],
    ),
  );
