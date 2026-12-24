// @vitest-environment node
// Q41.108: the creating half of `planChanges`, what the plan has and the accounts do not; and applied twice,
// `planChanges` gives nothing. What is proven of that stands in `pairs.ts`.

import { createHash } from 'node:crypto';
import { canonicalJson } from '@erp/workflow/canonical';
import * as fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import {
  type AdPlan,
  type Change,
  type ChangeAction,
  type ChangeBasis,
  changeKey,
  checkPlan,
  type LiveObject,
  objectMarker,
  type PlanAdGroup,
  type PlanCampaign,
  planChanges,
} from '../src/index.ts';
import { applyChanges } from './apply.ts';
import { expectWorth, pairs, provePairs } from './pairs.ts';
import {
  aCampaign,
  aContext,
  aLeadForm,
  aLiveObject,
  anAd,
  anAdGroup,
  aPlan,
  aPlanFor,
  generatedPlan,
  liveOf,
} from './plans.ts';
import { expectEqual, expectSame } from './same.ts';

vi.mock('../src/change.ts', async (original) => {
  const { withKeptHashes } = await import('./kept-hashes.ts');
  return withKeptHashes(await original());
});

const LAST_DAY = '2027-02-14';
const ACCOUNTS = aContext().accounts.map(({ id }) => id);
const END_DAYS = Object.fromEntries(ACCOUNTS.map((id) => [id, LAST_DAY]));
const BASIS: ChangeBasis = { kind: 'plan', planId: 'plan-1', version: 3 };

const diff = (plan: AdPlan, live: LiveObject[] = [], endDays: Record<string, string> = END_DAYS) =>
  planChanges({ planId: 'plan-1', version: 3, plan, live, endDays });

const hash = (value: unknown) => createHash('sha256').update(canonicalJson(value)).digest('hex');

/** One short text per change: what it does, and to what. */
function told({ action }: Change): string {
  switch (action.kind) {
    case 'create_keywords':
      return `create_keywords ${action.parentKey} ${action.keywords.length}`;
    case 'set_status':
      return `set_status ${action.planKey} ${action.status}`;
    default:
      return 'planKey' in action ? `${action.kind} ${action.planKey}` : action.kind;
  }
}

const creates = (changes: Change[]) =>
  changes.filter(({ action }) => action.kind.startsWith('create_'));

function accepted(plan: AdPlan): AdPlan {
  const { problems } = checkPlan(plan, aContext());
  expectEqual(
    problems.filter(({ severity }) => severity === 'error'),
    [],
  );
  return plan;
}

/** Two campaigns at Google, three ad groups, a lead form that one ad uses. */
function bigPlan(): AdPlan {
  return accepted(
    aPlan({
      goal: 'leads',
      leadForms: [aLeadForm()],
      campaigns: [
        aCampaign({
          adGroups: [
            anAdGroup({ ads: [anAd({ leadFormKey: 'f1' }), anAd({ key: 'a2' })] }),
            anAdGroup({ key: 'g2', keywords: [{ text: 'new roof', match: 'exact' }] }),
          ],
        }),
        aCampaign({ key: 'c2', endDay: '2027-01-31' }),
      ],
    }),
  );
}

