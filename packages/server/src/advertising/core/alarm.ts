// How a condition a person must hear of reaches one (Q41.1183): a code of the closed list, one line in the log,
// a count for each tenant, platform and day (`platform.ads_alarms`), and the listener that TADM sets. Ids
// and codes only: never an amount, a name or a text of a platform. The alarms of prepaid money are
// `fundsAlarm`'s (`funds/alarm.ts`), counted under the platform `stripe`, which nothing here writes.
import type { AdsPlatform } from '@erp/ads';
import { ADS_PLATFORM_KEYS, type AdsAlarmCode, platformApi } from '@erp/db';
import { scrubError } from '../../adapters/scrub.ts';

export interface AdsAlarmAt {
  tenantId: string;
  /** Left out for what has no single platform (`ceiling`, `exposure`): it is counted under `all`. */
  platform?: AdsPlatform;
  /** Our own ids of the account and the change. */
  accountId?: string;
  changeId?: string;
  /** Ids of a platform: what else names the place. */
  ref?: { scope?: string; form?: string };
}
export interface AdsAlarm extends AdsAlarmAt {
  code: AdsAlarmCode;
}

type Listener = (alarm: AdsAlarm) => void | Promise<void>;
let listener: Listener | null = null;
/** How long a caller waits for the listener, which may still end after that. */
export const LISTENER_LIMIT_MS = 5_000;

/** The one listener of the process; null: none. */
export function setAdsAlarm(next: Listener | null): void {
  listener = next;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** What an id may look like, a uuid among them. Anything else may be a text from outside. */
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const matches = (form: RegExp) => (value: unknown) => typeof value === 'string' && form.test(value);
const isId = matches(ID);

const MEMBERS: Record<Exclude<keyof AdsAlarmAt, 'ref'>, (value: unknown) => boolean> = {
  tenantId: matches(UUID),
  platform: (value) => (ADS_PLATFORM_KEYS as readonly unknown[]).includes(value),
  accountId: isId,
  changeId: isId,
};
const REF_MEMBERS: Record<keyof NonNullable<AdsAlarmAt['ref']>, (value: unknown) => boolean> = {
  scope: isId,
  form: isId,
};

/** The members that are what they should be; the names of the others go into `bad`. */
function idsOf<K extends string>(
  from: Partial<Record<K, unknown>>,
  members: Record<K, (value: unknown) => boolean>,
  bad: string[],
): Partial<Record<K, string>> {
  const good: Partial<Record<K, string>> = {};
  for (const name of Object.keys(members) as K[]) {
    const value = from[name];
    if (value === undefined || value === null) continue;
    if (members[name](value)) good[name] = value as string;
    else bad.push(name);
  }
  return good;
}

/** What may be written of an error of somebody else's code: its class, because its text may hold anything. */
export function errorName(error: unknown): string {
  if (!(error instanceof Error)) return typeof error;
  return isId(error.name) ? error.name : 'Error';
}

class ListenerTimeout extends Error {
  override readonly name = 'ListenerTimeout';
}

/** Ends with the listener, or throws once the limit is over; what it throws after that is heard by nobody. */
async function tell(alarm: AdsAlarm): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ListenerTimeout()), LISTENER_LIMIT_MS);
    timer.unref?.();
  });
  try {
    await Promise.race([listener?.(alarm), late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Raises an alarm: the line `ads.alarm`, the count, then the listener. It never throws and never fails its
 * caller: a count or a listener that fails is a line of its own, and so is a listener that takes longer than
 * `LISTENER_LIMIT_MS`. An id that is none is left out, and its name stands in the line under `bad_ref`;
 * without a tenant's id the line is all there is.
 *
 * - Never inside a transaction: collect the alarms and raise them after the commit. A rolled back
 *   transaction would leave the count behind, and the count waits for the tenant's row.
 * - Every call counts. How often a lasting condition is raised is the caller's to decide.
 * - Not for a `wrong_account` that the door answered: the door has counted it (`noteWrongAccount`).
 */
export async function adsAlarm(code: AdsAlarmCode, at: AdsAlarmAt): Promise<void> {
  const bad: string[] = [];
  const ids = idsOf(at, MEMBERS, bad) as Partial<AdsAlarmAt>;
  const ref = idsOf(at.ref ?? {}, REF_MEMBERS, bad);
  const found = { code, ...ids, ...(Object.keys(ref).length === 0 ? {} : { ref }) };
  console.error('ads.alarm', { ...found, ...(bad.length === 0 ? {} : { bad_ref: bad }) });
  const { tenantId, platform = 'all' } = found;
  if (tenantId === undefined) return;
  try {
    await platformApi().ads_alarm_note(platform, tenantId, code);
  } catch (error) {
    console.error('ads.alarm_not_counted', { code, tenantId }, scrubError(error));
  }
  try {
    await tell({ ...found, tenantId });
  } catch (error) {
    console.error('ads.alarm_not_heard', { code, tenantId, error: errorName(error) });
  }
}
