// Valid plans for the tests: the smallest search campaign at Google that keeps every rule of Q41.104
// to Q41.106. Each helper gives a fresh object and takes the members to change.
import type {
  AdPlan,
  AdsPlatform,
  CampaignKind,
  Goal,
  PlanAd,
  PlanAdGroup,
  PlanCampaign,
  PlanContext,
  PlanLeadForm,
  PlanPlace,
} from '../src/index.ts';

export function aPlace(change: Partial<PlanPlace> = {}): PlanPlace {
  return {
    country: 'NL',
    region: null,
    city: null,
    postalCode: null,
    radiusKm: null,
    latitude: null,
    longitude: null,
    ...change,
  };
}

export function anAd(change: Partial<PlanAd> = {}): PlanAd {
  return {
    key: 'a1',
    finalUrl: 'https://www.example.com/roofs',
    businessName: 'Example Roofs',
    headlines: ['New roof', 'Roof repair', 'Free quote'],
    longHeadlines: [],
    descriptions: ['We repair and replace roofs.', 'Ask for a free quote today.'],
    primaryTexts: [],
    paths: [],
    callToAction: 'learn_more',
    images: [],
    logos: [],
    videos: [],
    leadFormKey: null,
    phone: null,
    productIds: [],
    ...change,
  };
}

export function anAdGroup(change: Partial<PlanAdGroup> = {}): PlanAdGroup {
  return {
    key: 'g1',
    name: 'Roof repair',
    keywords: [{ text: 'roof repair', match: 'phrase' }],
    ads: [anAd()],
    ...change,
  };
}

export function aCampaign(change: Partial<PlanCampaign> = {}): PlanCampaign {
  return {
    key: 'c1',
    accountId: 'acc-google',
    platform: 'google',
    kind: 'search',
    name: 'Roofs',
    dailyMinor: 2000,
    startDay: '2027-01-11',
    endDay: null,
    bid: { strategy: 'max_clicks', targetMinor: null, maxClickMinor: null },
    targeting: {
      places: [aPlace()],
      excludedPlaces: [],
      languages: [],
      ageMin: null,
      ageMax: null,
      gender: 'all',
      targets: [],
    },
    categories: [],
    localServices: false,
    negativeKeywords: [],
    adGroups: [anAdGroup()],
    ...change,
  };
}

export function aLeadForm(change: Partial<PlanLeadForm> = {}): PlanLeadForm {
  return {
    key: 'f1',
    accountId: 'acc-google',
    name: 'Quote',
    headline: 'Get a quote',
    description: 'Leave your details and we call you.',
    privacyUrl: 'https://www.example.com/privacy',
    thankYouUrl: 'https://www.example.com/thanks',
    fields: ['full_name', 'email'],
    ...change,
  };
}

export function aPlan(change: Partial<AdPlan> = {}): AdPlan {
  return {
    version: 1,
    goal: 'visits',
    language: 'en',
    campaigns: [aCampaign()],
    leadForms: [],
    ...change,
  };
}

/** One account per platform, `acc-<platform>`, in US dollars; 10 January 2027 there. */
export function aContext(change: Partial<PlanContext> = {}): PlanContext {
  const platforms = ['google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon'] as const;
  return {
    accounts: platforms.map((platform) => ({
      id: `acc-${platform}`,
      platform,
      currency: 'USD',
      timeZone: 'America/New_York',
      today: '2027-01-10',
    })),
    domains: ['example.com'],
    usdRates: {},
    ...change,
  };
}

/** What each kind asks of an ad beside a business name and an address, and the smallest budget in US cents. */
const SMALLEST: Record<string, { dailyMinor: number; ad: Partial<PlanAd> }> = {
  'google/search': { dailyMinor: 100, ad: {} },
  'google/performance_max': {
    dailyMinor: 100,
    ad: {
      longHeadlines: ['A new roof in a week'],
      images: [
        { fileId: 'wide', ratio: '1.91:1' },
        { fileId: 'square', ratio: '1:1' },
      ],
      logos: [{ fileId: 'logo', ratio: '1:1' }],
    },
  },
  'google/demand_gen': {
    dailyMinor: 500,
    ad: {
      headlines: ['New roof'],
      descriptions: ['We repair roofs.'],
      images: [{ fileId: 'wide', ratio: '1.91:1' }],
      logos: [{ fileId: 'logo', ratio: '1:1' }],
    },
  },
  'meta/feed': {
    dailyMinor: 500,
    ad: {
      headlines: ['New roof'],
      descriptions: [],
      primaryTexts: ['We repair roofs.'],
      images: [{ fileId: 'square', ratio: '1:1' }],
    },
  },
  'microsoft/search': { dailyMinor: 100, ad: {} },
  'tiktok/feed': {
    dailyMinor: 5000,
    ad: {
      headlines: [],
      descriptions: [],
      primaryTexts: ['We repair roofs.'],
      images: [{ fileId: 'cover', ratio: '9:16' }],
      videos: [{ fileId: 'film', ratio: '9:16' }],
    },
  },
  'linkedin/feed': {
    dailyMinor: 1000,
    ad: {
      headlines: ['New roof'],
      descriptions: [],
      primaryTexts: ['We repair roofs.'],
      images: [{ fileId: 'wide', ratio: '1.91:1' }],
    },
  },
  'amazon/product': {
    dailyMinor: 100,
    ad: { headlines: [], descriptions: [], productIds: ['product-1'] },
  },
};

/** The smallest plan the platform takes for this kind and goal; one campaign, one ad. */
export function aPlanFor(platform: AdsPlatform, kind: CampaignKind, goal: Goal): AdPlan {
  const smallest = SMALLEST[`${platform}/${kind}`];
  if (!smallest) throw new Error(`no ${kind} at ${platform}`);
  const accountId = `acc-${platform}`;
  // These three collect leads in a form of their own only.
  const form = goal === 'leads' && ['meta', 'tiktok', 'linkedin'].includes(platform);
  const clicks = kind !== 'performance_max' && !(platform === 'tiktok' && goal === 'leads');
  const ad = anAd({
    ...smallest.ad,
    leadFormKey: form ? 'f1' : null,
    phone: goal === 'calls' ? '+31201234567' : null,
  });
  const campaign = aCampaign({
    accountId,
    platform,
    kind,
    dailyMinor: smallest.dailyMinor,
    bid: {
      strategy: clicks ? 'max_clicks' : 'max_conversions',
      targetMinor: null,
      maxClickMinor: null,
    },
    adGroups: [anAdGroup({ ads: [ad], ...(kind === 'search' ? {} : { keywords: [] }) })],
  });
  return aPlan({
    goal,
    campaigns: [campaign],
    leadForms: form ? [aLeadForm({ accountId })] : [],
  });
}
