// @vitest-environment node
// Q41.108, the changing half of `planChanges`: what the plan and the accounts have and say differently.
// And `planVersionProblems`: what a new version of a plan may not change. The properties over generated
// pairs are in `diff-create.test.ts`.
import { describe, expect, it } from 'vitest';
import {
  type AdPlan,
  type AdsPlatform,
  type Change,
  type ChangeBasis,
  changeKey,
  checkPlan,
  type LiveObject,
  type PlanAd,
  type PlanAdGroup,
  type PlanCampaign,
  type PlanLeadForm,
  type PlanProblem,
  planChanges,
  planVersionProblems,
} from '../src/index.ts';
import { applyChanges } from './apply.ts';
import {
  aCampaign,
  aContext,
  aLeadForm,
  aLiveObject,
  anAd,
  anAdGroup,
  aPlace,
  aPlan,
  aPlanFor,
  liveOf,
} from './plans.ts';

const END_DAYS = Object.fromEntries(aContext().accounts.map(({ id }) => [id, '2027-02-14']));
const BASIS: ChangeBasis = { kind: 'plan', planId: 'plan-1', version: 4 };

const diff = (plan: AdPlan, live: LiveObject[], endDays: Record<string, string> = END_DAYS) =>
  planChanges({ planId: 'plan-1', version: 4, plan, live, endDays });

function accepted(plan: AdPlan): AdPlan {
  const { problems } = checkPlan(plan, aContext());
  expect(problems.filter(({ severity }) => severity === 'error')).toEqual([]);
  return plan;
}

/** The live objects with these members changed, by kind and path. */
const having = (live: LiveObject[], changes: Record<string, Partial<LiveObject>>): LiveObject[] => {
  const names = live.map(({ kind, planKey }) => `${kind} ${planKey}`);
  for (const name of Object.keys(changes)) expect(names).toContain(name);
  return live.map((object) => ({ ...object, ...changes[`${object.kind} ${object.planKey}`] }));
};

/** One short text per change: the reason, what it does, and the object it names. */
const told = (changes: Change[], live: LiveObject[]): string[] =>
  changes.map(({ reason: { code }, action }) => {
    if (action.kind === 'create_keywords') return `${code} keywords ${action.parentKey}`;
    if ('marker' in action) return `${code} ${action.planKey}`;
    if (!('objectId' in action)) throw new Error(action.kind);
    const object = live.find(({ id }) => id === action.objectId);
    const name = object ? `${object.kind} ${object.planKey} ${object.id}` : `new ${changes.length}`;
    if (action.kind === 'set_status') return `${code} ${action.status} ${name}`;
    if (action.kind === 'set_budget')
      return `${code} ${action.fromMinor}>${action.toMinor} ${name}`;
    if (action.kind === 'set_end_day') return `${code} ${action.fromDay}>${action.toDay} ${name}`;
    throw new Error(action.kind);
  });

/** The answer as texts, and a second answer once it was applied: it must be empty. */
function answer(plan: AdPlan, live: LiveObject[]): { changes: string[]; problems: PlanProblem[] } {
  const { changes, problems } = diff(plan, live);
  expect(diff(plan, live.toReversed())).toEqual({ changes, problems });
  expect(diff(plan, applyChanges(live, changes))).toEqual({ changes: [], problems });
  return { changes: told(changes, live), problems };
}

const problem = (
  code: PlanProblem['code'],
  path: string,
  params: PlanProblem['params'] = {},
): PlanProblem => ({
  code,
  path,
  severity: code === 'gone_at_platform' ? 'warning' : 'error',
  params,
});

const only = (plan: AdPlan): PlanCampaign => plan.campaigns[0] as PlanCampaign;
/** live-0001 c1, -0002 c1/g1, -0003 its keyword, -0004 its ad. */
const SMALL = accepted(aPlan());
const withCampaign = (change: Partial<PlanCampaign>) =>
  accepted(aPlan({ campaigns: [aCampaign(change)] }));
const withGroup = (change: Partial<PlanAdGroup>) => withCampaign({ adGroups: [anAdGroup(change)] });
const LINKEDIN = accepted(aPlanFor('linkedin', 'feed', 'visits'));

