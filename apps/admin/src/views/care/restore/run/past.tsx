// The queries of the past restores of a customer; `past-view.tsx` draws them.
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { api } from '../../../../api';
import { browserZone } from '../moment';
import { isFeatureOff, runHref } from '../switch';
import { PastView } from './past-view';

const PAGE = 20;

/** Where the past runs of a customer are kept while the tab is open. */
export const pastRunsKey = (tenantId: string) => ['restore', 'past', tenantId] as const;

export function PastRuns({
  tenantId,
  opened,
  onOpen,
}: {
  tenantId: string;
  opened: string | undefined;
  onOpen: (runId: string, href: string) => void;
}) {
  const client = useQueryClient();
  const list = useInfiniteQuery({
    queryKey: pastRunsKey(tenantId),
    initialPageParam: undefined as string | undefined,
    // Always with the customer: without one the server lists the runs of every customer.
    queryFn: ({ pageParam }) =>
      api.tenantRestore.list({
        tenantId,
        limit: PAGE,
        ...(pageParam === undefined ? {} : { cursor: pageParam }),
      }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    gcTime: 0,
  });
  // Somebody switched restoring off since: the customer is read again, and the tab says so.
  const off = isFeatureOff(list.error);
  useEffect(() => {
    if (off) void client.invalidateQueries({ queryKey: ['tenants', 'overrides', tenantId] });
  }, [off, tenantId, client]);
  return (
    <PastView
      list={{
        data: list.data?.pages.flatMap((page) => page.rows),
        error: list.error,
        // Switched off since: that refusal says nothing about the role, and the list stays.
        isError: list.isError && !(off && list.data !== undefined),
        refetch: list.refetch,
      }}
      stale={list.isRefetchError}
      zone={browserZone()}
      opened={opened}
      hrefOf={(runId) => runHref(tenantId, runId)}
      onOpen={onOpen}
      more={
        list.hasNextPage
          ? {
              busy: list.isFetchingNextPage,
              failed: list.isFetchNextPageError,
              onLoad: () => void list.fetchNextPage(),
            }
          : null
      }
    />
  );
}
