// Money in the browser (design part 14, 4.4 "Runtime"): the invalidation of the two money queries
// by a `money.*` change made in this browser. The queries themselves are in `queries.ts`.
import type { QueryClient } from '@tanstack/react-query';
import { moneyKey } from './keys.ts';

/**
 * Marks the money queries of the tenant stale (both are read again when a block uses them), and
 * the converted totals with them: a changed rate or currency list changes what they show. Totals
 * without `convert` are not touched.
 */
export function invalidateMoney(client: QueryClient, tenantId: string): void {
  void client.invalidateQueries({ queryKey: moneyKey(tenantId) });
  void client.invalidateQueries({
    queryKey: ['records', tenantId],
    predicate: (query) => {
      const key = query.queryKey;
      const shape = key[4] as { convert?: unknown } | undefined;
      return key[3] === 'totals' && shape?.convert !== undefined;
    },
  });
}

/** The first member of the key of a mutation that changes money: `useMutation({ mutationKey: ['money', ...] })`. */
export const MONEY_MUTATION = 'money';

/**
 * Calls `invalidateMoney` when a mutation whose key starts with `'money'` has succeeded on this
 * client (the settings pages name their mutations so). Returns the stop function.
 */
export function watchMoneyChanges(client: QueryClient, tenantId: string): () => void {
  return client.getMutationCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success') return;
    if (event.mutation.options.mutationKey?.[0] !== MONEY_MUTATION) return;
    invalidateMoney(client, tenantId);
  });
}
