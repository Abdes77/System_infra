// The counters of the door (Q45.1801), through `countDoor`'s table (./table.ts), so all processes
// count together. Three questions, with counters of their own:
//   trust   may this sending pass without a further check? The address at the site, the address
//           over all sites, then the site (`proofAfter`); each is counted only while the one
//           before held, so one address cannot use up the site's number. An IPv6 sender counts
//           over all sites by its /56, and at the site also by its /48.
//   lane    how many sendings of one ticket kind were let through for this address? This refuses.
//   passed  how many were let through at the site (`perSite`)? Above it all are suspect, whatever
//           they proved, and nobody is refused. Once half of that number is taken, the /56 and the
//           /48 of an IPv6 sender are counted before the site, each with a part of the number:
//           above it that network alone is suspect and the site does not count it, so that one
//           line cannot make everybody suspect. Below half they cost no statement and no row.
//           They are counters of that window of the site: in the next one a network starts anew,
//           and never with what a counter begun late in the window before has left.
// Lane and passed are what every sending of a flood with solved sums pays, so they go to the table
// in one call, in this order and with the same end as one by one; when it fails none is counted.
// Two more are counted in the memory of this process, because they protect it and must write
// nothing in a flood: `maySolve` bounds the sums made for an address, `mayAsk` the sendings of an
// address that ask the database at all.
// An address enters a key only as an HMAC with the key of the UTC day, tenant and site only as a
// hash. A counter found over its limit is remembered here until its window ends and not written
// again, so a flood stops writing after its first refusal (requests already under way then finish
// their count).
import { createHash } from 'node:crypto';
import { mac } from './keys.ts';
import type { Sender } from './sender.ts';
import {
  type Counted,
  type Counter,
  type CountMark,
  type CountMarks,
  isWhole,
  isWindow,
  MAX_WINDOW_SECONDS,
  oneByOne,
  type WindowRule,
} from './table.ts';
import type { SiteRef, TicketKind } from './ticket.ts';

/** The limits of one public endpoint. One name always goes with the same numbers. */
export interface DoorRule {
  name: string;
  /**
   * Let through for one address in each lane, and 5 times that over all sites; then `too_many`. At
   * most `MAX_PER_ADDRESS`: a limit nobody reaches is written with that number.
   */
  perAddress: WindowRule;
  /**
   * Let through at the site; above it everything passes as `suspect`. It stops nothing by itself:
   * the caller says what suspect means for it, or caps its own writes with `countDoor`. Once half
   * of it is taken one IPv6 network can be suspect before the site is: a /56 above 5 x
   * `perAddress.max` or a quarter of this number, a /48 above 25 x or a third, whichever is less,
   * but never below `perAddress.max`.
   */
  perSite: WindowRule;
  /**
   * The trusted sendings of the whole site in `perSite.window`. Above it a script solves a sum and
   * a sending without script is suspect. 0: always, also for one sending of a caller that wants it.
   * One IPv6 /48 gets 25 x `addressTrust` of it or half, whichever is less, but never less than
   * `addressTrust`.
   */
  proofAfter: number;
  /** A tighter number of these for one address, in `perAddress.window`; absent: `perAddress.max`. */
  addressTrust?: number;
  /**
   * Who uses the ticket up. `door`: the door notes it last of all, and a second sending is asked
   * again. `caller`: the endpoint's own row does, which keeps `ticket.command` (./rules.ts names
   * the table), and a second sending gets the first answer.
   */
  usedBy: 'door' | 'caller';
  /**
   * Takes a first ticket younger than two seconds, for an answer nobody types and the page's script
   * sends at once. Absent, as everywhere a person fills something in, such a ticket is asked again.
   */
  young?: true;
}

const RULE_NAME = /^[a-z0-9-]{1,40}$/;
/** What an address may do over all sites, as a multiple of what it may do at one. */
const ALL_SITES_FACTOR = 5;
/** What the 256 networks of /56 in one /48 may do at a site, as a multiple of an address's. */
const BLOCK_FACTOR = 25;
/**
 * What an IPv6 network may have of a number of the site: `factor` times what `one` address may, and
 * at most that number divided by `part`. Without the second a /56, which one home line has, would
 * have all of it wherever the site's number is not far above that of an address.
 */
