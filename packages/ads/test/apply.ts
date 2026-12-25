// What a platform would show once every change of a list went through: `applyChanges` gives the new
// list of what exists and leaves the given one as it is. New things are made active, a campaign paused
// (design A5), and wait for review; what is paused was paused by the plan.
import { planPath } from '../src/change.ts';
import type { Change, LiveObject } from '../src/index.ts';
import { CAPABILITIES } from '../src/index.ts';

export function applyChanges(
  live: readonly LiveObject[],
  changes: readonly Change[],
): LiveObject[] {
  const after = live.map((object) => ({ ...object }));
  const taken = new Set(after.map((object) => object.id));
  /** Budgets of campaigns made here, for platforms that keep them at the ad group. */
  const budgets = new Map<string, number>();

  for (const { key, accountId, platform, action, basis } of changes) {
    const planId = basis.kind === 'plan' ? basis.planId : null;
    const isOnGroup = CAPABILITIES[platform].budgetOn === 'ad_group';

    /** The object a change names; the change says its account and its platform. */
    const byId = (id: string): LiveObject => {
      const found = after.find((object) => object.ours && object.id === id);
      if (!found) throw new Error(`no object ${id} of ours`);
      if (found.accountId !== accountId || found.platform !== platform) {
        throw new Error(`${id} is not in ${accountId} at ${platform}`);
      }
      return found;
    };

    /** The one of a path that exists, the smallest id first. */
    const at = (kind: LiveObject['kind'], path: string, isIn = (_: LiveObject) => true) =>
      after
        .filter(
          (o) => o.ours && o.planId === planId && o.kind === kind && o.planKey === path && isIn(o),
        )
        .filter(({ status }) => status !== 'removed')
        .sort((a, b) => (a.id < b.id ? -1 : 1))[0];
    /** Not an ad group of another copy of the campaign; one that does not say whose it is, too. */
    const isGroupOf = (campaign: LiveObject | undefined) => (o: LiveObject) =>
      o.kind === 'ad_group' &&
      (o.parentId === campaign?.id || !after.some(({ ours, id }) => ours && id === o.parentId));
    const parentOf = (path: string): LiveObject => {
      const campaign = at('campaign', path.split('/')[0] ?? '');
      const parent = path.includes('/') ? at('ad_group', path, isGroupOf(campaign)) : campaign;
      if (!parent) throw new Error(`nothing at ${path} to make this under`);
      return parent;
    };
    const groupsOf = (campaign: LiveObject) =>
      after
        .filter((o) => o.ours && o.planId === planId && o.status !== 'removed')
        .filter((o) => o.planKey?.startsWith(`${campaign.planKey}/`) && isGroupOf(campaign)(o));
    const make = (
      kind: LiveObject['kind'],
      planKey: string,
      parentId: string | null,
      change: Partial<LiveObject> = {},
    ) => {
      // The same thing may have been made before, and be lost, or stand under a copy that is off.
      let number = after.length;
      while (taken.has(`made-${number}-${key.slice(0, 16)}`)) number++;
      const id = `made-${number}-${key.slice(0, 16)}`;
      taken.add(id);
      after.push({
        id,
        accountId,
        platform,
        kind,
        externalId: `ext-${id}`,
        parentId,
        ours: true,
        marker: null,
        planId,
        planKey,
        status: 'active',
        review: 'pending',
        pausedBy: null,
        dailyMinor: null,
        endDay: null,
        ...change,
      });
    };

    switch (action.kind) {
      case 'create_lead_form':
        make('lead_form', action.planKey, null, { marker: action.marker });
        break;
      case 'create_campaign': {
        const { planKey, marker, endDay, campaign } = action;
        budgets.set(planKey, campaign.dailyMinor);
        const dailyMinor = isOnGroup ? null : campaign.dailyMinor;
        make('campaign', planKey, null, { marker, endDay, dailyMinor, status: 'paused' });
        break;
      }
      case 'create_ad_group': {
        const { planKey, marker, endDay, parentKey } = action;
        const dailyMinor = isOnGroup ? (budgets.get(parentKey) ?? null) : null;
        make('ad_group', planKey, parentOf(parentKey).id, { marker, endDay, dailyMinor });
        break;
      }
      case 'create_ad':
        make('ad', action.planKey, parentOf(action.parentKey).id, { marker: action.marker });
        break;
      case 'create_keywords': {
        const [campaignKey = '', groupKey] = action.parentKey.split('/');
        const parent = parentOf(action.parentKey);
        for (const keyword of action.keywords) {
          make('keyword', planPath(campaignKey, groupKey, keyword), parent.id);
        }
        break;
      }
      case 'set_status': {
        const { objectId, planKey, status } = action;
        const object = objectId === null ? at('campaign', planKey ?? '') : byId(objectId);
        if (!object) throw new Error(`no campaign ${planKey}`);
        object.status = status;
        if (status === 'paused') object.pausedBy = 'plan';
        break;
      }
      case 'set_budget': {
        const campaign = byId(action.objectId);
        if (campaign.kind !== 'campaign') throw new Error(`a budget of a ${campaign.kind}`);
        for (const object of isOnGroup ? groupsOf(campaign) : [campaign]) {
          object.dailyMinor = action.toMinor;
        }
        break;
      }
      case 'set_end_day': {
        const campaign = byId(action.objectId);
        if (campaign.kind !== 'campaign') throw new Error(`an end day of a ${campaign.kind}`);
        for (const object of [campaign, ...groupsOf(campaign)]) object.endDay = action.toDay;
        break;
      }
      default:
        throw new Error(`the plan never gives ${action.kind}`);
    }
  }
  return after;
}
