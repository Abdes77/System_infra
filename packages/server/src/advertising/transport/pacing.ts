// Pacing and stops of the advertising transport (autobuild/SPEC.md Q41.422, step TADHS13), over
// all processes through the functions of migration 4100:
//   takeSlot    before a call: go, or `paced` with the time to wait. In this order: the stop of the
//               account or of the platform, our app's window with the tenant's share, and for a
//               change of one object at Meta the object's own window;
//   noteAnswer  after an answer, from its status and headers: stop the account, or forget the
//               stops in a row;
//   noteRate    after a wire read `rate` in the body of an answer: stop the account.
// The object's window comes last because a wasted slot of the app costs a fraction of a second and
// a wasted slot of an object half a minute. The windows are fixed ones (they start at the multiple
// of their length), so two calls can stand closer together across a border than the length says.
//
// `noteAnswer` and `noteRate` never throw on a failing database: the platform has answered, and the
// caller must still learn what. `takeSlot` does: nothing has been sent yet.
//
// No tenant id, account id or header is in a log line.
import { setTimeout as delay } from 'node:timers/promises';
import { type PlatformApi, platformApi } from '@erp/db';
import type { BuiltAdsPlatform } from './platforms.ts';
import type { AdsPlatform, WireRequest } from './wire-types.ts';

/** Requests a second of our whole app. */
export const ADS_APP_RATE: Readonly<Record<BuiltAdsPlatform, number>> = Object.freeze({
  tiktok: 8,
  google: 8,
  microsoft: 5,
  linkedin: 5,
  meta: 20,
});
/** How long `takeSlot` waits in all before it answers `paced`. */
export const SLOT_WAIT_MS = 2_000;
/** A change of one object at Meta: one in this time. */
export const OBJECT_WINDOW_SECONDS = 30;
/** Meta's usage header above this many percent holds the account, */
export const USAGE_HOLD_PERCENT = 80;
/** for this long when the header names no time. */
export const USAGE_HOLD_MS = 60_000;
/** The longest wait taken from a platform. */
export const MAX_WAIT_MS = 24 * 60 * 60_000;
/** The account of the row that stops a whole platform. */
const PLATFORM_WIDE = '*';

export type PaceDatabase = Pick<
  PlatformApi,
  'ads_pace_take' | 'ads_hold_get' | 'ads_hold_put' | 'ads_hold_clear'
>;

export interface PaceOptions {
  /** The clock; default the real time. */
  now?: () => Date;
  /** Default a timer. */
  sleep?: (ms: number) => Promise<unknown>;
  /** Default `platformApi()`. */
  database?: PaceDatabase;
}

/** The stops in a row that were on record before a call; `noteAnswer` takes them back. */
export interface Streaks {
  streak: number;
  platformStreak: number;
}

export interface SlotInput {
  platform: AdsPlatform;
  /**
   * The platform's account id, as in the request. A call without an account passes a key of its
   * own, so that its stop holds nobody else.
   */
  accountId: string;
  tenantId: string;
  /** Requests this call costs: 1 (the default) to the platform's rate. */
  cost?: number;
  /** `safety` skips the tenant's share and waits out at most 60 seconds of our own doubling. */
  priority?: 'normal' | 'safety';
  /** `changedObject(platform, request)`. */
  object?: string | null;
}

export type Slot = ({ ok: true } & Streaks) | { ok: false; retryAfterMs: number };

export interface AnswerInput extends Streaks {
  platform: AdsPlatform;
  /** The key `takeSlot` was given. */
  accountId: string;
  status: number;
  /** Lower-case names. */
  headers: Readonly<Record<string, string>>;
}

let scope = '';

/**
 * Test seam: a prefix before every bucket and account, so that test files that share the tables do
 * not meet; the platform-wide account is `<scope>*`. `null` removes it. Refused unless APP_ENV is
 * `test`.
 */
export function setPaceScopeForTests(value: string | null): void {
  if ((process.env.APP_ENV ?? '').trim().toLowerCase() !== 'test') {
    throw new Error('setPaceScopeForTests: only with APP_ENV=test');
  }
  scope = value ?? '';
}

const accountKey = (accountId: string): string => `${scope}${accountId}`;

/**
 * The id of the one object a request changes at Meta, or null: a method other than GET on exactly
 * `/v27.0/<digits>`. A further segment (results, forms) is not a change of the object.
 */
export function changedObject(
  platform: AdsPlatform,
  request: Pick<WireRequest, 'method' | 'url'>,
): string | null {
  if (platform !== 'meta' || request.method === 'GET') return null;
  return /^\/v27\.0\/(\d+)$/.exec(new URL(request.url).pathname)?.[1] ?? null;
}

/**
 * Takes the slot of one call, waiting at most `SLOT_WAIT_MS` in all; a wait that does not fit in
 * what is left answers at once. Throws TypeError for a cost that is no whole number from 1 to the
 * platform's rate, or a platform that is not built.
 */
