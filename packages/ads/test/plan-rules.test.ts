// @vitest-environment node
// The rules of a plan (Q41.105, Q41.106), written from the table before the code. `CASES` holds broken
// plans: each starts from the smallest valid plan of its platform and must give exactly its problems.
import { describe, expect, it } from 'vitest';
import {
  type AdPlan,
  type AdsPlatform,
  type CampaignKind,
  type Category,
  checkPlan,
  type Goal,
  landingUrl,
  objectMarker,
  type PlanAd,
  type PlanAdGroup,
  type PlanCampaign,
  type PlanContext,
  type PlanLeadForm,
  type PlanPlace,
  type PlanProblem,
  type PlanProblemCode,
} from '../src/index.ts';
import { aContext, aLeadForm, anAd, anAdGroup, aPlace, aPlan, aPlanFor } from './plans.ts';
import { expectEqual } from './same.ts';

const PLATFORMS: AdsPlatform[] = ['google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon'];
const FIRST_KIND: Record<AdsPlatform, CampaignKind> = {
  google: 'search',
  meta: 'feed',
  microsoft: 'search',
  tiktok: 'feed',
  linkedin: 'feed',
  amazon: 'product',
};
/** Design 14.4, written out again. */
const GOALS: Record<AdsPlatform, Goal[]> = {
  google: ['leads', 'calls', 'sales', 'visits'],
  meta: ['leads', 'calls', 'sales', 'visits'],
  microsoft: ['leads', 'calls', 'sales', 'visits'],
  tiktok: ['leads', 'sales', 'visits'],
  linkedin: ['leads', 'visits'],
  amazon: ['sales'],
};
const SMALLEST_USD_CENTS: Record<AdsPlatform, number> = {
  google: 100,
  meta: 500,
  microsoft: 100,
  tiktok: 5000,
  linkedin: 1000,
  amazon: 100,
};

/** The parts of a plan with one campaign, for a change in place. */
interface Parts {
  plan: AdPlan;
  c: PlanCampaign;
  g: PlanAdGroup;
  ad: PlanAd;
  place: PlanPlace;
  form: PlanLeadForm;
}
function parts(plan: AdPlan): Parts {
  const c = plan.campaigns[0] as PlanCampaign;
  const g = c.adGroups[0] as PlanAdGroup;
  return {
    plan,
    c,
    g,
    ad: g.ads[0] as PlanAd,
    place: c.targeting.places[0] as PlanPlace,
    form: plan.leadForms[0] as PlanLeadForm,
  };
}

interface Options {
  kind?: CampaignKind;
  goal?: Goal;
  ctx?: PlanContext;
}
/** The platform's smallest valid plan for visits (sales at Amazon) unless said, changed. */
function planOf(platform: AdsPlatform, change: (p: Parts) => void, options: Options = {}): AdPlan {
  const goal = options.goal ?? (platform === 'amazon' ? 'sales' : 'visits');
  const plan = aPlanFor(platform, options.kind ?? FIRST_KIND[platform], goal);
  change(parts(plan));
  return plan;
}

const C = '/campaigns/0';
const T = `${C}/targeting`;
const G = `${C}/adGroups/0`;
const A = `${G}/ads/0`;
const F = '/leadForms/0';

function problem(code: PlanProblemCode, path: string, reason?: string): PlanProblem {
  return { code, path, severity: 'error', params: reason === undefined ? {} : { reason } };
}

interface Case {
  name: string;
  code: PlanProblemCode;
  platform: AdsPlatform;
  plan: AdPlan;
  ctx: PlanContext;
  problems: PlanProblem[];
}
const CASES: Case[] = [];

/** A plan with the problem `code` at `path` (or at each of several paths) and no other. */
function broken(
  code: PlanProblemCode,
  platform: AdsPlatform,
  what: string,
  path: string | string[],
  change: (p: Parts) => void,
  options: Options & { reason?: string; warning?: boolean } = {},
): void {
  CASES.push({
    name: `${code}, ${platform}: ${what}`,
    code,
    platform,
    plan: planOf(platform, change, options),
    ctx: options.ctx ?? aContext(),
    problems: [path].flat().map((p) => ({
      ...problem(code, p, options.reason),
      severity: options.warning ? 'warning' : 'error',
    })),
  });
}

const PMAX = { kind: 'performance_max' } as const;
const DEMAND = { kind: 'demand_gen' } as const;
const radius = { radiusKm: 30, latitude: 52.37, longitude: 4.9 };
const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(' ');
const nothing = () => {};

// ---------- key_duplicate ----------
for (const platform of PLATFORMS) {
  broken(
    'key_duplicate',
    platform,
    'an ad key twice in one ad group',
    `${G}/ads/1/key`,
    ({ g, ad }) => {
      g.ads.push({ ...ad });
    },
  );
}
broken('key_duplicate', 'google', 'a campaign key twice', '/campaigns/1/key', ({ plan, c }) => {
  plan.campaigns.push({ ...c });
});
broken(
  'key_duplicate',
  'google',
  'an ad group key three times',
  [`${C}/adGroups/1/key`, `${C}/adGroups/2/key`],
  ({ c, g }) => {
    c.adGroups.push({ ...g }, { ...g });
  },
);
broken('key_duplicate', 'google', 'a form key twice', '/leadForms/1/key', ({ plan }) => {
  plan.leadForms.push(aLeadForm(), aLeadForm({ name: 'Another' }));
});

// ---------- account_unknown, account_platform ----------
for (const [i, platform] of PLATFORMS.entries()) {
  broken('account_unknown', platform, 'an account that is not there', `${C}/accountId`, ({ c }) => {
    c.accountId = 'acc-other';
  });
  const other = PLATFORMS[(i + 1) % PLATFORMS.length] as AdsPlatform;
  broken('account_platform', platform, `an account of ${other}`, `${C}/accountId`, ({ c }) => {
    c.accountId = `acc-${other}`;
  });
}
broken(
  'account_unknown',
  'google',
  'a form of an account that is not there',
  `${F}/accountId`,
  ({ plan }) => {
    plan.leadForms.push(aLeadForm({ accountId: 'acc-other' }));
  },
);

// ---------- kind_not_supported ----------
for (const [platform, kind] of [
  ['google', 'feed'],
  ['google', 'product'],
  ['meta', 'demand_gen'],
  ['microsoft', 'performance_max'],
  ['tiktok', 'demand_gen'],
  ['linkedin', 'performance_max'],
  ['amazon', 'demand_gen'],
] as const) {
  broken('kind_not_supported', platform, kind, `${C}/kind`, ({ c, g, ad }) => {
    c.kind = kind;
    c.bid.strategy = platform === 'amazon' ? 'max_clicks' : 'max_conversions';
    g.keywords = [];
    if (kind !== 'product') ad.productIds = [];
  });
}
for (const platform of PLATFORMS) {
  broken('kind_not_supported', platform, 'pay per lead', `${C}/localServices`, ({ c }) => {
    c.localServices = true;
  });
  if (platform === 'amazon') continue;
  broken(
    'kind_not_supported',
    platform,
    'products outside "product"',
    `${A}/productIds`,
    ({ ad }) => {
      ad.productIds = ['product-1'];
    },
  );
}

// ---------- goal_not_supported ----------
for (const [platform, goal] of [
  ['tiktok', 'calls'],
  ['linkedin', 'calls'],
  ['linkedin', 'sales'],
  ['amazon', 'leads'],
  ['amazon', 'calls'],
  ['amazon', 'visits'],
] as const) {
  broken('goal_not_supported', platform, goal, C, nothing, { goal });
}
for (const platform of ['meta', 'tiktok'] as const) {
  broken('goal_not_supported', platform, 'sales run for visits', C, nothing, {
    goal: 'sales',
    reason: 'not_optimised',
    warning: true,
  });
}

