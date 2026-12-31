// Creating an ad group (Q41.910): with its end day, its bid and exactly the targeting asked for,
// once per `requestId`. TikTok ignores without an error what does not fit, so nothing that is
// asked may be left out here: it is sent, or refused.
import { at, idAt, readAnswer, sameAsSent } from './answer.ts';
import { bidFields, bidOf } from './bid.ts';
import { runTimes } from './days.ts';
import { errorOf, missing } from './errors.ts';
import { checkMarked, checkName } from './names.ts';
import { operation } from './operation.ts';
import { checkId, refuse } from './refuse.ts';
import { type Body, post } from './request.ts';
import { requestId64 } from './request-id.ts';
import { differs, sameList, strangeField } from './same.ts';
import { PLACEMENTS, targetingFields, targetingOf } from './targeting.ts';
import type { CreateAdGroupInput, WireContext } from './wire.ts';

/** What TikTok works towards and bills for. For a website it sees clicks and loaded pages only. */
function goalFields({ goal, bid }: CreateAdGroupInput): Body {
  switch (goal) {
    case 'leads':
      return {
        promotion_type: 'LEAD_GENERATION',
        promotion_target_type: 'INSTANT_PAGE',
        optimization_goal: 'LEAD_GENERATION',
        billing_event: 'OCPM',
      };
    case 'visits':
    case 'sales':
      return bid.strategy === 'max_clicks'
        ? { promotion_type: 'WEBSITE', optimization_goal: 'CLICK', billing_event: 'CPC' }
        : {
            promotion_type: 'WEBSITE',
            optimization_goal: 'TRAFFIC_LANDING_PAGE_VIEW',
            billing_event: 'OCPM',
          };
    default:
      return refuse('not_supported', 'goal');
  }
}

/** Two members have no field: `marker` stands in the name, and `campaignKind` is always `feed`. */
function bodyOf(ctx: WireContext, input: CreateAdGroupInput): Body {
  const { campaignId, name, marker, status, campaignKind, dailyMinor, startDay, endDay } = input;
  if (status !== 'active' && status !== 'paused') refuse('not_supported', 'status');
  if (campaignKind !== 'feed') refuse('not_supported', 'campaignKind');
  // The budget is the campaign's; TikTok ignores one on the ad group.
  if (dailyMinor !== null) refuse('not_supported', 'dailyMinor');
  const run = runTimes(ctx, startDay, endDay);
  return {
    advertiser_id: checkId(ctx.accountId, 'accountId'),
    request_id: requestId64(input.requestId),
    // Without it TikTok starts the ad group at once.
    operation_status: status === 'active' ? 'ENABLE' : 'DISABLE',
    campaign_id: checkId(campaignId, 'campaignId'),
    adgroup_name: checkMarked(checkName(name, 'name'), marker),
    ...goalFields(input),
    ...bidFields(bidOf(input.goal, input.bid, ctx)),
    // The end stops the spending when nothing of ours works any more.
    schedule_type: 'SCHEDULE_START_END',
    schedule_start_time: run.start,
    schedule_end_time: run.end,
    placement_type: 'PLACEMENT_TYPE_NORMAL',
    placements: PLACEMENTS,
    ...targetingFields(targetingOf(ctx, input)),
  };
}

/** Returned with another value, the ad group is not the one asked for. */
const CHECKED = [
  'operation_status',
  'schedule_type',
  'schedule_end_time',
  'bid_type',
  // In the other mode TikTok would have ignored the ages, the gender and the targets.
  'targeting_optimization_mode',
];
const PRICES = ['bid_price', 'conversion_bid_price'];

function isAsAsked(sent: Body, data: unknown): boolean {
  const samePrice = (price: string) =>
    // TikTok writes 0 for an amount that is not set, as for `budget` in its example.
    sameAsSent(sent, data, [price]) ||
    (sent[price] === undefined && sameAsSent({ [price]: 0 }, data, [price]));
  return sameAsSent(sent, data, CHECKED) && PRICES.every(samePrice);
}

/** The first field that says where, to whom or for what the ads are shown, and says otherwise. */
function strangeIn(sent: Body, data: unknown, marker: string): string | undefined {
  const strange = strangeField(data, {
    sent,
    ids: ['advertiser_id', 'campaign_id'],
    values: [
      ...['promotion_type', 'promotion_target_type', 'optimization_goal', 'billing_event'],
      'suggestion_audience_enabled',
    ],
    name: 'adgroup_name',
    marker,
  });
  if (strange !== undefined) return strange;
  if (!sameList(sent, data, 'placements')) return 'placements';
  const spec = at(data, 'targeting_spec');
  if (spec === undefined) return undefined;
  // Stated, but as nothing: our places are not in it.
  if (typeof spec !== 'object' || spec === null || Array.isArray(spec)) return 'targeting_spec';
  // Only what was sent: TikTok adds its own defaults to the rest.
  const wanted = Object.entries(sent.targeting_spec as Body).filter(
    ([, value]) => value !== undefined,
  );
  return wanted.find(([key, value]) =>
    Array.isArray(value)
      ? !sameList({ [key]: value }, spec, key)
      : !sameAsSent({ [key]: value }, spec, [key]),
  )?.[0];
}

export const createAdGroup = operation<CreateAdGroupInput, { id: string }>({
  effect: 'change',
  build: (ctx, input) => post('/smart_plus/adgroup/create/', bodyOf(ctx, input)),
  parse(ctx, input, response) {
    const answer = readAnswer(response);
    if (!answer.ok) return answer;
    const id = idAt(answer.data, 'adgroup_id');
    if (id === undefined) return { ok: false, error: missing('adgroup_id') };
    const sent = bodyOf(ctx, input);
    if (!isAsAsked(sent, answer.data)) {
      const message = `TikTok made ad group ${id} with another status, end, bid or targeting mode than asked`;
      return { ok: false, error: errorOf('answer_differs', message) };
    }
    const strange = strangeIn(sent, answer.data, input.marker);
    if (strange !== undefined) return differs(`ad group ${id}`, strange);
    return { ok: true, value: { id } };
  },
});
