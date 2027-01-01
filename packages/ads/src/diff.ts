// The difference between a saved plan and what exists (design 14.5; Q41.108): the ordered changes
// that make the accounts what the plan says. What cannot be made is a problem, never left out unsaid.
import { canonicalJson } from '@erp/workflow/canonical';
import { z } from 'zod';
import { CAPABILITIES } from './capabilities.ts';
import type { Change, ChangeAction, ChangeBasis, LiveObject } from './change.ts';
import { adContentHash, changeKey, objectMarker, planPath } from './change.ts';
import type { AdPlan, AdsPlatform, PlanCampaign } from './model.ts';
import type { PlanProblem, PlanProblemCode } from './plan.ts';
import { inPlanOrder, pointer } from './plan.ts';

export interface PlanDiff {
  changes: Change[];
  problems: PlanProblem[];
}

/** The most keywords in one change (Q41.108). */
const KEYWORDS_IN_A_CHANGE = 100;

/** YYYY-MM-DD, only days that exist, as in a plan. */
const day = z.iso.date();

/** Where an object stands, and where the plan wants it. */
interface Place {
  accountId: string;
  platform: AdsPlatform;
}

/** What of the place is another; null when it is the same one. */
function otherPlace(object: Place, wanted: Place): 'account' | 'platform' | null {
  if (object.accountId !== wanted.accountId) return 'account';
  return object.platform === wanted.platform ? null : 'platform';
}

// ---------- what exists ----------

/** What a pause can name, in the order the pauses are sent. A lead form costs nothing and stays. */
const PAUSED_KINDS = ['campaign', 'ad_group', 'keyword', 'ad'] as const;

/** False for a wrong row of a database only: no change can be sent to a platform that is none of the six. */
const isPlaced = ({ platform }: LiveObject): boolean => Object.hasOwn(CAPABILITIES, platform);

/** What still exists before what was removed, then the smallest id; never the order of the list. */
function countsBefore(a: LiveObject, b: LiveObject): number {
  if ((a.status === 'removed') !== (b.status === 'removed')) return a.status === 'removed' ? 1 : -1;
  if (a.id !== b.id) return a.id < b.id ? -1 : 1;
  return canonicalJson(a) < canonicalJson(b) ? -1 : 1;
}

/**
 * The objects the automation made for this plan, and which of them count. As the plan is walked from
 * the top, `take` hands out the one object of a path and keeps its other copies in `extras`; `close`
 * ends the matter for an object and for all that hangs under it.
 */
