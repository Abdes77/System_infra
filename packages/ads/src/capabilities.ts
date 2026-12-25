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

type Texts = Partial<Record<TextField, { min: number; max: number; chars: number }>>;

/** Google counts a wide character as two, Microsoft too (design 14.7). */
const SEARCH_TEXTS: Texts = {
  headlines: { min: 3, max: 15, chars: 30 },
  descriptions: { min: 2, max: 4, chars: 90 },
  paths: { min: 0, max: 2, chars: 15 },
  businessName: { min: 1, max: 1, chars: 25 },
};

const LANDSCAPE_SQUARE_PORTRAIT = ['1.91:1', '1:1', '4:5'];

const ALL_BIDS: Capability['bids'] = ['max_clicks', 'max_conversions', 'target_cost'];

/**
 * Our own caution, not a vendor's rule (Google, Microsoft, LinkedIn, Amazon). Only Meta's 4 an hour
 * comes from the vendor.
 */
const TEN_A_DAY: EditRule = { maxBudgetEdits: 10, perMinutes: 1440, gapSeconds: 0 };

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const member of Object.values(value)) deepFreeze(member);
    Object.freeze(value);
  }
  return value;
}

/**
 * What each platform can do and how it may spend: the tables of design 14.4 and 14.7 and of Q41.103.
 *
 * The guard is only as safe as `spend` and `figureDelayMinutes`: when a vendor's page allows more
 * than stands here, raise the number; when it allows less, leave it. `sources` names the pages.
 * `confirmed: true`: read on the vendor's own page, which says what the comment beside it says.
 * `confirmed: false`: no page confirms the value the comment names, it is the design's.
 * Goals, kinds, facets, texts, media and `resultMaxAgeDays` are the design's and have no source
 * here, but for Meta's primary text and LinkedIn's business name.
 */
export const CAPABILITIES: Readonly<Record<AdsPlatform, Capability>> = deepFreeze<
  Record<AdsPlatform, Capability>