// ---------- budget_below_minimum ----------
/** The context with every account in this currency. */
function inCurrency(currency: string, usdRates: Record<string, string> = {}): PlanContext {
  const ctx = aContext({ usdRates });
  return { ...ctx, accounts: ctx.accounts.map((account) => ({ ...account, currency })) };
}
for (const platform of PLATFORMS) {
  const cents = SMALLEST_USD_CENTS[platform];
  broken('budget_below_minimum', platform, 'one cent too little', `${C}/dailyMinor`, ({ c }) => {
    c.dailyMinor = cents - 1;
  });
  broken('budget_below_minimum', platform, 'euros without a rate', `${C}/dailyMinor`, nothing, {
    ctx: inCurrency('EUR'),
    reason: 'no_rate',
    warning: true,
  });
}
broken(
  'budget_below_minimum',
  'google',
  'demand_gen at 4.99',
  `${C}/dailyMinor`,
  ({ c }) => {
    c.dailyMinor = 499;
  },
  DEMAND,
);
broken('budget_below_minimum', 'google', 'a rate that is none', `${C}/dailyMinor`, nothing, {
  ctx: inCurrency('EUR', { EUR: '0' }),
  reason: 'no_rate',
  warning: true,
});
broken(
  'budget_below_minimum',
  'google',
  'nothing at all, without a rate',
  `${C}/dailyMinor`,
  ({ c }) => {
    c.dailyMinor = 0;
  },
  { ctx: inCurrency('EUR') },
);
// 50.00 dollars are 5 x 10^16 fils, over the safe integers.
broken(
  'budget_below_minimum',
  'tiktok',
  'a smallest budget beyond every number',
  `${C}/dailyMinor`,
  ({ c }) => {
    c.dailyMinor = 100_000_000_000;
  },
  { ctx: inCurrency('KWD', { KWD: '999999999999' }) },
);

// ---------- dates ----------
for (const platform of PLATFORMS) {
  broken('dates', platform, 'starts yesterday', `${C}/startDay`, ({ c }) => {
    c.startDay = '2027-01-09';
  });
  broken('dates', platform, 'starts 366 days from now', `${C}/startDay`, ({ c }) => {
    c.startDay = '2028-01-11';
  });
  broken('dates', platform, 'ends before it starts', `${C}/endDay`, ({ c }) => {
    c.endDay = '2027-01-10';
  });
}

// ---------- bid_not_supported ----------
broken(
  'bid_not_supported',
  'google',
  'clicks for performance_max',
  `${C}/bid/strategy`,
  ({ c }) => {
    c.bid.strategy = 'max_clicks';
  },
  PMAX,
);
broken(
  'bid_not_supported',
  'tiktok',
  'clicks for leads',
  `${C}/bid/strategy`,
  ({ c }) => {
    c.bid.strategy = 'max_clicks';
  },
  { goal: 'leads' },
);
broken('bid_not_supported', 'amazon', 'conversions', `${C}/bid/strategy`, ({ c }) => {
  c.bid.strategy = 'max_conversions';
});
broken('bid_not_supported', 'amazon', 'a target cost', `${C}/bid/strategy`, ({ c }) => {
  c.bid = { strategy: 'target_cost', targetMinor: 100, maxClickMinor: null };
});
for (const platform of PLATFORMS) {
  broken('bid_not_supported', platform, 'a target with clicks', `${C}/bid/targetMinor`, ({ c }) => {
    c.bid.targetMinor = 100;
  });
  broken(
    'bid_not_supported',
    platform,
    'a click limit of nothing',
    `${C}/bid/maxClickMinor`,
    ({ c }) => {
      c.bid.maxClickMinor = 0;
    },
  );
  if (platform === 'amazon') continue;
  for (const targetMinor of [null, 0]) {
    broken(
      'bid_not_supported',
      platform,
      `a target cost of ${targetMinor}`,
      `${C}/bid/targetMinor`,
      ({ c }) => {
        c.bid = { strategy: 'target_cost', targetMinor, maxClickMinor: null };
      },
    );
  }
  broken(
    'bid_not_supported',
    platform,
    'a target with conversions',
    `${C}/bid/targetMinor`,
    ({ c }) => {
      c.bid = { strategy: 'max_conversions', targetMinor: 100, maxClickMinor: null };
    },
  );
  broken(
    'bid_not_supported',
    platform,
    'a click limit with a target cost',
    `${C}/bid/maxClickMinor`,
    ({ c }) => {
      c.bid = { strategy: 'target_cost', targetMinor: 100, maxClickMinor: 50 };
    },
  );
}
for (const platform of ['google', 'tiktok', 'linkedin'] as const) {
  broken(
    'bid_not_supported',
    platform,
    'a click limit with conversions',
    `${C}/bid/maxClickMinor`,
    ({ c }) => {
      c.bid = { strategy: 'max_conversions', targetMinor: null, maxClickMinor: 50 };
    },
  );
}
for (const platform of ['microsoft', 'amazon'] as const) {
  broken('bid_not_supported', platform, 'a click limit', `${C}/bid/maxClickMinor`, ({ c }) => {
    c.bid.maxClickMinor = 50;
  });
}
for (const goal of ['leads', 'calls'] as const) {
  broken(
    'bid_not_supported',
    'meta',
    `a click limit for ${goal}`,
    `${C}/bid/maxClickMinor`,
    ({ c }) => {
      c.bid.maxClickMinor = 50;
    },
    { goal },
  );
}

// ---------- place_missing ----------
for (const platform of PLATFORMS) {
  broken('place_missing', platform, 'no place', `${T}/places`, ({ c }) => {
    c.targeting.places = [];
  });
}
for (const kind of ['performance_max', 'demand_gen'] as const) {
  broken(
    'place_missing',
    'google',
    `no place for ${kind}`,
    `${T}/places`,
    ({ c }) => {
      c.targeting.places = [];
    },
    { kind },
  );
}
broken('place_missing', 'google', 'only an excluded place', `${T}/places`, ({ c }) => {
  c.targeting.places = [];
  c.targeting.excludedPlaces = [aPlace()];
});
for (const member of ['region', 'city', 'postalCode'] as const) {
  // Without its name the place would be the whole country.
  broken(
    'place_missing',
    'google',
    `a ${member} without a name`,
    `${T}/places/0/${member}`,
    ({ place }) => {
      place[member] = ' ';
    },
  );
}
// None of these is a space or a format character, and none shows anything.
for (const [what, city] of [
  ['a variation selector', '\ufe0f'],
  ['a Hangul filler', '\u3164'],
  ['an empty Braille cell', '\u2800'],
] as const) {
  broken('place_missing', 'meta', `a city of ${what}`, `${T}/places/0/city`, ({ place }) => {
    place.city = city;
  });
}

// ---------- place_radius ----------
for (const platform of ['google', 'meta', 'microsoft', 'amazon'] as const) {
  for (const [what, change] of [
    ['0.9 km', { ...radius, radiusKm: 0.9 }],
    ['80.1 km', { ...radius, radiusKm: 80.1 }],
    ['no coordinates', { radiusKm: 30 }],
    ['no latitude', { ...radius, latitude: null }],
    ['no longitude', { ...radius, longitude: null }],
    ['coordinates without a radius', { ...radius, radiusKm: null }],
    ['one coordinate alone', { latitude: 52.37 }],
    ['a latitude over 90', { ...radius, latitude: 90.1 }],
    ['a longitude under -180', { ...radius, longitude: -180.1 }],
  ] as [string, Partial<PlanPlace>][]) {
    broken('place_radius', platform, what, `${T}/places/0`, ({ place }) => {
      Object.assign(place, change);
    });
  }
  broken('place_radius', platform, 'an excluded radius', `${T}/excludedPlaces/0`, ({ c }) => {
    c.targeting.excludedPlaces = [aPlace(radius)];
  });
}
for (const platform of ['tiktok', 'linkedin'] as const) {
  broken('place_radius', platform, 'any radius', `${T}/places/0`, ({ place }) => {
    Object.assign(place, radius);
  });
}
for (const kind of ['performance_max', 'demand_gen'] as const) {
  broken(
    'place_radius',
    'google',
    `a radius for ${kind}`,
    `${T}/places/0`,
    ({ place }) => {
      Object.assign(place, radius);
    },
    { kind },
  );
}

