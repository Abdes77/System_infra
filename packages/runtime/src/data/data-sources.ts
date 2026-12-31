// The rows of data sources in the data layer (docs/design/part-09.md 2.40 and 4.6): `useRows` is
// the query of `dataSources.rows`. Every new read may cost an outside call, so there is no
// polling, no repeat of a failed read and no re-read on focus or reconnect; a block that mounts,
// or `refetch`, asks again, and the server answers from its cache when it may. The cache key is
// not under `records` (`keys.ts`).
import { type BlockRuntime, DATA_SOURCE_UNAVAILABLE, type DataSourceRowsState } from '@erp/blocks';
import type { ResolvedDataSource } from '@erp/config';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { toDataError } from './errors.ts';
import { dataSourceKey } from './keys.ts';
import type { RuntimeApi } from './RuntimeDataProvider.tsx';

/** The `dataSources` procedure the runtime calls. */
export type DataSourcesApi = NonNullable<RuntimeApi['dataSources']>;
type RowsOutput = Awaited<ReturnType<DataSourcesApi['rows']>>;

// The hook's columns and rows and the contract's are the same type both ways: `pnpm typecheck`
// fails on a drift.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Answered = 'columns' | 'rows' | 'truncated';
export const DATA_SOURCE_ROWS_MATCH_CONTRACT: Same<
  Pick<DataSourceRowsState, Answered>,
  Pick<RowsOutput, Answered>
> = true;

const NO_COLUMNS: DataSourceRowsState['columns'] = [];
const NO_ROWS: DataSourceRowsState['rows'] = [];

/** The member `dataSources` of the runtime, over `dataSources.rows`. */
export function createDataSourcesAccess(
  api: DataSourcesApi,
  tenantId: string,
  list: readonly ResolvedDataSource[],
): NonNullable<BlockRuntime['dataSources']> {
  const listed = new Set(list.map((d) => d.id));
  return {
    list,
    useRows(dataSourceId, params) {
      const known = listed.has(dataSourceId);
      const key = dataSourceKey(tenantId, dataSourceId, params);
      const { status, data, error, refetch } = useQuery({
        queryKey: key,
        enabled: known,
        queryFn: (): Promise<RowsOutput> => api.rows({ dataSourceId, params: key[3] }),
        retry: false,
        refetchInterval: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      });
      // The same object while nothing changed, so a block's effects do not run again.
      return useMemo<DataSourceRowsState>(
        () =>
          known
            ? {
                status,
                columns: data?.columns ?? NO_COLUMNS,
                rows: data?.rows ?? NO_ROWS,
                truncated: data?.truncated ?? false,
                fetchedAt: data?.fetchedAt ?? null,
                error: error ? toDataError(error) : null,
                // A read on its way is waited for, not started a second time.
                refetch: () => void refetch({ cancelRefetch: false }),
              }
            : DATA_SOURCE_UNAVAILABLE,
        [known, status, data, error, refetch],
      );
    },
  };
}
