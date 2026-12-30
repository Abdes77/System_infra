// `BlockRuntime.invoicing` (docs/design/part-15.md 4.6): the figures, payments, tax codes and
// settings of invoices, and the four changes, from `invoicing.*` and `finance.tax.codes.list` of the
// tenant API. The reads are TanStack queries keyed by tenant (`keys.ts`) and never part of the device
// copy; the changes never wait in the offline queue. Errors reach blocks as `BlockDataError`.
import type { TenantContract } from '@erp/api-contract';
import type { InvoicingCalculation, InvoicingRecordedPayment, InvoicingRuntime } from '@erp/blocks';
import { newId } from '@erp/db/id';
import type { ContractRouterClient } from '@orpc/contract';
import { hashKey, type QueryClient, type QueryKey, useQuery } from '@tanstack/react-query';
import { markFresh, type OwnCache, POLL_MS, pollEvery } from './cache.ts';
import { toDataError } from './errors.ts';
import {
  calculationKey,
  calculationPrefix,
  invoicingSettingsKey,
  paymentsKey,
  paymentsPrefix,
  taxCodesKey,
} from './keys.ts';
import { askFor } from './own.ts';
import { type WriteRetry, withRetry } from './timeline.ts';

type Client = ContractRouterClient<TenantContract>;
/** The part of `invoicing.*` the runtime calls. */
export type InvoicingApi = Pick<Client['invoicing'], 'documents' | 'payments'> & {
  settings: Pick<Client['invoicing']['settings'], 'get'>;
};
type InvoicingPosting = Awaited<ReturnType<InvoicingRuntime['post']>>;
export type TaxCodesApi = Pick<Client['finance']['tax']['codes'], 'list'>;

/** How long the tax codes of a company and day are fresh: a pack changes rarely. */
export const TAX_CODES_STALE_MS = 300_000;

export interface InvoicingRuntimeOptions {
  invoicing: InvoicingApi;
  /** Only with the feature `finance.tax` and its client; without it there are no tax codes. */
  taxCodes: TaxCodesApi | undefined;
  client: QueryClient;
  /** The cache of the user the changes are of. */
  cache: OwnCache;
  tenantId: string;
  /** When a call without an answer is sent again (the record writes' rule). */
  retry: WriteRetry;
}

/** A read of one id; null reads nothing. */
function useRead<T>(
  id: string | null,
  queryKey: QueryKey,
  queryFn: (id: string) => Promise<T>,
  timing: { staleTime?: number; refetchInterval: false | (() => number | false) },
) {
  const reading = id !== null;
  const q = useQuery({
    queryKey,
    queryFn: () => queryFn(id as string),
    enabled: reading,
    ...timing,
  });
  return {
    status: reading ? q.status : ('success' as const),
    data: reading ? q.data : undefined,
    error: reading && q.error ? toDataError(q.error) : null,
    refetch: () => {
      if (reading) void q.refetch();
    },
  };
}

/** Whether the change may have been carried out all the same: no answer, or a failure on the way. */
function mayBeDone(error: unknown): boolean {
  const { code, status } = (error ?? {}) as { code?: unknown; status?: unknown };
  if (typeof status === 'number') return status >= 500 || status === 408;
  return typeof code !== 'string';
}

