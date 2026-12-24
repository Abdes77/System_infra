// The trades a customer can name (Q41.1205), from trades.json. `held` there is the default of the
// setting `heldTrades`. Not TADA's file of the same name, which sorts a business for the plan.
import list from './trades.json' with { type: 'json' };

export interface Trade {
  readonly key: string;
  /** A language map. */
  readonly label: Readonly<Record<string, string>>;
  readonly held: boolean;
  /** `Customer.Industry` of Microsoft. */
  readonly microsoft: string;
}

const ALL: readonly Trade[] = Object.freeze(
  list.map((trade) => Object.freeze({ ...trade, label: Object.freeze(trade.label) })),
);
const BY_KEY = new Map(ALL.map((trade) => [trade.key, trade]));

export const trades = (): readonly Trade[] => ALL;

export const tradeOf = (key: string): Trade | null => BY_KEY.get(key) ?? null;

/** A trade that is not in the list is held: nobody avoids the check with a word of their own. */
export const isHeld = (key: string, heldTrades: readonly string[]): boolean =>
  !BY_KEY.has(key) || heldTrades.includes(key);

/** TikTok's number for a trade, as staff set it; null where they set none. Never a guess. */
export function tiktokTradeOf(
  key: string,
  tiktokTrades: Readonly<Partial<Record<string, string>>> | null,
): string | null {
  if (!BY_KEY.has(key) || tiktokTrades === null || !Object.hasOwn(tiktokTrades, key)) return null;
  return tiktokTrades[key] ?? null;
}