// ---------- targeting_restricted, political_not_allowed ----------
const RESTRICTED = ['housing', 'employment', 'credit'] as const;
for (const category of RESTRICTED) {
  const restricted = (what: string, path: string, change: (p: Parts) => void, options?: Options) =>
    broken(
      'targeting_restricted',
      'google',
      `${category}, ${what}`,
      path,
      (p) => {
        p.c.categories = [category];
        change(p);
      },
      options,
    );
  restricted('an age from', `${T}/ageMin`, ({ c }) => {
    c.targeting.ageMin = 18;
  });
  restricted('an age to', `${T}/ageMax`, ({ c }) => {
    c.targeting.ageMax = 64;
  });
  restricted('women only', `${T}/gender`, ({ c }) => {
    c.targeting.gender = 'female';
  });
  restricted('a postal code', `${T}/places/0/postalCode`, ({ place }) => {
    place.postalCode = '1011 AB';
  });
  restricted('an excluded postal code', `${T}/excludedPlaces/0/postalCode`, ({ c }) => {
    c.targeting.excludedPlaces = [aPlace({ postalCode: '1011 AB' })];
  });
  restricted('24.9 km', `${T}/places/0/radiusKm`, ({ place }) => {
    Object.assign(place, radius, { radiusKm: 24.9 });
  });
  restricted(
    'an interest',
    `${T}/targets/0`,
    ({ c }) => {
      c.targeting.targets = [{ facet: 'interest', words: 'roofs' }];
    },
    DEMAND,
  );
}
for (const platform of ['meta', 'tiktok', 'linkedin', 'amazon'] as const) {
  broken(
    'targeting_restricted',
    platform,
    'men from 25',
    [`${T}/ageMin`, `${T}/gender`],
    ({ c }) => {
      c.categories = ['credit'];
      c.targeting.ageMin = 25;
      c.targeting.gender = 'male';
    },
  );
}
for (const platform of ['meta', 'microsoft', 'amazon'] as const) {
  broken('targeting_restricted', platform, '10 km', `${T}/places/0/radiusKm`, ({ c, place }) => {
    c.categories = ['housing'];
    Object.assign(place, radius, { radiusKm: 10 });
  });
}
broken('targeting_restricted', 'meta', 'an excluded place', `${T}/excludedPlaces`, ({ c }) => {
  c.categories = ['housing'];
  c.targeting.excludedPlaces = [aPlace({ city: 'Utrecht' })];
});
for (const [categories, facet] of [
  [['housing'], 'job_function'],
  [['credit'], 'job_function'],
  [['employment', 'housing'], 'job_function'],
  [['employment'], 'seniority'],
  [['employment'], 'industry'],
  [['employment'], 'firm_size'],
] as [Category[], 'job_function' | 'seniority' | 'industry' | 'firm_size'][]) {
  broken(
    'targeting_restricted',
    'linkedin',
    `${categories.join(' and ')} by ${facet}`,
    `${T}/targets/0`,
    ({ c }) => {
      c.categories = categories;
      c.targeting.targets = [{ facet, words: 'sales' }];
    },
  );
}
for (const platform of PLATFORMS) {
  broken('political_not_allowed', platform, 'alone', `${C}/categories/0`, ({ c }) => {
    c.categories = ['political'];
  });
  broken('political_not_allowed', platform, 'behind another', `${C}/categories/1`, ({ c }) => {
    c.categories = ['housing', 'political'];
  });
}
for (const kind of ['performance_max', 'demand_gen'] as const) {
  broken(
    'political_not_allowed',
    'google',
    kind,
    `${C}/categories/0`,
    ({ c }) => {
      c.categories = ['political'];
    },
    { kind },
  );
}

// ---------- facet_not_supported ----------
for (const [platform, facet, options] of [
  ['google', 'interest', {}],
  ['google', 'interest', PMAX],
  ['google', 'industry', DEMAND],
  ['meta', 'industry', {}],
  ['microsoft', 'interest', {}],
  ['tiktok', 'job_function', {}],
  ['linkedin', 'interest', {}],
  ['amazon', 'interest', {}],
] as const) {
  broken(
    'facet_not_supported',
    platform,
    `${facet} ${JSON.stringify(options)}`,
    `${T}/targets/0`,
    ({ c }) => {
      c.targeting.targets = [{ facet, words: 'roofs' }];
    },
    options,
  );
}
broken('facet_not_supported', 'meta', 'a facet without words', `${T}/targets/0`, ({ c }) => {
  c.targeting.targets = [{ facet: 'interest', words: ' ' }];
});
broken('facet_not_supported', 'microsoft', 'an age', [`${T}/ageMin`, `${T}/ageMax`], ({ c }) => {
  Object.assign(c.targeting, { ageMin: 25, ageMax: 54 });
});
broken('facet_not_supported', 'microsoft', 'a gender', `${T}/gender`, ({ c }) => {
  c.targeting.gender = 'female';
});
broken('facet_not_supported', 'tiktok', 'an excluded place', `${T}/excludedPlaces`, ({ c }) => {
  c.targeting.excludedPlaces = [aPlace({ city: 'Utrecht' })];
});
broken('facet_not_supported', 'google', 'a language on search', `${T}/languages`, ({ c }) => {
  c.targeting.languages = ['nl'];
});
for (const platform of ['google', 'meta', 'tiktok', 'linkedin', 'amazon'] as const) {
  broken('facet_not_supported', platform, 'from 17', `${T}/ageMin`, ({ c }) => {
    c.targeting.ageMin = 17;
  });
  broken('facet_not_supported', platform, 'to 66', `${T}/ageMax`, ({ c }) => {
    c.targeting.ageMax = 66;
  });
  broken('facet_not_supported', platform, 'from 45 to 34', `${T}/ageMax`, ({ c }) => {
    Object.assign(c.targeting, { ageMin: 45, ageMax: 34 });
  });
}
for (const [platform, ageMin] of [
  ['google', 19],
  ['google', 64],
  ['tiktok', 30],
  ['tiktok', 65],
] as const) {
  broken(
    'facet_not_supported',
    platform,
    `from ${ageMin}, off the steps`,
    `${T}/ageMin`,
    ({ c }) => {
      c.targeting.ageMin = ageMin;
    },
  );
}
for (const [platform, ageMax] of [
  ['google', 65],
  ['google', 25],
  ['tiktok', 64],
  ['tiktok', 65],
] as const) {
  broken('facet_not_supported', platform, `to ${ageMax}, off the steps`, `${T}/ageMax`, ({ c }) => {
    c.targeting.ageMax = ageMax;
  });
}

// ---------- keywords_missing, keywords_not_supported, keyword_text ----------
for (const platform of ['google', 'microsoft'] as const) {
  broken(
    'keywords_missing',
    platform,
    'the second ad group has none',
    `${C}/adGroups/1/keywords`,
    ({ c, g }) => {
      c.adGroups.push({ ...g, key: 'g2', keywords: [] });
    },
  );
  const keyword = (what: string, path: string | string[], texts: string[]) => {
    broken('keyword_text', platform, what, path, ({ g }) => {
      g.keywords = texts.map((text) => ({ text, match: 'exact' }));
    });
  };
  keyword('empty', `${G}/keywords/0/text`, ['']);
  keyword('only spaces', `${G}/keywords/1/text`, ['roof', ' \u200b ']);
  keyword('81 characters', `${G}/keywords/0/text`, ['x'.repeat(81)]);
  keyword('41 wide characters', `${G}/keywords/0/text`, ['屋'.repeat(41)]);
  keyword('11 words', `${G}/keywords/0/text`, [words(11)]);
  keyword('a tab', `${G}/keywords/0/text`, ['roof\trepair']);
  keyword(
    'the same three times',
    [`${G}/keywords/1/text`, `${G}/keywords/2/text`],
    ['roof', 'roof', 'roof'],
  );
  keyword('the same but for capitals and spaces', `${G}/keywords/1/text`, [
    'roof repair',
    'Roof  Repair',
  ]);
}
for (const [platform, options] of [
  ['google', PMAX],
  ['google', DEMAND],
  ['meta', {}],
  ['tiktok', {}],
  ['linkedin', {}],
  ['amazon', {}],
] as const) {
  broken(
    'keywords_not_supported',
    platform,
    `a keyword ${JSON.stringify(options)}`,
    `${G}/keywords`,
    ({ g }) => {
      g.keywords = [{ text: 'roof', match: 'exact' }];
    },
    options,
  );
}
for (const platform of ['meta', 'tiktok', 'linkedin'] as const) {
  broken(
    'keywords_not_supported',
    platform,
    'a negative keyword',
    `${C}/negativeKeywords`,
    ({ c }) => {
      c.negativeKeywords = ['free'];
    },
  );
}
for (const platform of ['google', 'microsoft', 'amazon'] as const) {
  for (const [what, text] of [
    ['empty', ''],
    ['81 characters', 'x'.repeat(81)],
    ['11 words', words(11)],
    ['a line break', 'free\nroof'],
  ] as const) {
    broken(
      'keyword_text',
      platform,
      `a negative keyword, ${what}`,
      `${C}/negativeKeywords/1`,
      ({ c }) => {
        c.negativeKeywords = ['free', text];
      },
    );
  }
}