function readLive(live: readonly LiveObject[], planId: string) {
  const own = new Map<string, LiveObject>();
  const places = new Map<string, LiveObject[]>();
  const groups = new Map<string, LiveObject[]>();
  const add = (map: Map<string, LiveObject[]>, name: string, object: LiveObject) => {
    const others = map.get(name);
    if (others) others.push(object);
    else map.set(name, [object]);
  };
  const closed = new Set<string>();
  const ours = live.filter((object) => object.ours && object.planId === planId);
  for (const object of ours.sort(countsBefore)) {
    if (own.has(object.id)) continue;
    own.set(object.id, object);
    // Without a path it is nothing the plan has (and not at 'null', which is a key a plan may have):
    // what is under it is not the plan's either, and what still runs of it is left over.
    if (object.planKey === null) {
      closed.add(object.id);
      continue;
    }
    add(places, `${object.kind} ${object.planKey}`, object);
    if (object.kind === 'ad_group') add(groups, object.planKey.split('/')[0] ?? '', object);
  }

  const seen = new Set<string>();
  const closedPaths = new Set<string>();
  const extras: LiveObject[] = [];
  /** Nothing above it is closed. A campaign is two steps up at most; more is no tree of ours. */
  const isOpen = ({ parentId }: LiveObject, steps = 2): boolean => {
    if (parentId === null || steps === 0) return true;
    if (closed.has(parentId)) return false;
    const parent = own.get(parentId);
    return parent === undefined || isOpen(parent, steps - 1);
  };
  /** Only for one whose parent is not in the list: else the parent says where it is, not the path. */
  const isUnderClosedPath = ({ parentId, planKey }: LiveObject) => {
    if (parentId !== null && own.has(parentId)) return false;
    const steps = (planKey ?? '').split('/');
    return [1, 2].some((depth) => closedPaths.has(steps.slice(0, depth).join('/')));
  };

  /** The object that counts among these copies. */
  const first = (copies: readonly LiveObject[]): LiveObject | undefined => {
    for (const [index, copy] of copies.entries()) {
      seen.add(copy.id);
      if (index === 0 || closed.has(copy.id)) continue;
      closed.add(copy.id);
      extras.push(copy);
    }
    return copies[0];
  };
  const at = (kind: LiveObject['kind'], path: string) =>
    (places.get(`${kind} ${path}`) ?? []).filter((object) => isOpen(object));

  return {
    take: (kind: LiveObject['kind'], path: string) => first(at(kind, path)),
    /** The ad with the plan's text, and one per older text of the same key. */
    takeAds(path: string, marker: string) {
      const byText = new Map<string, LiveObject[]>();
      for (const ad of at('ad', path)) add(byText, ad.marker ?? '', ad);
      const now = first(byText.get(marker) ?? []);
      byText.delete(marker);
      const older = [...byText.values()].flatMap((copies) => first(copies) ?? []);
      return { now, older };
    },
    /** Every ad group under a campaign, whether the plan has it or not. */
    groupsOf: (campaignPath: string) =>
      (groups.get(campaignPath) ?? []).filter((object) => isOpen(object)),
    /** Nothing more is done with this object, nor with anything under it. */
    close(object: LiveObject) {
      seen.add(object.id);
      closed.add(object.id);
      if (object.planKey !== null) closedPaths.add(object.planKey);
    },
    /**
     * What still runs and must stop, once the plan was walked: further copies, and what the plan does
     * not have. Of a campaign or an ad group that stops, nothing under it is named; one that cannot be
     * paused from here stops nothing, so what is under it is paused by itself.
     */
    leftOver(): LiveObject[] {
      const rest: LiveObject[] = [];
      const add = (object: LiveObject) => {
        rest.push(object);
        if (object.status === 'active' && !isPlaced(object)) closed.delete(object.id);
      };
      for (const kind of PAUSED_KINDS) {
        for (const object of extras) if (object.kind === kind) add(object);
        for (const object of own.values()) {
          if (object.kind !== kind || seen.has(object.id)) continue;
          closed.add(object.id);
          if (isOpen(object) && !isUnderClosedPath(object)) add(object);
        }
      }
      return rest.filter(({ status }) => status === 'active');
    },
  };
}

/** The last day anything of a campaign runs. Some platforms keep it at the ad groups only. */
function lastDay(campaign: LiveObject, groups: readonly LiveObject[]): string | null {
  if (campaign.endDay !== null) return campaign.endDay;
  let last: string | null = null;
  for (const { status, endDay } of groups) {
    if (status === 'removed') continue;
    if (endDay === null) return null;
    if (last === null || endDay > last) last = endDay;
  }
  return last;
}

/**
 * The end day of what is made in a campaign: the earliest of the account's, the plan's own and, when
 * the campaign runs already, the one it has, so that a new ad group never outlives its campaign.
 */
function endDayFor(
  campaign: PlanCampaign,
  endDays: Readonly<Record<string, string>>,
  liveEndDay: string | null,
): { endDay: string } | { reason: string } {
  const { accountId, startDay } = campaign;
  const ofAccount = Object.hasOwn(endDays, accountId) ? endDays[accountId] : undefined;
  if (ofAccount === undefined || !day.safeParse(ofAccount).success) return { reason: 'no_end_day' };
  let endDay = ofAccount;
  for (const other of [campaign.endDay, liveEndDay]) {
    if (other !== null && other < endDay) endDay = other;
  }
  return endDay < startDay ? { reason: 'ends_before_start' } : { endDay };
}

// ---------- the difference ----------

/**
 * The changes that turn what is `live` into the plan, in the order they must be sent; none when it is
 * so already. Pure, and it never throws for a plan `checkPlan` accepted. A new campaign is made
 * paused, and always with an end day; only the last changes of the list switch campaigns on.
 *
 * What still runs and is not in the plan is paused where it stands, also in an account the plan has no
 * campaign in any more.
 *
 * What stands in the way is a problem, and the rest of the plan is still worked out. An `error` in a
 * campaign also keeps that campaign from being switched on.
 *
 * Of an end day only a nearer one is set here: moving it later is the daily work of the runner,
 * which knows how far the money reaches (design 4.5). There is no clock here either: when the plan's
 * last day is over already, the caller pauses the campaign in place of sending that day.
 */