describe('planChanges, nothing exists', () => {
  it('creates the whole plan, in order, and starts it last', () => {
    const plan = bigPlan();
    const [c1, c2] = plan.campaigns as [PlanCampaign, PlanCampaign];
    const [g1, g2] = c1.adGroups as [PlanAdGroup, PlanAdGroup];
    const { adGroups: _1, ...ownC1 } = c1;
    const { adGroups: c2Groups, ...ownC2 } = c2;
    const c2g1 = c2Groups[0] as PlanAdGroup;
    const nameless = ({ key, name }: PlanAdGroup) => ({ key, name });
    const mark = (path: string, content: string | null = null) =>
      objectMarker('acc-google', 'plan-1', path, content);
    const group = (planKey: string, parentKey: string, endDay: string, own: PlanAdGroup) =>
      ({
        kind: 'create_ad_group',
        planKey,
        marker: mark(planKey),
        parentKey,
        endDay,
        group: nameless(own),
      }) as const;
    const ad = (parentKey: string, own: PlanAdGroup, index: number) => {
      const it = own.ads[index] as PlanAdGroup['ads'][number];
      const planKey = `${parentKey}/${it.key}`;
      const marker = mark(planKey, hash(it));
      return { kind: 'create_ad', planKey, marker, parentKey, ad: it } as const;
    };
    const start = (planKey: string) =>
      ({ kind: 'set_status', objectId: null, planKey, status: 'active' }) as const;
    const create: ChangeAction[] = [
      { kind: 'create_lead_form', planKey: 'f1', marker: mark('f1'), form: aLeadForm() },
      {
        kind: 'create_campaign',
        planKey: 'c1',
        marker: mark('c1'),
        endDay: LAST_DAY,
        campaign: ownC1,
      },
      group('c1/g1', 'c1', LAST_DAY, g1),
      group('c1/g2', 'c1', LAST_DAY, g2),
      { kind: 'create_keywords', parentKey: 'c1/g1', keywords: g1.keywords },
      { kind: 'create_keywords', parentKey: 'c1/g2', keywords: g2.keywords },
      ad('c1/g1', g1, 0),
      ad('c1/g1', g1, 1),
      ad('c1/g2', g2, 0),
      {
        kind: 'create_campaign',
        planKey: 'c2',
        marker: mark('c2'),
        endDay: '2027-01-31',
        campaign: ownC2,
      },
      group('c2/g1', 'c2', '2027-01-31', c2g1),
      { kind: 'create_keywords', parentKey: 'c2/g1', keywords: c2g1.keywords },
      ad('c2/g1', c2g1, 0),
    ];
    const change = (action: ChangeAction, code: string): Change => ({
      key: changeKey('acc-google', BASIS, action),
      accountId: 'acc-google',
      platform: 'google',
      action,
      basis: BASIS,
      reason: { code, figures: { version: 3 } },
    });

    expect(diff(plan)).toStrictEqual({
      changes: [
        ...create.map((action) => change(action, 'plan_create')),
        ...[start('c1'), start('c2')].map((action) => change(action, 'plan_start')),
      ],
      problems: [],
    });
  });

  it('hashes what Q41.107 says', () => {
    const [form, campaign, , , keywords, , ad] = diff(bigPlan()).changes as Change[];
    const key = (action: unknown) => hash([1, 'acc-google', ['plan', 'plan-1'], action]);
    const marker = (path: string, content: string | null) =>
      objectMarker('acc-google', 'plan-1', path, content);
    expect(form?.key).toBe(
      key({ kind: 'create_lead_form', planKey: 'f1', marker: marker('f1', null) }),
    );
    expect(campaign?.key).toBe(
      key({ kind: 'create_campaign', planKey: 'c1', marker: marker('c1', null) }),
    );
    expect(keywords?.key).toBe(
      key({
        kind: 'create_keywords',
        parentKey: 'c1/g1',
        keywords: [{ text: 'roof repair', match: 'phrase' }],
      }),
    );
    expect(ad?.key).toBe(
      key({
        kind: 'create_ad',
        planKey: 'c1/g1/a1',
        parentKey: 'c1/g1',
        marker: marker('c1/g1/a1', hash(anAd({ leadFormKey: 'f1' }))),
      }),
    );
  });

  it('puts 250 keywords in lists of at most 100, in the order of the plan', () => {
    const keywords = Array.from({ length: 250 }, (_, i) => ({
      text: `roof ${249 - i}`,
      match: 'exact' as const,
    }));
    const lists = (changes: Change[]) =>
      changes.flatMap(({ action }) => (action.kind === 'create_keywords' ? [action.keywords] : []));

    const one = aPlan({ campaigns: [aCampaign({ adGroups: [anAdGroup({ keywords })] })] });
    const all = lists(diff(one).changes);
    expect(all.map((list) => list.length)).toEqual([100, 100, 50]);
    expect(all.flat()).toEqual(keywords);

    // As a plan may hold them: at most 100 in an ad group.
    const three = accepted(
      aPlan({
        campaigns: [
          aCampaign({
            adGroups: [0, 1, 2].map((g) =>
              anAdGroup({ key: `g${g}`, keywords: keywords.slice(g * 100, g * 100 + 100) }),
            ),
          }),
        ],
      }),
    );
    expect(lists(diff(three).changes).map((list) => list.length)).toEqual([100, 100, 50]);
  });

  it('makes a LinkedIn plan: form, campaign, its one ad group, the ad, the start', () => {
    const { changes, problems } = diff(accepted(aPlanFor('linkedin', 'feed', 'leads')));
    expect(problems).toEqual([]);
    expect(changes.map(told)).toEqual([
      'create_lead_form f1',
      'create_campaign c1',
      'create_ad_group c1/g1',
      'create_ad c1/g1/a1',
      'set_status c1 active',
    ]);
    expect(new Set(changes.map((c) => `${c.accountId} ${c.platform}`))).toEqual(
      new Set(['acc-linkedin linkedin']),
    );
  });

  it('makes a Performance Max plan: no keywords, one ad', () => {
    const { changes, problems } = diff(accepted(aPlanFor('google', 'performance_max', 'sales')));
    expect(problems).toEqual([]);
    expect(changes.map(told)).toEqual([
      'create_campaign c1',
      'create_ad_group c1/g1',
      'create_ad c1/g1/a1',
      'set_status c1 active',
    ]);
  });
});

