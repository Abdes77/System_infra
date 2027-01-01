// The views of the modules, the part that is loaded when the first one is needed (`../modules.ts` is in
// the shell of the app and loads it, with the catalogue): which view is this person's, what is asked
// for it, and how its answers are read and stay fresh. They are read again like the record lists:
// every 30 s, with the change feed every 60 s, because the feed names no view.
import {
  type DataNeed,
  knownViewQuery,
  MODULE_ROW_UNAVAILABLE,
  MODULE_ROWS_UNAVAILABLE,
  type ModuleOneState,
  type ModuleRow,
  type ModuleRowQuery,
  type ModuleRowsQuery,
  type ModuleRowsState,
  type ViewInfo,
} from '@erp/blocks';
import type { CatalogueView } from '@erp/module-registry/catalogue';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { AHEAD, PREFETCH_STALE_MS } from '../ahead.ts';
import {
  feedPolling,
  NEWEST_FEED_MS,
  nextPage,
  type OwnCache,
  POLL_MS,
  pollEvery,
  refuses,
} from '../cache.ts';
import { RuntimeDataError, toDataError } from '../errors.ts';
import { MODULE_NOT_ASKED_KEY, moduleQueryKey } from '../keys.ts';
import type { Call, ModuleNames, Rights, ViewAhead, ViewsInput } from '../modules.ts';
import { askFor } from '../own.ts';

// ---------- the answers ----------

/** What a view of kind `rows` answers; without a `nextCursor` this is the last page. */
interface RowsAnswer {
  rows: ModuleRow[];
  nextCursor: string | null;
  hidden: string[];
  truncated?: true;
}
interface OneAnswer {
  row: ModuleRow | null;
  hidden: string[];
}

const isRow = (row: Partial<ModuleRow> | null | undefined): boolean =>
  typeof row?.id === 'string' && typeof row.values === 'object' && row.values !== null;

/** `answer`, unless it is none of a view: a wrong one is an error of the read, not of the block. */
function checked<T extends { hidden: string[] }>(
  answer: unknown,
  fits: (given: Partial<T>) => boolean,
): T {
  const given = (answer ?? {}) as Partial<T>;
  if (Array.isArray(given.hidden) && fits(given)) return given as T;
  throw new RuntimeDataError('UNKNOWN', 'The answer is not one of a view');
}

/** The view `name` if this person may use it. It is comfort: the server refuses on its own. */
function viewFor(
  names: ModuleNames,
  name: string,
  { features, grants }: Rights,
): CatalogueView | null {
  const entry = names.get(name);
  if (!entry || entry.kind === 'operation' || entry.retired) return null;
  const { feature = '', grant } = entry;
  const granted = grant === undefined || [grant].flat().some((key) => grants?.[key] === true);
  return granted && features.includes(feature) ? entry : null;
}

type ViewKey = ReturnType<typeof moduleQueryKey>;

/** `call`, by which what the user before began is not sent as the next one's. */
function callFor(call: Call, cache: OwnCache): Call {
  const ask = askFor(cache);
  return (procedure, input) => ask(() => call(procedure, input));
}

// The options of the two reads, shared by the hooks and by the reading ahead.

const rowsOptions = (call: Call, procedure: string, queryKey: ViewKey) => ({
  queryKey,
  initialPageParam: undefined as string | undefined,
  queryFn: async ({ pageParam: cursor }: { pageParam: string | undefined }) => {
    const [, , , params, filter, sort, limit] = queryKey;
    const answer = await call(procedure, {
      params,
      ...(filter && { filter }),
      ...(sort && { sort }),
      ...(limit !== null && { limit }),
      ...(cursor && { cursor }),
    });
    return checked<RowsAnswer>(answer, ({ rows }) => !!rows?.every?.(isRow));
  },
  getNextPageParam: ({ nextCursor }: RowsAnswer) => nextCursor || undefined,
});

const oneOptions = (call: Call, procedure: string, queryKey: ViewKey) => ({
  queryKey,
  queryFn: async () => {
    const answer = await call(procedure, { params: queryKey[3] });
    return checked<OneAnswer>(answer, ({ row }) => row === null || isRow(row));
  },
});

/**
 * The first read of a view a page declares, under the key its hook reads; null for a view that is not
 * for this person or of the other kind.
 */
