// The settings of modules in the data layer (design part 60, 4.3, 4.6): the members `settings` and
// `settingsHref` of `BlockRuntime.modules`. This file is in the shell of the app and says which
// members there are; what they do is `module-settings/access.ts`, loaded with the catalogue of
// names when a block first uses one.
import type { ModulesAccess } from '@erp/blocks';
import type { QueryClient } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import type { OwnCache } from './cache.ts';
import { later } from './live/later.ts';
import { loadNames, type ModuleNames } from './modules.ts';
import type { RuntimeApi } from './RuntimeDataProvider.tsx';

interface Layer {
  readonly names: ModuleNames;
  readonly code: typeof import('./module-settings/access.ts');
}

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
  const [code, names] = await Promise.all([import('./module-settings/access.ts'), loadNames()]);
  arrived = { code, names };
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

/** `base`, the member with the views and the operations, with the settings of modules over it. */
export function withModuleSettings(base: ModulesAccess, input: ModuleSettingsInput): ModulesAccess {
  const { hook } = layer(
    ({ code, names }) => code.createModuleSettings(input, names),
    input.cache.mine,
  );
  return {
    ...base,
    settings: hook('settings'),
    settingsHref: (module) => {
      if (input.layer) {
        const { code, names } = input.layer;
        return code.settingsHref(names, input.menu, module);
      }
      // A new `modules` follows when it is there; one that could not be loaded is tried again later.
      layer.load().catch(() => {});
      return null;
    },
  };
}
