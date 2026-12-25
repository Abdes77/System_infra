// The bid of a campaign (Q41.613), for a new campaign and for a change.
import type { CampaignLetter } from '../ids.ts';
import { toMicros } from '../money.ts';
import type { JsonObject } from '../read.ts';
import { type Refusal, refusal } from '../refuse.ts';
import type { WireBid } from '../wire.ts';

export interface Bid {
  /** The strategy with its amount. Without an amount it is an empty object. */
  fields: JsonObject;
  /** For a change: the field inside the strategy, also when it has no value (C3). */
  mask: string[];
}

const refused = (field: 'strategy' | 'targetMinor' | 'maxClickMinor'): Refusal =>
  refusal(
    'bid_not_supported',
    `bid.${field}`,
    'This bid is not supported for this kind of campaign.',
  );

/** An amount of 0 is no limit to Google, and must never stand for one. */
function checkAmount(amount: number | null, what: string): void {
  if (amount !== null && (!Number.isSafeInteger(amount) || amount < 1)) {
    throw new TypeError(`${what} is not a whole amount above 0`);
  }
}

/** Throws for a bid that breaks the contract, whatever the kind of the campaign. */
export function checkBid({ strategy, targetMinor, maxClickMinor }: WireBid): void {
  if (!['max_clicks', 'max_conversions', 'target_cost'].includes(strategy)) {
    throw new TypeError('bid.strategy is not known');
  }
  checkAmount(targetMinor, 'bid.targetMinor');
  checkAmount(maxClickMinor, 'bid.maxClickMinor');
  if (strategy === 'target_cost' && targetMinor === null) {
    throw new TypeError('bid.targetMinor is missing');
  }
}

function bid(strategy: string, field: string, minor: number | null, digits: number): Bid {
  return {
    fields: { [strategy]: minor === null ? {} : { [field]: toMicros(minor, digits) } },
    mask: [`${strategy}.${field}`],
  };
}

/** An amount the strategy has no use for is refused and never dropped: it is a limit to its owner. */
export function bidOf(letter: CampaignLetter, input: WireBid, digits: number): Bid | Refusal {
  checkBid(input);
  const { strategy, targetMinor, maxClickMinor } = input;
  if (letter === 'O' || (letter === 'P' && strategy === 'max_clicks')) return refused('strategy');
  if (strategy !== 'max_clicks' && maxClickMinor !== null) return refused('maxClickMinor');
  if (strategy !== 'target_cost' && targetMinor !== null) return refused('targetMinor');
  if (strategy === 'max_clicks') {
    return bid('targetSpend', 'cpcBidCeilingMicros', maxClickMinor, digits);
  }
  // Demand Gen takes a target cost only here, and the other kinds only below.
  if (strategy === 'target_cost' && letter === 'D') {
    return bid('targetCpa', 'targetCpaMicros', targetMinor, digits);
  }
  return bid('maximizeConversions', 'targetCpaMicros', targetMinor, digits);
}
