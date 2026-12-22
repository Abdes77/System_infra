// What is asked per kind of object, `FROM` where, and with which fields (Q41.611, and `listObjects` in
// docs/research/advertising-wire-google.md).
import type { WireObjectKind } from '../wire.ts';

/** What one request reads. An asset group is read for the kind `ad_group` and for `ad`. */
export type Stage = WireObjectKind | 'asset_group';

interface Source {
  from: string;
  /** Google's number of the object. */
  id: string;
  fields: readonly string[];
  status: string;
  /** What is below a removed parent can still say `ENABLED` (C4). */
  parentStatus: readonly string[];
}

export const SOURCES: Readonly<Record<Stage, Source>> = {
  campaign: {
    from: 'campaign',
    id: 'campaign.id',
    fields: [
      'campaign.name',
      'campaign.end_date_time',
      'campaign_budget.amount_micros',
      'campaign_budget.total_amount_micros',
      'campaign_budget.period',
      'campaign_budget.explicitly_shared',
      'campaign_budget.reference_count',
    ],
    status: 'campaign.status',
    parentStatus: [],
  },
  ad_group: {
    from: 'ad_group',
    id: 'ad_group.id',
    fields: ['ad_group.id', 'ad_group.name'],
    status: 'ad_group.status',
    parentStatus: ['campaign.status'],
  },
  asset_group: {
    from: 'asset_group',
    id: 'asset_group.id',
    fields: [
      'asset_group.id',
      'asset_group.name',
      'asset_group.primary_status',
      'asset_group.primary_status_reasons',
      'asset_group.final_urls',
      'asset_group.final_url_suffix',
    ],
    status: 'asset_group.status',
    parentStatus: ['campaign.status'],
  },
  ad: {
    from: 'ad_group_ad',
    id: 'ad_group_ad.ad.id',
    fields: [
      'ad_group.id',
      'ad_group_ad.ad.id',
      'ad_group_ad.ad.name',
      'ad_group_ad.ad.final_urls',
      'ad_group_ad.ad.final_url_suffix',
      'ad_group_ad.policy_summary.approval_status',
      'ad_group_ad.policy_summary.review_status',
      'ad_group_ad.policy_summary.policy_topic_entries',
    ],
    status: 'ad_group_ad.status',
    parentStatus: ['ad_group.status', 'campaign.status'],
  },
  keyword: {
    from: 'keyword_view',
    id: 'ad_group_criterion.criterion_id',
    fields: [
      'ad_group.id',
      'ad_group_criterion.criterion_id',
      'ad_group_criterion.negative',
      'ad_group_criterion.keyword.text',
      'ad_group_criterion.keyword.match_type',
      'ad_group_criterion.approval_status',
      'ad_group_criterion.disapproval_reasons',
      'ad_group_criterion.final_urls',
    ],
    status: 'ad_group_criterion.status',
    parentStatus: ['ad_group.status', 'campaign.status'],
  },
};

/** Our id of a campaign holds its budget and its kind, so every query reads both. */
const CAMPAIGN_ID = ['id', 'campaign_budget', 'advertising_channel_type'].map(
  (field) => `campaign.${field}`,
);

export function fieldsOf(stage: Stage, withParents = false): string[] {
  const { fields, status, parentStatus } = SOURCES[stage];
  return [...CAMPAIGN_ID, ...fields, status, ...(withParents ? parentStatus : [])];
}
