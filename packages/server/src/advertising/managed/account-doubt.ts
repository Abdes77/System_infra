// What a search for an account means whose making got no readable answer (Q41.1224). A second account
// wastes a slot that cannot be given back, so another attempt needs complete reads over a whole day that
// all found nothing. `completeReads` and `lastCompleteAt` are of reads that reached the end of the list:
// one that broke off counts for nothing. Pure.
import { allowedMs, DAY_MS } from './look-times.ts';

export interface FoundAccount {
  accountId: string;
  name: string;
  currency: string;
  hasRoute: boolean;
}

export type SearchVerdict =
  | { kind: 'ours'; accountId: string; others: string[] }
  | { kind: 'other_currency'; accountId: string }
  | { kind: 'again' }
  | { kind: 'too_many_attempts' }
  | { kind: 'wait' }
  | { kind: 'ask_staff' };

const MIN_READS = 3;
const MAX_ATTEMPTS = 3;

/** The one with a route first, then the lowest id as a number of any length. */
function order(a: FoundAccount, b: FoundAccount): number {
  if (a.hasRoute !== b.hasRoute) return a.hasRoute ? -1 : 1;
  const difference = BigInt(a.accountId) - BigInt(b.accountId);
  return difference < 0n ? -1 : difference > 0n ? 1 : 0;
}

/** Our accounts among the hits, each once: a list of several pages may repeat one. */
function withMarker(hits: readonly FoundAccount[], marker: string): FoundAccount[] {
  const byId = new Map<string, FoundAccount>();
  for (const hit of hits) {
    if (!hit.name.endsWith(` [${marker}]`)) continue;
    const known = byId.get(hit.accountId);
    byId.set(hit.accountId, { ...hit, hasRoute: hit.hasRoute || known?.hasRoute === true });
  }
  return [...byId.values()].sort(order);
}

export function judgeSearch(input: {
  hits: readonly FoundAccount[];
  marker: string;
  currency: string;
  completeReads: number;
  lastCompleteAt: string | null;
  sentAt: string;
  now: string;
  pausedSeconds: number;
  attempt: number;
}): SearchVerdict {
  const { marker, sentAt, pausedSeconds } = input;
  // Without a marker nothing would ever be found, and every search would end in another account.
  if (marker === '') throw new RangeError('a search needs the marker');

  const found = withMarker(input.hits, marker);
  const ours = found.find((hit) => hit.currency === input.currency);
  if (ours) {
    const others = found.filter((hit) => hit !== ours).map((hit) => hit.accountId);
    return { kind: 'ours', accountId: ours.accountId, others };
  }
  const [other] = found;
  if (other) return { kind: 'other_currency', accountId: other.accountId };

  const dayAfter = (at: string) => allowedMs({ sentAt, at, pausedSeconds }) >= DAY_MS;
  if (
    input.completeReads >= MIN_READS &&
    input.lastCompleteAt !== null &&
    dayAfter(input.lastCompleteAt)
  ) {
    return { kind: input.attempt >= MAX_ATTEMPTS ? 'too_many_attempts' : 'again' };
  }
  if (input.completeReads === 0 && dayAfter(input.now)) return { kind: 'ask_staff' };
  return { kind: 'wait' };
}
