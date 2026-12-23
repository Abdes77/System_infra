// Test support of the origins (step TADIS05a): a tenant without any advertising, an origin row to
// change member by member, and what stands in the tables afterwards. The tenants on the CRM template
// and the helper `inChange` are those of the other suites, re-exported here. Step TADIS05b: a receipt
// of a lead with everything it can hold, and how often a tenant was written to.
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

/** The person of the attack case `leaks-13`; `box` stands for the sealed answers. */
export const PERSON = [
  'Anna Zzyzx',
  'zzyzx@example.com',
  '+46701234567',
  'Marker-Leak-41',
] as const;
const [name, email, phone, message] = PERSON;

export const receipt = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: newId(),
  platform: 'meta',
  scope_id: '510001',
  account_id: newId(),
  form_id: '520001',
  external_lead_id: newId(),
  submission_key: '',
  platform_at: '2026-03-10T09:00:00.000Z',
  seen_at: '2026-03-10T09:01:00.000Z',
  ...over,
});
export const fieldsBox = { name, email, phone, message };
export const leftBox = { message };
export const personKeys = [email, phone];

/**
 * Inserts rows of one tenant table as a caller of the app does; answers how many were new. What
 * stands already under the same key stays (`on conflict do nothing`), as a second read offers it.
 */
export const insertRows = (db: TenantDb, table: string, rows: Record<string, unknown>[]) =>
  inChange(db, async (tx) => {
    const columns = Object.keys(rows[0] ?? {});
    const written = await tx.query(
      `insert into tenant.${table} (tenant_id, ${columns.join(', ')})
       select $1::uuid, ${columns.map((c) => `r.${c}`).join(', ')}
         from jsonb_populate_recordset(null::tenant.${table}, $2::jsonb) r
       on conflict do nothing returning 1`,
      [tx.tenantId, JSON.stringify(rows)],
    );
    return written.length;
  });

export interface ReceiptRow {
  [column: string]: unknown;
  id: string;
  state: string;
  record_id: string | null;
  command_id: string | null;
  matched: boolean | null;
}

export async function receiptOf(db: TenantDb, id: unknown): Promise<ReceiptRow | undefined> {
  const [row] = await asMigrator<ReceiptRow>(
    db.tenantId,
    'select * from tenant.ads_lead_receipts where tenant_id = $1::uuid and id = $2::uuid',
    [db.tenantId, id],
  );
  return row;
}

/** The number of audit rows and events of the tenant. */
export async function writesOf(db: TenantDb): Promise<number> {
  const [row] = await asMigrator<{ n: number }>(
    db.tenantId,
    `select ((select count(*) from tenant.audit_log) + (select count(*) from tenant.audit_log_v2)
           + (select count(*) from tenant.outbox) + (select count(*) from tenant.outbox_v2))::int as n`,
  );
  return row?.n ?? -1;
}

/** Every row of the tables of migrations 4150 and 4151, and of the audit rows and events the jobs of the origins wrote. */
export async function tracesOf(db: TenantDb): Promise<string> {
  const texts: unknown[] = [];
  for (const table of [
    'ads_lead_receipts',
    'ads_lead_scopes',
    'ads_lead_forms',
    'ads_lead_reads',
    'record_origins',
    'ads_lead_days',
  ]) {
    texts.push(await asMigrator(db.tenantId, `select t::text as row from tenant.${table} t`));
  }
  for (const table of ['audit_log', 'audit_log_v2']) {
    texts.push(
      await asMigrator(
        db.tenantId,
        `select t::text as row from tenant.${table} t where action like 'origins.%'`,
      ),
    );
  }
  for (const table of ['outbox', 'outbox_v2']) {
    texts.push(
      await asMigrator(
        db.tenantId,
        `select t::text as row from tenant.${table} t where topic like 'origins.%'`,
      ),
    );
  }
  return JSON.stringify(texts);
}