describe('planChanges, lead forms', () => {
  const twoAccounts = (): AdPlan => {
    const meta = aPlanFor('meta', 'feed', 'leads').campaigns[0] as PlanCampaign;
    const linkedin = aPlanFor('linkedin', 'feed', 'leads').campaigns[0] as PlanCampaign;
    const ad = linkedin.adGroups[0]?.ads[0];
    return accepted(
      aPlan({
        goal: 'leads',
        campaigns: [
          meta,
          {
            ...linkedin,
            key: 'c2',
            adGroups: [anAdGroup({ keywords: [], ads: [anAd({ ...ad, leadFormKey: 'f2' })] })],
          },
        ],
        leadForms: [
          aLeadForm({ accountId: 'acc-meta' }),
          aLeadForm({ key: 'f2', accountId: 'acc-linkedin' }),
        ],
      }),
    );
  };

  it('makes the forms of two accounts first, each in its own account', () => {
    const { changes, problems } = diff(twoAccounts());
    expect(problems).toEqual([]);
    expect(changes.slice(0, 3).map((c) => [told(c), c.accountId, c.platform])).toEqual([
      ['create_lead_form f1', 'acc-meta', 'meta'],
      ['create_lead_form f2', 'acc-linkedin', 'linkedin'],
      ['create_campaign c1', 'acc-meta', 'meta'],
    ]);
    const [f1, f2] = changes.map(({ action }) => ('marker' in action ? action.marker : null));
    expect(f1).toBe(objectMarker('acc-meta', 'plan-1', 'f1', null));
    expect(f2).toBe(objectMarker('acc-linkedin', 'plan-1', 'f2', null));
  });

  it('makes only the form that is not there', () => {
    const live = liveOf(twoAccounts()).filter(({ planKey }) => planKey !== 'f2');
    expect(diff(twoAccounts(), live).changes.map(told)).toEqual(['create_lead_form f2']);
  });

  it('names a form whose account has no campaign, and makes the rest', () => {
    const plan = accepted(aPlan({ leadForms: [aLeadForm({ accountId: 'acc-meta' })] }));
    const { changes, problems } = diff(plan);
    expect(changes.map(told)).not.toContain('create_lead_form f1');
    expect(changes.map(told)).toContain('create_campaign c1');
    expect(problems).toEqual([
      {
        code: 'lead_form_unknown',
        path: '/leadForms/0/accountId',
        severity: 'warning',
        params: { reason: 'no_campaign' },
      },
    ]);
  });
});