describe('planChanges, budgets', () => {
  it('sets a budget that differs, with the figures behind it', () => {
    const { changes, problems } = diff(withCampaign({ dailyMinor: 2500 }), liveOf(SMALL));
    const action = {
      kind: 'set_budget',
      objectId: 'live-0001',
      fromMinor: 2000,
      toMinor: 2500,
    } as const;
    expect({ changes, problems }).toStrictEqual({
      changes: [
        {
          key: changeKey('acc-google', BASIS, action),
          accountId: 'acc-google',
          platform: 'google',
          action,
          basis: BASIS,
          reason: { code: 'plan_budget', figures: { version: 4, fromMinor: 2000, toMinor: 2500 } },
        },
      ],
      problems: [],
    });
  });

  it('puts the lower ones first, each part in the order of the plan', () => {
    const budgets = (...amounts: number[]) =>
      accepted(
        aPlan({
          campaigns: amounts.map((dailyMinor, i) => aCampaign({ key: `c${i + 1}`, dailyMinor })),
        }),
      );
    const live = liveOf(budgets(1000, 2000, 3000, 4000));
    expect(answer(budgets(1500, 1900, 3500, 3900), live).changes).toEqual([
      'plan_budget 2000>1900 campaign c2 live-0005',
      'plan_budget 4000>3900 campaign c4 live-0013',
      'plan_budget 1000>1500 campaign c1 live-0001',
      'plan_budget 3000>3500 campaign c3 live-0009',
    ]);
  });

  it("reads LinkedIn's budget from the ad group and names the campaign", () => {
    const next = aPlan({ campaigns: [{ ...only(LINKEDIN), dailyMinor: 1500 }] });
    const live = liveOf(LINKEDIN);
    expect(live.map(({ kind, dailyMinor }) => [kind, dailyMinor])).toEqual([
      ['campaign', null],
      ['ad_group', 1000],
      ['ad', null],
    ]);
    expect(answer(accepted(next), live).changes).toEqual([
      'plan_budget 1000>1500 campaign c1 live-0001',
    ]);
    // What the campaign itself shows is not the budget there.
    const both = having(live, { 'campaign c1': { dailyMinor: 9 } });
    expect(answer(LINKEDIN, both).changes).toEqual([]);
  });

  it('leaves a budget that is not known', () => {
    const live = having(liveOf(SMALL), { 'campaign c1': { dailyMinor: null } });
    expect(answer(SMALL, live)).toEqual({ changes: [], problems: [] });
  });

  it('also lowers a campaign in which nothing can be created', () => {
    const next = withCampaign({
      dailyMinor: 1000,
      adGroups: [anAdGroup(), anAdGroup({ key: 'g2' })],
    });
    const { changes, problems } = diff(next, liveOf(SMALL), {});
    expect(told(changes, liveOf(SMALL))).toEqual(['plan_budget 2000>1000 campaign c1 live-0001']);
    expect(problems).toEqual([problem('dates', '/campaigns/0', { reason: 'no_end_day' })]);
  });
});

describe('planChanges, end days', () => {
  const ending = withCampaign({ endDay: '2027-01-31' });

  it.each([
    ['nearer', '2027-02-14', ['plan_end_day 2027-02-14>2027-01-31 campaign c1 live-0001']],
    ['the same', '2027-01-31', []],
    ["later: the runner's work", '2027-01-20', []],
    ['none so far', null, ['plan_end_day null>2027-01-31 campaign c1 live-0001']],
  ])('sets only a nearer one: %s', (_, endDay, expected) => {
    const change = { endDay };
    const live = having(liveOf(SMALL), { 'campaign c1': change, 'ad_group c1/g1': change });
    expect(answer(ending, live)).toEqual({ changes: expected, problems: [] });
  });

  it.each<[string, AdsPlatform]>([
    ['Meta', 'meta'],
    ['LinkedIn', 'linkedin'],
  ])('reads the last one of the ad groups where the campaign shows none: %s', (_, platform) => {
    const plan = aPlanFor(platform, 'feed', 'visits');
    const next = accepted(aPlan({ campaigns: [{ ...only(plan), endDay: '2027-01-31' }] }));
    const live = (endDay: string | null) =>
      having(liveOf(plan), { 'campaign c1': { endDay: null }, 'ad_group c1/g1': { endDay } });
    expect(answer(next, live('2027-02-14')).changes).toEqual([
      'plan_end_day 2027-02-14>2027-01-31 campaign c1 live-0001',
    ]);
    expect(answer(next, live('2027-01-31')).changes).toEqual([]);
    expect(answer(next, live(null)).changes).toEqual([
      'plan_end_day null>2027-01-31 campaign c1 live-0001',
    ]);
  });

  // Q41.110: at LinkedIn the end day is the ad group's, also when the campaign shows another one.
  it.each([
    ['2027-03-01', '2027-01-20', []],
    ['2027-01-20', '2027-03-01', ['plan_end_day 2027-03-01>2027-01-31 campaign c1 live-0001']],
    ['2027-01-20', null, ['plan_end_day null>2027-01-31 campaign c1 live-0001']],
  ])(
    "reads LinkedIn's from the ad group: campaign %s, ad group %s",
    (ofCampaign, ofGroup, expected) => {
      const next = accepted(aPlan({ campaigns: [{ ...only(LINKEDIN), endDay: '2027-01-31' }] }));
      const live = having(liveOf(LINKEDIN), {
        'campaign c1': { endDay: ofCampaign },
        'ad_group c1/g1': { endDay: ofGroup },
      });
      expect(answer(next, live)).toEqual({ changes: expected, problems: [] });
    },
  );

  it('does not look at an ad group that is gone', () => {
    const plan = aPlanFor('meta', 'feed', 'visits');
    const next = accepted(aPlan({ campaigns: [{ ...only(plan), endDay: '2027-01-31' }] }));
    const live = having(liveOf(plan), {
      'campaign c1': { endDay: null },
      'ad_group c1/g1': { endDay: '2027-01-31' },
    });
    const gone = {
      ...(live[1] as LiveObject),
      id: 'z-1',
      status: 'removed',
      endDay: null,
    } as const;
    expect(answer(next, [...live, gone])).toEqual({ changes: [], problems: [] });
  });

  it('stands between the lower and the higher budgets', () => {
    const three = (first: Partial<PlanCampaign>, second: number, third: number) =>
      accepted(
        aPlan({
          campaigns: [
            aCampaign(first),
            aCampaign({ key: 'c2', dailyMinor: second }),
            aCampaign({ key: 'c3', dailyMinor: third }),
          ],
        }),
      );
    const live = liveOf(three({}, 2000, 2000));
    expect(answer(three({ endDay: '2027-01-31' }, 2100, 1900), live).changes).toEqual([
      'plan_budget 2000>1900 campaign c3 live-0009',
      'plan_end_day 2027-02-14>2027-01-31 campaign c1 live-0001',
      'plan_budget 2000>2100 campaign c2 live-0005',
    ]);
  });
});