const partOf = (ofSite: number, part: number, one: number, factor: number): number =>
  Math.min(one * factor, Math.max(one, Math.floor(ofSite / part)));
/** The sums made for an address in `perAddress.window`, as a multiple of `perAddress.max`. */
const SUMS_FACTOR = 50;
/**
 * The sendings of an address at a site that ask the database, as a multiple of `perAddress.max`:
 * more than both lanes let through with a sum asked in between. Those the database did not answer
 * count too, so that one address cannot keep the turns of ./table.ts taken while it is slow.
 */
const ASKS_FACTOR = 4;
/** What the table counts to; `door_count_all` refuses a limit of more than 16 digits. */
export const MAX_PER_ADDRESS = 2_147_483_647;

/** Throws `TypeError` for limits that cannot be meant: the caller's mistake, never a sender's. */
export function checkRule(rule: DoorRule): void {
  if (typeof rule.name !== 'string' || !RULE_NAME.test(rule.name)) {
    throw new TypeError('openDoor: the rule needs a name of 1 to 40 of a-z, 0-9 and "-"');
  }
  if (rule.usedBy !== 'door' && rule.usedBy !== 'caller') {
    throw new TypeError('openDoor: usedBy must be "door" or "caller"');
  }
  for (const part of ['perAddress', 'perSite'] as const) {
    if (!isWindow(rule[part].window)) {
      throw new TypeError(`openDoor: ${part}.window must be 1 to ${MAX_WINDOW_SECONDS} seconds`);
    }
    if (!isWhole(rule[part].max, 1)) {
      throw new TypeError(`openDoor: ${part}.max must be a whole number from 1`);
    }
  }
  if (rule.perAddress.max > MAX_PER_ADDRESS) {
    throw new TypeError(`openDoor: perAddress.max must be at most ${MAX_PER_ADDRESS}`);
  }
  if (!isWhole(rule.proofAfter, 0, rule.perSite.max)) {
    throw new TypeError('openDoor: proofAfter must be a whole number from 0 to perSite.max');
  }
  if (rule.addressTrust !== undefined && !isWhole(rule.addressTrust, 0, rule.perAddress.max)) {
    throw new TypeError('openDoor: addressTrust must be a whole number from 0 to perAddress.max');
  }
}

/** The most counters remembered as over their limit. */
export const MAX_REMEMBERED = 10_000;
/** Counter key to the time (ms) its window ends; a Map keeps the oldest first. */
const overLimit = new Map<string, number>();

/** How many counters are remembered now. */
export const rememberedCounters = (): number => overLimit.size;

function isOver(key: string, at: number): boolean {
  const ends = overLimit.get(key);
  if (ends === undefined) return false;
  if (ends > at) return true;
  overLimit.delete(key);
  return false;
}

function remember(key: string, ends: number): void {
  overLimit.delete(key);
  if (overLimit.size >= MAX_REMEMBERED) {
    for (const oldest of overLimit.keys()) {
      overLimit.delete(oldest);
      break;
    }
  }
  overLimit.set(key, ends);
}

/**
 * The sites of which half of `perSite.max` is taken, remembered in this process and never written:
 * `until` by the clock of this process, and `ends`, the end of that window of the site as the
 * table has it, which names the window alike in every process (absent when a count given in the
 * table's place does not say it). At most `MAX_REMEMBERED`, the oldest first.
 */
const halfTaken = new Map<string, { until: number; ends: number | undefined }>();

function halfOf(key: string, at: number): { ends: number | undefined } | undefined {
  const half = halfTaken.get(key);
  if (half === undefined) return undefined;
  if (half.until > at) return half;
  halfTaken.delete(key);
  return undefined;
}

function rememberHalf(key: string, until: number, ends: number | undefined): void {
  halfTaken.delete(key);
  if (halfTaken.size >= MAX_REMEMBERED) {
    for (const oldest of halfTaken.keys()) {
      halfTaken.delete(oldest);
      break;
    }
  }
  halfTaken.set(key, { until, ends });
}

