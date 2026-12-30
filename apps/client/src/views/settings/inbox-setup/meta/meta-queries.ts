// The connections as the setup pages of the inbox read them, and reading again after a change.
import type { QueryClient } from '@tanstack/react-query';
import { api, queryClient } from '../../../../api';
import { INBOX_KEY, refreshInbox } from '../parts/queries';

export const connectionsQuery = () => ({
  queryKey: [...INBOX_KEY, 'connections'],
  queryFn: () => api.connections.list(),
});

/** The inbox's readings, and the list of the Connections page. */
export const refreshConnected = (runtime: QueryClient) =>
  Promise.all([
    refreshInbox(runtime),
    queryClient.invalidateQueries({ queryKey: ['connections'] }),
    runtime === queryClient ? undefined : runtime.invalidateQueries({ queryKey: ['connections'] }),
  ]);
