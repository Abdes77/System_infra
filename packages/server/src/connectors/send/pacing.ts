// Pacing and stops of every sender (autobuild/SPEC.md Q58.101), over all processes through the
// functions of migration 4100, whose names are older than the second sender:
//   takeSlot    before a call: go, or `paced` with the time to wait. In this order: the stop of the
//               account or of the vendor, our app's window with the tenant's share and the reserve
//               for pauses, and for a change of one object the object's own window;
//   noteAnswer  after an answer, from its status and headers: stop the account, or forget the
//               stops in a row;
//   noteRate    after the body of an answer said "too many": stop the account.
// The object's window comes last because a wasted slot of the app costs a fraction of a second and
// a wasted slot of an object half a minute. The windows are fixed ones (they start at the multiple
// of their length), so two calls can stand closer together across a border than the length says.
//
// `noteAnswer` and `noteRate` never throw on a failing database: the vendor has answered, and the
// caller must still learn what. `takeSlot` does: nothing has been sent yet.
//
// No tenant id, account id or header is in a log line.
import { setTimeout as delay } from 'node:timers/promises';
import { type PlatformApi, platformApi } from '@erp/db';

/**
 * The vendors, each with the requests a second of our whole app there. A closed table: a vendor is
 * an app of ours, and all senders of that app share its rate, its stops and its seal. The database
 * takes any well-formed key (migration 5801), so this table is what refuses a misspelled one.
 */
export const VENDOR_RATE = Object.freeze({
  tiktok: 8,
  google: 8,
  microsoft: 5,
  linkedin: 5,
  meta: 20,
  // Posting to a Google Business Profile: 300 a minute, an app of its own beside `google`. The key of
  // its connector is `google_social`.
  google_business: 4,
});
export type Vendor = keyof typeof VENDOR_RATE;

/** Throws a `TypeError` for a vendor that is not in the table. */
export function checkVendor(vendor: Vendor): void {
  if (!Object.hasOwn(VENDOR_RATE, vendor)) throw new TypeError('pacing: unknown vendor');
}

/**
 * A fifth of a rate, rounded down, at least 1: what one tenant may take of it, and what is kept back
 * from all normal calls together, so that a pause finds room in a second that others have filled.
 */
const fifthOf = (rate: number): number => Math.max(1, Math.floor(rate / 5));
/** How long `takeSlot` waits in all before it answers `paced`. */
export const SLOT_WAIT_MS = 2_000;
/** A change of one object at Meta: one in this time. */
export const OBJECT_WINDOW_SECONDS = 30;
/** Meta's usage header above this many percent holds the account, */
export const USAGE_HOLD_PERCENT = 80;
/** for this long when the header names no time. */
export const USAGE_HOLD_MS = 60_000;
/** The longest wait taken from a vendor. */
export const MAX_WAIT_MS = 24 * 60 * 60_000;
/** The key of the row that stops a whole vendor. */
const VENDOR_WIDE = '*';

/**
 * Throws a `TypeError` for a key that is no text, is empty, or is the one that stops a whole vendor:
 * with it one caller's `429` would hold everybody. Only `noteRate` with null stops a vendor.
 */
export function checkKey(key: string): void {
  if (typeof key !== 'string' || key === '' || key === VENDOR_WIDE)
    throw new TypeError('pacing: not a key of one account');
}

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
  vendor: Vendor;
  /**
   * Whose stops count: the vendor's account id, or a key of its own for a call without an account,
   * so that its stop holds nobody else.
   */
  key: string;
  tenantId: string;
  /** Requests this call costs: 1 (the default) to the vendor's rate, less the reserve if normal. */
  cost?: number;
  /**
   * `safety` skips the tenant's share, may use the reserve, and waits out at most 60 seconds of our
   * own doubling.
   */
  priority?: 'normal' | 'safety';
  /** The one object the call changes, at a vendor that allows one change of it in a while. */
  object?: string | null;
}

export type Slot = ({ ok: true } & Streaks) | { ok: false; retryAfterMs: number };

export interface AnswerInput extends Streaks {
  vendor: Vendor;
  /** The key `takeSlot` was given. */
  key: string;
  status: number;
  /** Lower-case names. */
  headers: Readonly<Record<string, string>>;
  /** `SenderName.log`. */
  log: string;
}

let scope = '';

