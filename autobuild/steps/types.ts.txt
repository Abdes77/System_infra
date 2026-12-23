// The public types of @erp/finder (design part 39, section 9; what section 9 leaves open was decided
// in the plan of track TLFK). Only types: every function stands in the file of its subject.

export type FinderChannel = 'email' | 'call';
export type LegalForm = 'legal_person' | 'sole_trader' | 'unknown';
/** The languages of the open countries. `nb` also answers for `no` and `nn`. */
export type FinderLanguage = 'sv' | 'fi' | 'nb' | 'fr' | 'en';

// ---------- the plan (9.1) ----------

export interface FinderPlace {
  country: string;
  region: string | null;
  city: string | null;
  postalPrefix: string | null;
  /** Around the middle of the city. 1 to 100, only with a city. */
  radiusKm: number | null;
}
export interface FinderSearch {
  key: string;
  categories: string[];
  places: FinderPlace[];
}
export interface FinderQuestion {
  key: string;
  ask: string;
  wants: 'yes' | 'no';
  weight: 1 | 2 | 3 | 4 | 5;
  must: boolean;
}
export interface FinderPlan {
  version: 1;
  /** BCP 47, language of the letters. */
  language: string;
  sellsTo: 'businesses' | 'both';
  /** 1 to 20, tried in this order. */
  searches: FinderSearch[];
  exclude: { categories: string[]; names: string[]; domains: string[] };
  /** 0 to 5. `must`: a wrong or missing answer makes the prospect unfit. */
  questions: FinderQuestion[];
  /** 0 to 1000. Below: unfit. */
  line: number;
  offer: {
    /** At most 300 characters each. */
    what: string;
    whyThem: string;
    /** Ids of knowledge items a letter may lean on, 1 to 10. */
    facts: string[];
    /** https, on a domain of the tenant. */
    url: string;
  };
}
export type FinderPlanProblem = {
  code:
    | 'shape'
    | 'category_unknown'
    | 'place_unknown'
    | 'country_closed'
    | 'question_personal'
    | 'fact_unknown'
    | 'url_domain'
    | 'text_length'
    | 'too_few_places'
    | 'trade_refused';
  /** `searches[0].places[2].country`; the whole plan: the empty text. */
  path: string;
  severity: 'error' | 'warning';
};
/** What the check needs to know from outside. */
export interface FinderPlanContext {
  /** Every category of the catalogue. */
  categories: readonly string[];
  /** Countries open for a channel in use: `openCountries(channels)`. */
  openCountries: readonly string[];
  /** The tenant's domains, as host names; compared with `sameOwnDomain`. */
  domains: readonly string[];
  /** Ids of the knowledge items that exist. */
  facts: readonly string[];
  /** Per search and place, whether the catalogue knows it; null: not asked. */
  knownPlaces: readonly (readonly boolean[])[] | null;
  /** Different places that all searches find together; null: not counted. */
  matching: number | null;
}

// ---------- same business ----------

export interface BusinessFacts {
  /** A web address or a host name. */
  site: string | null;
  phone: string | null;
  name: string | null;
  postalCode: string | null;
  /** ISO 3166, two capital letters: the country a number without `+` is read in. */
  country: string | null;
  email: string | null;
}
/** One version of the rules, never changed once it was used. */
export interface KeyRules {
  version: number;
  /** The exact version of `tldts` these keys are made with, for ever. */
  tldts: string;
  /** The same of `libphonenumber-js`. */
  phoneLib: string;
  /** Registered domains that many businesses share: no domain key. */
  sharedDomains: readonly string[];
  /** Legal endings of all countries together, folded, removed from a name. */
  endings: readonly string[];
}

// ---------- legal form and address ----------

export interface LegalFormFacts {
  name: string;
  country: string;
  /** The form's code in a public register (Norway: `AS`, `ENK`), or null. */
  registerForm: string | null;
  /** Numbers of a register found on the website, as written there. */
  numbers: readonly string[];
}
export type AddressKind = 'general' | 'personal';

// ---------- the share (9.3) ----------

