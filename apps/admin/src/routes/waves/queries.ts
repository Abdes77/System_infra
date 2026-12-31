// The queries of `/upgrades/waves` and of one upgrade's page: the upgrades in waves
// (`rollouts.list`), one of them and its customers (`rollouts.get`, `rollouts.targets`), and what
// the form asks about customers (`tenants.list`). Templates and plans have their queries elsewhere.
import type { RolloutEntry, RolloutTargetEntry } from '@erp/api-contract-admin';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { api } from '../../api';

export const ROLLOUTS_KEY = ['rollouts'];
export const WAVES_PAGE = 20;
export const SEARCH_SHOWN = 20;
/** The open upgrade of a template is looked for on at most this many pages of 100 per state. */
const LOOK_PAGES = 5;

export const rolloutsQuery = (state: RolloutEntry['state'] | null) =>
  infiniteQueryOptions({
    queryKey: [...ROLLOUTS_KEY, 'list', state],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.rollouts.list({
        ...(state ? { state } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
        limit: WAVES_PAGE,
      }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

/** While an upgrade is open, its page reads it again this often (not in a hidden window). */
export const OPEN_POLL_MS = 5_000;
/** The states in which an upgrade can still change by itself or by somebody's action. */
const OPEN_STATES: readonly RolloutEntry['state'][] = ['planning', 'ready', 'running', 'paused'];
export const TARGETS_PAGE = 50;

export const waveQuery = (rolloutId: string) =>
  queryOptions({
    queryKey: [...ROLLOUTS_KEY, 'one', rolloutId],
    queryFn: () => api.rollouts.get({ rolloutId }),
    refetchInterval: ({ state: { data } }) =>
      data && OPEN_STATES.includes(data.state) ? OPEN_POLL_MS : false,
  });

export const waveTargetsKey = (rolloutId: string) => [...ROLLOUTS_KEY, 'targets', rolloutId];

/** The customers of one upgrade by state and wave; `planning` reads them again as the page does. */
export const waveTargetsQuery = (
  rolloutId: string,
  filter: { state?: RolloutTargetEntry['state']; wave?: number },
  planning = false,
) =>
  infiniteQueryOptions({
    queryKey: [...waveTargetsKey(rolloutId), filter.state ?? null, filter.wave ?? null],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.rollouts.targets({
        rolloutId,
        ...(filter.state ? { state: filter.state } : {}),
        ...(filter.wave === undefined ? {} : { wave: filter.wave }),
        ...(pageParam ? { cursor: pageParam } : {}),
        limit: TARGETS_PAGE,
      }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: planning ? OPEN_POLL_MS : false,
  });

/** The open upgrade in waves of a template; null when none is found. */
export async function findOpenRollout(templateId: string): Promise<RolloutEntry | null> {
  for (const state of OPEN_STATES) {
    let cursor: string | null = null;
    for (let read = 0; read < LOOK_PAGES; read += 1) {
      const page: Awaited<ReturnType<typeof api.rollouts.list>> = await api.rollouts.list({
        state,
        limit: 100,
        ...(cursor ? { cursor } : {}),
      });
      const found = page.items.find((rollout) => rollout.templateId === templateId);
      if (found) return found;
      cursor = page.nextCursor;
      if (!cursor) break;
    }
  }
  return null;
}

// Only active customers: an upgrade in waves passes over a closed one without a word, so a region
// or a choice of closed ones alone would come to nothing.

/** How many active customers a region has. */
export const countRegion = async (region: string): Promise<number> =>
  (await api.tenants.list({ region, status: 'active', limit: 1 })).total;

/** The active customers whose name or subdomain fits, and how many fit in all. */
export async function searchCustomers(search: string) {
  const { tenants, total } = await api.tenants.list({
    search,
    status: 'active',
    limit: SEARCH_SHOWN,
  });
  return {
    customers: tenants.map(({ id, name, subdomain }) => ({ id, name, subdomain })),
    total,
  };
}
