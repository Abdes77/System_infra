// How many leads an advertisement brought per day, `tenant.ads_lead_days` (autobuild/SPEC.md
// Q41.1629). The count is part of the origin row: `writeOrigin` counts in its own transaction and
// nobody else does. It holds no personal data and stays when a record is deleted.
import type { TenantWriteTx } from '@erp/db';
import { localDay } from '@erp/money';

/** Where one lead is counted. The four ids are ours; null: not known, kept as `''`. */
export interface LeadCountKeys {
  /** `YYYY-MM-DD` in the time zone of the account (`countDay`). */
  day: string;
  platform: string;
  accountId: string | null;
  campaignId: string | null;
  adGroupId: string | null;
  adId: string | null;
}

/** The day `at` (ISO text in UTC) falls on in `timeZone`, without one in UTC. */
export function countDay(at: string, timeZone: string | null): string {
  return localDay(new Date(at), timeZone ?? 'UTC');
}

const params = (tx: TenantWriteTx, k: LeadCountKeys): string[] => [
  tx.tenantId,
  k.day,
  k.platform,
  k.accountId ?? '',
  k.campaignId ?? '',
  k.adGroupId ?? '',
  k.adId ?? '',
];

/** Adds one lead. For `writeOrigin` only, which knows that the row was not counted yet. */
export async function countLead(tx: TenantWriteTx, keys: LeadCountKeys): Promise<void> {
  await tx.query(
    `insert into tenant.ads_lead_days as d
       (tenant_id, day, platform, account_key, campaign_key, ad_group_key, ad_key, leads)
     values ($1::uuid, $2::date, $3, $4, $5, $6, $7, 1)
     on conflict (tenant_id, day, platform, account_key, campaign_key, ad_group_key, ad_key)
     do update set leads = d.leads + 1, updated_at = now()`,
    params(tx, keys),
  );
}

/**
 * Moves one lead from its old keys to new ones, when the ad of a counted row became known. False
 * and nothing written when there is no lead under the old keys: a count never falls below 0, and a
 * move never makes a lead. The caller sets `counted_day` of the row when the day is another one.
 */
export async function moveCount(
  tx: TenantWriteTx,
  from: LeadCountKeys,
  to: LeadCountKeys,
): Promise<boolean> {
  const taken = await tx.query(
    `update tenant.ads_lead_days set leads = leads - 1, updated_at = now()
      where tenant_id = $1::uuid and day = $2::date and platform = $3 and account_key = $4
        and campaign_key = $5 and ad_group_key = $6 and ad_key = $7 and leads > 0
      returning 1`,
    params(tx, from),
  );
  if (taken.length === 0) return false;
  await countLead(tx, to);
  return true;
}
