// Q41.108, the property over generated pairs: an old plan is applied, somebody disturbs what exists,
// and a new plan comes. Applying the difference (`apply.ts`) leaves no difference. The 2,000 pairs are
// ten seeds of 200 in three files, `diff-apply*.test.ts`, because one file runs on one processor.
import * as fc from 'fast-check';
import { expect } from 'vitest';
import { adContentHash, planPath } from '../src/change.ts';
import {
  type AdPlan,
  type AdsPlatform,
  CAPABILITIES,
  type LiveObject,
  objectMarker,
  type PlanAdGroup,
  type PlanCampaign,
  type PlanDiff,
  type PlanProblem,
  planChanges,
} from '../src/index.ts';
import { applyChanges } from './apply.ts';
import { aContext, generatedPlan } from './plans.ts';

const { accounts: ACCOUNTS } = aContext();
const END_DAYS = Object.fromEntries(ACCOUNTS.map(({ id }) => [id, '2027-02-14']));

// ---------- the next version ----------

const PLAN_EDITS = [
  'budget',
  'end_day',
  'text',
  'text',
  'drop_campaign',
  'drop_account',
  'add_campaign',
  'other_place',
  'drop_group',
  'rename_group',
  'drop_ad',
  'rename_ad',
  'drop_keyword',
  'rename_keyword',
  'rename_form',
] as const;

const planEdits = fc.array(
  fc.record({
    what: fc.constantFrom(...PLAN_EDITS),
    campaign: fc.nat(20),
    group: fc.nat(20),
    entry: fc.nat(200),
  }),
  { maxLength: 6 },
);
type PlanEdits = typeof planEdits extends fc.Arbitrary<infer T> ? T : never;

/** The entry at a number that may be past the end. */
const pick = <T>(list: readonly T[], index: number): T => list[index % list.length] as T;

/** A copy of plain data; the clone of the platform takes several times as long. */
function copyOf<T>(value: T): T {
  if (typeof value !== 'object' || value === null) return value;
  if (Array.isArray(value)) return value.map(copyOf) as T;
  const copy: Record<string, unknown> = {};
  for (const [key, member] of Object.entries(value)) copy[key] = copyOf(member);
  return copy as T;
}

function edited(plan: AdPlan, edits: PlanEdits): AdPlan {
  const next = copyOf(plan);
  const dropFrom = (list: unknown[], index: number) => {
    if (list.length > 1) list.splice(index % list.length, 1);
  };
  for (const [number, { what, campaign: c, group: g, entry }] of edits.entries()) {
    const campaign = pick(next.campaigns, c);
    const group = pick(campaign.adGroups, g);
    const ad = pick(group.ads, entry);
    const keyword = group.keywords[entry % Math.max(1, group.keywords.length)];
    if (what === 'budget') campaign.dailyMinor += 1 + entry;
    if (what === 'end_day') campaign.endDay = pick([null, '2027-01-15', '2027-02-01'], entry);
    // Few texts, so that one comes back now and then.
    if (what === 'text') ad.businessName = `Roofs ${entry % 3}`;
    if (what === 'drop_campaign') dropFrom(next.campaigns, c);
    // With its forms, which nothing uses any more.
    if (what === 'drop_account') {
      const isKept = ({ accountId }: { accountId: string }) => accountId !== campaign.accountId;
      if (next.campaigns.some(isKept)) {
        next.campaigns = next.campaigns.filter(isKept);
        next.leadForms = next.leadForms.filter(isKept);
      }
    }
    if (what === 'add_campaign') next.campaigns.push({ ...copyOf(campaign), key: `n${number}` });
    if (what === 'other_place') {
      const other = pick(next.campaigns, entry);
      next.campaigns[c % next.campaigns.length] = { ...copyOf(other), key: campaign.key };
    }
    if (what === 'drop_group') dropFrom(campaign.adGroups, g);
    if (what === 'rename_group') group.key = `h${number}`;
    if (what === 'drop_ad') dropFrom(group.ads, entry);
    if (what === 'rename_ad') ad.key = `b${number}`;
    if (what === 'drop_keyword') dropFrom(group.keywords, entry);
    if (what === 'rename_keyword' && keyword) keyword.text = `new roof ${number}`;
    if (what === 'rename_form' && next.leadForms.length > 0) {
      const form = pick(next.leadForms, entry);
      const key = `p${number}`;
      for (const user of next.campaigns.flatMap(({ adGroups }) =>
        adGroups.flatMap(({ ads }) => ads),
      )) {
        if (user.leadFormKey === form.key) user.leadFormKey = key;
      }
      form.key = key;
    }
  }
  return next;
}

// ---------- what happened to the accounts ----------

