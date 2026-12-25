// What staff set for managed accounts (Q41.1204), read each time and never cached. A key that is not
// set, and a stored value of the wrong form, read as the closed default: nothing opens and no money
// moves. The same forms are what a write must have (`settingSchemas`).
import { type PlatformApi, platformApi } from '@erp/db';
import { z } from 'zod';
import { MANAGED_PLATFORMS, type ManagedPlatform, PLATFORM_RULES } from './rules.ts';
import { trades } from './trades.ts';

const perPlatform = <T>(value: (platform: ManagedPlatform) => T): Record<ManagedPlatform, T> =>
  Object.fromEntries(MANAGED_PLATFORMS.map((p) => [p, value(p)])) as Record<ManagedPlatform, T>;

const TRADE_KEYS = trades().map((trade) => trade.key);
const tradeKey = z.enum(TRADE_KEYS as [string, ...string[]]);
/** The numbers `ads_slot_take` of migration 4121 reads: at most 9 digits. */
const count = z.int().min(0).max(999_999_999);
const text = (min: number, max: number) => z.string().trim().min(min).max(max);

/** Microsoft's four address lines of 35 characters, each as full as its words allow. */
function fitsLines(street: string): boolean {
  const lines: string[] = [];
  for (const word of street.trim().split(/\s+/)) {
    const longer = `${lines.at(-1)} ${word}`;
    if (lines.length > 0 && longer.length <= 35) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  return lines.length <= 4 && lines.every((line) => line.length <= 35);
}
/** Microsoft wants both for these; it takes the state as `WA` and as `US-WA`. */
const hasState = (a: { country: string; region: string; postalCode: string }): boolean =>
  !['US', 'CA'].includes(a.country) ||
  (a.postalCode !== '' && a.region.replace(`${a.country}-`, '').trim() !== '');

export const settingSchemas = {
  opening: z.strictObject({ all: z.boolean(), ...perPlatform(() => z.boolean().default(false)) }),
  slots: z.strictObject(
    perPlatform(() =>
      z.strictObject({ active: count.optional(), perWeek: count.optional() }).optional(),
    ),
  ),
  deposits: z.strictObject({ on: z.boolean() }),
  /** Never empty: nothing held would let every trade through, `other` with it. */
  heldTrades: z.array(tradeKey).min(1).max(100),
  /** Our trade to TikTok's `industry_id`: digits, longer than a JavaScript number can hold. */
  tiktokTrades: z.partialRecord(tradeKey, z.string().regex(/^(?!0+$)\d{1,32}$/)),
  /** Our own address, sent to Microsoft; the rules are that wire's. One it would refuse is not set. */
  ourAddress: z
    .strictObject({
      street: text(1, 140).refine(fitsLines),
      city: text(1, 35),
      region: text(0, 100),
      postalCode: text(0, 10),
      country: z.string().regex(/^[A-Z]{2}$/),
    })
    .refine(hasState, { path: ['region'] }),
  centerCurrency: z.string().regex(/^[A-Z]{3}$/),
  leaveAfterDays: z.int().min(1).max(3650),
  /** Who pays for an advertisement in Europe (Q41.1547). */
  ourLegalName: text(1, 512),
};

export type SettingKey = keyof typeof settingSchemas;

export interface ManagedSettings {
  opening: Record<'all' | ManagedPlatform, boolean>;
  slots: Record<ManagedPlatform, { active: number; perWeek: number }>;
  deposits: { on: boolean };
  heldTrades: string[];
  tiktokTrades: Partial<Record<string, string>> | null;
  ourAddress: z.output<typeof settingSchemas.ourAddress> | null;
  centerCurrency: string | null;
  leaveAfterDays: number;
  ourLegalName: string | null;
}

const heldByDefault = (): string[] =>
  trades()
    .filter((trade) => trade.held)
    .map((trade) => trade.key);

/** Each number for itself, the default where it cannot be read: as `ads_slot_take` counts. */
function slotsOf(stored: unknown): ManagedSettings['slots'] {
  const set = stored as Partial<Record<string, Partial<Record<string, unknown>>>> | null;
  return perPlatform((platform) => {
    const one = (member: 'active' | 'perWeek') => {
      const value = count.safeParse(set?.[platform]?.[member]);
      return value.success ? value.data : PLATFORM_RULES[platform].slots[member];
    };
    return { active: one('active'), perWeek: one('perWeek') };
  });
}

/** `value` is what the schema accepted, undefined for a key that is unset or broken. */
type Reader<K extends SettingKey> = (
  value: z.output<(typeof settingSchemas)[K]> | undefined,
  stored: unknown,
) => ManagedSettings[K];

const readers: { [K in SettingKey]: Reader<K> } = {
  opening: (value) => value ?? { all: false, ...perPlatform(() => false) },
  slots: (_value, stored) => slotsOf(stored),
  deposits: (value) => value ?? { on: false },
  // A broken list still holds the default trades, and every trade it names.
  heldTrades: (value, stored) =>
    value ?? [
      ...new Set([
        ...heldByDefault(),
        ...(Array.isArray(stored) ? TRADE_KEYS.filter((key) => stored.includes(key)) : []),
      ]),
    ],
  tiktokTrades: (value) => value ?? null,
  ourAddress: (value) => value ?? null,
  centerCurrency: (value) => value ?? null,
  leaveAfterDays: (value) => value ?? 90,
  ourLegalName: (value) => value ?? null,
};

/** The setting as it holds, from what is stored; null: nothing is. `valid`: it has the wanted form. */
export function settingOf<K extends SettingKey>(
  key: K,
  stored: unknown,
): { value: ManagedSettings[K]; valid: boolean } {
  const read = readers[key] as Reader<K>;
  if (stored === null) return { value: read(undefined, null), valid: true };
  const parsed = settingSchemas[key].safeParse(stored);
  const value = (parsed.success ? parsed.data : undefined) as Parameters<Reader<K>>[0];
  return { value: read(value, stored), valid: parsed.success };
}

export async function managedSetting<K extends SettingKey>(
  key: K,
  api: Pick<PlatformApi, 'ads_managed_setting'> = platformApi(),
): Promise<ManagedSettings[K]> {
  const { value, valid } = settingOf(key, await api.ads_managed_setting(key));
  if (!valid) console.warn('ads.managed_setting_invalid', { key });
  return value;
}
