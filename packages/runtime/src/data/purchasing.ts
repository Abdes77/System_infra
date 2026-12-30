// `BlockRuntime.purchasing` (docs/design/part-17.md 4.5): what a purchase order comes to, and the six
// changes on orders and goods receipts, from `purchasing.*` of the tenant API. The read is a TanStack
// query keyed by tenant (`keys.ts`) and never part of the device copy; the changes never wait in the
// offline queue. Errors reach blocks as `BlockDataError`.
//
// `settle`, `change` and `command` have the form of the functions of the same names in
// `invoicing.ts` (T15IS13), which stand inside `createInvoicingRuntime`. Supplier invoices (T17I)
// take a file of their own beside this one.
import type { TenantContract } from '@erp/api-contract';
import type { PurchasingRuntime } from '@erp/blocks';
import { newId } from '@erp/db/id';
import type { RecordRow } from '@erp/records/model';
import type { ContractRouterClient } from '@orpc/contract';
import { hashKey, type QueryClient, type QueryKey, useQuery } from '@tanstack/react-query';
import { markFresh, type OwnCache, POLL_MS, pollEvery } from './cache.ts';
import { toDataError } from './errors.ts';
import { orderCalculationKey, orderCalculationPrefix } from './keys.ts';
import { askFor } from './own.ts';
import { type WriteRetry, withRetry } from './timeline.ts';

/** The part of `purchasing.*` the runtime calls. */
export type PurchasingApi = Pick<
  ContractRouterClient<TenantContract>['purchasing'],
  'orders' | 'receipts'
>;

export interface PurchasingRuntimeOptions {
  purchasing: PurchasingApi;
  client: QueryClient;
  /** The cache of the user the changes are of. */
  cache: OwnCache;
  tenantId: string;
  /** When a call without an answer is sent again (the record writes' rule). */
  retry: WriteRetry;
}

export function createPurchasingRuntime(options: PurchasingRuntimeOptions): PurchasingRuntime {
  const { purchasing, client, cache, tenantId, retry } = options;
  // Given up once somebody else is signed in: a block goes on with the answer (`own.ts`).
  const ask = askFor(cache);
  // Also while the change feed runs: it names records, not figures.
  const poll = () => pollEvery(client, POLL_MS);

  /**
   * A change moves the document and its lines, and a receipt its order. The runtime does not know
   * which types those are, so every record on screen is read again.
   */
  function settle(): void {
    // An answer that comes after somebody else signed in is not about what they see.
    if (!cache.mine()) return;
    const records: QueryKey = ['records', tenantId];
    for (const { queryKey } of client.getQueryCache().findAll({ queryKey: records })) {
      if (typeof queryKey[2] === 'string') markFresh(client, tenantId, queryKey[2]);
    }
    void client.invalidateQueries({ queryKey: records });
    void client.invalidateQueries({ queryKey: orderCalculationPrefix(tenantId) });
  }

  /** Settles after a failure too: a call without an answer may have been carried out. */
  async function change<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await ask(call);
    } catch (error) {
      throw toDataError(error);
    } finally {
      settle();
    }
  }

  // The command of each thing asked for that has not succeeded yet. Whoever asks for the same thing
  // again because no answer came sends the same command, so goods are counted once. After a success
  // the same input is a new intent.
  const pending = new Map<string, string>();
  // Pressing twice is one ask with one answer. As two, the first could succeed and the second lose its
  // answer, and whoever then tried again would send a new command.
  const running = new Map<string, Promise<unknown>>();
  function command<I extends object, T>(
    name: string,
    call: (input: I & { commandId: string }) => Promise<T>,
  ): (input: I) => Promise<T> {
    return (input) => {
      const intent = hashKey([name, input]);
      const same = running.get(intent) as Promise<T> | undefined;
      if (same) return same;
      const asked = change(async () => {
        const commandId = pending.get(intent) ?? newId();
        pending.set(intent, commandId);
        const answer = await withRetry(retry, () => call({ ...input, commandId }));
        pending.delete(intent);
        return answer;
      }).finally(() => running.delete(intent));
      running.set(intent, asked);
      return asked;
    };
  }

  const { orders, receipts } = purchasing;
  return {
    useOrderCalculation(orderId) {
      const reading = orderId !== null;
      const q = useQuery({
        queryKey: orderCalculationKey(tenantId, orderId ?? ''),
        queryFn: () => orders.calculate({ id: orderId as string }),
        enabled: reading,
        refetchInterval: poll,
      });
      return {
        status: reading ? q.status : 'success',
        error: reading && q.error ? toDataError(q.error) : null,
        refetch: () => {
          if (reading) void q.refetch();
        },
        calculation: (reading ? q.data : null) ?? null,
      };
    },
    placeOrder: command('place', (input) => orders.place(input) as Promise<RecordRow>),
    closeOrder: command('close', (input) => orders.close(input) as Promise<RecordRow>),
    cancelOrder: command('cancel', (input) => orders.cancel(input) as Promise<RecordRow>),
    receiptFromOrder: command('receipt', (input) => receipts.fromOrder(input)),
    postReceipt: command('post', (input) => receipts.post(input) as Promise<RecordRow>),
    reverseReceipt: command('reverse', (input) => receipts.reverse(input) as Promise<RecordRow>),
  };
}