export function createInvoicingRuntime(options: InvoicingRuntimeOptions): InvoicingRuntime {
  const { invoicing, taxCodes, client, cache, tenantId, retry } = options;
  // Given up once somebody else is signed in: a block goes on with the answer (`own.ts`).
  const ask = askFor(cache);
  // Also while the change feed runs: it names records, not figures and payments.
  const poll = () => pollEvery(client, POLL_MS);

  /**
   * A change moves the document, its lines and tax rows, and the invoice it credits. The runtime
   * does not know which types those are, so every record on screen is read again.
   */
  function settle(): void {
    // An answer that comes after somebody else signed in is not about what they see.
    if (!cache.mine()) return;
    const records: QueryKey = ['records', tenantId];
    for (const { queryKey } of client.getQueryCache().findAll({ queryKey: records })) {
      if (typeof queryKey[2] === 'string') markFresh(client, tenantId, queryKey[2]);
    }
    void client.invalidateQueries({ queryKey: records });
    void client.invalidateQueries({ queryKey: calculationPrefix(tenantId) });
    void client.invalidateQueries({ queryKey: paymentsPrefix(tenantId) });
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

  // Each thing asked for that has not succeeded yet. Whoever asks for the same thing again because no
  // answer came sends the same command, so money is moved once. After a success the same input is a
  // new intent. `unsure`: an ask ended without saying whether the command was carried out.
  const pending = new Map<string, { commandId: string; unsure: boolean }>();
  // Pressing twice is one ask with one answer. As two, the first could succeed and the second lose its
  // answer, and whoever then tried again would send a new command.
  const running = new Map<string, Promise<unknown>>();
  function command<I extends object, T>(
    name: string,
    call: (input: I & { commandId: string }) => Promise<T>,
    /** The answer to who asked, by whether an earlier ask was `unsure`. */
    answered: (answer: T, unsure: boolean) => T = (answer) => answer,
    /** False for an answer that carried nothing out: the same input is the same command again. */
    carriedOut: (answer: T) => boolean = () => true,
  ): (input: I) => Promise<T> {
    return (input) => {
      const intent = hashKey([name, input]);
      const same = running.get(intent) as Promise<T> | undefined;
      if (same) return same;
      const asked = change(async () => {
        const command = pending.get(intent) ?? { commandId: newId(), unsure: false };
        pending.set(intent, command);
        // Of an earlier ask only: a repeat within this one is the same press of the person.
        const { commandId, unsure } = command;
        const answer = await withRetry(retry, async () => {
          try {
            return await call({ ...input, commandId });
          } catch (error) {
            if (mayBeDone(error)) command.unsure = true;
            throw error;
          }
        });
        if (carriedOut(answer)) pending.delete(intent);
        return answered(answer, unsure);
      }).finally(() => running.delete(intent));
      running.set(intent, asked);
      return asked;
    };
  }

  // The quotes under way, by document. Not a query: one is read again after every save, and each
  // question costs money. Not `change` either: it writes nothing, and is never sent twice.
  const quotes = new Map<string, Promise<InvoicingCalculation>>();
  function quoteTax(id: string): Promise<InvoicingCalculation> {
    const same = quotes.get(id);
    if (same) return same;
    const asked = ask(() => invoicing.documents.quote({ id }))
      .catch((error: unknown) => {
        throw toDataError(error);
      })
      .finally(() => quotes.delete(id));
    quotes.set(id, asked);
    return asked;
  }

  return {
    quoteTax,
    useCalculation(documentId) {
      const { data, ...state } = useRead(
        documentId,
        calculationKey(tenantId, documentId ?? ''),
        (id) => invoicing.documents.calculate({ id }),
        { refetchInterval: poll },
      );
      return { ...state, calculation: data ?? null };
    },
    usePayments(documentId) {
      const { data, ...state } = useRead(
        documentId,
        paymentsKey(tenantId, documentId ?? ''),
        (id) => invoicing.payments.list({ documentId: id }),
        { refetchInterval: poll },
      );
      return { ...state, payments: data?.payments ?? [] };
    },
    useTaxCodes(legalEntityId, day) {
      const { data, ...state } = useRead(
        taxCodes === undefined ? null : legalEntityId,
        taxCodesKey(tenantId, legalEntityId ?? '', day ?? null),
        (id) =>
          (taxCodes as TaxCodesApi).list({
            legalEntityId: id,
            ...(day === undefined ? {} : { day }),
          }),
        { staleTime: TAX_CODES_STALE_MS, refetchInterval: false },
      );
      return { ...state, codes: data?.codes ?? [] };
    },
    useSettings(legalEntityId) {
      const { data, ...state } = useRead(
        legalEntityId,
        invoicingSettingsKey(tenantId, legalEntityId ?? ''),
        (id) => invoicing.settings.get({ legalEntityId: id }),
        { refetchInterval: false },
      );
      return { ...state, settings: data ?? null };
    },
    post: command(
      'post',
      ({ expectedTotal, ...input }): Promise<InvoicingPosting> =>
        invoicing.documents.post({
          ...input,
          ...(expectedTotal === null ? {} : { expectedTotal }),
        }),
      undefined,
      // A draft that waits for the tax provider is not posted, and its command is still free.
      (answer) => !('nextAttemptAt' in answer),
    ),
    credit: command('credit', (input) => invoicing.documents.credit(input)),
    recordPayment: command(
      'payment',
      (input): Promise<InvoicingRecordedPayment> => invoicing.payments.record(input),
      (payment, unsure) => (unsure ? { ...payment, maybeEarlier: true } : payment),
    ),
    // Sent once: a repeat could not tell its own void from somebody else's (`already_voided`).
    voidPayment: (input) => change(() => invoicing.payments.void(input)),
  };
}