// ---------- ads_count ----------
const ads = (n: number, ad: PlanAd) =>
  Array.from({ length: n }, (_, i) => ({ ...ad, key: `a${i + 1}` }));
const groups = (n: number, g: PlanAdGroup) =>
  Array.from({ length: n }, (_, i) => ({ ...g, key: `g${i + 1}` }));
for (const platform of PLATFORMS) {
  for (const n of [0, 7]) {
    broken('ads_count', platform, `${n} ads`, `${G}/ads`, ({ g, ad }) => {
      g.ads = ads(n, ad);
    });
  }
}
for (const n of [0, 2]) {
  broken(
    'ads_count',
    'google',
    `${n} ads for performance_max`,
    `${G}/ads`,
    ({ g, ad }) => {
      g.ads = ads(n, ad);
    },
    PMAX,
  );
}
for (const platform of ['tiktok', 'linkedin'] as const) {
  broken('ads_count', platform, 'two ad groups', `${C}/adGroups`, ({ c, g }) => {
    c.adGroups = groups(2, g);
  });
}

// ---------- text_count, text_length ----------
type Lines = 'headlines' | 'longHeadlines' | 'descriptions' | 'primaryTexts' | 'paths';
const line = (n: number, character = 'x') => character.repeat(n);
/** Per platform and kind: the field, its fewest and most entries, and the units an entry may have. */
const TEXTS: [AdsPlatform, CampaignKind, Lines, number, number, number][] = [
  ['google', 'search', 'headlines', 3, 15, 30],
  ['google', 'search', 'descriptions', 2, 4, 90],
  ['google', 'search', 'paths', 0, 2, 15],
  ['google', 'search', 'longHeadlines', 0, 0, 0],
  ['google', 'search', 'primaryTexts', 0, 0, 0],
  ['google', 'performance_max', 'headlines', 3, 15, 30],
  ['google', 'performance_max', 'longHeadlines', 1, 5, 90],
  ['google', 'performance_max', 'descriptions', 2, 5, 90],
  ['google', 'performance_max', 'paths', 0, 2, 15],
  ['google', 'performance_max', 'primaryTexts', 0, 0, 0],
  ['google', 'demand_gen', 'headlines', 1, 5, 40],
  ['google', 'demand_gen', 'descriptions', 1, 5, 90],
  ['google', 'demand_gen', 'longHeadlines', 0, 0, 0],
  ['google', 'demand_gen', 'paths', 0, 0, 0],
  // One ad per variant at Meta, so one of each and not five.
  ['meta', 'feed', 'headlines', 1, 1, 255],
  ['meta', 'feed', 'descriptions', 0, 1, 255],
  ['meta', 'feed', 'primaryTexts', 1, 1, 1024],
  ['meta', 'feed', 'longHeadlines', 0, 0, 0],
  ['meta', 'feed', 'paths', 0, 0, 0],
  ['microsoft', 'search', 'headlines', 3, 15, 30],
  ['microsoft', 'search', 'descriptions', 2, 4, 90],
  ['microsoft', 'search', 'paths', 0, 2, 15],
  ['microsoft', 'search', 'primaryTexts', 0, 0, 0],
  ['tiktok', 'feed', 'primaryTexts', 1, 5, 100],
  ['tiktok', 'feed', 'headlines', 0, 0, 0],
  ['tiktok', 'feed', 'descriptions', 0, 0, 0],
  ['linkedin', 'feed', 'headlines', 1, 1, 200],
  ['linkedin', 'feed', 'descriptions', 0, 1, 300],
  ['linkedin', 'feed', 'primaryTexts', 1, 1, 3000],
  ['linkedin', 'feed', 'paths', 0, 0, 0],
  ['amazon', 'product', 'headlines', 0, 0, 0],
  ['amazon', 'product', 'primaryTexts', 0, 0, 0],
];
const isWide = (platform: AdsPlatform) => ['google', 'microsoft', 'tiktok'].includes(platform);
for (const [platform, kind, field, min, max, chars] of TEXTS) {
  const set = (what: string, code: PlanProblemCode, path: string, lines: string[]) =>
    broken(
      code,
      platform,
      `${kind} ${field}, ${what}`,
      path,
      ({ ad }) => {
        ad[field] = lines;
      },
      { kind },
    );
  const some = (n: number) => Array.from({ length: n }, (_, i) => `Roof ${i}`);
  if (min > 0) set(`${min - 1}`, 'text_count', `${A}/${field}`, some(min - 1));
  set(`${max + 1}`, 'text_count', `${A}/${field}`, some(max + 1));
  if (max === 0) continue;
  const last = Math.max(min, 1) - 1;
  const other = some(last);
  const at = `${A}/${field}/${last}`;
  set('one empty', 'text_length', at, [...other, ' ']);
  set('one too long', 'text_length', at, [...other, line(chars + 1)]);
  // At Google, Microsoft and TikTok 屋 counts as two; an emoji is one code point at the others.
  if (isWide(platform)) {
    set('one too long in wide characters', 'text_length', at, [
      ...other,
      line(Math.floor(chars / 2) + 1, '屋'),
    ]);
  } else {
    set('one too long in emoji', 'text_length', at, [...other, line(chars + 1, '😀')]);
  }
}
const BUSINESS_NAME: [AdsPlatform, CampaignKind, number][] = [
  ['google', 'search', 25],
  ['google', 'performance_max', 25],
  ['google', 'demand_gen', 25],
  ['meta', 'feed', 75],
  ['microsoft', 'search', 25],
  ['tiktok', 'feed', 40],
  ['linkedin', 'feed', 100],
  ['amazon', 'product', 100],
];
for (const [platform, kind, chars] of BUSINESS_NAME) {
  broken(
    'text_count',
    platform,
    `${kind} without a business name`,
    `${A}/businessName`,
    ({ ad }) => {
      ad.businessName = ' ';
    },
    { kind },
  );
  broken(
    'text_length',
    platform,
    `${kind}, a long business name`,
    `${A}/businessName`,
    ({ ad }) => {
      ad.businessName = line(chars + 1);
    },
    { kind },
  );
}
broken(
  'text_length',
  'google',
  'performance_max without a short description',
  `${A}/descriptions`,
  ({ ad }) => {
    ad.descriptions = [line(61), line(31, '屋')];
  },
  PMAX,
);
for (const platform of PLATFORMS) {
  for (const [what, name] of [
    ['empty', ' '],
    ['81 characters', line(81)],
  ] as const) {
    broken('text_length', platform, `an ad group name, ${what}`, `${G}/name`, ({ g }) => {
      g.name = name;
    });
  }
  broken(
    'text_length',
    platform,
    'names with a line break',
    [`${C}/name`, `${G}/name`],
    ({ c, g }) => {
      c.name = 'Roofs\nNorth';
      g.name = 'Roofs\nNorth';
    },
    { reason: 'characters' },
  );
}
broken('text_length', 'google', 'a campaign name of spaces', `${C}/name`, ({ c }) => {
  c.name = '  ';
});
broken(
  'text_length',
  'tiktok',
  'names with an emoji',
  [`${C}/name`, `${G}/name`],
  ({ c, g }) => {
    c.name = 'Roofs 🏠';
    g.name = 'Roofs 🇳🇱';
  },
  { reason: 'characters' },
);
broken(
  'text_length',
  'tiktok',
  'names with a lone skin tone and a keycap',
  [`${C}/name`, `${G}/name`],
  ({ c, g }) => {
    c.name = 'Roofs \u{1f3fd}';
    g.name = 'Roofs 1\ufe0f\u20e3';
  },
  { reason: 'characters' },
);
broken('text_length', 'linkedin', 'names of 183 bytes', [`${C}/name`, `${G}/name`], ({ c, g }) => {
  c.name = line(61, '€');
  g.name = line(61, '€');
});
for (const platform of ['google', 'meta', 'tiktok', 'linkedin'] as const) {
  const form = (code: PlanProblemCode, what: string, path: string, change: Partial<PlanLeadForm>) =>
    broken(code, platform, `a form, ${what}`, path, ({ plan }) => {
      plan.leadForms = [aLeadForm({ accountId: `acc-${platform}`, ...change })];
    });
  form('text_length', 'no name', `${F}/name`, { name: '' });
  form('text_length', 'a long name', `${F}/name`, { name: line(101) });
  form('text_length', 'no headline', `${F}/headline`, { headline: '' });
  form('text_length', 'a long headline', `${F}/headline`, { headline: line(61) });
  form('text_length', 'no description', `${F}/description`, { description: ' ' });
  form('text_length', 'a long description', `${F}/description`, { description: line(201) });
  form('text_count', 'no field', `${F}/fields`, { fields: [] });
  form('text_count', 'a field twice', `${F}/fields`, { fields: ['email', 'phone', 'email'] });
  if (platform === 'google' || platform === 'linkedin') {
    form('text_count', 'a message', `${F}/fields/1`, { fields: ['email', 'message'] });
  }
}

