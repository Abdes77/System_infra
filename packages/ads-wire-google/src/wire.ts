export type AdsPlatform = 'google' | 'meta' | 'microsoft' | 'tiktok' | 'linkedin' | 'amazon';

/** A credential the server adds at the gate. Written in a URL path, query or header as {{secret:<name>}}. */
export type WireSecretName = 'oauthAccessToken' | 'developerToken' | 'clientId' | 'appSecretProof';

/** The members of the gate's EgressRequest, with the secrets by name only. */
export interface WireRequest {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Absolute https URL on one of the package's `hosts`. */
  url: string;
  headers: Readonly<Record<string, string>>;
  /** At most 262 144 bytes, or `maxRequestBytes`. */
  body?: string | Uint8Array;
  /** Exactly the placeholders used in url and headers. */
  secrets: readonly WireSecretName[];
  /** Only `uploadImage` sets it. At most 6 291 456. */
  maxRequestBytes?: number;
  /** Default 1 048 576, at most 8 388 608. */
  maxResponseBytes?: number;
}

export interface WireResponse {
  status: number;
  /** Lower-case names. */
  headers: Readonly<Record<string, string>>;
  body: Uint8Array;
}

export type WireErrorClass =
  | 'auth' // the token is not valid: sign in again
  | 'permission' // signed in, but not allowed here (also: our app lacks access)
  | 'rate' // too many calls: wait and repeat
  | 'quota' // the day's or account's quota is used up
  | 'policy' // the platform's advertising rules
  | 'billing' // no way to pay, or the account is held for payment
  | 'invalid' // our input is wrong
  | 'notFound'
  | 'conflict' // it exists already, or changed meanwhile
  | 'transient' // the platform's fault: may work later
  | 'unknown';

export interface WireError {
  class: WireErrorClass;
  /** The vendor's code as text, at most 100 characters. */
  code: string;
  /** The vendor's message, at most 1 000 characters, control characters removed. */
  message: string;
  retryAfterMs: number | null;
  /** The field or object it names, or null. */
  field: string | null;
  /** 'not_applied' only when the platform certainly did nothing; else 'unknown'. */
  outcome: 'not_applied' | 'unknown';
}

export type WireAnswer<T> = { ok: true; value: T } | { ok: false; error: WireError };

export interface WireContext {
  /** The platform's account id. For manager operations: our manager account's id. */
  accountId: string;
  /** Google's login customer, Microsoft's customer id, TikTok's Business Center; else null. */
  managerId: string | null;
  /** ISO 4217. */
  currency: string;
  currencyDigits: number;
  timeZone: string;
  /** Facebook page, TikTok identity, LinkedIn organisation; null where none. */
  identityId: string | null;
  /** UTC instant, ISO text. A wire never reads the clock. */
  now: string;
}

export interface WireOperation<I, O> {
  effect: 'read' | 'change';
  /** Pure. Throws TypeError only for an input that breaks this contract. */
  build(ctx: WireContext, input: I): WireRequest;
  /** Pure. Never throws: an unreadable answer is an error of class 'unknown'. */
  parse(ctx: WireContext, input: I, response: WireResponse): WireAnswer<O>;
}

export interface Page {
  cursor: string | null;
}
export interface Paged<T> {
  items: T[];
  nextCursor: string | null;
}

export type WireObjectKind = 'campaign' | 'ad_group' | 'ad' | 'keyword';
export type WireStatus = 'active' | 'paused' | 'removed';
export type WireReview = 'pending' | 'approved' | 'limited' | 'rejected' | 'unknown';
export type WireGoal = 'leads' | 'calls' | 'sales' | 'visits';
export type WireCampaignKind = 'search' | 'performance_max' | 'demand_gen' | 'feed' | 'product';
export type WireCategory = 'housing' | 'employment' | 'credit' | 'political';

export interface WireAccount {
  accountId: string;
  managerId: string | null;
  name: string;
  currency: string;
  timeZone: string;
  /** false: closed, suspended, or no right to change. */
  usable: boolean;
  /** false: known to have no way to pay; null: the platform does not say. */
  payable: boolean | null;
  /** The platform's own account cap and what counts against it, or null. */
  cap: { amountMinor: number; spentMinor: number } | null;
}
export interface WireIdentity {
  id: string;
  name: string;
  kind: 'page' | 'identity' | 'organization';
}

