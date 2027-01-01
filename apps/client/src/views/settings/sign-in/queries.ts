// What the pages of the settings ask about the sign-in rules: one reading, kept in the app's client.
import type { QueryClient } from '@tanstack/react-query';
import { api, errorCode, queryClient } from '../../../api';
import type { OwnWork } from '../../../own-api';
import type { Read } from './model';

const KEY = ['signin', 'policy'] as const;

export const rulesQuery = () => ({
  queryKey: KEY,
  queryFn: () => api.signin.policyGet(),
  // A page reads them as it opens; a reading in between would change a form under the hands.
  refetchOnMount: false,
  refetchOnReconnect: false,
  retryOnMount: false,
});

export const prefetchRules = (client: QueryClient) =>
  client.prefetchQuery({ queryKey: KEY, queryFn: () => api.signin.policyGet() });
export const RULES_KEY = KEY;

/** Keeps what the server answered or accepted, for the person who asked only. */
export const keepRules = ({ cache }: OwnWork, read: Read) =>
  void cache.setQueryData<Read>(KEY, read);

/** The rules as they are now, not kept yet; undefined when they could not be read. */
export async function readRules(work: OwnWork): Promise<Read | undefined> {
  try {
    return await work.api.signin.policyGet();
  } catch (error) {
    // No longer theirs to read, or nothing to read: the page's own reading says so.
    if (['NOT_FOUND', 'FORBIDDEN'].includes(errorCode(error) ?? '') && work.cache.mine()) {
      await queryClient.refetchQueries({ queryKey: KEY });
    }
    return undefined;
  }
}