describe('planChanges, switching on again', () => {
  const KINDS = [
    ['ad_group c1/g1', 'live-0002'],
    ['keyword c1/g1/phrase:roof repair', 'live-0003'],
    ['ad c1/g1/a1', 'live-0004'],
  ] as const;
  const BY = [null, 'plan', 'policy', 'staff', 'safety', 'platform'] as const;

  it.each(KINDS.flatMap(([name, id]) => BY.map((by) => [name, by, id] as const)))(
    '%s, paused by %s',
    (name, pausedBy, id) => {
      const live = having(liveOf(SMALL), { [name]: { status: 'paused', pausedBy } });
      expect(answer(SMALL, live)).toEqual({
        changes: pausedBy === 'plan' ? [`plan_resume active ${name} ${id}`] : [],
        problems: [],
      });
    },
  );

  it.each([
    [null, ['plan_start active campaign c1 live-0001']],
    ['plan', ['plan_resume active campaign c1 live-0001']],
    ['policy', []],
    ['staff', []],
    ['safety', []],
    ['platform', []],
  ] as const)('a campaign, paused by %s', (pausedBy, expected) => {
    const live = having(liveOf(SMALL), { 'campaign c1': { status: 'paused', pausedBy } });
    expect(answer(SMALL, live)).toEqual({ changes: expected, problems: [] });
  });

  it('does not switch on a campaign that has an error', () => {
    const next = withCampaign({ adGroups: [anAdGroup(), anAdGroup({ key: 'g2' })] });
    const live = having(liveOf(SMALL), { 'campaign c1': { status: 'paused' } });
    expect(diff(next, live, {})).toEqual({
      changes: [],
      problems: [problem('dates', '/campaigns/0', { reason: 'no_end_day' })],
    });
  });

  it('brings back what a version left out and the next has again, and creates nothing twice', () => {
    const two = accepted(aPlan({ campaigns: [aCampaign(), aCampaign({ key: 'c2' })] }));
    const without = applyChanges(liveOf(two), diff(SMALL, liveOf(two)).changes);
    expect(answer(two, without).changes).toEqual(['plan_resume active campaign c2 live-0005']);
  });
});

describe('planChanges, what the plan no longer has', () => {
  it('pauses a campaign with one change, whatever is under it', () => {
    const two = accepted(aPlan({ campaigns: [aCampaign(), aCampaign({ key: 'c2' })] }));
    const { changes } = diff(SMALL, liveOf(two));
    const action = {
      kind: 'set_status',
      objectId: 'live-0005',
      planKey: null,
      status: 'paused',
    } as const;
    expect(changes).toStrictEqual([
      {
        key: changeKey('acc-google', BASIS, action),
        accountId: 'acc-google',
        platform: 'google',
        action,
        basis: BASIS,
        reason: { code: 'plan_pause', figures: { version: 4 } },
      },
    ]);
    expect(answer(SMALL, liveOf(two)).changes).toHaveLength(1);
  });

  it('pauses an ad group with one change as well, a keyword and an ad each', () => {
    const wide = withCampaign({
      adGroups: [
        anAdGroup({
          keywords: [
            { text: 'roof repair', match: 'phrase' },
            { text: 'roof repair', match: 'exact' },
          ],
          ads: [anAd(), anAd({ key: 'a2' })],
        }),
        anAdGroup({ key: 'g2' }),
      ],
    });
    expect(answer(SMALL, liveOf(wide)).changes).toEqual([
      'plan_pause paused ad_group c1/g2 live-0007',
      'plan_pause paused keyword c1/g1/exact:roof repair live-0004',
      'plan_pause paused ad c1/g1/a2 live-0006',
    ]);
  });

  it.each(['paused', 'removed'] as const)('leaves alone what is %s already', (status) => {
    const two = accepted(aPlan({ campaigns: [aCampaign(), aCampaign({ key: 'c2' })] }));
    const live = having(liveOf(two), { 'campaign c2': { status } });
    expect(answer(SMALL, live)).toEqual({ changes: [], problems: [] });
  });

  it('pauses what stands without its campaign in the list', () => {
    const [, group, keyword, ad] = liveOf(withCampaign({ key: 'c2' })).map((object) => ({
      ...object,
      id: `x-${object.id}`,
    })) as [LiveObject, LiveObject, LiveObject, LiveObject];
    const live = [...liveOf(SMALL), group, { ...keyword, parentId: group.id }, ad];
    expect(answer(SMALL, live).changes).toEqual([
      'plan_pause paused ad_group c2/g1 x-live-0002',
      // Its parent is `live-0002`, which is another object here.
      'plan_pause paused ad c2/g1/a1 x-live-0004',
    ]);
  });

  it('leaves a lead form, also a second one', () => {
    const leads = accepted(aPlan({ goal: 'leads', leadForms: [aLeadForm()] }));
    const form = liveOf(leads)[0] as LiveObject;
    const live = [...liveOf(SMALL), { ...form, id: 'f-1' }, { ...form, id: 'f-2' }];
    expect(answer(SMALL, live)).toEqual({ changes: [], problems: [] });
    expect(answer({ ...leads, goal: 'visits' }, live)).toEqual({ changes: [], problems: [] });
  });

  it('pauses an object without a path, but not what is under it as well', () => {
    const lost = liveOf(withCampaign({ key: 'c2' })).map((object) => ({
      ...object,
      id: `x-${object.id}`,
      parentId: object.parentId && `x-${object.parentId}`,
    }));
    const live = [...liveOf(SMALL), ...having(lost, { 'campaign c2': { planKey: null } })];
    expect(answer(SMALL, live)).toEqual({
      changes: ['plan_pause paused campaign null x-live-0001'],
      problems: [],
    });
    // Under it the plan's own paths are not the plan's either.
    const other = live.map((o) => ({ ...o, planKey: o.planKey?.replace('c2/', 'c1/') ?? null }));
    expect(answer(SMALL, other)).toEqual({
      changes: ['plan_pause paused campaign null x-live-0001'],
      problems: [],
    });
    const parts = ['ad_group c1/g1', 'keyword c1/g1/phrase:roof repair', 'ad c1/g1/a1'];
    for (const part of parts) {
      const id = 'z-1';
      const object = liveOf(SMALL).find((o) => `${o.kind} ${o.planKey}` === part) as LiveObject;
      const beside = [...liveOf(SMALL), { ...object, id, planKey: null }];
      expect(answer(SMALL, beside)).toEqual({
        changes: [`plan_pause paused ${object.kind} null z-1`],
        problems: [],
      });
    }
  });
});