/**
 * Test seam: a prefix before every bucket and account, so that test files that share the tables do
 * not meet; the vendor-wide account is `<scope>*`. `null` removes it. Refused unless APP_ENV is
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
 * Takes the slot of one call, waiting at most `SLOT_WAIT_MS` in all; a wait that does not fit in
 * what is left answers at once. A normal call gets at most the vendor's rate less the reserve,
 * whoever used the window; a `safety` call the full rate. Throws TypeError for a cost that is no
 * whole number from 1 to what such a call can ever get, an unknown vendor, or a key `checkKey` refuses.
 */
export async function takeSlot(input: SlotInput, options: PaceOptions = {}): Promise<Slot> {
  const { vendor, tenantId, cost = 1, object = null } = input;
  checkVendor(vendor);
  checkKey(input.key);
  const rate = VENDOR_RATE[vendor];
  const safety = input.priority === 'safety';
  const share = fifthOf(rate);
  const max = safety ? rate : rate - fifthOf(rate);
  if (!Number.isInteger(cost) || cost < 1 || cost > max) {
    throw new TypeError('pacing: the cost is no whole number from 1 to what the call can get');
  }
  const now = options.now ?? (() => new Date());
  const sleep = options.sleep ?? delay;
  const database = options.database ?? platformApi();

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
      vendor,
      accountKey(input.key),
      accountKey(VENDOR_WIDE),
    );
    let wait = safety ? hold.safetyMs : hold.normalMs;
    if (wait === 0) {
      wait = await database.ads_pace_take({
        platform: vendor,
        bucket: `${scope}app`,
        windowSeconds: 1,
        max,
        tenant: safety ? null : { id: tenantId, max: share },
        cost,
      });
    }
    if (wait === 0 && object !== null) {
      wait = await database.ads_pace_take({
        platform: vendor,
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

/**
 * Runs what follows an answer; a failing database costs the note, never the answer. So does a vendor
 * that is not in the table (the database would take its row, which nobody reads) and a key that
 * `checkKey` refuses: the request has left, so nothing is thrown any more.
 */
async function note(vendor: Vendor, log: string, work: () => Promise<void>): Promise<void> {
  try {
    checkVendor(vendor);
    await work();
  } catch {
    console.error(`${log}.pace_note_failed`, { platform: vendor });
  }
}

/**
 * After an answer, from its status and headers. A `429` stops the account, for the time the
 * vendor names, else 60 seconds doubled each time. Meta's usage header above 80 percent holds it
 * too. An accepted answer (2xx) resets the stops in a row, those `takeSlot` read and the one a
 * usage header just started; any other status may still turn out to be `rate` in its body, so it
 * resets nothing.
 */
export function noteAnswer(input: AnswerInput, options: PaceOptions = {}): Promise<void> {
  const { vendor, status, headers } = input;
  return note(vendor, input.log, async () => {
    checkKey(input.key);
    const database = options.database ?? platformApi();
    const account = accountKey(input.key);
    const usage = vendor === 'meta' ? usageHold(headers['x-business-use-case-usage']) : null;
    if (status === 429) {
      const now = (options.now?.() ?? new Date()).getTime();
      const named = Math.max(retryAfter(headers['retry-after'], now) ?? 0, usage?.named ?? 0);
      await database.ads_hold_put(vendor, account, countedWait(named));
      return;
    }
    if (usage) await database.ads_hold_put(vendor, account, usage.named ?? USAGE_HOLD_MS);
    if (status < 200 || status > 299) return;
    if (input.streak > 0 || usage) await database.ads_hold_clear(vendor, account);
    if (input.platformStreak > 0) {
      await database.ads_hold_clear(vendor, accountKey(VENDOR_WIDE));
    }
  });
}

/**
 * The body of an answer said that there were too many calls: stop that key. `key` null stops the
 * whole vendor.
 */
export function noteRate(
  input: { vendor: Vendor; key: string | null; retryAfterMs: number | null; log: string },
  options: PaceOptions = {},
): Promise<void> {
  const { vendor, key, retryAfterMs, log } = input;
  return note(vendor, log, async () => {
    if (key !== null) checkKey(key);
    await (options.database ?? platformApi()).ads_hold_put(
      vendor,
      accountKey(key ?? VENDOR_WIDE),
      countedWait(retryAfterMs),
    );
  });
}
