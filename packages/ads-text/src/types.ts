// The frozen types of ad text (design docs/design/part-41.md 14.7, word for word). `packages/ads`
// declares the same names; neither package imports the other.

export type AdsPlatform = 'google' | 'meta' | 'microsoft' | 'tiktok' | 'linkedin' | 'amazon';
export type TextKind = 'search' | 'performance_max' | 'demand_gen' | 'feed';
export type TextField =
  | 'headlines'
  | 'longHeadlines'
  | 'descriptions'
  | 'primaryTexts'
  | 'paths'
  | 'businessName';
export type Category = 'housing' | 'employment' | 'credit' | 'political';
export interface AdText {
  headlines: string[];
  longHeadlines: string[];
  descriptions: string[];
  primaryTexts: string[];
  paths: string[];
  businessName: string;
}

export interface RuleSource {
  page: string;
  read: string;
  confirmed: boolean;
}
/** One entry of src/rules/<name>.json. Data only: words are matched by the checker's own matcher. */
export type TextRule =
  | {
      id: string;
      kind: 'length';
      platform: AdsPlatform;
      textKind: TextKind;
      field: TextField;
      min: number;
      max: number;
      chars: number;
      advisedChars: number | null;
      count: 'characters' | 'double_width';
      source: RuleSource;
    }
  | {
      id: string;
      kind: 'words';
      platforms: AdsPlatform[] | 'all';
      languages: string[];
      categories: Category[] | 'all';
      words: string[];
      match: 'word' | 'phrase' | 'start';
      unlessProven: boolean;
      code: TextIssueCode;
      severity: 'error' | 'warning';
      source: RuleSource;
    }
  | {
      id: string;
      kind: 'style';
      platforms: AdsPlatform[] | 'all';
      check:
        | 'exclamation'
        | 'capitals'
        | 'repeated_punctuation'
        | 'symbols'
        | 'phone_in_text'
        | 'url_in_text'
        | 'emoji'
        | 'duplicate';
      max: number;
      severity: 'error' | 'warning';
      source: RuleSource;
    };

export type TextIssueCode =
  | 'too_long'
  | 'too_long_advised'
  | 'too_few'
  | 'too_many'
  | 'empty'
  | 'not_supported'
  | 'exclamation'
  | 'capitals'
  | 'repeated_punctuation'
  | 'symbols'
  | 'phone_in_text'
  | 'url_in_text'
  | 'emoji'
  | 'duplicate'
  | 'superlative_unproven'
  | 'guarantee'
  | 'price_unproven'
  | 'number_unproven'
  | 'health_claim'
  | 'money_claim'
  | 'personal_attribute'
  | 'discrimination'
  | 'credit_terms_missing'
  | 'political'
  | 'forbidden_product'
  | 'other_brand'
  | 'platform_name'
  | 'shocking'
  | 'control_character';
export interface TextIssue {
  code: TextIssueCode;
  severity: 'error' | 'warning';
  field: TextField;
  index: number;
  /** UTF-16 offsets. */
  from: number;
  to: number;
  ruleId: string;
  params: Readonly<Record<string, string | number>>;
}
export interface TextFacts {
  /** Claims found word for word in the knowledge base or confirmed by staff: "since 1998", "from $49". */
  proven: string[];
  /** Own names and the brands the tenant sells. */
  brands: string[];
  /** Brands that must not be named. */
  otherBrands: string[];
}
