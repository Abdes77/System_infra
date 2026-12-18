// The modules that declare settings (design part 37, M1, M6). A module adds its
// `defineModule(...)` here; `registry.ts` registers every entry when it loads. This file imports
// nothing but `@erp/settings-registry` and the modules' declaration files (no database, no
// environment): `pnpm settings:docs` (TSETS07) loads it alone.
import type { ModuleSettings } from '@erp/settings-registry';

/** Every module's settings. No module declares settings yet. */
export const MODULE_SETTINGS: readonly ModuleSettings[] = [];
