import type { AdsPlatform } from './model.ts';

export type PlanProblemCode =
  | 'shape'
  | 'key_duplicate'
  | 'account_unknown'
  | 'account_platform'
  | 'kind_not_supported'
  | 'goal_not_supported'
  | 'budget_below_minimum'
  | 'dates'
  | 'bid_not_supported'
  | 'place_missing'
  | 'place_radius'
  | 'targeting_restricted'
  | 'political_not_allowed'
  | 'facet_not_supported'
  | 'keywords_missing'
  | 'keywords_not_supported'
  | 'keyword_text'
  | 'ads_count'
  | 'text_count'
  | 'text_length'
  | 'media_missing'
  | 'media_ratio'
  | 'url'
  | 'url_domain'
  | 'lead_form_unknown'
  | 'phone_missing'
  | 'too_large'
  | 'changed_in_place'
  | 'gone_at_platform';

export interface PlanProblem {
  code: PlanProblemCode;
  /** JSON pointer. */
  path: string;
  severity: 'error' | 'warning';
  params: Readonly<Record<string, string | number>>;
}

export interface PlanContext {
  accounts: {
    id: string;
    platform: AdsPlatform;
    currency: string;
    timeZone: string;
    today: string;
  }[];
  /** The tenant's own domains. */
  domains: string[];
  /** US cents to each account currency, decimal text, for the smallest budgets. */
  usdRates: Readonly<Record<string, string>>;
}