export function viewRead(
  { call: send, client, cache, tenantId, ...rights }: ViewsInput,
  names: ModuleNames,
  need: Extract<DataNeed, { source: 'module' }>,
): ViewAhead | null {
  const call = callFor(send, cache);
  const entry = viewFor(names, need.view, rights);
  const paged = need.kind === 'list';
  if (entry?.kind !== (paged ? 'rows' : 'one')) return null;
  const { procedure, columns } = entry;
  const { view, params = {}, limit } = need;
  const queryKey = moduleQueryKey(tenantId, {
    view,
    params,
    ...(paged && knownViewQuery(columns, { ...need, pageSize: limit })),
  });
  return {
    queryKey,
    read: (staleTime) =>
      paged
        ? client.prefetchInfiniteQuery({
            ...rowsOptions(call, procedure, queryKey),
            ...AHEAD,
            staleTime,
          })
        : client.prefetchQuery({
            ...oneOptions(call, procedure, queryKey),
            ...AHEAD,
            staleTime,
          }),
  };
}

// ---------- the member ----------

/** What of the member `modules` needs a view; its hooks are given a query, never null. */
export function createViews(input: ViewsInput, names: ModuleNames) {
  const { tenantId, client } = input;
  const call = callFor(input.call, input.cache);

  /** The view a hook asks; one of the other kind is as unknown to it as a wrong name. */
  function asked({ view }: ModuleRowQuery, kind: CatalogueView['kind']): CatalogueView | null {
    const entry = viewFor(names, view, input);
    return entry?.kind === kind ? entry : null;
  }

  /** How an answer stays fresh. What is refused, or not paid for (402), is not asked on and on. */
  const FRESH = {
    refetchOnWindowFocus: true,
    // What was read ahead a moment ago is the answer of the block that is drawn now.
    refetchOnMount: ({ state }: { state: { isInvalidated: boolean; dataUpdatedAt: number } }) =>
      state.isInvalidated || Date.now() - state.dataUpdatedAt >= PREFETCH_STALE_MS,
    refetchInterval: ({ state: { error } }: { state: { error: unknown } }) =>
      refuses(error) || (error as { status?: unknown } | null)?.status === 402
        ? false
        : pollEvery(client, feedPolling(client) ? NEWEST_FEED_MS : POLL_MS),
  };

  const infos = new Map<string, ViewInfo>();

  return {
    view(name: string): ViewInfo | null {
      const entry = viewFor(names, name, input);
      if (!entry) return null;
      let info = infos.get(name);
      if (!info) {
        const { kind, labelKey, title, columns, params } = entry;
        info = { name, kind, labelKey, title, columns, ...(params && { params }) };
        infos.set(name, info);
      }
      return info;
    },

    // `useUnread` and `useUnreadOne` of `../modules.ts` run the same React hooks in the same order, with
    // as many dependencies: a block that is drawn goes from those to these, and back.
    useRows(query: ModuleRowsQuery): ModuleRowsState {
      const entry = asked(query, 'rows');
      const queryKey = moduleQueryKey(tenantId, query);
      const { status, data, error, hasNextPage, isFetchingNextPage, fetchNextPage, refetch } =
        useInfiniteQuery({
          ...FRESH,
          ...rowsOptions(call, entry?.procedure ?? '', queryKey),
          queryKey: entry ? queryKey : MODULE_NOT_ASKED_KEY,
          enabled: entry !== null,
        });
      // The same objects while nothing changed, so a block's effects do not run again.
      const read = useMemo(() => {
        const pages = data?.pages ?? [];
        return {
          rows: pages.flatMap((page) => page.rows),
          hidden: [...new Set(pages.flatMap((page) => page.hidden))],
          ...(pages.some((page) => page.truncated) && { truncated: true as const }),
        };
      }, [data]);
      return useMemo<ModuleRowsState>(
        () =>
          entry
            ? {
                ...read,
                status,
                error: error ? toDataError(error) : null,
                hasMore: hasNextPage,
                loadMore: () => {
                  if (hasNextPage && !isFetchingNextPage) nextPage(client, queryKey, fetchNextPage);
                },
                refetch: () => void refetch(),
              }
            : MODULE_ROWS_UNAVAILABLE,
        [entry, read, status, error, hasNextPage, isFetchingNextPage, refetch],
      );
    },

    useOne(query: ModuleRowQuery): ModuleOneState {
      const entry = asked(query, 'one');
      const queryKey = moduleQueryKey(tenantId, query);
      const { status, data, error, refetch } = useQuery({
        ...FRESH,
        ...oneOptions(call, entry?.procedure ?? '', queryKey),
        queryKey: entry ? queryKey : MODULE_NOT_ASKED_KEY,
        enabled: entry !== null,
      });
      return useMemo<ModuleOneState>(
        () =>
          entry
            ? {
                status,
                row: data?.row ?? null,
                hidden: data?.hidden ?? [],
                error: error ? toDataError(error) : null,
                refetch: () => void refetch(),
              }
            : MODULE_ROW_UNAVAILABLE,
        [entry, status, data, error, refetch],
      );
    },
  };
}
