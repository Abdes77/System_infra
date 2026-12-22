// A campaign (Q41.716): always paused, with the daily budget and the bid strategy.
import { bidForGoal } from './bid.ts';
import { checkKind, checkName, parseCreated, runOf } from './create.ts';
import { toMeta } from './money.ts';
import { actPath, postRequest } from './request.ts';
import { categoriesOf } from './targeting.ts';
import type { WireGoal, WireOperations } from './wire.ts';

/** Meta's own objective for sales needs a dataset and an event, which the input does not have. */
const OBJECTIVES: ReadonlyMap<WireGoal, string> = new Map([
  ['leads', 'OUTCOME_LEADS'],
  ['calls', 'OUTCOME_LEADS'],
  ['sales', 'OUTCOME_TRAFFIC'],
  ['visits', 'OUTCOME_TRAFFIC'],
]);

export const createCampaign: WireOperations['createCampaign'] = {
  effect: 'change',
  build: (ctx, input) => {
    checkName(input.name, input.marker);
    checkKind(input.kind);
    const objective = OBJECTIVES.get(input.goal);
    if (!objective) throw new TypeError(`Meta has no objective for ${input.goal}`);
    if (input.dailyMinor === null) throw new TypeError('the budget stands on the campaign');
    if (input.negativeKeywords.length > 0) throw new TypeError('Meta has no negative keywords');
    if (input.localServices) throw new TypeError('Meta has no local services');
    // A campaign has no field for its days. They are checked, because its ad sets need them.
    runOf(ctx, input);
    const { names, countries } = categoriesOf(ctx, input.targeting, input.categories);
    return postRequest(
      `${actPath(ctx.accountId)}/campaigns`,
      {},
      {
        name: input.name,
        // Never by the input: a campaign must not start by itself.
        status: 'PAUSED',
        buying_type: 'AUCTION',
        // Else Meta may move budget between ad sets.
        is_adset_budget_sharing_enabled: 0,
        objective,
        daily_budget: toMeta(input.dailyMinor, ctx.currency, ctx.currencyDigits),
        // Always sent: Meta's default is the strategy with a cap.
        bid_strategy: bidForGoal(ctx, input.goal, input.bid).strategy,
        special_ad_categories: names.length === 0 ? ['NONE'] : names,
        ...(names.length === 0 ? {} : { special_ad_category_country: countries }),
      },
      { repeatKey: input.requestId },
    );
  },
  parse: parseCreated,
};