const LIVE_EDITS = [
  'pause',
  'pause',
  'remove',
  'review',
  'budget',
  'end_day',
  'lose',
  'copy',
  'copy_whole',
  'stranger',
  'other_plan',
  'other_account',
  'other_platform',
  'no_platform',
  'no_path',
  'no_parent',
] as const;

const liveEdits = fc.array(
  fc.record({
    what: fc.constantFrom(...LIVE_EDITS),
    at: fc.nat(1000),
    value: fc.nat(1000),
    /** Half of the edits go to a campaign or an ad group, which are few. */
    isHigh: fc.boolean(),
  }),
  { maxLength: 8 },
);
type LiveEdits = typeof liveEdits extends fc.Arbitrary<infer T> ? T : never;

function disturbed(before: readonly LiveObject[], edits: LiveEdits): LiveObject[] {
  let live = before.map((object) => ({ ...object }));
  for (const [number, { what, at, value, isHigh }] of edits.entries()) {
    const high = live.filter(({ kind }) => kind === 'campaign' || kind === 'ad_group');
    const from = isHigh && high.length > 0 ? high : live;
    if (from.length === 0) break;
    const object = pick(from, at);
    const id = `${value % 2 ? 'a' : 'z'}-${number}`;
    const by = pick([null, 'plan', 'policy', 'staff', 'safety', 'platform'] as const, value);
    if (what === 'pause') Object.assign(object, { status: 'paused', pausedBy: by });
    if (what === 'remove') object.status = 'removed';
    if (what === 'review') object.review = pick(['pending', 'limited', 'rejected'] as const, value);
    if (what === 'budget') object.dailyMinor = value % 10 ? value : null;
    if (what === 'end_day') object.endDay = pick([null, '2027-01-20', '2027-04-01'], value);
    // With all that is under it: a platform has no ad group without its campaign.
    if (what === 'lose') {
      const lost = new Set([object.id]);
      for (const other of live) {
        const isLoose = other.parentId === null && other.planKey?.startsWith(`${object.planKey}/`);
        if (isLoose || lost.has(other.parentId ?? '')) lost.add(other.id);
      }
      live = live.filter(({ id: other }) => !lost.has(other));
    }
    if (what === 'copy') live.push({ ...object, id });
    if (what === 'stranger') live.push({ ...object, id, ours: false });
    if (what === 'other_plan') live.push({ ...object, id, planId: 'plan-2' });
    const { id: accountId, platform } = pick(ACCOUNTS, value);
    if (what === 'other_account') Object.assign(object, { accountId, platform });
    if (what === 'other_platform') object.platform = platform;
    if (what === 'no_platform') object.platform = 'elsewhere' as AdsPlatform;
    // What hangs under it says so: nothing else would show that its campaign is in the list.
    if (what === 'no_path') {
      for (const other of live) {
        const isLoose = other.parentId === null && other.planKey?.startsWith(`${object.planKey}/`);
        if (isLoose) other.parentId = object.id;
      }
      object.planKey = null;
    }
    if (what === 'no_parent') {
      const parent = live.find((other) => other.id === object.parentId);
      if (parent?.planKey !== null) object.parentId = null;
    }
    if (what === 'copy_whole') {
      const ids = new Map([[object.id, id]]);
      const copies: LiveObject[] = [];
      for (const other of live) {
        const parentId = other.parentId === null ? undefined : ids.get(other.parentId);
        if (other !== object && parentId === undefined) continue;
        ids.set(other.id, `${id}-${other.id}`);
        if (other === object) ids.set(other.id, id);
        copies.push({
          ...other,
          id: ids.get(other.id) as string,
          parentId: parentId ?? other.parentId,
        });
      }
      live.push(...copies);
    }
  }
  return live;
}

// ---------- what must hold ----------

const isOurs = ({ ours, planId }: LiveObject) => ours && planId === 'plan-1';

/** Another order of the same list, always the same one. */
const shuffled = <T>(list: readonly T[]): T[] => [
  ...list.filter((_, i) => i % 3 === 1),
  ...list.filter((_, i) => i % 3 !== 1).toReversed(),
];

const diff = (plan: AdPlan, live: LiveObject[], version: number): PlanDiff =>
  planChanges({ planId: 'plan-1', version, plan, live, endDays: END_DAYS });

/** Whether an ad waits for review beside another text of the same key. */
const isReplacing = (live: readonly LiveObject[]): boolean =>
  live.some(
    ({ kind, review, planKey }) =>
      kind === 'ad' &&
      review === 'pending' &&
      live.filter((other) => other.kind === 'ad' && other.planKey === planKey).length > 1,
  );