export async function takeSlot(input: SlotInput, options: PaceOptions = {}): Promise<Slot> {
  const { platform, tenantId, cost = 1, object = null } = input;
  if (!Object.hasOwn(ADS_APP_RATE, platform)) throw new TypeError('pacing: unknown platform');
  const max = ADS_APP_RATE[platform as BuiltAdsPlatform];
  if (!Number.isInteger(cost) || cost < 1 || cost > max) {
    throw new TypeError('pacing: the cost is no whole number from 1 to the rate of the platform');
  }
  const now = options.now ?? (() => new Date());
  const sleep = options.sleep ?? delay;
  const database = options.database ?? platformApi();
  const safety = input.priority === 'safety';
  const share = Math.max(1, Math.floor(max / 5));

  const started = now().getTime();
  let slept = 0;
  const waitOut = async (ms: number): Promise<boolean> => {
    if (ms > SLOT_WAIT_MS - Math.max(slept, now().getTime() - started)) return false;
    await sleep(ms);
    slept += ms;
    return true;
  };

  // After a wait everything is asked again: a stop may have come, and a slot counts in its window.
  for (;;) {
    const hold = await database.ads_hold_get(
      platform,
      accountKey(input.accountId),
      accountKey(PLATFORM_WIDE),
    );
    let wait = safety ? hold.safetyMs : hold.normalMs;
    if (wait === 0) {
      wait = await database.ads_pace_take({
        platform,
        bucket: `${scope}app`,
        windowSeconds: 1,
        max,
        tenant: safety ? null : { id: tenantId, max: share },
        cost,
      });
    }
    if (wait === 0 && object !== null) {
      wait = await database.ads_pace_take({
        platform,
        bucket: `${scope}object:${object}`,
        windowSeconds: OBJECT_WINDOW_SECONDS,
        max: 1,
        tenant: null,
        cost: 1,
      });
    }
    if (wait === 0) {
      return { ok: true, streak: hold.streak, platformStreak: hold.platformStreak };
    }
    if (!(await waitOut(wait))) return { ok: false, retryAfterMs: wait };
  }
}

/** A wait in milliseconds as far as it counts: from 1 ms, at most a day; else null. */
const countedWait = (ms: number | null): number | null =>
  ms !== null && ms >= 1 ? Math.min(Math.ceil(ms), MAX_WAIT_MS) : null;

/** The HTTP date of RFC 9110 (and the old one with the long weekday), which ends in GMT. */
const HTTP_DATE = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*, [0-9A-Za-z :-]+ GMT$/;

/** `retry-after` in seconds or as a date; past, negative or unreadable counts as none. */
function retryAfter(value: string | undefined, now: number): number | null {
  const text = value?.trim() ?? '';
  if (/^\d+$/.test(text)) return countedWait(Number(text) * 1000);
  return HTTP_DATE.test(text) ? countedWait(Date.parse(text) - now) : null;
}

/**
 * Meta's `X-Business-Use-Case-Usage`: per business id a list of percentages and the minutes until
 * access returns. Null unless one percentage is above `USAGE_HOLD_PERCENT`; else the longest time
 * it names, or null when it names none. An unreadable header is ignored.
 */
function usageHold(value: string | undefined): { named: number | null } | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value ?? '');
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const number = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  let percent = 0;
  let minutes = 0;
  for (const entry of Object.values(parsed).flat() as unknown[]) {
    if (typeof entry !== 'object' || entry === null) continue;
    const usage = entry as Record<string, unknown>;
    percent = Math.max(
      percent,
      number(usage.call_count),
      number(usage.total_cputime),
      number(usage.total_time),
    );
    minutes = Math.max(minutes, number(usage.estimated_time_to_regain_access));
  }
  return percent > USAGE_HOLD_PERCENT ? { named: countedWait(minutes * 60_000) } : null;
}

/** Runs what follows an answer; a failing database costs the note, never the answer. */
async function note(platform: AdsPlatform, work: () => Promise<void>): Promise<void> {
  try {
    await work();
  } catch {
    console.error('ads.pace_note_failed', { platform });
  }
}

/**
 * After an answer, from its status and headers. A `429` stops the account, for the time the
 * platform names, else 60 seconds doubled each time. Meta's usage header above 80 percent holds it
 * too. An accepted answer (2xx) resets the stops in a row, those `takeSlot` read and the one a
 * usage header just started; any other status may still turn out to be `rate` in its body, so it
 * resets nothing.
 */
export function noteAnswer(input: AnswerInput, options: PaceOptions = {}): Promise<void> {
  const { platform, status, headers } = input;
  return note(platform, async () => {
    const database = options.database ?? platformApi();
    const account = accountKey(input.accountId);
    const usage = platform === 'meta' ? usageHold(headers['x-business-use-case-usage']) : null;
    if (status === 429) {
      const now = (options.now?.() ?? new Date()).getTime();
      const named = Math.max(retryAfter(headers['retry-after'], now) ?? 0, usage?.named ?? 0);
      await database.ads_hold_put(platform, account, countedWait(named));
      return;
    }
    if (usage) await database.ads_hold_put(platform, account, usage.named ?? USAGE_HOLD_MS);
    if (status < 200 || status > 299) return;
    if (input.streak > 0 || usage) await database.ads_hold_clear(platform, account);
    if (input.platformStreak > 0) {
      await database.ads_hold_clear(platform, accountKey(PLATFORM_WIDE));
    }
  });
}

/**
 * A wire's `parse` found class 'rate' in the body of an answer: stop that account. `accountId` is
 * the platform's id, as in the request; null stops the whole platform.
 */
export function noteRate(
  input: { platform: AdsPlatform; accountId: string | null; retryAfterMs: number | null },
  options: PaceOptions = {},
): Promise<void> {
  return note(input.platform, async () => {
    await (options.database ?? platformApi()).ads_hold_put(
      input.platform,
      accountKey(input.accountId ?? PLATFORM_WIDE),
      countedWait(input.retryAfterMs),
    );
  });
}
