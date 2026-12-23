/** Whether an advertising account shows enough results to bid on. Pure; TADCS11 counts the days and writes the row. */
import type { ResultPlatform } from './wire-shape.ts';

/** The `qualified` rows of the 30 days before the end of one day: how many there are, and how many of them were sent. */
export interface BiddingDay {
  sent: number;
  all: number;
}

export interface ShowsInput {
  platform: ResultPlatform;
  minSent: number;
  /** Percent. */
  minShare: number;
  /** The conversion row exists. */
  shown: boolean;
  /** The last 14 days, newest first. */
  days: readonly BiddingDay[];
}

const DAYS = 14;

/** `ready`: write the row; `removed`: take it away; `keep`: leave things as they are. Google alone can be `ready`. */
export function showsResults(input: ShowsInput): 'ready' | 'removed' | 'keep' {
  if (input.platform !== 'google') return input.shown ? 'removed' : 'keep';
  const enough = ({ sent, all }: BiddingDay): boolean =>
    sent > 0 && sent >= input.minSent && sent * 100 >= all * input.minShare;
  const [newest] = input.days;
  if (newest !== undefined && enough(newest)) return 'ready';
  const days = input.days.slice(0, DAYS);
  return input.shown && days.length === DAYS && !days.some(enough) ? 'removed' : 'keep';
}
