// KWS11 (./kws11.mjs): what ought to be, in the measurement's own words (autobuild/SPEC.md Q45.302,
// Q45.303, Q45.307, Q45.313, Q45.314). Nothing of the product is imported here, not even its lists:
// a measurement that asks the code whether the code is right finds nothing.
import type { HostKey, Place, Signal } from './kws11-plan.ts';

/**
 * The countries where nobody has to be asked. A copy on purpose: who adds one to `NOT_ASKED` of
 * laws.ts adds it here too, or the measurement counts every visit from there as a miss.
 */
const FREE: readonly string[] = ['US'];
const DAY = 86_400_000;
const YES_DAYS = 365;
const REFUSAL_DAYS = 183;
/** The longest a browser keeps the cookie of a refusal. */
const COOKIE_DAYS = 400;

/** What the person said last, or what stands where nobody was asked; null: nothing. */
export interface Said {
  what: 'all' | 'stats' | 'none';
  /** `hand`: said so; `unasked`: nobody asked; `signal`: the browser took it back. */
  by: 'hand' | 'unasked' | 'signal';
  /** Said while the browser signalled a refusal, and in spite of it. */
  over: boolean;
  /** When, by the clock of the server. */
  at: number;
}

/** Whether the law of the place wants people asked, or it is not certain that it does not. */
export function asks(host: HostKey, { country, proxy }: Place): boolean {
  // The company's own domain may stand behind a proxy of its own, unless staff said it does not.
  if (host === 'a-own' || proxy !== null) return true;
  return country === null || !FREE.includes(country);
}

const dayOf = (at: number): number => Math.floor(at / DAY);
export const seenByScript = (signal: Signal): boolean => signal === 'both' || signal === 'script';
export const seenByServer = (signal: Signal): boolean => signal === 'both' || signal === 'header';

/** What is left of what was said, once the browser threw away the cookie. */
export function kept(said: Said | null, now: number): Said | null {
  if (said === null) return null;
  const days = (now - said.at) / DAY;
  return days >= (said.what === 'none' ? COOKIE_DAYS : YES_DAYS) ? null : said;
}

/** Whether what was said still holds by the calendar of the device, whose clock may be wrong. */
function holds(said: Said, now: number, skew: number): boolean {
  const age = dayOf(now + skew * DAY) - dayOf(said.at);
  return said.what === 'none' ? age >= 0 && age < REFUSAL_DAYS : age >= -1 && age < YES_DAYS;
}

export interface Here {
  said: Said | null;
  host: HostKey;
  place: Place;
  signal: Signal;
  now: number;
  skew: number;
}

/** Whether a message about the visit may leave the browser of somebody whose page has our script. */
export function mayLeave({ said, host, place, signal, now, skew }: Here): boolean {
  if (said === null || said.what === 'none' || !holds(said, now, skew)) return false;
  // What only the server sees, no script can go by.
  if (said.by === 'hand') return !seenByScript(signal) || said.over;
  return signal === 'no' && !asks(host, place);
}

/** Whether the server may store something new of this browser. */
export function mayStore({ said, host, place, signal }: Here): boolean {
  if (said === null || said.what === 'none') return false;
  if (said.by === 'hand') return signal === 'no' || said.over;
  return signal === 'no' && !asks(host, place);
}

/** Whether the question has to be there by itself on a page that is open, or must not be. */
export function question({ said, host, place, signal, now, skew }: Here): boolean {
  if (signal !== 'no' || !asks(host, place)) return false;
  // Who was not asked elsewhere is asked here.
  if (said === null || (said.by === 'unasked' && said.what !== 'none')) return true;
  return !holds(said, now, skew);
}

/** Whether the script says "nobody was asked" here, which makes a visitor of this browser. */
export function unasked({ said, host, place, signal, now, skew }: Here): boolean {
  if (signal !== 'no' || asks(host, place)) return false;
  return said === null || (said.what !== 'none' && !holds(said, now, skew));
}
