import type { AccountMap } from '../../src/index.ts';

type TaxSide = 'output' | 'input' | 'reverseOutput' | 'reverseInput';

/** An `AccountMap` over plain tables: an unmapped role or tax side gives `null`. */
export function accountMap(
  roles: Record<string, string>,
  taxAccounts: Record<string, Partial<Record<TaxSide, string>>> = {},
): AccountMap {
  return {
    role: (key) => roles[key] ?? null,
    taxAccount: (taxCode, side) => taxAccounts[taxCode]?.[side] ?? null,
  };
}
