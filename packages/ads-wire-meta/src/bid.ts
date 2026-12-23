// What a click or a result may cost (Q41.723): the strategy stands on the campaign, the amount on
// its ad sets.
import { toMeta } from './money.ts';
import type { WireBid, WireContext, WireGoal } from './wire.ts';

export interface MetaBid {
  strategy: 'LOWEST_COST_WITHOUT_CAP' | 'LOWEST_COST_WITH_BID_CAP' | 'COST_CAP';
  /**
   * `bid_amount` in Meta's smallest unit; null where the strategy has none. It is the amount for
   * one click or one result and never times 1,000. Meta's pages contradict each other here: the
   * reference of the ad set calls it the most "for a result" and, with `IMPRESSIONS` as billing
   * event, "per 1,000 occurrences"; the guide on optimized cost per mille calls it the value of
   * the goal itself, in cents. We follow the guide; a live check decides (read 2026-12-22).
   */
  amount: number | null;
}

/** Throws on every combination that Meta cannot express. */
export function bidOf(
  ctx: WireContext,
  { strategy, targetMinor, maxClickMinor }: WireBid,
): MetaBid {
  const inUnit = (minor: number) => toMeta(minor, ctx.currency, ctx.currencyDigits);
  if (strategy === 'target_cost') {
    if (targetMinor === null) throw new TypeError('a target cost needs its amount');
    if (maxClickMinor !== null) throw new TypeError('Meta takes a target or a cap, not both');
    return { strategy: 'COST_CAP', amount: inUnit(targetMinor) };
  }
  if (strategy !== 'max_clicks' && strategy !== 'max_conversions') {
    throw new TypeError(`Meta has no bid strategy ${strategy}`);
  }
  if (targetMinor !== null) throw new TypeError(`${strategy} takes no target`);
  return maxClickMinor === null
    ? { strategy: 'LOWEST_COST_WITHOUT_CAP', amount: null }
    : { strategy: 'LOWEST_COST_WITH_BID_CAP', amount: inUnit(maxClickMinor) };
}

/** `bidOf` for something new: a cap for a click only where clicks are what Meta optimises for. */
export function bidForGoal(ctx: WireContext, goal: WireGoal, bid: WireBid): MetaBid {
  if (bid.maxClickMinor !== null && goal !== 'sales' && goal !== 'visits') {
    throw new TypeError(`the most for one click cannot be set for ${goal}`);
  }
  return bidOf(ctx, bid);
}
