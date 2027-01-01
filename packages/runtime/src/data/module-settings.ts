// The settings of modules in the data layer (design part 60, 4.3, 4.6): the members `settings` and
// `settingsHref` of `BlockRuntime.modules`. This file is in the shell of the app and says which
// members there are; what they do is `module-settings/access.ts`, loaded with the catalogue of
// names when a block first uses one.
import { MODULE_ROW_UNAVAILABLE, MODULE_ROWS_UNAVAILABLE, type ModulesAccess } from '@erp/blocks';
import type { QueryClient } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import type { OwnCache } from './cache.ts';
import { later } from './live/later.ts';
import type { RuntimeApi } from './RuntimeDataProvider.tsx';

type Layer = typeof import('./module-settings/access.ts');

export interface ModuleSettingsInput {
  api: RuntimeApi;
  client: QueryClient;
  /** Made with the runtime, not when the layer is loaded: the client may be another user's by then. */
  cache: OwnCache;
  tenantId: string;
  /** What `me` says this person may use. */
  features: readonly string[];
  grants: Readonly<Record<string, boolean>>;
  /** The stage of the workspace: `restricted` and `shut` take no change. */
  stage: string | undefined;
  /** `me.shell.settings`: the pages of Settings this person may open. */
  menu: readonly { to: string; locked?: string | undefined }[] | undefined;
  /** `useSettingsLayer()`. */
  layer: Layer | undefined;
}

let arrived: Layer | undefined;
const waiting = new Set<() => void>();
const layer = later(async () => {
  arrived = await import('./module-settings/access.ts');
  for (const tell of [...waiting]) tell();
  return arrived;
});
const onArrival = (tell: () => void): (() => void) => {
  waiting.add(tell);
  return () => void waiting.delete(tell);
};

/** The layer once it is there: an address asked for before is then known. It loads nothing. */
export const useSettingsLayer = (): Layer | undefined =>
  useSyncExternalStore(onArrival, () => arrived);

/** A runtime that has no views and no operations: what is asked of them is `unavailable`. */
const NO_MODULES: Omit<ModulesAccess, 'settings' | 'settingsHref'> = {
  view: () => null,
  useRows: () => MODULE_ROWS_UNAVAILABLE,
  useOne: () => MODULE_ROW_UNAVAILABLE,
  operation: () => null,
  run: async () => ({ status: 'unavailable' }),
};

/**
 * `base` with the settings of modules; `base` itself for a client without `call`. On an oRPC client
 * every name exists, so only a property of its own counts.
 */
export function withModuleSettings(
  base: ModulesAccess | undefined,
  input: ModuleSettingsInput,
): ModulesAccess | undefined {
  if (!Object.hasOwn(input.api, 'call')) return base;
  const { hook } = layer((module) => module.createModuleSettings(input), input.cache.mine);
  return {
    ...(base ?? NO_MODULES),
    settings: hook('settings'),
    settingsHref: (module) => {
      if (input.layer) return input.layer.settingsHref(input.menu, module);
      // A new `modules` follows when it is there; one that could not be loaded is tried again later.
      layer.load().catch(() => {});
      return null;
    },
  };
}
