// The query options of the four reads, shared by the hooks of `RuntimeDataProvider` and by the
// prefetch of a page: both must use the same keys and functions, or a prefetched answer would
// not be the one a block finds in the cache.
//
// With offline use (`offline`, or a client `serveOffline` was called for) a read the server gave
// no answer to is answered by what this device holds (docs/design/part-21.md 2.13): the cache's
// data of the key, the device copy's entry of the key, the type's working set, else the error
// `OFFLINE`; totals only by the cache. The changes waiting in the queue are laid over an answer by
// the `select` of the hooks (`RuntimeDataProvider`), so the cache holds the answer itself.
import type { RecordsQuery, TotalsQuery } from '@erp/blocks';
import type { RecordRow } from '@erp/records/model';
import {
  infiniteQueryOptions,
  type QueryClient,
  type QueryKey,
  queryOptions,
} from '@tanstack/react-query';
import { answerLabels, answerList, answerRecord } from '../offline/local.ts';
import type { PendingView } from '../offline/overlay.ts';
import type { OfflineRuntime } from '../offline-app/runtime.ts';
import {
  hasEnded,
  isDoubted,
  isFresh,
  isWithheld,
  noteLocalAnswer,
  noteServerError,
  offlineOf,
  queryOf,
  wasRefused,
} from './cache.ts';
import { endedWithoutAnswer, OfflineError } from './errors.ts';
import {
  labelsKey,
  listKey,
  moneyContextKey,
  moneyRatesKey,
  recordKey,
  totalsKey,
} from './keys.ts';
import type { ListData, ListPage } from './optimistic.ts';
import type { RuntimeApi } from './RuntimeDataProvider.tsx';

/** What the query functions use of their context; a caller outside React Query may give none. */
interface ReadContext {
  client?: QueryClient;
}

/** One read: how the server is asked, and what may answer in its place. */
interface Read<T> {
  key: QueryKey;
  ask(): Promise<T>;
  /** The part of the cache's data of the key that answers this read. */
  cached(data: unknown): T | undefined;
  /** What the device's stores answer; asked only while the window is open. */
  device?(offline: OfflineRuntime): Promise<T | undefined>;
}

function answer<T>(
  context: ReadContext | undefined,
  given: OfflineRuntime | undefined,
  read: Read<T>,
): Promise<T> {
  const client = context?.client;
  const offline = given ?? (client ? offlineOf(client) : undefined);
  return offline ? answerWithOffline(client, offline, read) : read.ask();
}

async function answerWithOffline<T>(
  client: QueryClient | undefined,
  offline: OfflineRuntime,
  read: Read<T>,
): Promise<T> {
  const { connection, source } = offline;
  const query = client ? queryOf(client, read.key) : undefined;
  // This fetch, and not one that replaced it meanwhile.
  const fetch = query?.promise;
  /** The server's answer; `undefined` when the request ended without one. */
  const server = async (): Promise<T | undefined> => {
    try {
      return await read.ask();
    } catch (error) {
      if (endedWithoutAnswer(error)) {
        connection.reportFailure(error);
        return undefined;
      }
      if (query) noteServerError(query, error);
      throw error;
    }
  };
  const held = (): T | undefined =>
    query && query.state.data !== undefined && !isWithheld(query, offline) && !isDoubted(query)
      ? read.cached(query.state.data)
      : undefined;

  if (connection.state() !== 'offline') {
    const answered = await server();
    if (answered !== undefined) return answered;
  }
  // The window is open, and offline use was not taken away since this read began.
  const mayAnswer = () => source.open() && !hasEnded(offline);
  let found = held();
  // After a refusal, of this read or of a related one, the device's copy is from before it.
  const refused = () => query !== undefined && (wasRefused(query) || isDoubted(query));
  if (found === undefined && read.device && mayAnswer() && !refused()) {
    const away = connection.state() === 'offline';
    const stored = await read.device(offline);
    // The connection returned, or offline use ended, while the store was read: the re-read that
    // started joined this one.
    if ((away && connection.state() !== 'offline') || hasEnded(offline)) {
      const answered = await server();
      if (answered !== undefined) return answered;
    }
    // The server's row may have come into the cache meanwhile (a queued change that was sent),
    // and the window may have closed.
    found = held();
    if (found === undefined && stored !== undefined && mayAnswer() && !refused()) {
      if (query) noteLocalAnswer(query, fetch, true);
      return stored;
    }
  }
  if (found === undefined) throw new OfflineError();
  if (query) noteLocalAnswer(query, fetch, false);
  return found;
}