/** Counted in this process only, the longest untouched first; at most `MAX_REMEMBERED`. */
const inProcess = new Map<string, { count: number; ends: number }>();

/** Counts as the table does, in the memory of this process; whether the limit holds. */
function countInProcess({ key, rule }: Counter, at: number): boolean {
  const before = inProcess.get(key);
  const row = before && before.ends > at ? before : { count: 0, ends: at + rule.window * 1000 };
  row.count += 1;
  inProcess.delete(key);
  inProcess.set(key, row);
  if (inProcess.size > MAX_REMEMBERED) {
    for (const oldest of inProcess.keys()) {
      inProcess.delete(oldest);
      break;
    }
  }
  return row.count <= rule.max;
}

export interface DoorCounters {
  /** Counts the sending against the trust of its address and site. */
  trusted(): Promise<boolean>;
  /** Whether `trusted` would ask the database: there may be trust left. */
  mayTrust(): boolean;
  /** Counts a sending that asks the database, before its first statement; false: too many did. */
  mayAsk(): boolean;
  /**
   * Counts a sending in its lane and, when the lane lets it through, at the site. `entered`: false
   * above the lane's limit; `inside`: false above `perSite`, or above the part of it that the
   * networks of an IPv6 sender have, too.
   */
  enter(kind: TicketKind): Promise<{ entered: boolean; inside: boolean }>;
  /** Whether the lane is already known to be full; counts nothing. */
  laneIsFull(kind: TicketKind): boolean;
  /** Counts a sum that is to be made for the address; false when it had too many. */
  maySolve(): boolean;
}

