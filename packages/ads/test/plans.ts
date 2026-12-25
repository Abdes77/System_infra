// Valid plans for the tests: the smallest search campaign at Google that keeps every rule of Q41.104
// to Q41.106. Each helper gives a fresh object and takes the members to change.
import * as fc from 'fast-check';
import { adContentHash, planPath } from '../src/change.ts';
import type {
  AdPlan,
  AdsPlatform,
  CampaignKind,
  Goal,
  LiveObject,
  PlanAd,
  PlanAdGroup,
  PlanCampaign,
  PlanContext,
  PlanLeadForm,
  PlanPlace,
} from '../src/index.ts';
import { CAPABILITIES, objectMarker } from '../src/index.ts';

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

// ---------- what exists ----------

export function aLiveObject(change: Partial<LiveObject> = {}): LiveObject {
  return {
    id: 'live-0001',
    accountId: 'acc-google',
    platform: 'google',
    kind: 'campaign',
    externalId: 'ext-1',
    parentId: null,
    ours: true,
    marker: null,
    planId: 'plan-1',
    planKey: 'c1',
    status: 'active',
    review: 'approved',
    pausedBy: null,
    dailyMinor: null,
    endDay: null,
    ...change,
  };
}

/** Every object of the plan as it stands once the plan runs: active, approved, nothing different. */
export function liveOf(plan: AdPlan, planId = 'plan-1', endDay = '2027-02-14'): LiveObject[] {
  const live: LiveObject[] = [];
  const add = (
    { accountId, platform }: Pick<LiveObject, 'accountId' | 'platform'>,
    kind: LiveObject['kind'],
    planKey: string,
    parentId: string | null,
    change: Partial<LiveObject> = {},
  ): string => {
    const number = String(live.length + 1).padStart(4, '0');
    const id = `live-${number}`;
    // The platforms' keywords carry no marker.
    const marker = kind === 'keyword' ? null : objectMarker(accountId, planId, planKey, null);
    const object = { id, accountId, platform, kind, planKey, parentId, planId, marker };
    live.push(aLiveObject({ ...object, externalId: `ext-${number}`, ...change }));
    return id;
  };
  for (const { accountId, key } of plan.leadForms) {
    const user = plan.campaigns.find((campaign) => campaign.accountId === accountId);
    add({ accountId, platform: user?.platform ?? 'google' }, 'lead_form', key, null);
  }
  for (const campaign of plan.campaigns) {
    const { accountId, key, dailyMinor } = campaign;
    const days = { endDay: [endDay, campaign.endDay ?? endDay].sort()[0] as string };
    // At LinkedIn the budget is the ad group's.
    const onGroup = CAPABILITIES[campaign.platform].budgetOn === 'ad_group';
    const campaignId = add(campaign, 'campaign', planPath(key), null, {
      ...days,
      dailyMinor: onGroup ? null : dailyMinor,
    });
    for (const group of campaign.adGroups) {
      const groupId = add(campaign, 'ad_group', planPath(key, group.key), campaignId, {
        ...days,
        dailyMinor: onGroup ? dailyMinor : null,
      });
      for (const keyword of group.keywords) {
        add(campaign, 'keyword', planPath(key, group.key, keyword), groupId);
      }
      for (const ad of group.ads) {
        const path = planPath(key, group.key, ad.key);
        const marker = objectMarker(accountId, planId, path, adContentHash(ad));
        add(campaign, 'ad', path, groupId, { marker });
      }
    }
  }
  return live;
}

// ---------- generated plans ----------

/** Per goal the kinds the platforms take for it. */
const KINDS = (goal: Goal) =>
  Object.values(CAPABILITIES)
    .filter(({ goals }) => goals.includes(goal))
    .flatMap(({ platform, kinds }) => kinds.map((kind) => ({ platform, kind })));

/** Plans `checkPlan` accepts: 1 to 5 campaigns over every platform and kind, with forms for `leads`. */
export const generatedPlan: fc.Arbitrary<AdPlan> = fc
  .constantFrom<Goal[]>('visits', 'leads', 'sales', 'calls')
  .chain((goal) =>
    fc
      .array(
        fc.record({
          where: fc.constantFrom(...KINDS(goal)),
          endDay: fc.constantFrom(null, '2027-01-20', '2027-02-14', '2027-06-30'),
          more: fc.integer({ min: 0, max: 5000 }),
          groups: fc.array(
            fc.record({
              ads: fc.integer({ min: 1, max: 6 }),
              keywords: fc.oneof(
                { weight: 9, arbitrary: fc.integer({ min: 1, max: 5 }) },
                { weight: 1, arbitrary: fc.integer({ min: 6, max: 100 }) },
              ),
            }),
            { minLength: 1, maxLength: 3 },
          ),
        }),
        { minLength: 1, maxLength: 5 },
      )
      .map((wanted) => {
        const forms = new Map<string, PlanLeadForm>();
        const campaigns = wanted.map(({ where: { platform, kind }, endDay, more, groups }, c) => {
          const smallest = aPlanFor(platform, kind, goal);
          const campaign = smallest.campaigns[0] as PlanCampaign;
          const { accountId } = campaign;
          const ad = campaign.adGroups[0]?.ads[0] as PlanAd;
          const leadFormKey = ad.leadFormKey === null ? null : `f_${platform}`;
          if (leadFormKey) forms.set(leadFormKey, aLeadForm({ key: leadFormKey, accountId }));
          const adGroups = groups.slice(0, CAPABILITIES[platform].maxAdGroups).map(
            (group, g): PlanAdGroup => ({
              key: `g${g + 1}`,
              name: `Group ${g + 1}`,
              keywords:
                kind === 'search'
                  ? Array.from({ length: group.keywords }, (_, k) => ({
                      text: `roof ${k}`,
                      match: (['exact', 'phrase', 'broad'] as const)[k % 3] ?? 'broad',
                    }))
                  : [],
              ads: Array.from({ length: kind === 'performance_max' ? 1 : group.ads }, (_, a) => ({
                ...ad,
                key: `a${a + 1}`,
                leadFormKey,
              })),
            }),
          );
          const dailyMinor = campaign.dailyMinor + more;
          return { ...campaign, key: `c${c + 1}`, dailyMinor, endDay, adGroups };
        });
        return aPlan({ goal, campaigns, leadForms: [...forms.values()] });
      }),
  );