export interface WireObject {
  kind: WireObjectKind;
  id: string;
  parentId: string | null;
  name: string;
  status: WireStatus;
  review: WireReview;
  reviewReasons: string[];
  /** null: no daily budget here, or it could not be read. */
  dailyMinor: number | null;
  lifetimeMinor: number | null;
  /** Set when several campaigns share one budget. */
  sharedBudgetId: string | null;
  /** Last day, in the account's zone, or null. */
  endDay: string | null;
  finalUrl: string | null;
}

export type WirePlace =
  | { kind: 'platform'; id: string; label: string }
  | { kind: 'radius'; latitude: number; longitude: number; km: number };
export interface WireTarget {
  facet: 'interest' | 'industry' | 'job_function' | 'seniority' | 'firm_size' | 'audience';
  id: string;
  label: string;
}
export interface WireTargeting {
  places: WirePlace[];
  excludedPlaces: WirePlace[];
  /** BCP 47. */
  languages: string[];
  /** null: no limit. */
  ageMin: number | null;
  ageMax: number | null;
  gender: 'all' | 'female' | 'male';
  targets: WireTarget[];
}
export interface WireBid {
  strategy: 'max_clicks' | 'max_conversions' | 'target_cost';
  targetMinor: number | null;
  /** The most for one click, or null. */
  maxClickMinor: number | null;
}

export interface CreateCampaignInput {
  /** Ends with ' [<marker>]'. */
  name: string;
  marker: string;
  kind: WireCampaignKind;
  goal: WireGoal;
  /** Always 'paused' (design A5). The wire sends it explicitly. */
  status: 'paused';
  /** null when the platform keeps the budget on the ad group. */
  dailyMinor: number | null;
  startDay: string;
  /** Always set (design 4.5). Where the platform keeps it on the ad group, the wire leaves it there. */
  endDay: string;
  bid: WireBid;
  targeting: WireTargeting;
  categories: WireCategory[];
  negativeKeywords: string[];
  /** Google Performance Max only. */
  localServices: boolean;
  /** 32 characters; the platform's own field against repeats, where it has one. */
  requestId: string;
}
export interface CreateAdGroupInput {
  campaignId: string;
  name: string;
  marker: string;
  status: 'active' | 'paused';
  campaignKind: WireCampaignKind;
  goal: WireGoal;
  dailyMinor: number | null;
  startDay: string;
  endDay: string;
  bid: WireBid;
  targeting: WireTargeting;
  categories: WireCategory[];
  requestId: string;
}
export interface WireMedia {
  platformId: string;
  ratio: '1:1' | '1.91:1' | '4:5' | '9:16' | '16:9';
}
export interface CreateAdInput {
  campaignId: string;
  adGroupId: string;
  name: string;
  marker: string;
  status: 'active' | 'paused';
  campaignKind: WireCampaignKind;
  /** With the marker already in it (`landingUrl`, 14.5). */
  finalUrl: string;
  businessName: string;
  headlines: string[];
  longHeadlines: string[];
  descriptions: string[];
  primaryTexts: string[];
  /** Up to two parts of the shown address, search only. */
  paths: string[];
  callToAction:
    | 'learn_more'
    | 'contact_us'
    | 'get_quote'
    | 'book_now'
    | 'call_now'
    | 'shop_now'
    | 'sign_up';
  images: WireMedia[];
  logos: WireMedia[];
  videos: WireMedia[];
  leadFormId: string | null;
  /** E.164, for a call goal, or null. */
  phone: string | null;
  /** Amazon only: the products advertised. */
  productIds: string[];
  requestId: string;
}
export interface WireKeyword {
  text: string;
  match: 'exact' | 'phrase' | 'broad';
}

export interface WireFigure {
  day: string;
  level: 'account' | 'campaign' | 'ad_group' | 'ad' | 'keyword';
  id: string;
  spendMinor: number;
  impressions: number;
  clicks: number;
  /** The platform's own count and value. */
  leads: number;
  valueMinor: number;
}
export interface FiguresInput extends Page {
  level: WireFigure['level'];
  from: string;
  to: string;
}

