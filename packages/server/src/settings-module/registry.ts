// The server's one registry of module settings (design part 37, M6; autobuild/SPEC.md Q37.122).
// Every module of MODULE_SETTINGS is registered when this file loads. Imports nothing but
// `@erp/settings-registry`, the list of the modules that keep their settings themselves and
// modules.ts (no database, no environment): `pnpm settings:docs` (TSETS07) loads it alone.
import { BOUND_SETTINGS } from '@erp/module-registry/settings';
import {
  type BoundModule,
  createRegistry,
  type ModuleSettings,
  SettingDeclarationError,
  type SettingsRegistry,
} from '@erp/settings-registry';
import { MODULE_SETTINGS } from './modules.ts';

const registered = new Map<string, ModuleSettings>();
/** The registry built from `registered`; rebuilt after a change. */
let built: SettingsRegistry | null = null;

/** The module of that name that keeps its settings itself; none for any other name. */
export function boundModuleOf(name: string): BoundModule | undefined {
  return BOUND_SETTINGS.find((mod) => mod.module === name);
}

/**
 * Adds a module's settings. Throws `SettingDeclarationError` when the module is registered already
 * or keeps its settings itself.
 */
export function registerModuleSettings(mod: ModuleSettings): void {
  if (boundModuleOf(mod.module) !== undefined || 'spec' in mod) {
    throw new SettingDeclarationError(`The module ${mod.module} keeps its settings itself.`);
  }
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
