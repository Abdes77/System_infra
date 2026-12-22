// Valid plans for the tests: the smallest search campaign at Google that keeps every rule of Q41.104
// to Q41.106. Each helper gives a fresh object and takes the members to change.
import type {
  AdPlan,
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