describe('planChanges, an account the plan has no campaign in any more', () => {
  const at = (platform: AdsPlatform, key: string) => ({
    ...only(aPlanFor(platform, 'feed', 'visits')),
    key,
  });
  const TWO = accepted(aPlan({ campaigns: [aCampaign(), at('meta', 'c2')] }));
  const NOTHING = { changes: [], problems: [] };
  /** The objects at Meta: live-0005 c2, -0006 c2/g1, -0007 its ad. */
  const dropped = (change: Partial<LiveObject>) =>
    liveOf(TWO).map((o) => (o.accountId === 'acc-meta' ? { ...o, ...change } : o));

  it('pauses its last campaign with one change, there and at its platform', () => {
    const live = liveOf(TWO);
    const { changes, problems } = diff(SMALL, live);
    const action = {
      kind: 'set_status',
      objectId: 'live-0005',
      planKey: null,
      status: 'paused',
    } as const;
    expect(problems).toEqual([]);
    expect(changes).toStrictEqual([
      {
        key: changeKey('acc-meta', BASIS, action),
        accountId: 'acc-meta',
        platform: 'meta',
        action,
        basis: BASIS,
        reason: { code: 'plan_pause', figures: { version: 4 } },
      },
    ]);
    expect(answer(SMALL, applyChanges(live, changes))).toEqual(NOTHING);
  });

  it.each([
    ['is not ours', { ours: false }],
    ['belongs to another plan', { planId: 'plan-2' }],
    ['belongs to no plan', { planId: null }],
    ['is paused already', { status: 'paused', pausedBy: 'plan' }],
    ['was paused by staff', { status: 'paused', pausedBy: 'staff' }],
    ['is gone', { status: 'removed' }],
  ] as const)('plans nothing when its only campaign %s', (_, change) => {
    expect(answer(SMALL, dropped(change))).toEqual(NOTHING);
  });

  it('plans nothing when only the campaign is paused: what is under it does not run', () => {
    const live = having(liveOf(TWO), { 'campaign c2': { status: 'paused' } });
    expect(answer(SMALL, live)).toEqual(NOTHING);
  });

  it('pauses in two such accounts, each at its own platform', () => {
    const three = accepted(
      aPlan({ campaigns: [at('meta', 'c2'), aCampaign(), at('linkedin', 'c3')] }),
    );
    const live = liveOf(three);
    const { changes, problems } = diff(SMALL, live);
    expect(problems).toEqual([]);
    const placed = changes.map(({ accountId, platform }) => `${accountId} ${platform}`);
    expect(placed).toEqual(['acc-meta meta', 'acc-linkedin linkedin']);
    expect(answer(SMALL, live).changes).toEqual([
      'plan_pause paused campaign c2 live-0001',
      'plan_pause paused campaign c3 live-0008',
    ]);
  });

  it('switches the campaign on again when a later version has it again', () => {
    const paused = applyChanges(liveOf(TWO), diff(SMALL, liveOf(TWO)).changes);
    expect(answer(TWO, paused)).toEqual({
      changes: ['plan_resume active campaign c2 live-0005'],
      problems: [],
    });
  });

  const NOWHERE = 'elsewhere' as AdsPlatform;
  const stillRuns = (objectId: string, planKey: string, accountId = 'acc-meta') =>
    problem('account_unknown', '/campaigns', {
      reason: 'still_runs',
      accountId,
      objectId,
      planKey,
    });

  it('names what runs at none of the six platforms', () => {
    const live = having(dropped({ platform: NOWHERE }), {
      'ad_group c2/g1': { status: 'paused' },
    });
    const named = { changes: [], problems: [stillRuns('live-0005', 'c2')] };
    expect(answer(SMALL, live)).toEqual(named);
    // Also in an account the plan has a campaign in, and not when it is off.
    const near = live.map((object) => ({ ...object, accountId: 'acc-google' }));
    expect(answer(SMALL, near)).toEqual({
      changes: [],
      problems: [stillRuns('live-0005', 'c2', 'acc-google')],
    });
    expect(answer(SMALL, dropped({ platform: NOWHERE, status: 'paused' }))).toEqual(NOTHING);
  });

  it('pauses what can be paused under a campaign that can only be named', () => {
    const live = having(liveOf(TWO), { 'campaign c2': { platform: NOWHERE } });
    expect(answer(SMALL, live)).toEqual({
      changes: ['plan_pause paused ad_group c2/g1 live-0006'],
      problems: [stillRuns('live-0005', 'c2')],
    });
    const copy = liveOf(SMALL).map((object) => ({
      ...object,
      id: `z-${object.id}`,
      parentId: object.parentId && `z-${object.parentId}`,
    }));
    const second = [...liveOf(SMALL), ...having(copy, { 'campaign c1': { platform: NOWHERE } })];
    expect(answer(SMALL, second)).toEqual({
      changes: ['plan_pause paused ad_group c1/g1 z-live-0002'],
      problems: [stillRuns('z-live-0001', 'c1', 'acc-google')],
    });
    // Also when the plan's own campaign, of the same path, is left alone.
    const away = having(liveOf(SMALL), { 'campaign c1': { platform: 'microsoft' } });
    expect(answer(SMALL, [...away, ...second.slice(away.length)])).toEqual({
      changes: ['plan_pause paused ad_group c1/g1 z-live-0002'],
      problems: [
        stillRuns('z-live-0001', 'c1', 'acc-google'),
        problem('changed_in_place', '/campaigns/0', { reason: 'platform' }),
      ],
    });
  });
});