/** The difference, checked and applied, and once more when new texts were approved. */
function settle(plan: AdPlan, before: LiveObject[], version: number) {
  let live = before;
  const all: PlanDiff[] = [];
  for (;;) {
    const answer = diff(plan, live, version);
    all.push(answer);
    expect(new Set(answer.changes.map(({ key }) => key)).size).toBe(answer.changes.length);
    // Another order, and without all that is not ours: the same bytes. So a stranger's id, or that of
    // another plan's object, is never named.
    const own = live.filter(isOurs);
    const bytes = JSON.stringify(answer);
    expect(JSON.stringify(diff(plan, shuffled(own), version)) === bytes).toBe(true);
    const ids = new Set(own.map(({ id }) => id));
    const named = [
      ...answer.changes.map(({ action }) => ('objectId' in action ? action.objectId : null)),
      ...answer.problems.map(({ params }) => params.objectId ?? null),
    ];
    expect(named.filter((id) => id !== null && !ids.has(String(id)))).toEqual([]);

    live = applyChanges(live, answer.changes);
    expect(diff(plan, live, version)).toEqual({ changes: [], problems: answer.problems });
    if (all.length === 2 || !isReplacing(live)) return { live, all };
    live = live.map((object) => ({ ...object, review: 'approved' }));
  }
}

const nameOf = ({ kind, planKey }: LiveObject) => `${kind} ${planKey}`;

/** What is ours and costs money, what of it runs, and what each one hangs under. */
function running(live: readonly LiveObject[]) {
  const own = live.filter(isOurs);
  const byId = new Map(own.map((object) => [object.id, object]));
  /** The object itself and all that is above it. */
  const chain = (object: LiveObject): LiveObject[] => {
    const parent = object.parentId === null ? undefined : byId.get(object.parentId);
    return [object, ...(parent ? chain(parent) : [])];
  };
  const runs = (object: LiveObject) => chain(object).every(({ status }) => status === 'active');
  const list = own.filter((object) => object.kind !== 'lead_form' && runs(object));
  return { own, chain, runs, list };
}

/**
 * Whatever was in the way: nothing of ours runs that is not in the plan, but what a problem names by its
 * id, and what is or hangs under a thing of the plan that is left alone. Apart from `src/diff.ts` too.
 */
function expectNothingElseRuns(plan: AdPlan, live: LiveObject[], problems: PlanProblem[]): void {
  const named = new Set(problems.map(({ params }) => params.objectId));
  const leftAlone = problems
    .filter(({ code }) => code === 'gone_at_platform' || code === 'changed_in_place')
    .flatMap(({ path, params }) => {
      const [, list, c, , g, isAd, e] = path.split('/');
      const campaign = plan.campaigns[Number(c)];
      if (list !== 'campaigns' || !campaign) return [];
      const group = campaign.adGroups[Number(g)];
      // The one ad group of a platform that budgets by ad group stays under its old key.
      if (!group || params.reason === 'ad_group') return [campaign.key];
      if (isAd === undefined) return [planPath(campaign.key, group.key)];
      const entry = isAd === 'ads' ? group.ads[Number(e)]?.key : group.keywords[Number(e)];
      return entry === undefined ? [] : [planPath(campaign.key, group.key, entry)];
    });
  const isLeftAlone = ({ planKey }: LiveObject) =>
    leftAlone.some((path) => planKey === path || planKey?.startsWith(`${path}/`));
  const { wanted } = wantedOf(plan);
  const { list, chain } = running(live);
  const others = list.filter(
    (object) =>
      !wanted.has(nameOf(object)) && !named.has(object.id) && !chain(object).some(isLeftAlone),
  );
  expect(others).toEqual([]);
  // What is named by its id stops nothing, so what is under it and can be paused does not run either.
  const isPlaced = ({ platform }: LiveObject) => Object.hasOwn(CAPABILITIES, platform);
  const under = list.filter(
    (object) => isPlaced(object) && chain(object).some(({ id }) => named.has(id)),
  );
  expect(under).toEqual([]);
}

type Wanted = { wanted: ReadonlyMap<string, string | null>; budgets: ReadonlyMap<string, number> };
/** Every plan is asked several times, and its markers cost a hash for each ad. No test changes a plan. */
const wantedOfPlans = new WeakMap<AdPlan, Wanted>();

