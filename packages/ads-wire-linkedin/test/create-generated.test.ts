// @vitest-environment node
// Q41.1016 and Q41.1017 over 2,000 generated plans, right and wrong, the same on every run: each
// gives a safe campaign and a safe ad group, or throws a `TypeError`. A wrong plan is a right one
// with one or two mistakes of `MISTAKES`, so the test knows which of the two requests must throw.
import { describe, expect, it } from 'vitest';
import { minorExact } from '../src/amounts.ts';
import { wire } from '../src/index.ts';
import type {
  CreateAdGroupInput,
  CreateCampaignInput,
  WireBid,
  WireCategory,
  WireContext,
  WireRequest,
} from '../src/wire.ts';
import { BASE_CONTEXT } from './fixtures.ts';
import { mulberry32 } from './random.ts';

const COUNT = 2_000;
const SEED = 41_1017;
const DAY_MS = 86_400_000;

const random = mulberry32(SEED);
const whole = (from: number, to: number) => from + Math.floor(random() * (to - from + 1));
const pick = <T>(items: readonly T[]): T => items[whole(0, items.length - 1)] as T;
const some = <T>(items: readonly T[]) => items.filter(() => random() < 0.3);
const digits = () => `${whole(1, 999_999_999)}`;
const amount = () => pick([1, whole(1, 100), whole(100, 100_000), Number.MAX_SAFE_INTEGER]);
const dayAt = (ms: number) => new Date(ms).toISOString().slice(0, 10);

interface Plan {
  ctx: WireContext;
  campaign: CreateCampaignInput;
  adGroup: CreateAdGroupInput;
}

const rightBid = (): WireBid =>
  pick<() => WireBid>([
    () => ({ strategy: 'max_clicks', targetMinor: null, maxClickMinor: null }),
    () => ({ strategy: 'max_clicks', targetMinor: null, maxClickMinor: amount() }),
    () => ({ strategy: 'max_conversions', targetMinor: null, maxClickMinor: null }),
    () => ({ strategy: 'target_cost', targetMinor: amount(), maxClickMinor: null }),
  ])();

function rightPlan(): Plan {
  const now = Date.parse('2026-12-21T10:00:00.000Z') + whole(0, 400 * DAY_MS);
  const startDay = dayAt(now + whole(-40, 90) * DAY_MS);
  // The last day is today or later, and not before the first.
  const endDay = dayAt(Math.max(now, Date.parse(startDay)) + whole(0, 60) * DAY_MS);
  const [currency, currencyDigits] = pick([
    ['USD', 2],
    ['JPY', 0],
    ['EUR', 2],
    ['KWD', 3],
  ] as const);
  const marker = digits();
  const name = `${pick(['Roofers', 'Übung ', '屋', '👨‍👩‍👧', '', '"\\\n'])
    .repeat(whole(1, 60))
    .trim()} [${marker}]`;
  const categories = some<WireCategory>(['housing', 'employment', 'credit', 'political']);
  const free = categories.every((category) => category === 'political');
  const place = () => ({ kind: 'platform', id: `urn:li:geo:${digits()}`, label: 'E' }) as const;
  const common = {
    name,
    marker,
    goal: pick(['leads', 'calls', 'sales', 'visits'] as const),
    startDay,
    endDay,
    bid: rightBid(),
    targeting: {
      places: Array.from({ length: whole(1, 4) }, place),
      excludedPlaces: Array.from({ length: whole(0, 2) }, place),
      languages: some(['en', 'de', 'pt-BR', 'zh-Hant', 'nb']),
      ageMin: free ? pick([null, 18, 25, 40]) : null,
      ageMax: free ? pick([null, 40, 65]) : null,
      gender: free ? pick(['all', 'female', 'male'] as const) : 'all',
      targets: some([
        { facet: 'industry', id: 'urn:li:industry:9', label: 'E' },
        { facet: 'seniority', id: 'urn:li:seniority:7', label: 'E' },
      ] as const),
    },
    categories,
    requestId: '0123456789abcdef0123456789abcdef',
  };
  return {
    ctx: {
      ...BASE_CONTEXT,
      accountId: digits(),
      identityId: digits(),
      currency,
      currencyDigits,
      now: new Date(now).toISOString(),
    },
    campaign: {
      ...common,
      kind: 'feed',
      status: 'paused',
      dailyMinor: null,
      negativeKeywords: [],
      localServices: false,
    },
    adGroup: {
      ...common,
      campaignId: digits(),
      campaignKind: 'feed',
      status: pick(['active', 'paused']),
      dailyMinor: amount(),
    },
  };
}

