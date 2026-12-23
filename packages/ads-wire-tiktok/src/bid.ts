// The way of bidding (Q41.910): what of the contract's three strategies TikTok can do.
import { toAmount } from './amount.ts';
import { refuse } from './refuse.ts';
import type { Body } from './request.ts';
import type { WireBid, WireContext, WireGoal } from './wire.ts';

/** `none`: TikTok bids by itself. `click`: the cost of a click. `result`: the cost of a result. */
export type Bid = { on: 'none' } | { on: 'click' | 'result'; amount: number };

/** Nothing of `bid` is left out: an amount its strategy has no use for is refused. */
export function bidOf(goal: WireGoal, bid: WireBid, ctx: WireContext): Bid {
  const { strategy, targetMinor, maxClickMinor } = bid;
  if (strategy !== 'target_cost' && targetMinor !== null)
    refuse('bid_not_supported', 'targetMinor');
  if (strategy !== 'max_clicks' && maxClickMinor !== null) {
    refuse('bid_not_supported', 'maxClickMinor');
  }
  switch (strategy) {
    case 'max_conversions':
      return { on: 'none' };
    case 'max_clicks':
      // A lead campaign works towards leads only.
      if (goal === 'leads') refuse('bid_not_supported', 'strategy');
      if (maxClickMinor === null) return { on: 'none' };
      return { on: 'click', amount: amountOf(maxClickMinor, ctx, 'maxClickMinor') };
    case 'target_cost':
      if (targetMinor === null) refuse('bid_not_supported', 'targetMinor');
      return { on: 'result', amount: amountOf(targetMinor, ctx, 'targetMinor') };
    default:
      return refuse('bid_not_supported', 'strategy');
  }
}

/** The fields of an ad group for its bid. */
export function bidFields(bid: Bid): Body {
  if (bid.on === 'none') return { bid_type: 'BID_TYPE_NO_BID' };
  const price = bid.on === 'click' ? 'bid_price' : 'conversion_bid_price';
  return { bid_type: 'BID_TYPE_CUSTOM', [price]: bid.amount };
}

/** `minor` as TikTok's number. 0 is refused: it is no budget and no bid. */
export function amountOf(minor: number, ctx: WireContext, field: string): number {
  if (minor === 0) refuse('amount_zero', field);
  return toAmount(minor, ctx, field);
}
