// The counters of the door (Q45.1801), in the shared table of `countRequest`, so all processes
// count together. Two questions, with counters of their own:
//   trust  may this sending pass without a further check? Address and site, then the address over
//          all sites, then the site; each is counted only while the one before held.
//   lane   how many sendings of one ticket kind were let through for this address? Only this
//          one refuses, so the site's counter never refuses anybody.
// An address enters a key only as an HMAC with the key of the UTC day, tenant and site only as a
// hash. A counter found over its limit is remembered here until its window ends and not written
// again, so a flood stops writing after its first refusal (requests already under way then finish
// their count).
import { createHash } from 'node:crypto';
import { authDb } from '@erp/db';
import type { countRequest, RateLimitRule } from '../../auth/rate-limit.ts';
import { mac } from './keys.ts';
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

export interface DoorCounters {
  /** Counts the sending against the trust of its address and site. */
  trusted(): Promise<boolean>;
  /** Counts a sending that is let through; false above the lane's limit. */
  enterLane(kind: TicketKind): Promise<boolean>;
  /** Whether the lane is already known to be full; counts nothing. */
  laneIsFull(kind: TicketKind): boolean;
}

interface Counter {
  key: string;
  rule: WindowRule;
}

/** The counters of one sending. `address` is the counted part of the address, `dayKey` its key. */
export function doorCounters(options: {
  rule: DoorRule;
  site: SiteRef;
  address: string;
  dayKey: Buffer;
  count: typeof countRequest;
  now: () => number;
}): DoorCounters {
  const { rule, site, address, dayKey, count, now } = options;
  const short = (hash: Buffer): string => hash.toString('hex').slice(0, 32);
  const here = short(mac(dayKey, ['here', site.tenantId, site.siteId, address]));
  const everywhere = short(mac(dayKey, ['everywhere', address]));
  const siteHash = short(
    createHash('sha256')
      .update(JSON.stringify([site.tenantId, site.siteId]))
      .digest(),
  );
  const keyOf = (what: string, who: string): string => `door:${rule.name}:${what}:${who}`;
  /** The two counters of an address: at this site, and over all sites. */
  const ofAddress = (what: string, max: number): Counter[] => [
    { key: keyOf(`${what}-here`, here), rule: { window: rule.perAddress.window, max } },
    {
      key: keyOf(`${what}-everywhere`, everywhere),
      rule: { window: rule.perAddress.window, max: max * ALL_SITES_FACTOR },
    },
  ];
  const trust: Counter[] = [
    ...ofAddress('trust', rule.proofAfter),
    { key: keyOf('trust-site', siteHash), rule: rule.perSite },
  ];
  const lane = (kind: TicketKind): Counter[] => ofAddress(kind, rule.perAddress.max);

  const known = (counters: Counter[]): boolean => {
    const at = now();
    return counters.some(({ key }) => isOver(key, at));
  };
  /** Counts one after the other while each holds; nothing once one of them is known to be over. */
  const hold = async (counters: Counter[]): Promise<boolean> => {
    if (known(counters)) return false;
    for (const counter of counters) {
      const decision = await count(authDb(), 'auth', counter.key, counter.rule);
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
  };
}
