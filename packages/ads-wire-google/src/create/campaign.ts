// A new campaign (Q41.613): its budget, the campaign and whom it reaches in one request, all or
// nothing. It is always paused and always has an end.
import {
  type CampaignLetter,
  campaignId,
  checkNamed,
  lastId,
  letterOfKind,
  resource,
} from '../ids.ts';
import { toMicros } from '../money.ts';
import { operation } from '../operation.ts';
import { type JsonObject, listAt, objectAt, textAt, Unreadable } from '../read.ts';
import { type Refusal, refusal } from '../refuse.ts';
import { mutate } from '../request.ts';
import { dayEnd, dayStart, daysBetween } from '../time.ts';
import type { CreateCampaignInput, WireContext, WireOperations } from '../wire.ts';
import { bidOf, checkBid } from './bid.ts';
import {
  accepted,
  campaignCriteria,
  checkTargeting,
  negativeKeywordsRefusal,
  targetingRefusal,
} from './criteria.ts';
import { IN_THE_PLACES, kindFields, NOT_POLITICAL } from './settings.ts';

// Numbers for objects that do not exist yet; the rest of the request names them by these.
const NEW_BUDGET = '-1';
const NEW_CAMPAIGN = '-2';

/** The day's amount in millionths. */
function dailyMicros(ctx: WireContext, dailyMinor: number | null): string {
  if (dailyMinor === null || !Number.isSafeInteger(dailyMinor) || dailyMinor < 1) {
    throw new TypeError('dailyMinor is not a whole amount above 0');
  }
  return toMicros(dailyMinor, ctx.currencyDigits);
}

function check(ctx: WireContext, input: CreateCampaignInput): void {
  checkNamed(input.name, input.marker);
  dailyMicros(ctx, input.dailyMinor);
  if (daysBetween(input.startDay, input.endDay) < 0) {
    throw new TypeError('startDay is after endDay');
  }
  checkBid(input.bid);
  checkTargeting(input.targeting);
}

/** The first thing that is not possible or not safe. `field` is the member of the input. */
function refuse(ctx: WireContext, input: CreateCampaignInput): Refusal | null {
  const letter = letterOfKind(input.kind);
  if (letter === null) {
    return refusal('kind_not_supported', 'kind', 'Google Ads has no campaign of this kind.');
  }
  if (input.localServices) {
    return refusal(
      'local_services_not_supported',
      'localServices',
      'Local Services is paid per lead and is not used.',
    );
  }
  if (input.categories.includes('political')) {
    return refusal(
      'political_not_supported',
      'categories',
      'Political advertising is not created.',
    );
  }
  const targeting = targetingRefusal(letter, input.targeting);
  if (targeting !== null) return targeting;
  const bid = bidOf(letter, input.bid, ctx.currencyDigits);
  if ('code' in bid) return bid;
  return negativeKeywordsRefusal(letter, input.negativeKeywords);
}

function budgetOf(ctx: WireContext, { name, dailyMinor }: CreateCampaignInput): JsonObject {
  return {
    resourceName: resource(ctx, 'campaignBudgets', NEW_BUDGET),
    name,
    amountMicros: dailyMicros(ctx, dailyMinor),
    period: 'DAILY',
    deliveryMethod: 'STANDARD',
    // Google shares a budget unless told otherwise.
    explicitlyShared: false,
  };
}

function campaignOf(
  ctx: WireContext,
  letter: CampaignLetter,
  input: CreateCampaignInput,
): JsonObject {
  return {
    resourceName: resource(ctx, 'campaigns', NEW_CAMPAIGN),
    name: input.name,
    // Google starts a campaign at once unless told otherwise.
    status: 'PAUSED',
    campaignBudget: resource(ctx, 'campaignBudgets', NEW_BUDGET),
    startDateTime: dayStart(input.startDay),
    endDateTime: dayEnd(input.endDay),
    containsEuPoliticalAdvertising: NOT_POLITICAL,
    geoTargetTypeSetting: IN_THE_PLACES,
    ...accepted(bidOf(letter, input.bid, ctx.currencyDigits)).fields,
    ...kindFields(letter),
  };
}

/** The number in the resource name of a made object, which must be one of this account. */
function madeId(ctx: WireContext, response: unknown, result: string, collection: string): string {
  const name = textAt(objectAt(response as JsonObject, result), 'resourceName');
  const id = lastId(name);
  if (!/^\d+$/.test(id) || name !== resource(ctx, collection, id)) {
    throw new Unreadable(`${result} does not name an object of this account`);
  }
  return id;
}

export const createCampaign: WireOperations['createCampaign'] = operation({
  effect: 'change',
  check,
  refuse,
  build(ctx, input) {
    const letter = letterOfKind(input.kind) as CampaignLetter;
    const campaign = resource(ctx, 'campaigns', NEW_CAMPAIGN);
    const criteria = campaignCriteria(letter, input.targeting, input.negativeKeywords);
    return mutate(ctx, [
      { campaignBudgetOperation: { create: budgetOf(ctx, input) } },
      { campaignOperation: { create: campaignOf(ctx, letter, input) } },
      ...criteria.map((criterion) => ({
        campaignCriterionOperation: { create: { campaign, ...criterion } },
      })),
    ]);
  },
  read(ctx, input, json) {
    // One answer for each operation, in the same order.
    const [budget, campaign] = listAt(json, 'mutateOperationResponses');
    const id = campaignId({
      campaign: madeId(ctx, campaign, 'campaignResult', 'campaigns'),
      budget: madeId(ctx, budget, 'campaignBudgetResult', 'campaignBudgets'),
      letter: letterOfKind(input.kind) as CampaignLetter,
    });
    return { ok: true, value: { id } };
  },
});