// ---------- media_missing, media_ratio ----------
type Media = 'images' | 'logos' | 'videos';
const file = (ratio: PlanAd['images'][number]['ratio'], fileId = 'file') => ({ fileId, ratio });
const media = (
  code: 'media_missing' | 'media_ratio',
  platform: AdsPlatform,
  what: string,
  path: string,
  field: Media,
  files: PlanAd['images'],
  options: Options & { reason?: string } = {},
) =>
  broken(
    code,
    platform,
    `${options.kind ?? FIRST_KIND[platform]} ${what}`,
    `${A}/${path}`,
    ({ ad }) => {
      ad[field] = files;
    },
    options,
  );

for (const platform of ['meta', 'tiktok', 'linkedin'] as const) {
  media('media_missing', platform, 'without an image', 'images', 'images', []);
}
media('media_missing', 'tiktok', 'without a video', 'videos', 'videos', []);
media('media_missing', 'google', 'without an image', 'images', 'images', [], DEMAND);
media('media_missing', 'google', 'without a logo', 'logos', 'logos', [], DEMAND);
media('media_missing', 'google', 'without images', 'images', 'images', [], PMAX);
media(
  'media_missing',
  'google',
  'without a wide image',
  'images',
  'images',
  [file('1:1'), file('4:5')],
  PMAX,
);
media(
  'media_missing',
  'google',
  'without a square image',
  'images',
  'images',
  [file('1.91:1'), file('4:5')],
  PMAX,
);
media('media_missing', 'google', 'without a logo', 'logos', 'logos', [], PMAX);

media('media_ratio', 'google', 'an image on search', 'images/0/ratio', 'images', [file('1:1')]);
media('media_ratio', 'microsoft', 'an image', 'images/0/ratio', 'images', [file('1:1')]);
media('media_ratio', 'amazon', 'an image', 'images/0/ratio', 'images', [file('1:1')]);
media('media_ratio', 'google', '9:16', 'images/0/ratio', 'images', [file('9:16')], DEMAND);
media(
  'media_ratio',
  'google',
  '16:9',
  'images/2/ratio',
  'images',
  [file('1.91:1'), file('1:1'), file('16:9')],
  PMAX,
);
media('media_ratio', 'google', 'a wide logo', 'logos/0/ratio', 'logos', [file('1.91:1')], DEMAND);
media(
  'media_ratio',
  'google',
  'a second, wide logo',
  'logos/1/ratio',
  'logos',
  [file('1:1'), file('1.91:1')],
  PMAX,
);
media('media_ratio', 'meta', '16:9', 'images/0/ratio', 'images', [file('16:9')]);
media('media_ratio', 'meta', 'a video 16:9', 'videos/0/ratio', 'videos', [file('16:9')]);
media('media_ratio', 'tiktok', 'a cover 4:5', 'images/0/ratio', 'images', [file('4:5')]);
media('media_ratio', 'tiktok', 'a video 1.91:1', 'videos/0/ratio', 'videos', [file('1.91:1')]);
media('media_ratio', 'linkedin', '9:16', 'images/0/ratio', 'images', [file('9:16')]);
media('media_ratio', 'amazon', 'a video', 'videos/0/ratio', 'videos', [file('16:9')]);

const tooMany = { reason: 'too_many' };
const notUsed = { reason: 'not_used' };
const files = (n: number) => Array.from({ length: n }, (_, i) => file('1:1', `file-${i}`));
media('media_ratio', 'meta', 'two images', 'images', 'images', files(2), tooMany);
media('media_ratio', 'linkedin', 'two images', 'images', 'images', files(2), tooMany);
media('media_ratio', 'meta', 'two videos', 'videos', 'videos', files(2), tooMany);
media('media_ratio', 'tiktok', '51 videos', 'videos', 'videos', files(51), tooMany);
for (const kind of ['performance_max', 'demand_gen'] as const) {
  const images = [file('1.91:1'), ...files(20)];
  media('media_ratio', 'google', '21 images', 'images', 'images', images, { kind, ...tooMany });
  media('media_ratio', 'google', '6 logos', 'logos', 'logos', files(6), { kind, ...tooMany });
  media('media_ratio', 'google', 'a video', 'videos', 'videos', files(1), { kind, ...notUsed });
}
for (const platform of ['google', 'microsoft', 'linkedin'] as const) {
  media('media_ratio', platform, 'a video', 'videos', 'videos', files(1), notUsed);
}
for (const platform of PLATFORMS) {
  media('media_ratio', platform, 'a logo', 'logos', 'logos', files(1), notUsed);
}

// ---------- url, url_domain ----------
const address = (length: number) => 'https://example.com/'.padEnd(length, 'x');
/** Refused, as a wire would not send it (Q41.1197): capitals in `https`, and a cut emoji. */
const UNSENDABLE = [
  ['the scheme in capitals', 'HTTPS://EXAMPLE.com'],
  ['the scheme with a capital', 'Https://www.example.com/'],
  ['a cut emoji in the path', 'https://www.example.com/\ud83c'],
  ['a cut emoji in the query', 'https://www.example.com/?q=\udfe0'],
  ['a cut emoji in the fragment', 'https://www.example.com/#\ud83c'],
] as const;
/** The longest address of an ad (Q41.105, F1 of the merge review). `landingUrl` adds up to 88 characters to it. */
const LONGEST: Record<AdsPlatform, number> = {
  google: 1800,
  meta: 900,
  microsoft: 1800,
  tiktok: 1800,
  linkedin: 400,
  amazon: 1800,
};
for (const [what, url] of [
  ['nothing', ''],
  ['a path', '/roofs'],
  ['no scheme', 'www.example.com'],
  ['no slashes', 'https:www.example.com/'],
  ['three slashes', 'https:///www.example.com/'],
  ['backslashes', 'https:\\\\www.example.com\\'],
  ['http', 'http://www.example.com/'],
  ['a script', 'javascript:alert(1)//example.com'],
  ['a user', 'https://user@www.example.com/'],
  ['a password', 'https://user:secret@www.example.com/'],
  ['an empty user', 'https://@www.example.com/'],
  ['a port', 'https://www.example.com:8443/'],
  ['the usual port', 'https://www.example.com:443/'],
  ['an empty port', 'https://www.example.com:/'],
  ['a placeholder', 'https://www.example.com/{keyword}'],
  ['a closing brace', 'https://www.example.com/?q=}'],
  ['a space before', ' https://www.example.com/'],
  ['a line break inside', 'https://www.example.com/\nroofs'],
  ['a host in percent signs', 'https://%77ww.example.com/'],
  // 1,000 characters, but 1,820 once ä is written as %C3%A4.
  ['1,800 characters passed when encoded', `${address(836)}${'ä'.repeat(164)}`],
  ...UNSENDABLE,
] as const) {
  broken('url', 'google', what, `${A}/finalUrl`, ({ ad }) => {
    ad.finalUrl = url;
  });
}
for (const [what, url] of [
  ['another domain', 'https://www.example.org/'],
  ['a domain that ends alike', 'https://badexample.com/'],
  ['a domain that starts alike', 'https://example.com.evil.test/'],
  ['a final dot', 'https://example.com./'],
  ['the domain in the path', 'https://evil.test/example.com'],
  ['the domain behind #', 'https://evil.test#.example.com'],
  ['a letter that looks alike', 'https://ex\u0430mple.com/'],
] as const) {
  broken('url_domain', 'google', what, `${A}/finalUrl`, ({ ad }) => {
    ad.finalUrl = url;
  });
}
broken('url_domain', 'google', 'no domain at all', `${A}/finalUrl`, nothing, {
  ctx: aContext({ domains: [] }),
});
broken('url_domain', 'google', 'entries that are no domain', `${A}/finalUrl`, nothing, {
  ctx: aContext({ domains: ['', '.', 'a@example.com', 'example.com:443', 'example.com/roofs'] }),
});
for (const platform of PLATFORMS) {
  const most = LONGEST[platform];
  broken('url', platform, `${most + 1} characters`, `${A}/finalUrl`, ({ ad }) => {
    ad.finalUrl = address(most + 1);
  });
  // `ä` is one character and is sent as six.
  broken('url', platform, `${most + 1} characters when encoded`, `${A}/finalUrl`, ({ ad }) => {
    ad.finalUrl = `${address(most - 5)}ä`;
  });
  broken('url_domain', platform, 'the domain of another', `${A}/finalUrl`, ({ ad }) => {
    ad.finalUrl = 'https://www.example.org/';
  });
}
for (const platform of ['google', 'meta', 'tiktok', 'linkedin'] as const) {
  const most = LONGEST[platform];
  for (const member of ['privacyUrl', 'thankYouUrl'] as const) {
    const form = (code: 'url' | 'url_domain', what: string, url: string) =>
      broken(code, platform, `${member}, ${what}`, `${F}/${member}`, ({ plan }) => {
        plan.leadForms = [aLeadForm({ accountId: `acc-${platform}`, [member]: url })];
      });
    form('url', 'http', 'http://example.com/');
    for (const [what, url] of UNSENDABLE) form('url', what, url);
    form('url', `${most + 1} characters`, address(most + 1));
    form('url_domain', 'the domain of another', 'https://example.org/');
  }
}