export interface WireLeadForm {
  id: string;
  name: string;
  active: boolean;
}
export interface CreateLeadFormInput {
  name: string;
  marker: string;
  headline: string;
  description: string;
  privacyUrl: string;
  thankYouUrl: string;
  fields: ('full_name' | 'email' | 'phone' | 'postal_code' | 'city' | 'message')[];
  /** Google only: where and with which key the platform notifies; else null. */
  notify: { url: string; key: string } | null;
}
export interface WireLead {
  id: string;
  formId: string;
  at: string;
  campaignId: string | null;
  adGroupId: string | null;
  adId: string | null;
  fields: { name: string; value: string }[];
  clickId: string | null;
  test: boolean;
}

export interface WireResult {
  /** Our event key; goes into the platform's own field against duplicates. */
  key: string;
  kind: 'qualified' | 'won' | 'lost';
  at: string;
  valueMinor: number | null;
  currency: string | null;
  clickIds: Partial<
    Record<'gclid' | 'gbraid' | 'wbraid' | 'fbclid' | 'msclkid' | 'ttclid' | 'li_fat_id', string>
  >;
  platformLeadId: string | null;
  /** Plain. The wire normalises and hashes them as its platform asks; plain text never leaves. */
  email: string | null;
  phone: string | null;
  consent: 'granted' | 'unknown';
}
export interface SendResultsInput {
  conversionId: string;
  results: WireResult[];
}
/** One entry per input result, same order. */
export type SendResultsOutput = { key: string; error: WireError | null }[];

export interface WireOperations {
  listAccounts: WireOperation<Page, Paged<WireAccount>>;
  getAccount: WireOperation<Record<string, never>, WireAccount>;
  listIdentities?: WireOperation<Page, Paged<WireIdentity>>;
  listObjects: WireOperation<
    Page & { kind: WireObjectKind; parentId: string | null },
    Paged<WireObject>
  >;
  getObject: WireOperation<
    { kind: WireObjectKind; id: string; parentId: string | null },
    WireObject | null
  >;
  /** All objects of that kind under the parent whose name or landing address holds the marker. */
  findByMarker: WireOperation<
    Page & { kind: 'campaign' | 'ad_group' | 'ad'; parentId: string | null; marker: string },
    Paged<WireObject>
  >;
  findTargets: WireOperation<
    { query: string; kind: 'place' | WireTarget['facet']; country: string | null },
    { id: string; label: string }[]
  >;
  readFigures?: WireOperation<FiguresInput, Paged<WireFigure>>;
  submitReport?: WireOperation<Omit<FiguresInput, 'cursor'>, { reportId: string }>;
  pollReport?: WireOperation<
    { reportId: string },
    { state: 'running' | 'done' | 'failed'; downloadUrl: string | null }
  >;
  downloadReport?: WireOperation<
    Omit<FiguresInput, 'cursor'> & { downloadUrl: string },
    WireFigure[]
  >;
  /** The words people typed; Google only. */
  readSearchTerms?: WireOperation<
    Page & { from: string; to: string },
    Paged<{
      term: string;
      campaignId: string;
      adGroupId: string;
      spendMinor: number;
      clicks: number;
      leads: number;
    }>
  >;
  createCampaign: WireOperation<CreateCampaignInput, { id: string }>;
  createAdGroup: WireOperation<CreateAdGroupInput, { id: string }>;
  createAd: WireOperation<CreateAdInput, { id: string }>;
  createKeywords?: WireOperation<
    { campaignId: string; adGroupId: string; keywords: WireKeyword[] },
    { text: string; id: string | null; error: WireError | null }[]
  >;
  addNegativeKeywords?: WireOperation<
    { campaignId: string; texts: string[] },
    { text: string; error: WireError | null }[]
  >;
  setStatus: WireOperation<
    { kind: WireObjectKind; id: string; parentId: string | null; status: WireStatus },
    { id: string }
  >;
  setBudget: WireOperation<
    { kind: 'campaign' | 'ad_group'; id: string; dailyMinor: number },
    { id: string }
  >;
  /** For a whole campaign. `adGroupIds`: all its ad groups, for platforms that keep the end there. */
  setEndDay: WireOperation<
    { campaignId: string; adGroupIds: string[]; endDay: string },
    { id: string }
  >;
  setBid: WireOperation<
    { kind: 'campaign' | 'ad_group'; id: string; bid: WireBid },
    { id: string }
  >;
  /** The account may cost `moreMinor` from now on; `spentMinor` is what `getAccount` just said. */
  setAccountCap?: WireOperation<{ moreMinor: number; spentMinor: number }, { ok: true }>;
  /** By bytes, by a link the platform fetches, or to an address it handed out: see `mediaBy`. */
  uploadImage: WireOperation<
    {
      name: string;
      mime: 'image/jpeg' | 'image/png';
      bytes: Uint8Array | null;
      url: string | null;
      uploadUrl: string | null;
    },
    { id: string }
  >;
  /** Platforms that first hand out an address (LinkedIn). */
  startImageUpload?: WireOperation<{ name: string }, { id: string; uploadUrl: string }>;
  uploadVideo?: WireOperation<{ name: string; url: string }, { id: string }>;
  videoState?: WireOperation<{ id: string }, { state: 'running' | 'ready' | 'failed' }>;
  listLeadForms?: WireOperation<Page, Paged<WireLeadForm>>;
  createLeadForm?: WireOperation<CreateLeadFormInput, { id: string }>;
  subscribeLeads?: WireOperation<{ identityId: string }, { ok: true }>;
  listLeads?: WireOperation<Page & { formId: string | null; from: string }, Paged<WireLead>>;
  getLead?: WireOperation<{ id: string }, WireLead | null>;
  listConversions?: WireOperation<Page, Paged<{ id: string; name: string }>>;
  createConversion?: WireOperation<{ name: string; kind: 'qualified' | 'won' }, { id: string }>;
  sendResults?: WireOperation<SendResultsInput, SendResultsOutput>;
}