export interface ShareFacts {
  staffBp: number | null;
  /** From results (TLFN); null: the table. */
  measuredBp: number | null;
  running: boolean;
  sellsTo: 'businesses' | 'both' | 'households';
  confirmedByStaff: boolean;
  /** Only channels whose adapter is ready. */
  channels: FinderChannel[];
  openCountries: number;
  matching: number;
  /** min(budget in force, ceiling) × paid days ÷ days of the month; 0 without prepaid money. */
  monthBudgetMinor: number;
  priceMinor: number;
  monthCapacity: number;
}
/** The numbers of the table of design 4.2, in basis points and counts. */
export interface ShareRule {
  businessesBp: number;
  bothBp: number;
  /** The most while only the AI says whom the tenant sells to. */
  aiBp: number;
  minPlaces: number;
  minApproaches: number;
}

// ---------- the money (design 4.3) ----------

export interface ShareHold {
  approachId: string;
  minor: number;
  state: 'reserved' | 'charged' | 'released' | 'lost';
}
/** One row: a tenant's share in one UTC month. Money in minor units. */
export interface ShareState {
  /** `YYYY-MM`, UTC. */
  month: string;
  /**
   * `stopped`: until a new start or the end of the month. `closing`: the month is over, a hold is
   * open or something is not booked. The database keeps both as open rows; their amounts are such
   * that `guardView` asks for no phase but `closed`.
   */
  phase: 'open' | 'stopped' | 'closing' | 'closed';
  plannedMinor: number;
  wantedMinor: number;
  grantedMinor: number;
  /** The sum of the holds that are `reserved`. */
  reservedMinor: number;
  /** The sum of the holds that are `charged`. */
  chargedMinor: number;
  bookedMinor: number;
  holds: readonly ShareHold[];
}
/** What the two bounds of design 4.3 are made of. */
export interface GrantFacts {
  /** Paid days of the row's month; 0: its money is not there. */
  paidDays: number;
  budgetMinor: number;
  /** null: no ceiling. */
  ceilingMinor: number | null;
  /**
   * Sum over the advertising accounts of max(limit, spent and still to be spent this month). No
   * account: 0. Not known: null.
   */
  accountsMinor: number | null;
  /** Money received as the ledger shows it: every booking has lowered it already. */
  receivedMinor: number;
  /** What the managed accounts have spent and can still spend up to their end days; null: not known. */
  committedMinor: number | null;
  /**
   * `openMinor` of `guardView` over the tenant's other rows, with `paidDays` without this row's
   * month: else that month would count as a paid one without a row, so twice.
   */
  othersOpenMinor: number;
}
export type ShareEvent =
  /** The month's money came: both amounts are made anew. */
  | { type: 'paid'; paidDays: number; plannedMinor: number; wantedMinor: number }
  /** A new decision. Lower: at once. Higher: only `planned` rises. */
  | { type: 'plan'; plannedMinor: number }
  /** A raise begins: `wanted` rises, never above `planned`. */
  | { type: 'want'; wantedMinor: number }
  | { type: 'grant'; facts: GrantFacts }
  | { type: 'hold'; approachId: string; priceMinor: number; paidDays: number }
  | { type: 'charge'; approachId: string }
  | { type: 'release'; approachId: string }
  /** Nobody knows whether the letter went: never charged. */
  | { type: 'lose'; approachId: string }
  /** `minor`: what the ledger really wrote. */
  | { type: 'book'; minor: number }
  /** The old month's row at 12:00 UTC on the first. */
  | { type: 'close' }
  | { type: 'stop' }
  | { type: 'funds_fell'; facts: GrantFacts }
  | { type: 'budget_fell'; facts: GrantFacts }
  | { type: 'ceiling_fell'; facts: GrantFacts }
  /** The new month's row at 12:00 UTC on the first: decided anew. */
  | { type: 'month_turned'; plannedMinor: number };
export type ShareRefusal =
  | 'closed'
  | 'not_running'
  | 'not_paid'
  | 'price_not_set'
  | 'share_used'
  | 'already_charged'
  | 'already_lost'
  | 'no_hold'
  | 'unknown'
  | 'above_charged'
  | 'bad_amount';

// ---------- score and order ----------