describe('planChanges, a new text', () => {
  const next = withGroup({ ads: [anAd({ headlines: ['New roof', 'Roof repair', 'Call us'] })] });
  const live = liveOf(SMALL);
  const made = applyChanges(live, diff(next, live).changes);
  const reviewed = (review: LiveObject['review'], change: Partial<LiveObject> = {}) =>
    made.map((object) =>
      object.id.startsWith('made-') ? { ...object, review, ...change } : object,
    );
  const newAd = made.at(-1) as LiveObject;

  it('gives a new ad beside the old one', () => {
    expect(answer(next, live)).toEqual({ changes: ['plan_create c1/g1/a1'], problems: [] });
    expect(made).toHaveLength(5);
  });

  it.each([
    ['pending', []],
    ['limited', []],
    ['rejected', []],
    ['unknown', []],
    ['approved', ['plan_replaced paused ad c1/g1/a1 live-0004']],
  ] as const)('pauses the old ad only when the new one is approved: %s', (review, expected) => {
    expect(answer(next, reviewed(review))).toEqual({ changes: expected, problems: [] });
  });

  it.each([
    ['plan_replaced', 'live-0004', newAd.id],
    ['plan_pause', 'z-1', 'live-0004'],
  ])('pauses an old or second ad where it stands: %s', (code, id, counts) => {
    const text = code === 'plan_replaced' ? next : SMALL;
    const away = { accountId: 'acc-meta', platform: 'meta' } as const;
    const list =
      code === 'plan_replaced'
        ? reviewed('approved').map((object) => (object.id === id ? { ...object, ...away } : object))
        : [...live, { ...(live[3] as LiveObject), id, ...away }];
    expect(list.map((object) => object.id)).toContain(counts);
    const { changes, problems } = diff(text, list);
    expect(problems).toEqual([]);
    expect(changes).toMatchObject([
      { ...away, action: { objectId: id, status: 'paused' }, reason: { code } },
    ]);
    expect(answer(text, list).changes).toHaveLength(1);
  });

  it('leaves both when the new one is gone at the platform', () => {
    expect(answer(next, reviewed('approved', { status: 'removed' }))).toEqual({
      changes: [],
      problems: [problem('gone_at_platform', '/campaigns/0/adGroups/0/ads/0')],
    });
  });

  it('goes back to the old text without a new ad', () => {
    const replaced = applyChanges(reviewed('approved'), diff(next, reviewed('approved')).changes);
    expect(answer(SMALL, replaced)).toEqual({
      changes: [
        'plan_resume active ad c1/g1/a1 live-0004',
        `plan_replaced paused ad c1/g1/a1 ${newAd.id}`,
      ],
      problems: [],
    });
  });

  it('pauses every older text, and a second copy of one at once', () => {
    const third = withGroup({ ads: [anAd({ businessName: 'Another name' })] });
    const second = { ...(live[3] as LiveObject), id: 'live-9999' };
    const all = [...reviewed('approved'), second];
    expect(answer(third, all).changes).toEqual([
      'plan_create c1/g1/a1',
      'plan_pause paused ad c1/g1/a1 live-9999',
    ]);
    const waiting = applyChanges(all, diff(third, all).changes);
    const approved = waiting.map((o) => ({ ...o, review: 'approved' as const }));
    expect(answer(third, approved).changes).toEqual([
      'plan_replaced paused ad c1/g1/a1 live-0004',
      `plan_replaced paused ad c1/g1/a1 ${newAd.id}`,
    ]);
  });

  it('comes after the pauses, and both before the starts', () => {
    const a1 = only(next).adGroups[0]?.ads[0] as PlanAd;
    const wide = withCampaign({
      adGroups: [anAdGroup({ ads: [anAd(), anAd({ key: 'a2' })] })],
    });
    const c2 = aCampaign({ key: 'c2' });
    const plan = accepted(
      aPlan({
        campaigns: [aCampaign({ dailyMinor: 2100, adGroups: [anAdGroup({ ads: [a1] })] }), c2],
      }),
    );
    const start = having(liveOf(wide), {
      'keyword c1/g1/phrase:roof repair': { status: 'paused', pausedBy: 'plan' },
    });
    const beside = [...start, { ...newAd, review: 'approved' as const }];
    expect(answer(plan, beside).changes).toEqual([
      'plan_create c2',
      'plan_create c2/g1',
      'plan_create keywords c2/g1',
      'plan_create c2/g1/a1',
      'plan_budget 2000>2100 campaign c1 live-0001',
      'plan_resume active keyword c1/g1/phrase:roof repair live-0003',
      'plan_pause paused ad c1/g1/a2 live-0005',
      'plan_replaced paused ad c1/g1/a1 live-0004',
      'plan_start active new 9',
    ]);
  });
});