describe('planChanges, end days', () => {
  const dates = (path: string, reason: string) => ({
    code: 'dates',
    path,
    severity: 'error',
    params: { reason },
  });
  const endDays = (changes: Change[]) =>
    changes.flatMap(({ action }) => ('endDay' in action ? [action.endDay] : []));

  it.each([
    ["the account's, the plan has none", null, '2027-02-14', '2027-02-14'],
    ["the account's, the plan's is later", '2027-03-01', '2027-02-14', '2027-02-14'],
    ["the plan's, the account's is later", '2027-01-31', '2027-02-14', '2027-01-31'],
    ['the first day itself', '2027-01-11', '2027-02-14', '2027-01-11'],
  ])('is the earlier of the two: %s', (_, ofPlan, ofAccount, expected) => {
    const plan = accepted(aPlan({ campaigns: [aCampaign({ endDay: ofPlan })] }));
    const { changes, problems } = diff(plan, [], { 'acc-google': ofAccount });
    expect(problems).toEqual([]);
    expect(endDays(changes)).toEqual([expected, expected]);
  });

  const mixed = () =>
    accepted(
      aPlan({
        campaigns: [
          aCampaign(),
          { ...(aPlanFor('meta', 'feed', 'visits').campaigns[0] as PlanCampaign), key: 'c2' },
          aCampaign({ key: 'c3' }),
        ],
      }),
    );

  it('creates nothing of a campaign whose account has no entry; the others stay', () => {
    const { 'acc-meta': _, ...others } = END_DAYS;
    const { changes, problems } = diff(mixed(), [], others);
    expect(problems).toEqual([dates('/campaigns/1', 'no_end_day')]);
    expect(changes).toEqual(
      diff(mixed()).changes.filter(({ accountId }) => accountId === 'acc-google'),
    );
    expect(changes.map(told)).toContain('set_status c3 active');
  });

  it.each([
    ['an empty text', { 'acc-google': '' }],
    ['no day', { 'acc-google': 'never' }],
    ['a day that does not exist', { 'acc-google': '2027-02-31' }],
    ['a month that does not exist', { 'acc-google': '2027-99-01' }],
    ['a member of the prototype only', Object.create({ 'acc-google': LAST_DAY })],
  ])('takes %s for no entry', (_, entries) => {
    expect(diff(aPlan(), [], entries)).toEqual({
      changes: [],
      problems: [dates('/campaigns/0', 'no_end_day')],
    });
  });

  it('creates nothing of a campaign that would end before it starts', () => {
    const plan = accepted(aPlan({ campaigns: [aCampaign({ startDay: '2027-04-01' })] }));
    expect(diff(plan)).toEqual({
      changes: [],
      problems: [dates('/campaigns/0', 'ends_before_start')],
    });
  });

  it('gives a new ad group the end day of its running campaign when that is the earliest', () => {
    const live = liveOf(bigPlan(), 'plan-1', '2027-02-01').filter(
      ({ planKey }) => !planKey?.startsWith('c1/g2'),
    );
    const { changes } = diff(bigPlan(), live);
    expect(
      creates(changes)
        .map(told)
        .filter((text) => text.includes('ad_group')),
    ).toEqual(['create_ad_group c1/g2']);
    expect(endDays(creates(changes))).toEqual(['2027-02-01']);
  });

  it('goes by the copy with the smallest id, wherever it stands in the list', () => {
    const copy = (id: string, endDay: string) =>
      aLiveObject({ id, endDay, dailyMinor: aCampaign().dailyMinor });
    const live = [copy('b', '2027-01-25'), copy('a', '2027-02-01'), copy('c', '2027-01-28')];
    for (const order of [live, live.toReversed()]) {
      expect(endDays(creates(diff(aPlan(), order).changes))).toEqual(['2027-02-01']);
    }
  });
});

