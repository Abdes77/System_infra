// Creating a campaign (Q41.910): stopped, with a fixed daily budget, once per `requestId`.
import { idAt, readAnswer, sameAsSent } from './answer.ts';
import { amountOf, bidOf } from './bid.ts';
import { runTimes } from './days.ts';
import { errorOf, missing } from './errors.ts';
import { checkMarked, checkName } from './names.ts';
import { operation } from './operation.ts';
import { checkId, refuse } from './refuse.ts';
import { type Body, post } from './request.ts';
import { requestId64 } from './request-id.ts';
import { differs, sameList, strangeField } from './same.ts';
import { targetingOf } from './targeting.ts';
import type { CreateCampaignInput, WireContext, WireGoal } from './wire.ts';

/** `calls` is not here: this kind of campaign has no such goal. */
const GOALS: Readonly<Partial<Record<WireGoal, Body>>> = {
  leads: { objective_type: 'LEAD_GENERATION' },
  visits: { objective_type: 'WEB_CONVERSIONS', sales_destination: 'WEBSITE' },
  sales: { objective_type: 'WEB_CONVERSIONS', sales_destination: 'WEBSITE' },
};

/** What decides over money: returned with another value, the campaign is not the one asked for. */
const MONEY = [
  'operation_status',
  'budget',
  'budget_mode',
  'budget_optimize_on',
  'budget_auto_adjust_strategy',
  // Never sent. TikTok returns them only for a budget that raises itself, so they tell it also
  // where the answer leaves the strategy out, as the example of the page does.
  'current_budget',
  'scale_budget_setting',
];

/**
 * The body TikTok gets. Start, end, bid and targeting are not in it: TikTok has them on the ad
 * group. They are checked all the same, so that no campaign is made whose ad group must fail.
 */
function bodyOf(ctx: WireContext, input: CreateCampaignInput): Body {
  const { name, marker, kind, goal, status, dailyMinor, negativeKeywords, localServices } = input;
  if (status !== 'paused') refuse('not_supported', 'status');
  if (kind !== 'feed') refuse('not_supported', 'kind');
  const objective = Object.hasOwn(GOALS, goal) ? GOALS[goal] : undefined;
  if (objective === undefined) refuse('not_supported', 'goal');
  if (dailyMinor === null) refuse('not_supported', 'dailyMinor');
  if (negativeKeywords.length > 0) refuse('not_supported', 'negativeKeywords');
  if (localServices !== false) refuse('not_supported', 'localServices');
  const budget = amountOf(dailyMinor, ctx, 'dailyMinor');
  const { industries } = targetingOf(ctx, input);
  const bid = bidOf(goal, input.bid, ctx);
  // "The bid price also needs to be lower than the budget" (doc 1745292444424193).
  if (bid.on !== 'none' && bid.amount >= budget) refuse('bid_not_supported', 'bid');
  runTimes(ctx, input.startDay, input.endDay);
  return {
    advertiser_id: checkId(ctx.accountId, 'accountId'),
    request_id: requestId64(input.requestId),
    // Without it TikTok starts the campaign at once.
    operation_status: 'DISABLE',
    ...objective,
    campaign_name: checkMarked(checkName(name, 'name'), marker),
    budget_optimize_on: true,
    budget_mode: 'BUDGET_MODE_DYNAMIC_DAILY_BUDGET',
    budget,
    // The other strategies raise the budget by themselves.
    budget_auto_adjust_strategy: 'UNSET',
    special_industries: industries.length > 0 ? industries : undefined,
  };
}

export const createCampaign = operation<CreateCampaignInput, { id: string }>({
  effect: 'change',
  build: (ctx, input) => post('/smart_plus/campaign/create/', bodyOf(ctx, input)),
  parse(ctx, input, response) {
    const answer = readAnswer(response);
    if (!answer.ok) return answer;
    const id = idAt(answer.data, 'campaign_id');
    if (id === undefined) return { ok: false, error: missing('campaign_id') };
    const sent = bodyOf(ctx, input);
    if (!sameAsSent(sent, answer.data, MONEY)) {
      const message = `TikTok made campaign ${id} with another status or budget than asked`;
      return { ok: false, error: errorOf('answer_differs', message) };
    }
    const strange = strangeField(answer.data, {
      sent,
      ids: ['advertiser_id'],
      values: ['objective_type', 'sales_destination'],
      name: 'campaign_name',
      marker: input.marker,
    });
    if (strange !== undefined) return differs(`campaign ${id}`, strange);
    // Without its category an ad for a home, a job or a loan breaks the law on whom it may leave out.
    if (!sameList(sent, answer.data, 'special_industries')) {
      return differs(`campaign ${id}`, 'special_industries');
    }
    return { ok: true, value: { id } };
  },
});
