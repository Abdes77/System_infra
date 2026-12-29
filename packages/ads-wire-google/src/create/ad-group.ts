// A new ad group (Q41.614), all or nothing: never one without its limits. Ages and gender are sent;
// places, languages, the bid and the end stand on the campaign and are not sent again.
import {
  adGroupId,
  type CampaignLetter,
  checkNamed,
  letterOfKind,
  readCampaignId,
  resource,
} from '../ids.ts';
import { operation } from '../operation.ts';
import { type JsonObject, listAt, objectAt } from '../read.ts';
import { type Refusal, refusal } from '../refuse.ts';
import { mutate } from '../request.ts';
import type { CreateAdGroupInput, WireCampaignKind, WireContext, WireOperations } from '../wire.ts';
import {
  accepted,
  ageExclusions,
  checkTargeting,
  genderExclusions,
  targetsRefusal,
} from './criteria.ts';
import { checkBelow, failureIn, madeIn } from './links.ts';

/** A number for the ad group, which does not exist yet; its limits name it by this. */
const NEW_AD_GROUP = '-1';

/** Google's word for the state a new ad group or ad begins in. */
export function newStatus(status: 'active' | 'paused'): 'ENABLED' | 'PAUSED' {
  if (status === 'active') return 'ENABLED';
  if (status === 'paused') return 'PAUSED';
  throw new TypeError('status is neither active nor paused');
}

/** Google's number of the campaign and its letter. Throws when the campaign is of another kind. */
export function campaignOfKind(
  id: string,
  kind: WireCampaignKind,
): { campaign: string; letter: CampaignLetter } {
  const { campaign, letter } = readCampaignId(id);
  if (letter !== (letterOfKind(kind) ?? 'O')) {
    throw new TypeError('campaignKind is not the kind of the campaign');
  }
  return { campaign, letter };
}

/** The kinds that have no ad group or ad of their own; null for search and Demand Gen. */
export function kindRefusal(kind: WireCampaignKind): Refusal | null {
  const letter = letterOfKind(kind);
  if (letter === null) {
    return refusal(
      'kind_not_supported',
      'campaignKind',
      'Google Ads has no campaign of this kind.',
    );
  }
  if (letter !== 'P') return null;
  return refusal(
    'asset_group_needs_ad',
    'campaignKind',
    'In Performance Max the group and its ad are created together.',
  );
}

function check(_ctx: WireContext, input: CreateAdGroupInput): void {
  checkNamed(input.name, input.marker);
  campaignOfKind(input.campaignId, input.campaignKind);
  newStatus(input.status);
  if (input.dailyMinor !== null) {
    throw new TypeError('dailyMinor is set, but the budget is on the campaign');
  }
  checkTargeting(input.targeting);
}

function refuse(_ctx: WireContext, input: CreateAdGroupInput): Refusal | null {
  const { campaignKind, targeting } = input;
  const refused = kindRefusal(campaignKind) ?? targetsRefusal(targeting);
  if (refused !== null) return refused;
  const ages = ageExclusions(targeting.ageMin, targeting.ageMax);
  return 'code' in ages ? ages : null;
}

/** Whom the ad group does not reach. No `status` stands on an exclusion (C8). */
function exclusions({ ageMin, ageMax, gender }: CreateAdGroupInput['targeting']): JsonObject[] {
  return [
    ...accepted(ageExclusions(ageMin, ageMax)).map((type) => ({ ageRange: { type } })),
    ...genderExclusions(gender).map((type) => ({ gender: { type } })),
  ].map((limit) => ({ negative: true, ...limit }));
}

function operationsOf(ctx: WireContext, input: CreateAdGroupInput): JsonObject[] {
  const { campaign, letter } = campaignOfKind(input.campaignId, input.campaignKind);
  const adGroup = resource(ctx, 'adGroups', NEW_AD_GROUP);
  const create = {
    resourceName: adGroup,
    campaign: resource(ctx, 'campaigns', campaign),
    name: input.name,
    status: newStatus(input.status),
  };
  const kind =
    letter === 'S'
      ? { type: 'SEARCH_STANDARD' }
      : // On by itself, and then Google goes beyond the ages and the gender (OP18).
        { optimizedTargetingEnabled: false };
  return [
    { adGroupOperation: { create: { ...create, ...kind } } },
    ...exclusions(input.targeting).map((limit) => ({
      adGroupCriterionOperation: { create: { adGroup, ...limit } },
    })),
  ];
}

export const createAdGroup: WireOperations['createAdGroup'] = operation({
  effect: 'change',
  check,
  refuse,
  build: (ctx, input) => mutate(ctx, operationsOf(ctx, input)),
  read(ctx, input, json) {
    // An ad group whose exclusions are not in the answer may reach anybody.
    const operations = operationsOf(ctx, input);
    const error = failureIn(ctx, operations, json);
    if (error !== null) return { ok: false, error };
    // One answer for each operation, in the same order: the ad group is the first.
    const responses = listAt(json, 'mutateOperationResponses') as JsonObject[];
    const [first, ...limits] = responses.slice(0, operations.length);
    const id = adGroupId(madeIn(ctx, objectAt(first ?? {}, 'adGroupResult'), 'adGroups'));
    checkBelow(ctx, limits, 'adGroupCriterionResult', 'adGroupCriteria', id);
    return { ok: true, value: { id } };
  },
});