describe('planChanges, several copies', () => {
  const copiesOf = (name: string, ids: string[], change: Partial<LiveObject> = {}) => {
    const live = liveOf(SMALL);
    const object = live.find(({ kind, planKey }) => `${kind} ${planKey}` === name) as LiveObject;
    return [...live, ...ids.map((id) => ({ ...object, id, ...change }))];
  };

  it.each([
    ['ad_group c1/g1', 'live-0002'],
    ['keyword c1/g1/phrase:roof repair', 'live-0003'],
    ['ad c1/g1/a1', 'live-0004'],
    ['campaign c1', 'live-0001'],
  ])('keeps the smallest id and pauses the others: %s', (name, id) => {
    expect(answer(SMALL, copiesOf(name, ['z-2', 'z-1'])).changes).toEqual([
      `plan_pause paused ${name} z-1`,
      `plan_pause paused ${name} z-2`,
    ]);
    const isBelow = id !== 'live-0003' && id !== 'live-0004';
    // With a smaller id the copy counts, and what is under it: here nothing, so that is made.
    const { changes } = answer(SMALL, copiesOf(name, ['a-1']));
    expect(changes.filter((text) => !text.startsWith('plan_create'))).toEqual([
      `plan_pause paused ${name} ${id}`,
    ]);
    expect(changes.length > 1).toBe(isBelow);
  });

  it('counts one that exists before one that was removed, and pauses no other that is off', () => {
    const name = 'ad c1/g1/a1';
    expect(answer(SMALL, copiesOf(name, ['a-1'], { status: 'removed' }))).toEqual({
      changes: [],
      problems: [],
    });
    expect(answer(SMALL, copiesOf(name, ['z-1'], { status: 'paused' })).changes).toEqual([]);
  });

  it('gives one change for a whole second campaign', () => {
    const second = liveOf(SMALL).map((object) => ({
      ...object,
      // Smaller ids than the first campaign's own: they must not be taken for its ad group and ad.
      id: object.kind === 'campaign' ? 'z-1' : `a-${object.id}`,
      parentId:
        object.kind === 'campaign'
          ? null
          : object.kind === 'ad_group'
            ? 'z-1'
            : `a-${object.parentId}`,
    }));
    expect(answer(SMALL, [...liveOf(SMALL), ...second])).toEqual({
      changes: ['plan_pause paused campaign c1 z-1'],
      problems: [],
    });
  });

  it("pauses a second ad group at LinkedIn and reads the first one's budget", () => {
    const live = liveOf(LINKEDIN);
    const second = { ...(live[1] as LiveObject), id: 'z-1', dailyMinor: 7777 };
    expect(answer(LINKEDIN, [...live, second]).changes).toEqual([
      'plan_pause paused ad_group c1/g1 z-1',
    ]);
  });
});