/** Changes members that both creates have. */
const both = (plan: Plan, change: object) => {
  Object.assign(plan.campaign, change);
  Object.assign(plan.adGroup, change);
};
const targeting = (plan: Plan, change: object) =>
  both(plan, { targeting: { ...plan.adGroup.targeting, ...change } });

type Refused = 'both' | 'campaign' | 'adGroup';
const MISTAKES: Record<string, [Refused, (plan: Plan) => void]> = {
  'an end before the start': [
    'both',
    (p) => both(p, { startDay: '2030-03-01', endDay: `2030-02-${whole(10, 28)}` }),
  ],
  'an end that is over': [
    'both',
    (p) => both(p, { endDay: dayAt(Date.parse(p.ctx.now) - whole(1, 30) * DAY_MS) }),
  ],
  'no end': ['both', (p) => both(p, { endDay: pick([null, undefined, '', '2027-13-01']) })],
  'a wrong start': ['both', (p) => both(p, { startDay: pick([null, 'soon', '2027-02-29']) })],
  'a name without its marker': ['both', (p) => both(p, { name: `${p.adGroup.name}.` })],
  'a wrong account': ['both', (p) => Object.assign(p.ctx, { accountId: pick(['', 'x', '1,2']) })],
  'another kind': [
    'both',
    (p) => {
      p.campaign.kind = pick(['search', 'performance_max', 'demand_gen', 'product']);
      p.adGroup.campaignKind = p.campaign.kind;
    },
  ],
  'an active campaign': ['campaign', (p) => Object.assign(p.campaign, { status: 'active' })],
  'a budget on the campaign': [
    'campaign',
    (p) => Object.assign(p.campaign, { dailyMinor: amount() }),
  ],
  'local services': ['campaign', (p) => Object.assign(p.campaign, { localServices: true })],
  'a wrong budget': [
    'adGroup',
    (p) => Object.assign(p.adGroup, { dailyMinor: pick([null, 0, -amount(), 0.5, 2 ** 53]) }),
  ],
  'no page': ['adGroup', (p) => Object.assign(p.ctx, { identityId: pick([null, '', 'x']) })],
  'a wrong campaign': ['adGroup', (p) => Object.assign(p.adGroup, { campaignId: '../1' })],
  'no place': ['adGroup', (p) => targeting(p, { places: [] })],
  'a radius': [
    'adGroup',
    (p) => targeting(p, { places: [{ kind: 'radius', latitude: 1, longitude: 2, km: 3 }] }),
  ],
  'a language LinkedIn has not': ['adGroup', (p) => targeting(p, { languages: ['en', 'xx'] })],
  "a limit that is not the strategy's": [
    'adGroup',
    (p) => {
      const strategy = pick(['max_conversions', 'target_cost'] as const);
      const targetMinor = strategy === 'target_cost' ? amount() : null;
      both(p, { bid: { strategy, targetMinor, maxClickMinor: pick([0, amount()]) } });
    },
  ],
  "a target that is not the strategy's": [
    'adGroup',
    (p) => {
      const strategy = pick(['max_clicks', 'max_conversions'] as const);
      const maxClickMinor = strategy === 'max_clicks' ? pick([null, amount()]) : null;
      both(p, { bid: { strategy, targetMinor: pick([0, amount()]), maxClickMinor } });
    },
  ],
  'a target cost without a target': [
    'adGroup',
    (p) =>
      both(p, {
        bid: {
          strategy: 'target_cost',
          targetMinor: pick([null, 0, -amount()]),
          maxClickMinor: null,
        },
      }),
  ],
  'a limit of nothing': [
    'adGroup',
    (p) =>
      both(p, {
        bid: { strategy: 'max_clicks', targetMinor: null, maxClickMinor: pick([0, -amount()]) },
      }),
  ],
};

