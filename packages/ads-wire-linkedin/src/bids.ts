// The table of bids of Q41.1017. The three fields always go together: an old `unitCost` beside a new
// `optimizationTargetType` "can lead to unexpected expenses" (LinkedIn's page of campaigns).
import { money, moneyAboveZero } from './amounts.ts';
import type { WireBid, WireContext } from './wire.ts';

interface BidFields {
  optimizationTargetType:
    | 'NONE'
    | 'MAX_CLICK'
    | 'MAX_LEAD'
    | 'TARGET_COST_PER_CLICK'
    | 'CAP_COST_AND_MAXIMIZE_LEADS';
  costType: 'CPC' | 'CPM';
  unitCost: { amount: string; currencyCode: string };
}

/**
 * The bid for the column of the table: the goal `leads`, or any other goal. A limit or a target that
 * LinkedIn would not honour with the strategy is a `TypeError`, never left out.
 */
export function bidFields(ctx: WireContext, bid: WireBid, column: 'leads' | 'other'): BidFields {
  const { strategy, targetMinor, maxClickMinor } = bid;
  const leads = column === 'leads';
  if (strategy !== 'max_clicks' && maxClickMinor !== null) {
    throw new TypeError('Only the strategy max_clicks takes a limit for one click');
  }
  if (strategy !== 'target_cost' && targetMinor !== null) {
    throw new TypeError('Only the strategy target_cost takes a target');
  }
  switch (strategy) {
    case 'max_clicks':
    case 'max_conversions':
      return maxClickMinor === null
        ? {
            optimizationTargetType: leads ? 'MAX_LEAD' : 'MAX_CLICK',
            costType: 'CPM',
            unitCost: money(ctx, 0),
          }
        : {
            optimizationTargetType: 'NONE',
            costType: 'CPC',
            unitCost: moneyAboveZero(ctx, maxClickMinor),
          };
    case 'target_cost':
      return {
        optimizationTargetType: leads ? 'CAP_COST_AND_MAXIMIZE_LEADS' : 'TARGET_COST_PER_CLICK',
        costType: leads ? 'CPM' : 'CPC',
        unitCost: moneyAboveZero(ctx, targetMinor),
      };
    default:
      throw new TypeError('The strategy of the bid is not known');
  }
}
