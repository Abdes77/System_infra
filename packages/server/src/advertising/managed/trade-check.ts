// The trade check (Q41.1216): a trade that platforms examine closely waits for a person. What staff
// allowed counts for this tenant and for exactly that trade.
import { type TenantWriteTx, ValidationError } from '@erp/db';
import type { ManagedPlatform } from './rules.ts';
import { isHeld, tiktokTradeOf, tradeOf } from './trades.ts';

/** `trade_check`: staff must look at it. `trade_value`: staff must give TikTok's number for it. */
export type TradeState = 'ok' | 'trade_check' | 'trade_value';

export function tradeState(input: {
  /** The customer's trade; null, or no key of trades.json, is never ok. */
  trade: string | null;
  tradeAllowed: string | null;
  heldTrades: readonly string[];
  /** The setting as it is read: a trade without a number is not in it. */
  tiktokTrades: Readonly<Partial<Record<string, string>>> | null;
  platform: ManagedPlatform;
}): TradeState {
  const { trade, tradeAllowed, heldTrades, tiktokTrades, platform } = input;
  if (trade === null || tradeOf(trade) === null) return 'trade_check';
  if (isHeld(trade, heldTrades) && tradeAllowed !== trade) return 'trade_check';
  const numbers = tiktokTrades as Readonly<Record<string, string>> | null;
  if (platform === 'tiktok' && tiktokTradeOf(trade, numbers) === null) return 'trade_value';
  return 'ok';
}

/**
 * Staff allow this trade, in the change of the caller; it takes the place of the one allowed before.
 * Name the trade staff looked at, not the one the row holds by now. `now` is not read: the table
 * keeps no instant of it.
 */
export async function allowTrade(
  tx: TenantWriteTx,
  { trade }: { trade: string; now: string },
): Promise<void> {
  if (tradeOf(trade) === null) throw new ValidationError([{ path: 'trade', code: 'invalid' }]);
  await tx.query(
    `insert into tenant.ads_advertisers (tenant_id, trade_allowed) values ($1::uuid, $2)
     on conflict (tenant_id) do update
       set trade_allowed = excluded.trade_allowed,
           version = ads_advertisers.version + 1, updated_at = now()`,
    [tx.tenantId, trade],
  );
}