export function planChanges(input: {
  planId: string;
  version: number;
  plan: AdPlan;
  live: LiveObject[];
  /** Per account: the end day new campaigns get (`fundedUntil`, or 35 days ahead). */
  endDays: Readonly<Record<string, string>>;
}): PlanDiff {
  const { planId, version, plan, endDays } = input;
  const existing = readLive(input.live, planId);
  const basis: ChangeBasis = { kind: 'plan', planId, version };
  const toChange = (
    // Of what exists the object itself; of what is made the campaign it is made for.
    { accountId, platform }: Place,
    code: string,
    action: ChangeAction,
    figures: Record<string, string | number> = {},
  ): Change => ({
    key: changeKey(accountId, basis, action),
    accountId,
    platform,
    action,
    basis,
    reason: { code, figures: { version, ...figures } },
  });
  const statusOf = ({ id }: LiveObject, status: 'active' | 'paused'): ChangeAction => ({
    kind: 'set_status',
    objectId: id,
    planKey: null,
    status,
  });

  const forms: Change[] = [];
  const creates: Change[] = [];
  const lowerings: Change[] = [];
  const nearerEnds: Change[] = [];
  const raises: Change[] = [];
  const resumes: Change[] = [];
  const pauses: Change[] = [];
  const replaced: Change[] = [];
  const starts: Change[] = [];
  const problems: PlanProblem[] = [];
  const report = (
    code: PlanProblemCode,
    path: string,
    params: PlanProblem['params'] = {},
    severity: PlanProblem['severity'] = 'error',
  ) => problems.push({ code, path, severity, params });

  /** Gone at the platform, or made in another place: named, and never made again. */
  const isLeftAlone = (object: LiveObject, place: Place, path: string): boolean => {
    const reason = otherPlace(object, place);
    if (object.status === 'removed') report('gone_at_platform', path, {}, 'warning');
    else if (reason !== null) report('changed_in_place', path, { reason });
    else return false;
    if (object.kind !== 'lead_form') existing.close(object);
    return true;
  };

  /** Stops what runs. What stands at none of the six platforms is named: the caller must stop it. */
  const pause = (object: LiveObject, code: 'plan_pause' | 'plan_replaced', list: Change[]) => {
    if (isPlaced(object)) {
      list.push(toChange(object, code, statusOf(object, 'paused')));
      return;
    }
    const { accountId, id: objectId, planKey } = object;
    const params = { reason: 'still_runs', accountId, objectId, planKey: planKey ?? '' };
    report('account_unknown', '/campaigns', params);
  };

  /** Why no ad can use a form, by the form's key. */
  const unusableForms = new Map<string, string>();
  for (const [index, form] of plan.leadForms.entries()) {
    const { accountId } = form;
    const path = pointer(['leadForms', index]);
    const planKey = planPath(form.key);
    const live = existing.take('lead_form', planKey);
    // A plan's form does not say its platform; its account's campaigns do. Without one no ad can use it.
    const user = plan.campaigns.find((campaign) => campaign.accountId === accountId);
    if (live) {
      const place = { accountId, platform: user?.platform ?? live.platform };
      if (isLeftAlone(live, place, path)) {
        const reason = live.status === 'removed' ? 'gone' : otherPlace(live, place);
        unusableForms.set(form.key, `form_${reason}`);
      }
      continue;
    }
    if (user === undefined) {
      report('lead_form_unknown', `${path}/accountId`, { reason: 'no_campaign' }, 'warning');
      continue;
    }
    const marker = objectMarker(accountId, planId, planKey, null);
    forms.push(toChange(user, 'plan_create', { kind: 'create_lead_form', planKey, marker, form }));
  }

  const walkCampaign = (campaign: PlanCampaign, index: number): void => {
    const { accountId, platform } = campaign;
    const at = pointer(['campaigns', index]);
    const campaignPath = planPath(campaign.key);
    const live = existing.take('campaign', campaignPath);
    if (live && isLeftAlone(live, campaign, at)) return;

    const problemsBefore = problems.length;
    const made: Change[] = [];
    const create = (action: ChangeAction) => made.push(toChange(campaign, 'plan_create', action));
    const markerOf = (path: string, contentHash: string | null = null) =>
      objectMarker(accountId, planId, path, contentHash);
    // Only what the plan itself paused: what a person, a rule or the platform stopped stays so.
    const resume = (object: LiveObject) => {
      if (object.status !== 'paused' || object.pausedBy !== 'plan') return;
      resumes.push(toChange(object, 'plan_resume', statusOf(object, 'active')));
    };

    // Where the budget is the ad group's, a second one under a running campaign would double it.
    const isOnGroup = CAPABILITIES[platform].budgetOn === 'ad_group';
    const liveGroups = live ? existing.groupsOf(campaignPath) : [];
    let budgetGroup = liveGroups[0];
    const groups = campaign.adGroups.flatMap((group, groupIndex) => {
      const path = planPath(campaign.key, group.key);
      const groupAt = at + pointer(['adGroups', groupIndex]);
      const found = existing.take('ad_group', path);
      if (found) {
        budgetGroup = found;
        if (isLeftAlone(found, campaign, groupAt)) return [];
        resume(found);
      } else if (isOnGroup && budgetGroup?.planKey) {
        report('changed_in_place', groupAt, { reason: 'ad_group' });
        // The one that runs stays, whole; a further one, or a copy of it, would be a second budget.
        const kept = existing.take('ad_group', budgetGroup.planKey);
        if (kept) existing.close(kept);
        return [];
      }
      return [{ group, path, at: groupAt, live: found }];
    });

    // Where the ad group holds the budget it holds the end day too (Q41.110), whatever the campaign shows.
    const holder = isOnGroup && budgetGroup?.status !== 'removed' ? budgetGroup : undefined;
    const liveEndDay = holder ? holder.endDay : live ? lastDay(live, liveGroups) : null;
    if (live) {
      const liveMinor = (isOnGroup ? holder : live)?.dailyMinor ?? null;
      // an amount that is none is an unknown budget, and has no key
      const fromMinor = Number.isFinite(liveMinor) ? liveMinor : null;
      const toMinor = campaign.dailyMinor;
      // Always the campaign's id, also where the ad group holds the budget (Q41.110).
      const objectId = live.id;
      if (fromMinor !== null && fromMinor !== toMinor) {
        const action: ChangeAction = { kind: 'set_budget', objectId, fromMinor, toMinor };
        const change = toChange(live, 'plan_budget', action, { fromMinor, toMinor });
        (toMinor < fromMinor ? lowerings : raises).push(change);
      }
      const toDay = campaign.endDay;
      if (toDay !== null && (liveEndDay === null || liveEndDay > toDay)) {
        const action: ChangeAction = { kind: 'set_end_day', objectId, fromDay: liveEndDay, toDay };
        nearerEnds.push(toChange(live, 'plan_end_day', action));
      }
    }

    const newGroups = groups.filter((group) => group.live === undefined);
    let isHeld = false;
    if (live === undefined || newGroups.length > 0) {
      const end = endDayFor(campaign, endDays, liveEndDay);
      if ('reason' in end) {
        isHeld = true;
        report('dates', at, { reason: end.reason });
      } else {
        const { endDay } = end;
        if (live === undefined) {
          const { adGroups: _, ...own } = campaign;
          const marker = markerOf(campaignPath);
          create({ kind: 'create_campaign', planKey: campaignPath, marker, endDay, campaign: own });
        }
        for (const { group, path } of newGroups) {
          const { keywords: _, ads: __, ...own } = group;
          create({
            kind: 'create_ad_group',
            planKey: path,
            marker: markerOf(path),
            parentKey: campaignPath,
            endDay,
            group: own,
          });
        }
      }
    }

    for (const { group, path, at: groupAt } of groups) {
      const missing = group.keywords.filter((keyword, keywordIndex) => {
        const found = existing.take('keyword', planPath(campaign.key, group.key, keyword));
        if (found && !isLeftAlone(found, campaign, groupAt + pointer(['keywords', keywordIndex]))) {
          resume(found);
        }
        return found === undefined;
      });
      for (let from = 0; from < missing.length; from += KEYWORDS_IN_A_CHANGE) {
        const keywords = missing.slice(from, from + KEYWORDS_IN_A_CHANGE);
        create({ kind: 'create_keywords', parentKey: path, keywords });
      }
    }
    for (const { group, path, at: groupAt } of groups) {
      for (const [adIndex, ad] of group.ads.entries()) {
        const adAt = groupAt + pointer(['ads', adIndex]);
        const planKey = planPath(campaign.key, group.key, ad.key);
        const marker = markerOf(planKey, adContentHash(ad));
        // A new text is a new ad (A7), so an ad counts as the plan's only with the plan's text.
        const { now, older } = existing.takeAds(planKey, marker);
        const elsewhere = older.find(
          (other) => other.status !== 'removed' && otherPlace(other, campaign) !== null,
        );
        const found = now ?? elsewhere;
        if (found) {
          if (isLeftAlone(found, campaign, adAt)) continue;
          resume(found);
          if (found.review !== 'approved') continue;
          for (const old of older) {
            if (old.status === 'active') pause(old, 'plan_replaced', replaced);
          }
          continue;
        }
        const reason = ad.leadFormKey === null ? undefined : unusableForms.get(ad.leadFormKey);
        if (reason !== undefined) report('lead_form_unknown', `${adAt}/leadFormKey`, { reason });
        else create({ kind: 'create_ad', planKey, marker, parentKey: path, ad });
      }
    }

    if (!isHeld) creates.push(...made);
    if (problems.slice(problemsBefore).some(({ severity }) => severity === 'error')) return;
    if (live === undefined) {
      const action = { kind: 'set_status', objectId: null, status: 'active' } as const;
      starts.push(toChange(campaign, 'plan_start', { ...action, planKey: campaignPath }));
    } else if (live.status === 'paused' && (live.pausedBy === null || live.pausedBy === 'plan')) {
      const code = live.pausedBy === null ? 'plan_start' : 'plan_resume';
      starts.push(toChange(live, code, statusOf(live, 'active')));
    }
  };
  for (const [index, campaign] of plan.campaigns.entries()) walkCampaign(campaign, index);

  // Also in an account the plan has no campaign in any more.
  for (const object of existing.leftOver()) pause(object, 'plan_pause', pauses);

  return {
    changes: [
      ...forms,
      ...creates,
      ...lowerings,
      ...nearerEnds,
      ...raises,
      ...resumes,
      ...pauses,
      ...replaced,
      // Apart, to the end: a campaign runs only when everything else is in place.
      ...starts,
    ],
    problems: inPlanOrder(problems),
  };
}