export interface CreateAccountInput {
  /** Ends with ' [<marker>]'. */
  name: string;
  marker: string;
  currency: string;
  timeZone: string;
  /** ISO 3166-1 alpha-2. */
  country: string;
  advertiser: {
    legalName: string;
    websiteUrl: string;
    trade: string;
    street: string;
    city: string;
    region: string;
    postalCode: string;
    phone: string | null;
  };
  identityId: string | null;
  /** Our payment profile, credit line or invoice account at the platform, or null. */
  billingId: string | null;
}
/** Operations of our manager account. `ctx.accountId` is the manager's id. */
export interface WireManager {
  createAccount?: WireOperation<CreateAccountInput, { accountId: string }>;
  findAccounts: WireOperation<Page & { marker: string | null }, Paged<WireAccount>>;
  /** Asks the owner of a page for our right to advertise as it. */
  requestIdentity?: WireOperation<{ identityId: string }, { ok: true }>;
  identityState?: WireOperation<{ identityId: string }, { state: 'granted' | 'pending' | 'none' }>;
  /** Money at the platform: TikTok only. A negative amount takes back. */
  readBalance?: WireOperation<{ accountId: string }, { balanceMinor: number }>;
  moveBalance?: WireOperation<
    { accountId: string; deltaMinor: number; requestId: string },
    { ok: true }
  >;
  closeAccount?: WireOperation<{ accountId: string }, { ok: true }>;
}

export interface WireLeadHook {
  /** Constant-time. `secret` is our app secret, or the form's key. Body: the raw bytes. */
  verify(headers: Readonly<Record<string, string>>, body: Uint8Array, secret: string): boolean;
  /** Which page, account or form, and which leads; null when it is not a lead notification. */
  read(
    body: Uint8Array,
  ): { routeKind: 'account' | 'page' | 'form'; routeId: string; leadIds: string[] }[] | null;
}

export interface AdsWire {
  platform: AdsPlatform;
  apiVersion: string;
  /** Day the version ends (YYYY-MM-DD), or null when the vendor names none. */
  apiVersionSunset: string | null;
  /** For the gate's policy; '*.example.com' is allowed for download hosts. */
  hosts: readonly string[];
  mediaBy: 'bytes' | 'url' | 'uploadUrl';
  /** The most results in one `sendResults`; 0 where it does not exist. */
  maxResults: number;
  operations: WireOperations;
  /** null: no managed way (Amazon). */
  manager: WireManager | null;
  leadHook: WireLeadHook | null;
  /**
   * The account a finished request acts on, read back from its URL, headers and body, never from
   * the input. null: the request names no account, only an object. Two different ids: throws.
   */
  accountOf(request: WireRequest): string | null;
}
