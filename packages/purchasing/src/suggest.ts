// Reorder suggestion (design part 17, D21 and rule 7). Quantities are `bigint` scaled by 10^6.

export type SuggestInput = {
  onHand: bigint;
  minimum: bigint;
  reorderQuantity: bigint | null;
  onOrder: bigint;
};

/**
 * How much to reorder: `needed = minimum - onHand - onOrder`; 0 when `needed <= 0`, else the larger
 * of `needed` and the reorder quantity. A negative `onHand` raises `needed`.
 */
export function suggestQuantity(input: SuggestInput): bigint {
  const needed = input.minimum - input.onHand - input.onOrder;
  if (needed <= 0n) return 0n;
  const reorder = input.reorderQuantity ?? 0n;
  return needed > reorder ? needed : reorder;
}