describe('planChanges, some of it exists', () => {
  const plan = bigPlan();
  const live = liveOf(plan);
  const names = live.map((object) => [`${object.kind} ${object.planKey}`, object] as const);
  /** The change that creates this object, when nothing else is missing. */
  const createOf = ({ kind, planKey }: LiveObject) =>
    kind === 'keyword'
      ? `create_keywords ${planKey?.split('/').slice(0, 2).join('/')} 1`
      : `create_${kind} ${planKey}`;

  it('changes nothing when every object is there', () => {
    expect(live).toHaveLength(13);
    expect(diff(plan, live)).toEqual({ changes: [], problems: [] });
    // Nor does it need an end day then.
    expect(diff(plan, live, {})).toEqual({ changes: [], problems: [] });
  });

  it.each(names)('does not create again what is there alone: %s', (_, object) => {
    const without = [createOf(object)];
    // A campaign that is there is not a new one, so it is not started either.
    if (object.kind === 'campaign') without.push(`set_status ${object.planKey} active`);
    const whole = diff(plan).changes;
    const { changes, problems } = diff(plan, [object]);
    expect(problems).toEqual([]);
    expect(changes).toEqual(whole.filter((change) => !without.includes(told(change))));
    expect(changes).toHaveLength(whole.length - without.length);
  });

  it.each(names)('creates only what is missing: %s', (_, object) => {
    const expected = [createOf(object)];
    if (object.kind === 'campaign') expected.push(`set_status ${object.planKey} active`);
    const { changes, problems } = diff(
      plan,
      live.filter((other) => other !== object),
    );
    expect(problems).toEqual([]);
    expect(changes.map(told)).toEqual(expected);
  });

  it('creates only the keywords that are missing', () => {
    const keywords = Array.from({ length: 100 }, (_, i) => ({
      text: `roof ${i}`,
      match: 'exact' as const,
    }));
    const wide = accepted(
      aPlan({ campaigns: [aCampaign({ adGroups: [anAdGroup({ keywords })] })] }),
    );
    const some = liveOf(wide).filter(({ planKey }) => !/exact:roof \d*7$/.test(planKey ?? ''));
    const [change, ...others] = diff(wide, some).changes;
    expect(others).toEqual([]);
    expect(change?.action).toEqual({
      kind: 'create_keywords',
      parentKey: 'c1/g1',
      keywords: keywords.filter(({ text }) => text.endsWith('7')),
    });
  });

  it("counts neither a stranger's objects nor those of another plan", () => {
    const whole = diff(plan);
    for (const change of [{ ours: false }, { planId: 'plan-2' }, { planId: null }]) {
      const others = live.map((object) => ({ ...object, ...change }));
      expect(diff(plan, others)).toEqual(whole);
    }
  });

  it('takes an object without a path for nothing the plan has, and pauses it', () => {
    // `null` is a key like any other: an object without a path is not the campaign of that name.
    const named = accepted(aPlan({ campaigns: [aCampaign({ key: 'null' })] }));
    for (const asked of [plan, named]) {
      const { changes, problems } = diff(asked, [aLiveObject({ planKey: null })]);
      const pauses = changes.filter(({ reason }) => reason.code === 'plan_pause');
      expect(pauses.map(({ action }) => action)).toEqual([
        { kind: 'set_status', objectId: 'live-0001', planKey: null, status: 'paused' },
      ]);
      const others = changes.filter((change) => !pauses.includes(change));
      expect({ changes: others, problems }).toEqual(diff(asked));
    }
  });

  it('does not take one kind for another', () => {
    // The lead form `c1` and the campaign `c1` have the same path.
    const same = accepted(aPlan({ leadForms: [aLeadForm({ key: 'c1' })] }));
    const form = aLiveObject({ kind: 'lead_form' });
    expect(diff(same, [form]).changes.map(told)[0]).toBe('create_campaign c1');
    expect(diff(same, [aLiveObject()]).changes.map(told)[0]).toBe('create_lead_form c1');
  });

  it('never creates again what was removed, nor anything under it', () => {
    const removed = (planKey: string) => ({
      ...(live.find((object) => object.planKey === planKey) as LiveObject),
      status: 'removed' as const,
    });
    const left = (planKey: string) => creates(diff(plan, [removed(planKey)]).changes).map(told);
    expect(left('c1').filter((text) => / c1/.test(text))).toEqual([]);
    expect(left('c1')).toContain('create_campaign c2');
    expect(left('c1/g1').filter((text) => / c1\/g1/.test(text))).toEqual([]);
    expect(left('c1/g1')).toContain('create_ad_group c1/g2');
    expect(left('c1/g1/a1')).not.toContain('create_ad c1/g1/a1');
    expect(left('f1')).not.toContain('create_lead_form f1');
  });

  it('creates nothing in a campaign that was made in another account', () => {
    const elsewhere = aLiveObject({ accountId: 'acc-meta' });
    const texts = creates(diff(plan, [elsewhere]).changes).map(told);
    expect(texts.filter((text) => / c1/.test(text))).toEqual([]);
    expect(texts).toContain('create_campaign c2');
  });

  it('never makes a second ad group on a platform that budgets by ad group', () => {
    const one = aPlanFor('linkedin', 'feed', 'visits');
    const campaign = one.campaigns[0] as PlanCampaign;
    const next = accepted(
      aPlan({
        campaigns: [{ ...campaign, adGroups: [anAdGroup({ ...campaign.adGroups[0], key: 'g2' })] }],
      }),
    );
    expect(creates(diff(next, liveOf(one)).changes)).toEqual([]);
    // The first one is made when only the campaign is there.
    expect(creates(diff(next, liveOf(one).slice(0, 1)).changes).map(told)).toEqual([
      'create_ad_group c1/g2',
      'create_ad c1/g2/a1',
    ]);
  });
});

