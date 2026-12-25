// What the pages read, under one key, and how a change makes them read again.
import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { api, queryClient } from '../../../../api';

export type InboxSettings = Awaited<ReturnType<typeof api.inbox.settings.get>>;

/** Everything the setup pages read of the inbox stands under this key. */
export const INBOX_KEY = ['inbox'] as const;

export const inboxSettingsQuery = () => ({
  queryKey: [...INBOX_KEY, 'settings'],
  queryFn: () => api.inbox.settings.get(),
});

/**
 * The options every page reads with: the route's loader put the fresh answer, or its error, in the
 * app's client before the page showed, so mounting asks nothing again.
 */
export const AS_LOADED = { refetchOnMount: false, retryOnMount: false } as const;

/**
 * Reads a list again; false when it could not be read. Without a connection the query library holds
 * the reading back and answers at once: that is no reading either.
 */
export async function readAgain(queryKey: QueryKey): Promise<boolean> {
  try {
    await queryClient.refetchQueries({ queryKey, exact: true }, { throwOnError: true });
  } catch {
    return false;
  }
  return queryClient.getQueryState(queryKey)?.fetchStatus !== 'paused';
}

/**
 * Reads the inbox again after a change: in the app's client, where the pages read, and in the page
 * runtime's, where blocks may. Binding also moves the version of the AI settings, so all of it.
 */
export const refreshInbox = (runtime: QueryClient) =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: INBOX_KEY }),
    runtime === queryClient ? undefined : runtime.invalidateQueries({ queryKey: INBOX_KEY }),
  ]);