/** The counters of one sending; `dayKey` hashes what names the sender. */
export function doorCounters(options: {
  rule: DoorRule;
  site: SiteRef;
  sender: Sender;
  dayKey: Buffer;
  count: CountMark;
  /** Several in one call; without it `count` for each. */
  countAll?: CountMarks;
  now: () => number;
}): DoorCounters {
  const { rule, site, sender, dayKey, count, now } = options;
  const countAll = options.countAll ?? oneByOne(count);
  const short = (hash: Buffer): string => hash.toString('hex').slice(0, 32);
  const hereOf = (who: string): string =>
    short(mac(dayKey, ['here', site.tenantId, site.siteId, who]));
  const everywhereOf = (who: string): string => short(mac(dayKey, ['everywhere', who]));
  const { address, networks } = sender;
  const [here, everywhere] = [hereOf(address), everywhereOf(address)];
  const siteHash = short(
    createHash('sha256')
      .update(JSON.stringify([site.tenantId, site.siteId]))
      .digest(),
  );
  const keyOf = (what: string, who: string): string => `door:${rule.name}:${what}:${who}`;
  const { window } = rule.perAddress;
  /** The two counters of an address: at this site, and over all sites (as `whole`). */
  const ofAddress = (what: string, max: number, whole = everywhere): Counter[] => [
    { key: keyOf(`${what}-here`, here), rule: { window, max } },
    { key: keyOf(`${what}-everywhere`, whole), rule: { window, max: max * ALL_SITES_FACTOR } },
  ];
  /**
   * What a network has of the site's trust runs for the longer of the two windows, and so does what
   * it has of `perSite.max` where the end of the site's window is not known (`passedNetworks`).
   */
  const networkWindow = Math.max(window, rule.perSite.window);
  const addressTrust = rule.addressTrust ?? rule.perAddress.max;
  const trust: Counter[] = [
    // The /56 in place of the /64: the narrower network never has more than the wider one.
    ...ofAddress('trust', addressTrust, networks ? everywhereOf(networks.line) : everywhere),
    // It bounds the /56 at the site, too.
    ...(networks
      ? [
          {
            key: keyOf('trust-block', hereOf(networks.block)),
            rule: {
              window: networkWindow,
              max: partOf(rule.proofAfter, 2, addressTrust, BLOCK_FACTOR),
            },
          },
        ]
      : []),
    {
      key: keyOf('trust-site', siteHash),
      rule: { window: rule.perSite.window, max: rule.proofAfter },
    },
  ];
  const passedSite: Counter = { key: keyOf('passed-site', siteHash), rule: rule.perSite };
  const [siteMax, addressMax] = [rule.perSite.max, rule.perAddress.max];
  /**
   * The /56 and the /48 at this site in the window of the site that ends at `ends`. The parts are
   * less than the half that is left: a network alone does not reach the end, unless the site's
   * number is so small that one address could. For that the counters belong to one window of the
   * site, whose end is in their keys: a counter that began late in a window would otherwise live
   * into the next one, and the network would have there what it had left and then a part again.
   * (At midnight UTC a network has a second part, as an address has a second window: the key of the
   * day changes.) Without `ends` they run for `networkWindow` from their first count.
   */
  const passedNetworks = (ends: number | undefined): Counter[] => {
    if (!networks) return [];
    const inWindow = (who: string): string =>
      ends === undefined
        ? hereOf(who)
        : short(mac(dayKey, ['here', site.tenantId, site.siteId, who, 'until', ends]));
    const lasts = ends === undefined ? networkWindow : rule.perSite.window;
    return [
      {
        key: keyOf('passed-line', inWindow(networks.line)),
        rule: { window: lasts, max: partOf(siteMax, 4, addressMax, ALL_SITES_FACTOR) },
      },
      {
        key: keyOf('passed-block', inWindow(networks.block)),
        rule: { window: lasts, max: partOf(siteMax, 3, addressMax, BLOCK_FACTOR) },
      },
    ];
  };
  const halfKey = keyOf('passed-half', siteHash);
  const lane = (kind: TicketKind): Counter[] => ofAddress(kind, rule.perAddress.max);
  const sums = {
    key: keyOf('sums', everywhere),
    rule: { window, max: rule.perAddress.max * SUMS_FACTOR },
  };
  const asks = {
    key: keyOf('asks', here),
    rule: { window, max: rule.perAddress.max * ASKS_FACTOR },
  };

  const known = (counters: Counter[]): boolean => {
    const at = now();
    return counters.some(({ key }) => isOver(key, at));
  };
  /**
   * Remembers a counter that is over; with `last` also one whose last place this sending took.
   * Answers whether it held.
   */
  const note = ({ key, rule: limit }: Counter, counted: Counted, last = false): boolean => {
    if (!counted.allowed) {
      remember(key, now() + (counted.retryAfter ?? limit.window) * 1000);
    } else if (last && counted.count >= limit.max && counted.left !== undefined) {
      remember(key, now() + counted.left * 1000);
    }
    return counted.allowed;
  };
  /** Counts the trust, one after the other while each holds. */
  const holdTrust = async (): Promise<boolean> => {
    for (const counter of trust) {
      if (!note(counter, await count(counter.key, counter.rule))) return false;
    }
    return true;
  };
  const mayTrust = (): boolean => rule.proofAfter > 0 && addressTrust > 0 && !known(trust);
  return {
    trusted: async () => mayTrust() && (await holdTrust()),
    mayTrust,
    mayAsk: () => countInProcess(asks, now()),
    enter: async (kind) => {
      const own = lane(kind);
      if (known(own)) return { entered: false, inside: false };
      const half = halfOf(halfKey, now());
      const passed = half ? [...passedNetworks(half.ends), passedSite] : [passedSite];
      const counters = known(passed) ? own : [...own, ...passed];
      const counted = await countAll(counters);
      // Without an `addressTrust` the lane is the address's one limit: after its last place the next
      // sending is `too_many` at once, and not asked for a sum that would be solved in vain.
      const held = counters.filter((counter, i) => {
        const one = counted[i];
        const last = own.includes(counter) && rule.addressTrust === undefined;
        return one !== undefined && note(counter, one, last);
      });
      const atSite = counted[counters.indexOf(passedSite)];
      if (atSite !== undefined && atSite.count > siteMax / 2) {
        const left = atSite.left ?? atSite.retryAfter ?? rule.perSite.window;
        rememberHalf(halfKey, now() + left * 1000, atSite.ends);
      }
      const all = (of: Counter[]): boolean => of.every((one) => held.includes(one));
      return { entered: all(own), inside: all(passed) };
    },
    laneIsFull: (kind) => known(lane(kind)),
    maySolve: () => countInProcess(sums, now()),
  };
}