const plans = Array.from({ length: COUNT }, () => {
  const plan = rightPlan();
  const mistakes = random() < 0.5 ? [] : [pick(Object.keys(MISTAKES)), pick(Object.keys(MISTAKES))];
  const made = random() < 0.7 ? mistakes.slice(1) : mistakes;
  for (const mistake of made) MISTAKES[mistake]?.[1](plan);
  const refused = made.map((mistake) => MISTAKES[mistake]?.[0]);
  const refuses = (one: Refused) => refused.some((r) => r === one || r === 'both');
  return { plan, made, campaignFails: refuses('campaign'), adGroupFails: refuses('adGroup') };
});

/** The request, or null after a `TypeError`. Another exception fails the test. */
function built(build: () => WireRequest): WireRequest | null {
  try {
    return build();
  } catch (error) {
    if (error instanceof TypeError) return null;
    throw error;
  }
}

function common(request: WireRequest, { ctx, adGroup }: Plan) {
  expect(wire.accountOf(request)).toBe(ctx.accountId);
  const body = JSON.parse(String(request.body));
  expect(body.name.endsWith(` [${adGroup.marker}]`)).toBe(true);
  expect(Buffer.byteLength(body.name)).toBeLessThanOrEqual(200);
  expect(body.runSchedule.start).toBeGreaterThanOrEqual(Date.parse(ctx.now));
  expect(body.runSchedule.start).toBeGreaterThanOrEqual(Date.parse(adGroup.startDay));
  return body;
}

describe(`${COUNT} generated plans`, () => {
  it('make every mistake, and leave many plans right', () => {
    const made = new Set(plans.flatMap((p) => p.made));
    expect([...made].sort()).toEqual(Object.keys(MISTAKES).sort());
    expect(plans.filter((p) => p.made.length === 0).length).toBeGreaterThan(COUNT / 3);
  });

  it('give a draft campaign or a TypeError', () => {
    for (const { plan, made, campaignFails } of plans) {
      const request = built(() => wire.operations.createCampaign.build(plan.ctx, plan.campaign));
      expect(request === null, `${made}`).toBe(campaignFails);
      if (request === null) continue;
      expect(request.body).not.toContain('ACTIVE');
      const body = common(request, plan);
      expect(Object.keys(body)).toEqual(['account', 'name', 'runSchedule', 'status']);
      expect(Object.keys(body.runSchedule)).toEqual(['start']);
      expect(body.status).toBe('DRAFT');
    }
  });

  it('give an ad group with a budget, an end, a statement and a place, or a TypeError', () => {
    for (const { plan, made, adGroupFails } of plans) {
      const { ctx, adGroup } = plan;
      const request = built(() => wire.operations.createAdGroup.build(ctx, adGroup));
      expect(request === null, `${made}`).toBe(adGroupFails);
      if (request === null) continue;
      expect(request.body).not.toContain('PAUSED');
      const body = common(request, plan);
      expect(body.status).toBe(adGroup.status === 'paused' ? 'DRAFT' : 'ACTIVE');
      expect(body.runSchedule.end).toBeGreaterThan(body.runSchedule.start);
      expect(body.runSchedule.end).toBe(Date.parse(adGroup.endDay) + DAY_MS);

      const minor = (money: { amount: string; currencyCode: string }) => {
        expect(money.currencyCode).toBe(ctx.currency);
        return minorExact(money.amount, ctx.currencyDigits);
      };
      expect(minor(body.dailyBudget)).toBeGreaterThan(0);
      expect(minor(body.dailyBudget)).toBe(adGroup.dailyMinor);
      const { targetMinor, maxClickMinor } = adGroup.bid;
      expect(minor(body.unitCost)).toBe(targetMinor ?? maxClickMinor ?? 0);
      // Only automatic bidding has no price, and it is charged by impressions.
      if (minor(body.unitCost) === 0) {
        expect(['MAX_LEAD', 'MAX_CLICK']).toContain(body.optimizationTargetType);
        expect(body.costType).toBe('CPM');
      }

      const political = adGroup.categories.includes('political');
      expect(body.politicalIntent).toBe(political ? 'POLITICAL' : 'NOT_POLITICAL');
      const places = body.targetingCriteria.include.and[0].or['urn:li:adTargetingFacet:locations'];
      expect(places).toEqual([...new Set(adGroup.targeting.places.map((p) => 'id' in p && p.id))]);
    }
  });
});
