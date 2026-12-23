// Fixed cases of `suggest.ts` (design part 17, D21, rule 7). Quantities are scaled by 10^6; small
// numbers are used because the arithmetic does not depend on the scale. Expected values by hand.
import type { PayablesCase } from './payables-cases.ts';

const q = (
  onHand: bigint,
  minimum: bigint,
  reorderQuantity: bigint | null,
  onOrder: bigint,
): readonly unknown[] => [{ onHand, minimum, reorderQuantity, onOrder }];

export const SUGGEST_CASES: readonly PayablesCase[] = [
  {
    why: 'suggest: needed 5 without a reorder quantity is 5',
    fn: 'suggestQuantity',
    args: q(2n, 10n, null, 3n),
    expected: { value: 5n },
  },
  {
    why: 'suggest: needed 5 below reorder quantity 20 gives 20',
    fn: 'suggestQuantity',
    args: q(2n, 10n, 20n, 3n),
    expected: { value: 20n },
  },
  {
    why: 'suggest: needed 5 above reorder quantity 4 gives 5',
    fn: 'suggestQuantity',
    args: q(2n, 10n, 4n, 3n),
    expected: { value: 5n },
  },
  {
    why: 'suggest: needed equal to reorder quantity gives it',
    fn: 'suggestQuantity',
    args: q(2n, 10n, 5n, 3n),
    expected: { value: 5n },
  },
  {
    why: 'suggest: on hand equal to minimum gives 0',
    fn: 'suggestQuantity',
    args: q(10n, 10n, 20n, 0n),
    expected: { value: 0n },
  },
  {
    why: 'suggest: on hand above minimum gives 0',
    fn: 'suggestQuantity',
    args: q(12n, 10n, 20n, 0n),
    expected: { value: 0n },
  },
  {
    why: 'suggest: covered by open orders gives 0',
    fn: 'suggestQuantity',
    args: q(2n, 10n, 20n, 8n),
    expected: { value: 0n },
  },
  {
    why: 'suggest: negative stock raises needed to 3',
    fn: 'suggestQuantity',
    args: q(-3n, 0n, null, 0n),
    expected: { value: 3n },
  },
];