>({
  google: {
    platform: 'google',
    kinds: ['search', 'performance_max', 'demand_gen'],
    goals: ['leads', 'calls', 'sales', 'visits'],
    bids: ALL_BIDS,
    budgetOn: 'campaign',
    maxAdGroups: 20,
    minDailyUsdCents: { search: 100, performance_max: 100, demand_gen: 500 },
    // "Pay for conversions" and pay-per-lead goals have no day limit: they are never created.
    // A changed END DAY starts the month's allowance anew too, exactly as a changed budget does, also
    // when it is moved nearer: what was spent + the budget x the days left. This type has no member
    // for that; who works out a month must know it.
    spend: {
      dayPerMille: 2000,
      period: { kind: 'month', fullMonthMilliDays: 30_400 },
      settleHours: 24,
      effectMinutes: 30,
    },
    edits: TEN_A_DAY,
    figureDelayMinutes: 180,
    leadForms: true,
    results: true,
    resultMaxAgeDays: 90,
    facets: ['interest'],
    managed: { possible: true, needsIdentity: false, hardLimit: 'cap' },
    texts: {
      search: SEARCH_TEXTS,
      performance_max: {
        headlines: { min: 3, max: 15, chars: 30 },
        longHeadlines: { min: 1, max: 5, chars: 90 },
        descriptions: { min: 2, max: 5, chars: 90 },
        paths: { min: 0, max: 2, chars: 15 },
        businessName: { min: 1, max: 1, chars: 25 },
      },
      demand_gen: {
        headlines: { min: 1, max: 5, chars: 40 },
        descriptions: { min: 1, max: 5, chars: 90 },
        businessName: { min: 1, max: 1, chars: 25 },
      },
    },
    media: {
      search: { minImages: 0, minVideos: 0, ratios: [] },
      performance_max: { minImages: 2, minVideos: 0, ratios: LANDSCAPE_SQUARE_PORTRAIT },
      demand_gen: { minImages: 1, minVideos: 0, ratios: LANDSCAPE_SQUARE_PORTRAIT },
    },
    sources: [
      // Day 2 x the highest budget of that day; month 30.4 x; after a change the new budget x the
      // calendar days left, whatever was spent before.
      {
        page: 'https://support.google.com/google-ads/answer/10486637',
        read: '2026-12-22',
        confirmed: true,
      },
      // The same after a change, with worked examples; a change works "immediately". "Changing your
      // campaign end date is considered a budget change" for the most a calendar month can cost.
      {
        page: 'https://support.google.com/google-ads/answer/10487143',
        read: '2026-12-22',
        confirmed: true,
      },
      // Cost is refreshed within 1 hour in most cases; the table's 3 hours stay.
      {
        page: 'https://support.google.com/google-ads/answer/2544985',
        read: '2026-12-22',
        confirmed: true,
      },
      // The smallest budget of demand_gen, 5 dollars.
      {
        page: 'https://developers.google.com/ads/blog/posts/2026/02/minimum-budget-requirement-for-demand',
        read: '2026-12-22',
        confirmed: true,
      },
      // Not confirmed: the smallest budget of search and performance_max; `settleHours`.
      {
        page: 'https://support.google.com/google-ads/answer/6385083',
        read: '2026-12-22',
        confirmed: false,
      },
    ],
  },
  meta: {
    platform: 'meta',
    kinds: ['feed'],
    goals: ['leads', 'calls', 'sales', 'visits'],
    bids: ALL_BIDS,
    budgetOn: 'campaign',
    maxAdGroups: 20,
    minDailyUsdCents: { feed: 500 },
    // 7 x a week holds for a budget that does not change in it. After a change the rest of the week
    // starts anew: the new budget x the days left + 25 % of it, whatever was spent before. This type
    // has no member for that; who works out a week must know it. With an end date the page gives a week
    // "days x budget + up to 25 %", so 7.25 x for a full one. Sharing between ad sets: always off.
    spend: {
      dayPerMille: 1750,
      period: { kind: 'week', startsOn: 0 },
      settleHours: 48,
      effectMinutes: 30,
    },
    edits: { maxBudgetEdits: 4, perMinutes: 60, gapSeconds: 30 },
    figureDelayMinutes: 60,
    leadForms: true,
    results: true,
    resultMaxAgeDays: 7,
    facets: ['interest'],
    managed: { possible: true, needsIdentity: true, hardLimit: 'cap' },
    texts: {
      feed: {
        headlines: { min: 1, max: 5, chars: 255 },
        descriptions: { min: 0, max: 5, chars: 255 },
        primaryTexts: { min: 1, max: 5, chars: 1024 },
        businessName: { min: 1, max: 1, chars: 75 },
      },
    },
    media: {
      feed: { minImages: 1, minVideos: 0, ratios: [...LANDSCAPE_SQUARE_PORTRAIT, '9:16'] },
    },
    sources: [
      // Day 175 % of the highest budget of that day; week, Sunday to Saturday, 7 x; the new start
      // after a change.
      {
        page: 'https://www.facebook.com/business/help/190490051321426',
        read: '2026-12-22',
        confirmed: true,
      },
      // Figures refresh every 15 minutes and "may continue to update for a couple of days after an ad
      // has completed": `settleHours` 48. They "do not change after 28 days": until then a day has to be
      // read again, because a settled day counts with the figure last read.
      {
        page: 'https://developers.facebook.com/documentation/ads-commerce/marketing-api/insights/best-practices',
        read: '2026-12-22',
        confirmed: true,
      },
      // 4 budget changes an hour, then blocked for an hour.
      {
        page: 'https://developers.facebook.com/documentation/ads-commerce/marketing-api/overview/rate-limiting',
        read: '2026-12-22',
        confirmed: true,
      },
      // The primary text: "Body text: maximum length of 1024 characters."
      {
        page: 'https://developers.facebook.com/docs/marketing-api/ad-creative/asset-feed-spec/options',
        read: '2026-12-25',
        confirmed: true,
      },
      // Not confirmed: the smallest budget (the page gives no amount, it varies by country and
      // goal); `effectMinutes`; the 30 seconds between two edits.
      {
        page: 'https://www.facebook.com/business/help/203183363050448',
        read: '2026-12-22',
        confirmed: false,
      },
    ],
  },
  microsoft: {
    platform: 'microsoft',
    kinds: ['search'],
    goals: ['visits', 'sales', 'leads', 'calls'],
    bids: ALL_BIDS,
    budgetOn: 'campaign',
    maxAdGroups: 20,
    minDailyUsdCents: { search: 100 },
    spend: {
      dayPerMille: 2000,
      period: { kind: 'month', fullMonthMilliDays: null },
      settleHours: 24,
      effectMinutes: 60,
    },
    edits: TEN_A_DAY,
    figureDelayMinutes: 180,
    leadForms: false,
    results: true,
    resultMaxAgeDays: 90,
    facets: [],
    managed: { possible: true, needsIdentity: false, hardLimit: null },
    texts: { search: SEARCH_TEXTS },
    media: { search: { minImages: 0, minVideos: 0, ratios: [] } },
    sources: [
      // "Usually" less than 100 % over; month = budget x its days, also for a campaign created during
      // it; after a change spent so far + budget x days left, today included; a change works "within
      // an hour or so".
      {
        page: 'https://learn.microsoft.com/en-us/advertising/guides/budget-bid-strategies',
        read: '2026-12-22',
        confirmed: true,
      },
      // A click is processed within 2 hours, the day is complete after 3; later corrections are
      // credits for invalid clicks.
      {
        page: 'https://learn.microsoft.com/en-us/advertising/guides/reports',
        read: '2026-12-22',
        confirmed: true,
      },
      // Not confirmed: the smallest budget. The page says 0.05 dollars; the table's 1 dollar stays.
      {
        page: 'https://learn.microsoft.com/en-us/advertising/guides/currencies',
        read: '2026-12-22',
        confirmed: false,
      },
    ],
  },
  tiktok: {
    platform: 'tiktok',
    kinds: ['feed'],
    goals: ['leads', 'visits', 'sales'],
    bids: ALL_BIDS,
    budgetOn: 'campaign',
    maxAdGroups: 1,
    minDailyUsdCents: { feed: 5000 },
    // As at Meta, 7 x a week holds only while the budget does not change: what was spent before a
    // change does not lower what may be spent after it, and no limit is published for the rest.
    spend: {
      dayPerMille: 1250,
      period: { kind: 'week', startsOn: 0 },
      settleHours: 48,
      effectMinutes: 60,
    },
    // Our own caution too; TikTok only advises against changes more often than every two days.
    edits: { maxBudgetEdits: 1, perMinutes: 1440, gapSeconds: 0 },
    figureDelayMinutes: 1440,
    leadForms: true,
    results: true,
    resultMaxAgeDays: 28,
    facets: ['interest'],
    managed: { possible: true, needsIdentity: true, hardLimit: 'balance' },
    texts: {
      feed: {
        primaryTexts: { min: 1, max: 5, chars: 100 },
        businessName: { min: 1, max: 1, chars: 40 },
      },
    },
    // The one image is the video's cover.
    media: { feed: { minImages: 1, minVideos: 1, ratios: ['9:16', '1:1', '16:9'] } },
    sources: [
      // Up to 25 % more on a day; week, Sunday to Saturday, 7 x.
      {
        page: 'https://ads.tiktok.com/help/article/about-dynamic-daily-budget',
        read: '2026-12-22',
        confirmed: true,
      },
      // 125 % of the highest budget of that day; the days before and after a change are
      // "independent of each other".
      {
        page: 'https://ads.tiktok.com/help/article/how-to-set-up-a-daily-budget-in-tiktok-ads-manager',
        read: '2026-12-22',
        confirmed: true,
      },
      // The smallest budget: 50 dollars on the campaign, 20 on the ad group.
      { page: 'https://ads.tiktok.com/help/article/budget', read: '2026-12-22', confirmed: true },
      // Not confirmed: `figureDelayMinutes`, `settleHours`, `effectMinutes`. The page gives up to 11
      // hours, and for the net cost only.
      {
        page: 'https://ads.tiktok.com/help/article/introducing-net-cost-delayed-metric',
        read: '2026-12-22',
        confirmed: false,
      },
    ],
  },
  linkedin: {
    platform: 'linkedin',
    kinds: ['feed'],
    goals: ['leads', 'visits'],
    bids: ALL_BIDS,
    budgetOn: 'ad_group',
    maxAdGroups: 1,
    minDailyUsdCents: { feed: 1000 },
    // The week holds only for a schedule without an end date. With one, only the total is limited:
    // the budget x the days of the schedule.
    spend: {
      dayPerMille: 2000,
      period: { kind: 'week', startsOn: 1 },
      settleHours: 48,
      effectMinutes: 60,
    },
    edits: TEN_A_DAY,
    figureDelayMinutes: 180,
    leadForms: true,
    results: true,
    resultMaxAgeDays: 90,
    facets: ['industry', 'job_function', 'seniority', 'firm_size'],
    managed: { possible: true, needsIdentity: true, hardLimit: null },
    texts: {
      feed: {
        headlines: { min: 1, max: 1, chars: 200 },
        descriptions: { min: 0, max: 1, chars: 300 },
        primaryTexts: { min: 1, max: 1, chars: 3000 },
        businessName: { min: 1, max: 1, chars: 100 },
      },
    },
    media: { feed: { minImages: 1, minVideos: 0, ratios: LANDSCAPE_SQUARE_PORTRAIT } },
    sources: [
      // Day up to 100 % over; week, Monday to Sunday, 7 x without an end date; with one, the total.
      {
        page: 'https://www.linkedin.com/help/lms/answer/a422101',
        read: '2026-12-22',
        confirmed: true,
      },
      // The smallest budget, 10 dollars for any format.
      {
        page: 'https://business.linkedin.com/advertise/ads/best-practices/maximize-your-budget',
        read: '2026-12-22',
        confirmed: true,
      },
      // The business name: a single image ad has no name field
      // (business.linkedin.com/advertise/ads/sponsored-content/single-image-ads/specs), the name
      // shown is the Page's, which has a "100-character limit".
      {
        page: 'https://www.linkedin.com/help/linkedin/answer/a566295',
        read: '2026-12-25',
        confirmed: true,
      },
      // Not confirmed: `figureDelayMinutes` (the page says "near real-time", without a number),
      // `settleHours`, `effectMinutes`.
      {
        page: 'https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/ads-reporting',
        read: '2026-12-22',
        confirmed: false,
      },
    ],
  },
  amazon: {
    platform: 'amazon',
    kinds: ['product'],
    goals: ['sales'],
    bids: ['max_clicks'],
    budgetOn: 'campaign',
    maxAdGroups: 20,
    minDailyUsdCents: { product: 100 },
    spend: {
      dayPerMille: 2000,
      period: { kind: 'month', fullMonthMilliDays: null },
      settleHours: 72,
      effectMinutes: 60,
    },
    edits: TEN_A_DAY,
    figureDelayMinutes: 1440,
    leadForms: false,
    results: false,
    resultMaxAgeDays: 0,
    facets: [],
    managed: { possible: false, needsIdentity: false, hardLimit: null },
    texts: {},
    media: { product: { minImages: 0, minVideos: 0, ratios: [] } },
    sources: [
      // Up to 100 % more than the average daily budget on a day, averaged over a month.
      {
        page: 'https://advertising.amazon.com/resources/whats-new/sponsored-ads-daily-budgeting-policy-and-options',
        read: '2026-12-22',
        confirmed: true,
      },
      // 100 dollars a day are up to 3,100 in a calendar month of 31 days; the smallest budget is 1
      // dollar.
      {
        page: 'https://advertising.amazon.com/resources/faq',
        read: '2026-12-22',
        confirmed: true,
      },
      // Not confirmed: `figureDelayMinutes`, `settleHours`, `effectMinutes`: this guide names none
      // (it still says 25 % over on a day; the higher figure above counts). TADZ reads the API pages.
      {
        page: 'https://advertising.amazon.com/library/guides/sponsored-products-budget-best-practices',
        read: '2026-12-22',
        confirmed: false,
      },
    ],
  },
});
