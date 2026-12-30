// The modules that declare settings (design part 37, M1, M6). A module adds its
// `defineModule(...)` here; `registry.ts` registers every entry when it loads. This file imports
// nothing but `@erp/settings-registry` and the modules' declaration files (no database, no
// environment): `pnpm settings:docs` (TSETS07) loads it alone.
import type { ModuleSettings } from '@erp/settings-registry';
import { intakeSettings } from '../intake/settings.ts';
import { knowledgeSettings } from '../knowledge/settings.ts';
import { personalSettings } from '../personal/settings.ts';
import { shellSettings } from '../shell/settings.ts';
import { sitesSettings } from '../sites/settings.ts';
import { assistantSettings } from '../voice/settings.ts';

/** Every module's settings. */
export const MODULE_SETTINGS: readonly ModuleSettings[] = [
  shellSettings,
  assistantSettings,
  knowledgeSettings,
  intakeSettings,
  personalSettings,
  sitesSettings,
];