// ---------- lead_form_unknown, phone_missing ----------
for (const platform of ['meta', 'tiktok', 'linkedin'] as const) {
  broken(
    'lead_form_unknown',
    platform,
    'leads without a form',
    `${A}/leadFormKey`,
    ({ ad }) => {
      ad.leadFormKey = null;
    },
    { goal: 'leads' },
  );
  broken(
    'lead_form_unknown',
    platform,
    'a form where the goal is visits',
    `${A}/leadFormKey`,
    ({ plan, ad }) => {
      plan.leadForms = [aLeadForm({ accountId: `acc-${platform}` })];
      ad.leadFormKey = 'f1';
    },
  );
}
for (const platform of ['google', 'meta', 'tiktok', 'linkedin'] as const) {
  broken(
    'lead_form_unknown',
    platform,
    'no form with this key',
    `${A}/leadFormKey`,
    ({ ad }) => {
      ad.leadFormKey = 'f2';
    },
    { goal: 'leads' },
  );
  const other = platform === 'google' ? 'acc-meta' : 'acc-google';
  broken(
    'lead_form_unknown',
    platform,
    'the form of another account',
    `${A}/leadFormKey`,
    ({ plan, ad }) => {
      plan.leadForms = [aLeadForm({ accountId: other })];
      ad.leadFormKey = 'f1';
    },
    { goal: 'leads' },
  );
}
for (const platform of ['microsoft', 'amazon'] as const) {
  broken(
    'lead_form_unknown',
    platform,
    'has no forms',
    [`${A}/leadFormKey`, `${F}/accountId`],
    ({ plan, ad }) => {
      plan.leadForms = [aLeadForm({ accountId: `acc-${platform}` })];
      ad.leadFormKey = 'f1';
    },
  );
}
for (const platform of ['google', 'meta', 'microsoft'] as const) {
  broken(
    'phone_missing',
    platform,
    'calls without a phone',
    `${A}/phone`,
    ({ ad }) => {
      ad.phone = null;
    },
    { goal: 'calls' },
  );
}
for (const platform of PLATFORMS) {
  broken('phone_missing', platform, 'a phone without its country', `${A}/phone`, ({ ad }) => {
    ad.phone = '0201234567';
  });
}
for (const phone of [
  '',
  '+0201234567',
  '+312012',
  '+3120123456789012',
  '+31 20 1234567',
  '+31201234567\n',
]) {
  broken(
    'phone_missing',
    'google',
    JSON.stringify(phone),
    `${A}/phone`,
    ({ ad }) => {
      ad.phone = phone;
    },
    { goal: 'calls' },
  );
}

// ---------- the tests ----------

const errors = (problems: PlanProblem[]) => problems.filter((p) => p.severity === 'error');

/** No problem at all. */
function expectValid(plan: AdPlan, ctx = aContext()): void {
  expectEqual(checkPlan(plan, ctx), { plan, problems: [] });
}

