// Q41.1592: the wire's `setBid` does not know the goal and guesses it from the strategy. So only a bid
// leaves that writes the same three fields as `createAdGroup` wrote with that goal.
import type { WireBid, WireGoal } from '@erp/ads-wire-linkedin';

const REFUSED = { refused: 'bid_not_for_goal' } as const;

const GOALS: ReadonlySet<string> = new Set<WireGoal>(['leads', 'visits', 'calls', 'sales']);

const isAmount = (minor: number | null) => Number.isSafeInteger(minor) && Number(minor) > 0;

/** The bid that is given to `setBid`. `goal` null: a person's campaign, whose goal we do not know. */
export function bidToSend(
  goal: WireGoal | null,
  bid: WireBid,
): WireBid | { refused: 'bid_not_for_goal' } {
  const { strategy, targetMinor, maxClickMinor } = bid;
  if (maxClickMinor !== null) {
    // A limit for one click is written the same way for every goal.
    const sent = strategy === 'max_clicks' && targetMinor === null && isAmount(maxClickMinor);
    return sent ? bid : REFUSED;
  }
  if (goal === null || !GOALS.has(goal)) return REFUSED;
  const leads = goal === 'leads';
  switch (strategy) {
    case 'max_clicks':
    case 'max_conversions':
      if (targetMinor !== null) return REFUSED;
      // Without a limit the create wrote the fields of the goal, whichever of the two was asked.
      return { ...bid, strategy: leads ? 'max_conversions' : 'max_clicks' };
    case 'target_cost':
      return leads && isAmount(targetMinor) ? bid : REFUSED;
    default:
      return REFUSED;
  }
}
