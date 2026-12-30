// The prepaid balance of an account, where that is the platform's hard limit (contract section 12 of track
// TADS, "Which protection"). TADM fills it for TikTok; a platform without a filler has a balance nobody knows.
import type { AdsPlatform } from '@erp/ads';
import type { TenantDb, TenantWriteTx } from '@erp/db';
import type { AdsAccountRow } from '../accounts/rows.ts';
import { noteMistake } from '../core/mistake.ts';

export interface BalanceReading {
  leftMinor: number;
  /** When the platform was asked, not when it answered: what was spent in between is not in it. */
  askedAt: string;
}

export interface BalanceFiller {
  /** Null: nobody can say; never an old value or 0 in its place. */
  read(db: TenantDb, accountId: string): Promise<BalanceReading | null>;
  /**
   * Makes the filler's own job due and asks no platform. It may be called as often as we like: the filler
   * holds its bound, one reading of an account in 10 minutes.
   */
  refresh(tx: TenantWriteTx, accountId: string): Promise<void>;
}

type Account = Pick<AdsAccountRow, 'id' | 'platform'>;

const fillers = new Map<AdsPlatform, BalanceFiller>();

/** Throws when the platform has one already. The answer takes this one away again. */
export function registerBalance(platform: AdsPlatform, filler: BalanceFiller): () => void {
  if (fillers.has(platform)) throw new Error(`registerBalance: ${platform} has one already`);
  fillers.set(platform, filler);
  return () => {
    if (fillers.get(platform) === filler) fillers.delete(platform);
  };
}

/** What an instant looks like when we wrote it: `toISOString`. */
const isInstant = (value: unknown): value is string => {
  if (typeof value !== 'string') return false;
  const at = new Date(value);
  return !Number.isNaN(at.getTime()) && at.toISOString() === value;
};

/**
 * What the filler says of this account, asked anew at each call. Null, "nobody can say": no filler, one
 * that throws, or an answer that is no amount with its instant. How old it may be is the caller's to judge.
 * A mistake raises an alarm, so never inside a transaction.
 */
export async function readBalance(
  db: TenantDb,
  { id: accountId, platform }: Account,
): Promise<BalanceReading | null> {
  const at = { tenantId: db.tenantId, platform, accountId };
  try {
    const said = (await fillers.get(platform)?.read(db, accountId)) ?? null;
    if (said === null) return null;
    const { leftMinor, askedAt } = said;
    if (Number.isSafeInteger(leftMinor) && leftMinor >= 0 && isInstant(askedAt)) {
      return { leftMinor, askedAt };
    }
    await noteMistake('balance', at);
  } catch (error) {
    await noteMistake('balance', at, error);
  }
  return null;
}

/** Asks for a new reading in the caller's transaction, which fails when the filler does. No filler: nothing. */
export async function refreshBalance(tx: TenantWriteTx, { id, platform }: Account): Promise<void> {
  await fillers.get(platform)?.refresh(tx, id);
}
