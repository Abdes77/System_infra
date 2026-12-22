import type { AdsPlatform, CampaignKind, Goal } from './model.ts';

export interface Capability {
  platform: AdsPlatform;
  kinds: readonly CampaignKind[];
  goals: readonly Goal[];
  bids: readonly ('max_clicks' | 'max_conversions' | 'target_cost')[];
  budgetOn: 'campaign' | 'ad_group';
  maxAdGroups: number;
  /** Smallest daily budget in US cents; other currencies: converted, rounded up. */
  minDailyUsdCents: Readonly<Partial<Record<CampaignKind, number>>>;
  spend: SpendRule;
  edits: EditRule;
  figureDelayMinutes: number;
  leadForms: boolean;
  results: boolean;
  /** The most days between click and result. */
  resultMaxAgeDays: number;
  facets: readonly string[];
  managed: {
    possible: boolean;
    /** The tenant must give access to its Page. */
    needsIdentity: boolean;
    /** The platform's own hard limit for the account. */
    hardLimit: 'cap' | 'balance' | null;
  };
  texts: Readonly<
    Partial<
      Record<CampaignKind, Partial<Record<TextField, { min: number; max: number; chars: number }>>>
    >
  >;
  media: Readonly<
    Partial<
      Record<CampaignKind, { minImages: number; minVideos: number; ratios: readonly string[] }>
    >
  >;
  sources: { page: string; read: string; confirmed: boolean }[];
}

export type TextField =
  | 'headlines'
  | 'longHeadlines'
  | 'descriptions'
  | 'primaryTexts'
  | 'paths'
  | 'businessName';

export interface SpendRule {
  /** Thousandths: 2000 = twice the budget on one day. */
  dayPerMille: number;
  period: /** startsOn: 0 Sunday, 1 Monday. */
    | { kind: 'week'; startsOn: 0 | 1 }
    /** Thousandths of a day; null: the month's own days. */
    | { kind: 'month'; fullMonthMilliDays: number | null };
  settleHours: number;
  /** Until a budget, status or end-day change works. */
  effectMinutes: number;
}

/** The platform's own hard rule, per item; `gapSeconds` between two edits of one object. */
export interface EditRule {
  maxBudgetEdits: number;
  perMinutes: number;
  gapSeconds: number;
}