describe('planChanges, generated plans', () => {
  /** A plan, and which of its objects are there already, as they should be, beside other people's. */
  const cases = generatedPlan.chain((plan) => {
    const live = liveOf(plan);
    const strangers = live.map((o) => ({ ...o, id: `s-${o.id}`, ours: false }));
    const ofOther = live.map((o) => ({ ...o, id: `p-${o.id}`, planId: 'plan-2' }));
    return fc.record({
      plan: fc.constant(plan),
      live: fc.oneof(
        fc.constant<LiveObject[]>([]),
        fc.shuffledSubarray(live),
        fc.shuffledSubarray([...live, ...strangers, ...ofOther]),
      ),
      endDays: fc
        .subarray(ACCOUNTS, { minLength: 3 })
        .map((ids) => Object.fromEntries(ids.map((id) => [id, LAST_DAY]))),
    });
  });

  it.each([1, 2, 3])(
    'are created paused, with an end day, and started last (seed %i)',
    async (seed) => {
      await fc.assert(
        fc.property(cases, ({ plan, live, endDays }) => {
          accepted(plan);
          const { changes, problems } = diff(plan, live, endDays);
          const start = changes.findIndex(({ action }) => action.kind === 'set_status');
          const before = start < 0 ? changes : changes.slice(0, start);
          const last = start < 0 ? [] : changes.slice(start);

          const made: string[] = [];
          for (const { action, accountId } of before) {
            if (!/^create_/.test(action.kind)) expect(action.kind).toMatch(/^create_/);
            if (action.kind !== 'create_campaign') continue;
            made.push(action.planKey);
            const ofPlan = action.campaign.endDay ?? LAST_DAY;
            expectSame(action.endDay, ofPlan < LAST_DAY ? ofPlan : LAST_DAY);
            if (!Object.hasOwn(endDays, accountId)) expect(endDays).toHaveProperty(accountId);
            if ('status' in action.campaign) expect(action.campaign).not.toHaveProperty('status');
          }
          // None is left out unsaid: it is there, it is made, or a problem names it.
          const own = new Set(
            live
              .filter((o) => o.ours && o.planId === 'plan-1')
              .map((o) => `${o.kind} ${o.planKey}`),
          );
          const isDated = ({ accountId }: PlanCampaign) => Object.hasOwn(endDays, accountId);
          const isThere = ({ key }: PlanCampaign) => own.has(`campaign ${key}`);
          const isWhole = (campaign: PlanCampaign) =>
            isThere(campaign) &&
            campaign.adGroups.every(({ key }) => own.has(`ad_group ${campaign.key}/${key}`));
          expectEqual(
            made,
            plan.campaigns.filter((c) => isDated(c) && !isThere(c)).map(({ key }) => key),
          );
          expectEqual(
            problems.map(({ code, path }) => `${code} ${path}`),
            plan.campaigns.flatMap((c, i) =>
              isDated(c) || isWhole(c) ? [] : [`dates /campaigns/${i}`],
            ),
          );
          expectEqual(
            last.map(({ action }) => action),
            made.map((planKey) => ({
              kind: 'set_status',
              objectId: null,
              planKey,
              status: 'active',
            })),
          );
          expectSame(new Set(changes.map(({ key }) => key)).size, changes.length);
        }),
        { seed, numRuns: 200 },
      );
    },
  );

  it('do not depend on the order of `live`, copies included, and are not changed', async () => {
    await fc.assert(
      fc.property(cases, fc.boolean(), ({ plan, live, endDays }, isRemoved) => {
        const copies = live.map((o) => ({
          ...o,
          id: `a-${o.id}`,
          status: isRemoved ? ('removed' as const) : o.status,
        }));
        const all = [...live, ...copies];
        const before = canonicalJson({ plan, all });
        const answer = canonicalJson(diff(plan, all, endDays));
        expectSame(canonicalJson(diff(plan, all.toReversed(), endDays)), answer);
        expectSame(canonicalJson({ plan, all }), before);
      }),
      { seed: 4, numRuns: 100 },
    );
  });
});

