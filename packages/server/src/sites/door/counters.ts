// The counters of the door (Q45.1801), in the shared table of `countRequest`, so all processes
// count together. Two questions, with counters of their own:
//   trust  may this sending pass without a further check? Address and site, then the address over
//          all sites, then the site; each is counted only while the one before held. An IPv6
//          sender counts over all sites by its /56, and at the site also by its /48.
//   lane   how many sendings of one ticket kind were let through for this address? This refuses,
//          so the site's counter never refuses anybody.
// A third one, `maySolve`, bounds the sums made for an address. It and the /48 are counted in the
// memory of this process: the first bounds this process's work and must write nothing in a flood.
// An address enters a key only as an HMAC with the key of the UTC day, tenant and site only as a
// hash. A counter found over its limit is remembered here until its window ends and not written
// again, so a flood stops writing after its first refusal (requests already under way then finish
// their count).
import { createHash } from 'node:crypto';
import { authDb } from '@erp/db';
import type { countRequest, RateLimitRule } from '../../auth/rate-limit.ts';
import { mac } from './keys.ts';
import type { Sender } from './sender.ts';
import type { SiteRef, TicketKind } from './ticket.ts';

/** `{ window: seconds, max }`. */
export type WindowRule = RateLimitRule;
/** The limits of one public endpoint. One name always goes with the same numbers. */
export interface DoorRule {
  name: string;
  perAddress: WindowRule;
  perSite: WindowRule;
  /** The sendings an address may make at a site in `perAddress.window` without a further check. */
  proofAfter: number;
}

const MAX_WINDOW_SECONDS = 86_400;
const RULE_NAME = /^[a-z0-9-]{1,40}$/;
/** What an address may do over all sites, as a multiple of what it may do at one. */
const ALL_SITES_FACTOR = 5;
/** What the 256 networks of /56 in one /48 may do at a site, as a multiple of `proofAfter`. */
const BLOCK_FACTOR = 25;
/** The sums made for an address in `perAddress.window`, as a multiple of `perAddress.max`. */
const SUMS_FACTOR = 50;

/** Throws `TypeError` for limits that cannot be meant: the caller's mistake, never a sender's. */
export function checkRule(rule: DoorRule): void {
  const whole = (value: number, from: number, to: number): boolean =>
    Number.isSafeInteger(value) && value >= from && value <= to;
  if (typeof rule.name !== 'string' || !RULE_NAME.test(rule.name)) {
    throw new TypeError('openDoor: the rule needs a name of 1 to 40 of a-z, 0-9 and "-"');
  }
  for (const part of ['perAddress', 'perSite'] as const) {
    if (!whole(rule[part].window, 1, MAX_WINDOW_SECONDS)) {
      throw new TypeError(`openDoor: ${part}.window must be 1 to ${MAX_WINDOW_SECONDS} seconds`);
    }
    if (!whole(rule[part].max, 1, Number.MAX_SAFE_INTEGER)) {
      throw new TypeError(`openDoor: ${part}.max must be a whole number from 1`);
    }
  }
  if (!whole(rule.proofAfter, 0, rule.perAddress.max)) {
    throw new TypeError('openDoor: proofAfter must be a whole number from 0 to perAddress.max');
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

/** Counted in this process only, the longest untouched first; at most `MAX_REMEMBERED`. */
const inProcess = new Map<string, { count: number; ends: number }>();

/** As `countRequest`, in the memory of this process. */
function countInProcess(key: string, rule: WindowRule, at: number) {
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
  const allowed = row.count <= rule.max;
  return { allowed, retryAfter: allowed ? null : Math.ceil((row.ends - at) / 1000) };
}

export interface DoorCounters {
  /** Counts the sending against the trust of its address and site. */
  trusted(): Promise<boolean>;
  /** Counts a sending that is let through; false above the lane's limit. */
  enterLane(kind: TicketKind): Promise<boolean>;
  /** Whether the lane is already known to be full; counts nothing. */
  laneIsFull(kind: TicketKind): boolean;
  /** Counts a sum that is to be made for the address; false when it had too many. */
  maySolve(): boolean;
}

interface Counter {
  key: string;
  rule: WindowRule;
  inProcess?: true;
}

/** The counters of one sending; `dayKey` hashes what names the sender. */
export function doorCounters(options: {
  rule: DoorRule;
  site: SiteRef;
  sender: Sender;
  dayKey: Buffer;
  count: typeof countRequest;
  now: () => number;
}): DoorCounters {
  const { rule, site, sender, dayKey, count, now } = options;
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
  const trust: Counter[] = [
    // The /56 in place of the /64: the narrower network never has more than the wider one.
    ...ofAddress('trust', rule.proofAfter, networks ? everywhereOf(networks.line) : everywhere),
    ...(networks
      ? [
          {
            key: keyOf('trust-block', hereOf(networks.block)),
            rule: { window, max: rule.proofAfter * BLOCK_FACTOR },
            inProcess: true as const,
          },
        ]
      : []),
    { key: keyOf('trust-site', siteHash), rule: rule.perSite },
  ];
  const lane = (kind: TicketKind): Counter[] => ofAddress(kind, rule.perAddress.max);
  const sums = {
    key: keyOf('sums', everywhere),
    rule: { window, max: rule.perAddress.max * SUMS_FACTOR },
  };

  const known = (counters: Counter[]): boolean => {
    const at = now();
    return counters.some(({ key }) => isOver(key, at));
  };
  /** Counts one after the other while each holds; nothing once one of them is known to be over. */
  const hold = async (counters: Counter[]): Promise<boolean> => {
    if (known(counters)) return false;
    for (const counter of counters) {
      const decision = counter.inProcess
        ? countInProcess(counter.key, counter.rule, now())
        : await count(authDb(), 'auth', counter.key, counter.rule);
      if (!decision.allowed) {
        remember(counter.key, now() + (decision.retryAfter ?? counter.rule.window) * 1000);
        return false;
      }
    }
    return true;
  };
  return {
    trusted: async () => rule.proofAfter > 0 && (await hold(trust)),
    enterLane: (kind) => hold(lane(kind)),
    laneIsFull: (kind) => known(lane(kind)),
    maySolve: () => countInProcess(sums.key, sums.rule, now()).allowed,
  };
}
