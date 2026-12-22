// An ad set (Q41.718): people, places, days and the amount of the bid. Its budget is the campaign's.
import { bidForGoal } from './bid.ts';
import { checkKind, checkName, parseCreated, runOf } from './create.ts';
import { actPath, digits, postRequest } from './request.ts';
import { categoriesOf, targetingOf } from './targeting.ts';
import type { CreateAdGroupInput, WireContext, WireGoal, WireOperations } from './wire.ts';

const MAX_NAME = 400;

const STATUS: ReadonlyMap<CreateAdGroupInput['status'], string> = new Map([
  ['active', 'ACTIVE'],
  ['paused', 'PAUSED'],
]);

const WEBSITE = { destination_type: 'WEBSITE', optimization_goal: 'LINK_CLICKS' };

/** What Meta optimises for. Leads and calls belong to the Page, so they throw without it. */
function goalOf(ctx: WireContext, goal: WireGoal): object {
  if (goal === 'sales' || goal === 'visits') return WEBSITE;
  if (goal !== 'leads' && goal !== 'calls') throw new TypeError(`Meta has no goal ${goal}`);
  if (ctx.identityId === null) throw new TypeError(`${goal} need the Page`);
  return {
    ...(goal === 'leads'
      ? { destination_type: 'ON_AD', optimization_goal: 'LEAD_GENERATION' }
      : { destination_type: 'PHONE_CALL', optimization_goal: 'QUALITY_CALL' }),
    promoted_object: { page_id: digits(ctx.identityId) },
  };
}

/**
 * In the European Union Meta wants a payor and a beneficiary. They are not sent: the defaults of
 * the account fill them in, and without those Meta refuses the ad set (100/3858079, 100/3858081).
 */
export const createAdGroup: WireOperations['createAdGroup'] = {
  effect: 'change',
  build: (ctx, input) => {
    checkName(input.name, input.marker);
    if (input.name.length > MAX_NAME) {
      throw new TypeError(`the name of an ad set has at most ${MAX_NAME} characters`);
    }
    checkKind(input.campaignKind);
    const status = STATUS.get(input.status);
    if (!status) throw new TypeError(`an ad set cannot start as ${input.status}`);
    if (input.dailyMinor !== null) throw new TypeError('the budget stands on the campaign');
    const { amount } = bidForGoal(ctx, input.goal, input.bid);
    // The categories themselves stand on the campaign; here only what they forbid.
    categoriesOf(ctx, input.targeting, input.categories);
    return postRequest(
      `${actPath(ctx.accountId)}/adsets`,
      {},
      {
        name: input.name,
        campaign_id: digits(input.campaignId),
        status,
        billing_event: 'IMPRESSIONS',
        ...goalOf(ctx, input.goal),
        ...runOf(ctx, input),
        ...(amount === null ? {} : { bid_amount: amount }),
        targeting: targetingOf(input.targeting),
      },
      { repeatKey: input.requestId },
    );
  },
  parse: parseCreated,
};
