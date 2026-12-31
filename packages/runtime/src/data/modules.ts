// The modules in the data layer (design part 60, 4.3): `BlockRuntime.modules`. A block names a view;
// the catalogue of the app says which procedure answers it, what its columns are and whose it is.
// The catalogue is a file of its own and is loaded with the first use of a view, so a page that uses
// none loads nothing more: until it is there `view` answers null and the hooks are `pending`, then
// the member (and so the runtime) is a new object once. The answers are read again like the record
// lists: every 30 s, with the change feed every 60 s, because the feed names no view.
import type { ModuleViewRow } from '@erp/api-contract';
import {
  MODULE_ROW_UNAVAILABLE,
  MODULE_ROWS_UNAVAILABLE,
  type ModuleOneState,
  type ModuleRow,
  type ModuleRowQuery,
  type ModuleRowsQuery,
  type ModuleRowsState,
  type ModulesAccess,
  type ViewInfo,
} from '@erp/blocks';
import type { CatalogueEntry, CatalogueView } from '@erp/module-registry/catalogue';
import { type QueryClient, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import {
  feedPolling,
  NEWEST_FEED_MS,
  nextPage,
  type OwnCache,
  POLL_MS,
  pollEvery,
  refuses,
} from './cache.ts';
import { RuntimeDataError, toDataError } from './errors.ts';
import { MODULE_NOT_ASKED_KEY, moduleQueryKey } from './keys.ts';
import { later } from './live/later.ts';
import { askFor } from './own.ts';

// The row of the hooks and the row of the contract have the same members, also the optional ones, and
// of the same types: `pnpm typecheck` fails on a drift. What a column holds the contract leaves open
// (`unknown`), because each view has its own; the field type of the column says it.
type Same<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Members<R> = { [K in keyof R]: K extends 'values' ? keyof R[K] : Readonly<R[K]> };
export const MODULE_ROW_MATCHES_CONTRACT: Same<Members<ModuleRow>, Members<ModuleViewRow>> = true;

// ---------- the catalogue ----------

/** The entries by name: a map, so that `__proto__` is a name like any other. */
export type ModuleNames = ReadonlyMap<string, CatalogueEntry>;

const names = later(async (): Promise<ModuleNames> => {
  const { default: entries } = await import('@erp/module-registry/catalogue.json');
  // The generator wrote the file from these types; TypeScript reads `kind` in it as `string`.
  return new Map((entries as unknown as CatalogueEntry[]).map((entry) => [entry.name, entry]));
});

/** The catalogue as one drawing sees it; a new object when it came or could not be loaded. */
export interface ModuleCatalogue {
  readonly names?: ModuleNames;
  /** Why it could not be loaded. */
  readonly failed?: Error;
  /** Loads it; while a load is under way, or failed a moment ago, nothing more. */
  load(): void;
}

/** The catalogue for one provider. It loads nothing by itself. */
export function useModuleCatalogue(): ModuleCatalogue {
  const [found, setFound] = useState<Omit<ModuleCatalogue, 'load'>>({});
  return useMemo(
    () => ({
      ...found,
      load: () =>
        void names.load().then(
          // The same answer again, for the next block that asked, draws nothing.
          (got) => setFound((held) => (held.names ? held : { names: got })),
          (error: Error) => setFound((held) => (held.failed === error ? held : { failed: error })),
        ),
    }),
    [found],
  );
}

// ---------- the answers ----------

/** What a view of kind `rows` answers; without a `nextCursor` this is the last page. */
interface RowsAnswer {
  rows: ModuleRow[];
  nextCursor: string | null;
  hidden: string[];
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

// ---------- the member ----------

export interface ModulesAccessInput {
  /** `RuntimeApi.call` */
  call(procedure: string, input: unknown): Promise<unknown>;
  tenantId: string;
  /** Whose member it is: another person gets another one. */
  userId: string;
  /** The tenant's feature keys. */
  features: readonly string[];
  /** `me.grants` */
  grants: Readonly<Partial<Record<string, boolean>>>;
  client: QueryClient;
  cache: OwnCache;
  catalogue: ModuleCatalogue;
}

/** What a hook asks that is given no query. */
const NO_QUERY: ModuleRowsQuery = { view: '' };

/** The member `modules` of the runtime. */
export function createModulesAccess(input: ModulesAccessInput): ModulesAccess {
  const { call, tenantId, features, grants, client, cache, catalogue } = input;
  // What the user before began is not sent as the next one's.
  const ask = askFor(cache);

  /**
   * The view `name` if this person may use it. It is comfort: the server refuses on its own. The
   * first name that is asked for loads the catalogue.
   */
  function entryOf(name: string): CatalogueView | null {
    if (!catalogue.names) catalogue.load();
    const entry = catalogue.names?.get(name);
    if (!entry || entry.kind === 'operation' || entry.retired) return null;
    const { feature = '', grant } = entry;
    const granted = grant === undefined || [grant].flat().some((key) => grants[key] === true);
    return granted && features.includes(feature) ? entry : null;
  }

  /** The view a hook asks; one of the other kind is as unknown to it as a wrong name. */
  function asked(query: ModuleRowQuery | null, kind: CatalogueView['kind']): CatalogueView | null {
    const entry = query && entryOf(query.view);
    return entry?.kind === kind ? entry : null;
  }

  /** What a hook answers that asks nothing of the server. */
  function unasked<S extends ModuleRowsState | ModuleOneState>(none: boolean, unavailable: S): S {
    if (none) return { ...unavailable, status: 'success' };
    if (catalogue.names) return unavailable;
    if (!catalogue.failed) return { ...unavailable, status: 'pending' };
    const error = toDataError(catalogue.failed.cause);
    return { ...unavailable, status: 'error', error, refetch: catalogue.load };
  }

  /** How an answer stays fresh. What is refused, or not paid for (402), is not asked on and on. */
  const FRESH = {
    refetchOnWindowFocus: true,
    refetchInterval: ({ state: { error } }: { state: { error: unknown } }) =>
      refuses(error) || (error as { status?: unknown } | null)?.status === 402
        ? false
        : pollEvery(client, feedPolling(client) ? NEWEST_FEED_MS : POLL_MS),
  };

  const infos = new Map<string, ViewInfo>();

  return {
    view(name) {
      const entry = entryOf(name);
      if (!entry) return null;
      let info = infos.get(name);
      if (!info) {
        const { kind, labelKey, title, columns, params } = entry;
        info = { name, kind, labelKey, title, columns, ...(params && { params }) };
        infos.set(name, info);
      }
      return info;
    },

    useRows(query) {
      const entry = asked(query, 'rows');
      const queryKey = moduleQueryKey(tenantId, query ?? NO_QUERY);
      const { status, data, error, hasNextPage, isFetchingNextPage, fetchNextPage, refetch } =
        useInfiniteQuery({
          ...FRESH,
          queryKey: entry ? queryKey : MODULE_NOT_ASKED_KEY,
          enabled: entry !== null,
          initialPageParam: undefined as string | undefined,
          queryFn: async ({ pageParam: cursor }) => {
            const [, , , params, filter, sort, limit] = queryKey;
            const answer = await ask(() =>
              call(entry?.procedure ?? '', {
                params,
                ...(filter && { filter }),
                ...(sort && { sort }),
                ...(limit !== null && { limit }),
                ...(cursor && { cursor }),
              }),
            );
            return checked<RowsAnswer>(answer, ({ rows }) => !!rows?.every?.(isRow));
          },
          getNextPageParam: ({ nextCursor }) => nextCursor || undefined,
        });
      // The same objects while nothing changed, so a block's effects do not run again.
      const read = useMemo(() => {
        const pages = data?.pages ?? [];
        return {
          rows: pages.flatMap((page) => page.rows),
          hidden: [...new Set(pages.flatMap((page) => page.hidden))],
        };
      }, [data]);
      const none = query === null;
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
            : unasked(none, MODULE_ROWS_UNAVAILABLE),
        [catalogue, none, entry, read, status, error, hasNextPage, isFetchingNextPage, refetch],
      );
    },

    useOne(query) {
      const entry = asked(query, 'one');
      const queryKey = moduleQueryKey(tenantId, query ?? NO_QUERY);
      const { status, data, error, refetch } = useQuery({
        ...FRESH,
        queryKey: entry ? queryKey : MODULE_NOT_ASKED_KEY,
        enabled: entry !== null,
        queryFn: async () => {
          const answer = await ask(() => call(entry?.procedure ?? '', { params: queryKey[3] }));
          return checked<OneAnswer>(answer, ({ row }) => row === null || isRow(row));
        },
      });
      const none = query === null;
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
            : unasked(none, MODULE_ROW_UNAVAILABLE),
        [catalogue, none, entry, status, data, error, refetch],
      );
    },

    // TBLK3 fills in the operations, TBLK4 the settings.
    operation: () => null,
    run: async () => ({ status: 'unavailable' }),
    settings: () => null,
    settingsHref: () => null,
  };
}
