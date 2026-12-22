import type { AdsPlatform, PlanAd, PlanAdGroup, PlanCampaign, PlanLeadForm } from './model.ts';

export interface LiveObject {
  id: string;
  accountId: string;
  kind: 'campaign' | 'ad_group' | 'ad' | 'keyword' | 'lead_form';
  externalId: string;
  parentId: string | null;
  /** Made by the automation. */
  ours: boolean;
  marker: string | null;
  planId: string | null;
  planKey: string | null;
  status: 'active' | 'paused' | 'removed';
  review: 'pending' | 'approved' | 'limited' | 'rejected' | 'unknown';
  /** Who paused it last; null when it never was. */
  pausedBy: 'plan' | 'policy' | 'staff' | 'safety' | 'platform' | null;
  dailyMinor: number | null;
  endDay: string | null;
}

export type ChangeAction =
  | {
      kind: 'create_campaign';
      planKey: string;
      marker: string;
      endDay: string;
      campaign: Omit<PlanCampaign, 'adGroups'>;
    }
  | {
      kind: 'create_ad_group';
      planKey: string;
      marker: string;
      parentKey: string;
      endDay: string;
      group: Omit<PlanAdGroup, 'keywords' | 'ads'>;
    }
  | { kind: 'create_ad'; planKey: string; marker: string; parentKey: string; ad: PlanAd }
  | { kind: 'create_lead_form'; planKey: string; marker: string; form: PlanLeadForm }
  | { kind: 'create_keywords'; parentKey: string; keywords: PlanAdGroup['keywords'] }
  | { kind: 'add_negative_keywords'; objectId: string; texts: string[] }
  /** `objectId` null: the object is created by an earlier change of the same list, named by `planKey`. */
  | {
      kind: 'set_status';
      objectId: string | null;
      planKey: string | null;
      status: 'active' | 'paused' | 'removed';
    }
  | { kind: 'set_budget'; objectId: string; fromMinor: number; toMinor: number }
  | { kind: 'set_end_day'; objectId: string; fromDay: string | null; toDay: string }
  | { kind: 'set_bid'; objectId: string; bid: PlanCampaign['bid'] }
  | { kind: 'set_account_cap'; moreMinor: number };

export type ChangeBasis =
  | { kind: 'plan'; planId: string; version: number }
  | { kind: 'policy'; policyKey: string; policyVersion: number; day: string }
  | { kind: 'staff'; requestId: string }
  | { kind: 'undo'; changeId: string }
  | { kind: 'test'; testId: string }
  /** The runner's own daily work: end days, caps, resuming. */
  | { kind: 'runner'; day: string }
  /** The stop switch and the watchdog. Only lowering actions. */
  | {
      kind: 'safety';
      cause: 'stopped' | 'limit' | 'total' | 'funds' | 'blind' | 'changed_outside';
      at: string;
    };

export interface Change {
  /** changeKey(accountId, basis, action). */
  key: string;
  accountId: string;
  platform: AdsPlatform;
  action: ChangeAction;
  basis: ChangeBasis;
  /** A text code and the figures behind it. */
  reason: { code: string; figures: Readonly<Record<string, string | number>> };
}
