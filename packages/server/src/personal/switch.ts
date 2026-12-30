// The stop of the personal layer for everyone (docs/design/part-47.md section 8): staff set four
// booleans in `platform.personal_switch`, and every process reads them through
// `platform_api.personal_switch()` when it is asked, at most every 5 s. A change therefore reaches
// every process within 10 s: 5 s of cache and at most 4 s for one read. Nothing is read when the
// file is loaded, so no app needs the database or a variable for this to start. What cannot be read
// stops: a failed read answers the last values read for less than 60 s, then all four off.
import { platformApi } from '@erp/db';

/** Which parts of the personal layer may work at all; false stops one, what users made is kept. */
export type PersonalSwitch = {
  readonly layout: boolean;
  readonly fields: boolean;
  readonly pages: boolean;
  readonly share: boolean;
};

/** How long the values read are answered without reading again. */
const CACHE_MS = 5_000;
/** How long the values read stand in for reads that fail, counted from when they were read. */
const LAST_KNOWN_MS = 60_000;
/**
 * A read that takes longer has failed; the next call starts a new one. `personal_switch` gives up
 * after the same time and cancels its query, so reads that hang keep no connection of the pool the
 * rest of the server uses.
 */
const READ_TIMEOUT_MS = 4_000;

/** A copy nobody can change, since every caller gets the same one; only `true` is on. */
const frozen = (value: PersonalSwitch): PersonalSwitch =>
  Object.freeze({
    layout: value.layout === true,
    fields: value.fields === true,
    pages: value.pages === true,
    share: value.share === true,
  });
const ALL_OFF = frozen({ layout: false, fields: false, pages: false, share: false });

export interface PersonalSwitchOptions {
  /** Reads the stored values; default `platformApi().personal_switch()`. */
  read?: () => Promise<PersonalSwitch>;
  readTimeoutMs?: number;
}

/** What `read` answers, or a throw when it takes longer than `ms`. */
async function within<T>(read: () => Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      read(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('the switch was not read in time')), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** A reader with a memory of its own; `now` is the time in milliseconds. It never throws. */
export function personalSwitchReader(
  options: PersonalSwitchOptions = {},
): (now?: number) => Promise<PersonalSwitch> {
  const read = options.read ?? (async () => platformApi().personal_switch());
  const timeout = options.readTimeoutMs ?? READ_TIMEOUT_MS;
  /** The last values read, and when their read began (they may be as old as that). */
  let known: { value: PersonalSwitch; at: number } | null = null;
  let reading: Promise<PersonalSwitch | null> | null = null;

  /** The last values while they are younger than `ms`; a clock that went back makes them too old. */
  const knownWithin = (now: number, ms: number): PersonalSwitch | null => {
    if (known === null) return null;
    const age = now - known.at;
    return age >= 0 && age < ms ? known.value : null;
  };
  /** One read; null when it failed. */
  const readOnce = async (at: number): Promise<PersonalSwitch | null> => {
    try {
      const value = frozen(await within(read, timeout));
      known = { value, at };
      return value;
    } catch {
      return null;
    } finally {
      reading = null;
    }
  };

  return async (now = Date.now()) => {
    const cached = knownWithin(now, CACHE_MS);
    if (cached !== null) return cached;
    const asked = Date.now();
    reading ??= readOnce(now);
    const value = await reading;
    if (value !== null) return value;
    // The wait for the failed read counts too: the last values may have become too old meanwhile.
    const waited = Math.max(0, Date.now() - asked);
    return knownWithin(now + waited, LAST_KNOWN_MS) ?? ALL_OFF;
  };
}

const processReader = personalSwitchReader();
let forced: PersonalSwitch | null = null;

/** Tests only, through `usePersonalSwitch` of `testing.ts`: a fixed answer, or null to read. */
export function setPersonalSwitchForTests(value: PersonalSwitch | null): void {
  forced = value === null ? null : frozen(value);
}

/** What staff let work for everyone, as this process knows it. */
export const personalSwitch = async (now?: number): Promise<PersonalSwitch> =>
  forced ?? processReader(now);
