// What the pages of the company stand on (QU23.14, QU23.18), in the first load: the configuration
// they are drawn from, and the lazy entry `pages.tsx`, which holds the page runtime. What needs the
// runtime's own code is in `page-client.ts`, a part of that entry.
import type { ResolvedConfig } from '@erp/config';
import { queryOptions } from '@tanstack/react-query';
import { portalApi, queryClient } from './api';
import { meQuery } from './session';

// ---------- portal.config ----------

const CONFIG_KEY = ['portal.config'] as const;
/** How soon a configuration that could not be read is asked for again. */
const AGAIN_MS = 30_000;

/** The configuration, with the rights (`permissionsVersion`) of the person when it was asked for. */
export interface HeldConfig {
  config: ResolvedConfig;
  permissionsVersion: number | undefined;
}

/**
 * `portal.config` of the session. It holds until the person's rights change (`permissionsVersion`,
 * which every publish changes too); a failed read is tried again, and what was read before stays.
 */
export const configQuery = () =>
  queryOptions({
    queryKey: CONFIG_KEY,
    queryFn: async ({ signal }): Promise<HeldConfig> => {
      const { permissionsVersion } = queryClient.getQueryData(meQuery().queryKey) ?? {};
      const config = await portalApi.portal.config(undefined, { signal });
      return { config: config as ResolvedConfig, permissionsVersion };
    },
    staleTime: Number.POSITIVE_INFINITY,
    refetchInterval: ({ state }) => (state.status === 'error' ? AGAIN_MS : false),
  });

/** The configuration the page holds now. */
export const heldConfig = (): ResolvedConfig | undefined =>
  queryClient.getQueryData(configQuery().queryKey)?.config;

// ---------- the lazy entry ----------

export type Pages = typeof import('./pages');

let loaded: Pages | undefined;
let loading: Promise<Pages> | undefined;

/** The lazy entry when it is there. */
export const pagesNow = (): Pages | undefined => loaded;

/** Loads the lazy entry, once; a load that failed is tried again by the next call. */
export function loadPages(): Promise<Pages> {
  loading ??= import('./pages').then(
    (pages) => {
      loaded = pages;
      return pages;
    },
    (error: unknown) => {
      loading = undefined;
      throw error;
    },
  );
  return loading;
}