describe('planChanges, what cannot be applied', () => {
  const GONE = { status: 'removed' } as const;
  const AWAY = { accountId: 'acc-meta', platform: 'meta' } as const;
  /** The account is the plan's, the platform is not. */
  const OTHER = { platform: 'microsoft' } as const;
  const PLACES = [
    ['campaign c1', '/campaigns/0'],
    ['ad_group c1/g1', '/campaigns/0/adGroups/0'],
    ['keyword c1/g1/phrase:roof repair', '/campaigns/0/adGroups/0/keywords/0'],
    ['ad c1/g1/a1', '/campaigns/0/adGroups/0/ads/0'],
  ] as const;

  it.each(PLACES)('names what is gone at the platform: %s', (name, path) => {
    expect(answer(SMALL, having(liveOf(SMALL), { [name]: GONE }))).toEqual({
      changes: [],
      problems: [problem('gone_at_platform', path)],
    });
  });

  it.each(PLACES)('names what stands in another account: %s', (name, path) => {
    expect(answer(SMALL, having(liveOf(SMALL), { [name]: AWAY }))).toEqual({
      changes: [],
      problems: [problem('changed_in_place', path, { reason: 'account' })],
    });
  });

  it.each(PLACES)('names what stands at another platform: %s', (name, path) => {
    const expected = {
      changes: [],
      problems: [problem('changed_in_place', path, { reason: 'platform' })],
    };
    expect(answer(SMALL, having(liveOf(SMALL), { [name]: OTHER }))).toEqual(expected);
    // Also at one that is none of the six: the plan has it, so it is not left over.
    const nowhere = { platform: 'elsewhere' as AdsPlatform };
    expect(answer(SMALL, having(liveOf(SMALL), { [name]: nowhere }))).toEqual(expected);
  });

  it.each([
    ['gone', GONE, problem('gone_at_platform', '/campaigns/0')],
    ['elsewhere', AWAY, problem('changed_in_place', '/campaigns/0', { reason: 'account' })],
    [
      'at another platform',
      OTHER,
      problem('changed_in_place', '/campaigns/0', { reason: 'platform' }),
    ],
  ])('leaves alone all that is under a campaign that is %s', (_, change, expected) => {
    const next = withCampaign({
      dailyMinor: 9000,
      endDay: '2027-01-12',
      adGroups: [anAdGroup({ key: 'g2' }), anAdGroup({ ads: [anAd({ key: 'a2' })] })],
    });
    const live = having(liveOf(SMALL), { 'campaign c1': change });
    expect(answer(next, live)).toEqual({ changes: [], problems: [expected] });
    // Also what does not say that it is under it.
    const loose = live.map((object) => ({ ...object, parentId: null }));
    expect(answer(next, loose)).toEqual({ changes: [], problems: [expected] });
  });

  it.each([
    ['in another account', AWAY, 'account'],
    ['at another platform', OTHER, 'platform'],
  ])('names an older text %s, and makes no ad beside it', (_, change, reason) => {
    const next = withGroup({ ads: [anAd({ businessName: 'Another name' })] });
    const away = having(liveOf(SMALL), { 'ad c1/g1/a1': change });
    expect(answer(next, away)).toEqual({
      changes: [],
      problems: [problem('changed_in_place', '/campaigns/0/adGroups/0/ads/0', { reason })],
    });
    // Once removed it is in nobody's way.
    const removed = having(away, { 'ad c1/g1/a1': GONE });
    expect(answer(next, removed)).toEqual({ changes: ['plan_create c1/g1/a1'], problems: [] });
  });

  it('sets no budget at an ad group that is gone', () => {
    const next = accepted(aPlan({ campaigns: [{ ...only(LINKEDIN), dailyMinor: 1500 }] }));
    expect(answer(next, having(liveOf(LINKEDIN), { 'ad_group c1/g1': GONE }))).toEqual({
      changes: [],
      problems: [problem('gone_at_platform', '/campaigns/0/adGroups/0')],
    });
  });

  it('names another platform under the same key: its account is another one', () => {
    const next = accepted(aPlanFor('meta', 'feed', 'visits'));
    expect(answer(next, liveOf(SMALL))).toEqual({
      changes: [],
      problems: [problem('changed_in_place', '/campaigns/0', { reason: 'account' })],
    });
  });

  it('keeps the one ad group of LinkedIn when the plan gives it another key', () => {
    const group = only(LINKEDIN).adGroups[0] as PlanAdGroup;
    const next = accepted(
      aPlan({
        campaigns: [{ ...only(LINKEDIN), dailyMinor: 1200, adGroups: [{ ...group, key: 'g2' }] }],
      }),
    );
    const live = liveOf(LINKEDIN);
    const expected = [
      problem('changed_in_place', '/campaigns/0/adGroups/0', { reason: 'ad_group' }),
    ];
    expect(answer(next, live)).toEqual({
      changes: ['plan_budget 1000>1200 campaign c1 live-0001'],
      problems: expected,
    });
    // A further one is a second budget, and a campaign with an error is not switched on.
    const more = having(live, { 'campaign c1': { status: 'paused' } });
    more.push({ ...(live[1] as LiveObject), id: 'z-1', planKey: 'c1/g9' });
    expect(answer(next, more)).toEqual({
      changes: [
        'plan_budget 1000>1200 campaign c1 live-0001',
        'plan_pause paused ad_group c1/g9 z-1',
      ],
      problems: expected,
    });
  });

  it('makes a new ad group key a new ad group where the campaign holds the budget', () => {
    expect(answer(withGroup({ key: 'g2' }), liveOf(SMALL)).changes).toEqual([
      'plan_create c1/g2',
      'plan_create keywords c1/g2',
      'plan_create c1/g2/a1',
      'plan_pause paused ad_group c1/g1 live-0002',
    ]);
  });

  it.each([
    ['gone', GONE, problem('gone_at_platform', '/leadForms/0'), 'form_gone'],
    [
      'elsewhere',
      AWAY,
      problem('changed_in_place', '/leadForms/0', { reason: 'account' }),
      'form_account',
    ],
    [
      'at another platform',
      OTHER,
      problem('changed_in_place', '/leadForms/0', { reason: 'platform' }),
      'form_platform',
    ],
  ])(
    'makes no ad with a lead form that is %s, and does not start its campaign',
    (_, change, named, reason) => {
      const plan = accepted(
        aPlan({
          goal: 'leads',
          leadForms: [aLeadForm()],
          campaigns: [
            aCampaign({
              adGroups: [anAdGroup({ ads: [anAd({ leadFormKey: 'f1' }), anAd({ key: 'a2' })] })],
            }),
          ],
        }),
      );
      const form = { ...(liveOf(plan)[0] as LiveObject), ...change };
      const { changes, problems } = answer(plan, [form]);
      expect(changes).toEqual([
        'plan_create c1',
        'plan_create c1/g1',
        'plan_create keywords c1/g1',
        'plan_create c1/g1/a2',
      ]);
      // In the order of the plan: campaigns before forms.
      expect(problems).toEqual([
        problem('lead_form_unknown', '/campaigns/0/adGroups/0/ads/0/leadFormKey', { reason }),
        named,
      ]);
      // The ad that is there already stays.
      const all = having(liveOf(plan), { 'lead_form f1': change });
      expect(answer(plan, all)).toEqual({ changes: [], problems: [named] });
    },
  );

  it('takes doubled entries of the list for one', () => {
    const two = accepted(aPlan({ campaigns: [aCampaign(), aCampaign({ key: 'c2' })] }));
    const live = liveOf(two);
    const { changes } = diff(SMALL, [...live, ...live]);
    expect(told(changes, live)).toEqual(['plan_pause paused campaign c2 live-0005']);
  });

  it('takes the names of plain objects for keys like any other', () => {
    const group = anAdGroup({ key: 'undefined', ads: [anAd({ key: 'constructor' })] });
    const plan = withCampaign({ key: 'constructor', adGroups: [group] });
    expect(answer(plan, liveOf(plan))).toEqual({ changes: [], problems: [] });
    expect(
      answer(SMALL, [...liveOf(SMALL), aLiveObject({ id: 'x', planKey: 'undefined' })]).changes,
    ).toEqual(['plan_pause paused campaign undefined x']);
  });
});