describe('planChanges, an old plan applied and disturbed, and a new plan', () => {
  const seen = new Map<string, number>();
  it.each([1, 2, 3])('applying the changes leaves none (seed %i)', async (seed) => {
    await provePairs(seed, seen);
  });

  it('came past every reason and every problem', () => {
    expectWorth(seen);
  });

  it('takes plans that `checkPlan` accepts', async () => {
    const property = fc.property(pairs, ({ next }) => {
      const { problems } = checkPlan(next, aContext());
      expectEqual(
        problems.filter(({ severity }) => severity === 'error'),
        [],
      );
    });
    await fc.assert(property, { seed: 1, numRuns: 200 });
  });

  it('applies a plan to nothing as `liveOf` says that it runs', async () => {
    const plain = ({ kind, planKey, marker, status, dailyMinor, endDay }: LiveObject) =>
      canonicalJson({ kind, planKey, marker, status, dailyMinor, endDay });
    const endDays = Object.fromEntries(aContext().accounts.map(({ id }) => [id, '2027-02-14']));
    const property = fc.property(generatedPlan, (plan) => {
      const { changes } = planChanges({ planId: 'plan-1', version: 1, plan, live: [], endDays });
      const made = applyChanges([], changes);
      expect(made.map(plain).sort()).toEqual(liveOf(plan).map(plain).sort());
    });
    await fc.assert(property, { seed: 1, numRuns: 50 });
  });
});

// each of the two groups comes past everything by itself
describe.each([[[4, 5, 6, 7]], [[8, 9, 10]]])(
  'planChanges, an old plan applied and disturbed, and a new plan, seeds %j',
  (seeds) => {
    const seen = new Map<string, number>();
    it.each(seeds)('applying the changes leaves none (seed %i)', async (seed) => {
      await provePairs(seed, seen);
    });

    it('came past every reason and every problem', () => {
      expectWorth(seen);
    });
  },
);
