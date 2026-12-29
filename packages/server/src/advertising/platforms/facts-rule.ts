// Which changes wait while a fact about money of their platform is not confirmed (Q41.2208, 1). Pure.
// What a change does to spending is not worked out here: the core says it, and it is handed in. The
// claim (TADRS09) asks this only; it can refuse and nothing else.

/**
 * The core's word on a change; null when nobody gave it. The four words are written out because
 * `@erp/ads` is not a dependency of the server yet; its `SpendEffect` fits by shape.
 */
export type SpendWord = 'lowers' | 'raises' | 'neither' | null;

/** Kinds that pass whatever the word says: creates (always paused), bids, keywords and lead forms. */
const PASSING: ReadonlySet<string> = new Set([
  'create_campaign',
  'create_ad_group',
  'create_ad',
  'create_lead_form',
  'create_keywords',
  'add_negative_keywords',
  'set_bid',
]);

/**
 * Whether the change waits. A start always waits; a budget or an end day passes only when the core
 * says `lowers`, so a missing word, or one that is none of the four, is the strict side; a kind or a
 * status that is not named here waits.
 */
export function heldByFacts(action: { kind: string; status?: string }, effect: SpendWord): boolean {
  if (action.kind === 'set_status') {
    return action.status !== 'paused' && action.status !== 'removed';
  }
  if (action.kind === 'set_budget' || action.kind === 'set_end_day') return effect !== 'lowers';
  return !PASSING.has(action.kind);
}