/** What a store of the device answers; one that fails has no answer. */
const quiet = <T>(asked: Promise<T>): Promise<T | undefined> => asked.catch(() => undefined);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The first page of a stored list (the device copy keeps no other). */
function storedPage(value: unknown): ListPage | undefined {
  const page = isObject(value) && Array.isArray(value.pages) ? value.pages[0] : undefined;
  return isObject(page) && Array.isArray(page.rows) ? (page as unknown as ListPage) : undefined;
}

export const listOptions = (
  api: RuntimeApi,
  tenantId: string,
  query: RecordsQuery,
  offline?: OfflineRuntime,
) => {
  const key = listKey(tenantId, query);
  return infiniteQueryOptions({
    queryKey: key,
    initialPageParam: undefined as string | undefined,
    // The context is passed on whole: a copy of it would read its `signal`, by which React Query
    // takes the read for one that can be aborted.
    queryFn: (context): Promise<ListPage> => {
      const { pageParam } = context;
      return answer<ListPage>(context, offline, {
        key,
        ask: () =>
          api.records.list({
            typeId: query.typeId,
            ...(query.filter ? { filter: query.filter } : {}),
            ...(query.sort ? { sort: query.sort } : {}),
            ...(query.limit !== undefined ? { limit: query.limit } : {}),
            ...(pageParam ? { cursor: pageParam } : {}),
          }) as Promise<ListPage>,
        cached: (data) => {
          const { pages, pageParams } = data as ListData;
          return pages[pageParams.findIndex((p) => (p ?? undefined) === (pageParam ?? undefined))];
        },
        device: async ({ source }) => {
          // The device holds no page after the first: it cannot follow the server's cursor.
          if (pageParam) return undefined;
          const page = storedPage(await quiet(source.stored(key)));
          if (page) return page;
          const type = source.type(query.typeId);
          const rows = await quiet(source.workingSet(query.typeId));
          return rows && type ? answerList(rows, query, source.scope(), type) : undefined;
        },
      });
    },
    getNextPageParam: (last: ListPage) => last.nextCursor ?? undefined,
  });
};

export const recordOptions = (
  api: RuntimeApi,
  tenantId: string,
  typeId: string,
  id: string,
  offline?: OfflineRuntime,
) => {
  const key = recordKey(tenantId, typeId, id);
  return queryOptions({
    queryKey: key,
    queryFn: (context?: ReadContext): Promise<RecordRow | null> =>
      answer<RecordRow | null>(context, offline, {
        key,
        ask: async () => (await api.records.get({ typeId, id })) as RecordRow | null,
        cached: (data) => data as RecordRow | null,
        device: async (runtime) => {
          const stored = await quiet(runtime.source.stored(key));
          if (isObject(stored) && stored.id === id) return stored as unknown as RecordRow;
          const rows = await quiet(runtime.source.workingSet(typeId));
          const row = rows ? answerRecord(rows, id) : null;
          if (row) return row;
          // A record made or removed on this device: the overlay says what it is.
          return madeOrRemoved(runtime.pending(), typeId, id) ? null : undefined;
        },
      }),
  });
};

/** True when the queue alone says what the record is. */
function madeOrRemoved(pending: PendingView, typeId: string, id: string): boolean {
  const type = pending.get(typeId);
  return type !== undefined && (type.created.has(id) || type.removed.has(id));
}

