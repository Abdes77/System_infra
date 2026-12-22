// The difference between a saved plan and what exists (design 14.5; Q41.108): the ordered changes
// that make the accounts what the plan says. What cannot be made is a problem, never left out unsaid.
import { z } from 'zod';
import { CAPABILITIES } from './capabilities.ts';
import type { Change, ChangeAction, ChangeBasis, LiveObject } from './change.ts';
import { adContentHash, changeKey, objectMarker, planPath } from './change.ts';
import type { AdPlan, AdsPlatform, PlanCampaign } from './model.ts';
import type { PlanProblem } from './plan.ts';

export interface PlanDiff {
  changes: Change[];
  problems: PlanProblem[];
}

/** The most keywords in one change (Q41.108). */
const KEYWORDS_IN_A_CHANGE = 100;

/** YYYY-MM-DD, only days that exist, as in a plan. */
const day = z.iso.date();

/** Finds the plan's own object of a kind at a path. */
type Find = (kind: LiveObject['kind'], path: string) => LiveObject | undefined;

/**
 * Only objects the automation made for this plan. Of several copies of one path one that still exists
 * counts before a removed one, then the smallest id, so the order of `live` does not matter.
 */
function finder(ours: readonly LiveObject[]): Find {
  const found = new Map<string, LiveObject>();
  for (const object of ours) {
    // Not at the path 'null', which is a key a plan may have.
    if (object.planKey === null) continue;
    const name = `${object.kind} ${object.planKey}`;
    const other = found.get(name);
    if (other === undefined || countsBefore(object, other)) found.set(name, object);
  }
  return (kind, path) => found.get(`${kind} ${path}`);
}

function countsBefore(a: LiveObject, b: LiveObject): boolean {
  if ((a.status === 'removed') !== (b.status === 'removed')) return b.status === 'removed';
  return a.id < b.id;
}

/** Gone at the platform, or made in another account: nothing is made again, nor anything under it. */
function isLeftAlone(object: LiveObject | undefined, accountId: string): boolean {
  return object !== undefined && (object.status === 'removed' || object.accountId !== accountId);
}

/**
 * The end day of what is made in a campaign: the earliest of the account's, the plan's own and, when
 * the campaign runs already, the one it has, so that a new ad group never outlives its campaign.
 */
function endDayFor(
  campaign: PlanCampaign,
  endDays: Readonly<Record<string, string>>,
  live: LiveObject | undefined,
): { endDay: string } | { reason: string } {
  const { accountId, startDay } = campaign;
  const ofAccount = Object.hasOwn(endDays, accountId) ? endDays[accountId] : undefined;
  if (ofAccount === undefined || !day.safeParse(ofAccount).success) return { reason: 'no_end_day' };
  let endDay = ofAccount;
  for (const other of [campaign.endDay, live?.endDay ?? null]) {
    if (other !== null && other < endDay) endDay = other;
  }
  return endDay < startDay ? { reason: 'ends_before_start' } : { endDay };
}

/**
 * The changes that turn what is `live` into the plan, in the order they must be sent. Pure, and it
 * never throws for a plan `checkPlan` accepted. A new campaign is made paused, and always with an end
 * day; only the last changes of the list switch campaigns on.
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
  const ours = input.live.filter((object) => object.ours && object.planId === planId);
  const find = finder(ours);
  const basis: ChangeBasis = { kind: 'plan', planId, version };
  const toChange = (
    { accountId, platform }: { accountId: string; platform: AdsPlatform },
    code: string,
    action: ChangeAction,
  ): Change => ({
    key: changeKey(accountId, basis, action),
    accountId,
    platform,
    action,
    basis,
    reason: { code, figures: { version } },
  });

  const forms: Change[] = [];
  const creates: Change[] = [];
  const starts: Change[] = [];
  const problems: PlanProblem[] = [];

  for (const [index, campaign] of plan.campaigns.entries()) {
    const { accountId, platform } = campaign;
    const create = (action: ChangeAction) =>
      creates.push(toChange(campaign, 'plan_create', action));
    const markerOf = (path: string, contentHash: string | null = null) =>
      objectMarker(accountId, planId, path, contentHash);

    const campaignPath = planPath(campaign.key);
    const live = find('campaign', campaignPath);
    if (isLeftAlone(live, accountId)) continue;

    // Where the budget is the ad group's, a second one under a running campaign would double it.
    const isFull =
      live !== undefined &&
      CAPABILITIES[platform].budgetOn === 'ad_group' &&
      ours.some(
        ({ kind, planKey }) => kind === 'ad_group' && planKey?.startsWith(`${campaignPath}/`),
      );
    const groups = campaign.adGroups
      .map((group) => {
        const path = planPath(campaign.key, group.key);
        return { group, path, live: find('ad_group', path) };
      })
      .filter(
        (group) => !isLeftAlone(group.live, accountId) && !(group.live === undefined && isFull),
      );

    const newGroups = groups.filter((group) => group.live === undefined);
    if (live === undefined || newGroups.length > 0) {
      const end = endDayFor(campaign, endDays, live);
      if ('reason' in end) {
        const params = { reason: end.reason };
        problems.push({ code: 'dates', path: `/campaigns/${index}`, severity: 'error', params });
        continue;
      }
      const { endDay } = end;
      if (live === undefined) {
        const { adGroups: _, ...own } = campaign;
        const planKey = campaignPath;
        const marker = markerOf(planKey);
        create({ kind: 'create_campaign', planKey, marker, endDay, campaign: own });
        starts.push(
          toChange(campaign, 'plan_start', {
            kind: 'set_status',
            objectId: null,
            planKey,
            status: 'active',
          }),
        );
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

    for (const { group, path } of groups) {
      const missing = group.keywords.filter(
        (keyword) => !find('keyword', planPath(campaign.key, group.key, keyword)),
      );
      for (let at = 0; at < missing.length; at += KEYWORDS_IN_A_CHANGE) {
        const keywords = missing.slice(at, at + KEYWORDS_IN_A_CHANGE);
        create({ kind: 'create_keywords', parentKey: path, keywords });
      }
    }
    for (const { group, path } of groups) {
      for (const ad of group.ads) {
        const planKey = planPath(campaign.key, group.key, ad.key);
        if (find('ad', planKey)) continue;
        const marker = markerOf(planKey, adContentHash(ad));
        create({ kind: 'create_ad', planKey, marker, parentKey: path, ad });
      }
    }
  }

  for (const [index, form] of plan.leadForms.entries()) {
    const { accountId } = form;
    const planKey = planPath(form.key);
    if (find('lead_form', planKey)) continue;
    // A form does not say its platform; its account's campaigns do. Without one no ad can use it.
    const user = plan.campaigns.find((campaign) => campaign.accountId === accountId);
    if (user === undefined) {
      problems.push({
        code: 'lead_form_unknown',
        path: `/leadForms/${index}/accountId`,
        severity: 'warning',
        params: { reason: 'no_campaign' },
      });
      continue;
    }
    const marker = objectMarker(accountId, planId, planKey, null);
    forms.push(toChange(user, 'plan_create', { kind: 'create_lead_form', planKey, marker, form }));
  }

  // The starts stay apart to the end: a campaign runs only when everything else is in place.
  return { changes: [...forms, ...creates, ...starts], problems };
}