/** The names of all the plan has, with the marker of an ad; and who holds which budget. */
function wantedOf(plan: AdPlan): Wanted {
  const known = wantedOfPlans.get(plan);
  if (known !== undefined) return known;
  const wanted = new Map<string, string | null>();
  const budgets = new Map<string, number>();
  const wantGroup = ({ key, accountId }: PlanCampaign, group: PlanAdGroup) => {
    wanted.set(`ad_group ${planPath(key, group.key)}`, null);
    for (const keyword of group.keywords) {
      wanted.set(`keyword ${planPath(key, group.key, keyword)}`, null);
    }
    for (const ad of group.ads) {
      const path = planPath(key, group.key, ad.key);
      wanted.set(`ad ${path}`, objectMarker(accountId, 'plan-1', path, adContentHash(ad)));
    }
  };
  for (const campaign of plan.campaigns) {
    wanted.set(`campaign ${campaign.key}`, null);
    const isOnGroup = CAPABILITIES[campaign.platform].budgetOn === 'ad_group';
    const holder = isOnGroup
      ? `ad_group ${campaign.key}/${campaign.adGroups[0]?.key}`
      : `campaign ${campaign.key}`;
    budgets.set(holder, campaign.dailyMinor);
    for (const group of campaign.adGroups) wantGroup(campaign, group);
  }
  wantedOfPlans.set(plan, { wanted, budgets });
  return { wanted, budgets };
}

/** Where nothing was in the way, what runs is the plan: worked out apart from `src/diff.ts`. */
function expectIsThePlan(plan: AdPlan, live: LiveObject[]): void {
  const { wanted, budgets } = wantedOf(plan);
  const { own, runs, list } = running(live);
  const names = list.map(nameOf);
  const isRunning = new Set(names);
  const isStopped = new Set(own.filter((object) => !runs(object)).map(nameOf));
  // Nothing the plan does not have, and nothing twice.
  expect(isRunning.size).toBe(names.length);
  for (const [i, object] of list.entries()) {
    const name = names[i] as string;
    if (!wanted.has(name)) throw new Error(`${name} runs, and the plan does not have it`);
    // compared as `toBe` does before it is asked, because there are up to a hundred of them in a pair
    if (object.kind === 'ad' && !Object.is(object.marker, wanted.get(name))) {
      expect(object.marker).toBe(wanted.get(name));
    }
    const budget = budgets.get(name);
    if (budget === undefined || object.dailyMinor === null) continue;
    if (!Object.is(object.dailyMinor, budget)) expect(object.dailyMinor).toBe(budget);
  }
  // What does not run although the plan has it was stopped by somebody else.
  for (const name of wanted.keys()) {
    if (!isRunning.has(name) && !isStopped.has(name)) throw new Error(`${name} is missing`);
  }
}

/** At most three ads in a group: more add hashing, not cases. */
const oldPlan = generatedPlan.map((plan) => ({
  ...plan,
  campaigns: plan.campaigns.map((campaign) => ({
    ...campaign,
    adGroups: campaign.adGroups.map((group) => ({ ...group, ads: group.ads.slice(0, 3) })),
  })),
}));

export const pairs = fc
  .record({ old: oldPlan, edits: planEdits, happened: liveEdits })
  .map(({ old, edits, happened }) => ({ old, next: edited(old, edits), happened }));

/**
 * Proves 200 pairs. `seen` counts the reasons and the problems that came up, so that a file can tell
 * whether its pairs were worth something, and as `whole` the pairs in which nothing was in the way.
 */
export async function provePairs(seed: number, seen: Map<string, number>): Promise<void> {
  const count = (code: string) => seen.set(code, (seen.get(code) ?? 0) + 1);
  const property = fc.property(pairs, ({ old, next, happened }) => {
    const made = applyChanges([], diff(old, [], 1).changes);
    const running = made.map((object) => ({ ...object, review: 'approved' as const }));
    const { live, all } = settle(next, disturbed(running, happened), 2);
    for (const { changes, problems } of all) {
      for (const { reason, accountId } of changes) {
        count(reason.code);
        const isIn = (plan: AdPlan) => plan.campaigns.some((c) => c.accountId === accountId);
        if (reason.code === 'plan_pause' && isIn(old) && !isIn(next)) count('dropped_account');
      }
      for (const { code } of problems) count(code);
      expectNothingElseRuns(next, live, problems);
    }
    if (all.some(({ problems }) => problems.length > 0)) return;
    count('whole');
    expectIsThePlan(next, live);
  });
  await fc.assert(property, { seed, numRuns: 200 });
}

/** Every reason and every problem of a changed plan, each at least this often in 600 pairs. */
export function expectWorth(seen: ReadonlyMap<string, number>): void {
  const reasons = ['create', 'budget', 'end_day', 'resume', 'pause', 'replaced', 'start'];
  const problems = ['gone_at_platform', 'changed_in_place', 'account_unknown'];
  const rare = [
    ...reasons.map((reason) => `plan_${reason}`),
    ...problems,
    'whole',
    'dropped_account',
  ].filter((code) => (seen.get(code) ?? 0) < 10);
  expect(rare).toEqual([]);
}
