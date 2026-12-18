// The server's one registry of module settings (design part 37, M6; autobuild/SPEC.md Q37.122).
// Every module of MODULE_SETTINGS is registered when this file loads. Imports nothing but
// `@erp/settings-registry` and modules.ts (no database, no environment): `pnpm settings:docs`
// (TSETS07) loads it alone.
import {
  createRegistry,
  type ModuleSettings,
  SettingDeclarationError,
  type SettingsRegistry,
} from '@erp/settings-registry';
import { MODULE_SETTINGS } from './modules.ts';

const registered = new Map<string, ModuleSettings>();
/** The registry built from `registered`; rebuilt after a change. */
let built: SettingsRegistry | null = null;

/** Adds a module's settings. Throws `SettingDeclarationError` when the module is registered already. */
export function registerModuleSettings(mod: ModuleSettings): void {
  if (registered.has(mod.module)) {
    throw new SettingDeclarationError(`The module ${mod.module} is registered twice.`);
  }
  registered.set(mod.module, mod);
  built = null;
}

/** The registry of every registered module, sorted by module name. */
export function moduleSettingsRegistry(): SettingsRegistry {
  built ??= createRegistry([...registered.values()]);
  return built;
}

/**
 * Test seam: removes a module a test registered; true when it was there. Exported to tests only
 * through `packages/server/src/testing.ts`; neither index.ts exports it.
 */
export function unregisterModuleSettings(module: string): boolean {
  const removed = registered.delete(module);
  if (removed) built = null;
  return removed;
}

for (const mod of MODULE_SETTINGS) registerModuleSettings(mod);
