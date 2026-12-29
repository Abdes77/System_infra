// What a refused read does to the answers before it. `NOT_FOUND` and `FORBIDDEN` say that the user
// may not read the thing now, or that it is gone; a query keeps its last answer beside the error, so
// whoever shows an answer hides it while its query stands refused (`isRefusal(q.error)`), and reads
// with `readAfterRefusal`, so that a later failure of another kind does not bring it back.
import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { errorCodeOf } from './errors.ts';

/** Answers that say the user may not read the record now, or that it is gone. */
const UNREADABLE = new Set(['NOT_FOUND', 'FORBIDDEN']);

/** Whether `error` is an answer that the user may not read what was asked for, or that it is gone. */
export const isRefusal = (error: unknown): boolean => UNREADABLE.has(errorCodeOf(error) ?? '');

/**
 * Reads for a query that keeps its last answer. A refusal stands until a read succeeds: a read
 * that fails otherwise after it (the server is away, no network) fails with the refusal, for it
 * says nothing about whether the user may read the thing again. Any other failure is thrown as it
 * came. Takes the context of the `queryFn`.
 */
export async function readAfterRefusal<T>(
  { client, queryKey }: { client: QueryClient; queryKey: QueryKey },
  read: () => Promise<T>,
): Promise<T> {
  try {
    return await read();
  } catch (error) {
    // While a query reads again its state keeps the error of the last read: one that holds an answer
    // by itself, one a refusal emptied, or that was refused at its first read, by `followRefusals`.
    const before = client.getQueryState(queryKey)?.error;
    throw isRefusal(before) && !isRefusal(error) ? before : error;
  }
}
