export type AdsPlatform = 'google' | 'meta' | 'microsoft' | 'tiktok' | 'linkedin' | 'amazon';

export type AccountOrigin = 'managed' | 'connected';

export type CampaignKind = 'search' | 'performance_max' | 'demand_gen' | 'feed' | 'product';

export type Goal = 'leads' | 'calls' | 'sales' | 'visits';

export type Category = 'housing' | 'employment' | 'credit' | 'political';

export interface AdPlan {
  version: 1;
  goal: Goal;
  /** BCP 47, the language of the texts. */
  language: string;
  /** 1 to 20. */
  campaigns: PlanCampaign[];
  /** 0 to 10. */
  leadForms: PlanLeadForm[];
}

export interface PlanCampaign {
  /** ^[a-z][a-z0-9_]{0,39}$, unique in the plan. Same key = same campaign in the next version. */
  key: string;
  /** Our account id. */
  accountId: string;
  platform: AdsPlatform;
  kind: CampaignKind;
  /** 1 to 80 characters; the marker is added by the kernel. */
  name: string;
  dailyMinor: number;
  startDay: string;
  /** The plan's own last day, or null: until the plan ends. The platform's end day is the runner's (4.5). */
  endDay: string | null;
  bid: {
    strategy: 'max_clicks' | 'max_conversions' | 'target_cost';
    targetMinor: number | null;
    maxClickMinor: number | null;
  };
  targeting: PlanTargeting;
  categories: Category[];
  localServices: boolean;
  /** ≤ 200, each 1 to 80 characters. */
  negativeKeywords: string[];
  /** 1 to 20. */
  adGroups: PlanAdGroup[];
}

export interface PlanPlace {
  /** ISO 3166-1 alpha-2. */
  country: string;
  region: string | null;
  city: string | null;
  postalCode: string | null;
  /** Only with latitude and longitude. 1 to 80. */
  radiusKm: number | null;
  latitude: number | null;
  longitude: number | null;
}

export interface PlanTargeting {
  /** 1 to 100. */
  places: PlanPlace[];
  excludedPlaces: PlanPlace[];
  languages: string[];
  ageMin: number | null;
  ageMax: number | null;
  gender: 'all' | 'female' | 'male';
  /** ≤ 50. By words; the server resolves them with `findTargets`. */
  targets: {
    facet: 'interest' | 'industry' | 'job_function' | 'seniority' | 'firm_size';
    words: string;
  }[];
}

export interface PlanAdGroup {
  key: string;
  name: string;
  /** Search: 1 to 100, else empty. */
  keywords: { text: string; match: 'exact' | 'phrase' | 'broad' }[];
  /** 1 to 6; exactly 1 for performance_max. */
  ads: PlanAd[];
}

export interface PlanAd {
  key: string;
  /** https, on a domain of the tenant. */
  finalUrl: string;
  businessName: string;
  headlines: string[];
  longHeadlines: string[];
  descriptions: string[];
  primaryTexts: string[];
  paths: string[];
  callToAction:
    | 'learn_more'
    | 'contact_us'
    | 'get_quote'
    | 'book_now'
    | 'call_now'
    | 'shop_now'
    | 'sign_up';
  images: PlanMedia[];
  logos: PlanMedia[];
  videos: PlanMedia[];
  leadFormKey: string | null;
  phone: string | null;
  productIds: string[];
}

/** A file of the tenant's own file store. */
export interface PlanMedia {
  fileId: string;
  ratio: '1:1' | '1.91:1' | '4:5' | '9:16' | '16:9';
}

export interface PlanLeadForm {
  key: string;
  accountId: string;
  name: string;
  headline: string;
  description: string;
  privacyUrl: string;
  thankYouUrl: string;
  fields: ('full_name' | 'email' | 'phone' | 'postal_code' | 'city' | 'message')[];
}