describe('valid plans', () => {
  const kinds: [AdsPlatform, CampaignKind][] = [
    ...PLATFORMS.map((p): [AdsPlatform, CampaignKind] => [p, FIRST_KIND[p]]),
    ['google', 'performance_max'],
    ['google', 'demand_gen'],
  ];
  const all = kinds.flatMap(([p, kind]) => GOALS[p].map((goal) => [p, kind, goal] as const));

  it.each(all)('%s %s for %s', (platform, kind, goal) => {
    const plan = aPlanFor(platform, kind, goal);
    const warning = goal === 'sales' && ['meta', 'tiktok'].includes(platform);
    expect(checkPlan(plan, aContext())).toEqual({
      plan,
      problems: warning
        ? [{ ...problem('goal_not_supported', C, 'not_optimised'), severity: 'warning' }]
        : [],
    });
  });

  const both = (platform: AdsPlatform) => ({
    images: [file('1.91:1'), file('1:1'), ...files(18)].slice(0, platform === 'google' ? 20 : 1),
  });

  it.each([
    [
      'google',
      'the last day it may start',
      ({ c }) => Object.assign(c, { startDay: '2028-01-10' }),
    ],
    [
      'google',
      'one day only, today',
      ({ c }) => Object.assign(c, { startDay: '2027-01-10', endDay: '2027-01-10' }),
    ],
    ['google', 'a click limit with clicks', ({ c }) => Object.assign(c.bid, { maxClickMinor: 50 })],
    ['tiktok', 'a click limit with clicks', ({ c }) => Object.assign(c.bid, { maxClickMinor: 50 })],
    [
      'linkedin',
      'a click limit with clicks',
      ({ c }) => Object.assign(c.bid, { maxClickMinor: 50 }),
    ],
    [
      'meta',
      'a click limit with conversions',
      ({ c }) => Object.assign(c.bid, { strategy: 'max_conversions', maxClickMinor: 50 }),
    ],
    [
      'google',
      'a target cost',
      ({ c }) => Object.assign(c.bid, { strategy: 'target_cost', targetMinor: 1 }),
    ],
    ['google', '1 km', ({ place }) => Object.assign(place, radius, { radiusKm: 1 })],
    [
      'meta',
      '80 km at the edge of the map',
      ({ place }) => Object.assign(place, { radiusKm: 80, latitude: -90, longitude: 180 }),
    ],
    [
      'meta',
      'a radius at 0, 0',
      ({ place }) => Object.assign(place, { radiusKm: 5, latitude: 0, longitude: 0 }),
    ],
    [
      'google',
      'an excluded place',
      ({ c }) => c.targeting.excludedPlaces.push(aPlace({ city: 'Utrecht' })),
    ],
    ['google', 'from 65', ({ c }) => Object.assign(c.targeting, { ageMin: 65 })],
    ['google', '18 to 64', ({ c }) => Object.assign(c.targeting, { ageMin: 18, ageMax: 64 })],
    ['tiktok', '25 to 54', ({ c }) => Object.assign(c.targeting, { ageMin: 25, ageMax: 54 })],
    [
      'meta',
      '65 to 65, women',
      ({ c }) => Object.assign(c.targeting, { ageMin: 65, ageMax: 65, gender: 'female' }),
    ],
    ['linkedin', '20 to 40', ({ c }) => Object.assign(c.targeting, { ageMin: 20, ageMax: 40 })],
    ['microsoft', 'a language', ({ c }) => c.targeting.languages.push('nl')],
    [
      'meta',
      'an interest',
      ({ c }) => c.targeting.targets.push({ facet: 'interest', words: 'roofs' }),
    ],
    [
      'linkedin',
      'a seniority',
      ({ c }) => c.targeting.targets.push({ facet: 'seniority', words: 'owner' }),
    ],
    [
      'google',
      'the longest keywords, one text with three matches',
      ({ c, g }) => {
        c.negativeKeywords = ['x'.repeat(80), words(10), '屋'.repeat(40)];
        g.keywords = [
          { text: 'x'.repeat(80), match: 'exact' },
          { text: words(10), match: 'exact' },
          { text: '屋'.repeat(40), match: 'exact' },
          { text: 'roof', match: 'exact' },
          { text: 'roof', match: 'phrase' },
          { text: 'roof', match: 'broad' },
        ];
      },
    ],
    ['amazon', 'a negative keyword', ({ c }) => c.negativeKeywords.push('free')],
    [
      'google',
      '20 ad groups of 6 ads, the same keys in each',
      ({ c, g, ad }) => {
        c.adGroups = groups(20, { ...g, ads: ads(6, ad) });
      },
    ],
    ...PLATFORMS.map((platform): [AdsPlatform, string, (p: Parts) => unknown] => [
      platform,
      'the longest address',
      ({ ad }) => Object.assign(ad, { finalUrl: address(LONGEST[platform]) }),
    ]),
    [
      'google',
      'the domain itself, in capitals',
      ({ ad }) => Object.assign(ad, { finalUrl: 'https://EXAMPLE.com' }),
    ],
    [
      'meta',
      'a whole emoji in the path, the query and the fragment',
      ({ ad }) => Object.assign(ad, { finalUrl: 'https://example.com/🏠?q=🏠#🏠' }),
    ],
    ['google', 'a phone beside visits', ({ ad }) => Object.assign(ad, { phone: '+12025550123' })],
    ['meta', 'a video with its still', ({ ad }) => ad.videos.push(file('9:16'))],
    [
      'linkedin',
      'names of 180 bytes',
      ({ c, g }) =>
        Object.assign(c, { name: line(60, '€') }) && Object.assign(g, { name: line(60, '€') }),
    ],
    [
      'tiktok',
      'digits and signs in a name, which are no emoji',
      ({ c }) => Object.assign(c, { name: 'Roofs #1 * 2027' }),
    ],
    ['meta', 'an emoji in a name', ({ c }) => Object.assign(c, { name: 'Roofs 🏠' })],
    [
      'meta',
      'a form that no ad uses, with a message',
      ({ plan }) => plan.leadForms.push(aLeadForm({ accountId: 'acc-meta', fields: ['message'] })),
    ],
  ] as [AdsPlatform, string, (p: Parts) => unknown][])('%s: %s', (platform, _, change) => {
    expectValid(planOf(platform, change));
  });

  it('google: a form on a search ad, whatever the goal', () => {
    for (const goal of GOALS.google) {
      const plan = aPlanFor('google', 'search', goal);
      plan.leadForms = [aLeadForm()];
      parts(plan).ad.leadFormKey = 'f1';
      expectValid(plan);
    }
  });

  it('google: 20 images and 5 logos, a language and an interest on demand_gen', () => {
    expectValid(
      planOf('google', ({ ad }) => Object.assign(ad, both('google'), { logos: files(5) }), PMAX),
    );
    const demand = planOf(
      'google',
      ({ c, ad }) => {
        Object.assign(ad, both('google'), { logos: files(5) });
        c.targeting.languages = ['nl'];
        c.targeting.targets = [{ facet: 'interest', words: 'roofs' }];
      },
      DEMAND,
    );
    expectValid(demand);
  });

  it.each(TEXTS.filter(([, , , , max]) => max > 0))(
    '%s %s: the most and longest %s',
    (platform, kind, field, _min, max, chars) => {
      const wide = isWide(platform);
      const longest = [line(chars), wide ? line(Math.floor(chars / 2), '屋') : line(chars, '😀')];
      for (const text of longest) {
        const plan = planOf(
          platform,
          ({ ad }) => {
            ad[field] = Array.from({ length: max }, (_, i) => (i === 0 ? text : 'Roof'));
          },
          { kind },
        );
        expectValid(plan);
      }
    },
  );

  it.each(BUSINESS_NAME)('%s %s: a business name of %i', (platform, kind, chars) => {
    expectValid(
      planOf(platform, ({ ad }) => Object.assign(ad, { businessName: line(chars) }), { kind }),
    );
  });

  it('performance_max: one description of 60 is enough', () => {
    for (const short of [line(60), line(30, '屋')]) {
      expectValid(
        planOf('google', ({ ad }) => Object.assign(ad, { descriptions: [line(90), short] }), PMAX),
      );
    }
  });

  it('a lead form with the longest texts', () => {
    const form = aLeadForm({ name: line(100), headline: line(60), description: line(200) });
    form.fields = ['full_name', 'email', 'phone', 'postal_code', 'city'];
    expectValid(aPlan({ leadForms: [form] }));
  });

  it('domains in capitals and with letters of other alphabets', () => {
    const plan = (finalUrl: string) =>
      planOf('google', ({ ad }) => Object.assign(ad, { finalUrl }));
    expectValid(plan('https://www.example.com/'), aContext({ domains: ['Example.COM'] }));
    expectValid(plan('https://dächer.example/'), aContext({ domains: ['dächer.example'] }));
    expectValid(plan('https://xn--dcher-gra.example/'), aContext({ domains: ['dächer.example'] }));
  });
});

describe('the longest address with what landingUrl adds', () => {
  // By hand, with two markers of 12: '?' or '&' 1, 'utm_source=' 11 and the platform's name, '&utm_medium=paid' 16,
  // '&utm_campaign=' 14 + 12, '&utm_content=' 13 + 12: 79 and the name.
  const ADDED: Record<AdsPlatform, number> = {
    google: 85,
    meta: 83,
    microsoft: 88,
    tiktok: 85,
    linkedin: 87,
    amazon: 85,
  };
  // What `createAd` of the wire refuses above (packages/ads-wire-meta/src/ad.ts, packages/ads-wire-linkedin/src/ads.ts),
  // written out, because this package imports no wire. Microsoft's is of its brief (TADB, Q41.812), not built yet.
  // TikTok's wire has no limit; Google and Amazon have no wire and no number.
  const TAKES: Partial<Record<AdsPlatform, number>> = {
    meta: 1000,
    linkedin: 500,
    microsoft: 2048,
  };

  it.each(PLATFORMS)('%s', (platform) => {
    const most = LONGEST[platform];
    const marks = {
      platform,
      campaignMarker: objectMarker('acc', 'plan-1', 'c1', null),
      adMarker: objectMarker('acc', 'plan-1', 'c1/g1/a1', 'ff'),
    };
    const ends = ['', '?', '?a=1', '#roofs', '?a=1#roofs', 'ä', '?q=ä'];
    const added = ends.map((end) => {
      const sent = end.replace('ä', '%C3%A4').length;
      const finalUrl = `${address(most - sent)}${end}`;
      expectValid(planOf(platform, ({ ad }) => Object.assign(ad, { finalUrl })));
      const landing = landingUrl(finalUrl, marks);
      const length = Math.max(landing.length, new URL(landing).href.length);
      expect(length, end).toBeLessThanOrEqual(TAKES[platform] ?? Number.POSITIVE_INFINITY);
      return length - most;
    });
    expect(Math.max(...added)).toBe(ADDED[platform]);
  });
});