/** The labels of records (`records.labels`): the text of each id that has one. */
export const labelsOptions = (
  api: RuntimeApi,
  tenantId: string,
  typeId: string,
  ids: readonly string[],
  offline?: OfflineRuntime,
) => {
  const key = labelsKey(tenantId, typeId, ids);
  return queryOptions({
    queryKey: key,
    queryFn: (context?: ReadContext): Promise<Record<string, string>> =>
      answer<Record<string, string>>(context, offline, {
        key,
        ask: () => api.records.labels({ typeId, ids: [...new Set(ids)] }),
        cached: (data) => data as Record<string, string>,
        device: async (runtime) => {
          const { source } = runtime;
          const stored = await quiet(source.stored(key));
          if (isObject(stored)) return stored as Record<string, string>;
          const rows = await quiet(source.workingSet(typeId));
          if (rows) return answerLabels(rows, ids, source.labelFieldId(typeId) ?? undefined);
          const pending = runtime.pending();
          return ids.every((id) => madeOrRemoved(pending, typeId, id)) ? {} : undefined;
        },
      }),
  });
};

/**
 * Within 5 seconds after an own write settled on the type (`markFresh`) the total is asked with
 * `fresh: true`, so the server computes it anew instead of answering from its memory; the key
 * stays the same. A total is never kept on the device, so without an answer of the server only the
 * cache has one.
 */
export const totalsOptions = (
  api: RuntimeApi,
  tenantId: string,
  asked: TotalsQuery,
  features?: readonly string[],
  offline?: OfflineRuntime,
) => {
  const query = withConvertRule(asked, features);
  type Totals = Awaited<ReturnType<RuntimeApi['records']['totals']>>;
  const key = totalsKey(tenantId, query);
  return queryOptions({
    queryKey: key,
    // A caller outside React Query (a test, a prefetch helper) may call this without the
    // context; with no client there is no own-write window, so the server's memory may answer.
    queryFn: (context?: ReadContext): Promise<Totals> =>
      answer<Totals>(context, offline, {
        key,
        ask: () =>
          api.records.totals({
            typeId: query.typeId,
            ...(query.filter ? { filter: query.filter } : {}),
            ...(query.groupBy ? { groupBy: query.groupBy } : {}),
            ...(query.thenBy ? { thenBy: query.thenBy } : {}),
            measures: query.measures,
            ...(query.convert ? { convert: query.convert } : {}),
            ...(context?.client && isFresh(context.client, tenantId, query.typeId)
              ? { fresh: true }
              : {}),
          }),
        cached: (data) => data as Totals,
      }),
  });
};

/** The feature that lets a total be converted to one currency (design part 14, 4.4). */
export const CURRENCIES_FEATURE = 'money.currencies';

/**
 * The query that is sent: `convert` stays only for a tenant with the feature `money.currencies`;
 * `features` left out means the caller knows no features and `convert` is dropped as well.
 */
export function withConvertRule(query: TotalsQuery, features?: readonly string[]): TotalsQuery {
  if (!query.convert || features?.includes(CURRENCIES_FEATURE)) return query;
  const { convert: _dropped, ...rest } = query;
  return rest;
}

/** Fresh for five minutes; changes of `money.*` made in this browser invalidate it. */
export const MONEY_CONTEXT_STALE_MS = 5 * 60_000;
/** Fresh for one hour (reference rates change once a working day). */
export const MONEY_RATES_STALE_MS = 60 * 60_000;

export const moneyContextOptions = (api: RuntimeApi, tenantId: string) =>
  queryOptions({
    queryKey: moneyContextKey(tenantId),
    staleTime: MONEY_CONTEXT_STALE_MS,
    // The reads of money change rarely and by own writes; no polling.
    refetchInterval: false,
    queryFn: async () => {
      if (!api.money) throw new Error('The client has no money.context');
      return api.money.context();
    },
  });

export const moneyRatesOptions = (api: RuntimeApi, tenantId: string) =>
  queryOptions({
    queryKey: moneyRatesKey(tenantId),
    staleTime: MONEY_RATES_STALE_MS,
    refetchInterval: false,
    queryFn: async () => {
      if (!api.money?.rates) throw new Error('The client has no money.rates.table');
      return api.money.rates.table();
    },
  });
