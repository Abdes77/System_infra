// How many accounts a platform may hold, by the defaults and by what staff stored under the key
// `capacity` (Q41.2209). Pure: the caller reads the stored value and logs what is broken.
import { z } from 'zod';
import type { BuiltAdsPlatform } from '../transport/platforms.ts';
import { CAPACITY_DEFAULTS, type CapacityNumbers } from './defaults.ts';

export interface CapacitySetting extends CapacityNumbers {
  /** false: everybody gets a place; the limit is still worked out and counted against. */
  on: boolean;
  /** Tenants that pass a full platform. */
  passes: readonly string[];
}

const amount = z.number().int().min(0).max(1_000_000);
/** The members of one platform's row. `perAccountDaily` is divided by, so 0 is broken. */
const MEMBERS = {
  on: z.boolean(),
  accounts: amount,
  forms: amount,
  dailyRequests: amount,
  perAccountDaily: amount.min(1),
  passes: z.array(z.uuid()).max(100),
};
const row = z.strictObject(MEMBERS).partial().optional();

/** What staff may store under the key `capacity`: per platform, each member optional. */
export const capacitySchema: z.ZodType = z.strictObject({
  google: row,
  meta: row,
  microsoft: row,
  tiktok: row,
  linkedin: row,
} satisfies Record<BuiltAdsPlatform, typeof row>);

/** A table as JSON gives it: no list, no null, no object of a class. */
function isTable(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * The setting in force for one platform. A member that is not set has the default; a broken one counts
 * as not set and is named in `broken` as `<platform>.<member>`, the whole row or value as `<platform>`.
 * A member whose name is no plain word is named `<platform>.?`, so that no id reaches a log line.
 */
export function capacityOf(
  platform: BuiltAdsPlatform,
  stored: unknown,
): { setting: CapacitySetting; broken: string[] } {
  const setting: CapacitySetting = { on: true, ...CAPACITY_DEFAULTS[platform], passes: [] };
  const broken: string[] = [];
  if (stored === undefined) return { setting, broken };
  if (!isTable(stored)) return { setting, broken: [platform] };
  const given = Object.hasOwn(stored, platform) ? stored[platform] : undefined;
  if (given === undefined) return { setting, broken };
  if (!isTable(given)) return { setting, broken: [platform] };
  for (const [key, value] of Object.entries(given)) {
    if (value === undefined) continue;
    const member = Object.hasOwn(MEMBERS, key) ? MEMBERS[key as keyof typeof MEMBERS] : null;
    const read = member?.safeParse(value);
    if (read?.success) Object.assign(setting, { [key]: read.data });
    else broken.push(`${platform}.${/^[A-Za-z]{1,30}$/.test(key) ? key : '?'}`);
  }
  return { setting, broken };
}

/** The smaller of `accounts` and `dailyRequests / perAccountDaily`, rounded down. */
export function accountLimit(setting: CapacityNumbers): number {
  const { accounts, dailyRequests, perAccountDaily } = setting;
  if (dailyRequests === null || perAccountDaily === null) return accounts;
  return Math.min(accounts, Math.floor(dailyRequests / perAccountDaily));
}