describe('the smallest budget', () => {
  const at = (dailyMinor: number, ctx: PlanContext, kind: CampaignKind = 'search') =>
    checkPlan(
      planOf('google', ({ c }) => Object.assign(c, { dailyMinor }), { kind }),
      ctx,
    ).problems;
  const tooLow = [problem('budget_below_minimum', `${C}/dailyMinor`)];

  it.each([
    // 1.00 and 5.00 dollars.
    ['USD', undefined, 'search', 100],
    ['USD', undefined, 'demand_gen', 500],
    // A rate for US dollars changes nothing.
    ['USD', '0.5', 'search', 100],
    // 1.00 x 150.37 = 150.37 yen, 5.00 x 150.37 = 751.85 yen: no smaller unit than the yen.
    ['JPY', '150.37', 'search', 151],
    ['JPY', '150.37', 'demand_gen', 752],
    ['JPY', '150', 'search', 150],
    // 0.30712 and 1.5356 dinar are 307.12 and 1,535.6 fils.
    ['KWD', '0.30712', 'search', 308],
    ['KWD', '0.30712', 'demand_gen', 1536],
    ['EUR', '0.920000000001', 'search', 93],
  ] as const)('%s at %s, %s: %i', (currency, rate, kind, smallest) => {
    const ctx = inCurrency(currency, rate === undefined ? {} : { [currency]: rate });
    expect(at(smallest, ctx, kind)).toEqual([]);
    expect(at(smallest - 1, ctx, kind)).toEqual(tooLow);
  });

  it('a currency named as a member of every object has no rate', () => {
    expect(at(100, inCurrency('constructor'))).toEqual([
      { ...problem('budget_below_minimum', `${C}/dailyMinor`, 'no_rate'), severity: 'warning' },
    ]);
  });
});

describe('restricted categories', () => {
  it.each(RESTRICTED)('a valid plan for %s passes', (category) => {
    for (const platform of PLATFORMS) {
      expectValid(planOf(platform, ({ c }) => Object.assign(c, { categories: [category] })));
    }
    for (const platform of ['google', 'meta', 'microsoft'] as const) {
      const plan = planOf(platform, ({ c, place }) => {
        c.categories = [category];
        Object.assign(place, radius, { radiusKm: 25 });
      });
      expectValid(plan);
    }
  });

  it('employment by job function passes at LinkedIn', () => {
    const plan = planOf('linkedin', ({ c }) => {
      c.categories = ['employment'];
      c.targeting.targets = [{ facet: 'job_function', words: 'sales' }];
    });
    expectValid(plan);
  });

  it('political never passes, whatever stands beside it', () => {
    const categories: Category[] = ['housing', 'employment', 'credit', 'political'];
    // Every set of the other three.
    for (let set = 0; set < 8; set++) {
      const chosen = categories.filter((c, i) => c === 'political' || (set >> i) % 2 === 1);
      for (const platform of PLATFORMS) {
        for (const goal of GOALS[platform]) {
          const plan = planOf(platform, ({ c }) => Object.assign(c, { categories: chosen }), {
            goal,
          });
          expect(errors(checkPlan(plan, aContext()).problems)).toEqual([
            problem('political_not_allowed', `${C}/categories/${chosen.length - 1}`),
          ]);
        }
      }
    }
  });
});

describe('broken plans', () => {
  it.each(CASES.map((c) => [c.name, c] as const))('%s', (_, { plan, ctx, problems }) => {
    expectEqual(checkPlan(plan, ctx), { plan, problems });
  });

  it('there is one for every platform a row of the table names', () => {
    const rows: Partial<Record<PlanProblemCode, AdsPlatform[]>> = {
      key_duplicate: PLATFORMS,
      account_unknown: PLATFORMS,
      account_platform: PLATFORMS,
      kind_not_supported: PLATFORMS,
      goal_not_supported: ['meta', 'tiktok', 'linkedin', 'amazon'],
      budget_below_minimum: PLATFORMS,
      dates: PLATFORMS,
      bid_not_supported: PLATFORMS,
      place_missing: PLATFORMS,
      place_radius: PLATFORMS,
      targeting_restricted: PLATFORMS,
      political_not_allowed: PLATFORMS,
      facet_not_supported: PLATFORMS,
      keywords_missing: ['google', 'microsoft'],
      keywords_not_supported: ['google', 'meta', 'tiktok', 'linkedin', 'amazon'],
      keyword_text: ['google', 'microsoft', 'amazon'],
      ads_count: PLATFORMS,
      text_count: PLATFORMS,
      text_length: PLATFORMS,
      media_missing: ['google', 'meta', 'tiktok', 'linkedin'],
      media_ratio: PLATFORMS,
      url: PLATFORMS,
      url_domain: PLATFORMS,
      lead_form_unknown: PLATFORMS,
      phone_missing: PLATFORMS,
    };
    for (const [code, platforms] of Object.entries(rows)) {
      const found = new Set(CASES.filter((c) => c.code === code).map((c) => c.platform));
      expect([...found].sort(), code).toEqual([...platforms].sort());
    }
    expect(new Set(CASES.map((c) => c.code))).toEqual(new Set(Object.keys(rows)));
    expect(new Set(CASES.map((c) => c.name)).size).toBe(CASES.length);
  });
});

describe('several problems', () => {
  it('all come back, in the order of the plan', () => {
    const plan = aPlanFor('google', 'search', 'visits');
    const { c, g, ad } = parts(plan);
    c.accountId = 'acc-other';
    c.dailyMinor = 0;
    c.targeting.places = [];
    c.categories = ['political'];
    c.localServices = true;
    g.ads = [
      ad,
      anAd({
        key: 'a1',
        finalUrl: 'http://example.org/{x}',
        headlines: [],
        phone: '0',
        leadFormKey: 'f9',
      }),
    ];
    plan.campaigns.push({
      ...c,
      key: 'c1',
      accountId: 'acc-google',
      adGroups: [anAdGroup({ keywords: [] })],
    });
    plan.leadForms = [aLeadForm({ accountId: 'acc-other', fields: [] })];
    const second = `${G}/ads/1`;
    const D = '/campaigns/1';
    expect(checkPlan(plan, aContext()).problems.map((p) => [p.code, p.path])).toEqual([
      ['account_unknown', `${C}/accountId`],
      ['budget_below_minimum', `${C}/dailyMinor`],
      ['place_missing', `${T}/places`],
      ['political_not_allowed', `${C}/categories/0`],
      ['kind_not_supported', `${C}/localServices`],
      ['key_duplicate', `${second}/key`],
      ['url', `${second}/finalUrl`],
      ['url_domain', `${second}/finalUrl`],
      ['text_count', `${second}/headlines`],
      ['lead_form_unknown', `${second}/leadFormKey`],
      ['phone_missing', `${second}/phone`],
      ['key_duplicate', `${D}/key`],
      ['budget_below_minimum', `${D}/dailyMinor`],
      ['place_missing', `${D}/targeting/places`],
      ['political_not_allowed', `${D}/categories/0`],
      ['kind_not_supported', `${D}/localServices`],
      ['keywords_missing', `${D}/adGroups/0/keywords`],
      ['account_unknown', `${F}/accountId`],
      ['text_count', `${F}/fields`],
    ]);
  });

  it('a plan full of them gets an answer', () => {
    const plan = aPlan();
    parts(plan).ad.headlines = new Array(80_000).fill('');
    const { problems } = checkPlan(plan, aContext());
    // Too many, and each one empty.
    expect(problems).toHaveLength(80_001);
  });

  it('strange texts and a strange context never throw', () => {
    const strange = [
      '\ud800',
      '\u0000',
      'https://[',
      'https://\ud800.example.com',
      '🏠'.repeat(300),
    ];
    for (const text of strange) {
      const plan = aPlan({ leadForms: [aLeadForm({ privacyUrl: text, name: text })] });
      const { c, g, ad } = parts(plan);
      Object.assign(ad, { finalUrl: text, businessName: text, headlines: [text], phone: text });
      Object.assign(g, { name: text, keywords: [{ text, match: 'exact' }] });
      c.negativeKeywords = [text];
      expect(
        errors(checkPlan(plan, aContext({ domains: [text] })).problems).length,
      ).toBeGreaterThan(3);
    }
    const ctx = aContext();
    ctx.accounts = ctx.accounts.map((account) => ({ ...account, today: 'today' }));
    expect(checkPlan(aPlan(), ctx).problems).toEqual([problem('dates', `${C}/startDay`)]);
  });
});
