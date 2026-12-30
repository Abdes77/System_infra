// The keys and calls of the automation pages (`automations.*` of the staff API). After every
// change, and after a `CONFLICT`, all of `['automations']` is read again.
import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { api } from '../../api';

export { when } from '../credits/queries';

export const EVENTS_PAGE = 20;

export const automationsQuery = () =>
  queryOptions({ queryKey: ['automations', 'list'], queryFn: () => api.automations.list() });

/** The switches that are stored for one tenant, with the `rev` of each. */
export const tenantSwitchesQuery = (tenantId: string) =>
  queryOptions({
    queryKey: ['automations', 'tenantSwitches', tenantId],
    queryFn: () => api.automations.tenantSwitches({ tenantId }),
  });

/** What happened, newest first; to all automations, or to one (and one of its versions). */
export const eventsQuery = (filter: { key?: string; number?: number } = {}) =>
  infiniteQueryOptions({
    queryKey: ['automations', 'events', filter],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.automations.events({
        ...filter,
        limit: EVENTS_PAGE,
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

/** One automation with the version `number`. */
export const versionQuery = (key: string, number: number) =>
  queryOptions({
    queryKey: ['automations', 'get', key, number],
    queryFn: () => api.automations.get({ key, number }),
  });

/** What version `number` changes against the one in use. */
export const differencesQuery = (key: string, number: number) =>
  queryOptions({
    queryKey: ['automations', 'differences', key, number],
    queryFn: () => api.automations.differences({ key, number }),
  });

export const VERSIONS_PAGE = 50;

/** The versions of one automation, newest first. */
export const versionsQuery = (key: string) =>
  infiniteQueryOptions({
    queryKey: ['automations', 'versions', key],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.automations.versions({
        key,
        limit: VERSIONS_PAGE,
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

export type WriteInput = Parameters<typeof api.automations.write>[0];
export type PutBackInput = Parameters<typeof api.automations.putBack>[0];

/** `automations.write`; everything is read again after it. */
export function useWrite() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: WriteInput) => api.automations.write(input),
    onSettled: () => client.invalidateQueries({ queryKey: ['automations'] }),
  });
}

/** `automations.putBack`; a refused call reads again too, so a stale `rev` is replaced. */
export function usePutBack() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: PutBackInput) => api.automations.putBack(input),
    onSettled: () => client.invalidateQueries({ queryKey: ['automations'] }),
  });
}

export type SwitchInput = Parameters<typeof api.automations.switch>[0];

/** `automations.switch`; a refused call reads the page again too, so a stale `rev` is replaced. */
export function useSwitchChange() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: SwitchInput) => api.automations.switch(input),
    onSettled: () => client.invalidateQueries({ queryKey: ['automations'] }),
  });
}