// ---------- two versions ----------

/** What `planChanges` applies to a campaign that exists. Everything else of it cannot change. */
const CAMPAIGN_CAN_CHANGE: readonly string[] = ['dailyMinor', 'endDay', 'adGroups'];
const AD_GROUP_CAN_CHANGE: readonly string[] = ['keywords', 'ads'];

/**
 * What the next version of a plan changes and `planChanges` cannot see, because a `LiveObject` does
 * not hold it: a bid, a targeting, a name, a form's text. Each is `changed_in_place` at the member; a
 * new key makes a new object instead. **The caller runs this before it saves a version**, so that no
 * change is silently ignored, and saves none with an error.
 *
 * It runs it **once for every version saved before**, not for the last one only: what a version left
 * out is paused and not gone, and `planChanges` switches it on again when its key comes back. The last
 * version then says nothing of what the key stood for, and an older bid or targeting would run unsaid.
 *
 * `checkPlan` asks that a campaign starts today or later, and here its first day may not change. So
 * for a campaign that the previous version has with the same first day, the caller passes over the
 * problem `dates` at its `startDay`.
 */
export function planVersionProblems(previous: AdPlan, next: AdPlan): PlanProblem[] {
  const problems: PlanProblem[] = [];
  const compare = (before: object, after: object, path: string, canChange: readonly string[]) => {
    const old = new Map<string, unknown>(Object.entries(before));
    for (const [name, value] of Object.entries(after)) {
      const isSame = old.has(name) && canonicalJson(old.get(name)) === canonicalJson(value);
      if (isSame || canChange.includes(name)) continue;
      problems.push({
        code: 'changed_in_place',
        path: path + pointer([name]),
        severity: 'error',
        params: {},
      });
    }
  };
  const byKey = <T extends { key: string }>(list: readonly T[]) =>
    new Map(list.map((entry) => [entry.key, entry]));

  const campaigns = byKey(previous.campaigns);
  // The goal is set at the platform when a campaign is made.
  if (next.goal !== previous.goal && next.campaigns.some(({ key }) => campaigns.has(key))) {
    problems.push({ code: 'changed_in_place', path: '/goal', severity: 'error', params: {} });
  }
  for (const [index, campaign] of next.campaigns.entries()) {
    const before = campaigns.get(campaign.key);
    if (!before) continue;
    const at = pointer(['campaigns', index]);
    compare(before, campaign, at, CAMPAIGN_CAN_CHANGE);
    const groups = byKey(before.adGroups);
    for (const [groupIndex, group] of campaign.adGroups.entries()) {
      const old = groups.get(group.key);
      if (old) compare(old, group, at + pointer(['adGroups', groupIndex]), AD_GROUP_CAN_CHANGE);
    }
  }
  const forms = byKey(previous.leadForms);
  for (const [index, form] of next.leadForms.entries()) {
    const old = forms.get(form.key);
    if (old) compare(old, form, pointer(['leadForms', index]), []);
  }
  return inPlanOrder(problems);
}
