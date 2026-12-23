// Reading how a record's person arrived (autobuild/SPEC.md Q41.1607). Who may read the record may read
// it, and nobody else: `originOf` asks the caller's own store first. There is no function that lists
// origins without a store.
import type { TenantDb, TenantReadTx } from '@erp/db';
import { ForbiddenError, NotFoundError, type RecordRow, type RecordStore } from '@erp/records';
import { isUuid, type OriginConsent } from './store.ts';

/** What a reader of the record sees. */
export interface OriginView {
  source: string;
  at: string;
  landedAt: string | null;
  platform: string | null;
  /** The names from the copy of the platform; null: not known. */
  campaign: string | null;
  adGroup: string | null;
  ad: string | null;
  utm: Record<string, string>;
  landing: string | null;
  consent: OriginConsent;
  /** Whether a click id is kept. The id itself is never answered. */
  hasClickId: boolean;
  /** How many further arrivals the record has. */
  others: number;
}

/** A whole row, for the server only. */
export interface OriginRow {
  id: string;
  typeId: string;
  recordId: string;
  source: string;
  sourceKey: string;
  isFirst: boolean;
  at: string;
  landedAt: string | null;
  platform: string | null;
  accountId: string | null;
  campaignId: string | null;
  adGroupId: string | null;
  adId: string | null;
  externalIds: Record<string, string>;
  platformLeadId: string | null;
  clickIds: Record<string, string>;
  utm: Record<string, string>;
  landing: string | null;
  referrerHost: string | null;
  country: string | null;
  consent: OriginConsent;
  /** The day this row was counted on (`count.ts`); null: it was not. */
  countedDay: string | null;
}

/** The first row before the later ones; the order of the later ones never changes. */
const ORDER = 'is_first desc, at, id';

/**
 * The first origin of a record and the number of later ones; null for a readable record without one.
 * A record the caller may not read, that is hidden, deleted, of another tenant or of nobody, and a
 * malformed id are one `NotFoundError`, thrown before any origin is read. A click id, a lead id of
 * the platform and an account number are never in the answer.
 */
export async function originOf(
  store: RecordStore,
  db: TenantDb,
  typeId: string,
  recordId: string,
): Promise<OriginView | null> {
  if (!isUuid(typeId) || !isUuid(recordId)) throw new NotFoundError();
  let record: RecordRow | null;
  try {
    record = await store.get(typeId, recordId);
  } catch (error) {
    // The store's own `NotFoundError` names an unknown type: one text for all.
    if (error instanceof ForbiddenError || error instanceof NotFoundError)
      throw new NotFoundError();
    throw error;
  }
  if (!record) throw new NotFoundError();

  type Row = Pick<OriginView, 'source' | 'platform' | 'utm' | 'landing' | 'consent' | 'others'> & {
    at: Date;
    landed_at: Date | null;
    has_click_id: boolean;
  };
  const [row] = await db.read((tx) =>
    tx.query<Row>(
      `select source, at, landed_at, platform, utm, landing, consent,
              click_ids <> '{}' as has_click_id, (count(*) over () - 1)::int as others
         from tenant.record_origins
        where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid
        order by ${ORDER} limit 1`,
      [tx.tenantId, typeId, recordId],
    ),
  );
  if (!row) return null;
  return {
    source: row.source,
    at: row.at.toISOString(),
    landedAt: row.landed_at?.toISOString() ?? null,
    platform: row.platform,
    campaign: null,
    adGroup: null,
    ad: null,
    utm: row.utm,
    landing: row.landing,
    consent: row.consent,
    hasClickId: row.has_click_id,
    others: row.others,
  };
}

/**
 * The whole rows of a record with click ids and the platform's ids, first row first, for the server
 * code that reports results to a platform. It asks nobody's rights: no procedure may hand a row, or
 * a part of one, to its caller. A malformed id has no rows.
 */
export async function originsForResults(
  tx: TenantReadTx,
  typeId: string,
  recordId: string,
): Promise<OriginRow[]> {
  if (!isUuid(typeId) || !isUuid(recordId)) return [];
  const rows = await tx.query<
    Omit<OriginRow, 'at' | 'landedAt'> & { at: Date; landedAt: Date | null }
  >(
    `select id::text as id, type_id::text as "typeId", record_id::text as "recordId", source,
            source_key as "sourceKey", is_first as "isFirst", at, landed_at as "landedAt", platform,
            account_id::text as "accountId", campaign_id::text as "campaignId",
            ad_group_id::text as "adGroupId", ad_id::text as "adId", external_ids as "externalIds",
            platform_lead_id as "platformLeadId", click_ids as "clickIds", utm, landing,
            referrer_host as "referrerHost", country, consent, counted_day::text as "countedDay"
       from tenant.record_origins
      where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid
      order by ${ORDER}`,
    [tx.tenantId, typeId, recordId],
  );
  return rows.map((row) => ({
    ...row,
    at: row.at.toISOString(),
    landedAt: row.landedAt?.toISOString() ?? null,
  }));
}