describe('planVersionProblems', () => {
  const previous = accepted(
    aPlan({ goal: 'leads', leadForms: [aLeadForm()], campaigns: [aCampaign()] }),
  );
  const changed = (path: string) => problem('changed_in_place', path);
  const next = (change: Partial<PlanCampaign>): AdPlan => ({
    ...previous,
    campaigns: [aCampaign(change)],
  });

  it('has nothing to say about the same plan', () => {
    expect(planVersionProblems(previous, structuredClone(previous))).toEqual([]);
  });

  const targeting = aCampaign().targeting;
  /** Every member but the key; the type sees to it that none is missing. */
  const CAMPAIGN: Record<Exclude<keyof PlanCampaign, 'key'>, [Partial<PlanCampaign>, boolean]> = {
    accountId: [{ accountId: 'acc-2' }, false],
    platform: [{ platform: 'microsoft' }, false],
    kind: [{ kind: 'demand_gen' }, false],
    name: [{ name: 'Other' }, false],
    dailyMinor: [{ dailyMinor: 1 }, true],
    startDay: [{ startDay: '2027-01-12' }, false],
    endDay: [{ endDay: '2027-03-01' }, true],
    bid: [{ bid: { ...aCampaign().bid, maxClickMinor: 100 } }, false],
    targeting: [{ targeting: { ...targeting, places: [aPlace({ country: 'BE' })] } }, false],
    categories: [{ categories: ['housing'] }, false],
    localServices: [{ localServices: true }, false],
    negativeKeywords: [{ negativeKeywords: ['free'] }, false],
    adGroups: [{ adGroups: [anAdGroup(), anAdGroup({ key: 'g2' })] }, true],
  };
  it.each(Object.entries(CAMPAIGN))('campaign: %s', (name, [change, may]) => {
    expect(planVersionProblems(previous, next(change))).toEqual(
      may ? [] : [changed(`/campaigns/0/${name}`)],
    );
  });

  const GROUP: Record<Exclude<keyof PlanAdGroup, 'key'>, [Partial<PlanAdGroup>, boolean]> = {
    name: [{ name: 'Other' }, false],
    keywords: [{ keywords: [{ text: 'new roof', match: 'exact' }] }, true],
    ads: [{ ads: [anAd({ businessName: 'Other' })] }, true],
  };
  it.each(Object.entries(GROUP))('ad group: %s', (name, [change, may]) => {
    expect(planVersionProblems(previous, next({ adGroups: [anAdGroup(change)] }))).toEqual(
      may ? [] : [changed(`/campaigns/0/adGroups/0/${name}`)],
    );
  });

  const FORM: Record<Exclude<keyof PlanLeadForm, 'key'>, Partial<PlanLeadForm>> = {
    accountId: { accountId: 'acc-2' },
    name: { name: 'Other' },
    headline: { headline: 'Other' },
    description: { description: 'Other' },
    privacyUrl: { privacyUrl: 'https://www.example.com/other' },
    thankYouUrl: { thankYouUrl: 'https://www.example.com/other' },
    fields: { fields: ['email'] },
  };
  it.each(Object.entries(FORM))('lead form: %s', (name, change) => {
    expect(planVersionProblems(previous, { ...previous, leadForms: [aLeadForm(change)] })).toEqual([
      changed(`/leadForms/0/${name}`),
    ]);
  });

  it('the goal may change only when no campaign stays; the language may', () => {
    expect(planVersionProblems(previous, { ...previous, goal: 'visits' })).toEqual([
      changed('/goal'),
    ]);
    const other = { ...next({ key: 'c2' }), goal: 'visits' as const };
    expect(planVersionProblems(previous, other)).toEqual([]);
    expect(planVersionProblems(previous, { ...previous, language: 'nl' })).toEqual([]);
  });

  it('a new key may hold anything, and what is left out is no problem', () => {
    const plan: AdPlan = {
      ...previous,
      campaigns: [
        aCampaign({ adGroups: [anAdGroup({ key: 'g2', name: 'Other' })] }),
        aCampaign({ key: 'c2', name: 'Other' }),
      ],
      leadForms: [aLeadForm({ key: 'f2', name: 'Other' })],
    };
    expect(planVersionProblems(previous, plan)).toEqual([]);
    expect(planVersionProblems(plan, previous)).toEqual([]);
  });

  it('finds a key that comes back changed only against the version that had it', () => {
    const [first, second] = [
      aPlan({ campaigns: [aCampaign(), aCampaign({ key: 'c2' })] }),
      aPlan({ campaigns: [aCampaign()] }),
    ];
    const third = aPlan({ campaigns: [aCampaign(), aCampaign({ key: 'c2', name: 'Other' })] });
    // The old campaign runs again, with its old name.
    const without = applyChanges(liveOf(first), diff(second, liveOf(first)).changes);
    expect(answer(third, without).changes).toEqual(['plan_resume active campaign c2 live-0005']);
    expect(planVersionProblems(second, third)).toEqual([]);
    expect(planVersionProblems(first, third)).toEqual([changed('/campaigns/1/name')]);
  });

  it('gives the paths of the next version, in the order of the plan', () => {
    const plan: AdPlan = {
      ...previous,
      goal: 'visits',
      leadForms: [aLeadForm({ key: 'f0' }), aLeadForm({ headline: 'Other' })],
      campaigns: [
        aCampaign({ key: 'c0' }),
        aCampaign({
          localServices: true,
          name: 'Other',
          adGroups: [anAdGroup({ key: 'g0' }), anAdGroup({ name: 'Other' })],
        }),
      ],
    };
    const paths = ['/goal', '/campaigns/1/name', '/campaigns/1/localServices'];
    expect(planVersionProblems(previous, plan)).toEqual(
      [...paths, '/campaigns/1/adGroups/1/name', '/leadForms/1/headline'].map(changed),
    );
  });
});
