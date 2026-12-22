// Q41.1016 and Q41.1017: the two requests that decide what a customer's money can do. A campaign
// group is always a draft, and an ad group always has a daily budget, an end and a political
// statement. What LinkedIn cannot do exactly as asked is a `TypeError`.
import { moneyAboveZero } from './amounts.ts';
import { bidFields } from './bids.ts';
import { addDays, dayStart } from './days.ts';
import { createdId, parsing } from './errors.ts';
import { bareId, urn } from './ids.ts';
import { fitName } from './names.ts';
import { restRequest } from './request.ts';
import { value } from './restli.ts';
import { localeOf, targetingCriteria } from './targeting.ts';
import type {
  CreateAdGroupInput,
  WireCampaignKind,
  WireContext,
  WireGoal,
  WireOperations,
  WireRequest,
} from './wire.ts';

/** Epoch milliseconds: from the later of `startDay` and now up to the end of `endDay`, in UTC. */
export function runSchedule(
  ctx: WireContext,
  { startDay, endDay }: { startDay: string; endDay: string },
): { start: number; end: number } {
  const now = Date.parse(ctx.now);
  // Without the Z the instant would depend on the zone of the server.
  if (Number.isNaN(now) || !ctx.now.endsWith('Z')) {
    throw new TypeError('The instant of the context is not ISO text in UTC');
  }
  const start = Math.max(dayStart(startDay), now);
  // LinkedIn's end is exclusive, so the last day runs in full.
  const end = dayStart(addDays(endDay, 1));
  if (end <= start) throw new TypeError('The last day is over before the start');
  return { start, end };
}

export function onlyFeed(kind: WireCampaignKind): void {
  if (kind !== 'feed') throw new TypeError('LinkedIn takes only campaigns of the kind feed');
}

function createRequest(ctx: WireContext, collection: string, fields: object): WireRequest {
  return restRequest({
    method: 'POST',
    path: ['adAccounts', value(bareId('sponsoredAccount', ctx.accountId)), collection],
    body: { account: urn('sponsoredAccount', ctx.accountId), ...fields },
  });
}

export const createCampaign: WireOperations['createCampaign'] = {
  effect: 'change',
  build: (ctx, input) => {
    onlyFeed(input.kind);
    if (input.status !== 'paused') throw new TypeError('A campaign is created paused');
    if (input.dailyMinor !== null) {
      throw new TypeError('The daily budget stands on the ad group, not on the campaign');
    }
    if (input.localServices) throw new TypeError('LinkedIn has no local services');
    return createRequest(ctx, 'adCampaignGroups', {
      name: fitName(input.name, input.marker),
      // LinkedIn takes an end here only together with a total budget.
      runSchedule: { start: runSchedule(ctx, input).start },
      status: 'DRAFT',
    });
  },
  parse: parsing([201], (_ctx, _input, response) => createdId(response, 'sponsoredCampaignGroup')),
};

function objectiveOf(goal: WireGoal): 'LEAD_GENERATION' | 'WEBSITE_VISIT' {
  switch (goal) {
    case 'leads':
      return 'LEAD_GENERATION';
    case 'visits':
    case 'calls':
    case 'sales':
      return 'WEBSITE_VISIT';
    default:
      throw new TypeError('The goal is not known');
  }
}

/** A draft campaign group takes only drafts; a draft cannot spend and is read back as `paused`. */
function statusWord(status: CreateAdGroupInput['status']): 'ACTIVE' | 'DRAFT' {
  switch (status) {
    case 'active':
      return 'ACTIVE';
    case 'paused':
      return 'DRAFT';
    default:
      throw new TypeError('An ad group is created active or paused');
  }
}

export const createAdGroup: WireOperations['createAdGroup'] = {
  effect: 'change',
  build: (ctx, input) => {
    const { categories, goal, targeting } = input;
    onlyFeed(input.campaignKind);
    if (ctx.identityId === null) throw new TypeError('An ad group needs the page it speaks for');
    return createRequest(ctx, 'adCampaigns', {
      campaignGroup: urn('sponsoredCampaignGroup', input.campaignId),
      associatedEntity: urn('organization', ctx.identityId),
      type: 'SPONSORED_UPDATES',
      format: 'STANDARD_UPDATE',
      name: fitName(input.name, input.marker),
      locale: localeOf(targeting.languages[0]),
      status: statusWord(input.status),
      objectiveType: objectiveOf(goal),
      dailyBudget: moneyAboveZero(ctx, input.dailyMinor),
      runSchedule: runSchedule(ctx, input),
      // Each of these would show the ads to other people, or in other places, than the plan says.
      offsiteDeliveryEnabled: false,
      audienceExpansionEnabled: false,
      connectedTelevisionOnly: false,
      creativeSelection: 'OPTIMIZED',
      politicalIntent: categories.includes('political') ? 'POLITICAL' : 'NOT_POLITICAL',
      ...bidFields(ctx, input.bid, goal === 'leads' ? 'leads' : 'other'),
      targetingCriteria: targetingCriteria(targeting, categories),
    });
  },
  parse: parsing([201], (_ctx, _input, response) => createdId(response, 'sponsoredCampaign')),
};