/** By the question's key. A key that is missing counts as `unknown`. */
export type Answers = Readonly<Record<string, 'yes' | 'no' | 'unknown'>>;

// ---------- the approach guard (9.4) ----------

export interface ApproachCase {
  channel: FinderChannel;
  /** From address, telephone, domain; empty: unknown. */
  countries: string[];
  legalForm: LegalForm;
  /** E-mail only. */
  address: { kind: AddressKind; domainIsSite: boolean } | null;
  evidence: { url: string; seenOn: string } | null;
  siteSaysNo: boolean;
  today: string;
}
export type ApproachNo =
  | 'not_approved'
  | 'switched_off'
  | 'stopped'
  | 'said_no'
  | 'country_unknown'
  | 'country_closed'
  | 'legal_form'
  | 'address_kind'
  | 'no_evidence'
  | 'dead'
  | 'known'
  | 'known_old'
  | 'recent';
export type Duty = 'who' | 'postal_address' | 'where_found' | 'stop_link' | 'is_advertising';
export interface LawSource {
  page: string;
  section: string;
  /** The day it was read, `YYYY-MM-DD`. */
  read: string;
  how: 'official' | 'copy' | 'search';
}
export interface LawRow {
  country: string;
  channel: FinderChannel;
  open: boolean;
  forms: LegalForm[];
  duties: Duty[];
  sources: LawSource[];
}
export type LawTable = readonly LawRow[];

// ---------- mailbox and answers ----------

export interface BrakeFacts {
  /** Letters that left since counting began. */
  letters: number;
  /** The numbers of the letters that came back; 1 is the first letter since counting began. */
  returned: readonly number[];
  /** The numbers of the letters whose recipient said stop. */
  stopped: readonly number[];
}
export type AnswerMeaning = 'stop' | 'refusal' | 'other';

// ---------- letters (9.5) ----------

export interface LetterDraft {
  subject: string;
  paragraphs: string[];
  usedFacts: string[];
  usedQuote: string | null;
}
export type LetterProblem =
  | 'length'
  | 'subject_false_reply'
  | 'subject_length'
  | 'claim_without_fact'
  | 'price'
  | 'link'
  | 'greets_person'
  | 'pressure'
  | 'instruction'
  | 'language'
  | 'placeholder'
  | 'sensitive';
export interface LetterContext {
  language: FinderLanguage;
  /** 1: at most 120 words. 2, the follow-up: at most 60. */
  number: 1 | 2;
  /** The tenant's domains, as host names; compared with `sameOwnDomain`. */
  domains: readonly string[];
  /** Knowledge items the letter may lean on: id to text. */
  facts: Readonly<Record<string, string>>;
  /** The verified quote from the prospect's website that was given to the writer. */
  quote: string | null;
  /** Names of the two businesses: they may stand in a greeting. */
  prospectName: string;
  senderName: string;
}
/** What the fixed part is filled with. */
export interface FixedPart {
  /** The recipient's country and one of its languages: `fixedLanguageOf`. */
  country: string;
  language: FinderLanguage;
  sender: { legalName: string; postalAddress: string };
  /** The page the address was found on, and the day. */
  found: { url: string; on: string };
  stopUrl: string;
}

// ---------- the stop page and the caller ----------

/** Where the data was found: on a page, or in the open data of the catalogue. */
export type FoundWhere =
  | { kind: 'page'; url: string; on: string }
  | { kind: 'open_data'; name: string; on: string };

/** What the stop page shows of one approach. */
export interface StopFacts {
  sender: { legalName: string; postalAddress: string };
  data: readonly {
    kind: 'name' | 'address' | 'phone' | 'email' | 'website';
    value: string;
  }[];
  found: FoundWhere;
}
/** Plain text in the order it is shown; whoever makes the page escapes it. */
export interface StopPage {
  title: string;
  paragraphs: string[];
  /** `label: value` */
  data: string[];
  rights: string[];
  /** How to complain: the authority of the recipient's country. */
  complaint: string;
  button: string;
  /** Shown after the stop was stored. */
  done: string;
}
export interface CallerFacts {
  sender: { legalName: string };
  found: FoundWhere;
}
